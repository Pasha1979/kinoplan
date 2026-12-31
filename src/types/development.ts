/** Разработка проекта: персонажи, локации, синопсис — живёт на уровне проекта */

export type DevCharacterType = 'main' | 'secondary' | 'episodic' | 'stock'

/** Тип отношения между персонажами */
export type DevRelationType = 'ally' | 'antagonist' | 'family' | 'love' | 'friend' | 'enemy' | 'colleague' | 'boss' | 'mentor' | 'rival' | 'other'

/** Отношение персонажа к другому персонажу библии (legacy-поле, мигрирует в dev.relations) */
export interface DevRelationship {
  id: string
  type: DevRelationType
  /** id целевого персонажа из библии */
  targetId: string
  /** комментарий к связи (например «старший брат») */
  note?: string
  /** что связь вытаскивает из персонажа (например, вызывает его жестокость) */
  pressurePoint?: string
}

/** T-363: одно направление отношения — что `a` думает/чувствует про `b` */
export interface DevRelationDir {
  type: DevRelationType
  /** свободный комментарий («старший брат», «бывший напарник») */
  note?: string
  /** что связь вытаскивает из персонажа (вызывает жестокость, заставляет лгать) */
  pressurePoint?: string
}

/** T-363: связь между парой персонажей — ОДНО ребро на пару.
 *  Метки по направлениям независимы и асимметричны:
 *  Марк→Петрович «враг», а Петрович→Марк может быть «друг» или отсутствовать. */
export interface DevRelation {
  id: string
  /** id персонажа — конец A */
  a: string
  /** id персонажа — конец B */
  b: string
  /** что a думает про b (необязательно — связь может быть односторонней) */
  aToB?: DevRelationDir
  /** что b думает про a */
  bToA?: DevRelationDir
  /** переопределённый цвет ребра; без него — авто по типу связи */
  color?: string
}

export interface DevCharacter {
  id: string
  /** Имя персонажа — капслок, как в тексте (ИВАН, АННА-МАРИЯ) */
  name: string
  /** Тип персонажа */
  type: DevCharacterType
  /** Описание: кто он, драматическая функция */
  description?: string
  /** Запоминающаяся деталь — одно физическое свойство, которое отличает (шрам, очки, характерная одежда) */
  distinctiveDetail?: string
  /** Арка: откуда → куда меняется (общая) */
  arc?: string
  /** Арка по актам */
  arcAct1?: string
  arcAct2?: string
  arcAct3?: string
  /** Персонаж «на серию» — номер серии, иначе общий на проект */
  episodeTag?: number
  /** ID сцен, где персонаж реально появляется (авто-привязка из текста) */
  sceneIds?: string[]
  /** Ручной порядок при сортировке «драг» */
  order?: number
  /** Возраст персонажа */
  age?: string
  /** Профессия/род занятий */
  profession?: string
  /** Внешность — для кастинга */
  appearance?: string
  /** Характер/темперамент */
  temperament?: string
  /** Прототип / референс (реальный человек, актёр) */
  prototype?: string
  /** Желание/цель персонажа */
  desire?: string
  /** Скрытый недостаток — внутренний дефицит, о котором персонаж не знает или отказывается признать */
  need?: string
  /** Травма — прошлое событие, которое сформировало недостаток */
  wound?: string
  /** Ставки — что теряет персонаж при провале (на его языке) */
  stakes?: string
  /** Противоречие — черта, которая спорит с остальным */
  contradiction?: string
  /** Страх/слабость */
  fear?: string
  /** Секрет — что скрывает */
  secret?: string
  /** Центральный конфликт персонажа */
  conflict?: string
  /** Голос — как говорит: словарный запас, ритм, что никогда не скажет вслух */
  voice?: string
  /** Привычка под давлением — жест, объект, к которому прикасается в стрессе */
  habitUnderPressure?: string
  /** Образец диалога — одна реплика, показывающая манеру речи */
  voiceSample?: string
  /** Отношения с другими персонажами библии */
  relationships?: DevRelationship[]
}

export interface DevLocation {
  id: string
  /** Название локации — как в шапках (КВАРТИРА ИВАНА, УЛИЦА ПУШКИНА) */
  name: string
  /** Описание локации */
  description?: string
  /** ID сцен, где локация встречается (авто-привязка) */
  sceneIds?: string[]
  /** Ручной порядок при сортировке «драг» */
  order?: number
  /** Атмосфера/тон локации */
  atmosphere?: string
  /** Ключевой реквизит в сценах */
  props?: string
}

export interface DevSynopsis {
  /** Логлайн — 1 предложение: герой + желание + препятствие */
  logline?: string
  /** Синопсис — абзац */
  synopsis?: string
  /** Полный текст разработки — свободные заметки */
  notes?: string
}

/** Папка-контейнер для группировки персонажей/локаций (как группы в «Карточках») */
export interface DevFolder {
  id: string
  name: string
  color: string
  /** 'chars' | 'locs' — для какой под-вкладки папка */
  kind: 'chars' | 'locs'
  /** ID элементов внутри папки */
  itemIds: string[]
  collapsed?: boolean
}

/** Статус серии в плане посерийника */
export type DevEpisodeStatus = 'idea' | 'planned' | 'drafting' | 'done'

/** Запланированная сцена — пишется ДО сценария.
 *  text — что происходит (1–2 предложения), note — зачем/значимость.
 *  T-354: связь с реальной сценей сценария (sceneId = UUID sceneHeader). */
export interface DevPlannedScene {
  id: string
  /** T-355: тип пункта — scene (пушится) / sequence (разделитель) / act (граница акта) / note (референс). undefined = 'scene' */
  kind?: 'scene' | 'sequence' | 'act' | 'note' | 'teaser'
  text: string
  note?: string
  /** T-355: теги — id персонажей (dev.characters) и локаций (dev.locations) */
  charTags?: string[]
  locTag?: string
  /** UUID реальной сцены в Script.scenes — проставляется при пуше или ручной привязке */
  sceneId?: string
  /** id Script'а-владельца сцены (для серий — script с episodeNumber) */
  scriptId?: string
  /** слепок text на момент последнего пуша — детект «план изменился» */
  pushedText?: string
  /** слепок note на момент последнего пуша */
  pushedNote?: string
  /** T-356: биты сцены — под-пункты («мы узнаём что…», «знакомимся с…»).
   *  При пуше попадают в промпт «ПЛАН: …» списком. */
  beats?: string[]
  /** T-360: ручная оценка хронометража пункта (сек) — перекрывает авто-оценку
   *  по битам в «Ленте минут». */
  estSec?: number
  /** T-361: сюжетные линии пункта — id из dev.storylines. Несколько линий допустимы */
  lineTags?: string[]
  /** T-361: линии на уровне битов — beatLines[i] = id линий бита beats[i]
   *  (параллельный массив; держать синхронно с beats при вставке/удалении) */
  beatLines?: (string[] | undefined)[]
}

/** Серия в плане посерийника — «заявка» проекта, пишется ДО сценария.
 *  number совпадает с episodeNumber Script-серии, когда та появится. */
export interface DevEpisode {
  /** Номер серии (1..N) */
  number: number
  /** Рабочее название серии — пусто = «Серия N» */
  title?: string
  /** Логлайн серии — 1–2 предложения */
  logline?: string
  /** Синопсис серии (~100–200 слов): ситуация → попытка → поворот → исход */
  synopsis?: string
  /** Исход серии: чем закончилась и какой крючок остался */
  outcome?: string
  status?: DevEpisodeStatus
  /** T-356: структурированный задел серии — редактируемые заметки автора */
  protagonist?: string
  goal?: string
  obstacle?: string
  arc?: string
  notes?: string
  /** План сцен серии — scene-by-scene outline до написания сценария */
  scenePlan?: DevPlannedScene[]
}

/** T-361: сюжетная линия — именованная нить истории (цвет для чипов/матрицы) */
export interface DevStoryline {
  id: string
  name: string
  color: string
  /** о чём линия: точка входа, что раскрывает, чем закрывается */
  description?: string
}

export interface ProjectDevelopment {
  characters: DevCharacter[]
  locations: DevLocation[]
  synopsis: DevSynopsis
  /** T-361: сюжетные линии проекта — тегируются на пунктах и битах плана */
  storylines?: DevStoryline[]
  /** Папки персонажей и локаций */
  folders?: DevFolder[]
  /** План серий посерийника — карточки с синопсисами, не привязаны к тексту */
  episodes?: DevEpisode[]
  /** T-356: несохранённые черновики серий (номер → редактируемый срез полей).
   *  Persist в проекте — переживает перезагрузку; снимается при «Сохранить». */
  episodeDrafts?: Record<number, Partial<DevEpisode>>
  /** T-356: номера серий, убранные из посерийника вручную.
   *  Дырки в нумерации допустимы (решение по брифингу): серия уходит из списка,
   *  её сценарий/сцены не трогаются. Восстановление — из списка удалённых. */
  removedEpisodes?: number[]
  /** План сцен для НЕсериального проекта (фильм) — аналог scenePlan серии.
   *  У сериалов план сцен живёт внутри каждой DevEpisode. */
  scenePlan?: DevPlannedScene[]
  /** T-363: граф отношений — одно ребро на пару персонажей, метки по направлениям.
   *  Мигрируется из legacy char.relationships при первом чтении карты. */
  relations?: DevRelation[]
  /** T-363: позиции узлов карты отношений (persist, координаты канваса) */
  relMapPos?: Record<string, { x: number; y: number }>
}
