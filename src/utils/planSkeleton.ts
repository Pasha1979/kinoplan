import type { DevPlannedScene } from '../types/development'

/** T-362: виды границ костяка — сцены не входят (строго структура, ноль содержания) */
export type SkeletonKind = 'teaser' | 'act' | 'sequence' | 'note'

export const SKELETON_TEMPLATES: { id: string; label: string; scheme: SkeletonKind[] }[] = [
  { id: 'acts3', label: '3 акта', scheme: ['act', 'act', 'act'] },
  { id: 'teaser4', label: 'Тизер + 4 акта', scheme: ['teaser', 'act', 'act', 'act', 'act'] },
]

/** Парс схемы из строки: «т, а, с, с, з» / «t a s» — ru+en буквы, разделители любые */
export const parseScheme = (text: string): SkeletonKind[] | null => {
  const tokens = text.toLowerCase().split(/[\s,;]+/).filter(Boolean)
  if (!tokens.length) return null
  const map: Record<string, SkeletonKind> = {
    'т': 'teaser', 'тизер': 'teaser', 't': 'teaser', 'teaser': 'teaser',
    'а': 'act', 'акт': 'act', 'a': 'act', 'act': 'act',
    'с': 'sequence', 'сек': 'sequence', 'секвенция': 'sequence', 's': 'sequence', 'seq': 'sequence', 'sequence': 'sequence',
    'з': 'note', 'заметка': 'note', 'n': 'note', 'note': 'note',
  }
  const out: SkeletonKind[] = []
  for (const t of tokens) {
    const k = map[t]
    if (!k) return null
    out.push(k)
  }
  return out
}

/** Костяк из схемы — авто-имена: Акт 1..N, Секвенция 1..N, Тизер (и Тизер 2.. если их несколько) */
export const buildSkeleton = (scheme: SkeletonKind[], mkId: () => string): DevPlannedScene[] => {
  let actNo = 0, seqNo = 0
  const teasers = scheme.filter((k) => k === 'teaser').length
  let teaserNo = 0
  return scheme.map((kind) => {
    let text = ''
    if (kind === 'act') text = `Акт ${++actNo}`
    else if (kind === 'sequence') text = `Секвенция ${++seqNo}`
    else if (kind === 'teaser') text = teasers > 1 ? `Тизер ${++teaserNo}` : 'Тизер'
    return { id: mkId(), kind, text }
  })
}

/** Каркас из плана серии-донора — границы и заметки с именами, БЕЗ сцен и привязок */
export const skeletonFromPlan = (plan: DevPlannedScene[], mkId: () => string): DevPlannedScene[] =>
  plan
    .filter((p) => (p.kind ?? 'scene') !== 'scene')
    .map((p) => ({ id: mkId(), kind: p.kind, text: p.text }))
