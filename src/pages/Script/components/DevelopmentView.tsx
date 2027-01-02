import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  Users, MapPin, FileText, ListTree, Plus, Trash2, Sparkles, X,
  Search, FolderPlus, Folder, ArrowUpDown, ChevronDown, ChevronUp, Type, GripVertical,
  List, LayoutGrid, Rows3, Download, Send, Spline, Link2, RotateCcw, Maximize2, Expand, Minimize2,
} from 'lucide-react'
import type { Scene } from '../../../types/scene'
import type {
  DevCharacter, DevCharacterType, DevEpisode, DevEpisodeStatus, DevFolder, DevLocation, DevPlannedScene, DevRelation, DevRelationDir, DevRelationType, DevStoryline, DevSynopsis, ProjectDevelopment,
} from '../../../types/development'
import { extractSceneHtml } from './sceneHtmlOps'
import { orderedSceneIds, sceneActionTexts } from './planPush'
import { SceneTextEditor } from './SceneDetailModal'
import { findCharDuplicates, norm, type DupPair } from './charMerge'
import { mergeImportedNames } from './devImport'
import { sceneCastNames } from '../../../utils/sceneCastSync'
import { formatDuration } from '../../../utils/sceneTiming'
import { SECONDS_PER_BEAT } from '../../../constants/scriptConstants'
import { findLocDuplicates, type LocDupPair } from './locMerge'
import { countDialogues } from './devDelete'
import { remapPlanTags } from './planTags'
import {
  LINE_COLORS, LINE_GAP_THRESHOLD, gapRuns, itemHasLine, itemLines,
  lineCountInPlan, lineStripGradient, nextLineColor, stripLineFromPlan,
} from '../../../utils/storylines'
import {
  SKELETON_TEMPLATES, buildSkeleton, parseScheme, skeletonFromPlan, type SkeletonKind,
} from '../../../utils/planSkeleton'
import {
  REL_TYPE_COLORS, dirOf, migrateRelations, otherEnd, pairKey, relColor,
  removeRel, setDir, stripCharFromRelations,
} from '../../../utils/relations'
import ContextMenu from '../../Home/ContextMenu'
import { useUiStore } from '../../../store/uiStore'

const CHAR_TYPES: Record<DevCharacterType, { l: string; c: string }> = {
  main:      { l: 'Главная',        c: '#fb923c' },
  secondary: { l: 'Второго плана',  c: '#818cf8' },
  episodic:  { l: 'Эпизодическая',  c: '#9ca3af' },
  stock:     { l: 'Типаж',          c: '#a78bfa' },
}
const EP_STATUS: Record<DevEpisodeStatus, { l: string; c: string }> = {
  idea:     { l: 'Идея',           c: '#9ca3af' },
  planned:  { l: 'Запланирована',  c: '#818cf8' },
  drafting: { l: 'В работе',       c: '#f59e0b' },
  done:     { l: 'Готова',         c: '#34d399' },
}
const FOLDER_COLORS = ['#fb923c', '#818cf8', '#34d399', '#f59e0b', '#a78bfa', '#ef4444'] as const
const REL_TYPES: Record<DevRelationType, string> = {
  ally: 'Союзник', antagonist: 'Антагонист', family: 'Семья', love: 'Любовь',
  friend: 'Друг', enemy: 'Враг', colleague: 'Коллега', boss: 'Начальник/подчинённый',
  mentor: 'Наставник/ученик', rival: 'Соперник', other: 'Другое',
}

type SortBy = 'manual' | 'alpha' | 'appearance' | 'scenes' | 'duration' | 'type'

interface DevelopmentViewProps {
  isDark: boolean
  scenes: Array<Scene & { _episode?: number }>
  isSerial?: boolean
  episodesCount?: number
  development: ProjectDevelopment | undefined
  onDevelopmentChange: (dev: ProjectDevelopment | ((prev: ProjectDevelopment) => ProjectDevelopment)) => void
  /** клик по сцене из выборки — переход в текст */
  onSceneClick?: (sceneId: string) => void
  /** HTML-контент скриптов по сериям — для редактирования сцен в выборке */
  contentsByEpisode?: Record<number, string>
  scriptFormat?: 'russian' | 'hollywood' | 'custom'
  onSaveSceneHtml?: (scene: Scene, html: string) => void
  /** T-133: слияние персонажей — имя заменяется и в тексте сценария */
  onMergeCharacters?: (keepId: string, dropId: string) => void
  /** слияние локаций — название заменяется в шапках и scene.location */
  onMergeLocations?: (keepId: string, dropId: string) => void
  /** переименование персонажа — имя заменяется в тексте, составах и справочнике */
  onRenameCharacter?: (id: string, newName: string) => void
  /** переименование локации — название заменяется в шапках и scene.location */
  onRenameLocation?: (id: string, newName: string) => void
  /** удаление персонажа — имя убирается из составов сцен в тексте;
   *  removeDialogues=true стирает и реплики */
  onDeleteCharacter?: (id: string, removeDialogues: boolean) => void
  /** удаление локации — название убирается из шапок сцен в тексте */
  onDeleteLocation?: (id: string) => void
  /** T-354: план сцен → сценарий (episode=null — план фильма) */
  onPushPlanScene?: (episode: number | null, itemId: string) => void
  onUpdatePlanScene?: (episode: number | null, itemId: string) => void
  onLinkPlanScene?: (episode: number | null, itemId: string, sceneId: string | null) => void
  /** B-1: внешний фокус — открыть закладку «Поэпизодник» на нужной серии
   *  (кнопка «Открыть в Разработке» в план-доке редактора); seq — триггер эффекта */
  devFocus?: { episode: number | null; seq: number } | null
  /** T-355/P1: ручная синхронизация порядка сцен сценария с планом */
  onPlanOrderSync?: (episode: number | null) => void
  /** T-360: целевой хронометраж серии/фильма (мин) — Лента минут */
  targetMinutes?: number
}

const uid = () => `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
const emptyDev: ProjectDevelopment = { characters: [], locations: [], synopsis: {}, folders: [] }

// T-350: закладка «картотеки» — модульный компонент (inner-component
// пересоздавался каждый рендер → ремоунт табов)
function DevSubTab({ active, onClick, icon, label, color, panelBg, border }: {
  active: boolean; onClick: () => void; icon: React.ReactNode; label: string
  color: string; panelBg: string; border: string
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 text-sm font-medium transition-all relative kp-hover"
      style={{
        padding: '11px 22px',
        color: active ? '#fb923c' : color,
        background: active ? panelBg : 'transparent',
        borderTopLeftRadius: 10,
        borderTopRightRadius: 10,
        borderTop: `1px solid ${active ? border : 'transparent'}`,
        borderLeft: `1px solid ${active ? border : 'transparent'}`,
        borderRight: `1px solid ${active ? border : 'transparent'}`,
        borderBottom: 'none',
        marginBottom: -1,
        zIndex: active ? 1 : 0,
        fontWeight: active ? 600 : 500,
      }}
    >
      {icon}{label}
    </button>
  )
}

function DevelopmentView({ isDark, scenes, isSerial, episodesCount, development, onDevelopmentChange, onSceneClick, contentsByEpisode = {}, scriptFormat = 'russian', onSaveSceneHtml, onMergeCharacters, onMergeLocations, onRenameCharacter, onRenameLocation, onDeleteCharacter, onDeleteLocation, onPushPlanScene, onUpdatePlanScene, onLinkPlanScene, onPlanOrderSync, devFocus, targetMinutes }: DevelopmentViewProps) {
  const [tab, setTab] = useState<'chars' | 'locs' | 'synopsis' | 'episodes' | 'plan' | 'lines'>('chars')
  const [editChar, setEditChar] = useState<DevCharacter | 'new' | null>(null)
  const [selectedEpisode, setSelectedEpisode] = useState<number | null>(null)
  const [editLoc, setEditLoc] = useState<DevLocation | 'new' | null>(null)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<DevCharacterType | 'all'>('all')
  const [epFilter, setEpFilter] = useState<number | 'all'>('all')
  const [sortBy, setSortBy] = useState<SortBy>('appearance')
  const [folderFilter, setFolderFilter] = useState<string | 'all' | 'none'>('all')
  const [folderCtx, setFolderCtx] = useState<{ x: number; y: number; kind: 'chars' | 'locs'; itemId: string } | null>(null)
  const [newFolderName, setNewFolderName] = useState('')
  const [showNewFolder, setShowNewFolder] = useState(false)
  const [dragItemId, setDragItemId] = useState<string | null>(null)
  const [scenesList, setScenesList] = useState<{ title: string; color: string; sceneIds: string[] } | null>(null)
  const [noScenesOnly, setNoScenesOnly] = useState(false)
  // T-363: вид Персонажей — сетка карточек или карта отношений
  const [charsView, setCharsView] = useState<'grid' | 'map'>('grid')
  const [dupPairs, setDupPairs] = useState<DupPair[] | null>(null)
  // Ручное слияние (персонажи и локации): ПКМ «Объединить с…» → выбор цели → модал имени
  const [mergeSource, setMergeSource] = useState<{ kind: 'chars' | 'locs'; id: string; name: string } | null>(null)
  const [mergeConfirm, setMergeConfirm] = useState<{ kind: 'chars' | 'locs'; a: { id: string; name: string }; b: { id: string; name: string } } | null>(null)
  // Переименование через ПКМ — меняет имя и в тексте сценария
  const [renameTarget, setRenameTarget] = useState<{ kind: 'chars' | 'locs'; id: string; name: string } | null>(null)
  const [renameValue, setRenameValue] = useState('')
  // Удаление с пропихом в текст: подтверждение со счётчиками и выбором действия
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'chars' | 'locs'; id: string; name: string; scenes: number; replicas: number } | null>(null)
  const [locNoScenesOnly, setLocNoScenesOnly] = useState(false)
  const [locDupPairs, setLocDupPairs] = useState<LocDupPair[] | null>(null)
  const groupLocs = useUiStore((s) => s.devLocGrouping)
  const setGroupLocs = useUiStore((s) => s.toggleDevLocGrouping)

  const dev = development ?? emptyDev
  const folders = dev.folders ?? []

  /* T-363: ленивая миграция legacy char.relationships → dev.relations.
   *  Одно ребро на пару, встречные записи схлопываются в два направления;
   *  источник (relationships) зачищается — граф становится единственной правдой. */
  useEffect(() => {
    if (!development || development.relations !== undefined) return
    onDevelopmentChange((cur) => {
      if (cur.relations !== undefined) return cur
      const { relations } = migrateRelations(cur.characters ?? [], undefined, () => uid())
      const characters = cur.characters.map((c) => (c.relationships ? { ...c, relationships: undefined } : c))
      return { ...cur, relations, characters }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [development?.relations])

  const relations = dev.relations ?? []
  /** Рёбра, которых касается персонаж (для счётчика «N связей») */
  const relsOf = (charId: string) => relations.filter((r) => r.a === charId || r.b === charId)
  /** Поставить/снять направление связи; ребро без меток исчезает */
  const setRelDir = (from: string, to: string, dir: DevRelationDir | undefined) =>
    setDev((cur) => ({ relations: setDir(cur.relations ?? [], from, to, dir, () => uid()) }))
  const patchRel = (id: string, patch: Partial<DevRelation>) =>
    setDev((cur) => ({ relations: (cur.relations ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)) }))
  const delRel = (id: string) =>
    setDev((cur) => ({ relations: removeRel(cur.relations ?? [], id) }))
  /* T-356: setDev — функциональный апдейт: патч накатывается на СВЕЖЕЕ состояние
   *  стора (onDevelopmentChange принимает (prev)=>next). Раньше последовательные
   *  setDev в одном handler затирали друг друга — второй читал устаревший dev
   *  render-скупа и перезаписывал development без изменений первого. */
  const setDev = (patch: Partial<ProjectDevelopment> | ((cur: ProjectDevelopment) => Partial<ProjectDevelopment>)) =>
    onDevelopmentChange((cur) => ({ ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) }))

  const textPrimary = isDark ? '#f1f5f9' : '#111827'
  const textSecondary = isDark ? '#9ca3af' : '#6b7280'
  const cardBg = isDark ? '#13132a' : '#ffffff'
  const border = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'
  const fieldBg = isDark ? 'rgba(255,255,255,0.05)' : '#f5f5f5'

  /* ── Карты из текста: имя → сцены (ключи — norm(), как в charMerge/авто-синке) ── */
  // B-4: присутствие = состав/реплики (cast+dialogCharacters) ИЛИ ручной тег
  // в Разбивке (breakdownElements категории cast/locations). Упоминание в
  // тексте действия сознательно НЕ считается («Борис звонит Диме» — Димы нет)
  const charNamesInText = useMemo(() => {
    const map = new Map<string, string[]>()
    scenes.forEach((sc) => {
      sceneCastNames(sc).forEach((n) => {
        const key = norm(n)
        if (!key) return
        const cur = map.get(key) ?? []
        if (!cur.includes(sc.id)) cur.push(sc.id)
        map.set(key, cur)
      })
    })
    return map
  }, [scenes])

  const locNamesInText = useMemo(() => {
    const map = new Map<string, string[]>()
    const add = (key: string, sceneId: string) => {
      const cur = map.get(key) ?? []
      if (!cur.includes(sceneId)) cur.push(sceneId)
      map.set(key, cur)
    }
    scenes.forEach((sc) => {
      const loc = norm(sc.location || '')
      const sub = norm(sc.sublocation || '')
      if (loc) {
        add(loc, sc.id) // родитель — все сцены с подлокациями
        if (sub) add(`${loc}.${sub}`, sc.id) // полный путь — только свои
      }
      ;(sc.breakdownElements || [])
        .filter((e) => e.category === 'locations')
        .forEach((e) => { const n = norm(e.name); if (n) add(n, sc.id) })
    })
    return map
  }, [scenes])

  /* Экранное время: сумма длительности сцен */
  const sceneDur = useMemo(() => {
    const m = new Map<string, number>()
    scenes.forEach((s) => m.set(s.id, s.manualDuration ?? s.duration ?? 0))
    return m
  }, [scenes])
  const durOf = (ids: string[]) => ids.reduce((a, id) => a + (sceneDur.get(id) ?? 0), 0)

  const liveSceneIds = useMemo(() => new Set(scenes.map((s) => s.id)), [scenes])
  // B-4: живая карта по тексту — источник истины; stored sceneIds — фолбэк,
  // фильтруем по существующим сценам (могли устареть/указывать на удалённые)
  const charSceneIds = (c: DevCharacter) =>
    charNamesInText.get(norm(c.name)) ?? (c.sceneIds ?? []).filter((id) => liveSceneIds.has(id))
  const locSceneIds = (l: DevLocation) =>
    locNamesInText.get(norm(l.name)) ?? (l.sceneIds ?? []).filter((id) => liveSceneIds.has(id))
  const charSceneCount = (c: DevCharacter) => charSceneIds(c).length
  const locSceneCount = (l: DevLocation) => locSceneIds(l).length

  // «Удалить…» — из контекст-меню или карточки: «сирота» без упоминаний стирается молча,
  // иначе открывается диалог-предупреждение (реплики/шапки/составы сцен)
  const requestDelete = (kind: 'chars' | 'locs', item: DevCharacter | DevLocation) => {
    const withoutItem = (f: DevFolder) => ({ ...f, itemIds: f.itemIds.filter((x) => x !== item.id) })
    if (kind === 'chars') {
      const c = item as DevCharacter
      const scenesN = charSceneIds(c).length
      const replicas = countDialogues(Object.values(contentsByEpisode), c.name)
      if (scenesN === 0 && replicas === 0) {
        setDev({
          characters: dev.characters.filter((x) => x.id !== c.id), folders: folders.map(withoutItem),
          relations: stripCharFromRelations(relations, c.id),
          relMapPos: Object.fromEntries(Object.entries(dev.relMapPos ?? {}).filter(([k]) => k !== c.id)),
          ...(remapPlanTags(dev, { [c.id]: null }) ?? {}),
        })
      } else {
        setDeleteTarget({ kind, id: c.id, name: c.name, scenes: scenesN, replicas })
      }
    } else {
      const l = item as DevLocation
      const scenesN = locSceneIds(l).length
      if (scenesN === 0) {
        setDev({ locations: dev.locations.filter((x) => x.id !== l.id), folders: folders.map(withoutItem), ...(remapPlanTags(dev, {}, { [l.id]: null }) ?? {}) })
      } else {
        setDeleteTarget({ kind, id: l.id, name: l.name, scenes: scenesN, replicas: 0 })
      }
    }
  }

  /* Порядок появления = индекс первой сцены в массиве scenes */
  const sceneOrder = useMemo(() => {
    const m = new Map<string, number>()
    scenes.forEach((s, i) => m.set(s.id, i))
    return m
  }, [scenes])
  const firstAppearance = (ids: string[]) =>
    ids.reduce((min, id) => Math.min(min, sceneOrder.get(id) ?? Infinity), Infinity)

  /* ── Импорт ── */
  // T-278: иммутабельно — элементы стора заморожены (immer), мутация бросала TypeError
  // ── Посерийник: план серий (питч до сценария) ──
  const episodeNumbers = useMemo(() => {
    const removed = new Set(dev.removedEpisodes ?? [])
    const nums = new Set<number>()
    for (let i = 1; i <= (episodesCount || 0); i++) if (!removed.has(i)) nums.add(i)
    for (const e of dev.episodes ?? []) if (!removed.has(e.number)) nums.add(e.number)
    for (const s of scenes) if (!removed.has(s._episode ?? 1)) nums.add(s._episode ?? 1)
    // T-358: черновики тоже считаются сериями — «+ серия» видна в списке до первого сохранения
    for (const n of Object.keys(dev.episodeDrafts ?? {})) {
      const num = Number(n)
      if (!removed.has(num)) nums.add(num)
    }
    return [...nums].sort((a, b) => a - b)
  }, [episodesCount, dev.episodes, dev.episodeDrafts, dev.removedEpisodes, scenes])

  const epStats = useMemo(() => {
    const m = new Map<number, { scenes: number; seconds: number; hasText: boolean }>()
    const blank = () => ({ scenes: 0, seconds: 0, hasText: false })
    for (const s of scenes) {
      const n = s._episode ?? 1
      const cur = m.get(n) ?? blank()
      cur.scenes += 1
      cur.seconds += s.manualDuration ?? s.duration ?? 0
      m.set(n, cur)
    }
    for (const [n, html] of Object.entries(contentsByEpisode)) {
      if (html?.trim()) {
        const cur = m.get(Number(n)) ?? blank()
        cur.hasText = true
        m.set(Number(n), cur)
      }
    }
    return m
  }, [scenes, contentsByEpisode])

  const saveEpisode = (ep: DevEpisode) => {
    setDev((cur) => {
      const list = cur.episodes ?? []
      const exists = list.some((e) => e.number === ep.number)
      const drafts = { ...(cur.episodeDrafts ?? {}) }
      delete drafts[ep.number]
      return {
        episodes: exists
          ? list.map((e) => (e.number === ep.number ? ep : e))
          : [...list, ep].sort((a, b) => a.number - b.number),
        episodeDrafts: drafts,
      }
    })
  }

  /* T-358: рабочая версия серии — сохранённое + наложенный черновик */
  const mergedEpisode = (n: number): DevEpisode => {
    const saved = dev.episodes?.find((e) => e.number === n) ?? ({ number: n } as DevEpisode)
    const draft = dev.episodeDrafts?.[n]
    return draft ? ({ ...saved, ...draft, number: n } as DevEpisode) : saved
  }
  const cleanScenePlan = (p: DevPlannedScene[]) =>
    p.filter((x) => x.text.trim()).map((x) => {
      // чистим beats и beatLines ПАРАЛЛЕЛЬНО — beatLines[i] описывает beats[i]
      const kept = (x.beats ?? []).map((b, i) => ({ b, i })).filter((o) => o.b.trim())
      return {
        ...x,
        text: x.text.trim(),
        note: x.note?.trim() || undefined,
        beats: kept.map((o) => o.b.trim()),
        ...(x.beatLines ? { beatLines: kept.map((o) => x.beatLines![o.i]) } : {}),
      }
    })
  /* Сохранить серию из Поэпизодника: merged-данные + чистка плана */
  const saveEpisodeMerged = (n: number) => {
    const ep = mergedEpisode(n)
    saveEpisode({ ...ep, scenePlan: ep.scenePlan?.length ? cleanScenePlan(ep.scenePlan) : undefined })
  }

  /* T-356: черновик серии — persist в dev.episodeDrafts, переживает перезагрузку */
  const setEpDraft = (n: number, patch: Partial<DevEpisode>) => {
    setDev((cur) => ({
      episodeDrafts: { ...(cur.episodeDrafts ?? {}), [n]: { ...(cur.episodeDrafts?.[n] ?? {}), ...patch } },
    }))
  }

  /* T-361: сюжетные линии — общие для всего проекта; фильтр живёт здесь,
   * чтобы матрица «Линии» могла открыть серию сразу с фильтром */
  const storylines = dev.storylines ?? []
  const [lineFilter, setLineFilter] = useState<Set<string>>(new Set())
  const addStoryline = (name: string): DevStoryline => {
    // первый свободный цвет палитры — иначе после удаления линии новый цвет может совпасть с существующим
    const used = new Set(storylines.map((l) => l.color))
    const color = LINE_COLORS.find((c) => !used.has(c)) ?? nextLineColor(storylines.length)
    const line: DevStoryline = { id: uid(), name: name.trim(), color }
    setDev((cur) => ({ storylines: [...(cur.storylines ?? []), line] }))
    return line
  }
  const updateStoryline = (id: string, patch: Partial<DevStoryline>) =>
    setDev((cur) => ({ storylines: (cur.storylines ?? []).map((l) => l.id === id ? { ...l, ...patch } : l) }))
  const moveStoryline = (id: string, dir: -1 | 1) =>
    setDev((cur) => {
      const arr = [...(cur.storylines ?? [])]
      const i = arr.findIndex((l) => l.id === id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= arr.length) return {}
      const [l] = arr.splice(i, 1)
      arr.splice(j, 0, l)
      return { storylines: arr }
    })
  /* Удаление линии: теги снимаются со всех планов — фильм, серии и черновики */
  const removeStoryline = (id: string) => {
    const l = storylines.find((x) => x.id === id)
    if (!l) return
    if (!window.confirm(`Удалить линию «${l.name}»? Теги снимутся со всех пунктов и битов.`)) return
    setDev((cur) => ({
      storylines: (cur.storylines ?? []).filter((x) => x.id !== id),
      scenePlan: stripLineFromPlan(cur.scenePlan, id),
      episodes: cur.episodes?.map((e) => ({ ...e, scenePlan: stripLineFromPlan(e.scenePlan, id) })),
      episodeDrafts: cur.episodeDrafts
        ? Object.fromEntries(Object.entries(cur.episodeDrafts).map(([n, d]) => [n, { ...d, scenePlan: stripLineFromPlan(d.scenePlan, id) }]))
        : cur.episodeDrafts,
    }))
    setLineFilter((s) => new Set([...s].filter((x) => x !== id)))
  }

  /* T-362: серии-доноры для «Как в серии N» — все кроме текущей, с границами в плане */
  const skeletonEpisodes = isSerial && selectedEpisode != null
    ? episodeNumbers
        .filter((m) => m !== selectedEpisode)
        .map((m) => ({ n: m, title: mergedEpisode(m).title, items: mergedEpisode(m).scenePlan ?? [] }))
        .filter((e) => e.items.some((p) => (p.kind ?? 'scene') !== 'scene'))
    : undefined
  /* T-356: удаление серии — только задел; сценарий/сцены серии не трогаем.
   *  Запрет при сценах/тексте — сначала очистить сценарий серии. Дырки в номерах допустимы. */
  const episodeHasContent = (n: number) => {
    const st = epStats.get(n)
    return !!(st && (st.scenes > 0 || st.hasText))
  }
  const removeEpisode = (n: number) => {
    if (episodeHasContent(n)) return
    const ep = dev.episodes?.find((e) => e.number === n)
    const hasPayload = !!(ep && (ep.title || ep.logline || ep.synopsis || ep.outcome || ep.scenePlan?.length))
    if (hasPayload && !window.confirm(`Удалить задел «Серия ${n}» (логлайн, синопсис, план сцен)? Сценарий не затрагивается.`)) return
    setDev((cur) => {
      const drafts = { ...(cur.episodeDrafts ?? {}) }
      delete drafts[n]
      return {
        episodes: (cur.episodes ?? []).filter((e) => e.number !== n),
        episodeDrafts: drafts,
        removedEpisodes: [...(cur.removedEpisodes ?? []), n].sort((a, b) => a - b),
      }
    })
    if (selectedEpisode === n) setSelectedEpisode(null)
  }
  const restoreEpisode = (n: number) => {
    setDev((cur) => ({ removedEpisodes: (cur.removedEpisodes ?? []).filter((x) => x !== n) }))
  }

  const importChars = () => {
    setDev({
      characters: mergeImportedNames(dev.characters, charNamesInText,
        (name, sceneIds) => ({ id: uid(), name, type: 'secondary', sceneIds })),
    })
  }
  const importLocs = () => {
    setDev({
      locations: mergeImportedNames(dev.locations, locNamesInText,
        (name, sceneIds) => ({ id: uid(), name, sceneIds })),
    })
  }

  /* ── Фильтры + сортировка ── */
  const applySearch = (name: string) => !search || name.toLowerCase().includes(search.toLowerCase())
  const applyFolder = (id: string, kind: 'chars' | 'locs') => {
    if (folderFilter === 'all') return true
    if (folderFilter === 'none') return !folders.some((f) => f.kind === kind && f.itemIds.includes(id))
    const f = folders.find((x) => x.id === folderFilter)
    return f ? f.itemIds.includes(id) : true
  }

  const filteredChars = useMemo(() => {
    let list = dev.characters
      .filter((c) => applySearch(c.name))
      .filter((c) => typeFilter === 'all' || c.type === typeFilter)
      .filter((c) => epFilter === 'all' || c.episodeTag === epFilter)
      .filter((c) => applyFolder(c.id, 'chars'))
      .filter((c) => !noScenesOnly || charSceneCount(c) === 0)
    const by = {
      manual: (a: DevCharacter, b: DevCharacter) => (a.order ?? 999) - (b.order ?? 999),
      alpha: (a: DevCharacter, b: DevCharacter) => a.name.localeCompare(b.name, 'ru'),
      appearance: (a: DevCharacter, b: DevCharacter) => firstAppearance(charSceneIds(a)) - firstAppearance(charSceneIds(b)),
      scenes: (a: DevCharacter, b: DevCharacter) => charSceneCount(b) - charSceneCount(a),
      duration: (a: DevCharacter, b: DevCharacter) => durOf(charSceneIds(b)) - durOf(charSceneIds(a)),
      type: (a: DevCharacter, b: DevCharacter) =>
        (Object.keys(CHAR_TYPES).indexOf(a.type)) - (Object.keys(CHAR_TYPES).indexOf(b.type))
        || a.name.localeCompare(b.name, 'ru'),
    }[sortBy]
    return [...list].sort(by)
  }, [dev.characters, search, typeFilter, epFilter, sortBy, folderFilter, noScenesOnly, charNamesInText, scenes, folders])

  const filteredLocs = useMemo(() => {
    let list = dev.locations
      .filter((l) => applySearch(l.name))
      .filter((l) => applyFolder(l.id, 'locs'))
      .filter((l) => !locNoScenesOnly || locSceneCount(l) === 0)
    const by = {
      manual: (a: DevLocation, b: DevLocation) => (a.order ?? 999) - (b.order ?? 999),
      alpha: (a: DevLocation, b: DevLocation) => a.name.localeCompare(b.name, 'ru'),
      appearance: (a: DevLocation, b: DevLocation) => firstAppearance(locSceneIds(a)) - firstAppearance(locSceneIds(b)),
      scenes: (a: DevLocation, b: DevLocation) => locSceneCount(b) - locSceneCount(a),
      duration: (a: DevLocation, b: DevLocation) => durOf(locSceneIds(b)) - durOf(locSceneIds(a)),
      type: (a: DevLocation, b: DevLocation) => a.name.localeCompare(b.name, 'ru'),
    }[sortBy]
    return [...list].sort(by)
  }, [dev.locations, search, sortBy, folderFilter, locNoScenesOnly, locNamesInText, scenes, folders])

  /* ── Папки ── */
  const foldersOfKind = folders.filter((f) => f.kind === tab || (tab === 'chars' && f.kind === 'chars') || (tab === 'locs' && f.kind === 'locs'))
  const addFolder = (kind: 'chars' | 'locs', name: string) => {
    if (!name.trim()) return
    const color = FOLDER_COLORS[folders.filter((f) => f.kind === kind).length % FOLDER_COLORS.length]
    setDev({ folders: [...folders, { id: uid(), name: name.trim(), color, kind, itemIds: [] }] })
    setNewFolderName('')
    setShowNewFolder(false)
  }
  const removeFolder = (id: string) => setDev({ folders: folders.filter((f) => f.id !== id) })
  const toggleItemInFolder = (folderId: string, itemId: string) => {
    setDev({
      folders: folders.map((f) => f.id === folderId
        ? { ...f, itemIds: f.itemIds.includes(itemId) ? f.itemIds.filter((x) => x !== itemId) : [...f.itemIds, itemId] }
        : f),
    })
  }

  /* ── Драг-сортировка (manual) ── */
  const onCardDragStart = (id: string) => (e: React.DragEvent) => {
    if (sortBy !== 'manual') { e.preventDefault(); return }
    setDragItemId(id)
    e.dataTransfer.effectAllowed = 'move'
  }
  const onCardDrop = (targetId: string, kind: 'chars' | 'locs') => (e: React.DragEvent) => {
    e.preventDefault()
    if (!dragItemId || dragItemId === targetId) return
    const items = kind === 'chars' ? filteredChars : filteredLocs
    const ordered = items.map((x) => x.id)
    const from = ordered.indexOf(dragItemId)
    const to = ordered.indexOf(targetId)
    if (from < 0 || to < 0) return
    ordered.splice(to, 0, ...ordered.splice(from, 1))
    // T-333: под фильтром видимых меньше, чем всех — нумеровать order
    // только по видимым давало дубликаты (скрытые хранили старый order).
    // Видимые id вписываем в их же слоты полного списка в новом порядке,
    // скрытые остаются на месте → order уникален 0..n-1.
    const full = kind === 'chars' ? dev.characters : dev.locations
    const visibleSet = new Set(ordered)
    // полный список в ТЕКУЩЕМ эффективном порядке (order asc, stable) —
    // array order не совпадает с порядком отображения manual-сортировки
    const fullSorted = [...full].sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    let vi = 0
    const fullOrdered = fullSorted.map((x) => (visibleSet.has(x.id) ? ordered[vi++] : x.id))
    const orderMap = new Map(fullOrdered.map((id, i) => [id, i]))
    if (kind === 'chars') {
      setDev({ characters: dev.characters.map((c) => ({ ...c, order: orderMap.get(c.id) ?? (c.order ?? 999) })) })
    } else {
      setDev({ locations: dev.locations.map((l) => ({ ...l, order: orderMap.get(l.id) ?? (l.order ?? 999) })) })
    }
    setDragItemId(null)
  }

  // T-350: выбор вкладки — единый обработчик для DevSubTab
  const selectTab = (k: typeof tab) => { setTab(k); setFolderFilter('all'); setMergeSource(null); setMergeConfirm(null) }

  // B-1: внешний фокус — «Открыть в Разработке» из план-дока редактора.
  // Render-phase корректировка (идиома React вместо эффекта): при новом seq
  // переключаем закладку на Поэпизодник и выбираем серию
  const [appliedFocusSeq, setAppliedFocusSeq] = useState(0)
  if (devFocus && devFocus.seq !== appliedFocusSeq) {
    setAppliedFocusSeq(devFocus.seq)
    setTab('plan'); setFolderFilter('all'); setMergeSource(null); setMergeConfirm(null)
    if (isSerial && devFocus.episode != null) setSelectedEpisode(devFocus.episode)
  }

  const isContentTab = tab === 'chars' || tab === 'locs'
  const panelBg = isDark ? 'rgba(255,255,255,0.03)' : '#ffffff'
  /** Ховер-стандарт (карточки главной): оранжевая рамка+тень; у карточек — lift */
  const hovCls = isDark ? 'kp-hover' : 'kp-hover-light'
  const hovCardCls = isDark ? 'kp-hover-card' : 'kp-hover-card-light'

  return (
    <div className="flex-1 flex overflow-hidden" style={{ background: isDark ? '#0f0f20' : '#f5f5f5' }}>
      {/* ── Основной контент ── */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className={tab === 'episodes' || tab === 'lines' || (tab === 'plan' && isSerial) || (tab === 'chars' && charsView === 'map') ? 'space-y-5' : 'max-w-5xl mx-auto space-y-5'}>
          <h2 className="text-lg font-bold" style={{ color: textPrimary }}>Разработка</h2>

          {/* Закладки — язычки картотеки, активная срастается с панелью */}
          <div className="flex items-end gap-0.5 px-2">
            <DevSubTab active={tab === 'chars'} onClick={() => selectTab('chars')} icon={<Users size={15} />} label="Персонажи" color={textSecondary} panelBg={panelBg} border={border} />
            <DevSubTab active={tab === 'locs'} onClick={() => selectTab('locs')} icon={<MapPin size={15} />} label="Локации" color={textSecondary} panelBg={panelBg} border={border} />
            <DevSubTab active={tab === 'synopsis'} onClick={() => selectTab('synopsis')} icon={<FileText size={15} />} label="Синопсис" color={textSecondary} panelBg={panelBg} border={border} />
            {isSerial && (
              <DevSubTab active={tab === 'episodes'} onClick={() => selectTab('episodes')} icon={<ListTree size={15} />} label="Посерийник" color={textSecondary} panelBg={panelBg} border={border} />
            )}
            <DevSubTab active={tab === 'plan'} onClick={() => selectTab('plan')} icon={<ListTree size={15} />} label="Поэпизодник" color={textSecondary} panelBg={panelBg} border={border} />
            <DevSubTab active={tab === 'lines'} onClick={() => selectTab('lines')} icon={<Spline size={15} />} label="Линии" color={textSecondary} panelBg={panelBg} border={border} />
          </div>
          <div className="rounded-b-xl rounded-tr-xl p-4 space-y-5"
            style={{ background: panelBg, border: `1px solid ${border}` }}>

          {/* Панель: поиск + сортировка + тип + серия */}
          {isContentTab && (
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                <Search size={12} style={{ color: textSecondary }} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tab === 'chars' ? 'Персонаж…' : 'Локация…'}
                  className="bg-transparent outline-none text-xs w-36"
                  style={{ color: textPrimary }}
                />
                {search && <button className="kp-hover-icon transition-all" onClick={() => setSearch('')}><X size={11} style={{ color: textSecondary }} /></button>}
              </div>
              <DevSelect
                value={sortBy}
                onChange={(v) => setSortBy(v as SortBy)}
                isDark={isDark}
                width={170}
                icon={<ArrowUpDown size={11} style={{ color: textSecondary }} />}
                options={[
                  { v: 'appearance', l: 'По появлению' },
                  { v: 'alpha', l: 'По алфавиту' },
                  { v: 'scenes', l: 'Больше сцен' },
                  { v: 'duration', l: 'Больше времени' },
                  ...(tab === 'chars' ? [{ v: 'type', l: 'По типу роли' }] : []),
                  { v: 'manual', l: 'Вручную (драг)' },
                ]}
              />
              {tab === 'chars' && (
                <DevSelect
                  value={typeFilter}
                  onChange={(v) => setTypeFilter(v as DevCharacterType | 'all')}
                  isDark={isDark}
                  width={150}
                  options={[
                    { v: 'all', l: 'Все типы' },
                    ...Object.entries(CHAR_TYPES).map(([v, t]) => ({ v, l: t.l })),
                  ]}
                />
              )}
              {tab === 'chars' && isSerial && (
                <DevSelect
                  value={String(epFilter)}
                  onChange={(v) => setEpFilter(v === 'all' ? 'all' : Number(v))}
                  isDark={isDark}
                  width={130}
                  options={[
                    { v: 'all', l: 'Все серии' },
                    ...Array.from({ length: episodesCount || 8 }, (_, i) => ({ v: String(i + 1), l: `Серия ${i + 1}` })),
                  ]}
                />
              )}
            </div>
          )}

          {/* ── Персонажи ── */}
          {tab === 'chars' && (
            // клик в пустое место снимает режим «Объединить с…»
            <div className="space-y-4" onClick={() => mergeSource?.kind === 'chars' && setMergeSource(null)}>
              <div className="flex items-center flex-wrap" style={{ gap: 10 }}>
                <button onClick={() => setEditChar('new')}
                  className="flex items-center rounded-lg font-semibold hover:brightness-110 transition-all"
                  style={{ gap: 6, padding: '8px 14px', fontSize: 13, background: 'rgba(249,115,22,0.15)', color: '#fb923c', border: '1px solid rgba(249,115,22,0.3)' }}>
                  <Plus size={14} /> Персонаж
                </button>
                <button onClick={importChars}
                  className="flex items-center rounded-lg font-medium kp-hover transition-all"
                  style={{ gap: 6, padding: '8px 14px', fontSize: 13, color: textSecondary, border: `1px solid ${border}` }}
                  title="Собрать персонажей из текста сценария">
                  <Sparkles size={14} /> Импорт из текста ({charNamesInText.size})
                </button>
                {onMergeCharacters && (
                  <button onClick={() => setDupPairs(findCharDuplicates(dev.characters))}
                    className="flex items-center rounded-lg font-medium kp-hover transition-all"
                    style={{ gap: 6, padding: '8px 14px', fontSize: 13, color: textSecondary, border: `1px solid ${border}` }}
                    title="Найти похожие имена и объединить">
                    <Users size={14} /> Найти дубли
                  </button>
                )}
                <button
                  onClick={() => setNoScenesOnly(!noScenesOnly)}
                  className="rounded-full font-medium transition-all hover:brightness-110"
                  style={{
                    padding: '6px 12px',
                    fontSize: 12,
                    background: noScenesOnly ? 'rgba(249,115,22,0.2)' : 'transparent',
                    color: noScenesOnly ? '#fb923c' : textSecondary,
                    border: `1px ${noScenesOnly ? 'solid' : 'dashed'} ${noScenesOnly ? 'rgba(249,115,22,0.6)' : border}`,
                  }}
                  title="Показать только персонажей, которые не появляются ни в одной сцене">
                  Без сцен
                </button>
                {/* T-363: тумблер вида — карточки или граф отношений */}
                <button
                  onClick={() => setCharsView(charsView === 'grid' ? 'map' : 'grid')}
                  title={charsView === 'grid' ? 'Карта отношений — кто с кем связан' : 'Сетка карточек персонажей'}
                  className="relative flex items-center rounded-full transition-all"
                  style={{ background: fieldBg, border: `1px solid ${border}`, padding: 3, width: 88, height: 32 }}
                >
                  {/* бегунок */}
                  <span className="absolute rounded-full transition-all duration-200"
                    style={{
                      top: 3, bottom: 3,
                      left: charsView === 'grid' ? 3 : 'calc(50%)',
                      width: 'calc(50% - 3px)',
                      background: 'rgba(167,139,250,0.22)',
                      border: '1px solid rgba(167,139,250,0.65)',
                    }} />
                  <span className="flex-1 flex items-center justify-center relative z-10 transition-colors"
                    style={{ color: charsView === 'grid' ? '#a78bfa' : textSecondary }}>
                    <LayoutGrid size={14} />
                  </span>
                  <span className="flex-1 flex items-center justify-center relative z-10 transition-colors"
                    style={{ color: charsView === 'map' ? '#a78bfa' : textSecondary }}>
                    <Link2 size={14} />
                  </span>
                </button>
                <span style={{ fontSize: 12, color: textSecondary }}>{filteredChars.length} из {dev.characters.length}</span>
              </div>
              {mergeSource?.kind === 'chars' && (
                <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-[12px]"
                  style={{ background: 'rgba(129,140,248,0.12)', border: '1px dashed rgba(129,140,248,0.5)', color: '#a5b4fc' }}>
                  <Users size={13} />
                  <span>Объединение: кликните по персонажу, с которым слить «{mergeSource.name}»</span>
                  <button onClick={() => setMergeSource(null)} className="ml-auto flex items-center gap-1 hover:opacity-80" style={{ color: '#a5b4fc' }}>
                    <X size={12} /> Отмена
                  </button>
                </div>
              )}
              {charsView === 'map' ? (
                dev.characters.length === 0 ? (
                  <Empty text="Пусто — добавь или импортируй персонажей из текста" isDark={isDark} />
                ) : (
                  <RelationsMap
                    characters={dev.characters}
                    relations={relations}
                    positions={dev.relMapPos ?? {}}
                    onMoveChar={(id, p) => setDev((cur) => ({ relMapPos: { ...(cur.relMapPos ?? {}), [id]: p } }))}
                    onSetDir={setRelDir}
                    onPatchRel={patchRel}
                    onDelRel={delRel}
                    onEditChar={(id) => { const t = dev.characters.find((x) => x.id === id); if (t) setEditChar(t) }}
                    isDark={isDark}
                    textPrimary={textPrimary}
                    textSecondary={textSecondary}
                    cardBg={cardBg}
                    fieldBg={fieldBg}
                    border={border}
                  />
                )
              ) : filteredChars.length === 0 ? (
                <Empty text={dev.characters.length ? 'Никого не найдено по фильтрам' : 'Пусто — добавь или импортируй из текста'} isDark={isDark} />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredChars.map((c) => {
                    const t = CHAR_TYPES[c.type]
                    return (
                      <div
                        key={c.id}
                        draggable={sortBy === 'manual'}
                        onDragStart={onCardDragStart(c.id)}
                        onDragOver={(e) => sortBy === 'manual' && e.preventDefault()}
                        onDrop={onCardDrop(c.id, 'chars')}
                        onContextMenu={(e) => { e.preventDefault(); setFolderCtx({ x: e.clientX, y: e.clientY, kind: 'chars', itemId: c.id }) }}
                        className="rounded-xl p-4 cursor-pointer transition-all hover:-translate-y-0.5"
                        style={{
                          background: cardBg, borderRight: `1px solid ${border}`, borderBottom: `1px solid ${border}`, borderLeft: `1px solid ${border}`, borderTop: `2px solid ${t.c}`,
                          opacity: dragItemId === c.id ? 0.4 : 1,
                          cursor: sortBy === 'manual' ? 'grab' : 'pointer',
                          outline: mergeSource?.kind === 'chars' ? `2px ${c.id === mergeSource.id ? 'solid' : 'dashed'} rgba(129,140,248,0.6)` : undefined,
                        }}
                        onClick={() => {
                          if (mergeSource) {
                            if (mergeSource.kind === 'chars' && c.id !== mergeSource.id) {
                              setMergeConfirm({ kind: 'chars', a: mergeSource, b: { id: c.id, name: c.name } })
                            }
                            return
                          }
                          setEditChar(c)
                        }}
                      >
                        {mergeSource?.kind === 'chars' && c.id === mergeSource.id && (
                          <div className="text-[9px] font-bold uppercase tracking-wider mb-1.5" style={{ color: '#818cf8' }}>
                            объединяем этот — кликните второго
                          </div>
                        )}
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div>
                            <div className="text-sm font-bold" style={{ color: textPrimary }}>{c.name}</div>
                            {(c.age || c.profession || c.distinctiveDetail) && (
                              <div className="text-[10px] mt-0.5" style={{ color: textSecondary }}>
                                {[c.age, c.profession, c.distinctiveDetail].filter(Boolean).join(' · ')}
                              </div>
                            )}
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full font-semibold" style={{ background: `${t.c}22`, color: t.c }}>{t.l}</span>
                              {c.episodeTag != null && isSerial && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(99,102,241,0.15)', color: '#818cf8' }}>С{c.episodeTag}</span>
                              )}
                              {relsOf(c.id).length > 0 && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(52,211,153,0.12)', color: '#34d399' }}>
                                  {relsOf(c.id).length} {relsOf(c.id).length === 1 ? 'связь' : 'связи'}
                                </span>
                              )}
                              {(c.arcAct1 || c.arcAct2 || c.arcAct3) && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(251,146,60,0.12)', color: '#fb923c' }}>
                                  Арка по актам
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[10px]" style={{ color: charSceneCount(c) === 0 ? '#f59e0b' : textSecondary }}>
                              {charSceneCount(c) === 0 ? 'не в сценах' : `${charSceneCount(c)} сцен`}
                            </div>
                            <div className="text-[9px]" style={{ color: textSecondary }}>{Math.round(durOf(charSceneIds(c)) / 60)} мин</div>
                          </div>
                        </div>
                        {c.description && <p className="text-[11px] leading-snug mb-2 line-clamp-3" style={{ color: textSecondary }}>{c.description}</p>}
                        {c.desire && (
                          <p className="text-[10px] leading-snug mb-1 line-clamp-1" style={{ color: textPrimary }}>
                            <span style={{ color: '#fb923c' }}>Хочет:</span> {c.desire}
                          </p>
                        )}
                        {c.need && (
                          <p className="text-[10px] leading-snug mb-1 line-clamp-1" style={{ color: textPrimary }}>
                            <span style={{ color: '#818cf8' }}>Скрытый недостаток:</span> {c.need}
                          </p>
                        )}
                        {(c.stakes || c.wound) && (
                          <p className="text-[10px] leading-snug mb-1 line-clamp-1" style={{ color: textSecondary }}>
                            {c.stakes && <><span style={{ color: '#f59e0b' }}>Ставки:</span> {c.stakes}</>}
                            {c.stakes && c.wound && <span style={{ color: textSecondary }}> · </span>}
                            {c.wound && <><span style={{ color: '#f87171' }}>Травма:</span> {c.wound}</>}
                          </p>
                        )}
                        {c.contradiction && (
                          <p className="text-[10px] leading-snug mb-1 line-clamp-1" style={{ color: '#a78bfa' }}>
                            <span style={{ color: '#a78bfa' }}>Противоречие:</span> {c.contradiction}
                          </p>
                        )}
                        {(c.fear || c.secret) && (
                          <p className="text-[10px] leading-snug mb-1 line-clamp-1" style={{ color: textSecondary }}>
                            <span style={{ color: '#f87171' }}>{c.fear ? 'Боится:' : 'Скрывает:'}</span> {c.fear || c.secret}
                          </p>
                        )}
                        {c.voiceSample && (
                          <p className="text-[10px] leading-snug mb-1 line-clamp-2 italic" style={{ color: textSecondary }}>
                            «{c.voiceSample}»
                          </p>
                        )}
                        {c.arc && <p className="text-[10px] italic leading-snug mb-1 line-clamp-2" style={{ color: '#fb923c' }}>↳ {c.arc}</p>}
                        {(c.arcAct1 || c.arcAct2 || c.arcAct3) && (
                          <div className="text-[9px] leading-snug mt-1" style={{ color: textSecondary }}>
                            <span style={{ color: '#fb923c' }}>Арка:</span> {c.arcAct1 || '—'} → {c.arcAct2 || '—'} → {c.arcAct3 || '—'}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── Локации ── */}
          {tab === 'locs' && (
            // клик в пустое место снимает режим «Объединить с…»
            <div className="space-y-4" onClick={() => mergeSource?.kind === 'locs' && setMergeSource(null)}>
              <div className="flex items-center flex-wrap" style={{ gap: 10 }}>
                <button onClick={() => setEditLoc('new')}
                  className="flex items-center rounded-lg font-semibold hover:brightness-110 transition-all"
                  style={{ gap: 6, padding: '8px 14px', fontSize: 13, background: 'rgba(52,211,153,0.15)', color: '#34d399', border: '1px solid rgba(52,211,153,0.3)' }}>
                  <Plus size={14} /> Локация
                </button>
                <button onClick={importLocs}
                  className="flex items-center rounded-lg font-medium kp-hover transition-all"
                  style={{ gap: 6, padding: '8px 14px', fontSize: 13, color: textSecondary, border: `1px solid ${border}` }}
                  title="Собрать локации из шапок сцен">
                  <Sparkles size={14} /> Импорт из текста ({locNamesInText.size})
                </button>
                {onMergeLocations && (
                  <button onClick={() => setLocDupPairs(findLocDuplicates(dev.locations))}
                    className="flex items-center rounded-lg font-medium kp-hover transition-all"
                    style={{ gap: 6, padding: '8px 14px', fontSize: 13, color: textSecondary, border: `1px solid ${border}` }}
                    title="Найти похожие названия и объединить">
                    <MapPin size={14} /> Найти дубли
                  </button>
                )}
                <button
                  onClick={() => setLocNoScenesOnly(!locNoScenesOnly)}
                  className="rounded-full font-medium transition-all hover:brightness-110"
                  style={{
                    padding: '6px 12px',
                    fontSize: 12,
                    background: locNoScenesOnly ? 'rgba(52,211,153,0.2)' : 'transparent',
                    color: locNoScenesOnly ? '#34d399' : textSecondary,
                    border: `1px ${locNoScenesOnly ? 'solid' : 'dashed'} ${locNoScenesOnly ? 'rgba(52,211,153,0.6)' : border}`,
                  }}
                  title="Показать только локации, которые не появляются ни в одной сцене">
                  Без сцен
                </button>
                <button
                  onClick={() => setGroupLocs()}
                  className="rounded-full font-medium transition-all hover:brightness-110"
                  style={{
                    padding: '6px 12px',
                    fontSize: 12,
                    background: groupLocs ? 'rgba(52,211,153,0.2)' : 'transparent',
                    color: groupLocs ? '#34d399' : textSecondary,
                    border: `1px ${groupLocs ? 'solid' : 'dashed'} ${groupLocs ? 'rgba(52,211,153,0.6)' : border}`,
                  }}
                  title="Сгруппировать подлокации под родительскими объектами">
                  Группы
                </button>
                <span style={{ fontSize: 12, color: textSecondary }}>{filteredLocs.length} из {dev.locations.length}</span>
              </div>
              {mergeSource?.kind === 'locs' && (
                <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-[12px]"
                  style={{ background: 'rgba(52,211,153,0.1)', border: '1px dashed rgba(52,211,153,0.5)', color: '#6ee7b7' }}>
                  <MapPin size={13} />
                  <span>Объединение: кликните по локации, с которой слить «{mergeSource.name}»</span>
                  <button onClick={() => setMergeSource(null)} className="ml-auto flex items-center gap-1 hover:opacity-80" style={{ color: '#6ee7b7' }}>
                    <X size={12} /> Отмена
                  </button>
                </div>
              )}
              {filteredLocs.length === 0 ? (
                <Empty text={dev.locations.length ? 'Ничего не найдено по фильтрам' : 'Пусто — добавь или импортируй из текста'} isDark={isDark} />
              ) : (
                (() => {
                  const locCard = (l: DevLocation) => (
                    <div
                      key={l.id}
                      draggable={sortBy === 'manual'}
                      onDragStart={onCardDragStart(l.id)}
                      onDragOver={(e) => sortBy === 'manual' && e.preventDefault()}
                      onDrop={onCardDrop(l.id, 'locs')}
                      onContextMenu={(e) => { e.preventDefault(); setFolderCtx({ x: e.clientX, y: e.clientY, kind: 'locs', itemId: l.id }) }}
                      className="rounded-xl p-4 cursor-pointer transition-all hover:-translate-y-0.5"
                      style={{
                        background: cardBg, borderRight: `1px solid ${border}`, borderBottom: `1px solid ${border}`, borderLeft: `1px solid ${border}`, borderTop: '2px solid #34d399',
                        opacity: dragItemId === l.id ? 0.4 : 1,
                        cursor: sortBy === 'manual' ? 'grab' : 'pointer',
                        outline: mergeSource?.kind === 'locs' ? `2px ${l.id === mergeSource.id ? 'solid' : 'dashed'} rgba(52,211,153,0.6)` : undefined,
                      }}
                      onClick={() => {
                        if (mergeSource) {
                          if (mergeSource.kind === 'locs' && l.id !== mergeSource.id) {
                            setMergeConfirm({ kind: 'locs', a: mergeSource, b: { id: l.id, name: l.name } })
                          }
                          return
                        }
                        setEditLoc(l)
                      }}
                    >
                      {mergeSource?.kind === 'locs' && l.id === mergeSource.id && (
                        <div className="text-[9px] font-bold uppercase tracking-wider mb-1.5" style={{ color: '#34d399' }}>
                          объединяем эту — кликните вторую
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="text-sm font-bold" style={{ color: textPrimary }}>{l.name}</div>
                        <div className="text-right shrink-0">
                          <div className="text-[10px]" style={{ color: locSceneCount(l) === 0 ? '#f59e0b' : textSecondary }}>
                            {locSceneCount(l) === 0 ? 'не в сценах' : `${locSceneCount(l)} сцен`}
                          </div>
                          <div className="text-[9px]" style={{ color: textSecondary }}>{Math.round(durOf(locSceneIds(l)) / 60)} мин</div>
                        </div>
                      </div>
                      {l.description && <p className="text-[11px] leading-snug line-clamp-3" style={{ color: textSecondary }}>{l.description}</p>}
                    </div>
                  )
                  if (!groupLocs) {
                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {filteredLocs.map(locCard)}
                      </div>
                    )
                  }
                  // Группировка «ЛОКАЦИЯ.ПОДЛОКАЦИЯ» под родителем
                  const groups = new Map<string, { parent: DevLocation | null; children: DevLocation[] }>()
                  filteredLocs.forEach((l) => {
                    const dot = l.name.lastIndexOf('.')
                    const key = dot > 0 ? l.name.slice(0, dot) : l.name
                    const e = groups.get(key) ?? { parent: null, children: [] }
                    if (dot > 0) e.children.push(l); else e.parent = l
                    groups.set(key, e)
                  })
                  return (
                    <div className="space-y-5">
                      {[...groups.entries()].map(([key, g]) => (
                        <div key={key}>
                          {g.children.length > 0 && (
                            <div className="flex items-center gap-2 mb-2 text-[10px] font-bold uppercase tracking-wider" style={{ color: '#34d399' }}>
                              <MapPin size={12} />
                              {key} · {g.children.length + (g.parent ? 1 : 0)} об.
                            </div>
                          )}
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                            {g.parent && locCard(g.parent)}
                            {g.children.map(locCard)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                })()
              )}
            </div>
          )}

          {/* ── Синопсис ── */}
          {tab === 'synopsis' && (
            <SynopsisTab syn={dev.synopsis} onChange={(s) => setDev({ synopsis: s })}
              isDark={isDark} textPrimary={textPrimary} textSecondary={textSecondary} fieldBg={fieldBg} border={border} />
          )}

          {/* ── Посерийник — layout как в IDE: список серий слева, редактор справа ── */}
          {tab === 'episodes' && (
            <div className="flex gap-4" style={{ height: 'calc(100vh - 220px)' }}>
              {/* Слева — список серий */}
              <div className="w-72 shrink-0 overflow-y-auto space-y-2">
                <div className="flex items-center justify-between mb-2">
                  <span style={{ fontSize: 12, color: textSecondary }}>
                    {episodeNumbers.length} серий · {episodeNumbers.filter((n) => {
                      const ep = dev.episodes?.find((e) => e.number === n)
                      const dr = dev.episodeDrafts?.[n]
                      return !!(ep?.title || ep?.logline || ep?.synopsis || ep?.scenePlan?.length || (dr && Object.keys(dr).length))
                    }).length} с заделом
                  </span>
                </div>
                {episodeNumbers.map((n) => {
                  const draft = dev.episodeDrafts?.[n]
                  const saved = dev.episodes?.find((e) => e.number === n)
                  const ep = draft ? { ...saved, ...draft, number: n } as DevEpisode : saved
                  const stt = ep?.status ? EP_STATUS[ep.status] : null
                  const isSelected = selectedEpisode === n
                  const hasContent = episodeHasContent(n)
                  return (
                    <div key={n} className="group/ep relative">
                      <button
                        onClick={() => setSelectedEpisode(n)}
                        className={`w-full text-left rounded-lg p-3 transition-all ${hovCardCls}`}
                        style={{
                          background: isSelected ? 'rgba(249,115,22,0.15)' : cardBg,
                          border: `1px solid ${isSelected ? 'rgba(249,115,22,0.4)' : border}`,
                          color: textPrimary,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-sm font-bold flex items-center gap-1.5">
                            Серия {n}
                            {draft && (
                              <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ background: '#f59e0b' }}
                                title="Есть несохранённые правки (черновик)" />
                            )}
                          </span>
                          {stt && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full font-semibold shrink-0" style={{ background: `${stt.c}22`, color: stt.c }}>{stt.l}</span>
                          )}
                        </div>
                        {ep?.title && <div className="text-xs truncate" style={{ color: textSecondary }}>{ep.title}</div>}
                        {ep?.logline && (
                          <div className="text-[11px] mt-1 line-clamp-2 leading-snug" style={{ color: textSecondary }}>{ep.logline}</div>
                        )}
                        {(ep?.scenePlan?.length ?? 0) > 0 && (
                          <div className="text-[10px] mt-1" style={{ color: textSecondary }}>{ep!.scenePlan!.length} в плане</div>
                        )}
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); removeEpisode(n) }}
                        disabled={hasContent}
                        title={hasContent ? 'Нельзя удалить: у серии есть сцены или текст — сначала очистите сценарий серии' : 'Удалить серию из посерийника (сценарий не затрагивается)'}
                        className="absolute top-2 right-2 p-1 rounded opacity-0 group-hover/ep:opacity-100 kp-hover-icon disabled:opacity-0"
                        style={{ color: hasContent ? `${textSecondary}66` : textSecondary }}>
                        <X size={12} />
                      </button>
                    </div>
                  )
                })}
                {/* T-356: удалённые серии — дырки в нумерации, можно вернуть */}
                {(dev.removedEpisodes ?? []).map((n) => (
                  <div key={`rm-${n}`} className="flex items-center justify-between rounded-lg px-3 py-2"
                    style={{ border: `1px dashed ${border}`, opacity: 0.55 }}>
                    <span className="text-xs" style={{ color: textSecondary }}>Серия {n} — удалена</span>
                    <button onClick={() => restoreEpisode(n)}
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-full hover:brightness-125"
                      style={{ background: 'rgba(52,211,153,0.1)', color: '#34d399', border: '1px solid rgba(52,211,153,0.3)' }}>
                      вернуть
                    </button>
                  </div>
                ))}
                <button onClick={() => setSelectedEpisode((episodeNumbers[episodeNumbers.length - 1] ?? 0) + 1)}
                  className={`w-full flex items-center justify-center gap-1.5 py-2 rounded-lg font-semibold transition-all ${hovCls}`}
                  style={{ gap: 6, fontSize: 12, background: 'rgba(249,115,22,0.12)', color: '#fb923c', border: '1px dashed rgba(249,115,22,0.4)' }}>
                  <Plus size={13} /> Следующая серия
                </button>
              </div>

              {/* Справа — редактор серии. key по номеру: иначе локальный state
                  переживал бы смену серии и показывал чужие данные (баг stale-state) */}
              {selectedEpisode ? (
                <EpisodeEditor
                  key={selectedEpisode}
                  ep={(() => {
                    const saved = dev.episodes?.find((e) => e.number === selectedEpisode) ?? { number: selectedEpisode }
                    const draft = dev.episodeDrafts?.[selectedEpisode]
                    return draft ? ({ ...saved, ...draft, number: selectedEpisode } as DevEpisode) : saved
                  })()}
                  stats={epStats.get(selectedEpisode)}
                  hasDraft={!!dev.episodeDrafts?.[selectedEpisode]}
                  onDraft={setEpDraft}
                  isDark={isDark}
                  cardBg={cardBg}
                  border={border}
                  textPrimary={textPrimary}
                  textSecondary={textSecondary}
                  fieldBg={fieldBg}
                  onSave={saveEpisode}
                  onOpenOutline={(n) => { setSelectedEpisode(n); selectTab('plan') }}
                />
              ) : (
                <div className="flex-1 flex items-center justify-center rounded-xl" style={{ background: cardBg, border }}>
                  <span style={{ fontSize: 13, color: textSecondary }}>Выберите серию слева</span>
                </div>
              )}
            </div>
          )}

          {/* ── T-358: Поэпизодник сериала — план серий как рабочее место ── */}
          {tab === 'plan' && isSerial && (
            <div className="flex gap-4" style={{ height: 'calc(100vh - 220px)' }}>
              {/* Слева — серии компактно + режим обзора */}
              <div className="w-60 shrink-0 overflow-y-auto space-y-1.5">
                <button
                  onClick={() => setSelectedEpisode(null)}
                  className={`w-full text-left rounded-lg px-3 py-2 text-xs font-semibold transition-all ${hovCardCls}`}
                  style={{
                    background: selectedEpisode == null ? 'rgba(249,115,22,0.15)' : cardBg,
                    border: `1px solid ${selectedEpisode == null ? 'rgba(249,115,22,0.4)' : border}`,
                    color: selectedEpisode == null ? '#fb923c' : textSecondary,
                  }}>
                  Все серии — обзор
                </button>
                {episodeNumbers.map((n) => {
                  const ep = mergedEpisode(n)
                  const sc = (ep.scenePlan ?? []).filter((p) => (p.kind ?? 'scene') === 'scene')
                  const isSel = selectedEpisode === n
                  const draft = !!dev.episodeDrafts?.[n]
                  return (
                    <button key={n} onClick={() => setSelectedEpisode(n)}
                      className={`w-full text-left rounded-lg px-3 py-2 transition-all ${hovCardCls}`}
                      style={{
                        background: isSel ? 'rgba(249,115,22,0.15)' : cardBg,
                        border: `1px solid ${isSel ? 'rgba(249,115,22,0.4)' : border}`,
                        color: textPrimary,
                      }}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold flex items-center gap-1.5">
                          Серия {n}
                          {draft && <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ background: '#f59e0b' }} title="Черновик" />}
                        </span>
                        <span className="text-[10px]" style={{ color: textSecondary }}>
                          {sc.length ? `${sc.length} сцен` : 'пусто'}
                        </span>
                      </div>
                      {ep.title && <div className="text-[11px] truncate mt-0.5" style={{ color: textSecondary }}>{ep.title}</div>}
                    </button>
                  )
                })}
                {/* T-358: новая серия прямо из Поэпизодника */}
                <button onClick={() => setSelectedEpisode((episodeNumbers[episodeNumbers.length - 1] ?? 0) + 1)}
                  className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition-all ${hovCls}`}
                  style={{ gap: 6, fontSize: 11, background: 'rgba(249,115,22,0.12)', color: '#fb923c', border: '1px dashed rgba(249,115,22,0.4)' }}>
                  <Plus size={12} /> Серия {(episodeNumbers[episodeNumbers.length - 1] ?? 0) + 1}
                </button>
              </div>

              {/* Справа — план выбранной серии во всю панель, или обзор всех */}
              {selectedEpisode != null ? (() => {
                const n = selectedEpisode
                const ep = mergedEpisode(n)
                const items = ep.scenePlan ?? []
                const sc = items.filter((p) => (p.kind ?? 'scene') === 'scene')
                const beatsN = items.reduce((a, p) => a + (p.beats?.length ?? 0), 0)
                const inScript = sc.filter((p) => p.sceneId).length
                const hasDraft = !!dev.episodeDrafts?.[n]
                // T-358: чип авто-статуса — та же логика, что в редакторе серии
                const epSt = epStats.get(n)
                const epStatus = ep.status ?? 'idea'
                const statusHint =
                  epStatus !== 'done' && sc.length > 0 && sc.every((p) => p.sceneId) && epSt?.hasText ? 'done' as const
                  : (epStatus === 'idea' || epStatus === 'planned') && epSt?.hasText ? 'drafting' as const
                  : epStatus === 'idea' && (sc.length > 0 || ep.logline || ep.synopsis) ? 'planned' as const
                  : null
                /* T-358/P1: операции с планом идут СРАЗУ в черновик серии через
                 * getPlanContext (merged read + draft write). Старый save-then-op
                 * ломал «В сценарий все»: saveEpisodeMerged в цикле читал устаревший
                 * dev из замыкания и затирал sceneId только что запушенных пунктов. */
                return (
                  /* Шапка серии (статус, Сохранить, статистика, хинты) — pinned;
                   * скроллится только список пунктов плана */
                  <div className="flex-1 flex flex-col rounded-xl overflow-hidden" style={{ background: cardBg, border: `1px solid ${border}` }}>
                    <div className="shrink-0 px-5 pt-5">
                    <div className="flex items-center justify-between gap-3 pb-3 mb-4" style={{ borderBottom: `1px solid ${border}` }}>
                      <span className="text-base font-bold flex items-center gap-2" style={{ color: '#fb923c' }}>
                        Серия {n}{ep.title ? ` — ${ep.title}` : ''}
                        {hasDraft && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                            style={{ background: 'rgba(245,158,11,0.12)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)' }}>
                            черновик
                          </span>
                        )}
                      </span>
                      <span className="text-[13px] flex items-center gap-3" style={{ color: textSecondary }}>
                        {statusHint && (
                          <span className="flex items-center gap-2 text-[12px] rounded-lg px-2.5 py-1.5"
                            style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)' }}>
                            <span>Похоже, серия «{EP_STATUS[statusHint].l.toLowerCase()}»</span>
                            <button onClick={() => setEpDraft(n, { status: statusHint })}
                              className="font-semibold px-2.5 py-1 rounded-full hover:brightness-125"
                              style={{ background: 'rgba(245,158,11,0.15)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)' }}>
                              применить
                            </button>
                          </span>
                        )}
                        {sc.length} сцен · {inScript} в сценарии · {beatsN} битов
                        <button onClick={() => selectTab('episodes')}
                          className="text-[12px] font-semibold rounded-lg flex items-center gap-1.5 kp-hover"
                          style={{ background: fieldBg, color: textPrimary, border: `1px solid ${border}`, padding: '6px 12px' }}
                          title="Задел серии: логлайн, синопсис, герой·цель·арка">
                          ← Задел серии
                        </button>
                        {hasDraft && (
                          <button onClick={() => saveEpisodeMerged(n)}
                            className="text-[12px] font-bold px-3.5 py-1.5 rounded-lg transition-all hover:brightness-110"
                            style={{ background: '#fb923c', color: '#fff' }}>
                            Сохранить
                          </button>
                        )}
                      </span>
                    </div>
                    <PlanTimingBar
                      items={items}
                      scenes={scenes.filter((s) => s._episode === n)}
                      targetMinutes={targetMinutes}
                      isDark={isDark}
                      border={border}
                      textSecondary={textSecondary} />
                    <p className="text-xs mb-3" style={{ color: textSecondary }}>
                      Enter — новая сцена · Tab — бит · Enter на пустом бите — обратно к сценам
                    </p>
                    </div>
                    <div className="flex-1 overflow-y-auto px-5 pb-5">
                    <PlanSceneList
                      plan={items}
                      onPlanChange={(p) => setEpDraft(n, { scenePlan: p })}
                      episode={n}
                      scenes={scenes.filter((s) => s._episode === n)}
                      isDark={isDark}
                      border={border}
                      textPrimary={textPrimary}
                      textSecondary={textSecondary}
                      fieldBg={fieldBg}
                      cardBg={cardBg}
                      onPushPlanScene={onPushPlanScene}
                      onUpdatePlanScene={onUpdatePlanScene}
                      onLinkPlanScene={onLinkPlanScene}
                      onSyncOrder={onPlanOrderSync ? () => onPlanOrderSync(n) : undefined}
                      onSceneClick={onSceneClick}
                      contentsByEpisode={contentsByEpisode}
                      characters={dev.characters}
                      locations={dev.locations}
                      storylines={storylines}
                      onCreateLine={addStoryline}
                      lineFilter={lineFilter}
                      onLineFilterChange={setLineFilter}
                      skeletonEpisodes={skeletonEpisodes}
                    />
                    </div>
                  </div>
                )
              })() : (
                /* Режим «Все серии» — read-only сезонный обзор планов */
                <div className="flex-1 overflow-y-auto rounded-xl p-5 space-y-5" style={{ background: cardBg, border: `1px solid ${border}` }}>
                  {episodeNumbers.map((n) => {
                    const ep = mergedEpisode(n)
                    const items = ep.scenePlan ?? []
                    const sc = items.filter((p) => (p.kind ?? 'scene') === 'scene')
                    const inScript = sc.filter((p) => p.sceneId).length
                    return (
                      <div key={n}>
                        <button onClick={() => setSelectedEpisode(n)}
                          className={`w-full flex items-center justify-between gap-3 text-left rounded-lg px-3 py-2 ${hovCardCls}`}
                          style={{ background: fieldBg, border: `1px solid ${border}` }}>
                          <span className="text-sm font-bold" style={{ color: '#fb923c' }}>
                            Серия {n}{ep.title ? ` — ${ep.title}` : ''}
                          </span>
                          <span className="text-[10px]" style={{ color: textSecondary }}>
                            {sc.length ? `${sc.length} сцен · ${inScript} в сценарии` : 'план пуст'}
                          </span>
                        </button>
                        <div className="mt-1 space-y-0.5 pl-3">
                          {items.map((p, i) => {
                            const kind = p.kind ?? 'scene'
                            const km = PLAN_KIND_META[kind]
                            return (
                              <button key={p.id} onClick={() => setSelectedEpisode(n)}
                                className="w-full flex items-center gap-2 text-xs text-left rounded px-1 py-0.5 kp-hover"
                                style={{ color: kind === 'scene' ? textPrimary : textSecondary }}
                                title={`Открыть Серию ${n} в Поэпизоднике`}>
                                <span className="w-5 text-right shrink-0 text-[10px]" style={{ color: textSecondary }}>{i + 1}</span>
                                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: kind === 'scene' ? (p.sceneId ? '#34d399' : '#9ca3af') : km.c }} />
                                {kind !== 'scene' && <span className="text-[9px] font-bold uppercase shrink-0" style={{ color: km.c }}>{km.l}</span>}
                                {/* T-361: точки линий — мини-стек цветов */}
                                {itemLines(p).slice(0, 4).map((lid) => {
                                  const l = storylines.find((x) => x.id === lid)
                                  return l ? <span key={lid} className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: l.color }} title={l.name} /> : null
                                })}
                                <span className="truncate">{p.text || '…'}</span>
                                {(p.beats?.length ?? 0) > 0 && (
                                  <span className="text-[9px] shrink-0" style={{ color: textSecondary }}>{p.beats!.length} битов</span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── T-354: Поэпизодник фильма — project-level dev.scenePlan ── */}
          {tab === 'plan' && !isSerial && (
            <div className="max-w-5xl mx-auto">
              <CharDivider l="ПОЭПИЗОДНИК" />
              <p className="text-xs mb-4" style={{ color: textSecondary }}>
                Сцены по порядку — как их задумали. «В сценарий» создаёт реальную сцену в тексте.
                Enter — новая сцена · Tab — бит · Enter на пустом бите — обратно к сценам.
              </p>
              <PlanTimingBar
                items={dev.scenePlan ?? []}
                scenes={scenes}
                targetMinutes={targetMinutes}
                isDark={isDark}
                border={border}
                textSecondary={textSecondary} />
              <PlanSceneList
                plan={dev.scenePlan ?? []}
                onPlanChange={(p) => {
                  // храним как есть — чистка пустых пунктов по blur (см. PlanSceneList),
                  // иначе свежедобавленный пустой пункт тут же исчезал бы
                  setDev({ scenePlan: p.length ? p : undefined })
                }}
                episode={null}
                scenes={scenes}
                isDark={isDark}
                border={border}
                textPrimary={textPrimary}
                textSecondary={textSecondary}
                fieldBg={fieldBg}
                cardBg={cardBg}
                onPushPlanScene={onPushPlanScene}
                onUpdatePlanScene={onUpdatePlanScene}
                onLinkPlanScene={onLinkPlanScene}
                onSyncOrder={onPlanOrderSync}
                onSceneClick={onSceneClick}
                contentsByEpisode={contentsByEpisode}
                characters={dev.characters}
                locations={dev.locations}
                storylines={storylines}
                onCreateLine={addStoryline}
                lineFilter={lineFilter}
                onLineFilterChange={setLineFilter}
              />
            </div>
          )}

          {/* ── T-361: Сюжетные линии — список/редактор + матрица присутствия ── */}
          {tab === 'lines' && (
            <StorylinesPanel
              lines={storylines}
              isSerial={!!isSerial}
              episodes={isSerial ? episodeNumbers.map((n) => ({ n, title: mergedEpisode(n).title, items: mergedEpisode(n).scenePlan ?? [] })) : []}
              plan={dev.scenePlan ?? []}
              isDark={isDark}
              cardBg={cardBg}
              border={border}
              fieldBg={fieldBg}
              textPrimary={textPrimary}
              textSecondary={textSecondary}
              onAdd={addStoryline}
              onUpdate={updateStoryline}
              onRemove={removeStoryline}
              onMove={moveStoryline}
              onOpenEpisode={(n, lineId) => { setSelectedEpisode(n); setLineFilter(new Set([lineId])); selectTab('plan') }}
              onOpenPlan={(lineId) => { setLineFilter(new Set([lineId])); selectTab('plan') }}
            />
          )}
          </div>
        </div>
      </div>

      {/* ── Папки — сайдбар как в «Карточках» ── */}
      {isContentTab && (
        <div
          className="shrink-0 border-l overflow-y-auto"
          style={{
            width: 200, padding: '16px 12px',
            background: isDark ? 'rgba(249,115,22,0.06)' : 'rgba(251,146,60,0.05)',
            borderColor: border,
            boxShadow: 'inset 2px 0 8px rgba(0,0,0,0.06)',
          }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#fb923c' }}>Папки</span>
            <button onClick={() => setShowNewFolder(!showNewFolder)} title="Новая папка"
              className="p-1 rounded-md transition-all kp-hover-icon" style={{ color: '#fb923c' }}>
              <FolderPlus size={13} />
            </button>
          </div>
          {showNewFolder && (
            <div className="flex gap-1 mb-2">
              <input value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addFolder(tab === 'chars' ? 'chars' : 'locs', newFolderName)}
                placeholder="Имя папки" autoFocus
                className="flex-1 min-w-0 rounded-md px-2 py-1 text-[11px] outline-none"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
              <button onClick={() => addFolder(tab === 'chars' ? 'chars' : 'locs', newFolderName)}
                className="px-2 rounded-md text-[11px] font-bold hover:brightness-110 transition-all" style={{ background: '#fb923c', color: '#fff' }}>+</button>
            </div>
          )}
          <button
            onClick={() => setFolderFilter('all')}
            className="w-full text-left px-2 py-1.5 rounded-md text-[11px] mb-0.5 transition-all hover:brightness-110"
            style={{ color: folderFilter === 'all' ? '#fb923c' : textSecondary, background: folderFilter === 'all' ? 'rgba(251,146,60,0.12)' : 'transparent' }}
          >
            Все {tab === 'chars' ? 'персонажи' : 'локации'}
          </button>
          <button
            onClick={() => setFolderFilter('none')}
            className="w-full text-left px-2 py-1.5 rounded-md text-[11px] mb-1 transition-all kp-hover"
            style={{ color: folderFilter === 'none' ? '#fb923c' : textSecondary, background: folderFilter === 'none' ? 'rgba(251,146,60,0.12)' : 'transparent' }}
          >
            Без папки
          </button>
          {foldersOfKind.map((f) => (
            <div key={f.id} className="group flex items-center gap-1 mb-0.5">
              <button
                onClick={() => setFolderFilter(folderFilter === f.id ? 'all' : f.id)}
                className="flex-1 flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] transition-all text-left kp-hover"
                style={{ color: folderFilter === f.id ? f.color : textSecondary, background: folderFilter === f.id ? `${f.color}20` : 'transparent' }}
              >
                <Folder size={11} style={{ color: f.color, fill: `${f.color}40` }} />
                <span className="truncate flex-1">{f.name}</span>
                <span className="text-[9px]" style={{ color: textSecondary }}>{f.itemIds.length}</span>
              </button>
              <button onClick={() => removeFolder(f.id)} title="Удалить папку"
                className="opacity-0 group-hover:opacity-100 p-0.5 rounded transition-all" style={{ color: textSecondary }}>
                <X size={10} />
              </button>
            </div>
          ))}
          {foldersOfKind.length === 0 && !showNewFolder && (
            <p className="text-[10px] px-2 py-2" style={{ color: textSecondary }}>
              ПКМ по карточке → «В папку»
            </p>
          )}
        </div>
      )}

      {/* ── Контекстное меню «В папку» / «Объединить с…» — единый вид через ContextMenu ── */}
      {folderCtx && (() => {
        const list = folderCtx.kind === 'chars' ? dev.characters : dev.locations
        const src = list.find((c) => c.id === folderCtx.itemId)
        const canMerge = src && list.length >= 2 && (folderCtx.kind === 'chars' ? onMergeCharacters : onMergeLocations)
        return (
          <ContextMenu
            x={folderCtx.x}
            y={folderCtx.y}
            onClose={() => setFolderCtx(null)}
            header="В папку"
            items={[
              ...folders.filter((f) => f.kind === folderCtx.kind).map((f) => ({
                label: f.name,
                icon: <Folder size={12} style={{ color: f.color, fill: f.itemIds.includes(folderCtx.itemId) ? f.color : `${f.color}40` }} />,
                checked: f.itemIds.includes(folderCtx.itemId),
                onClick: () => toggleItemInFolder(f.id, folderCtx.itemId),
              })),
              ...(folders.filter((f) => f.kind === folderCtx.kind).length === 0
                ? [{ label: 'Нет папок — создайте в сайдбаре', disabled: true, onClick: () => {} }] : []),
              ...(src ? [{
                label: 'Переименовать…',
                icon: <Type size={12} />,
                onClick: () => { setRenameTarget({ kind: folderCtx.kind, id: src.id, name: src.name }); setRenameValue(src.name) },
              }] : []),
              ...(canMerge && src ? [{
                label: 'Объединить с…',
                icon: <Users size={12} />,
                onClick: () => setMergeSource({ kind: folderCtx.kind, id: src.id, name: src.name }),
              }] : []),
              ...(src ? [{
                label: 'Удалить…',
                icon: <Trash2 size={12} />,
                danger: true,
                onClick: () => requestDelete(folderCtx.kind, src),
              }] : []),
            ]}
          />
        )
      })()}

      {/* ── Выборка сцен персонажа/локации ── */}
      {scenesList && (
        <ScenesListModal
          title={scenesList.title}
          color={scenesList.color}
          isDark={isDark}
          sceneList={scenesList.sceneIds
            .map((id) => scenes.find((s) => s.id === id))
            .filter(Boolean) as Array<Scene & { _episode?: number }>}
          contentsByEpisode={contentsByEpisode}
          scriptFormat={scriptFormat}
          onSaveSceneHtml={onSaveSceneHtml}
          onClose={() => setScenesList(null)}
          onSceneClick={onSceneClick}
        />
      )}

      {/* ── Модал ручного слияния — выбор сохраняемого имени ── */}
      {mergeConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.55)' }}
          onClick={() => setMergeConfirm(null)}>
          <div className="w-full max-w-sm rounded-2xl p-5 space-y-3"
            style={{ background: cardBg, border: `1px solid ${border}` }}
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold" style={{ color: textPrimary }}>
                Объединить {mergeConfirm.kind === 'chars' ? 'персонажей' : 'локации'}
              </div>
              <button className="kp-hover-icon transition-all" onClick={() => setMergeConfirm(null)} style={{ color: textSecondary }}><X size={16} /></button>
            </div>
            <p className="text-[11px] leading-snug" style={{ color: textSecondary }}>
              «{mergeConfirm.a.name}» и «{mergeConfirm.b.name}» сольются в один объект — замены пройдут в справочнике,
              сценах и тексте сценария. Какое имя оставить?
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { keep: mergeConfirm.a, drop: mergeConfirm.b },
                { keep: mergeConfirm.b, drop: mergeConfirm.a },
              ].map(({ keep, drop }) => (
                <button
                  key={keep.id}
                  onClick={() => {
                    if (mergeConfirm.kind === 'chars') onMergeCharacters?.(keep.id, drop.id)
                    else onMergeLocations?.(keep.id, drop.id)
                    setMergeConfirm(null)
                    setMergeSource(null)
                  }}
                  className="rounded-xl px-3 py-3 text-left transition-all hover:-translate-y-0.5"
                  style={{ background: 'rgba(129,140,248,0.12)', border: '1px solid rgba(129,140,248,0.4)' }}
                >
                  <div className="text-[10px] mb-1" style={{ color: textSecondary }}>оставить</div>
                  <div className="text-[13px] font-bold" style={{ color: '#a5b4fc' }}>{keep.name}</div>
                  <div className="text-[10px] mt-1" style={{ color: textSecondary }}>«{drop.name}» исчезнет</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Модал переименования — замена идёт и в тексте сценария ── */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.55)' }}
          onClick={() => setRenameTarget(null)}>
          <div className="w-full max-w-xs rounded-2xl p-5 space-y-3"
            style={{ background: cardBg, border: `1px solid ${border}` }}
            onClick={(e) => e.stopPropagation()}>
            <div className="text-sm font-bold" style={{ color: textPrimary }}>
              Переименовать {renameTarget.kind === 'chars' ? 'персонажа' : 'локацию'}
            </div>
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (renameTarget.kind === 'chars') onRenameCharacter?.(renameTarget.id, renameValue)
                  else onRenameLocation?.(renameTarget.id, renameValue)
                  setRenameTarget(null)
                }
                if (e.key === 'Escape') setRenameTarget(null)
              }}
              className="w-full rounded-lg px-3 py-2 text-sm outline-none"
              style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }}
              data-testid="rename-dev-input"
            />
            <p className="text-[10px] leading-snug" style={{ color: textSecondary }}>
              Имя заменится в справочнике, в сценах и в тексте сценария всех серий.
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setRenameTarget(null)}
                className="px-3 py-1.5 rounded-lg text-[12px] kp-hover transition-all" style={{ color: textSecondary }}>
                Отмена
              </button>
              <button
                onClick={() => {
                  if (renameTarget.kind === 'chars') onRenameCharacter?.(renameTarget.id, renameValue)
                  else onRenameLocation?.(renameTarget.id, renameValue)
                  setRenameTarget(null)
                }}
                className="px-3 py-1.5 rounded-lg text-[12px] font-semibold hover:brightness-110 transition-all"
                style={{ background: 'rgba(129,140,248,0.2)', color: '#a5b4fc', border: '1px solid rgba(129,140,248,0.4)' }}>
                Переименовать
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Модал удаления — сценарий зависит от упоминаний в тексте ── */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.55)' }}
          onClick={() => setDeleteTarget(null)}>
          <div className="w-full max-w-sm rounded-2xl p-5 space-y-3"
            style={{ background: cardBg, border: `1px solid ${border}` }}
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold" style={{ color: textPrimary }}>
                Удалить {deleteTarget.kind === 'chars' ? 'персонажа' : 'локацию'} «{deleteTarget.name}»?
              </div>
              <button className="kp-hover-icon transition-all" onClick={() => setDeleteTarget(null)} style={{ color: textSecondary }}><X size={16} /></button>
            </div>
            <p className="text-[11px] leading-snug" style={{ color: textSecondary }}>
              {deleteTarget.kind === 'chars' ? (
                deleteTarget.replicas > 0
                  ? <>Встречается в {deleteTarget.scenes} сценах, у персонажа <b>{deleteTarget.replicas} реплик</b>. Если удалить только карточку — реплики останутся в тексте и персонаж вернётся при авто-синке.</>
                  : <>Встречается в {deleteTarget.scenes} сценах. Имя будет убрано из составов сцен в тексте и справочника.</>
              ) : (
                <>Встречается в {deleteTarget.scenes} сценах. Название будет убрано из шапок этих сцен в тексте (шапка станет «ИНТ. — ДЕНЬ», валидация подсветит).</>
              )}
            </p>
            <div className="flex flex-col gap-2">
              {deleteTarget.kind === 'chars' && deleteTarget.replicas > 0 ? (
                <button
                  onClick={() => { onDeleteCharacter?.(deleteTarget.id, true); setDeleteTarget(null) }}
                  className="px-3 py-2 rounded-lg text-[12px] font-semibold text-left hover:brightness-110 transition-all"
                  style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.4)' }}>
                  Удалить и реплики — стереть {deleteTarget.replicas} реплик из текста
                </button>
              ) : (
                <button
                  onClick={() => {
                    if (deleteTarget.kind === 'chars') onDeleteCharacter?.(deleteTarget.id, false)
                    else onDeleteLocation?.(deleteTarget.id)
                    setDeleteTarget(null)
                  }}
                  className="px-3 py-2 rounded-lg text-[12px] font-semibold text-left hover:brightness-110 transition-all"
                  style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.4)' }}>
                  {deleteTarget.kind === 'chars' ? 'Удалить — убрать из составов сцен' : 'Удалить — убрать из шапок сцен'}
                </button>
              )}
              {((deleteTarget.kind === 'chars' && onMergeCharacters) || (deleteTarget.kind === 'locs' && onMergeLocations)) && (
                <button
                  onClick={() => {
                    setMergeSource({ kind: deleteTarget.kind, id: deleteTarget.id, name: deleteTarget.name })
                    setDeleteTarget(null)
                  }}
                  className="px-3 py-2 rounded-lg text-[12px] font-semibold text-left hover:brightness-110 transition-all"
                  style={{ background: 'rgba(129,140,248,0.12)', color: '#a5b4fc', border: '1px solid rgba(129,140,248,0.35)' }}>
                  Сначала объединить с… — слить в другого объекта
                </button>
              )}
              <button onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 rounded-lg text-[12px] kp-hover transition-all" style={{ color: textSecondary }}>
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Модал дублей ── */}
      {dupPairs !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.55)' }}
          onClick={() => setDupPairs(null)}>
          <div className="w-full max-w-lg rounded-2xl p-5 space-y-3"
            style={{ background: cardBg, border: `1px solid ${border}` }}
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold" style={{ color: textPrimary }}>
                {dupPairs.length ? `Возможные дубли — ${dupPairs.length}` : 'Дублей не найдено'}
              </span>
              <button className="kp-hover-icon transition-all" onClick={() => setDupPairs(null)} style={{ color: textSecondary }}><X size={16} /></button>
            </div>
            {dupPairs.length === 0 && (
              <p className="text-xs" style={{ color: textSecondary }}>
                Похожих имён не нашлось — справочник чист.
              </p>
            )}
            {dupPairs.map((pair, i) => (
              <div key={i} className="rounded-xl p-3 space-y-2" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                <div className="text-[10px] uppercase tracking-wide" style={{ color: textSecondary }}>
                  {pair.reason === 'prefix' && 'Одно имя — часть другого'}
                  {pair.reason === 'firstword' && 'Общее первое слово'}
                  {pair.reason === 'typo' && 'Похожи (возможна опечатка)'}
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold" style={{ color: textPrimary }}>
                    {pair.a.name} <span style={{ color: textSecondary }}>({charSceneCount(pair.a)} сцен)</span>
                  </span>
                  <span style={{ color: textSecondary }}>≈</span>
                  <span className="text-xs font-semibold" style={{ color: textPrimary }}>
                    {pair.b.name} <span style={{ color: textSecondary }}>({charSceneCount(pair.b)} сцен)</span>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      onMergeCharacters?.(pair.a.id, pair.b.id)
                      setDupPairs(findCharDuplicates(dev.characters.filter((c) => c.id !== pair.b.id)))
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-semibold hover:brightness-110 transition-all"
                    style={{ background: 'rgba(249,115,22,0.15)', color: '#fb923c', border: '1px solid rgba(249,115,22,0.3)' }}
                    title={`Объединить: «${pair.b.name}» заменится на «${pair.a.name}» в справочнике и в тексте`}>
                    {pair.a.name} ← {pair.b.name}
                  </button>
                  <button
                    onClick={() => {
                      onMergeCharacters?.(pair.b.id, pair.a.id)
                      setDupPairs(findCharDuplicates(dev.characters.filter((c) => c.id !== pair.a.id)))
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-semibold hover:brightness-110 transition-all"
                    style={{ background: fieldBg, color: textSecondary, border: `1px solid ${border}` }}
                    title={`Объединить: «${pair.a.name}» заменится на «${pair.b.name}» в справочнике и в тексте`}>
                    {pair.b.name} ← {pair.a.name}
                  </button>
                  <button
                    onClick={() => setDupPairs(dupPairs.filter((_, j) => j !== i))}
                    className="ml-auto text-[10px] kp-hover-icon transition-all"
                    style={{ color: textSecondary }}>
                    Не дубль
                  </button>
                </div>
              </div>
            ))}
            {dupPairs.length > 0 && (
              <p className="text-[10px]" style={{ color: textSecondary }}>
                Слияние заменяет имя и в тексте сценария (вариант B) — можно отменить кнопкой отката доски.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ── Модал дублей локаций ── */}
      {locDupPairs !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.55)' }}
          onClick={() => setLocDupPairs(null)}>
          <div className="w-full max-w-lg rounded-2xl p-5 space-y-3"
            style={{ background: cardBg, border: `1px solid ${border}` }}
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold" style={{ color: textPrimary }}>
                {locDupPairs.length ? `Возможные дубли — ${locDupPairs.length}` : 'Дублей не найдено'}
              </span>
              <button className="kp-hover-icon transition-all" onClick={() => setLocDupPairs(null)} style={{ color: textSecondary }}><X size={16} /></button>
            </div>
            {locDupPairs.length === 0 && (
              <p className="text-xs" style={{ color: textSecondary }}>
                Похожих названий не нашлось — справочник чист.
              </p>
            )}
            {locDupPairs.map((pair, i) => (
              <div key={i} className="rounded-xl p-3 space-y-2" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                <div className="text-[10px] uppercase tracking-wide" style={{ color: textSecondary }}>
                  {pair.reason === 'prefix' && 'Одно название — часть другого'}
                  {pair.reason === 'firstword' && 'Общее первое слово'}
                  {pair.reason === 'typo' && 'Похожи (возможна опечатка)'}
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold" style={{ color: textPrimary }}>
                    {pair.a.name} <span style={{ color: textSecondary }}>({locSceneCount(pair.a)} сцен)</span>
                  </span>
                  <span style={{ color: textSecondary }}>≈</span>
                  <span className="text-xs font-semibold" style={{ color: textPrimary }}>
                    {pair.b.name} <span style={{ color: textSecondary }}>({locSceneCount(pair.b)} сцен)</span>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      onMergeLocations?.(pair.a.id, pair.b.id)
                      setLocDupPairs(findLocDuplicates(dev.locations.filter((l) => l.id !== pair.b.id)))
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-semibold hover:brightness-110 transition-all"
                    style={{ background: 'rgba(52,211,153,0.15)', color: '#34d399', border: '1px solid rgba(52,211,153,0.3)' }}
                    title={`Объединить: «${pair.b.name}» заменится на «${pair.a.name}» в справочнике и в шапках`}>
                    {pair.a.name} ← {pair.b.name}
                  </button>
                  <button
                    onClick={() => {
                      onMergeLocations?.(pair.b.id, pair.a.id)
                      setLocDupPairs(findLocDuplicates(dev.locations.filter((l) => l.id !== pair.a.id)))
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-semibold hover:brightness-110 transition-all"
                    style={{ background: fieldBg, color: textSecondary, border: `1px solid ${border}` }}
                    title={`Объединить: «${pair.a.name}» заменится на «${pair.b.name}» в справочнике и в шапках`}>
                    {pair.b.name} ← {pair.a.name}
                  </button>
                  <button
                    onClick={() => setLocDupPairs(locDupPairs.filter((_, j) => j !== i))}
                    className="ml-auto text-[10px] kp-hover-icon transition-all"
                    style={{ color: textSecondary }}>
                    Не дубль
                  </button>
                </div>
              </div>
            ))}
            {locDupPairs.length > 0 && (
              <p className="text-[10px]" style={{ color: textSecondary }}>
                Слияние заменяет название и в шапках сцен — можно отменить кнопкой отката доски.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ── Модал персонажа ── */}
      {editChar && (
        <CharModal
          // key по id — иначе при переходе по связи-чипу useState
          // оставлял бы поля предыдущего персонажа
          key={editChar === 'new' ? 'new' : (editChar as DevCharacter).id}
          char={editChar === 'new' ? { id: uid(), name: '', type: 'secondary' } : editChar}
          isNew={editChar === 'new'}
          isSerial={isSerial}
          episodesCount={episodesCount}
          isDark={isDark}
          scenes={scenes}
          charSceneIds={editChar === 'new' ? [] : charSceneIds(editChar)}
          allCharacters={dev.characters}
          onOpenCharacter={(id) => {
            const t = dev.characters.find((x) => x.id === id)
            if (t) setEditChar(t)
          }}
          onClose={() => setEditChar(null)}
          onDelete={editChar === 'new' ? undefined : () => {
            requestDelete('chars', editChar as DevCharacter)
            setEditChar(null)
          }}
          onSave={(c) => {
            // Смена имени в модале — тот же пропих, что «Переименовать…»:
            // иначе в тексте останется старое имя и авто-синк создаст дубль
            if (editChar !== 'new' && norm(c.name) !== norm((editChar as DevCharacter).name)) {
              onRenameCharacter?.(c.id, c.name)
            }
            const exists = dev.characters.some((x) => x.id === c.id)
            setDev({ characters: exists ? dev.characters.map((x) => (x.id === c.id ? c : x)) : [...dev.characters, c] })
            setEditChar(null)
          }}
          onShowScenes={() => {
            const c = editChar as DevCharacter
            setEditChar(null)
            setScenesList({ title: c.name, color: CHAR_TYPES[c.type].c, sceneIds: charSceneIds(c) })
          }}
          relations={relations}
          onSaveRelations={(cid, rows) => setDev((cur) => {
            // перезаписать все ИСХОДЯЩИЕ направления персонажа строками модали
            let rels = (cur.relations ?? [])
              .map((r) => {
                const nr = { ...r }
                if (nr.a === cid) nr.aToB = undefined
                if (nr.b === cid) nr.bToA = undefined
                return nr
              })
              .filter((r) => r.aToB || r.bToA)
            for (const row of rows) {
              rels = setDir(rels, cid, row.targetId, {
                type: row.type,
                note: row.note?.trim() || undefined,
                pressurePoint: row.pressurePoint?.trim() || undefined,
              }, () => uid())
            }
            return { relations: rels }
          })}
        />
      )}

      {/* ── Модал локации ── */}
      {editLoc && (
        <LocModal
          loc={editLoc === 'new' ? { id: uid(), name: '' } : editLoc}
          isNew={editLoc === 'new'}
          isDark={isDark}
          scenes={scenes}
          locSceneIds={editLoc === 'new' ? [] : locSceneIds(editLoc)}
          onClose={() => setEditLoc(null)}
          onDelete={editLoc === 'new' ? undefined : () => {
            requestDelete('locs', editLoc as DevLocation)
            setEditLoc(null)
          }}
          onSave={(l) => {
            if (editLoc !== 'new' && norm(l.name) !== norm((editLoc as DevLocation).name)) {
              onRenameLocation?.(l.id, l.name)
            }
            const exists = dev.locations.some((x) => x.id === l.id)
            setDev({ locations: exists ? dev.locations.map((x) => (x.id === l.id ? l : x)) : [...dev.locations, l] })
            setEditLoc(null)
          }}
          onShowScenes={() => {
            const l = editLoc as DevLocation
            setEditLoc(null)
            setScenesList({ title: l.name, color: '#34d399', sceneIds: locSceneIds(l) })
          }}
        />
      )}
    </div>
  )
}

/* ── Фирменный выпадающий список ── */
function DevSelect({ value, options, onChange, isDark, icon, width, placeholder }: {
  value: string
  options: Array<{ v: string; l: string }>
  onChange: (v: string) => void
  isDark: boolean
  icon?: React.ReactNode
  width?: number | string
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const textPrimary = isDark ? '#f1f5f9' : '#111827'
  const textSecondary = isDark ? '#9ca3af' : '#6b7280'
  const border = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'
  const fieldBg = isDark ? 'rgba(255,255,255,0.05)' : '#f5f5f5'
  const cur = options.find((o) => o.v === value)
  return (
    <div className="relative" style={{ width: width ?? '100%' }}>
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-1.5 rounded-lg text-xs text-left transition-all hover:brightness-110"
        style={{
          padding: '6px 10px',
          background: fieldBg,
          border: `1px solid ${open ? 'rgba(251,146,60,0.5)' : border}`,
          color: cur ? textPrimary : textSecondary,
        }}
      >
        {icon}
        <span className="flex-1 truncate">{cur ? cur.l : (placeholder ?? '—')}</span>
        <ChevronDown size={11} style={{ color: textSecondary, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[80]" onClick={() => setOpen(false)} />
          <div
            className="absolute z-[85] mt-1 w-full rounded-xl py-1 overflow-hidden"
            style={{
              background: isDark ? '#1b1b30' : '#fff',
              border: `1px solid ${isDark ? 'rgba(251,146,60,0.3)' : 'rgba(234,88,12,0.25)'}`,
              boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
              maxHeight: 240, overflowY: 'auto',
            }}
          >
            {options.map((o) => (
              <button
                key={o.v}
                onClick={() => { onChange(o.v); setOpen(false) }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] text-left transition-all hover:brightness-110"
                style={{
                  color: o.v === value ? '#fb923c' : textPrimary,
                  background: o.v === value ? 'rgba(251,146,60,0.12)' : 'transparent',
                }}
              >
                <span className="flex-1 truncate">{o.l}</span>
                {o.v === value && <span style={{ color: '#fb923c' }}>✓</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/* ── Пустое состояние ── */
function Empty({ text, isDark }: { text: string; isDark: boolean }) {
  return (
    <div className="rounded-xl p-8 text-center" style={{ background: isDark ? '#13132a' : '#fff', border: `1px dashed ${isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)'}` }}>
      <p className="text-xs" style={{ color: isDark ? '#9ca3af' : '#6b7280' }}>{text}</p>
    </div>
  )
}

/* ── Вкладка Синопсис ── */
// T-350: карточка поля синопсиса — модульный компонент (inner F
// пересоздавался каждый рендер → textarea теряла фокус на каждый символ)
function SynopsisField({ label, hint, field, rows, syn, onChange, isDark, textPrimary, textSecondary, fieldBg, border }: {
  label: string; hint?: string; field: keyof DevSynopsis; rows: number
  syn: DevSynopsis; onChange: (s: DevSynopsis) => void
  isDark: boolean; textPrimary: string; textSecondary: string; fieldBg: string; border: string
}) {
  return (
    <div className="rounded-xl p-4" style={{ background: isDark ? '#13132a' : '#fff', border: `1px solid ${border}` }}>
      <div className="flex items-baseline gap-2 mb-1">
        <div className="text-[10px] font-bold" style={{ color: '#fb923c' }}>{label}</div>
        {hint && <div className="text-[9px]" style={{ color: textSecondary }}>{hint}</div>}
      </div>
      <textarea
        value={syn[field] ?? ''}
        onChange={(e) => onChange({ ...syn, [field]: e.target.value })}
        rows={rows}
        placeholder={hint}
        className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none"
        style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }}
      />
    </div>
  )
}

function SynopsisTab({ syn, onChange, isDark, textPrimary, textSecondary, fieldBg, border }: {
  syn: DevSynopsis; onChange: (s: DevSynopsis) => void;
  isDark: boolean; textPrimary: string; textSecondary: string; fieldBg: string; border: string
}) {
  const fieldProps = { syn, onChange, isDark, textPrimary, textSecondary, fieldBg, border }
  return (
    <div className="space-y-4">
      <SynopsisField label="ЛОГЛАЙН" hint="герой + желание + препятствие — одно предложение" field="logline" rows={2} {...fieldProps} />
      <SynopsisField label="СИНОПСИС" hint="краткое содержание — 1 абзац" field="synopsis" rows={5} {...fieldProps} />
      <SynopsisField label="ЗАМЕТКИ" hint="мир, темы, тон, референсы" field="notes" rows={6} {...fieldProps} />
    </div>
  )
}

/* ── Модал персонажа — расширенная ── */
// T-350: поле и разделитель модалки персонажа — модульные компоненты
// (inner F/S пересоздавались каждый рендер → инпуты теряли фокус)
function CharField({ label, color, children }: { label: string; color: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl px-3.5 py-3" style={{ background: 'rgba(128,128,128,0.07)', border: '1px solid rgba(128,128,128,0.16)' }}>
      <div className="text-[11px] font-bold mb-2 uppercase tracking-[0.08em]" style={{ color }}>{label}</div>
      {children}
    </div>
  )
}

function CharDivider({ l }: { l: string }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="text-[10px] font-bold tracking-widest" style={{ color: '#fb923c' }}>{l}</span>
      <div className="flex-1 h-px" style={{ background: 'rgba(249,115,22,0.25)' }} />
    </div>
  )
}

/** T-363: строка редактора связей в модале персонажа — исходящее направление «я → X» */
interface RelRow { targetId: string; type: DevRelationType; note?: string; pressurePoint?: string }

function CharModal({ char, isNew, isSerial, episodesCount, isDark, scenes, charSceneIds, allCharacters, onOpenCharacter, onClose, onSave, onDelete, onShowScenes, relations, onSaveRelations }: {
  char: DevCharacter; isNew: boolean; isSerial?: boolean; episodesCount?: number; isDark: boolean
  scenes: Array<Scene & { _episode?: number }>
  charSceneIds: string[]
  allCharacters: DevCharacter[]
  onOpenCharacter?: (id: string) => void
  onClose: () => void; onSave: (c: DevCharacter) => void; onDelete?: () => void
  onShowScenes?: () => void
  /** T-363: граф связей — модаль правит исходящие направления персонажа */
  relations: DevRelation[]
  onSaveRelations: (charId: string, rows: RelRow[]) => void
}) {
  const [name, setName] = useState(char.name)
  const [type, setType] = useState<DevCharacterType>(char.type)
  const [desc, setDesc] = useState(char.description ?? '')
  const [arc, setArc] = useState(char.arc ?? '')
  const [ep, setEp] = useState<number | ''>(char.episodeTag ?? '')
  const [age, setAge] = useState(char.age ?? '')
  const [profession, setProfession] = useState(char.profession ?? '')
  const [appearance, setAppearance] = useState(char.appearance ?? '')
  const [temperament, setTemperament] = useState(char.temperament ?? '')
  const [prototype, setPrototype] = useState(char.prototype ?? '')
  const [distinctiveDetail, setDistinctiveDetail] = useState(char.distinctiveDetail ?? '')
  const [desire, setDesire] = useState(char.desire ?? '')
  const [need, setNeed] = useState(char.need ?? '')
  const [wound, setWound] = useState(char.wound ?? '')
  const [stakes, setStakes] = useState(char.stakes ?? '')
  const [contradiction, setContradiction] = useState(char.contradiction ?? '')
  const [fear, setFear] = useState(char.fear ?? '')
  const [secret, setSecret] = useState(char.secret ?? '')
  const [conflict, setConflict] = useState(char.conflict ?? '')
  const [voice, setVoice] = useState(char.voice ?? '')
  const [habitUnderPressure, setHabitUnderPressure] = useState(char.habitUnderPressure ?? '')
  const [voiceSample, setVoiceSample] = useState(char.voiceSample ?? '')
  const [arcAct1, setArcAct1] = useState(char.arcAct1 ?? '')
  const [arcAct2, setArcAct2] = useState(char.arcAct2 ?? '')
  const [arcAct3, setArcAct3] = useState(char.arcAct3 ?? '')
  /* T-363: исходящие направления персонажа из графа — модаль правит только свою сторону.
   *  Встречные (кто как относится К персонажу) показываются read-only ниже. */
  const [rels, setRels] = useState<RelRow[]>(() =>
    relations
      .filter((r) => (r.a === char.id || r.b === char.id) && dirOf(r, char.id))
      .map((r) => ({ targetId: otherEnd(r, char.id), ...dirOf(r, char.id)! })),
  )
  const incomingRels = relations
    .filter((r) => (r.a === char.id || r.b === char.id) && dirOf(r, otherEnd(r, char.id)))
  const textPrimary = isDark ? '#e5e7eb' : '#111827'
  const textSecondary = isDark ? '#9ca3af' : '#6b7280'
  const border = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'
  const fieldBg = isDark ? 'rgba(255,255,255,0.05)' : '#f5f5f5'

  const charScenes = useMemo(
    () => charSceneIds.map((id) => scenes.find((s) => s.id === id)).filter(Boolean) as Array<Scene & { _episode?: number }>,
    [charSceneIds, scenes],
  )
  const durTotal = charScenes.reduce((a, s) => a + (s.manualDuration ?? s.duration ?? 0), 0)
  const firstScene = charScenes[0]

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(2px)' }} onClick={onClose}>
      <div
        className="dev-modal rounded-2xl flex flex-col overflow-hidden"
        style={{ background: isDark ? '#1a1a33' : '#fff', borderRight: '1px solid rgba(249,115,22,0.35)', borderBottom: '1px solid rgba(249,115,22,0.35)', borderLeft: '1px solid rgba(249,115,22,0.35)', borderTop: '3px solid #fb923c', width: 'min(1400px, 96vw)', height: '92vh', maxHeight: '92vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Шапка */}
        <div className="flex items-center justify-between px-5 py-3" style={{ borderBottom: `1px solid ${border}` }}>
          <span className="text-sm font-bold" style={{ color: '#fb923c' }}>{isNew ? 'Новый персонаж' : `Персонаж — ${char.name || 'без имени'}`}</span>
          <button onClick={onClose} className="p-1 rounded-lg kp-hover-icon"><X size={15} style={{ color: textSecondary }} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Имя + тип + серия */}
          <div className="grid grid-cols-3 gap-4">
            <CharField color={textSecondary} label="ИМЯ">
              <input value={name} onChange={(e) => setName(e.target.value.toUpperCase())} placeholder="ИВАН"
                className="w-full rounded-lg px-3 py-2 text-sm outline-none font-bold"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="ТИП">
              <DevSelect
                value={type}
                onChange={(v) => setType(v as DevCharacterType)}
                isDark={isDark}
                options={Object.entries(CHAR_TYPES).map(([v, t]) => ({ v, l: t.l }))}
              />
            </CharField>
            {isSerial ? (
              <CharField color={textSecondary} label="СЕРИЯ">
                <DevSelect
                  value={ep === '' ? '' : String(ep)}
                  onChange={(v) => setEp(v === '' ? '' : Number(v))}
                  isDark={isDark}
                  options={[
                    { v: '', l: 'Весь проект' },
                    ...Array.from({ length: episodesCount || 8 }, (_, i) => ({ v: String(i + 1), l: `Серия ${i + 1}` })),
                  ]}
                />
              </CharField>
            ) : <div />}
          </div>

          {/* Метрики */}
          {!isNew && charScenes.length > 0 && (
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg p-2.5 text-center" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                <div className="text-base font-bold" style={{ color: '#fb923c' }}>{charScenes.length}</div>
                <div className="text-[9px]" style={{ color: textSecondary }}>сцен</div>
              </div>
              <div className="rounded-lg p-2.5 text-center" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                <div className="text-base font-bold" style={{ color: '#fb923c' }}>{Math.round(durTotal / 60)}</div>
                <div className="text-[9px]" style={{ color: textSecondary }}>мин экранного</div>
              </div>
              <div className="rounded-lg p-2.5 text-center" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                <div className="text-base font-bold" style={{ color: '#fb923c' }}>{firstScene ? `С${firstScene._episode ?? 1}-${firstScene.number}` : '—'}</div>
                <div className="text-[9px]" style={{ color: textSecondary }}>первое появление</div>
              </div>
            </div>
          )}

          {/* Биография */}
          <CharDivider l="БИОГРАФИЯ" />
          <div className="grid grid-cols-2 gap-4">
            <CharField color={textSecondary} label="ВОЗРАСТ">
              <input value={age} onChange={(e) => setAge(e.target.value)} placeholder="35"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="ПРОФЕССИЯ">
              <input value={profession} onChange={(e) => setProfession(e.target.value)} placeholder="Следователь"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="ВНЕШНОСТЬ">
              <input value={appearance} onChange={(e) => setAppearance(e.target.value)} placeholder="Высокий, шрам…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="ХАРАКТЕР">
              <input value={temperament} onChange={(e) => setTemperament(e.target.value)} placeholder="Вспыльчивый, циничный…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
          </div>
          <CharField color={textSecondary} label="ПРОТОТИП / РЕФЕРЕНС">
            <input value={prototype} onChange={(e) => setPrototype(e.target.value)} placeholder="Реальный человек или актёр на взгляд…"
              className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
          </CharField>
          <CharField color={textSecondary} label="ЗАПОМИНАЮЩАЯСЯ ДЕТАЛЬ">
            <input value={distinctiveDetail} onChange={(e) => setDistinctiveDetail(e.target.value)} placeholder="Шрам, очки, характерная одежда…"
              className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
          </CharField>

          <CharField color={textSecondary} label="ОПИСАНИЕ">
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} placeholder="Кто он, драматическая функция, характер…"
              className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
              style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
          </CharField>

          {/* Драматургия */}
          <CharDivider l="ДРАМАТУРГИЯ" />
          <div className="grid grid-cols-2 gap-4">
            <CharField color={textSecondary} label="ЖЕЛАНИЕ / ЦЕЛЬ">
              <textarea value={desire} onChange={(e) => setDesire(e.target.value)} rows={2} placeholder="Чего хочет…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="СТРАХ / СЛАБОСТЬ">
              <textarea value={fear} onChange={(e) => setFear(e.target.value)} rows={2} placeholder="Что мешает…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="СЕКРЕТ">
              <textarea value={secret} onChange={(e) => setSecret(e.target.value)} rows={2} placeholder="Что скрывает…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="КОНФЛИКТ">
              <textarea value={conflict} onChange={(e) => setConflict(e.target.value)} rows={2} placeholder="С кем/с чем борется…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="СКРЫТЫЙ НЕДОСТАТОК">
              <textarea value={need} onChange={(e) => setNeed(e.target.value)} rows={2} placeholder="Внутренний дефицит, о котором не знает…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="ТРАВМА">
              <textarea value={wound} onChange={(e) => setWound(e.target.value)} rows={2} placeholder="Прошлое событие, сформировавшее недостаток…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="СТАВКИ">
              <textarea value={stakes} onChange={(e) => setStakes(e.target.value)} rows={2} placeholder="Что теряет при провале (на его языке)…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="ПРОТИВОРЕЧИЕ">
              <textarea value={contradiction} onChange={(e) => setContradiction(e.target.value)} rows={2} placeholder="Черта, которая спорит с остальным…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
          </div>

          {/* Голос */}
          <CharDivider l="ГОЛОС" />
          <div className="grid grid-cols-2 gap-4">
            <CharField color={textSecondary} label="ГОЛОС ПЕРСОНАЖА">
              <textarea value={voice} onChange={(e) => setVoice(e.target.value)} rows={2} placeholder="Словарный запас, ритм, что никогда не скажет вслух…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="ПРИВЫЧКА ПОД ДАВЛЕНИЕМ">
              <input value={habitUnderPressure} onChange={(e) => setHabitUnderPressure(e.target.value)} placeholder="Жест, объект, к которому прикасается в стрессе…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="ОБРАЗЕЦ ДИАЛОГА">
              <textarea value={voiceSample} onChange={(e) => setVoiceSample(e.target.value)} rows={2} placeholder="Одна реплика, показывающая манеру речи…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
          </div>

          {/* Отношения с другими персонажами — правятся только исходящие «я → X»;
              встречные читаются из графа и редактируются у другого персонажа / на карте */}
          <CharDivider l="ОТНОШЕНИЯ" />
          <div>
            <p className="text-[10px] mb-1.5" style={{ color: textSecondary }}>Клик по чипу — открыть карточку этого персонажа</p>
            {/* Читаемый блок связей: клик по имени → карточка этого персонажа */}
            {rels.some((r) => allCharacters.some((c) => c.id === r.targetId)) && (
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {rels.map((r, ri) => {
                  const target = allCharacters.find((c) => c.id === r.targetId)
                  if (!target) return null
                  return (
                    <button
                      key={ri}
                      onClick={() => onOpenCharacter?.(r.targetId)}
                      title={`Открыть карточку: ${target.name}`}
                      className="flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-medium transition-all hover:brightness-125"
                      style={{ background: 'rgba(52,211,153,0.1)', color: '#34d399', border: '1px solid rgba(52,211,153,0.3)' }}
                    >
                      <span className="opacity-70">{REL_TYPES[r.type]}</span>
                      <span className="font-bold">{target.name}</span>
                      {r.note && <span className="opacity-60">({r.note})</span>}
                    </button>
                  )
                })}
              </div>
            )}
            {/* T-363: встречные направления — кто и как относится К персонажу (read-only) */}
            {incomingRels.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mb-2.5" title="Встречные отношения — что думают про этого персонажа. Правятся у другого персонажа или на карте">
                <span className="text-[9px] uppercase tracking-wide" style={{ color: textSecondary, opacity: 0.6 }}>к нему:</span>
                {incomingRels.map((r) => {
                  const src = allCharacters.find((c) => c.id === otherEnd(r, char.id))
                  const d = dirOf(r, otherEnd(r, char.id))
                  if (!src || !d) return null
                  return (
                    <button
                      key={r.id}
                      onClick={() => onOpenCharacter?.(src.id)}
                      title={`${src.name} → ${REL_TYPES[d.type]} → ${char.name}${d.note ? ` (${d.note})` : ''}`}
                      className="flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-medium transition-all hover:brightness-125"
                      style={{ background: 'rgba(156,163,175,0.08)', color: textSecondary, border: `1px dashed ${border}` }}
                    >
                      <span className="font-bold">{src.name}</span>
                      <span className="opacity-70">→ {REL_TYPES[d.type]}</span>
                      {d.note && <span className="opacity-60">({d.note})</span>}
                    </button>
                  )
                })}
              </div>
            )}
            <div className="space-y-2">
              {rels.map((r, ri) => (
                <div key={ri} className="rounded-lg p-2" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                  <div className="flex items-center gap-2">
                    <DevSelect
                      value={r.type}
                      onChange={(v) => setRels(rels.map((x, xi) => xi === ri ? { ...x, type: v as DevRelationType } : x))}
                      isDark={isDark}
                      width={170}
                      options={Object.entries(REL_TYPES).map(([v, l]) => ({ v, l }))}
                    />
                    <DevSelect
                      value={r.targetId}
                      onChange={(v) => setRels(rels.map((x, xi) => xi === ri ? { ...x, targetId: v } : x))}
                      isDark={isDark}
                      placeholder="Персонаж…"
                      options={allCharacters.filter((c) => c.id !== char.id).map((c) => ({ v: c.id, l: c.name }))}
                    />
                    <button onClick={() => setRels(rels.filter((_, xi) => xi !== ri))} title="Удалить связь"
                      className="p-1.5 rounded-lg transition-all kp-hover-icon" style={{ color: textSecondary }}>
                      <X size={12} />
                    </button>
                  </div>
                  <input
                    value={r.note ?? ''}
                    onChange={(e) => setRels(rels.map((x, xi) => xi === ri ? { ...x, note: e.target.value } : x))}
                    placeholder="Комментарий (например, старший брат)"
                    className="w-full rounded-lg px-3 py-1.5 mt-1.5 text-[12px] outline-none"
                    style={{ background: isDark ? 'rgba(0,0,0,0.2)' : '#fff', border: `1px solid ${border}`, color: textPrimary }} />
                  <input
                    value={r.pressurePoint ?? ''}
                    onChange={(e) => setRels(rels.map((x, xi) => xi === ri ? { ...x, pressurePoint: e.target.value } : x))}
                    placeholder="Что связь вытаскивает из персонажа (необязательно)"
                    className="w-full rounded-lg px-3 py-1.5 mt-1 text-[12px] outline-none"
                    style={{ background: 'transparent', border: `1px dashed ${border}`, color: textSecondary }} />
                </div>
              ))}
              <button
                onClick={() => setRels([...rels, { type: 'ally', targetId: allCharacters.find((c) => c.id !== char.id)?.id ?? '' }])}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium hover:brightness-110 transition-all"
                style={{ background: 'rgba(249,115,22,0.1)', color: '#fb923c', border: '1px dashed rgba(249,115,22,0.35)' }}
              >
                <Plus size={11} /> Добавить связь
              </button>
            </div>
          </div>

          <CharField color={textSecondary} label="АРКА (ОБЩАЯ)">
            <textarea value={arc} onChange={(e) => setArc(e.target.value)} rows={2} placeholder="Откуда и куда меняется за всю историю…"
              className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
              style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
          </CharField>

          <div className="grid grid-cols-3 gap-4">
            <CharField color={textSecondary} label="АРКА — АКТ 1">
              <textarea value={arcAct1} onChange={(e) => setArcAct1(e.target.value)} rows={2} placeholder="Кто персонаж в начале…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="АРКА — АКТ 2">
              <textarea value={arcAct2} onChange={(e) => setArcAct2(e.target.value)} rows={2} placeholder="Как меняется в середине…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
            <CharField color={textSecondary} label="АРКА — АКТ 3">
              <textarea value={arcAct3} onChange={(e) => setArcAct3(e.target.value)} rows={2} placeholder="Кто к концу…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </CharField>
          </div>

          {/* Сцены, где появляется → выборка с редактированием */}
          {!isNew && charScenes.length > 0 && onShowScenes && (
            <button
              onClick={onShowScenes}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all hover:brightness-110"
              style={{ background: 'rgba(249,115,22,0.12)', color: '#fb923c', border: '1px solid rgba(249,115,22,0.3)' }}
            >
              Показать все сцены ({charScenes.length}) →
            </button>
          )}
        </div>

        {/* Футер */}
        <div className="flex items-center justify-between px-5 py-3" style={{ borderTop: `1px solid ${border}` }}>
          <div className="flex items-center gap-2">
            {onDelete && (
              <button onClick={onDelete} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs hover:brightness-110 transition-all" style={{ color: '#ef4444' }}>
                <Trash2 size={11} /> Удалить
              </button>
            )}
          </div>
          <button
            onClick={() => {
              if (!name.trim()) return
              onSave({ ...char, name: name.trim(), type, description: desc, arc, arcAct1, arcAct2, arcAct3, episodeTag: ep === '' ? undefined : ep, age, profession, appearance, temperament, prototype, distinctiveDetail, desire, need, wound, stakes, contradiction, fear, secret, conflict, voice, habitUnderPressure, voiceSample })
              // T-363: связи сохраняются в граф — исходящие направления персонажа перезаписываются строками
              onSaveRelations(char.id, rels.filter((r) => r.targetId && r.targetId !== char.id))
            }}
            className="px-5 py-2 rounded-lg text-xs font-bold"
            style={{ background: '#fb923c', color: '#fff', opacity: name.trim() ? 1 : 0.5 }}
            disabled={!name.trim()}
          >
            {isNew ? 'Создать' : 'Сохранить'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ── Модал локации — расширенная ── */
function LocModal({ loc, isNew, isDark, scenes, locSceneIds, onClose, onSave, onDelete, onShowScenes }: {
  loc: DevLocation; isNew: boolean; isDark: boolean
  scenes: Array<Scene & { _episode?: number }>
  locSceneIds: string[]
  onClose: () => void; onSave: (l: DevLocation) => void; onDelete?: () => void
  onShowScenes?: () => void
}) {
  const [name, setName] = useState(loc.name)
  const [desc, setDesc] = useState(loc.description ?? '')
  const [atmosphere, setAtmosphere] = useState(loc.atmosphere ?? '')
  const [props_, setProps_] = useState(loc.props ?? '')
  const textPrimary = isDark ? '#e5e7eb' : '#111827'
  const textSecondary = isDark ? '#9ca3af' : '#6b7280'
  const border = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'
  const fieldBg = isDark ? 'rgba(255,255,255,0.05)' : '#f5f5f5'

  const locScenes = useMemo(
    () => locSceneIds.map((id) => scenes.find((s) => s.id === id)).filter(Boolean) as Array<Scene & { _episode?: number }>,
    [locSceneIds, scenes],
  )
  const durTotal = locScenes.reduce((a, s) => a + (s.manualDuration ?? s.duration ?? 0), 0)

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(2px)' }} onClick={onClose}>
      <div
        className="dev-modal rounded-2xl flex flex-col overflow-hidden"
        style={{ background: isDark ? '#1a1a33' : '#fff', borderRight: '1px solid rgba(52,211,153,0.35)', borderBottom: '1px solid rgba(52,211,153,0.35)', borderLeft: '1px solid rgba(52,211,153,0.35)', borderTop: '3px solid #34d399', width: 'min(600px, 94vw)', maxHeight: '85vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3" style={{ borderBottom: `1px solid ${border}` }}>
          <span className="text-sm font-bold" style={{ color: '#34d399' }}>{isNew ? 'Новая локация' : `Локация — ${loc.name || 'без имени'}`}</span>
          <button onClick={onClose} className="p-1 rounded-lg kp-hover-icon"><X size={15} style={{ color: textSecondary }} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div>
            <div className="text-[10px] font-bold mb-1" style={{ color: textSecondary }}>НАЗВАНИЕ</div>
            {/* T-334: капс как у персонажей — иначе merge/rename
                (nameBoundaryRegex) не находил имя в капсовых шапках */}
            <input value={name} onChange={(e) => setName(e.target.value.toUpperCase())} placeholder="КВАРТИРА ИВАНА"
              className="w-full rounded-lg px-3 py-2 text-sm outline-none font-bold"
              style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
          </div>

          {!isNew && locScenes.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg p-2.5 text-center" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                <div className="text-base font-bold" style={{ color: '#34d399' }}>{locScenes.length}</div>
                <div className="text-[9px]" style={{ color: textSecondary }}>сцен</div>
              </div>
              <div className="rounded-lg p-2.5 text-center" style={{ background: fieldBg, border: `1px solid ${border}` }}>
                <div className="text-base font-bold" style={{ color: '#34d399' }}>{Math.round(durTotal / 60)}</div>
                <div className="text-[9px]" style={{ color: textSecondary }}>мин экранного</div>
              </div>
            </div>
          )}

          <div>
            <div className="text-[10px] font-bold mb-1" style={{ color: textSecondary }}>ОПИСАНИЕ</div>
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} placeholder="Характер, особенности…"
              className="w-full rounded-lg px-3 py-2.5 text-[13px] resize-none outline-none leading-relaxed"
              style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-[10px] font-bold mb-1" style={{ color: textSecondary }}>АТМОСФЕРА / ТОН</div>
              <input value={atmosphere} onChange={(e) => setAtmosphere(e.target.value)} placeholder="Мрачная, уютная…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </div>
            <div>
              <div className="text-[10px] font-bold mb-1" style={{ color: textSecondary }}>КЛЮЧЕВОЙ РЕКВИЗИТ</div>
              <input value={props_} onChange={(e) => setProps_(e.target.value)} placeholder="Письменный стол, портрет…"
                className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none" style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
            </div>
          </div>

          {!isNew && locScenes.length > 0 && onShowScenes && (
            <button
              onClick={onShowScenes}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all hover:brightness-110"
              style={{ background: 'rgba(52,211,153,0.12)', color: '#34d399', border: '1px solid rgba(52,211,153,0.3)' }}
            >
              Показать все сцены ({locScenes.length}) →
            </button>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3" style={{ borderTop: `1px solid ${border}` }}>
          <div className="flex items-center gap-2">
            {onDelete && (
              <button onClick={onDelete} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs hover:brightness-110 transition-all" style={{ color: '#ef4444' }}>
                <Trash2 size={11} /> Удалить
              </button>
            )}
          </div>
          <button
            onClick={() => { if (!name.trim()) return; onSave({ ...loc, name: name.trim(), description: desc, atmosphere, props: props_ }) }}
            className="px-5 py-2 rounded-lg text-xs font-bold"
            style={{ background: '#34d399', color: '#fff', opacity: name.trim() ? 1 : 0.5 }}
            disabled={!name.trim()}
          >
            {isNew ? 'Создать' : 'Сохранить'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ── Модал выборки сцен — все сцены в порядке сценария ── */
function ScenesListModal({ title, color, sceneList, isDark, onClose, onSceneClick, contentsByEpisode = {}, scriptFormat = 'russian', onSaveSceneHtml }: {
  title: string
  color: string
  sceneList: Array<Scene & { _episode?: number }>
  isDark: boolean
  onClose: () => void
  onSceneClick?: (sceneId: string) => void
  contentsByEpisode?: Record<number, string>
  scriptFormat?: 'russian' | 'hollywood' | 'custom'
  onSaveSceneHtml?: (scene: Scene, html: string) => void
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const textPrimary = isDark ? '#e5e7eb' : '#111827'
  const textSecondary = isDark ? '#9ca3af' : '#6b7280'
  const border = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'
  const durTotal = sceneList.reduce((a, s) => a + (s.manualDuration ?? s.duration ?? 0), 0)

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(2px)' }} onClick={onClose}>
      <div
        className="rounded-2xl flex flex-col overflow-hidden"
        style={{ background: isDark ? '#1a1a33' : '#fff', borderRight: `1px solid ${color}55`, borderBottom: `1px solid ${color}55`, borderLeft: `1px solid ${color}55`, borderTop: `3px solid ${color}`, width: 'min(860px, 95vw)', maxHeight: '92vh', height: 'min(860px, 92vh)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3" style={{ borderBottom: `1px solid ${border}` }}>
          <div>
            <span className="text-sm font-bold" style={{ color }}>Сцены — {title}</span>
            <div className="text-[10px]" style={{ color: textSecondary }}>{sceneList.length} сцен · {Math.round(durTotal / 60)} мин</div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg kp-hover-icon"><X size={15} style={{ color: textSecondary }} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-1 flex flex-col">
          {sceneList.length === 0 && (
            <p className="text-xs text-center py-6" style={{ color: textSecondary }}>Сцены не найдены — импортируйте из текста</p>
          )}
          {sceneList.map((s) => {
            const ep = s._episode ?? 1
            const epScenes = sceneList.filter((x) => (x._episode ?? 1) === ep)
            const epIdx = epScenes.findIndex((x) => x.id === s.id)
            const html = contentsByEpisode[ep] ? extractSceneHtml(contentsByEpisode[ep], s.number, Math.max(0, epIdx), s.id) : ''
            return (
              <div key={s.id} className={openId === s.id ? 'flex-1 flex flex-col min-h-[400px]' : ''}>
                <button
                  onClick={() => setOpenId(openId === s.id ? null : s.id)}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left transition-all hover:brightness-110"
                  style={{ background: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc' }}
                >
                  <span className="text-xs font-bold shrink-0" style={{ color }}>С{ep}-{s.number}</span>
                  <span className="flex-1 text-[11px] truncate" style={{ color: textPrimary }}>
                    {s.type || ''} {s.location || ''}{s.sublocation ? `.${s.sublocation}` : ''} — {s.time || ''}
                  </span>
                  <span className="text-[9px] shrink-0" style={{ color: textSecondary }}>{s.pages?.toFixed(1)} стр</span>
                  {onSceneClick && (
                    <span
                      role="button"
                      title="Перейти к сцене в тексте"
                      onClick={(e) => { e.stopPropagation(); onSceneClick(s.id); onClose() }}
                      className="text-[10px] px-1 rounded"
                      style={{ color }}
                    >→</span>
                  )}
                  <span className="text-[9px]" style={{ color }}>{openId === s.id ? '▲' : '▼'}</span>
                </button>
                {openId === s.id && html && (
                  <div className="mt-1 flex-1 overflow-y-auto px-2 pb-2 rounded-lg" style={{ background: isDark ? 'rgba(255,255,255,0.02)' : '#fff' }}>
                    <SceneTextEditor
                      key={s.id}
                      initialHtml={html}
                      sceneNumber={s.number}
                      scriptFormat={scriptFormat}
                      isDark={isDark}
                      maxHeight={2000}
                      onSaveHtml={(h) => onSaveSceneHtml?.(s, h)}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ── T-354/355: список плана сцен с привязкой к реальному сценарию ── */
/* Статус вычисляемый: нет sceneId → «в плане»; sceneId + text≠pushedText → «план изменился»;
   sceneId + action≠pushedText → «текст изменён»; sceneId без сцены → «потеряна».
   Связь — по стабильному sceneId (UUID шапки сцены). kind: scene/sequence/act/note. */
const PLAN_KIND_META: Record<string, { l: string; c: string }> = {
  scene: { l: 'сцена', c: '#34d399' },
  sequence: { l: 'секвенция', c: '#818cf8' },
  act: { l: 'акт', c: '#f59e0b' },
  teaser: { l: 'тизер', c: '#f472b6' },
  note: { l: 'заметка', c: '#9ca3af' },
}

/** T-355/P1: имя встречается в токенах текста? Имена ≥5 букв — по основе
 *  (отсекаем окончание: «ЕЛЕНУ»→«ЕЛЕНА»), короткие — только точно
 *  («МАРК» не должен ловить «марка» из «КВАРТИРА МАРКА»). */
function planNameHit(tokens: string[], name: string): boolean {
  return name.trim().toLowerCase().split(/[\s.]+/).filter((w) => w.length >= 3).some((w) => {
    if (w.length >= 5) {
      const stem = w.slice(0, -1)
      return tokens.some((t) => t.startsWith(stem))
    }
    return tokens.includes(w)
  })
}

/* T-360: «Лента минут» — хронометраж серии полосой под шапкой.
 * Две разные метрики, как просил пользователь:
 *  - «Сценарий» (факт): сцены, уже в сценарии — реальный хронометраж
 *    (manualDuration ?? duration по модели проекта);
 *  - «План» (оценка): пункты без сцены — estSec ручной, иначе биты ×
 *    SECONDS_PER_BEAT (пустой пункт считаем за 1 бит-эквивалент).
 * Цель — project.episodeDuration (сериал) / totalDuration (фильм);
 * переполнение цели — оранжевая зона + «+N:NN сверх». */
const PlanTimingBar = memo(function PlanTimingBar({ items, scenes, targetMinutes, isDark, border, textSecondary }: {
  items: DevPlannedScene[]
  scenes: Array<Scene & { _episode?: number }>
  targetMinutes?: number
  isDark: boolean
  border: string
  textSecondary: string
}) {
  const segs = useMemo(() => {
    const byId = new Map(scenes.map((s) => [s.id, s]))
    return items
      .filter((p) => (p.kind ?? 'scene') === 'scene')
      .map((p) => {
        const s = p.sceneId ? byId.get(p.sceneId) : undefined
        const fact = !!s
        const sec = s
          ? (s.manualDuration ?? s.duration ?? 0)
          : (p.estSec ?? Math.max(1, p.beats?.length ?? 0) * SECONDS_PER_BEAT)
        return { p, sec, fact }
      })
  }, [items, scenes])

  const factSec = segs.reduce((a, x) => a + (x.fact ? x.sec : 0), 0)
  const estSec = segs.reduce((a, x) => a + (x.fact ? 0 : x.sec), 0)
  const total = factSec + estSec
  if (!segs.length) return null
  const targetSec = (targetMinutes ?? 0) * 60
  const scale = Math.max(total, targetSec, 1)
  const over = Math.max(0, total - targetSec)

  return (
    <div className="mb-3" style={{ paddingTop: 2 }}>
      <div className="relative flex h-2.5 rounded-full overflow-hidden"
        style={{ background: `${border}` }}
        title="Лента минут: сцены в сценарии — реальный хронометраж; пункты в плане — оценка по битам. Черта — цель серии.">
        {segs.map(({ p, sec, fact }) => (
          <span key={p.id}
            style={{
              width: `${(sec / scale) * 100}%`,
              background: fact
                ? 'rgba(52,211,153,0.55)'
                : 'repeating-linear-gradient(45deg, rgba(129,140,248,0.4) 0 4px, rgba(129,140,248,0.18) 4px 8px)',
            }}
            title={`${p.text.slice(0, 60) || 'Пункт плана'} — ${fact ? 'сценарий' : 'план ≈'} ${formatDuration(sec)}`} />
        ))}
        {targetSec > 0 && targetSec <= scale && (
          <span className="absolute top-0 bottom-0 w-0.5"
            style={{ left: `${(targetSec / scale) * 100}%`, background: '#fbbf24' }}
            title={`Цель: ${formatDuration(targetSec)}`} />
        )}
        {over > 0 && targetSec > 0 && (
          <span className="absolute top-0 bottom-0"
            style={{ left: `${(targetSec / scale) * 100}%`, width: `${(over / scale) * 100}%`, background: 'rgba(249,115,22,0.4)' }}
            title={`Переполнение цели: +${formatDuration(over)}`} />
        )}
      </div>
      <div className="flex items-center gap-2 text-[13px] flex-wrap" style={{ paddingTop: 6 }}>
        <span style={{ color: textSecondary }}><b style={{ color: '#34d399', fontWeight: 700 }}>Сценарий</b> {formatDuration(factSec)}</span>
        <span style={{ color: textSecondary, opacity: 0.6 }}>·</span>
        <span style={{ color: textSecondary }}><b style={{ color: '#818cf8', fontWeight: 700 }}>в плане ≈</b> {formatDuration(estSec)}</span>
        <span style={{ color: textSecondary, opacity: 0.6 }}>·</span>
        <span style={{ color: isDark ? '#e2e8f0' : '#1f2937', fontWeight: 600 }}>всего ≈ {formatDuration(total)}{targetSec > 0 ? ` из ${formatDuration(targetSec)}` : ''}</span>
        {over > 0 && targetSec > 0 && (
          <span className="font-bold rounded-full"
            style={{ color: '#fb923c', background: 'rgba(249,115,22,0.14)', border: '1px solid rgba(249,115,22,0.4)', padding: '1px 8px' }}>
            +{formatDuration(over)} сверх цели
          </span>
        )}
        {!targetSec && (
          <span style={{ color: textSecondary, opacity: 0.7 }}>· цель не задана (в карточке проекта)</span>
        )}
      </div>
    </div>
  )
})

/* ── T-362: «Костяк» — вставка структурного каркаса: шаблоны, N актов/секвенций,
   своя схема (строка + конструктор), каркас из серии-донора. Сцены не создаются ── */
function SkeletonMenu({ episodes, onInsert, isDark, textPrimary, textSecondary, fieldBg, border }: {
  /** сериал: серии-доноры с планом (для «Как в серии N»); у фильма не передаётся */
  episodes?: { n: number; title?: string; items: DevPlannedScene[] }[]
  onInsert: (items: DevPlannedScene[]) => void
  isDark: boolean
  textPrimary: string
  textSecondary: string
  fieldBg: string
  border: string
}) {
  const [open, setOpen] = useState(false)
  const [nActs, setNActs] = useState('4')
  const [nSeqs, setNSeqs] = useState('8')
  const [custom, setCustom] = useState<SkeletonKind[]>([])
  const [schemeText, setSchemeText] = useState('')
  const mk = () => uid()
  const KIND_LETTER: Record<SkeletonKind, string> = { teaser: 'Т', act: 'А', sequence: 'С', note: 'З' }
  const KIND_BTN: [SkeletonKind, string][] = [['teaser', '+ Тизер'], ['act', '+ Акт'], ['sequence', '+ Секвенция'], ['note', '+ Заметка']]
  const insert = (scheme: SkeletonKind[]) => {
    if (!scheme.length) return
    onInsert(buildSkeleton(scheme, mk))
    setOpen(false); setCustom([]); setSchemeText('')
  }
  const parseAndSet = (text: string) => {
    setSchemeText(text)
    const parsed = parseScheme(text)
    if (parsed) setCustom(parsed)
  }
  const addKind = (k: SkeletonKind) => {
    const next = [...custom, k]
    setCustom(next)
    setSchemeText(next.map((x) => KIND_LETTER[x]).join(' '))
  }
  return (
    <div className="relative shrink-0">
      <button onClick={() => setOpen(!open)}
        className="text-[12px] font-semibold rounded-lg kp-hover flex items-center gap-1.5"
        style={{ color: '#a78bfa', border: '1px dashed rgba(167,139,250,0.5)', padding: '8px 14px' }}
        title="Вставить каркас — только границы (акты/секвенции/тизер/заметки), без сцен">
        <Spline size={13} /> Костяк
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[80]" onClick={() => setOpen(false)} />
          <div className="absolute z-[85] mt-1 left-0 w-72 rounded-xl"
            style={{
              background: isDark ? '#1b1b30' : '#fff',
              border: `1px solid ${isDark ? 'rgba(167,139,250,0.35)' : 'rgba(124,58,237,0.3)'}`,
              boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
              padding: '8px 0', maxHeight: 420, overflowY: 'auto',
            }}>
            <div className="px-3 text-[9px] font-bold uppercase tracking-wider" style={{ color: textSecondary, paddingBottom: 4 }}>Шаблоны</div>
            {SKELETON_TEMPLATES.map((t) => (
              <button key={t.id} onClick={() => insert(t.scheme)}
                className="w-full flex items-center gap-2 px-3 text-left transition-all hover:brightness-110"
                style={{ padding: '7px 12px' }}>
                <span className="flex-1 text-[12px] font-semibold" style={{ color: textPrimary }}>{t.label}</span>
                <span className="flex gap-0.5">
                  {t.scheme.map((k, i) => (
                    <span key={i} className="text-[8px] font-bold w-4 h-4 rounded flex items-center justify-center"
                      style={{ color: PLAN_KIND_META[k].c, border: `1px solid ${PLAN_KIND_META[k].c}55` }}>{KIND_LETTER[k]}</span>
                  ))}
                </span>
              </button>
            ))}
            {([['Актов', nActs, setNActs, 'act'], ['Секвенций', nSeqs, setNSeqs, 'sequence']] as const).map(([label, v, setV, k]) => (
              <div key={k} className="flex items-center gap-2 px-3" style={{ padding: '4px 12px' }}>
                <span className="flex-1 text-[12px]" style={{ color: textPrimary }}>{label}:</span>
                <input value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  onKeyDown={(e) => e.key === 'Enter' && +v > 0 && insert(Array(+v).fill(k))}
                  className="w-10 text-center rounded-md text-[12px] outline-none"
                  style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary, padding: '4px 0' }} />
                <button onClick={() => +v > 0 && insert(Array(+v).fill(k))}
                  className="text-[10px] font-semibold rounded-md hover:brightness-110"
                  style={{ color: PLAN_KIND_META[k].c, border: `1px solid ${PLAN_KIND_META[k].c}55`, padding: '3px 8px' }}>
                  вставить
                </button>
              </div>
            ))}
            <div className="px-3 text-[9px] font-bold uppercase tracking-wider" style={{ color: textSecondary, paddingTop: 8, paddingBottom: 4 }}>Своя схема</div>
            <div className="px-3 flex flex-col gap-1.5">
              <input value={schemeText} onChange={(e) => parseAndSet(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && insert(custom)}
                placeholder="Схема буквами: т, а, с, с, з…"
                className="w-full rounded-md text-[12px] outline-none"
                style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary, padding: '6px 10px' }} />
              <div className="flex items-center gap-1 flex-wrap">
                {KIND_BTN.map(([k, l]) => (
                  <button key={k} onClick={() => addKind(k)}
                    className="text-[10px] font-semibold rounded-md kp-hover"
                    style={{ color: PLAN_KIND_META[k].c, border: `1px dashed ${PLAN_KIND_META[k].c}55`, padding: '3px 8px' }}
                    title={`${PLAN_KIND_META[k].l} — добавить в схему`}>{l}</button>
                ))}
                <button onClick={() => { setCustom([]); setSchemeText('') }}
                  className="text-[10px] rounded-md kp-hover" style={{ color: textSecondary, padding: '3px 6px' }}
                  title="Очистить схему">⌫</button>
              </div>
              {custom.length > 0 && (
                <div className="flex items-center gap-1 flex-wrap">
                  {custom.map((k, i) => (
                    <span key={i} className="text-[9px] font-bold w-5 h-5 rounded flex items-center justify-center"
                      style={{ color: PLAN_KIND_META[k].c, border: `1px solid ${PLAN_KIND_META[k].c}55` }}
                      title={PLAN_KIND_META[k].l}>{KIND_LETTER[k]}</span>
                  ))}
                  <button onClick={() => insert(custom)}
                    className="text-[11px] font-bold rounded-md hover:brightness-110"
                    style={{ background: 'rgba(52,211,153,0.12)', color: '#34d399', border: '1px solid rgba(52,211,153,0.4)', padding: '3px 10px', marginLeft: 'auto' }}>
                    Создать ({custom.length})
                  </button>
                </div>
              )}
            </div>
            {(episodes ?? []).length > 0 && (
              <>
                <div className="px-3 text-[9px] font-bold uppercase tracking-wider" style={{ color: textSecondary, paddingTop: 8, paddingBottom: 4 }}>Как в серии</div>
                {episodes!.map((e) => {
                  const sk = skeletonFromPlan(e.items, mk)
                  return (
                    <button key={e.n} onClick={() => { if (sk.length) { onInsert(sk); setOpen(false) } }}
                      disabled={!sk.length}
                      className="w-full flex items-center gap-2 px-3 text-left transition-all hover:brightness-110 disabled:opacity-40"
                      style={{ padding: '7px 12px' }}
                      title={sk.length ? `Взять каркас из серии ${e.n} — только границы и заметки` : `У серии ${e.n} нет границ`}>
                      <span className="flex-1 text-[12px]" style={{ color: textPrimary }}>Серия {e.n}{e.title ? ` — ${e.title}` : ''}</span>
                      <span className="text-[9px]" style={{ color: textSecondary }}>{sk.length} границ</span>
                    </button>
                  )
                })}
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

/* ── T-362: hover-зазор «вставить сюда» — тонкая полоска между пунктами.
   При наведении проявляется пунктирная линия и круглый «+»; клик → мини-меню
   видов пункта, вставка ровно в это место (Notion-стиль) ── */
function GapInsert({ onPick, isDark, textSecondary, border }: {
  onPick: (kind: DevPlannedScene['kind']) => void
  isDark: boolean
  textSecondary: string
  border: string
}) {
  const [open, setOpen] = useState(false)
  const KINDS = ['scene', 'teaser', 'act', 'sequence', 'note'] as const
  return (
    <div className="relative flex items-center group/gap" style={{ height: 12, ...(open ? { zIndex: 40 } : {}) }}>
      <div className={`absolute inset-x-0 transition-opacity ${open ? 'opacity-60' : 'opacity-0 group-hover/gap:opacity-60'}`}
        style={{ borderTop: `1px dashed ${textSecondary}`, top: '50%' }} />
      <button
        onClick={() => setOpen(!open)}
        className={`relative rounded-full transition-opacity ${open ? 'opacity-100' : 'opacity-0 group-hover/gap:opacity-100'}`}
        style={{ marginLeft: 44, color: '#a78bfa', background: isDark ? '#151528' : '#fff', border: '1.5px solid rgba(167,139,250,0.55)', padding: 4 }}
        title="Вставить пункт здесь — сцену или границу: тизер, акт, секвенция, заметка">
        <Plus size={16} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[80]" onClick={() => setOpen(false)} />
          <div className="absolute z-[85] flex items-center gap-1.5 rounded-lg"
            style={{ left: 44, top: '100%', marginTop: 4, background: isDark ? '#1b1b30' : '#fff', border: `1px solid ${border}`, boxShadow: '0 8px 24px rgba(0,0,0,0.4)', padding: '6px 8px' }}>
            {KINDS.map((k) => (
              <button key={k} onClick={() => { onPick(k); setOpen(false) }}
                className="text-[13px] font-semibold rounded-lg hover:brightness-110 whitespace-nowrap"
                style={{ color: PLAN_KIND_META[k].c, border: `1px solid ${PLAN_KIND_META[k].c}55`, background: `${PLAN_KIND_META[k].c}0d`, padding: '7px 12px' }}
                title={`Вставить сюда: ${PLAN_KIND_META[k].l}`}>
                + {PLAN_KIND_META[k].l}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/* ── T-361: выбор линий на пункте/бите — поповер с чек-листом + «Новая линия» ── */
function LineTagPicker({ lines, value, onChange, onCreateLine, isDark, textPrimary, textSecondary, fieldBg, border, mini }: {
  lines: DevStoryline[]
  value: string[]
  onChange: (v: string[]) => void
  onCreateLine?: (name: string) => DevStoryline
  isDark: boolean
  textPrimary: string
  textSecondary: string
  fieldBg: string
  border: string
  /** компактная кнопка «+» — для строки бита */
  mini?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  const create = () => {
    if (!newName.trim() || !onCreateLine) return
    onChange([...value, onCreateLine(newName).id])
    setNewName('')
  }
  return (
    <div className="relative shrink-0">
      <button onClick={() => setOpen(!open)}
        className={`${mini ? 'text-[9px]' : 'text-[10px]'} font-semibold rounded-full kp-hover`}
        style={{ color: textSecondary, border: `1px dashed ${border}`, padding: mini ? '1px 6px' : '2px 8px' }}
        title="Отметить сюжетные линии — нити истории, за которыми следит вкладка «Линии»">
        + линия
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[80]" onClick={() => setOpen(false)} />
          <div className={`absolute z-[85] mt-1 w-56 rounded-xl overflow-hidden ${mini ? 'right-0' : 'left-0'}`}
            style={{
              background: isDark ? '#1b1b30' : '#fff',
              border: `1px solid ${isDark ? 'rgba(251,146,60,0.3)' : 'rgba(234,88,12,0.25)'}`,
              boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
              maxHeight: 260, overflowY: 'auto',
            }}>
            {lines.length === 0 && !onCreateLine && (
              <div className="px-3 py-2 text-[11px]" style={{ color: textSecondary }}>Линий пока нет</div>
            )}
            {lines.map((l) => {
              const on = value.includes(l.id)
              return (
                <button key={l.id} onClick={() => toggle(l.id)}
                  className="w-full flex items-center gap-2 px-3 text-left transition-all hover:brightness-110"
                  style={{ padding: '7px 12px', background: on ? `${l.color}14` : 'transparent' }}>
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: l.color }} />
                  <span className="flex-1 truncate text-[11px]" style={{ color: on ? l.color : textPrimary }}>{l.name}</span>
                  {on && <span className="text-[10px]" style={{ color: l.color }}>✓</span>}
                </button>
              )
            })}
            {onCreateLine && (
              <div className="flex items-center gap-1.5 px-2" style={{ borderTop: `1px solid ${border}`, padding: '6px 8px' }}>
                <input value={newName} onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && create()}
                  placeholder="Новая линия…" autoFocus
                  className="flex-1 min-w-0 text-[11px] outline-none"
                  style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary, borderRadius: 6, padding: '4px 8px' }} />
                <button onClick={create} className="text-[10px] font-bold shrink-0" style={{ color: '#34d399' }}
                  title="Создать линию и отметить ей пункт">+ создать</button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function PlanSceneList({ plan, onPlanChange, episode, scenes, isDark, border, textPrimary, textSecondary, fieldBg, cardBg,
  contentsByEpisode, characters = [], locations = [],
  storylines = [], onCreateLine, lineFilter, onLineFilterChange, skeletonEpisodes,
  onPushPlanScene, onUpdatePlanScene, onLinkPlanScene, onSyncOrder, onSceneClick }: {
  plan: DevPlannedScene[]
  onPlanChange: (p: DevPlannedScene[]) => void
  /** null = план фильма */
  episode: number | null
  /** сцены этого эпизода/фильма — для привязки и номеров */
  scenes: Array<Scene & { _episode?: number }>
  isDark: boolean
  border: string
  textPrimary: string
  textSecondary: string
  fieldBg: string
  /** фон панели — для sticky-тулбара */
  cardBg?: string
  /** HTML контента по сериям — для детекта «текст сцены изменён» */
  contentsByEpisode?: Record<number, string>
  characters?: DevCharacter[]
  locations?: DevLocation[]
  /** T-361: сюжетные линии проекта + фильтр (приглушает несовпадающие пункты) */
  storylines?: DevStoryline[]
  onCreateLine?: (name: string) => DevStoryline
  lineFilter?: Set<string>
  onLineFilterChange?: (s: Set<string>) => void
  /** T-362: серии-доноры для «Как в серии N» в меню Костяк (только сериал) */
  skeletonEpisodes?: { n: number; title?: string; items: DevPlannedScene[] }[]
  onPushPlanScene?: (episode: number | null, itemId: string) => void
  onUpdatePlanScene?: (episode: number | null, itemId: string) => void
  onLinkPlanScene?: (episode: number | null, itemId: string, sceneId: string | null) => void
  onSyncOrder?: (episode: number | null) => void
  onSceneClick?: (sceneId: string) => void
}) {
  /** Ховер-стандарт (карточки главной): оранжевая рамка+тень; у карточек — lift */
  const hovCls = isDark ? 'kp-hover' : 'kp-hover-light'
  const linkedIds = new Set(plan.map((p) => p.sceneId).filter(Boolean))
  const freeScenes = scenes.filter((s) => !linkedIds.has(s.id))
  const upd = (id: string, patch: Partial<DevPlannedScene>) =>
    onPlanChange(plan.map((x) => x.id === id ? { ...x, ...patch } : x))
  /* T-361: мутации битов держат beatLines параллельным beats (beatLines[i] = линии beats[i]) */
  const beatsSplice = (p: DevPlannedScene, at: number, remove: number, ...items: string[]) => {
    const nb = [...(p.beats ?? [])]
    nb.splice(at, remove, ...items)
    const nl = [...(p.beatLines ?? [])]
    while (nl.length < (p.beats ?? []).length) nl.push(undefined)
    nl.splice(at, remove, ...items.map(() => undefined as string[] | undefined))
    upd(p.id, { beats: nb, beatLines: nl })
  }
  const setBeatLines = (p: DevPlannedScene, bi: number, v: string[]) => {
    const nl = [...(p.beatLines ?? [])]
    while (nl.length <= bi) nl.push(undefined)
    nl[bi] = v.length ? v : undefined
    upd(p.id, { beatLines: nl })
  }
  /* T-361: фильтр линий — несовпадающие пункты приглушаются (не скрываются) */
  const dimmed = (p: DevPlannedScene) =>
    !!lineFilter?.size && !((p.kind ?? 'scene') === 'scene' && [...lineFilter].some((id) => itemHasLine(p, id)))
  const del = (p: DevPlannedScene) => {
    if (p.sceneId && !window.confirm('Сцена останется в сценарии — будет удалён только пункт плана. Продолжить?')) return
    onPlanChange(plan.filter((x) => x.id !== p.id))
  }

  // T-355: action-текст всех сцен из контента — один проход на каждый content
  const actionTexts = useMemo(() => {
    const m = new Map<string, string>()
    for (const html of Object.values(contentsByEpisode ?? {})) {
      for (const [id, t] of sceneActionTexts(html)) m.set(id, t)
    }
    return m
  }, [contentsByEpisode])

  // T-355/P1: порядок связанных сцен в документе vs порядок в плане.
  // Расходятся → сцены переставляли вручную в навигаторе — предлагаем синхронизацию.
  const orderDiverged = useMemo(() => {
    if (!onSyncOrder) return false
    const html = episode != null ? contentsByEpisode?.[episode] : contentsByEpisode?.[1]
    if (!html) return false
    const docIds = orderedSceneIds(html)
    if (docIds.length < 2) return false
    const linked = new Set(plan.map((p) => p.sceneId).filter(Boolean) as string[])
    const docLinked = docIds.filter((id) => linked.has(id))
    const planLinked = plan.filter((p) => p.sceneId && docIds.includes(p.sceneId)).map((p) => p.sceneId!)
    return docLinked.length > 1 && docLinked.join('|') !== planLinked.join('|')
  }, [onSyncOrder, episode, contentsByEpisode, plan])

  const sceneItems = plan.filter((p) => (p.kind ?? 'scene') === 'scene' && p.text.trim())
  // T-355: «потерянные» (sceneId есть, сцены в сценарии нет) в прогресс не считаем
  const sceneIdSet = new Set(scenes.map((s) => s.id))
  const inScript = sceneItems.filter((p) => p.sceneId && sceneIdSet.has(p.sceneId)).length

  // T-355/P2: покрытие тегов — персонажи/локации, которых нет ни в тегах,
  // ни в тексте пунктов плана (дыры в арках до начала письма).
  const coverageMiss = useMemo(() => {
    if (plan.length === 0) return { chars: [] as string[], locs: [] as string[] }
    const tokens = plan.map((p) => `${p.text} ${p.note ?? ''}`).join(' ').toLowerCase()
      .split(/[^а-яёa-z0-9]+/).filter(Boolean)
    const taggedChars = new Set(plan.flatMap((p) => p.charTags ?? []))
    const taggedLocs = new Set(plan.map((p) => p.locTag).filter((x): x is string => !!x))
    const miss = (list: { id: string; name?: string }[], tagged: Set<string>) =>
      list.filter((e) => e.name?.trim() && !tagged.has(e.id) && !planNameHit(tokens, e.name)).map((e) => e.name!.trim())
    return { chars: miss(characters, taggedChars), locs: miss(locations, taggedLocs) }
  }, [plan, characters, locations])

  // T-355/P1: иерархия — sequence открывает группу (вложенные пункты с отступом
  // до следующей sequence/act), act — граница верхнего уровня.
  const indents = useMemo(() => {
    const res: number[] = []
    let lvl = 0
    for (const p of plan) {
      const k = p.kind ?? 'scene'
      if (k === 'act') { lvl = 0; res.push(0) }
      else if (k === 'sequence') { lvl = 1; res.push(0) }
      else res.push(lvl)
    }
    return res
  }, [plan])

  const charName = (id: string) => characters.find((c) => c.id === id)?.name ?? '?'
  const locName = (id?: string) => id ? (locations.find((l) => l.id === id)?.name ?? '?') : ''
  // T-355: автоподсказка тегов — имена персонажей/локаций из текста, ещё не привязанные.
  // T-355/P1: матч по основе слова — «ЕЛЕНУ» находит «ЕЛЕНА» (имена ≥5 букв,
  // отсекаем последнее окончание); короткие имена — только точное совпадение,
  // иначе «МАРК» ловил бы «марка» из «КВАРТИРА МАРКА».
  const suggestTags = (p: DevPlannedScene) => {
    const tagged = new Set([...(p.charTags ?? []), ...(p.locTag ? [p.locTag] : [])])
    const tokens = `${p.text} ${p.note ?? ''}`.toLowerCase().split(/[^а-яёa-z0-9]+/).filter(Boolean)
    const nameHit = (name: string) => planNameHit(tokens, name)
    const out: Array<{ id: string; label: string; isLoc: boolean }> = []
    for (const c of characters) {
      if (tagged.has(c.id) || !c.name?.trim() || !nameHit(c.name)) continue
      out.push({ id: c.id, label: c.name, isLoc: false })
    }
    for (const l of locations) {
      if (tagged.has(l.id) || !l.name?.trim() || !nameHit(l.name)) continue
      out.push({ id: l.id, label: l.name, isLoc: true })
    }
    return out.slice(0, 4)
  }
  const addTag = (p: DevPlannedScene, id: string, isLoc: boolean) => {
    if (isLoc) upd(p.id, { locTag: id })
    else upd(p.id, { charTags: [...new Set([...(p.charTags ?? []), id])] })
  }

  const addItem = (kind: string) => onPlanChange([...plan, { id: uid(), kind: kind as DevPlannedScene['kind'], text: '' }])

  /* ── T-359: ДОСКА — план колонками по границам акт/секвенция.
   *  Порядок плана = порядок сцен в сценарии: колонки слева направо,
   *  карточки сверху вниз — тот же линейный массив, другой вид.
   *  Drag карточки = moveItem; drag заголовка колонки = перенос всей колонки
   *  (граница + её пункты) целиком. Данных новых нет — board = view. */
  const [boardView, setBoardView] = useState(() => localStorage.getItem('kinoplan-plan-view') === 'board')
  const toggleView = () => {
    const next = !boardView
    setBoardView(next)
    localStorage.setItem('kinoplan-plan-view', next ? 'board' : 'list')
  }
  const isBoundary = (p?: DevPlannedScene) => (p?.kind === 'act' || p?.kind === 'sequence')
  interface BoardColumn { header?: DevPlannedScene; headerIdx?: number; items: { p: DevPlannedScene; idx: number }[] }
  const boardColumns = useMemo(() => {
    const cols: BoardColumn[] = [{ items: [] }]
    plan.forEach((p, idx) => {
      if (isBoundary(p)) cols.push({ header: p, headerIdx: idx, items: [] })
      else cols[cols.length - 1].items.push({ p, idx })
    })
    return cols
  }, [plan])
  // drag-состояние: 'card' — пункт плана; 'col' — колонка целиком (её граница)
  const [boardDrag, setBoardDrag] = useState<{ type: 'card' | 'col'; idx: number } | null>(null)
  const [boardDrop, setBoardDrop] = useState<
    | { kind: 'card'; idx: number; pos: 'before' | 'after' }
    | { kind: 'colside'; headerIdx: number; pos: 'before' | 'after' }
    | { kind: 'colbody'; colIdx: number }
    | null>(null)
  const resetBoardDrag = () => { setBoardDrag(null); setBoardDrop(null) }
  /** Граница + её пункты — эксклюзивный конец колонки в плоском массиве */
  const colEndIdx = (arr: DevPlannedScene[], headerIdx: number) => {
    let e = headerIdx + 1
    while (e < arr.length && !isBoundary(arr[e])) e++
    return e
  }
  /** Колонка целиком → до/после другой колонки (targetHeaderIdx=-1 → в самое начало) */
  const moveBoardColumn = (fromIdx: number, targetHeaderIdx: number, pos: 'before' | 'after') => {
    if (fromIdx === targetHeaderIdx) return
    const end = colEndIdx(plan, fromIdx)
    const range = plan.slice(fromIdx, end)
    const rest = [...plan.slice(0, fromIdx), ...plan.slice(end)]
    let ins: number
    if (targetHeaderIdx < 0) ins = 0
    else {
      const t = rest.findIndex((x) => x.id === plan[targetHeaderIdx].id)
      ins = pos === 'before' ? t : colEndIdx(rest, t)
    }
    rest.splice(ins, 0, ...range)
    onPlanChange(rest)
  }
  /** Карточка → конец колонки (или в её начало, если колонка пустая) */
  const dropCardIntoColumn = (fromIdx: number, col: BoardColumn) => {
    const last = col.items[col.items.length - 1]
    if (last) { if (last.idx !== fromIdx) moveItem(fromIdx, last.idx, 'after') }
    else if (col.headerIdx != null) moveItem(fromIdx, col.headerIdx, 'after')
    else if (plan.length) moveItem(fromIdx, 0, 'before')
  }
  /** «+ карточка» внизу колонки → новая сцена в конце колонки */
  const addCardToColumn = (col: BoardColumn, kind: DevPlannedScene['kind']) => {
    const last = col.items[col.items.length - 1]
    const at = last ? last.idx + 1 : col.headerIdx != null ? col.headerIdx + 1 : 0
    const it: DevPlannedScene = { id: uid(), kind, text: '' }
    const next = [...plan]
    next.splice(at, 0, it)
    onPlanChange(next)
    focusEl(`[data-board-text="${it.id}"]`)
  }
  /** I-213: «Из сценария» — план задним числом: пункты-сцены из свободных
   *  сцен серии (не связанных ни с одним пунктом). Сразу с sceneId — статус
   *  «в сценарии»; теги — по именам cast/location. Идемпотентно. */
  const importFromScript = () => {
    const norm = (s: string) => s.trim().toLowerCase()
    const newItems: DevPlannedScene[] = freeScenes.map((s) => {
      const firstLine = (s.autoSynopsis ?? actionTexts.get(s.id) ?? '').split(/\n/)[0].trim()
      const charTags = [...new Set(
        [...(s.cast ?? []), ...(s.dialogCharacters ?? [])]
          .map((nm) => characters.find((c) => c.name?.trim() && norm(c.name) === norm(nm))?.id)
          .filter((x): x is string => !!x))]
      const locTag = locations.find((l) =>
        l.name?.trim() && s.location && norm(s.location).includes(norm(l.name)))?.id
      return {
        id: uid(), kind: 'scene' as const,
        text: firstLine.slice(0, 140) || s.location || `Сцена ${s.number}`,
        sceneId: s.id,
        ...(charTags.length ? { charTags } : {}),
        ...(locTag ? { locTag } : {}),
      }
    })
    if (newItems.length) onPlanChange([...plan, ...newItems])
  }
  const statusOf = (p: DevPlannedScene) => {
    const scene = p.sceneId ? scenes.find((s) => s.id === p.sceneId) : undefined
    const actionText = p.sceneId ? actionTexts.get(p.sceneId) : undefined
    const changed = !!p.sceneId && p.pushedText != null && (p.text !== p.pushedText || (p.note ?? '') !== (p.pushedNote ?? ''))
    const rewritten = !!p.sceneId && !!scene && p.pushedText != null && actionText != null && actionText !== p.pushedText.trim()
    const lost = !!p.sceneId && !scene
    const statusColor = lost ? '#ef4444' : !p.sceneId ? '#9ca3af' : changed ? '#f59e0b' : '#34d399'
    const statusLabel = lost ? 'потеряна' : !p.sceneId ? 'в плане' : changed ? 'план изменился' : 'в сценарии'
    return { scene, changed, rewritten, lost, statusColor, statusLabel }
  }

  /* T-358: скоростной ввод без мыши (аутлайнер): Enter — новый пункт,
   * Tab — бит, Enter на пустом бите — выход на уровень сцен,
   * Backspace на пустом бите — удалить бит. Фокус — через data-атрибуты. */
  const [compact, setCompact] = useState(false)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const focusEl = (sel: string) =>
    requestAnimationFrame(() => (document.querySelector(sel) as HTMLElement | null)?.focus())
  const insertAt = (idx: number, kind: DevPlannedScene['kind']) => {
    const it: DevPlannedScene = { id: uid(), kind, text: '' }
    const next = [...plan]
    next.splice(idx, 0, it)
    onPlanChange(next)
    return it
  }
  const insertAfter = (idx: number, kind: DevPlannedScene['kind']) => insertAt(idx + 1, kind)

  // T-355: драг-реордер — порядок плана = порядок сцен в сценарии (авто-синк на ScriptPage)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)
  // T-355: позиция вставки при drag — линия до/после пункта
  const [overPos, setOverPos] = useState<'before' | 'after' | null>(null)
  const moveItem = (from: number, to: number, pos: 'before' | 'after' = 'before') => {
    if (from < 0 || to < 0 || to >= plan.length || from >= plan.length) return
    if (from === to && (pos === 'before' || to === plan.length - 1)) return
    const next = [...plan]
    const [it] = next.splice(from, 1)
    // индекс цели в массиве БЕЗ перетаскиваемого пункта
    let ins = next.findIndex((x) => x.id === plan[to].id)
    if (ins < 0) return
    if (pos === 'after') ins += 1
    next.splice(ins, 0, it)
    onPlanChange(next)
  }

  // T-355/P0: чистка пустых пунктов — по blur, не на каждый ввод
  // (иначе свежедобавленный пустой пункт исчезал бы сразу, а trim на каждый
  // keystroke съедал бы пробелы в конце строки)
  const cleanupOnBlur = (itemId: string) => {
    const p = plan.find((x) => x.id === itemId)
    if (!p) return
    const empty = !p.text.trim() && !p.note?.trim() && !p.sceneId
      && !(p.charTags?.length) && !p.locTag
    if (empty) {
      onPlanChange(plan.filter((x) => x.id !== itemId))
      return
    }
    const cleaned = plan.map((x) => x.id === itemId
      ? { ...x, text: x.text.trim(), note: x.note?.trim() || undefined }
      : x)
    if (cleaned.some((x, i) => x !== plan[i])) onPlanChange(cleaned)
  }

  return (
    /* space-* и px/py-утилиты под глобальным *-сбросом мёртвы — flex+gap и inline-паддинги */
    <div className="flex flex-col gap-3">
      {/* T-355/P1: порядок сцен в сценарии разошёлся с планом (ручная перестановка) */}
      {orderDiverged && onSyncOrder && (
        <div className="flex items-center justify-between gap-3 rounded-lg"
          style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)', padding: '8px 12px' }}>
          <span className="text-[11px]" style={{ color: '#f59e0b' }}>
            Порядок сцен в сценарии изменён вручную — не совпадает с планом
          </span>
          <button
            onClick={() => onSyncOrder(episode)}
            className="text-[10px] font-semibold rounded-lg shrink-0 transition-all hover:brightness-110"
            style={{ background: 'rgba(245,158,11,0.15)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.4)', padding: '4px 10px' }}
            title="Переставить сцены в сценарии в порядке плана">
            Применить порядок плана
          </button>
        </div>
      )}
      {/* T-355: ненавязчивый прогресс + batch push; T-358: компакт-режим; T-359: доска.
          Тулбар + покрытие — единый sticky-блок: при скролле плана не уезжают */}
      <div className="sticky top-0 z-10 -mx-1 px-1 flex flex-col gap-2"
        style={{ background: cardBg ?? 'transparent', paddingTop: 8, paddingBottom: 8 }}>
      {(plan.length > 0 || freeScenes.length > 0) && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[12px]" style={{ color: textSecondary }}>
            {sceneItems.length > 0 ? `В сценарии: ${inScript} из ${sceneItems.length}` : ''}
          </span>
          <div className="flex items-center gap-2">
            {/* переключатель вида — в стиле под-табов Разработки (акцент #fb923c) */}
            <div className="flex rounded-lg gap-0.5" style={{ border: `1px solid ${border}`, padding: 2 }}>
              {([['list', 'Список', List], ['board', 'Доска', LayoutGrid]] as const).map(([v, l, Icon]) => (
                <button key={v}
                  onClick={() => { if (boardView !== (v === 'board')) toggleView() }}
                  className={`text-[13px] rounded-md flex items-center gap-2 transition-all ${hovCls}`}
                  style={{
                    padding: '8px 16px',
                    fontWeight: boardView === (v === 'board') ? 600 : 500,
                    background: boardView === (v === 'board') ? 'rgba(249,115,22,0.12)' : 'transparent',
                    color: boardView === (v === 'board') ? '#fb923c' : textSecondary,
                    border: '1px solid transparent',
                  }}
                  title={v === 'board' ? 'План колонками: акты и секвенции — колонки, пункты — карточки' : 'План списком'}>
                  <Icon size={15} /> {l}
                </button>
              ))}
            </div>
            {!boardView && (
            <button
              onClick={() => { setCompact(!compact); setExpandedIds(new Set()) }}
              className={`text-[13px] font-medium rounded-lg flex items-center gap-2 transition-all ${hovCls}`}
              style={{
                padding: '8px 16px',
                background: compact ? 'rgba(249,115,22,0.12)' : 'transparent',
                color: compact ? '#fb923c' : textSecondary,
                border: `1px ${compact ? 'solid' : 'dashed'} ${compact ? 'rgba(249,115,22,0.4)' : border}`,
              }}
              title={compact ? 'Развернуть все пункты' : 'Свернуть в плотный список — вся серия на одном экране'}>
              <Rows3 size={15} /> {compact ? 'Развёрнуто' : 'Компактно'}
            </button>
            )}
            {freeScenes.length > 0 && (
            <button
              onClick={importFromScript}
              className="text-[13px] font-semibold rounded-lg flex items-center gap-2 transition-all hover:brightness-110"
              style={{ background: 'rgba(129,140,248,0.12)', color: '#818cf8', border: '1px solid rgba(129,140,248,0.4)', padding: '8px 16px' }}
              title="Создать пункты плана из сцен серии, не связанных с планом — сразу с привязкой и тегами по именам">
              <Download size={15} /> Из сценария ({freeScenes.length})
            </button>
            )}
          {onPushPlanScene && inScript < sceneItems.length && (
            <button
              onClick={() => {
                const todo = plan.filter((p) => (p.kind ?? 'scene') === 'scene' && p.text.trim() && (!p.sceneId || !sceneIdSet.has(p.sceneId)))
                if (!todo.length) return
                if (!window.confirm(`Отправить ${todo.length} пунктов плана в сценарий?`)) return
                todo.forEach((p) => onPushPlanScene(episode, p.id))
              }}
              className="text-[13px] font-semibold rounded-lg flex items-center gap-2 transition-all hover:brightness-110"
              style={{ background: 'rgba(52,211,153,0.12)', color: '#34d399', border: '1px solid rgba(52,211,153,0.4)', padding: '8px 16px' }}
              title="Отправить все ненаписанные сцены плана в сценарий">
              <Send size={15} /> В сценарий все
            </button>
          )}
          </div>
        </div>
      )}

      {/* T-355/P2: покрытие тегов — имена, не упомянутые ни в тегах, ни в тексте плана */}
      {(coverageMiss.chars.length > 0 || coverageMiss.locs.length > 0) && (
        <div className="text-[12px] leading-relaxed" style={{ color: textSecondary }}>
          Не упомянуты в плане:{' '}
          {[...coverageMiss.chars, ...coverageMiss.locs].map((n) => n.toUpperCase()).join(', ')}
        </div>
      )}
      {/* T-361: фильтр по сюжетным линиям — приглушает пункты без выбранных линий */}
      {storylines.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap"
          title="Фильтр по сюжетным линиям — пункты без выбранных линий приглушаются. Управление линиями — вкладка «Линии»">
          <span className="text-[10px] uppercase tracking-wide shrink-0" style={{ color: textSecondary, opacity: 0.55 }}>линии:</span>
          {storylines.map((l) => {
            const on = lineFilter?.has(l.id)
            return (
              <button key={l.id}
                onClick={() => {
                  const s = new Set(lineFilter)
                  if (s.has(l.id)) s.delete(l.id); else s.add(l.id)
                  onLineFilterChange?.(s)
                }}
                className="text-[11px] font-semibold rounded-full flex items-center gap-1.5 transition-all"
                style={{
                  padding: '3px 10px',
                  background: on ? `${l.color}26` : 'transparent',
                  color: on ? l.color : textSecondary,
                  border: `1px ${on ? 'solid' : 'dashed'} ${on ? l.color : border}`,
                }}
                title={on ? 'Снять фильтр по этой линии' : 'Показать только пункты этой линии'}>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: l.color }} />
                {l.name}
                <span style={{ opacity: 0.6 }}>{lineCountInPlan(plan, l.id)}</span>
              </button>
            )
          })}
          {(lineFilter?.size ?? 0) > 0 && (
            <>
              <button onClick={() => onLineFilterChange?.(new Set())}
                className="text-[10px] rounded-full kp-hover"
                style={{ color: textSecondary, padding: '3px 8px' }}
                title="Снять фильтр">× сброс</button>
              {!plan.some((p) => (p.kind ?? 'scene') === 'scene' && [...(lineFilter ?? [])].some((id) => itemHasLine(p, id))) && (
                <span className="text-[10px] italic" style={{ color: textSecondary, opacity: 0.7 }}>
                  — в этом плане сцен с этими линиями нет
                </span>
              )}
            </>
          )}
        </div>
      )}
      </div>

      {/* T-359: доска — секции по границам акт/секвенция во всю ширину; карточки — сеткой рядами.
          Порядок карточек = порядок сцен. Карточка: drag — реордер/перенос между секциями;
          заголовок: drag — секция целиком (вверх/вниз). */}
      {boardView && (
        <div className="flex flex-col gap-3" style={{ minHeight: 140 }}>
          {boardColumns.map((col, ci) => {
            if (!col.header && col.items.length === 0 && boardColumns.length > 1) return null
            const hkm = col.header ? PLAN_KIND_META[col.header.kind ?? 'scene'] : null
            const bodyOver = boardDrop?.kind === 'colbody' && boardDrop.colIdx === ci
            return (
              <div key={col.header?.id ?? '__start'}
                className="flex flex-col gap-2 rounded-xl"
                style={{
                  background: bodyOver ? 'rgba(129,140,248,0.07)' : 'transparent',
                  border: `1px dashed ${bodyOver ? '#818cf8' : 'transparent'}`,
                  padding: 6,
                }}
                onDragOver={(e) => {
                  if (!boardDrag) return
                  e.preventDefault()
                  if (boardDrop?.kind !== 'colbody' || boardDrop.colIdx !== ci) setBoardDrop({ kind: 'colbody', colIdx: ci })
                }}
                onDragLeave={(e) => { if (e.currentTarget === e.target && bodyOver) setBoardDrop(null) }}
                onDrop={(e) => {
                  e.preventDefault(); e.stopPropagation()
                  if (!boardDrag) return
                  if (boardDrag.type === 'card') dropCardIntoColumn(boardDrag.idx, col)
                  else if (col.headerIdx != null) moveBoardColumn(boardDrag.idx, col.headerIdx, 'after')
                  resetBoardDrag()
                }}>
                {/* заголовок колонки = пункт-граница; сам он drag-ручка колонки целиком */}
                {col.header && hkm ? (() => {
                  const hi = col.headerIdx!
                  const side = boardDrop?.kind === 'colside' && boardDrop.headerIdx === hi ? boardDrop.pos : null
                  return (
                    <div
                      draggable
                      onDragStart={(e) => { setBoardDrag({ type: 'col', idx: hi }); e.dataTransfer.effectAllowed = 'move' }}
                      onDragEnd={resetBoardDrag}
                      onDragOver={(e) => {
                        if (!boardDrag) return
                        e.preventDefault(); e.stopPropagation()
                        if (boardDrag.type === 'col') {
                          const r = e.currentTarget.getBoundingClientRect()
                          const pos = e.clientY < r.top + r.height / 2 ? 'before' : 'after'
                          if (boardDrop?.kind !== 'colside' || boardDrop.headerIdx !== hi || boardDrop.pos !== pos) setBoardDrop({ kind: 'colside', headerIdx: hi, pos })
                        } else if (boardDrop?.kind !== 'colbody' || boardDrop.colIdx !== ci) setBoardDrop({ kind: 'colbody', colIdx: ci })
                      }}
                      onDrop={(e) => {
                        e.preventDefault(); e.stopPropagation()
                        if (!boardDrag) return
                        if (boardDrag.type === 'col') {
                          const r = e.currentTarget.getBoundingClientRect()
                          moveBoardColumn(boardDrag.idx, hi, e.clientY < r.top + r.height / 2 ? 'before' : 'after')
                        } else moveItem(boardDrag.idx, hi, 'after')
                        resetBoardDrag()
                      }}
                      className="rounded-lg cursor-grab active:cursor-grabbing"
                      style={{
                        background: `${hkm.c}1f`, border: `1px solid ${hkm.c}55`,
                        opacity: boardDrag?.type === 'col' && boardDrag.idx === hi ? 0.4 : 1,
                        padding: '6px 10px',
                        ...(side ? { boxShadow: `inset 0 ${side === 'before' ? 3 : -3}px 0 ${hkm.c}` } : {}),
                      }}
                      title="Перетащить — секция переезжает целиком со всеми карточками (вверх/вниз)">
                      <div className="flex items-center gap-1.5">
                        <GripVertical size={11} style={{ color: hkm.c }} />
                        <span className="text-[9px] font-bold uppercase tracking-wide" style={{ color: hkm.c }}>{hkm.l}</span>
                        <span className="flex-1" />
                        {col.items.length > 0 && (
                          <span className="text-[9px]" style={{ color: hkm.c }}>{col.items.length} п.</span>
                        )}
                      </div>
                      <input
                        value={col.header.text}
                        data-plan-text={col.header.id}
                        onChange={(e) => upd(col.header!.id, { text: e.target.value })}
                        onBlur={() => cleanupOnBlur(col.header!.id)}
                        placeholder={col.header.kind === 'act' ? 'Название акта…' : 'Название секвенции…'}
                        className="w-full bg-transparent text-[12px] font-semibold outline-none mt-0.5"
                        style={{ color: hkm.c }} />
                    </div>
                  )
                })() : (
                  <div className="rounded-lg"
                    style={{
                      padding: '6px 10px',
                      ...(boardDrop?.kind === 'colside' && boardDrop.headerIdx === -1 ? { boxShadow: 'inset 0 3px 0 #818cf8' } : {}),
                    }}
                    onDragOver={(e) => {
                      if (!boardDrag) return
                      e.preventDefault(); e.stopPropagation()
                      if (boardDrag.type === 'col') {
                        if (boardDrop?.kind !== 'colside' || boardDrop.headerIdx !== -1) setBoardDrop({ kind: 'colside', headerIdx: -1, pos: 'before' })
                      } else if (boardDrop?.kind !== 'colbody' || boardDrop.colIdx !== ci) setBoardDrop({ kind: 'colbody', colIdx: ci })
                    }}
                    onDrop={(e) => {
                      e.preventDefault(); e.stopPropagation()
                      if (!boardDrag) return
                      if (boardDrag.type === 'col') moveBoardColumn(boardDrag.idx, -1, 'before')
                      else dropCardIntoColumn(boardDrag.idx, col)
                      resetBoardDrag()
                    }}>
                    <span className="text-[10px]" style={{ color: textSecondary }}>Без границ</span>
                  </div>
                )}
                {/* карточки секции — сеткой рядами, не одной колонкой вниз */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10, alignItems: 'start' }}>
                {col.items.map(({ p, idx }) => {
                  const kind = p.kind ?? 'scene'
                  const isScene = kind === 'scene'
                  const st = statusOf(p)
                  const over = boardDrop?.kind === 'card' && boardDrop.idx === idx ? boardDrop.pos : null
                  return (
                    <div key={p.id}
                      onDragOver={(e) => {
                        if (!boardDrag || boardDrag.type !== 'card') return
                        e.preventDefault(); e.stopPropagation()
                        const r = e.currentTarget.getBoundingClientRect()
                        const pos = e.clientX < r.left + r.width / 2 ? 'before' : 'after'
                        if (boardDrop?.kind !== 'card' || boardDrop.idx !== idx || boardDrop.pos !== pos) setBoardDrop({ kind: 'card', idx, pos })
                      }}
                      onDragLeave={(e) => { if (e.currentTarget === e.target && over) setBoardDrop(null) }}
                      onDrop={(e) => {
                        e.preventDefault(); e.stopPropagation()
                        if (boardDrag?.type === 'card' && boardDrag.idx !== idx) {
                          const r = e.currentTarget.getBoundingClientRect()
                          moveItem(boardDrag.idx, idx, e.clientX < r.left + r.width / 2 ? 'before' : 'after')
                        }
                        resetBoardDrag()
                      }}
                      className="rounded-lg flex flex-col gap-1.5 relative"
                      style={{
                        background: isScene ? fieldBg : 'transparent',
                        border: `1px ${isScene ? 'solid' : 'dashed'} ${border}`,
                        boxShadow: over ? `inset ${over === 'before' ? '' : '-'}3px 0 0 #818cf8` : undefined,
                        opacity: boardDrag?.type === 'card' && boardDrag.idx === idx ? 0.4 : dimmed(p) ? (isScene ? 0.3 : 0.5) : 1,
                        padding: '8px 10px',
                      }}>
                      {/* T-361: полоска линий слева карточки — стек цветов (радиус = углу карточки,
                          overflow-hidden не ставим — обрежет поповер «+ линия») */}
                      {isScene && lineStripGradient(storylines, itemLines(p)) && (
                        <div className="absolute top-0 bottom-0 left-0" style={{ width: 4, borderRadius: '8px 0 0 8px', background: lineStripGradient(storylines, itemLines(p)) }} />
                      )}
                      {/* зона 1 — шапка: порядок, тип, статус, удаление */}
                      <div className="flex items-center gap-1.5">
                        <button
                          draggable
                          onDragStart={(e) => { setBoardDrag({ type: 'card', idx }); e.dataTransfer.effectAllowed = 'move' }}
                          onDragEnd={resetBoardDrag}
                          title="Перетащить — порядок плана задаёт порядок сцен в сценарии"
                          className="cursor-grab active:cursor-grabbing shrink-0 kp-hover-icon transition-all"
                          style={{ color: textSecondary }}>
                          <GripVertical size={11} />
                        </button>
                        <span className="text-[10px] font-bold w-5 text-right shrink-0" style={{ color: textSecondary }}>{idx + 1}.</span>
                        {!isScene && (
                          <span className="text-[9px] font-bold uppercase rounded shrink-0"
                            style={{ color: PLAN_KIND_META[kind].c, border: `1px solid ${PLAN_KIND_META[kind].c}55`, padding: '1px 6px' }}>
                            {PLAN_KIND_META[kind].l}
                          </span>
                        )}
                        {(p.beats?.length ?? 0) > 0 && (
                          <span className="text-[10px] shrink-0" style={{ color: textSecondary }} title="Битов в пункте">{p.beats!.length} бит.</span>
                        )}
                        <span className="flex-1" />
                        {isScene && (
                          <span className="text-[10px] font-semibold rounded-full shrink-0"
                            style={{ color: st.statusColor, background: `${st.statusColor}18`, border: `1px solid ${st.statusColor}44`, padding: '1px 8px' }}
                            title={`Статус: ${st.statusLabel}`}>
                            {st.lost ? 'потеряна' : !p.sceneId ? 'в плане' : st.changed ? 'изменён' : 'в сценарии'}
                          </span>
                        )}
                        <button onClick={() => del(p)} title="Удалить пункт"
                          className="rounded kp-hover-icon shrink-0" style={{ color: textSecondary, padding: 3 }}>
                          <X size={11} />
                        </button>
                      </div>
                      {/* зона 2 — текст сцены */}
                      <textarea
                        value={p.text}
                        data-board-text={p.id}
                        onChange={(e) => upd(p.id, { text: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            const it = insertAfter(idx, kind === 'note' ? 'note' : 'scene')
                            focusEl(`[data-board-text="${it.id}"]`)
                          }
                        }}
                        onBlur={() => cleanupOnBlur(p.id)}
                        placeholder={isScene ? 'Что происходит в сцене…' : 'Заметка / референс…'}
                        rows={2}
                        className="w-full rounded-md text-[12px] resize-none outline-none leading-relaxed"
                        style={{ background: 'transparent', border: `1px dashed ${border}`, color: isScene ? textPrimary : textSecondary, padding: '6px 8px' }} />
                      {/* зона 3 — теги: кто и где в сцене */}
                      {isScene && ((p.charTags?.length ?? 0) > 0 || p.locTag || suggestTags(p).length > 0) && (
                        <div className="flex items-center gap-1 flex-wrap"
                          title="Кто и где в сцене — учитывается в Разработке и Разбивке. «+ …» — теги, найденные в тексте">
                          {((p.charTags?.length ?? 0) > 0 || p.locTag) && (
                            <span className="text-[9px] uppercase tracking-wide shrink-0" style={{ color: textSecondary, opacity: 0.55 }}>теги:</span>
                          )}
                          {(p.charTags ?? []).map((id) => (
                            <span key={id} className="text-[10px] font-semibold rounded-full flex items-center gap-0.5"
                              style={{ background: 'rgba(129,140,248,0.12)', color: '#818cf8', border: '1px solid rgba(129,140,248,0.3)', padding: '2px 8px' }}
                              title="Персонаж — в сцене">
                              {charName(id)}
                              <button className="kp-hover-icon transition-all" onClick={() => upd(p.id, { charTags: (p.charTags ?? []).filter((x) => x !== id) })}>×</button>
                            </span>
                          ))}
                          {p.locTag && (
                            <span className="text-[10px] font-semibold rounded-full flex items-center gap-0.5"
                              style={{ background: 'rgba(52,211,153,0.1)', color: '#34d399', border: '1px solid rgba(52,211,153,0.3)', padding: '2px 8px' }}
                              title="Локация сцены">
                              📍 {locName(p.locTag)}
                              <button className="kp-hover-icon transition-all" onClick={() => upd(p.id, { locTag: undefined })}>×</button>
                            </span>
                          )}
                          {suggestTags(p).length > 0 && (
                            <span className="text-[9px] shrink-0" style={{ color: textSecondary, opacity: 0.55 }}>
                              {(p.charTags?.length ?? 0) > 0 || p.locTag ? '· найдено:' : 'найдено в тексте:'}
                            </span>
                          )}
                          {suggestTags(p).map((s) => (
                            <button key={s.id} onClick={() => addTag(p, s.id, s.isLoc)}
                              className="text-[10px] rounded-full kp-hover"
                              style={{ color: textSecondary, border: `1px dashed ${border}`, padding: '2px 8px' }}
                              title="Нажми — добавить тег из текста пункта">+ {s.label}</button>
                          ))}
                        </div>
                      )}
                      {/* зона 3.5 — сюжетные линии (T-361) */}
                      {isScene && (
                        <div className="flex items-center gap-1 flex-wrap"
                          title="Сюжетные линии — матрица присутствия на вкладке «Линии»">
                          <span className="text-[9px] uppercase tracking-wide shrink-0" style={{ color: textSecondary, opacity: 0.55 }}>линии:</span>
                          {(p.lineTags ?? []).map((id) => {
                            const l = storylines.find((x) => x.id === id)
                            if (!l) return null
                            return (
                              <span key={id} className="text-[10px] font-semibold rounded-full flex items-center gap-0.5"
                                style={{ background: `${l.color}1f`, color: l.color, border: `1px solid ${l.color}55`, padding: '1px 7px' }}>
                                {l.name}
                                <button className="kp-hover-icon" onClick={() => upd(p.id, { lineTags: (p.lineTags ?? []).filter((x) => x !== id) })}>×</button>
                              </span>
                            )
                          })}
                          <LineTagPicker mini
                            lines={storylines} value={p.lineTags ?? []}
                            onChange={(v) => upd(p.id, { lineTags: v })}
                            onCreateLine={onCreateLine}
                            isDark={isDark} textPrimary={textPrimary} textSecondary={textSecondary} fieldBg={fieldBg} border={border} />
                        </div>
                      )}
                      {/* зона 4 — связь со сценарем */}
                      {st.scene && (
                        <div className="flex items-center gap-1.5" title="Связанная сцена сценария">
                          <button
                            onClick={() => onSceneClick?.(st.scene!.id)}
                            className="text-[10px] font-semibold rounded-full hover:brightness-125"
                            style={{ background: 'rgba(129,140,248,0.12)', color: '#818cf8', border: '1px solid rgba(129,140,248,0.3)', padding: '2px 8px' }}
                            title="Перейти к сцене в сценарии">
                            → сцена {st.scene.number}{st.scene.location ? ` · ${st.scene.location}` : ''}
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
                <button
                  onClick={() => addCardToColumn(col, 'scene')}
                  className="text-[11px] font-semibold rounded-lg kp-hover"
                  style={{ color: textSecondary, border: `1px dashed ${border}`, padding: '8px 10px', minHeight: 40 }}
                  title="Добавить сцену в конец этой секции">
                  + карточка
                </button>
                </div>
              </div>
            )
          })}
          {/* добавление разделителей и заметок — в конец плана */}
          <div className="flex items-center gap-2 flex-wrap" style={{ paddingTop: 4 }}>
            <span className="text-[11px]" style={{ color: textSecondary }}>Добавить:</span>
            <button onClick={() => addItem('act')}
              className="text-[11px] font-semibold rounded-lg kp-hover"
              style={{ color: PLAN_KIND_META.act.c, border: `1px dashed ${PLAN_KIND_META.act.c}55`, padding: '6px 12px' }}
              title="Добавить границу акта в конец плана — откроет новую секцию">
              + Акт
            </button>
            <button onClick={() => addItem('teaser')}
              className="text-[11px] font-semibold rounded-lg kp-hover"
              style={{ color: PLAN_KIND_META.teaser.c, border: `1px dashed ${PLAN_KIND_META.teaser.c}55`, padding: '6px 12px' }}
              title="Добавить тизер — граница холодного открытия">
              + Тизер
            </button>
            <button onClick={() => addItem('sequence')}
              className="text-[11px] font-semibold rounded-lg kp-hover"
              style={{ color: PLAN_KIND_META.sequence.c, border: `1px dashed ${PLAN_KIND_META.sequence.c}55`, padding: '6px 12px' }}
              title="Добавить секвенцию в конец плана">
              + Секвенция
            </button>
            <button onClick={() => addItem('note')}
              className="text-[11px] font-semibold rounded-lg kp-hover"
              style={{ color: PLAN_KIND_META.note.c, border: `1px dashed ${PLAN_KIND_META.note.c}55`, padding: '6px 12px' }}
              title="Добавить заметку в конец плана">
              + Заметка
            </button>
            {/* T-362: костяк на доске тоже — каркас в конец плана, новые секции */}
            <SkeletonMenu
              episodes={skeletonEpisodes}
              onInsert={(items) => onPlanChange([...plan, ...items])}
              isDark={isDark} textPrimary={textPrimary} textSecondary={textSecondary} fieldBg={fieldBg} border={border} />
          </div>
        </div>
      )}

      {!boardView && plan.map((p, i) => {
        const kind = p.kind ?? 'scene'
        const isScene = kind === 'scene'
        const scene = p.sceneId ? scenes.find((s) => s.id === p.sceneId) : undefined
        const actionText = p.sceneId ? actionTexts.get(p.sceneId) : undefined
        const changed = !!p.sceneId && p.pushedText != null && (p.text !== p.pushedText || (p.note ?? '') !== (p.pushedNote ?? ''))
        const rewritten = !!p.sceneId && !!scene && p.pushedText != null && actionText != null && actionText !== p.pushedText.trim()
        const lost = !!p.sceneId && !scene
        const km = PLAN_KIND_META[kind]
        const statusColor = lost ? '#ef4444' : !p.sceneId ? '#9ca3af' : changed ? '#f59e0b' : '#34d399'
        const statusLabel = lost ? 'потеряна' : !p.sceneId ? 'в плане' : changed ? 'план изменился' : 'в сценарии'
        return (
          <Fragment key={p.id}>
          {/* T-362: зазор «вставить сюда» — перед каждым пунктом (включая первый) */}
          <GapInsert
            onPick={(k) => { const it = insertAt(i, k); focusEl(`[data-plan-text="${it.id}"]`) }}
            isDark={isDark} textSecondary={textSecondary} border={border} />
          <div
            onDragOver={(e) => {
              e.preventDefault()
              const r = e.currentTarget.getBoundingClientRect()
              const pos = e.clientY < r.top + r.height / 2 ? 'before' : 'after'
              if (overIdx !== i) setOverIdx(i)
              setOverPos(pos)
            }}
            onDrop={(e) => { e.preventDefault(); if (dragIdx != null && dragIdx !== i) moveItem(dragIdx, i, overPos ?? 'before'); setDragIdx(null); setOverIdx(null); setOverPos(null) }}
            onDragLeave={() => { if (overIdx === i) { setOverIdx(null); setOverPos(null) } }}
            onKeyDown={(e) => {
              if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                e.preventDefault()
                if (e.key === 'ArrowUp') moveItem(i, i - 1, 'before')
                else moveItem(i, i + 1, 'after')
              }
            }}
            className="group flex items-start gap-3 rounded-lg transition-all"
            style={{
              ...(overIdx === i && dragIdx !== i && overPos
                ? { boxShadow: `inset 0 ${overPos === 'before' ? 2 : -2}px 0 ${km.c}` }
                : {}),
              paddingLeft: (indents[i] ?? 0) * 18,
              /* визуальная граница между пунктами — иначе список идёт сплошной лентой */
              ...(i > 0 ? { borderTop: `1px solid ${border}`, paddingTop: 14 } : {}),
              /* T-361: фильтр линий — несовпадающее приглушаем, не прячем */
              opacity: dimmed(p) ? (isScene ? 0.25 : 0.4) : 1,
            }}>
            <div className="flex flex-col items-center pt-2 shrink-0">
              <button
                draggable
                onDragStart={(e) => { setDragIdx(i); e.dataTransfer.effectAllowed = 'move' }}
                onDragEnd={() => { setDragIdx(null); setOverIdx(null); setOverPos(null) }}
                title="Перетащить — порядок плана задаёт порядок сцен в сценарии"
                className="cursor-grab active:cursor-grabbing kp-hover-icon transition-all"
                style={{ color: textSecondary, opacity: dragIdx === i ? 0.4 : 0.7 }}>
                <GripVertical size={12} />
              </button>
              {/* T-355: стрелки reorder — работают и на тач-устройствах, где HTML5 DnD нет */}
              <div className="flex flex-col -mt-0.5">
                <button
                  onClick={() => moveItem(i, i - 1, 'before')}
                  disabled={i === 0}
                  title="Выше (Alt+↑)"
                  className="p-0.5 rounded opacity-50 hover:opacity-100 kp-hover-icon disabled:opacity-20"
                  style={{ color: textSecondary }}>
                  <ChevronUp size={11} />
                </button>
                <button
                  onClick={() => moveItem(i, i + 1, 'after')}
                  disabled={i === plan.length - 1}
                  title="Ниже (Alt+↓)"
                  className="p-0.5 rounded opacity-50 hover:opacity-100 kp-hover-icon disabled:opacity-20"
                  style={{ color: textSecondary }}>
                  <ChevronDown size={11} />
                </button>
              </div>
            </div>
            <span className="text-xs font-bold pt-2.5 w-8 text-right shrink-0" style={{ color: textSecondary }}>{i + 1}.</span>
            {/* T-361: полоска линий — стек всех тегов пункта+битов, по 2px на линию визуально */}
            <div className="self-stretch rounded-full shrink-0" style={{ width: 4, background: lineStripGradient(storylines, itemLines(p)) ?? 'transparent' }} />
            <div className="flex-1 flex flex-col gap-2 min-w-0 items-start">
              {/* T-358: компакт-режим — сцена одной строкой, клик раскрывает */}
              {isScene && compact && !expandedIds.has(p.id) ? (
                <button
                  onClick={() => setExpandedIds((s) => new Set(s).add(p.id))}
                  className="w-full flex items-center gap-2 text-left rounded-lg hover:brightness-110 transition-all"
                  style={{ background: fieldBg, border: `1px solid ${border}`, padding: '8px 12px' }}
                  title="Раскрыть пункт">
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: statusColor }} />
                  <span className="flex-1 truncate text-sm" style={{ color: textPrimary }}>{p.text || '…'}</span>
                  {(p.beats?.length ?? 0) > 0 && (
                    <span className="text-[9px] shrink-0" style={{ color: textSecondary }}>{p.beats!.length} битов</span>
                  )}
                  <span className="text-[9px] font-semibold shrink-0" style={{ color: statusColor }}>{statusLabel}</span>
                </button>
              ) : (<>
              {!isScene && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-md uppercase tracking-wide"
                  style={{ background: `${km.c}26`, color: km.c, border: `1px solid ${km.c}66` }}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: km.c }} />
                  {km.l}
                </span>
              )}
              <textarea
                value={p.text}
                data-plan-text={p.id}
                onChange={(e) => upd(p.id, { text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    // после секвенции/акта логичнее идут сцены; заметка → заметка
                    const nk: DevPlannedScene['kind'] = kind === 'note' ? 'note' : 'scene'
                    const it = insertAfter(i, nk)
                    focusEl(`[data-plan-text="${it.id}"]`)
                  } else if (e.key === 'Tab' && isScene) {
                    e.preventDefault()
                    if (!(p.beats ?? []).length) upd(p.id, { beats: [''], beatLines: [undefined] })
                    focusEl(`[data-plan-beat="${p.id}-0"]`)
                  }
                }}
                onBlur={() => cleanupOnBlur(p.id)}
                placeholder={isScene ? 'Что происходит в сцене…' : kind === 'sequence' ? 'Название секвенции…' : kind === 'act' ? 'Название акта…' : kind === 'teaser' ? 'Название тизера…' : 'Заметка / референс…'}
                rows={isScene ? 2 : 1}
                className={`w-full rounded-lg text-sm resize-none outline-none leading-relaxed${isScene ? '' : kind === 'act' ? ' font-semibold' : ' italic'}`}
                style={{
                  background: isScene ? fieldBg : 'transparent',
                  border: `1px ${isScene ? 'solid' : 'dashed'} ${border}`,
                  color: isScene ? textPrimary : textSecondary,
                  padding: '10px 16px',
                }} />
              {isScene && (
                <textarea
                  value={p.note ?? ''}
                  onChange={(e) => upd(p.id, { note: e.target.value })}
                  placeholder="Зачем сцена / её значимость (необязательно)…"
                  rows={1}
                  className="w-full rounded-lg text-sm resize-none outline-none"
                  style={{ background: 'transparent', border: `1px dashed ${border}`, color: textSecondary, padding: '8px 16px' }} />
              )}
              {/* T-356: биты сцены — под-пункты («бит 1: мы узнаём…»), в промпт при пуше */}
              {isScene && ((p.beats?.length ?? 0) > 0 || p.text.trim()) && (
                <div className="flex flex-col gap-1.5 pl-3 self-stretch" style={{ borderLeft: `2px solid ${border}` }}>
                  {(p.beats ?? []).map((b, bi) => (
                    <div key={bi} className="flex items-center gap-2 w-full">
                      <span className="text-[11px] w-9 shrink-0" style={{ color: textSecondary }}>бит {bi + 1}</span>
                      <input
                        value={b}
                        data-plan-beat={`${p.id}-${bi}`}
                        onChange={(e) => upd(p.id, { beats: (p.beats ?? []).map((x, xi) => xi === bi ? e.target.value : x) })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            if (b.trim()) {
                              beatsSplice(p, bi + 1, 0, '')
                              focusEl(`[data-plan-beat="${p.id}-${bi + 1}"]`)
                            } else {
                              // пустой бит + Enter → выход на уровень сцен
                              beatsSplice(p, bi, 1)
                              const it = insertAfter(i, 'scene')
                              focusEl(`[data-plan-text="${it.id}"]`)
                            }
                          } else if (e.key === 'Backspace' && !b) {
                            e.preventDefault()
                            beatsSplice(p, bi, 1)
                            focusEl(bi > 0 ? `[data-plan-beat="${p.id}-${bi - 1}"]` : `[data-plan-text="${p.id}"]`)
                          }
                        }}
                        placeholder="что происходит/раскрывается в бите…"
                        className="flex-1 rounded-md text-[13px] outline-none"
                        /* px/py-утилиты под глобальным *-сбросом не работают — паддинг inline */
                        style={{ background: 'transparent', border: `1px dashed ${border}`, color: textSecondary, padding: '6px 10px' }} />
                      {/* T-361: линии бита — точки цветом + мини-пикер */}
                      {(p.beatLines?.[bi] ?? []).map((id) => {
                        const l = storylines.find((x) => x.id === id)
                        return l ? <span key={id} className="w-2 h-2 rounded-full shrink-0" style={{ background: l.color }} title={l.name} /> : null
                      })}
                      <LineTagPicker mini
                        lines={storylines} value={p.beatLines?.[bi] ?? []}
                        onChange={(v) => setBeatLines(p, bi, v)}
                        onCreateLine={onCreateLine}
                        isDark={isDark} textPrimary={textPrimary} textSecondary={textSecondary} fieldBg={fieldBg} border={border} />
                      <button onClick={() => beatsSplice(p, bi, 1)}
                        className="rounded kp-hover-icon" style={{ color: textSecondary, padding: 4 }} title="Убрать бит">
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={() => { beatsSplice(p, (p.beats ?? []).length, 0, ''); focusEl(`[data-plan-beat="${p.id}-${(p.beats ?? []).length}"]`) }}
                    className="text-[13px] font-semibold rounded-lg kp-hover self-start"
                    style={{ color: textSecondary, border: `1px dashed ${border}`, padding: '7px 16px' }}
                    title="Добавить бит — микрошаг внутри сцены (Tab в тексте сцены)">
                    + бит
                  </button>
                </div>
              )}
              {/* T-355: теги — «кто и где в сцене»: чипы + автоподсказка из текста пункта */}
              {isScene && ((p.charTags?.length ?? 0) > 0 || p.locTag || suggestTags(p).length > 0) && (
                <div className="flex items-center gap-1.5 flex-wrap self-stretch"
                  title="Кто и где в сцене — учитывается в Разработке и Разбивке. «+ …» — теги, найденные в тексте пункта">
                  {((p.charTags?.length ?? 0) > 0 || p.locTag) && (
                    <span className="text-[10px] uppercase tracking-wide shrink-0" style={{ color: textSecondary, opacity: 0.55 }}>теги:</span>
                  )}
                  {(p.charTags ?? []).map((id) => (
                    <span key={id} className="text-[11px] font-semibold rounded-full flex items-center gap-1"
                      style={{ background: 'rgba(129,140,248,0.12)', color: '#818cf8', border: '1px solid rgba(129,140,248,0.3)', padding: '3px 10px' }}
                      title="Персонаж — в сцене">
                      {charName(id)}
                      <button className="hover:brightness-110 transition-all" onClick={() => upd(p.id, { charTags: (p.charTags ?? []).filter((x) => x !== id) })} style={{ color: '#818cf8' }}>×</button>
                    </span>
                  ))}
                  {p.locTag && (
                    <span className="text-[11px] font-semibold rounded-full flex items-center gap-1"
                      style={{ background: 'rgba(52,211,153,0.1)', color: '#34d399', border: '1px solid rgba(52,211,153,0.3)', padding: '3px 10px' }}
                      title="Локация сцены">
                      📍 {locName(p.locTag)}
                      <button className="hover:brightness-110 transition-all" onClick={() => upd(p.id, { locTag: undefined })} style={{ color: '#34d399' }}>×</button>
                    </span>
                  )}
                  {suggestTags(p).length > 0 && (
                    <span className="text-[10px] shrink-0" style={{ color: textSecondary, opacity: 0.55 }}>
                      {(p.charTags?.length ?? 0) > 0 || p.locTag ? '· найдено в тексте:' : 'найдено в тексте:'}
                    </span>
                  )}
                  {suggestTags(p).map((s) => (
                    <button key={s.id} onClick={() => addTag(p, s.id, s.isLoc)}
                      className="text-[11px] rounded-full kp-hover"
                      style={{ color: textSecondary, border: `1px dashed ${border}`, padding: '3px 10px' }}
                      title="Нажми — добавить тег из текста пункта">
                      + {s.label}
                    </button>
                  ))}
                </div>
              )}
              {/* T-361: сюжетные линии пункта — чипы цветом линии + «+ линия» */}
              {isScene && (
                <div className="flex items-center gap-1.5 flex-wrap self-stretch"
                  title="Сюжетные линии — нити истории. Матрица присутствия — вкладка «Линии»">
                  <span className="text-[10px] uppercase tracking-wide shrink-0" style={{ color: textSecondary, opacity: 0.55 }}>линии:</span>
                  {(p.lineTags ?? []).map((id) => {
                    const l = storylines.find((x) => x.id === id)
                    if (!l) return null
                    return (
                      <span key={id} className="text-[11px] font-semibold rounded-full flex items-center gap-1"
                        style={{ background: `${l.color}1f`, color: l.color, border: `1px solid ${l.color}55`, padding: '3px 10px' }}
                        title={`Сюжетная линия «${l.name}»`}>
                        {l.name}
                        <button className="kp-hover-icon transition-all" onClick={() => upd(p.id, { lineTags: (p.lineTags ?? []).filter((x) => x !== id) })}>×</button>
                      </span>
                    )
                  })}
                  <LineTagPicker
                    lines={storylines} value={p.lineTags ?? []}
                    onChange={(v) => upd(p.id, { lineTags: v })}
                    onCreateLine={onCreateLine}
                    isDark={isDark} textPrimary={textPrimary} textSecondary={textSecondary} fieldBg={fieldBg} border={border} />
                </div>
              )}
              {/* T-354/355: строка «статус | действия» — слева информация, после черты — контролы */}
              {isScene && (() => {
                const hasActions = !!(lost || (changed && onUpdatePlanScene) || (!p.sceneId && onPushPlanScene) || onLinkPlanScene)
                return (
              <div className="flex items-center gap-2 flex-wrap self-stretch">
                <span className="text-[11px] font-semibold rounded-full shrink-0"
                  style={{ background: `${statusColor}18`, color: statusColor, border: `1px solid ${statusColor}44`, padding: '3px 10px' }}
                  title="Статус пункта: в плане / в сценарии / план изменился / потеряна">
                  {statusLabel}
                </span>
                {rewritten && (
                  <span className="text-[11px] font-semibold rounded-full shrink-0"
                    style={{ background: 'rgba(129,140,248,0.1)', color: '#818cf8', border: '1px solid rgba(129,140,248,0.3)', padding: '3px 10px' }}
                    title="Текст сцены в сценарии отличается от отправленного из плана">
                    текст изменён
                  </span>
                )}
                {scene && (
                  <button
                    onClick={() => onSceneClick?.(scene.id)}
                    className="text-[11px] font-semibold rounded-full hover:brightness-125 shrink-0"
                    style={{ background: 'rgba(129,140,248,0.12)', color: '#818cf8', border: '1px solid rgba(129,140,248,0.3)', padding: '3px 10px' }}
                    title="Перейти к сцене в сценарии">
                    → сцена {scene.number}{scene.location ? ` · ${scene.location}` : ''}
                  </button>
                )}
                {/* T-355: сниппет action-текста сцены — различает сцены с одинаковой шапкой; чисто информационный */}
                {scene && actionText && (
                  <span
                    className="text-[11px] italic truncate max-w-[220px] shrink"
                    style={{ color: textSecondary, opacity: 0.75 }}
                    title={`Начало сцены в сценарии: ${actionText}`}>
                    «{actionText.slice(0, 60)}{actionText.length > 60 ? '…' : ''}»
                  </span>
                )}
                {hasActions && <span className="w-px h-4 shrink-0" style={{ background: border }} />}
                {lost && onPushPlanScene && (
                  <button
                    onClick={() => onPushPlanScene(episode, p.id)}
                    disabled={!p.text.trim()}
                    className="text-[11px] font-semibold rounded-lg disabled:opacity-40 transition-all hover:brightness-110 shrink-0"
                    style={{ background: 'rgba(239,68,68,0.1)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.35)', padding: '5px 10px' }}
                    title="Создать сцену заново — связь обновится">
                    Пересоздать
                  </button>
                )}
                {lost && onLinkPlanScene && (
                  <button
                    onClick={() => onLinkPlanScene(episode, p.id, null)}
                    className={`text-[11px] font-semibold rounded-lg transition-all shrink-0 ${hovCls}`}
                    style={{ background: 'rgba(156,163,175,0.1)', color: textSecondary, border: `1px solid ${border}`, padding: '5px 10px' }}
                    title="Убрать связь с несуществующей сценой">
                    Отвязать
                  </button>
                )}
                {changed && onUpdatePlanScene && (
                  <button
                    onClick={() => onUpdatePlanScene(episode, p.id)}
                    className="text-[11px] font-semibold rounded-lg transition-all hover:brightness-110 shrink-0"
                    style={{ background: 'rgba(245,158,11,0.12)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)', padding: '5px 10px' }}
                    title="Перезаписать сцену в сценарии текущим текстом пункта">
                    Обновить сцену
                  </button>
                )}
                {!p.sceneId && onPushPlanScene && (
                  <button
                    onClick={() => onPushPlanScene(episode, p.id)}
                    disabled={!p.text.trim()}
                    className="text-[11px] font-semibold rounded-lg disabled:opacity-40 transition-all hover:brightness-110 shrink-0"
                    style={{ background: 'rgba(52,211,153,0.12)', color: '#34d399', border: '1px solid rgba(52,211,153,0.35)', padding: '5px 10px' }}
                    title="Создать сцену в сценарии из этого пункта плана">
                    В сценарий
                  </button>
                )}
                {onLinkPlanScene && !lost && (
                  <div className="min-w-[200px] flex items-center gap-1.5 shrink-0" title="Сцена сценария, с которой связан пункт — можно перепривязать">
                    <span className="text-[10px] uppercase tracking-wide shrink-0" style={{ color: textSecondary, opacity: 0.55 }}>связь:</span>
                    <div className="flex-1">
                      <DevSelect
                        value={p.sceneId ?? ''}
                        onChange={(v) => onLinkPlanScene(episode, p.id, v || null)}
                        isDark={isDark}
                        placeholder="привязать к сцене…"
                        options={[
                          ...(p.sceneId && scene ? [{ v: p.sceneId, l: `сцена ${scene.number} — связано` }] : []),
                          ...freeScenes.map((s) => ({ v: s.id, l: `${s.number} — ${s.location || s.time || 'сцена'}` })),
                        ]}
                      />
                    </div>
                  </div>
                )}
              </div>
                )
              })()}
              </>)}
            </div>
            <div className="flex flex-col gap-0.5 pt-0.5">
              <button onClick={() => del(p)} title="Удалить пункт"
                className="rounded kp-hover-icon" style={{ color: textSecondary, padding: 6 }}>
                <X size={12} />
              </button>
            </div>
          </div>
          </Fragment>
        )
      })}
      {/* T-362: пустой план — три старта: пункт, каркас по шаблону, каркас из серии */}
      {!boardView && plan.length === 0 && (
        <div className="rounded-xl text-center"
          style={{ border: `1px dashed ${border}`, padding: '28px 20px' }}>
          <p className="text-[13px] font-semibold" style={{ color: textPrimary }}>План пуст — с чего начнём?</p>
          <p className="text-[11px]" style={{ color: textSecondary, marginTop: 4 }}>
            «Костяк» вставит только границы — акта/секвенции/тизер, сцены пишешь сам
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap" style={{ marginTop: 14 }}>
            <button onClick={() => addItem('scene')}
              className="text-[12px] font-semibold rounded-lg hover:brightness-125"
              style={{ color: '#34d399', border: '1px dashed rgba(52,211,153,0.5)', background: 'rgba(52,211,153,0.06)', padding: '8px 16px' }}
              title="Первый пункт плана — сцена">+ Пункт</button>
            <SkeletonMenu
              episodes={skeletonEpisodes}
              onInsert={(items) => onPlanChange(items)}
              isDark={isDark} textPrimary={textPrimary} textSecondary={textSecondary} fieldBg={fieldBg} border={border} />
          </div>
        </div>
      )}
      {/* T-355: добавление пунктов разных типов — видимые чипы, а не скрытое меню */}
      {!boardView && plan.length > 0 && (
      <div className="flex items-center gap-2 flex-wrap pt-1">
        <span className="text-[12px]" style={{ color: textSecondary }}>Добавить:</span>
        {([
          ['scene', '+ Сцена', 'Сцена — пишется в сценарий'],
          ['teaser', '+ Тизер', 'Тизер — граница холодного открытия'],
          ['sequence', '+ Секвенция', 'Разделитель — группа сцен'],
          ['act', '+ Акт', 'Граница акта'],
          ['note', '+ Заметка', 'Заметка / референс — не пишется'],
        ] as const).map(([kind, l, hint]) => (
          <button key={kind}
            onClick={() => addItem(kind)}
            className="text-[12px] font-semibold rounded-lg flex items-center gap-1.5 hover:brightness-125"
            style={{ color: PLAN_KIND_META[kind].c, border: `1px dashed ${PLAN_KIND_META[kind].c}66`, background: `${PLAN_KIND_META[kind].c}0d`, padding: '8px 14px' }}
            title={hint}>
            {l}
          </button>
        ))}
        {/* T-362: костяк и в непустом плане — каркас добавится в конец */}
        <SkeletonMenu
          episodes={skeletonEpisodes}
          onInsert={(items) => onPlanChange([...plan, ...items])}
          isDark={isDark} textPrimary={textPrimary} textSecondary={textSecondary} fieldBg={fieldBg} border={border} />
      </div>
      )}
    </div>
  )
}
/* ── Модал серии посерийника — «заявка» проекта, пишется до сценария ── */
/* ── Редактор серии посерийника — панель справа без модального оверлея ── */
function EpisodeEditor({ ep, stats, isDark, cardBg, border, textPrimary, textSecondary, fieldBg, onSave, hasDraft, onDraft, onOpenOutline }: {
  ep: DevEpisode
  stats?: { scenes: number; seconds: number; hasText: boolean }
  /** T-356: у серии есть сохранённый черновик (точка в списке) */
  hasDraft?: boolean
  onDraft?: (n: number, patch: Partial<DevEpisode>) => void
  isDark: boolean
  cardBg: string
  border: string
  textPrimary: string
  textSecondary: string
  fieldBg: string
  onSave: (e: DevEpisode) => void
  /** T-358: переход на вкладку «Поэпизодник» с выбранной серией */
  onOpenOutline?: (episode: number) => void
}) {
  const [title, setTitle] = useState(ep.title ?? '')
  const [logline, setLogline] = useState(ep.logline ?? '')
  const [synopsis, setSynopsis] = useState(ep.synopsis ?? '')
  const [outcome, setOutcome] = useState(ep.outcome ?? '')
  const [status, setStatus] = useState<DevEpisodeStatus>(ep.status ?? 'idea')
  const [protagonist, setProtagonist] = useState(ep.protagonist ?? '')
  const [goal, setGoal] = useState(ep.goal ?? '')
  const [obstacle, setObstacle] = useState(ep.obstacle ?? '')
  const [arc, setArc] = useState(ep.arc ?? '')
  const [notes, setNotes] = useState(ep.notes ?? '')
  const [plan, setPlan] = useState<DevPlannedScene[]>(ep.scenePlan ?? [])

  /** T-356: поле → локальный state + черновик (persist, переживает перезагрузку) */
  const draftPatch = (patch: Partial<DevEpisode>) => onDraft?.(ep.number, patch)
  const changeTitle = (v: string) => { setTitle(v); draftPatch({ title: v }) }
  const changeLogline = (v: string) => { setLogline(v); draftPatch({ logline: v }) }
  const changeSynopsis = (v: string) => { setSynopsis(v); draftPatch({ synopsis: v }) }
  const changeOutcome = (v: string) => { setOutcome(v); draftPatch({ outcome: v }) }
  const changeStatus = (v: DevEpisodeStatus) => { setStatus(v); draftPatch({ status: v }) }
  const changeProtagonist = (v: string) => { setProtagonist(v); draftPatch({ protagonist: v }) }
  const changeGoal = (v: string) => { setGoal(v); draftPatch({ goal: v }) }
  const changeObstacle = (v: string) => { setObstacle(v); draftPatch({ obstacle: v }) }
  const changeArc = (v: string) => { setArc(v); draftPatch({ arc: v }) }
  const changeNotes = (v: string) => { setNotes(v); draftPatch({ notes: v }) }

  /** Общий снапшот эпизода с текущим локальным состоянием (для save и push) */
  const buildEp = (): DevEpisode => {
    const cleaned = plan
      .filter((p) => p.text.trim())
      .map((p) => {
        // beats и beatLines чистим параллельно — beatLines[i] описывает beats[i]
        const kept = (p.beats ?? []).map((b, i) => ({ b, i })).filter((o) => o.b.trim())
        return { ...p, text: p.text.trim(), note: p.note?.trim() || undefined, beats: kept.map((o) => o.b.trim()), ...(p.beatLines ? { beatLines: kept.map((o) => p.beatLines![o.i]) } : {}) }
      })
    return {
      ...ep,
      title: title.trim() || undefined,
      logline: logline.trim() || undefined,
      synopsis: synopsis.trim() || undefined,
      outcome: outcome.trim() || undefined,
      status,
      protagonist: protagonist.trim() || undefined,
      goal: goal.trim() || undefined,
      obstacle: obstacle.trim() || undefined,
      arc: arc.trim() || undefined,
      notes: notes.trim() || undefined,
      scenePlan: cleaned.length ? cleaned : undefined,
    }
  }
  const handleSave = () => onSave(buildEp())

  /* T-356: ре-синк при внешних изменениях ep (пуш/обновление/откат/merge) —
   *  adjust-state-during-render (паттерн React-доков, не эффект). При собственных
   *  правках значение совпадает с локальным → setState bail-out, курсор не дёргается.
   *  Закрывает старый баг «статусы после пуша не обновляются до перемонтирования». */
  const [prevEp, setPrevEp] = useState(ep)
  if (prevEp.title !== ep.title) setTitle(ep.title ?? '')
  if (prevEp.logline !== ep.logline) setLogline(ep.logline ?? '')
  if (prevEp.synopsis !== ep.synopsis) setSynopsis(ep.synopsis ?? '')
  if (prevEp.outcome !== ep.outcome) setOutcome(ep.outcome ?? '')
  if (prevEp.status !== ep.status) setStatus(ep.status ?? 'idea')
  if (prevEp.protagonist !== ep.protagonist) setProtagonist(ep.protagonist ?? '')
  if (prevEp.goal !== ep.goal) setGoal(ep.goal ?? '')
  if (prevEp.obstacle !== ep.obstacle) setObstacle(ep.obstacle ?? '')
  if (prevEp.arc !== ep.arc) setArc(ep.arc ?? '')
  if (prevEp.notes !== ep.notes) setNotes(ep.notes ?? '')
  if (prevEp.scenePlan !== ep.scenePlan) setPlan(ep.scenePlan ?? [])
  if (prevEp !== ep) setPrevEp(ep)

  /** T-356: авто-статус — подсказка-чип, ручной селект остаётся главным */
  const statusHint = (() => {
    const sceneItems = plan.filter((p) => (p.kind ?? 'scene') === 'scene')
    if (status !== 'done' && sceneItems.length > 0 && sceneItems.every((p) => p.sceneId) && stats?.hasText) return 'done' as const
    if ((status === 'idea' || status === 'planned') && stats?.hasText) return 'drafting' as const
    if (status === 'idea' && (sceneItems.length > 0 || logline.trim() || synopsis.trim())) return 'planned' as const
    return null
  })()
  /** T-358: план редактируется в «Поэпизоднике»; тут только читаем для сводки и авто-статуса */

  return (
    <div className="flex-1 overflow-y-auto rounded-xl p-6 space-y-5" style={{ background: cardBg, border }}>
      <div className="flex items-center justify-between pb-3" style={{ borderBottom: `1px solid ${border}` }}>
        <span className="text-base font-bold flex items-center gap-2" style={{ color: '#fb923c' }}>
          Серия {ep.number}
          {hasDraft && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full normal-case"
              style={{ background: 'rgba(245,158,11,0.12)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)' }}>
              черновик
            </span>
          )}
        </span>
        {stats && (
          <span className="text-xs" style={{ color: stats.hasText ? textSecondary : '#f59e0b' }}>
            {stats.hasText ? `${stats.scenes} сцен · ${Math.round(stats.seconds / 60)} мин` : 'нет сценария'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-5">
        <CharField color={textSecondary} label="НАЗВАНИЕ">
          <input value={title} onChange={(e) => changeTitle(e.target.value)} placeholder="Рабочее название…"
            className="w-full rounded-lg px-4 py-2.5 text-sm outline-none"
            style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
        </CharField>
        <CharField color={textSecondary} label="СТАТУС">
          <DevSelect
            value={status}
            onChange={(v) => changeStatus(v as DevEpisodeStatus)}
            isDark={isDark}
            options={Object.entries(EP_STATUS).map(([v, s]) => ({ v, l: s.l }))}
          />
        </CharField>
      </div>

      {/* T-356: авто-статус — подсказка-чип, не принудиловка */}
      {statusHint && (
        <div className="flex items-center gap-2 text-[11px] rounded-lg px-3 py-2"
          style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)', color: textSecondary }}>
          <span>Похоже, серия уже «{EP_STATUS[statusHint].l.toLowerCase()}»</span>
          <button onClick={() => changeStatus(statusHint)}
            className="font-semibold px-2 py-0.5 rounded-full hover:brightness-125"
            style={{ background: 'rgba(245,158,11,0.15)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)' }}>
            применить
          </button>
        </div>
      )}

      <CharField color={textSecondary} label="ЛОГЛАЙН">
        <input value={logline} onChange={(e) => changeLogline(e.target.value)} placeholder="1–2 предложения: герой + цель + препятствие…"
          className="w-full rounded-lg px-4 py-2.5 text-sm outline-none"
          style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
      </CharField>

      <CharField color={textSecondary} label="СИНОПСИС СЕРИИ">
        <textarea value={synopsis} onChange={(e) => changeSynopsis(e.target.value)} rows={8}
          placeholder="100–200 слов: ситуация → попытка → поворот → исход. Чем серия двигает сезон…"
          className="w-full rounded-lg px-4 py-3 text-sm resize-none outline-none leading-relaxed"
          style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
      </CharField>

      {/* T-356: структурированный задел серии — герой/цель/препятствие/арка/заметки */}
      <CharDivider l="ЗАДЕЛ СЕРИИ" />
      <div className="grid grid-cols-3 gap-4">
        <CharField color={textSecondary} label="ГЕРОЙ">
          <input value={protagonist} onChange={(e) => changeProtagonist(e.target.value)} placeholder="Кто в центре серии…"
            className="w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
        </CharField>
        <CharField color={textSecondary} label="ЦЕЛЬ">
          <input value={goal} onChange={(e) => changeGoal(e.target.value)} placeholder="Чего хочет добиться…"
            className="w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
        </CharField>
        <CharField color={textSecondary} label="ПРЕПЯТСТВИЕ">
          <input value={obstacle} onChange={(e) => changeObstacle(e.target.value)} placeholder="Что/кто мешает…"
            className="w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
        </CharField>
      </div>
      <CharField color={textSecondary} label="АРКА СЕРИИ">
        <input value={arc} onChange={(e) => changeArc(e.target.value)} placeholder="Что меняется в герое/сезоне за эту серию…"
          className="w-full rounded-lg px-4 py-2.5 text-sm outline-none"
          style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
      </CharField>
      <CharField color={textSecondary} label="ЗАМЕТКИ">
        <textarea value={notes} onChange={(e) => changeNotes(e.target.value)} rows={3}
          placeholder="Свободные заметки по серии: идеи, референсы, вопросы к себе…"
          className="w-full rounded-lg px-4 py-3 text-sm resize-none outline-none leading-relaxed"
          style={{ background: 'transparent', border: `1px dashed ${border}`, color: textPrimary }} />
      </CharField>

      {/* T-358: план серии вынесен в «Поэпизодник» — тут сводка + переход */}
      <div className="flex items-center justify-between gap-3 rounded-lg px-4 py-3"
        style={{ background: fieldBg, border: `1px dashed ${border}` }}>
        <span className="text-xs" style={{ color: textSecondary }}>
          <span className="font-semibold" style={{ color: textPrimary }}>План серии</span>
          {' — '}
          {(() => {
            const sc = plan.filter((p) => (p.kind ?? 'scene') === 'scene')
            const beatsN = plan.reduce((a, p) => a + (p.beats?.length ?? 0), 0)
            const inScript = sc.filter((p) => p.sceneId).length
            return sc.length ? `${sc.length} сцен · ${beatsN} битов · ${inScript} в сценарии` : 'пока пуст'
          })()}
        </span>
        <button onClick={() => onOpenOutline?.(ep.number)}
          className="text-[11px] font-semibold px-3 py-1.5 rounded-lg shrink-0 hover:brightness-125"
          style={{ background: 'rgba(249,115,22,0.12)', color: '#fb923c', border: '1px solid rgba(249,115,22,0.35)' }}>
          Открыть в Поэпизоднике →
        </button>
      </div>

      <CharField color={textSecondary} label="ИСХОД СЕРИИ">
        <textarea value={outcome} onChange={(e) => changeOutcome(e.target.value)} rows={3}
          placeholder="Чем закончилась серия, какой крючок остался…"
          className="w-full rounded-lg px-4 py-2.5 text-sm resize-none outline-none leading-relaxed"
          style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary }} />
      </CharField>

      <div className="flex items-center justify-end pt-2" style={{ borderTop: `1px solid ${border}` }}>
        <button onClick={handleSave}
          className="px-6 py-2.5 rounded-lg text-sm font-bold hover:brightness-110 transition-all"
          style={{ background: '#fb923c', color: '#fff' }}
        >
          Сохранить
        </button>
      </div>
    </div>
  )
}

/* ── T-361: Панель «Сюжетные линии» — список+редактор слева, матрица справа.
   Сериал: матрица «линии × серии» (число пунктов; пусто = дыра, красная).
   Фильм: матрица «линии × сцены» (точка присутствия; прогон пустых ≥ LINE_GAP_THRESHOLD = дыра). ── */
function StorylinesPanel({ lines, isSerial, episodes, plan, isDark, cardBg, border, fieldBg, textPrimary, textSecondary,
  onAdd, onUpdate, onRemove, onMove, onOpenEpisode, onOpenPlan }: {
  lines: DevStoryline[]
  isSerial: boolean
  /** сериал: {номер, название, пункты плана} */
  episodes: { n: number; title?: string; items: DevPlannedScene[] }[]
  /** фильм: пункты проектного плана */
  plan: DevPlannedScene[]
  isDark: boolean
  cardBg: string
  border: string
  fieldBg: string
  textPrimary: string
  textSecondary: string
  onAdd: (name: string) => DevStoryline
  onUpdate: (id: string, patch: Partial<DevStoryline>) => void
  onRemove: (id: string) => void
  onMove: (id: string, dir: -1 | 1) => void
  onOpenEpisode: (n: number, lineId: string) => void
  onOpenPlan: (lineId: string) => void
}) {
  const [sel, setSel] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const selLine = lines.find((l) => l.id === sel) ?? null
  const totalCount = (id: string) => isSerial
    ? episodes.reduce((a, e) => a + lineCountInPlan(e.items, id), 0)
    : lineCountInPlan(plan, id)
  /* фильм: присутствие линии по сценам + дыры (для матрицы) */
  const filmPresence = (id: string) => plan.filter((p) => (p.kind ?? 'scene') === 'scene').map((p) => itemHasLine(p, id))
  const create = () => {
    if (!newName.trim()) return
    setSel(onAdd(newName).id)
    setNewName('')
  }
  const hovCls = isDark ? 'kp-hover' : 'kp-hover-light'
  return (
    <div className="flex gap-5 items-start">
      {/* левая колонка — список линий и редактор выбранной */}
      <div className="w-80 shrink-0 flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <input value={newName} onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
            placeholder="Новая линия — «Марк+Елена», «поиск финала»…" autoFocus={!lines.length}
            className="flex-1 min-w-0 rounded-lg text-[13px] outline-none"
            style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary, padding: '7px 12px' }} />
          <button onClick={create}
            className="rounded-lg text-[12px] font-bold shrink-0 transition-all hover:brightness-110"
            style={{ background: '#fb923c', color: '#fff', padding: '7px 12px' }}
            title="Создать сюжетную линию">+</button>
        </div>
        {lines.length === 0 && (
          <p className="text-[11px] leading-relaxed" style={{ color: textSecondary }}>
            Линии — нити истории. Тегируй ими пункты плана («линии: + линия» на пункте или бите) —
            матрица справа покажет, где линия провисла.
          </p>
        )}
        {lines.map((l, li) => (
          <div key={l.id} onClick={() => setSel(l.id)} role="button" tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && setSel(l.id)}
            className={`w-full flex items-center gap-2 rounded-lg text-left transition-all cursor-pointer ${hovCls}`}
            style={{
              padding: '8px 10px',
              background: sel === l.id ? `${l.color}1a` : fieldBg,
              border: `1px solid ${sel === l.id ? l.color : border}`,
            }}>
            <span className="w-3 h-3 rounded-full shrink-0" style={{ background: l.color }} />
            <span className="flex-1 min-w-0">
              <span className="block text-[13px] font-semibold truncate" style={{ color: sel === l.id ? l.color : textPrimary }}>{l.name}</span>
              <span className="block text-[10px]" style={{ color: textSecondary }}>{totalCount(l.id)} сцен</span>
            </span>
            <button onClick={(e) => { e.stopPropagation(); onMove(l.id, -1) }} disabled={li === 0}
              className="rounded kp-hover-icon disabled:opacity-20" style={{ color: textSecondary, padding: 2 }} title="Выше">
              <ChevronUp size={12} />
            </button>
            <button onClick={(e) => { e.stopPropagation(); onMove(l.id, 1) }} disabled={li === lines.length - 1}
              className="rounded kp-hover-icon disabled:opacity-20" style={{ color: textSecondary, padding: 2 }} title="Ниже">
              <ChevronDown size={12} />
            </button>
          </div>
        ))}
        {selLine && (
          <div className="rounded-lg flex flex-col gap-2" style={{ background: fieldBg, border: `1px solid ${selLine.color}66`, padding: '10px 12px' }}>
            <input value={selLine.name} onChange={(e) => onUpdate(selLine.id, { name: e.target.value })}
              className="w-full rounded-md text-[13px] font-semibold outline-none"
              style={{ background: cardBg, border: `1px solid ${border}`, color: textPrimary, padding: '6px 10px' }} />
            <div className="flex items-center gap-1.5 flex-wrap">
              {LINE_COLORS.map((c) => (
                <button key={c} onClick={() => onUpdate(selLine.id, { color: c })}
                  className="w-5 h-5 rounded-full transition-all hover:scale-110"
                  style={{ background: c, border: selLine.color === c ? `2px solid ${textPrimary}` : '2px solid transparent' }}
                  title={c} />
              ))}
            </div>
            <textarea value={selLine.description ?? ''} onChange={(e) => onUpdate(selLine.id, { description: e.target.value || undefined })}
              rows={3} placeholder="О чём линия: вход, что раскрывает, чем закрывается…"
              className="w-full rounded-md text-[12px] resize-none outline-none leading-relaxed"
              style={{ background: cardBg, border: `1px dashed ${border}`, color: textSecondary, padding: '6px 10px' }} />
            <button onClick={() => { onRemove(selLine.id); setSel(null) }}
              className="self-start text-[11px] font-semibold rounded-lg transition-all hover:brightness-110"
              style={{ color: '#ef4444', border: '1px solid rgba(239,68,68,0.4)', padding: '4px 10px' }}
              title="Удалить линию — теги снимутся со всех пунктов">
              Удалить линию
            </button>
          </div>
        )}
      </div>

      {/* правая часть — матрица присутствия */}
      <div className="flex-1 min-w-0 rounded-xl overflow-x-auto" style={{ background: cardBg, border: `1px solid ${border}`, padding: '14px 16px' }}>
        {lines.length === 0 ? (
          <p className="text-[12px]" style={{ color: textSecondary }}>Создай первую линию слева — здесь появится карта присутствия.</p>
        ) : isSerial ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1 text-[10px] font-bold" style={{ color: textSecondary }}>
              <span style={{ width: 140 }} />
              {episodes.map((e) => <span key={e.n} className="w-9 text-center shrink-0" title={e.title ? `Серия ${e.n} — ${e.title}` : `Серия ${e.n}`}>С{e.n}</span>)}
            </div>
            {lines.map((l) => (
              <div key={l.id} className="flex items-center gap-1">
                <span className="text-[11px] font-semibold truncate shrink-0 flex items-center gap-1.5" style={{ width: 140, color: l.color }}>
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: l.color }} />{l.name}
                </span>
                {episodes.map((e) => {
                  const cnt = lineCountInPlan(e.items, l.id)
                  return (
                    <button key={e.n} onClick={() => onOpenEpisode(e.n, l.id)}
                      className={`w-9 h-7 rounded-md text-[10px] font-bold shrink-0 transition-all ${hovCls}`}
                      style={{
                        background: cnt ? `${l.color}2e` : 'rgba(239,68,68,0.12)',
                        color: cnt ? l.color : '#ef4444',
                        border: `1px solid ${cnt ? l.color + '55' : 'rgba(239,68,68,0.35)'}`,
                      }}
                      title={cnt ? `Серия ${e.n}: ${cnt} сцен линии — открыть с фильтром` : `Серия ${e.n}: линии нет — дыра!`}>
                      {cnt || '·'}
                    </button>
                  )
                })}
              </div>
            ))}
            <p className="text-[10px]" style={{ color: textSecondary, marginTop: 6 }}>
              Ячейка — число пунктов линии в серии. Красное «·» — линия отсутствует. Клик — серия с фильтром линии.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {lines.map((l) => {
              const pres = filmPresence(l.id)
              const gaps = gapRuns(pres, LINE_GAP_THRESHOLD)
              return (
                <div key={l.id} className="flex items-center gap-1">
                  <span className="text-[11px] font-semibold truncate shrink-0 flex items-center gap-1.5" style={{ width: 140, color: l.color }}>
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: l.color }} />{l.name}
                  </span>
                  {pres.map((ok, i) => (
                    <button key={i} onClick={() => onOpenPlan(l.id)}
                      className={`w-5 h-5 rounded shrink-0 transition-all ${hovCls}`}
                      style={{
                        background: ok ? l.color : gaps.has(i) ? 'rgba(239,68,68,0.35)' : 'transparent',
                        border: `1px solid ${ok ? l.color : gaps.has(i) ? '#ef4444' : border}`,
                      }}
                      title={ok ? `Сцена ${i + 1} — линия присутствует` : gaps.has(i) ? `Сцена ${i + 1} — провисание (${LINE_GAP_THRESHOLD}+ подряд)` : `Сцена ${i + 1}`} />
                  ))}
                  {pres.length === 0 && <span className="text-[10px]" style={{ color: textSecondary }}>план пуст</span>}
                </div>
              )
            })}
            <p className="text-[10px]" style={{ color: textSecondary, marginTop: 6 }}>
              Клетка = сцена плана. Заливка — линия присутствует. Красное — провисание {LINE_GAP_THRESHOLD}+ сцен подряд. Клик — план с фильтром линии.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

/* ── T-363: «Карта» — граф отношений персонажей.
 *  Узлы — чипы (drag = переместить, позиции persist в dev.relMapPos);
 *  хэндл на краю узла — тянуть связь к другому узлу; клик по узлу =
 *  фокус-режим (гасит чужое), двойной клик — карточка персонажа;
 *  ребро = чип с метками направлений, клик = редактор, ПКМ = удалить ── */
const NODE_W = 124
const NODE_H = 46

function RelationsMap({ characters, relations, positions, onMoveChar, onSetDir, onPatchRel, onDelRel, onEditChar, isDark, textPrimary, textSecondary, cardBg, fieldBg, border }: {
  characters: DevCharacter[]
  relations: DevRelation[]
  positions: Record<string, { x: number; y: number }>
  onMoveChar: (id: string, p: { x: number; y: number }) => void
  onSetDir: (from: string, to: string, dir: DevRelationDir | undefined) => void
  onPatchRel: (id: string, patch: Partial<DevRelation>) => void
  onDelRel: (id: string) => void
  onEditChar: (id: string) => void
  isDark: boolean
  textPrimary: string
  textSecondary: string
  cardBg: string
  fieldBg: string
  border: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 24, y: 24 })
  const [live, setLive] = useState<Record<string, { x: number; y: number }>>({})
  const [focusId, setFocusId] = useState<string | null>(null)
  const [link, setLink] = useState<{ from: string; x: number; y: number } | null>(null)
  const [editing, setEditing] = useState<{ from: string; to: string; x: number; y: number } | null>(null)
  const [ctx, setCtx] = useState<{ relId: string; x: number; y: number } | null>(null)
  const [full, setFull] = useState(false)
  const drag = useRef<{ kind: 'node' | 'pan' | 'link'; id?: string; dx: number; dy: number; startX: number; startY: number; moved: boolean; panX: number; panY: number } | null>(null)

  const nameOf = useMemo(() => {
    const m = new Map(characters.map((c) => [c.id, c.name]))
    return (id: string) => m.get(id) ?? '…'
  }, [characters])

  // узлы с валидными id; позиции по умолчанию — круг (при первом показе раскладываем)
  const nodes = useMemo(() => {
    const ids = new Set(characters.map((c) => c.id))
    const list = characters.filter((c) => ids.has(c.id))
    const n = Math.max(list.length, 1)
    const r = Math.min(300, 90 + n * 26)
    const cx = 420
    const cy = 260
    return list.map((c, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2
      const def = { x: Math.round(cx + r * Math.cos(a) - NODE_W / 2), y: Math.round(cy + r * Math.sin(a) - NODE_H / 2) }
      return { c, p: live[c.id] ?? positions[c.id] ?? def }
    })
  }, [characters, positions, live])
  const nodeById = useMemo(() => new Map(nodes.map((x) => [x.c.id, x])), [nodes])

  const toCanvas = (clientX: number, clientY: number) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: (clientX - r.left - pan.x) / zoom, y: (clientY - r.top - pan.y) / zoom }
  }

  // актуальные zoom/pan для слушателей вне React (wheel вешается один раз)
  const viewRef = useRef({ zoom, pan })
  viewRef.current = { zoom, pan }

  // вписать все узлы в видимую область (с полями)
  const fitView = () => {
    const el = ref.current
    if (!el || nodes.length === 0) return
    const w = el.clientWidth
    const h = el.clientHeight
    const pad = 70
    const minX = Math.min(...nodes.map((n) => n.p.x)) - pad
    const maxX = Math.max(...nodes.map((n) => n.p.x)) + NODE_W + pad
    const minY = Math.min(...nodes.map((n) => n.p.y)) - pad
    const maxY = Math.max(...nodes.map((n) => n.p.y)) + NODE_H + pad
    const bw = Math.max(maxX - minX, 1)
    const bh = Math.max(maxY - minY, 1)
    const z = Math.min(1.4, Math.max(0.3, Math.min(w / bw, h / bh)))
    setZoom(z)
    setPan({ x: (w - bw * z) / 2 - minX * z, y: (h - bh * z) / 2 - minY * z })
  }

  // авто-вписывание при первом открытии карты (узлы могли не влезать на глаз)
  const didFit = useRef(false)
  useEffect(() => {
    if (!didFit.current && nodes.length > 0) { didFit.current = true; fitView() }
  }, [nodes.length])

  // при входе/выходе из полноэкрана — пересчитать вписывание под новый размер
  useEffect(() => { fitView() }, [full])

  // wheel-zoom к курсору — onWheel пассивен и preventDefault не даст, вешаем вручную
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const h = (e: WheelEvent) => {
      e.preventDefault()
      const { zoom: z, pan: p } = viewRef.current
      const nz = Math.min(2, Math.max(0.35, z * (e.deltaY > 0 ? 0.9 : 1.1)))
      const r = el.getBoundingClientRect()
      const mx = e.clientX - r.left
      const my = e.clientY - r.top
      const cx = (mx - p.x) / z
      const cy = (my - p.y) / z
      setZoom(nz)
      setPan({ x: mx - cx * nz, y: my - cy * nz })
    }
    el.addEventListener('wheel', h, { passive: false })
    return () => el.removeEventListener('wheel', h)
  }, [])

  const onDown = (e: React.PointerEvent, kind: 'node' | 'pan' | 'link', id?: string) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const cv = toCanvas(e.clientX, e.clientY)
    const np = id ? nodeById.get(id)?.p : undefined
    drag.current = {
      kind, id, moved: false,
      dx: np ? cv.x - np.x : 0, dy: np ? cv.y - np.y : 0,
      startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y,
    }
    if (kind === 'link' && id) setLink({ from: id, x: cv.x, y: cv.y })
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* pointer уже неактивен — drag продолжится без захвата */ }
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) d.moved = true
    if (!d.moved) return
    const cv = toCanvas(e.clientX, e.clientY)
    if (d.kind === 'node' && d.id) setLive((s) => ({ ...s, [d.id!]: { x: cv.x - d.dx, y: cv.y - d.dy } }))
    else if (d.kind === 'pan') setPan({ x: d.panX + e.clientX - d.startX, y: d.panY + e.clientY - d.startY })
    else if (d.kind === 'link') setLink((l) => (l ? { ...l, x: cv.x, y: cv.y } : l))
  }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (d.kind === 'node' && d.id) {
      if (d.moved) {
        const cv = toCanvas(e.clientX, e.clientY)
        onMoveChar(d.id, { x: Math.round(cv.x - d.dx), y: Math.round(cv.y - d.dy) })
        setLive((s) => { const n = { ...s }; delete n[d.id!]; return n })
      } else {
        // простой клик = фокус-режим на этом узле
        setFocusId((f) => (f === d.id ? null : d.id!))
      }
    } else if (d.kind === 'link' && link) {
      // элемент под курсором может быть чипом ребра поверх узла — ищем узел в стеке
      const to = document.elementsFromPoint(e.clientX, e.clientY)
        .map((el) => el.closest?.('[data-rel-node]') as HTMLElement | null)
        .find((el) => el)?.dataset.relNode
      if (to && to !== link.from) {
        onSetDir(link.from, to, { type: 'ally' })
        // ребро ещё не в пропсах — держим пару, резолвим по pairKey на рендере
        setEditing({ from: link.from, to, x: e.clientX, y: e.clientY })
      }
      setLink(null)
    }
  }

  const dimNode = (id: string) =>
    focusId != null && id !== focusId && !relations.some((r) => (r.a === focusId && r.b === id) || (r.b === focusId && r.a === id))
  const dimRel = (r: DevRelation) => focusId != null && r.a !== focusId && r.b !== focusId

  // сфокусированный персонаж мог быть удалён — снимаем фокус, иначе вся карта гаснет
  useEffect(() => {
    if (focusId && !nodeById.has(focusId)) setFocusId(null)
  }, [focusId, nodeById])

  // Escape: отмена тянущейся связи → контекст-меню/редактор → фокус (по приоритету)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (link) setLink(null)
      else if (ctx) setCtx(null)
      else if (editing) setEditing(null)
      else if (focusId) setFocusId(null)
      else if (full) setFull(false)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [link, ctx, editing, focusId, full])

  const editingRel = editing ? relations.find((r) => pairKey(r.a, r.b) === pairKey(editing.from, editing.to)) : undefined

  return (
    <div
      ref={ref}
      className={`rounded-xl overflow-hidden select-none ${full ? 'fixed inset-0 z-[60] rounded-none' : 'relative'}`}
      style={full
        ? { background: isDark ? '#0d0d1a' : '#f6f6fa', cursor: link ? 'crosshair' : 'default', touchAction: 'none' }
        : { height: 'calc(100vh - 205px)', minHeight: 480, background: isDark ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.02)', border: `1px solid ${border}`, cursor: link ? 'crosshair' : 'default', touchAction: 'none' }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onDown(e, 'pan') }}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => { drag.current = null; setLink(null); setLive({}) }}
    >
      {/* слой канваса */}
      <div className="absolute" style={{ left: 0, top: 0, transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: '0 0' }}>
        {/* SVG-рёбра: overflow visible — узел в любой точке канваса не обрезает линию */}
        <svg className="absolute" style={{ left: 0, top: 0, width: 1, height: 1, overflow: 'visible', pointerEvents: 'none' }}>
          {relations.map((r) => {
            const A = nodeById.get(r.a)?.p
            const B = nodeById.get(r.b)?.p
            if (!A || !B) return null
            return (
              <line key={r.id}
                x1={A.x + NODE_W / 2} y1={A.y + NODE_H / 2} x2={B.x + NODE_W / 2} y2={B.y + NODE_H / 2}
                stroke={relColor(r)} strokeWidth={2.5} strokeOpacity={dimRel(r) ? 0.12 : 0.85} />
            )
          })}
          {link && (() => {
            const A = nodeById.get(link.from)?.p
            if (!A) return null
            return (
              <line x1={A.x + NODE_W / 2} y1={A.y + NODE_H / 2} x2={link.x} y2={link.y}
                stroke="#a78bfa" strokeWidth={2} strokeDasharray="6 4" />
            )
          })()}
        </svg>
        {/* метки рёбер — чипы в середине с направлениями */}
        {relations.map((r) => {
          const A = nodeById.get(r.a)?.p
          const B = nodeById.get(r.b)?.p
          if (!A || !B) return null
          const mx = (A.x + B.x) / 2 + NODE_W / 2
          const my = (A.y + B.y) / 2 + NODE_H / 2
          const label = (d: DevRelationDir | undefined, back: boolean) =>
            d ? `${back ? '←' : '→'} ${REL_TYPES[d.type]}` : ''
          return (
            <div key={r.id}
              className="absolute rounded-lg cursor-pointer hover:brightness-125 transition-all"
              style={{
                left: mx, top: my, transform: 'translate(-50%,-50%)',
                background: isDark ? '#1b1b30' : '#fff',
                border: `1.5px solid ${relColor(r)}`,
                opacity: dimRel(r) ? 0.15 : 1,
                padding: '2px 8px', zIndex: 5,
              }}
              title={`${nameOf(r.a)} ↔ ${nameOf(r.b)}${r.aToB ? `\n${nameOf(r.a)} → ${REL_TYPES[r.aToB.type]}${r.aToB.note ? ` (${r.aToB.note})` : ''}` : ''}${r.bToA ? `\n${nameOf(r.b)} → ${REL_TYPES[r.bToA.type]}${r.bToA.note ? ` (${r.bToA.note})` : ''}` : ''}\nКлик — править · ПКМ — удалить`}
              onClick={(e) => { e.stopPropagation(); setEditing({ from: r.a, to: r.b, x: e.clientX, y: e.clientY }) }}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setCtx({ relId: r.id, x: e.clientX, y: e.clientY }) }}
            >
              {r.aToB && <div className="text-[10px] font-semibold whitespace-nowrap" style={{ color: REL_TYPE_COLORS[r.aToB.type] }}>{label(r.aToB, false)}</div>}
              {r.bToA && <div className="text-[10px] font-semibold whitespace-nowrap" style={{ color: REL_TYPE_COLORS[r.bToA.type] }}>{label(r.bToA, true)}</div>}
            </div>
          )
        })}
        {/* узлы */}
        {nodes.map(({ c, p }) => (
          <div key={c.id}
            data-rel-node={c.id}
            className="absolute rounded-xl cursor-grab active:cursor-grabbing hover:brightness-110 transition-opacity"
            style={{
              left: p.x, top: p.y, width: NODE_W, minHeight: NODE_H,
              background: cardBg, borderLeft: `3px solid ${CHAR_TYPES[c.type].c}`, borderTop: `1px solid ${border}`, borderRight: `1px solid ${border}`, borderBottom: `1px solid ${border}`,
              opacity: dimNode(c.id) ? 0.15 : 1,
              outline: focusId === c.id ? '2px solid #a78bfa' : link ? '1px dashed rgba(167,139,250,0.6)' : undefined,
              padding: '6px 10px', zIndex: 10,
            }}
            title={`${c.name} — ${CHAR_TYPES[c.type].l}\nКлик — фокус на связях · двойной клик — карточка · drag — переместить`}
            onPointerDown={(e) => onDown(e, 'node', c.id)}
            onDoubleClick={() => onEditChar(c.id)}
          >
            <div className="text-[11px] font-bold truncate" style={{ color: textPrimary }}>{c.name}</div>
            <div className="text-[9px]" style={{ color: textSecondary }}>{CHAR_TYPES[c.type].l}</div>
            {/* хэндл создания связи */}
            <div
              className="absolute rounded-full hover:scale-150 transition-transform"
              style={{
                right: -6, top: '50%', marginTop: -5, width: 10, height: 10,
                background: '#a78bfa', border: `2px solid ${cardBg}`, cursor: 'crosshair', zIndex: 20,
              }}
              title="Тянуть связь к другому персонажу"
              onPointerDown={(e) => onDown(e, 'link', c.id)}
            />
          </div>
        ))}
      </div>
      {/* тулбар карты */}
      <div className="absolute right-2 top-2 flex items-center gap-1.5 rounded-lg px-2 py-1"
        style={{ background: isDark ? 'rgba(27,27,48,0.9)' : 'rgba(255,255,255,0.9)', border: `1px solid ${border}`, zIndex: 30 }}>
        <span className="text-[10px]" style={{ color: textSecondary }}>{Math.round(zoom * 100)}%</span>
        <button onClick={fitView} title="Вписать всех персонажей в экран"
          className="rounded kp-hover-icon" style={{ color: textSecondary, padding: 2 }}>
          <Maximize2 size={12} />
        </button>
        <button onClick={() => { setZoom(1); setPan({ x: 24, y: 24 }) }} title="Сбросить вид"
          className="rounded kp-hover-icon" style={{ color: textSecondary, padding: 2 }}>
          <RotateCcw size={12} />
        </button>
        <button onClick={() => setFull((f) => !f)} title={full ? 'Выйти из полноэкрана (Esc)' : 'Карта на весь экран'}
          className="rounded kp-hover-icon" style={{ color: full ? '#a78bfa' : textSecondary, padding: 2 }}>
          {full ? <Minimize2 size={12} /> : <Expand size={12} />}
        </button>
      </div>
      <div className="absolute left-2 top-2 text-[10px] rounded-lg px-2 py-1"
        style={{ color: textSecondary, background: isDark ? 'rgba(27,27,48,0.75)' : 'rgba(255,255,255,0.75)', zIndex: 30 }}>
        drag — двигать · точка на узле — тянуть связь · клик по узлу — фокус · ПКМ по связи — удалить · колесо — зум
      </div>
      {focusId && (
        <button onClick={() => setFocusId(null)}
          className="absolute left-2 bottom-2 text-[10px] rounded-lg px-2 py-1 kp-hover"
          style={{ color: '#a78bfa', background: isDark ? 'rgba(27,27,48,0.9)' : '#fff', border: '1px solid rgba(167,139,250,0.5)', zIndex: 30 }}>
          фокус: {nameOf(focusId)} — × снять
        </button>
      )}

      {/* ПКМ по ребру — удалить */}
      {ctx && (
        <>
          <div className="fixed inset-0 z-[80]" onClick={() => setCtx(null)} onContextMenu={(e) => { e.preventDefault(); setCtx(null) }} />
          <div className="fixed z-[85] rounded-lg overflow-hidden"
            style={{ left: ctx.x, top: ctx.y, background: isDark ? '#1b1b30' : '#fff', border: `1px solid ${border}`, boxShadow: '0 8px 24px rgba(0,0,0,0.4)' }}>
            <button
              className="flex items-center gap-2 px-3 py-2 text-[12px] kp-hover w-full text-left"
              style={{ color: '#ef4444' }}
              onClick={() => { onDelRel(ctx.relId); setCtx(null); setEditing(null) }}>
              <X size={12} /> Удалить связь
            </button>
          </div>
        </>
      )}

      {/* редактор ребра */}
      {editing && editingRel && (
        <>
          <div className="fixed inset-0 z-[80]" onClick={() => setEditing(null)} />
          <div className="fixed z-[85] rounded-xl w-72"
            style={{
              left: Math.min(editing.x, window.innerWidth - 300), top: Math.min(editing.y, window.innerHeight - 280),
              background: isDark ? '#1b1b30' : '#fff', border: `1px solid ${border}`, boxShadow: '0 12px 32px rgba(0,0,0,0.45)', padding: 12,
            }}>
            <div className="text-[12px] font-bold mb-2" style={{ color: textPrimary }}>
              {nameOf(editingRel.a)} ↔ {nameOf(editingRel.b)}
            </div>
            {([['aToB', editingRel.a, editingRel.b], ['bToA', editingRel.b, editingRel.a]] as const).map(([key, from, to]) => {
              const d = editingRel[key]
              return (
                <div key={key} className="mb-2">
                  <div className="text-[10px] mb-1" style={{ color: textSecondary }}>{nameOf(from)} → {nameOf(to)}</div>
                  <div className="flex items-center gap-1.5">
                    <DevSelect
                      value={d?.type ?? ''}
                      onChange={(v) => onSetDir(from, to, v ? { type: v as DevRelationType, ...(d ?? {}) } : undefined)}
                      isDark={isDark}
                      placeholder="— нет —"
                      options={[{ v: '', l: '— нет —' }, ...Object.entries(REL_TYPES).map(([v, l]) => ({ v, l }))]}
                    />
                  </div>
                  {d && (
                    <input
                      value={d.note ?? ''}
                      onChange={(e) => onSetDir(from, to, { ...d, note: e.target.value })}
                      placeholder="комментарий (старший брат…)"
                      className="w-full rounded-md text-[11px] outline-none"
                      style={{ background: fieldBg, border: `1px solid ${border}`, color: textPrimary, padding: '5px 8px', marginTop: 4 }} />
                  )}
                </div>
              )
            })}
            {/* цвет ребра: авто по типу или ручной */}
            <div className="flex items-center gap-1 flex-wrap" style={{ marginTop: 8 }}>
              <span className="text-[10px]" style={{ color: textSecondary }}>цвет:</span>
              <button onClick={() => onPatchRel(editingRel.id, { color: undefined })}
                className="text-[10px] rounded-full"
                style={{ color: !editingRel.color ? textPrimary : textSecondary, border: `1px solid ${!editingRel.color ? '#a78bfa' : border}`, padding: '2px 8px' }}
                title="Цвет по типу связи">авто</button>
              {[...new Set(Object.values(REL_TYPE_COLORS))].map((c) => (
                <button key={c} onClick={() => onPatchRel(editingRel.id, { color: c })}
                  className="w-4 h-4 rounded-full hover:scale-110 transition-transform"
                  style={{ background: c, outline: editingRel.color === c ? '2px solid #fff' : undefined, outlineOffset: 1 }} />
              ))}
            </div>
            <button onClick={() => { onDelRel(editingRel.id); setEditing(null) }}
              className="text-[11px] font-semibold rounded-lg mt-3 kp-hover flex items-center gap-1"
              style={{ color: '#ef4444', border: '1px dashed rgba(239,68,68,0.4)', padding: '5px 10px' }}>
              <X size={11} /> Удалить связь
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export default memo(DevelopmentView)
