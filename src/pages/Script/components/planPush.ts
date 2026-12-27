import type { DevPlannedScene } from '../../../types/development'

/**
 * T-354: план сцен (Разработка) → реальный сценарий.
 * Чистые функции над HTML контента Script.content — без React.
 * Формат сцены в документе:
 *   <div data-type="scene-header" data-scene-id="UUID">N. ИНТ./ЭКСТ. — ДЕНЬ</div>
 *   <div data-type="scene-action">текст действия</div>
 */

const HEADER_SEL = '[data-type="scene-header"]'

const parse = (content: string) => new DOMParser().parseFromString(content || '', 'text/html')
const headersOf = (doc: Document) => [...doc.body.querySelectorAll(HEADER_SEL)] as Element[]

/** Все scene-header элементы документа (только верхний уровень, как в extractor) */
function topLevelHeaders(doc: Document): Element[] {
  return headersOf(doc).filter((el) => {
    // шапка — прямой ребёнок body или обычного контейнера, не вложена в другой data-type блок
    let p = el.parentElement
    while (p && p !== doc.body) {
      if (p.hasAttribute('data-type')) return false
      p = p.parentElement
    }
    return true
  })
}

/** Индекс шапки (0..n-1) по data-scene-id или тексту номера; -1 если не найдена */
export function findHeaderIndex(content: string, sceneId?: string, sceneNumber?: string): number {
  const doc = parse(content)
  const headers = topLevelHeaders(doc)
  const numRe = /^(\d+(?:-\d+)?(?:-[А-ЯA-Z]+)?)\./
  return headers.findIndex((h) => {
    if (sceneId && h.getAttribute('data-scene-id') === sceneId) return true
    if (!sceneId && sceneNumber) {
      const m = (h.textContent || '').trim().match(numRe)
      return m ? m[1] === sceneNumber : false
    }
    return false
  })
}

/** Следующий свободный номер сцены для серии/фильма.
 *  Сериал: «E-N» (префикс серии), фильм: «N». Литеры/ФБ-суффиксы игнорируем — берём max числовой части. */
export function nextSceneNumber(content: string, episode: number | null, isSerial: boolean): string {
  const doc = parse(content)
  const headers = topLevelHeaders(doc)
  const numRe = isSerial && episode
    ? new RegExp(`^${episode}-(\\d+)`)
    : /^(\d+)/
  let max = 0
  for (const h of headers) {
    const m = (h.textContent || '').trim().match(numRe)
    if (m) max = Math.max(max, parseInt(m[1], 10) || 0)
  }
  const n = max + 1
  return isSerial && episode ? `${episode}-${n}` : String(n)
}

/** Позиция вставки (индекс шапки, перед которой вставлять; headers.length = в конец)
 *  «По позиции плана»: ищем первый связанный пункт ПОСЛЕ текущего в плане,
 *  вставляем перед его сценой. Нет — в конец. */
export function planInsertIndex(
  content: string,
  plan: DevPlannedScene[],
  currentId: string,
): number {
  const idx = plan.findIndex((p) => p.id === currentId)
  if (idx < 0) return topLevelHeaders(parse(content)).length
  for (let i = idx + 1; i < plan.length; i++) {
    const next = plan[i]
    if (!next.sceneId) continue
    const hi = findHeaderIndex(content, next.sceneId)
    if (hi >= 0) return hi
  }
  return topLevelHeaders(parse(content)).length
}

/** HTML новой сцены из пункта плана. Заглушка-шапка «N. ИНТ. ЛОКАЦИЯ — ДЕНЬ» —
 *  валидна для SCENE_HEADER_RE (иначе экстрактор пропустит сцену и merge её потеряет). */
export function buildPlanSceneHtml(opts: {
  sceneId: string
  number: string
  isSerial: boolean
  episode: number | null
  text: string
}): string {
  const { sceneId, number, isSerial, episode, text } = opts
  const num = isSerial && episode && !number.includes('-') ? `${episode}-${number}` : number
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const paras = text.split(/\n+/).filter(Boolean)
    .map((t) => `<div data-type="scene-action" class="scene-action">${esc(t.trim())}</div>`)
    .join('')
  return `<div data-type="scene-header" class="scene-header" data-scene-id="${sceneId}">${num}. ИНТ. ЛОКАЦИЯ — ДЕНЬ</div>${paras}`
}

/** Вставляет html перед шапкой №atIndex; atIndex >= кол-ва шапок → в конец.
 *  Самодельный вариант insertSceneHtml — чтобы не тянуть зависимость из components. */
export function insertHtmlBeforeHeader(content: string, html: string, atIndex: number): string {
  const doc = parse(content)
  const frag = parse(html)
  const newEls = [...frag.body.children]
  const headers = topLevelHeaders(doc)
  const ref = headers[atIndex] ?? null
  const parent = ref?.parentNode ?? doc.body
  newEls.forEach((el) => parent.insertBefore(doc.importNode(el, true) as Node, ref))
  return doc.body.innerHTML
}

/** Текст действия сцены (scene-action блоки) — для детекта «автор уже переписал сцену» */
export function sceneActionText(content: string, sceneId: string): string {
  const doc = parse(content)
  const hi = findHeaderIndex(content, sceneId)
  if (hi < 0) return ''
  const headers = topLevelHeaders(doc)
  const start = headers[hi]
  const end = headers[hi + 1] ?? null
  const parts: string[] = []
  let el: Element | null = start.nextElementSibling
  while (el && el !== end) {
    if (el.hasAttribute('data-type') && el.getAttribute('data-type') === 'scene-action') {
      parts.push((el.textContent || '').trim())
    }
    el = el.nextElementSibling
  }
  return parts.join('\n').trim()
}

/** Заменяет ТЕЛО сцены (всё между её шапкой и следующей шапкой) новым html действия.
 *  Шапка (номер/место/время) сохраняется как есть. Возвращает новый content или null. */
export function replaceSceneBody(content: string, sceneId: string, actionHtml: string): string | null {
  const doc = parse(content)
  const hi = findHeaderIndex(content, sceneId)
  if (hi < 0) return null
  const headers = topLevelHeaders(doc)
  const start = headers[hi]
  const end = headers[hi + 1] ?? null
  const parent = start.parentNode ?? doc.body
  const anchor = end ?? null
  // удаляем всё после шапки до следующей шапки
  let el: Element | null = start.nextElementSibling
  while (el && el !== end) {
    const next: Element | null = el.nextElementSibling
    el.parentNode?.removeChild(el)
    el = next
  }
  const frag = parse(actionHtml)
  ;[...frag.body.children].forEach((nb) => parent.insertBefore(doc.importNode(nb, true) as Node, anchor))
  void parent
  return doc.body.innerHTML
}

/** sceneId новых сцен в content — для сверки после вставки */
export function sceneIdsInContent(content: string): Set<string> {
  const doc = parse(content)
  return new Set(topLevelHeaders(doc).map((h) => h.getAttribute('data-scene-id')).filter(Boolean) as string[])
}
