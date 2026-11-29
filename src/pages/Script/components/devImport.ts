// T-278: импорт имён/локаций из текста в Разработку — иммутабельно.
// Элементы стора могут быть заморожены (immer): мутация `cur.sceneIds = ids`
// бросала TypeError — заменяем элемент копией.
import { norm } from './charMerge'

export interface DevImportItem {
  name: string
  sceneIds?: string[]
}

/**
 * Сливает карту «имя → sceneIds» с существующим списком:
 * совпавшим по norm(имени) — новый массив sceneIds (копия элемента),
 * новым именам — элемент из makeNew. Исходные объекты не мутируются.
 */
export function mergeImportedNames<T extends DevImportItem>(
  items: readonly T[],
  incoming: Map<string, string[]>,
  makeNew: (name: string, sceneIds: string[]) => T,
): T[] {
  const existing = new Set(items.map((x) => norm(x.name)))
  const result = [...items]
  incoming.forEach((sceneIds, name) => {
    const i = result.findIndex((x) => norm(x.name) === name)
    if (existing.has(name)) {
      if (i >= 0) result[i] = { ...result[i], sceneIds }
    } else {
      result.push(makeNew(name, sceneIds))
    }
  })
  return result
}
