import type { DevPlannedScene, DevStoryline } from '../types/development'

/** T-361: палитра линий — авто-цвет по номеру линии (можно перекрасить вручную) */
export const LINE_COLORS = [
  '#fb923c', '#818cf8', '#34d399', '#f59e0b',
  '#a78bfa', '#ef4444', '#38bdf8', '#f472b6',
] as const

/** Порог «дыры» — линия отсутствует N сцен подряд → красный прогон в матрице */
export const LINE_GAP_THRESHOLD = 4

export const nextLineColor = (count: number): string => LINE_COLORS[count % LINE_COLORS.length]

const isSceneItem = (p: DevPlannedScene) => (p.kind ?? 'scene') === 'scene'

/** Присутствует ли линия в пункте — тег сцены ИЛИ тег любого бита */
export const itemHasLine = (p: DevPlannedScene, lineId: string): boolean =>
  (p.lineTags ?? []).includes(lineId)
  || (p.beatLines ?? []).some((bl) => (bl ?? []).includes(lineId))

/** Все линии пункта — сцены + биты, union по порядку первого вхождения */
export const itemLines = (p: DevPlannedScene): string[] => {
  const out: string[] = []
  for (const id of p.lineTags ?? []) if (!out.includes(id)) out.push(id)
  for (const bl of p.beatLines ?? []) for (const id of bl ?? []) if (!out.includes(id)) out.push(id)
  return out
}

/** Число пунктов-сцен плана, затрагивающих линию (ячейка матрицы сериала) */
export const lineCountInPlan = (plan: DevPlannedScene[], lineId: string): number =>
  plan.filter((p) => isSceneItem(p) && itemHasLine(p, lineId)).length

/** Индексы сцен «дыры» — прогоны отсутствия линии длиной ≥ threshold (фильм-матрица) */
export const gapRuns = (present: boolean[], threshold = LINE_GAP_THRESHOLD): Set<number> => {
  const gaps = new Set<number>()
  let run: number[] = []
  const flush = () => { if (run.length >= threshold) run.forEach((i) => gaps.add(i)); run = [] }
  present.forEach((ok, i) => { if (ok) flush(); else run.push(i) })
  flush()
  return gaps
}

/** План с точки зрения линии: для каждого пункта-сцены — присутствует ли она */
export const linePresence = (plan: DevPlannedScene[], lineId: string): boolean[] =>
  plan.filter(isSceneItem).map((p) => itemHasLine(p, lineId))

/** Снять тег линии со всех пунктов (и их битов) — при удалении линии */
export const stripLineFromPlan = (plan: DevPlannedScene[] | undefined, lineId: string): DevPlannedScene[] | undefined =>
  plan?.map((p) => ({
    ...p,
    lineTags: (p.lineTags ?? []).filter((x) => x !== lineId),
    ...(p.beatLines ? { beatLines: p.beatLines.map((bl) => (bl ?? []).filter((x) => x !== lineId)) } : {}),
  }))

/** CSS-градиент полоски — стек всех линий пункта равными долями */
export const lineStripGradient = (lines: DevStoryline[], ids: string[]): string | undefined => {
  const colors = ids.map((id) => lines.find((l) => l.id === id)?.color).filter((x): x is string => !!x)
  if (!colors.length) return undefined
  const step = 100 / colors.length
  const stops = colors.map((c, i) => `${c} ${(i * step).toFixed(1)}% ${((i + 1) * step).toFixed(1)}%`).join(', ')
  return `linear-gradient(to bottom, ${stops})`
}
