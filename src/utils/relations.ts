import type { DevCharacter, DevRelation, DevRelationDir, DevRelationType } from '../types/development'

/* ── T-363: граф отношений — чистая логика ──
 * Одно ребро на пару персонажей; метки по направлениям асимметричны.
 * Источник миграции — legacy char.relationships[] (односторонние записи). */

/** Канонический ключ пары — порядок концов не важен */
export const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`)

/** Цвет ребра по типу связи — спокойная палитра в духе типов героев */
export const REL_TYPE_COLORS: Record<DevRelationType, string> = {
  ally: '#34d399',
  friend: '#818cf8',
  love: '#f472b6',
  family: '#f59e0b',
  mentor: '#fbbf24',
  colleague: '#9ca3af',
  boss: '#a78bfa',
  rival: '#fb923c',
  antagonist: '#ef4444',
  enemy: '#dc2626',
  other: '#6b7280',
}

/** Авто-цвет ребра: ручной color, иначе тип aToB (или bToA — если только он есть) */
export function relColor(rel: DevRelation): string {
  if (rel.color) return rel.color
  const t = rel.aToB?.type ?? rel.bToA?.type
  return t ? REL_TYPE_COLORS[t] : REL_TYPE_COLORS.other
}

/** Направление от `from` к `to` внутри ребра (ребро хранит a/b без ориентации) */
export function dirOf(rel: DevRelation, from: string): DevRelationDir | undefined {
  return from === rel.a ? rel.aToB : rel.bToA
}

/** Персонаж на другом конце ребра */
export function otherEnd(rel: DevRelation, id: string): string {
  return rel.a === id ? rel.b : rel.a
}

/** Ставит/снимает направление `from→to` в списке рёбер.
 *  dir === undefined снимает метку; ребро без обеих меток удаляется.
 *  Возвращает новый массив. */
export function setDir(
  rels: DevRelation[], from: string, to: string, dir: DevRelationDir | undefined, mk: () => string,
): DevRelation[] {
  const key = pairKey(from, to)
  const idx = rels.findIndex((r) => pairKey(r.a, r.b) === key)
  const out = [...rels]
  if (idx < 0) {
    if (!dir) return out
    const rel: DevRelation = from <= to
      ? { id: mk(), a: from, b: to, aToB: dir }
      : { id: mk(), a: to, b: from, bToA: dir }
    out.push(rel)
    return out
  }
  const r = { ...out[idx] }
  if (from === r.a) r.aToB = dir
  else r.bToA = dir
  if (!r.aToB && !r.bToA) out.splice(idx, 1)
  else out[idx] = r
  return out
}

/** Удаляет ребро целиком */
export const removeRel = (rels: DevRelation[], id: string) => rels.filter((r) => r.id !== id)

/** Удаляет все связи персонажа (при его удалении из библии) */
export const stripCharFromRelations = (rels: DevRelation[], charId: string) =>
  rels.filter((r) => r.a !== charId && r.b !== charId)

/** Ремап концов рёбер при слиянии/удалении персонажей.
 *  map: oldCharId → newCharId | null (null = персонаж исчез).
 *  Self-loop (a===b после ремапа) ребро теряет; дубли пар сливаются —
 *  приоритет у меток уже существующего ребра. */
export function remapRelations(
  rels: DevRelation[] | undefined, map: Record<string, string | null>,
): DevRelation[] | undefined {
  if (rels === undefined) return undefined
  const out: DevRelation[] = []
  for (const r of rels) {
    const a = r.a in map ? map[r.a] : r.a
    const b = r.b in map ? map[r.b] : r.b
    if (a == null || b == null || a === b) continue
    // направления привязаны к концам: «a про b» остаётся «a про b» после ремапа
    const na = a <= b ? a : b
    const nb = a <= b ? b : a
    const nAtoB = a <= b ? r.aToB : r.bToA
    const nBtoA = a <= b ? r.bToA : r.aToB
    const dup = out.find((x) => pairKey(x.a, x.b) === pairKey(na, nb))
    if (dup) {
      if (nAtoB && !dup.aToB) dup.aToB = nAtoB
      if (nBtoA && !dup.bToA) dup.bToA = nBtoA
      if (!dup.color && r.color) dup.color = r.color
    } else {
      out.push({ ...r, a: na, b: nb, aToB: nAtoB, bToA: nBtoA })
    }
  }
  return out
}

/** Ремап позиций узлов карты при слиянии/удалении — позиция выжившего сохраняется */
export function remapRelPos(
  pos: Record<string, { x: number; y: number }> | undefined, map: Record<string, string | null>,
): Record<string, { x: number; y: number }> | undefined {
  if (pos === undefined) return undefined
  const out: Record<string, { x: number; y: number }> = {}
  for (const [k, v] of Object.entries(pos)) {
    const nk = k in map ? map[k] : k
    if (nk == null) continue
    if (out[nk] === undefined) out[nk] = v
  }
  return out
}

/** Миграция legacy relationships[] → рёбра графа.
 *  Встречные записи (Марк→Петрович + Петрович→Марк) схлопываются в одно
 *  ребро с двумя направлениями. Уже мигрировано, если relations !== undefined. */
export function migrateRelations(
  characters: DevCharacter[], existing: DevRelation[] | undefined, mk: () => string,
): { relations: DevRelation[]; changed: boolean } {
  if (existing !== undefined) return { relations: existing, changed: false }
  const rels: DevRelation[] = []
  const ids = new Set(characters.map((c) => c.id))
  for (const c of characters) {
    for (const r of c.relationships ?? []) {
      if (r.targetId === c.id || !ids.has(r.targetId)) continue // self-link и висячие ссылки пропускаем
      const dir: DevRelationDir = { type: r.type }
      if (r.note?.trim()) dir.note = r.note.trim()
      if (r.pressurePoint?.trim()) dir.pressurePoint = r.pressurePoint.trim()
      const key = pairKey(c.id, r.targetId)
      const found = rels.find((x) => pairKey(x.a, x.b) === key)
      if (found) {
        if (found.a === c.id) found.aToB = dir
        else found.bToA = dir
      } else {
        rels.push(c.id <= r.targetId
          ? { id: mk(), a: c.id, b: r.targetId, aToB: dir }
          : { id: mk(), a: r.targetId, b: c.id, bToA: dir })
      }
    }
  }
  const had = characters.some((c) => (c.relationships?.length ?? 0) > 0)
  return { relations: rels, changed: had }
}
