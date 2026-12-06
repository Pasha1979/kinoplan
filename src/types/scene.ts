export type ScriptFormat = 'russian' | 'hollywood' | 'custom'
export type TimingSystem = 'page' | 'character' | 'flexible' | 'manual'
export type SceneType = 'INT' | 'EXT' | 'INT/EXT' | 'PAV'
export type TimeOfDay = 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK' | 'CONTINUOUS'
export type BookmarkColor = 'red' | 'yellow' | 'blue'
export type ScenePriority = 'high' | 'medium' | 'low'
export type SceneStatus = 'not_planned' | 'planned' | 'shot'

/** Редакционный статус сцены (готовность текста) — НЕ продакшн-статус и не приоритет съёмки */
export interface DraftStatus {
  id: string
  label: string        // «На доработке», «Финал»
  color: string
  /** вес в % готовности сценария (0–100) */
  weight: number
  /** встроенный статус — нельзя удалить/переименовать */
  builtin?: boolean
}

export type BreakdownCategory =
  | 'cast'
  | 'extras'
  | 'props'
  | 'costumes'
  | 'locations'
  | 'vehicles'
  | 'sfx'
  | 'stunts'
  | 'vfx'
  | 'notes'

export interface BreakdownElement {
  id: string
  category: BreakdownCategory
  name: string
  notes?: string
}

export interface Scene {
  id: string
  projectId?: string
  /** T-315: сценарий-владелец в нормализованном сторе — батчи разных серий не затирают друг друга */
  scriptId?: string
  number: string // «1», «2А», «3» — может быть буквенным
  type: string // 'ИНТ' | 'ЭКСТ' | 'ИНТ-ЭКСТ' | 'ПАВ' (единый формат с editor)
  location: string // «КВАРТИРА ИВАНА»
  sublocation?: string // «Кабинет директора» (из «Школа.Кабинет директора»)
  timeOfDay?: TimeOfDay
  time: string // русское время суток ('ДЕНЬ', 'НОЧЬ'...) — для отображения
  /** очищенный режим времени суток (УТРО/ДЕНЬ/…) — статистика, автозамены, переход к составу */
  mode?: string
  /** сценарный день (storyDay ≠ shootDayNumber): normal=1..N, special=0/−N/Х/ФБ/ФФ */
  storyDay?: { kind: 'normal' | 'special'; value: number | null; raw: string } | null
  charCount?: number // символов в сцене
  duration?: number // секунд хронометража
  manualDuration?: number // ручной хронометраж из шапки (мм:сс) в секундах
  synopsis?: string // краткое описание действия
  autoSynopsis?: string // I-176: автособранный синопсис (говорящие + первое действие)
  pages: number // хронометраж в страницах (0.125 = 1/8 стр.)
  cast: string[] // имена персонажей в сцене
  dialogCharacters?: string[] // персонажи, которые реально говорят в сцене
  breakdownElements?: BreakdownElement[]
  colorTag?: string // цветная ревизия (белый/синий/розовый...)
  isOmitted?: boolean // сцена исключена из съёмок
  draftStatus?: string // id редакционного статуса (DraftStatus.id) — готовность текста
  order?: number // порядок в сценарии
  
  // Заделы для продакшена (Шаг 2.2)
  shootDate?: string // дата съёмки
  shootDayNumber?: number // номер съёмочного дня
  priority?: ScenePriority // приоритет съёмки
  status?: SceneStatus // статус сцены
  productionNotes?: string // заметки для съёмочной группы
  
  // Bookmarking (Шаг 1.9)
  isBookmarked?: boolean
  bookmarkColor?: BookmarkColor
  bookmarkLabel?: string // имя закладки (I-150)
}

/** Папка/группа карточек сцен на доске (фаза 5 «Карточки») */
export interface SceneGroup {
  id: string
  name: string
  color: string
  sceneIds: string[]
  collapsed?: boolean
}

/** Связь между сценами на доске карточек (фаза 6 «Карточки») */
export interface SceneLink {
  id: string
  /** id сцены-источника */
  from: string
  /** id сцены-цели */
  to: string
  /** свободная подпись на стрелке */
  label?: string
}
