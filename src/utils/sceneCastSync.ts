// Метаданные сцен (cast/dialogCharacters) — снапшот: обновляются только когда
// серия открывалась в редакторе (handleScenesChange → extractScenesFromDocument).
// Сцены, появившиеся импортом/пушем плана, держат пустой состав — Разработка
// показывала «не в сценах», Статистика — «0 персонажей / Диалог 0%».
// Лечим при ленивой загрузке контента: состав выводим из тех же блоков,
// что читает экстрактор (sceneCast сразу за шапкой + sceneCharacter внутри сцены).
import { extractBlocksFromHtml } from './formatBlockExtractor'
import type { Scene } from '../types/scene'

// Сценарные уточнения в скобках не входят в имя — зеркало normalizeCharName
// из sceneExtractor (САНТЬЯГА (За кадром) → САНТЬЯГА).
const normChar = (name: string) =>
  name.replace(/\s*\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()

const sameList = (a?: string[], b?: string[]) => {
  const x = a ?? []
  const y = b ?? []
  return x.length === y.length && x.every((v, i) => v === y[i])
}

interface CastInfo {
  cast: string[]
  dialogCharacters: string[]
}

/**
 * Все имена «присутствующих в сцене»: состав+говорящие (cast/dialogCharacters)
 * плюс ручные теги Разбивки категории cast. Единое определение присутствия —
 * используй везде, где нужен «кто в сцене» (Разработка, Статистика).
 * Упоминание в тексте действия сознательно НЕ входит («Борис звонит Диме» —
 * Димы в сцене нет): присутствие = пометка или реплика.
 */
export function sceneCastNames(sc: Pick<Scene, 'cast' | 'dialogCharacters' | 'breakdownElements'>): string[] {
  const names = [...(sc.cast || []), ...(sc.dialogCharacters || [])]
  ;(sc.breakdownElements || [])
    .filter((e) => e.category === 'cast')
    .forEach((e) => {
      if (!names.some((n) => n.toUpperCase() === e.name.toUpperCase())) names.push(e.name)
    })
  return names
}

/**
 * Составы сцен из HTML контента серии. Возвращает новый массив сцен,
 * если хоть один состав отличался от хранимого, иначе null (нет записей).
 * Сцены, которых нет в контенте, не трогает.
 */
export function refreshSceneCastFromHtml(html: string, scenes: Scene[]): Scene[] | null {
  if (!html || !scenes?.length) return null
  const blocks = extractBlocksFromHtml(html)

  interface Bucket {
    cast: string[]
    dialog: string[]
    seenCast: Set<string>
    seenDlg: Set<string>
  }
  const byKey = new Map<string, CastInfo>()
  const keysInOrder: string[] = []
  let cur: Bucket | null = null
  let curKey = ''
  let pos = 0
  const flush = () => {
    if (cur) byKey.set(curKey, { cast: cur.cast, dialogCharacters: cur.dialog })
    cur = null
  }
  for (const b of blocks) {
    if (b.type === 'scene_header') {
      flush()
      cur = { cast: [], dialog: [], seenCast: new Set(), seenDlg: new Set() }
      curKey = b.sceneId ?? `#pos${pos++}`
      keysInOrder.push(curKey)
      continue
    }
    if (!cur) continue
    if (b.type === 'cast') {
      b.content.split(/[,;]+/).forEach((raw) => {
        const n = normChar(raw.trim())
        const u = n.toUpperCase()
        if (n && !cur!.seenCast.has(u)) {
          cur!.seenCast.add(u)
          cur!.cast.push(n)
        }
      })
    } else if (b.type === 'character') {
      const n = normChar(b.content.trim())
      const u = n.toUpperCase()
      if (!n) continue
      if (!cur.seenDlg.has(u)) {
        cur.seenDlg.add(u)
        cur.dialog.push(n)
      }
      if (!cur.seenCast.has(u)) {
        cur.seenCast.add(u)
        cur.cast.push(n)
      }
    }
  }
  flush()
  if (!keysInOrder.length) return null

  // Сопоставление с хранимыми сценами: по data-scene-id шапок; если id нет ни у
  // одной шапки — позиционно (i-я шапка ↔ i-я сцена), только при равном числе.
  const allById = keysInOrder.every((k) => !k.startsWith('#pos'))
  const infoBySceneId = new Map<string, CastInfo>()
  if (allById) {
    keysInOrder.forEach((k) => infoBySceneId.set(k, byKey.get(k)!))
  } else if (keysInOrder.length === scenes.length) {
    keysInOrder.forEach((k, i) => infoBySceneId.set(scenes[i].id, byKey.get(k)!))
  } else {
    return null
  }

  let changed = false
  const next = scenes.map((s) => {
    const info = infoBySceneId.get(s.id)
    if (!info) return s
    if (sameList(s.cast, info.cast) && sameList(s.dialogCharacters, info.dialogCharacters)) return s
    changed = true
    return { ...s, cast: info.cast, dialogCharacters: info.dialogCharacters }
  })
  return changed ? next : null
}
