import PouchDB from 'pouchdb-browser'
import type { StateStorage } from 'zustand/middleware'
import { useToastStore } from '../store/toastStore'

let dbPromise: Promise<PouchDB.Database> | null = null

export function getDb(): Promise<PouchDB.Database> {
  if (!dbPromise) {
    dbPromise = (async () => {
      if (typeof indexedDB === 'undefined') {
        // Memory-адаптер нужен только в тестах/node — грузим динамически,
        // чтобы его CJS-цепочка (memdown/levelup) не попадала в браузерный бандл
        const { default: MemoryAdapter } = await import('pouchdb-adapter-memory')
        PouchDB.plugin(MemoryAdapter)
        return new PouchDB('kinoplan', { adapter: 'memory' })
      }
      return new PouchDB('kinoplan')
    })().catch((err) => {
      // T-326: не кэшируем rejected-промис — иначе разовый сбой
      // инициализации IndexedDB «убивал» хранилище до перезагрузки
      dbPromise = null
      throw err
    })
  }
  return dbPromise
}

interface StoreDoc {
  _id: string
  _rev?: string
  value: string
}

const writeQueue = new Map<string, Promise<void>>()

// T-325: beforeunload не может ждать async IndexedDB — последняя запись
// может не успеть. Дублируем pending-значения в localStorage-зеркало;
// getItem/loadScriptContent читают его, пока putDoc не подтвердит запись
// (putDoc снимает зеркало после успешного d.put).
const pendingMirrorKey = (name: string) => `kinoplan-pending:${name}`

function mirrorPendingWrite(name: string, value: string): void {
  try { localStorage.setItem(pendingMirrorKey(name), value) } catch { /* quota/private mode */ }
}
function clearPendingMirror(name: string): void {
  try { localStorage.removeItem(pendingMirrorKey(name)) } catch { /* ignore */ }
}

// Debounce записи: persist вызывается на каждый keystroke редактора,
// а сериализация всего состояния стоит сотни КБ — пишем в PouchDB
// не чаще чем раз в WRITE_DEBOUNCE_MS (trailing), окно потери при краше минимально
const WRITE_DEBOUNCE_MS = 400
const pendingWrites = new Map<string, string>()
const writeTimers = new Map<string, ReturnType<typeof setTimeout>>()

async function putDoc(name: string, value: string): Promise<void> {
  const prev = writeQueue.get(name) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(async () => {
    const d = await getDb()
    const MAX_RETRIES = 3
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const doc = (await d.get(name).catch(() => null)) as StoreDoc | null
        await d.put({ _id: name, _rev: doc?._rev, value })
        clearPendingMirror(name)
        return
      } catch (e) {
        if (attempt === MAX_RETRIES) {
          console.warn('storage write failed after retries', name, e)
          useToastStore.getState().showToast('Ошибка записи на диск — изменения могут не сохраниться', 'error')
          throw e
        }
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)))
      }
    }
  })
  writeQueue.set(name, next)
  return next
}

function scheduleWrite(name: string): void {
  const prevTimer = writeTimers.get(name)
  if (prevTimer) clearTimeout(prevTimer)
  writeTimers.set(name, setTimeout(() => {
    writeTimers.delete(name)
    const value = pendingWrites.get(name)
    if (value !== undefined) {
      pendingWrites.delete(name)
      void putDoc(name, value)
    }
  }, WRITE_DEBOUNCE_MS))
}

// Форсировать все отложенные записи — при сворачивании/закрытии вкладки
function flushPendingWrites(): void {
  for (const [name, timer] of writeTimers) {
    clearTimeout(timer)
    const value = pendingWrites.get(name)
    if (value !== undefined) {
      pendingWrites.delete(name)
      // T-325: синхронный fallback — IDB-запись может не успеть до unload,
      // localStorage-зеркало спасёт значение при следующем запуске
      mirrorPendingWrite(name, value)
      void putDoc(name, value)
    }
  }
  writeTimers.clear()
}

/**
 * T-325: дождаться in-flight записи документа и вернуть localStorage-
 * зеркало beforeunload-flush'а, если оно есть. Без ожидания очереди
 * getItem читал IndexedDB до завершения putDoc → read-after-write гонка.
 */
async function awaitWriteQueueAndMirror(name: string): Promise<string | null> {
  // .catch: упавшая запись не должна ронять чтение — зеркало/диск важнее
  await (writeQueue.get(name) ?? Promise.resolve()).catch(() => {})
  try {
    return localStorage.getItem(pendingMirrorKey(name))
  } catch {
    return null
  }
}

if (typeof window !== 'undefined') {
  // Закрытие вкладки — не теряем последние символы
  window.addEventListener('beforeunload', flushPendingWrites)
  // Сворачивание/переключение вкладки — beforeunload может не случиться (мобильные браузеры, фон)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingWrites()
  })
}

/**
 * Дождаться реальной записи документа на диск — для честного статуса «Сохранено».
 * Форсирует отложенную debounce-запись и ждёт очередь.
 */
export async function flushWrites(name: string): Promise<void> {
  const timer = writeTimers.get(name)
  if (timer) {
    clearTimeout(timer)
    writeTimers.delete(name)
    const value = pendingWrites.get(name)
    if (value !== undefined) {
      pendingWrites.delete(name)
      await putDoc(name, value)
      return
    }
  }
  await (writeQueue.get(name) ?? Promise.resolve())
}

/**
 * T-35: контент сценария (тяжёлый HTML) живёт отдельными документами
 * script-content:{id}, чтобы persist не сериализовал мегабайты на каждый
 * keystroke. Пишется через тот же debounce/очередь, что и сторы.
 */
const scriptContentKey = (id: string) => `script-content:${id}`

export function saveScriptContent(id: string, html: string): void {
  void pouchStorage.setItem(scriptContentKey(id), JSON.stringify({ html }))
}

export async function loadScriptContent(id: string): Promise<string | null> {
  const name = scriptContentKey(id)
  // Read-after-write: незаписанные изменения важнее диска
  const pending = pendingWrites.get(name)
  const raw = pending !== undefined ? pending : await (async () => {
    // T-325: ждём очередь записей и проверяем beforeunload-зеркало —
    // иначе читали IndexedDB до завершения putDoc (read-after-write гонка)
    const mirrored = await awaitWriteQueueAndMirror(name)
    if (mirrored !== null) return mirrored
    try {
      const doc = (await (await getDb()).get(name)) as StoreDoc
      return doc.value
    } catch (e) {
      // 404 = документа нет (новый/пустой сценарий) — не ошибка.
      // T-97: остальные ошибки БД ПРОБРАСЫВАЕМ — иначе сбой чтения
      // молча превращался в пустой редактор и затирал контент
      if (e && typeof e === 'object' && (e as { status?: number }).status === 404) {
        return localStorage.getItem(name)
      }
      throw e
    }
  })()
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { html?: unknown }
    return typeof parsed.html === 'string' ? parsed.html : null
  } catch {
    return raw
  }
}

export function removeScriptContent(id: string): void {
  void pouchStorage.removeItem(scriptContentKey(id))
}

// T-271: имена документов, чьё чтение упало с не-404 ошибкой.
// Запись в такой документ блокируем, пока чтение не восстановится —
// иначе пустая гидрация первым же setItem затрёт реальные данные.
const failedReads = new Set<string>()
let storageWarned = false
function warnStorageBlocked(): void {
  if (storageWarned) return
  storageWarned = true
  useToastStore.getState().showToast('Хранилище недоступно — изменения не сохраняются, перезагрузите страницу', 'error')
}

export const pouchStorage: StateStorage = {
  getItem: async (name) => {
    // Незаписанные изменения важнее диска — read-after-write consistency
    const pending = pendingWrites.get(name)
    if (pending !== undefined) return pending
    // T-325: in-flight putDoc + beforeunload-зеркало — до чтения IndexedDB
    const mirrored = await awaitWriteQueueAndMirror(name)
    if (mirrored !== null) {
      failedReads.delete(name)
      return mirrored
    }
    try {
      const doc = (await (await getDb()).get(name)) as StoreDoc
      failedReads.delete(name)
      return doc.value
    } catch (e) {
      // 404 = документа нет — штатный путь (legacy localStorage или null)
      if (e && typeof e === 'object' && (e as { status?: number }).status === 404) {
        failedReads.delete(name)
        const legacy = localStorage.getItem(name)
        if (legacy) {
          putDoc(name, legacy).catch(() => {})
          return legacy
        }
        return null
      }
      // T-271: прочие ошибки БД пробрасываем — гидрация получит исключение,
      // а setItem ниже не даст пустому состоянию затереть реальный документ
      failedReads.add(name)
      warnStorageBlocked()
      throw e
    }
  },
  setItem: (name, value) => {
    if (failedReads.has(name)) {
      console.warn('storage write blocked — чтение этого документа падало:', name)
      warnStorageBlocked()
      return Promise.resolve()
    }
    pendingWrites.set(name, value)
    scheduleWrite(name)
    return Promise.resolve()
  },
  removeItem: async (name) => {
    // T-290: зеркало setItem — чтение документа падало → удалять опасно
    // (транзиентный сбой мог бы стоить реального документа)
    if (failedReads.has(name)) {
      console.warn('storage remove blocked — чтение этого документа падало:', name)
      warnStorageBlocked()
      return
    }
    pendingWrites.delete(name)
    clearPendingMirror(name)
    const timer = writeTimers.get(name)
    if (timer) {
      clearTimeout(timer)
      writeTimers.delete(name)
    }
    // Удаление ставим в ту же очередь, что и записи: in-flight putDoc
    // должен завершиться ДО удаления, иначе документ «воскреснет»
    const prev = writeQueue.get(name) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(async () => {
      try {
        const doc = (await (await getDb()).get(name)) as StoreDoc
        if (doc._rev) await (await getDb()).remove(name, doc._rev)
      } catch (e) {
        // T-325: 404 — документа нет, удалять нечего; остальные ошибки
        // (сбой IDB, конфликт ревизий) не глотаем молча
        if (e && typeof e === 'object' && (e as { status?: number }).status === 404) return
        console.warn('storage remove failed:', name, e)
        warnStorageBlocked()
      }
    })
    writeQueue.set(name, next)
    return next
  },
}
