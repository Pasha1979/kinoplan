// T-288: merge сцен из редактора со сценами стора — чистая функция (ради тестов).
// Сцены из редактора могут иметь id по номеру (scene-${number}), в сторе — UUID:
// ищем по id, затем по номеру, чтобы сохранить стабильный persistent id и метаданные.
import type { Scene } from '../../store/scriptStore'
import type { TimeOfDay } from '../../types/scene'

const todFromTime = (t: string): TimeOfDay => {
  const u = t.toUpperCase()
  if (/НОЧЬ|NIGHT/.test(u)) return 'NIGHT'
  if (/РАССВЕТ|DAWN|УТРО|MORNING/.test(u)) return 'DAWN'
  if (/ЗАКАТ|ВЕЧЕР|DUSK|EVENING/.test(u)) return 'DUSK'
  if (/НЕПРЕРЫВН|CONTINUOUS/.test(u)) return 'CONTINUOUS'
  return 'DAY'
}

export interface IncomingScene {
  id: string
  number: string
  type: string
  location: string
  sublocation?: string
  time: string
  mode?: string
  storyDay?: Scene['storyDay']
  omitted?: boolean
  cast: string[]
  dialogCharacters?: string[]
  autoSynopsis?: string
  pages: number
  charCount?: number
  duration?: number
  manualDuration?: number
}

export function mergeIncomingScenes(
  currentScenes: Scene[] | undefined,
  newScenes: IncomingScene[],
  projectId: string,
): Scene[] {
  const existingById = new Map((currentScenes ?? []).map((s) => [s.id, s]))
  // T-288: матч по номеру только для номеров, встречающихся в сторе РОВНО один раз —
  // иначе две входящие сцены с одним номером получали один id и дедуп съедал сцену
  const numberCounts = new Map<string, number>()
  for (const s of currentScenes ?? []) numberCounts.set(s.number, (numberCounts.get(s.number) ?? 0) + 1)
  const existingByNumber = new Map(
    (currentScenes ?? []).filter((s) => numberCounts.get(s.number) === 1).map((s) => [s.number, s]),
  )
  const mergedScenes: Scene[] = newScenes.map((s) => {
    let existing = existingById.get(s.id)
    if (!existing) {
      existing = existingByNumber.get(s.number)
      // одноразовый fallback: номер снят с карты — вторая сцена с тем же
      // номером останется со своим incoming id
      if (existing) existingByNumber.delete(s.number)
    }
    return {
      id: existing?.id ?? s.id,
      projectId: existing?.projectId || projectId || '',
      number: s.number,
      type: s.type,
      location: s.location,
      sublocation: s.sublocation,
      timeOfDay: s.mode || s.time ? todFromTime(s.mode || s.time) : (existing?.timeOfDay || 'DAY'),
      time: s.time,
      mode: s.mode,
      storyDay: s.storyDay,
      charCount: s.charCount,
      duration: s.duration,
      synopsis: existing?.synopsis || '',
      pages: s.pages,
      cast: s.cast,
      dialogCharacters: s.dialogCharacters || existing?.dialogCharacters || [],
      breakdownElements: existing?.breakdownElements || [],
      colorTag: existing?.colorTag,
      isOmitted: s.omitted ?? existing?.isOmitted ?? false,
      order: existing?.order ?? 0,
      autoSynopsis: (s as { autoSynopsis?: string }).autoSynopsis,
      isBookmarked: existing?.isBookmarked,
      bookmarkColor: existing?.bookmarkColor,
      bookmarkLabel: existing?.bookmarkLabel,
      draftStatus: existing?.draftStatus,
      manualDuration: s.manualDuration ?? existing?.manualDuration,
      shootDate: existing?.shootDate,
      shootDayNumber: existing?.shootDayNumber,
      priority: existing?.priority,
      status: existing?.status,
      productionNotes: existing?.productionNotes,
    } as Scene
  })

  // Удаляем дубликаты по id (страховка) — важно для drag-and-drop
  return Array.from(new Map(mergedScenes.map((s) => [s.id, s])).values())
}
