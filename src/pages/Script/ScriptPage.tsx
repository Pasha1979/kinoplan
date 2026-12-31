import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useScriptPageLogic } from './useScriptPageLogic'
import { useScriptStore, type TitlePage, type Script } from '../../store/scriptStore'
import type { DevPlannedScene, ProjectDevelopment } from '../../types/development'
import { buildPlanSceneHtml, insertHtmlBeforeHeader, nextSceneNumber, orderedSceneIds, planInsertIndex, replaceSceneBody, reorderScenesByPlan, sceneActionText, sceneActionTexts } from './components/planPush'
import { useNormalizedProjectStore } from '../../store/useProjectStore'
import ScriptEmptyState from './components/ScriptEmptyState'
import ScriptHeader from './components/ScriptHeader'
import ExportModal from './components/ExportModal'
import ScriptTabs from './components/ScriptTabs'
import ScriptStatusBar from './components/ScriptStatusBar'
import FormatSelectModal from './components/FormatSelectModal'
import TimingSettingsModal from './components/TimingSettingsModal'
import TitlePageEditor from '../../components/TitlePageEditor'
import ScriptRightPanel, { type ValidationIssue } from './components/ScriptRightPanel'
import StatisticsView from './components/StatisticsView'
import CardsView from './components/CardsView'
import DevelopmentView from './components/DevelopmentView'
import SceneEditModal from './components/SceneEditModal'
import { spliceSceneHtml } from './components/SceneEditModal'
import { extractSceneHtml, insertSceneHtml, renumberHeaders, replaceSceneInEditor, setEditorContentNoHistory } from './components/sceneHtmlOps'
import { mergeCharacters, nameBoundaryRegex, norm } from './components/charMerge'
import { remapPlanTags } from './components/planTags'
import { remapRelPos, remapRelations } from '../../utils/relations'
import { computeMoveInsertIndex } from './boardMove'
import { mergeLocations } from './components/locMerge'
import { deleteCharacterEverywhere, deleteLocationEverywhere } from './components/devDelete'
import { restoreMove, renumberScenesArr, type BoardUndoEntry } from './components/boardUndo'
import type { Scene } from '../../types/scene'
import SceneNavigator from '../../components/SceneNavigator'
import OutlineView from '../../components/OutlineView'
import { useUiStore } from '../../store/uiStore'
import ScriptEditorTiptap from '../../components/ScriptEditorTiptap'
import { extractBlocksFromHtml, type FormatBlock } from '../../utils/formatBlockExtractor'
import { localISODate } from '../../utils/localDate'

// T-321: кэш разбора HTML серии в блоки. episodeScripts пересобирается при
// любом обновлении скрипта — без кэша сериал из 8 серий парсил ~megabyte
// HTML DOMParser'ом на каждое сохранение. Ключ — ссылка на строку content:
// неизменённая серия отдаёт тот же string → кэш-хит без парсинга.
const episodeBlocksCache = new Map<string, { content: string; blocks: FormatBlock[] }>()

// T-325: вкладки, которым нужен HTML-контент ВСЕХ серий (статистика по
// блокам, карточки с превью, разработка, разбивка). На вкладке «Текст»
// чужие серии не грузим — иначе сериал из 8 серий тянет мегабайты HTML
// при каждом открытии проекта.
const ALL_CONTENT_TABS = new Set(['statistics', 'cards', 'development', 'breakdown'])
const episodeBlocksFor = (ep: { id: string; content?: string }): FormatBlock[] => {
  if (!ep.content) return []
  const cached = episodeBlocksCache.get(ep.id)
  if (cached && cached.content === ep.content) return cached.blocks
  let blocks: FormatBlock[] = []
  try {
    blocks = extractBlocksFromHtml(ep.content)
  } catch { /* битый контент скрипта — пропускаем */ }
  if (episodeBlocksCache.size > 100) episodeBlocksCache.clear()
  episodeBlocksCache.set(ep.id, { content: ep.content, blocks })
  return blocks
}
import { isBuiltinStatus, reassignSceneStatus } from '../../utils/draftStatus'
import { Settings, Copy, ArrowUpToLine, ArrowDownToLine, Trash2, Bookmark, Check, X } from 'lucide-react'
import ContextMenu from '../Home/ContextMenu'
import { posOfSceneId, sceneAtPos, allSceneRanges, duplicateScene, mergeScenes, deleteScene } from '../../utils/sceneOps'
import type { Editor } from '@tiptap/react'
import SearchBar from '../../components/SearchBar'
import { useScriptSearch } from '../../hooks/useScriptSearch'
import HelpModal from '../../components/HelpModal'
import DemoTour from '../../components/DemoTour'
import { DEMO_TOUR_STEPS } from './demoTourSteps'
import { useHelpRequest } from '../../help/openHelp'
import { runHotkeyDispatch } from '../../hotkeys/registry'
import FocusModeOverlay from '../../components/FocusModeOverlay'
import { useFocusMode } from '../../hooks/useFocusMode'
import { useSplitScreen } from '../../hooks/useSplitScreen'
import { useDialogueMode } from '../../hooks/useDialogueMode'
import DialogueCharacterPicker from '../../components/DialogueCharacterPicker'
import { storyDaysEnabled, analyzeSceneMove, planDayRenumber, rewriteHeaderDay, type RenumberRow, type MoveAnalysis } from '../../utils/storyDay'
import { MoveConflictDialog, RenumberDialog } from './components/StoryDayDialogs'
import FormatModal from './components/FormatModal'
import ScriptBreakdown from '../../components/ScriptBreakdown'
import { browserFS, FileSelectionCancelled } from '../../adapters/BrowserFS'
import { docxToScreenplayHtml, DocxImportError } from '../../services/docxImportService'
import { projectService } from '../../services/projectService'
import { saveScriptContent, flushWrites } from '../../services/storageService'

/** T-354: план серии/фильма из development — читаем СВЕЖЕЕ из стора
 *  (после сохранения эпизода локальные правки уже в store).
 *  episode=null → план фильма (dev.scenePlan). Module-level: чистая функция
 *  над глобальным стором, без замыканий — иначе react-hooks/preserve-manual-memoization. */
function getPlanContext(projectId: string | undefined, episode: number | null) {
  if (!projectId) return null
  const dev = useNormalizedProjectStore.getState().projects[projectId]?.development
  if (!dev) return null
  const setDev = (patch: Partial<ProjectDevelopment>) =>
    useNormalizedProjectStore.getState().updateProject(projectId, { development: { ...dev, ...patch } })
  if (episode == null) {
    const plan = dev.scenePlan ?? []
    return { dev, plan, setPlan: (p: DevPlannedScene[]) => setDev({ scenePlan: p.length ? p : undefined }) }
  }
  const ep = dev.episodes?.find((e) => e.number === episode)
  const draft = dev.episodeDrafts?.[episode]
  if (!ep && !draft) return null
  /* T-358/P1: единый источник — рабочий план = сохранённый + черновик (как в
   * Поэпизоднике). Иначе док/промпты видели бы устаревший план, а правки из дока
   * затирались бы следующим «Сохранить» серии (draft.scenePlan перезаписал бы их).
   * Запись идёт в черновик серии — фиксируется кнопкой «Сохранить». */
  const plan = draft?.scenePlan ?? ep?.scenePlan ?? []
  return {
    dev,
    plan,
    setPlan: (p: DevPlannedScene[]) => setDev({
      episodeDrafts: { ...(dev.episodeDrafts ?? {}), [episode]: { ...(dev.episodeDrafts?.[episode] ?? {}), scenePlan: p.length ? p : undefined } },
    }),
  }
}

export default function ScriptPage() {
  // Мост к pushUndo: навигатор сцен сообщает о перестановке до её выполнения
  const beforeSceneReorderRef = useRef<(scriptId: string, fromIndex: number, toIndex: number) => void>(() => {})
  const logic = useScriptPageLogic({
    onBeforeSceneReorder: useCallback((id: string, from: number, to: number) => beforeSceneReorderRef.current(id, from, to), []),
  })
  const formatLocked = useScriptStore((s) => s.formatLocked)
  const outlineMode = useUiStore((s) => s.outlineMode)
  const outlineSynopsis = useUiStore((s) => s.outlineSynopsis)
  const toggleOutlineSynopsis = useUiStore((s) => s.toggleOutlineSynopsis)
  const setOutlineMode = useUiStore((s) => s.setOutlineMode)
  const toggleFormatLock = useScriptStore((s) => s.toggleFormatLock)
  const {
    navigate,
    project,
    isDark,
    colors,
    showToast,
    // view
    view,
    setView,
    // script data
    currentScript,
    scenes,
    selectedScene,
    setSelectedScene,
    // tabs
    activeTab,
    setActiveTab,
    // editor state
    rightPanelOpen,
    setRightPanelOpen,
    enableAutoFix,
    setEnableAutoFix,
    // series / stats
    currentSeries,
    setCurrentSeries,
    targetDuration,
    scriptStats,
    setScriptStats,
    seriesDuration,
    setSeriesDuration,
    setSeriesPages,
    setSceneCount,
    focusSceneId,
    // format
    scriptFormat,
    setScriptFormat,
    handleFormatSwitch,
    // modals
    showFormatModal,
    setShowFormatModal,
    showTimingSettingsModal,
    setShowTimingSettingsModal,
    handleApplyTimingSettings,
    handleToggleAutoExtract,
    // save
    isSaving,
    handleSave,
    saveStatus,
    triggerAutoSave,
    // episode scripts (для сериалов)
    episodeScripts,
    viewAllSeries,
    allScenes,
    // scenes
    handleScenesChange,
    handleSceneReorder,
    handleSceneClick,
    requestSceneFocus,
    // refs
    convertFormatRef,
    reorderEditorRef,
    formatEditorRef,
  } = logic

  const updateScript = useScriptStore((s) => s.updateScript)
  // T-97: ошибки ленивой загрузки контента — гейт «Повторить» вместо пустого редактора
  const contentErrors = useScriptStore((s) => s.contentErrors)

  // T-35/T-325: контент сценариев — отдельные документы, грузим лениво.
  // Открытая серия — всегда; остальные серии проекта — только когда их
  // реально показывает вкладка (статистика/карточки/разработка/разбивка)
  // или сплит-скрин. Эффект — ниже, после rightScript/splitScreen.
  const episodeIds = episodeScripts.map((s) => s.id).join(',')

  // Поиск по сценарию
  const [editorInstance, setEditorInstance] = useState<Editor | null>(null)
  const search = useScriptSearch(editorInstance)
  // T-141: счётчик выделенного текста для статусбара
  const [selectionStats, setSelectionStats] = useState<{ words: number; chars: number } | null>(null)
  // Блок B: правый клик по сцене в навигаторе
  const [navCtxMenu, setNavCtxMenu] = useState<{ sceneId: string; x: number; y: number } | null>(null)
  // T-354: правая панель «План серии/фильма» в редакторе (свёрнута по умолчанию)
  const [planDockOpen, setPlanDockOpen] = useState(false)
  const [planDockExpanded, setPlanDockExpanded] = useState<string | null>(null)
  // B-1: «Открыть в Разработке» → Поэпизодник конкретной серии (seq — триггер эффекта)
  const [devFocus, setDevFocus] = useState<{ episode: number | null; seq: number } | null>(null)
  // T-314: серийность из типа проекта для операций со сценами в навигаторе
  const sceneOpsCtxNav = { isSerial: project?.type === 'serial', episode: currentScript?.episodeNumber ?? currentSeries }
  // I-150: ввод имени закладки
  const [bmInput, setBmInput] = useState<{ sceneId: string; x: number; y: number } | null>(null)
  const [bmName, setBmName] = useState('')
  useEffect(() => {
    if (!editorInstance) { setSelectionStats(null); return }
    const update = () => {
      const { from, to, empty } = editorInstance.state.selection
      if (empty) { setSelectionStats(null); return }
      const text = editorInstance.state.doc.textBetween(from, to, ' ', ' ')
      setSelectionStats({ words: text.trim() ? text.trim().split(/\s+/).length : 0, chars: to - from })
    }
    editorInstance.on('selectionUpdate', update)
    editorInstance.on('update', update)
    return () => { editorInstance.off('selectionUpdate', update); editorInstance.off('update', update) }
  }, [editorInstance])
  const [showHelpModal, setShowHelpModal] = useState(false)
  const [helpRequest, setHelpRequest] = useState<{ pageId: string; anchor?: string } | null>(null)
  // Deep-link: openHelp(pageId, anchor) из любого места приложения
  useHelpRequest(useCallback((req) => { setHelpRequest(req); setShowHelpModal(true) }, []))
  const [showAutoFormatModal, setShowAutoFormatModal] = useState(false)
  // T-351: демо-тур — 'auto' = по флагу проекта, 'replay' = кнопка «Тур», 'closed' = пропущен/завершён
  const [tourState, setTourState] = useState<'auto' | 'replay' | 'closed'>('auto')
  const isDemoProject = !!project?.tags?.includes('демо')
  const tourVisible = isDemoProject && tourState !== 'closed' && (project?.demoTourPending || tourState === 'replay')
  const handleTourClose = useCallback(() => {
    setTourState('closed')
    if (project?.demoTourPending) {
      useNormalizedProjectStore.getState().updateProject(project.id, { demoTourPending: false })
    }
  }, [project])
  // T-160/R-96: выход из демо — проект не сохраняется, каскадно удаляется и возвращаем на Home
  const handleExitDemo = useCallback(async () => {
    if (!project) return
    setTourState('closed')
    try {
      await projectService.deleteProject(project.id)
    } catch {
      // ошибка уже показана тостом внутри сервиса
    }
    navigate('/')
  }, [project, navigate])
  const [showExportModal, setShowExportModal] = useState(false)
  const [formatRawText, setFormatRawText] = useState('')
  const focusMode = useFocusMode()
  const splitScreen = useSplitScreen(currentSeries)
  const dialogueMode = useDialogueMode(scenes)

  // Контент и projectId для правой панели (по выбранной серии)
  const rightScript = episodeScripts.find(s => s.episodeNumber === splitScreen.rightSeries)
    ?? episodeScripts.find(s => s.episodeNumber === 1)
    ?? currentScript

  // T-325: свежий список скриптов проекта из стора — после ensureContentLoaded
  // эпизоды получают content, а замыкание episodeScripts ещё старое
  const projectScriptsFresh = useCallback(() => {
    if (!project?.id) return []
    return useScriptStore.getState().scripts
      .filter((s) => s.projectId === project.id)
      .map((s) => ({ ...s, episodeNumber: s.episodeNumber ?? 1 }))
  }, [project?.id])

  // Догрузить контент всех серий проекта и вернуть свежий список.
  // Нужен операциям, которые патчат HTML чужих серий (merge/rename/delete,
  // перенос сцен, сохранение сцены): без этого content === undefined
  // превращался в '' и затирал реальный текст.
  const ensureProjectContents = useCallback(async () => {
    const eps = projectScriptsFresh()
    await Promise.all(eps.map((s) => useScriptStore.getState().ensureContentLoaded(s.id)))
    return projectScriptsFresh()
  }, [projectScriptsFresh])

  // Ленивая загрузка контента: открытая серия (+ правая панель сплита)
  // всегда; все серии — только на вкладках, которым нужен их HTML.
  useEffect(() => {
    const ids = new Set<string>()
    if (currentScript?.id) ids.add(currentScript.id)
    if (splitScreen.isActive && rightScript?.id) ids.add(rightScript.id)
    if (ALL_CONTENT_TABS.has(activeTab)) {
      episodeScripts.forEach((s) => ids.add(s.id))
    }
    ids.forEach((id) => { void useScriptStore.getState().ensureContentLoaded(id) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeIds, currentScript?.id, rightScript?.id, activeTab, splitScreen.isActive])

  // Навигация по сцене: в режиме split — направляем в активную панель,
  // иначе — стандартное поведение через оригинальный хендлер
  // T-136: фрагмент HTML сцены для встроенного редактора каркаса — из живого документа
  const getOutlineSceneHtml = useCallback((sc: Scene, index: number) => {
    const html = editorInstance ? editorInstance.getHTML() : (currentScript?.content || '')
    return extractSceneHtml(html, sc.number, index, sc.id)
  }, [editorInstance, currentScript?.content])

  const handleSceneClickRouted = useCallback((sceneId: string) => {
    if (splitScreen.isActive) {
      // Композит «id|номер» — тот же формат, что setFocusSceneId в handleSceneClick
      const sc = (viewAllSeries ? allScenes : scenes).find(s => s.id === sceneId)
      splitScreen.navigateToScene(sc ? `${sc.id}|${sc.number}` : sceneId)
    } else {
      // Режим «Все серии»: сцена может принадлежать другому скрипту —
      // сначала переключаемся на него, потом фокусируемся.
      // T-313: requestSceneFocus откладывает фокус до загрузки нового скрипта —
      // иначе handleSceneClick брал scenes[0] старой серии.
      if (viewAllSeries) {
        const owner = episodeScripts.find((ep) => ep.scenes?.some((sc) => sc.id === sceneId))
        if (owner && owner.id !== currentScript?.id) {
          useScriptStore.getState().setCurrentScript(owner.id)
          requestSceneFocus(sceneId)
          return
        }
      }
      handleSceneClick(sceneId)
    }
  }, [splitScreen.isActive, splitScreen.navigateToScene, handleSceneClick, requestSceneFocus, viewAllSeries, episodeScripts, currentScript?.id, allScenes, scenes])

  // Обновление полей сцены (синопсис, статус, заметки, colorTag) — пишем
  // в скрипт-владелец, работает и для серий, которые сейчас не открыты
  const handleUpdateScene = useCallback((sceneId: string, patch: Partial<Scene>) => {
    const owner = episodeScripts.find((ep) => ep.scenes?.some((s) => s.id === sceneId))
    if (!owner) return
    updateScript(owner.id, {
      scenes: owner.scenes!.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
    })
  }, [episodeScripts, updateScript])

  // T-122: удаление своего статуса — сначала чистим/переводим draftStatus у сцен
  // ВО ВСЕХ сериях (статусы проект-широкие), затем убираем статус из проекта.
  // Осиротевших ссылок не остаётся.
  const handleDeleteDraftStatus = useCallback((statusId: string, replacementId?: string) => {
    if (!project || isBuiltinStatus(statusId)) return
    for (const ep of episodeScripts) {
      if (ep.scenes?.some((s) => s.draftStatus === statusId)) {
        updateScript(ep.id, { scenes: reassignSceneStatus(ep.scenes, statusId, replacementId) })
      }
    }
    useNormalizedProjectStore.getState().updateProject(project.id, {
      draftStatuses: (project.draftStatuses ?? []).filter((d) => d.id !== statusId),
    })
  }, [project, episodeScripts, updateScript])

  // T-108 мостик: элемент разбивки → персонажи/локации Разработки (без дублей по имени)
  const handleSendToDevelopment = useCallback((el: { category: string; name: string; sceneIds: string[] }) => {
    if (!project) return
    const dev = project.development ?? { characters: [], locations: [], synopsis: {} }
    if (el.category === 'cast') {
      if (dev.characters.some((c) => c.name === el.name)) {
        showToast(`«${el.name}» уже в кастинге`, 'info')
        return
      }
      useNormalizedProjectStore.getState().updateProject(project.id, {
        development: {
          ...dev,
          characters: [...dev.characters, {
            id: crypto.randomUUID(), name: el.name, type: 'secondary', sceneIds: el.sceneIds,
          }],
        },
      })
      showToast(`«${el.name}» → персонажи Разработки`, 'success')
    } else if (el.category === 'locations') {
      if (dev.locations.some((l) => l.name === el.name)) {
        showToast(`«${el.name}» уже в локациях`, 'info')
        return
      }
      useNormalizedProjectStore.getState().updateProject(project.id, {
        development: {
          ...dev,
          locations: [...dev.locations, {
            id: crypto.randomUUID(), name: el.name, sceneIds: el.sceneIds,
          }],
        },
      })
      showToast(`«${el.name}» → локации Разработки`, 'success')
    }
  }, [project, showToast])

  // Одиночный редактор сцены («Перейти к сцене» из карточки)
  const [editScene, setEditScene] = useState<Scene | null>(null)
  const editSceneOwner = editScene ? episodeScripts.find((ep) => ep.scenes?.some((s) => s.id === editScene.id)) : undefined
  const editSceneIndex = editScene && editSceneOwner ? editSceneOwner.scenes!.findIndex((s) => s.id === editScene.id) : -1

  // ── UNDO-стек доски (T-107): фрагментные записи вместо копий полного content.
  // meta — патч полей без контента; reorder — обратная перестановка;
  // move — исходные позиции сцен (HTML не хранится — фрагменты живут в контенте).
  // Стеки разведены: контент-записи доски идут через setEditorContentNoHistory,
  // поэтому Ctrl+Z в редакторе не трогает операции доски и наоборот.
  const undoStack = useRef<BoardUndoEntry[]>([])
  const isUndoingRef = useRef(false)
  const [undoCount, setUndoCount] = useState(0)
  const pushUndo = useCallback((entry: BoardUndoEntry) => {
    if (isUndoingRef.current) return
    undoStack.current.push(entry)
    if (undoStack.current.length > 15) undoStack.current.shift()
    setUndoCount(undoStack.current.length)
  }, [])
  // Навигатор сцен → undo-стек доски (запись «до» перестановки)
  useEffect(() => {
    beforeSceneReorderRef.current = (scriptId: string, fromIndex: number, toIndex: number) =>
      pushUndo({ kind: 'reorder', scriptId, fromIndex, toIndex })
  }, [pushUndo])
  const handleUndo = useCallback(() => {
    const entry = undoStack.current.pop()
    if (!entry) return
    isUndoingRef.current = true
    try {
      if (entry.kind === 'merge') {
        // T-133: откат слияния — development + снапшоты скриптов
        if (project?.id) {
          useNormalizedProjectStore.getState().updateProject(project.id, {
            development: entry.development as import('../../types/development').ProjectDevelopment,
          })
        }
        entry.scripts.forEach((s) => {
          updateScript(s.id, { content: s.content, scenes: s.scenes })
          if (s.id === currentScript?.id && editorInstance && s.content) {
            setEditorContentNoHistory(editorInstance, s.content)
          }
        })
      } else if (entry.kind === 'meta') {
        updateScript(entry.scriptId, entry.patch)
      } else if (entry.kind === 'reorder') {
        // обратная перестановка — через тот же путь (стор + PM-транзакция)
        handleSceneReorder(entry.toIndex, entry.fromIndex)
      } else {
        // move: вернуть сцены на исходные позиции — фрагменты из живого контента
        const home = useScriptStore.getState().scripts.find((s) => s.id === entry.toScriptId)
        const dest = useScriptStore.getState().scripts.find((s) => s.id === entry.fromScriptId)
        if (home && dest) {
          const r = restoreMove(home, dest, entry.items, project?.type === 'serial')
          updateScript(home.id, { content: r.homeContent, scenes: r.homeScenes })
          if (home.id === currentScript?.id && editorInstance) setEditorContentNoHistory(editorInstance, r.homeContent)
          if (r.destContent !== null && r.destScenes) {
            updateScript(dest.id, { content: r.destContent, scenes: r.destScenes })
            if (dest.id === currentScript?.id && editorInstance) setEditorContentNoHistory(editorInstance, r.destContent)
          }
        }
      }
    } finally {
      isUndoingRef.current = false
    }
    setUndoCount(undoStack.current.length)
  }, [project?.type, currentScript?.id, editorInstance, updateScript, handleSceneReorder])

  // Перенос сцен drag&drop: внутри серии ИЛИ между скриптами-сериями.
  // Вырезает HTML-фрагменты по номерам шапок, вставляет в цель, перенумеровывает.
  const handleMoveScenes = useCallback(async (sceneIds: string[], toEpisode: number, toIndex: number) => {
    // T-325: перенос патчит content двух серий — догружаем обе заранее,
    // иначе undefined → '' затирал текст
    const eps = await ensureProjectContents()
    const isSerial = project?.type === 'serial'
    const from = eps.find((ep) => ep.scenes?.some((s) => sceneIds.includes(s.id)))
    const to = eps.find((ep) => (ep.episodeNumber ?? 1) === toEpisode)
    if (!from || !to) return
    // все переносимые сцены должны быть из одного скрипта
    if (!sceneIds.every((id) => from.scenes!.some((s) => s.id === id))) return

    // T-107: фрагментная запись — исходные позиции сцен, без копии контента
    const items = sceneIds.map((sceneId) => ({
      sceneId,
      index: from.scenes!.findIndex((s) => s.id === sceneId),
    }))
    const fromEp = from.episodeNumber ?? 1
    const moving = sceneIds.map((id) => from.scenes!.find((s) => s.id === id)!)
    const fragList = moving.map((s) => extractSceneHtml(from.content || '', s.number, 0, s.id))
    // T-326: пустой фрагмент = шапка не нашлась в контенте — вставка «пустышки"
    // оставила бы в сценах призрачную карточку без текста. Отменяем операцию.
    if (fragList.some((f) => !f.trim())) {
      showToast('Не удалось прочитать текст сцены — перенос отменён', 'error')
      return
    }
    const frags = fragList.join('')
    pushUndo({ kind: 'move', fromScriptId: from.id, toScriptId: to.id, items })
    const movedSet = new Set(sceneIds)

    const renum = (arr: typeof from.scenes, ep: number) => renumberScenesArr(arr || [], ep, isSerial)

    if (from.id === to.id) {
      // тот же скрипт: вырезать → вставить внутрь с поправкой индекса
      const insertIdx = computeMoveInsertIndex(from.scenes!, movedSet, toIndex)
      let content = from.content || ''
      moving.forEach((s) => { content = spliceSceneHtml(content, s.number, 0, '', s.id) })
      content = insertSceneHtml(content, frags, insertIdx)
      content = renumberHeaders(content, toEpisode, isSerial)
      const arr = from.scenes!.filter((s) => !movedSet.has(s.id))
      arr.splice(insertIdx, 0, ...moving)
      updateScript(from.id, { content, scenes: renum(arr, toEpisode) })
      // T-107: запись вне PM-истории — Ctrl+Z редактора не трогает операции доски
      if (from.id === currentScript?.id && editorInstance) setEditorContentNoHistory(editorInstance, content)
      return
    }

    // разные скрипты: из источника вырезать+перенумеровать, в цель вставить+перенумеровать
    let fromContent = from.content || ''
    moving.forEach((s) => { fromContent = spliceSceneHtml(fromContent, s.number, 0, '', s.id) })
    fromContent = renumberHeaders(fromContent, fromEp, isSerial)
    const toContent = renumberHeaders(insertSceneHtml(to.content || '', frags, toIndex), toEpisode, isSerial)

    const fromScenes = renum(from.scenes!.filter((s) => !movedSet.has(s.id)), fromEp)
    const toArr = [...(to.scenes || [])]
    toArr.splice(toIndex, 0, ...moving)
    const toScenes = renum(toArr, toEpisode)

    updateScript(from.id, { content: fromContent, scenes: fromScenes })
    updateScript(to.id, { content: toContent, scenes: toScenes })
    if (from.id === currentScript?.id && editorInstance) setEditorContentNoHistory(editorInstance, fromContent)
    if (to.id === currentScript?.id && editorInstance) setEditorContentNoHistory(editorInstance, toContent)
  }, [ensureProjectContents, project?.type, currentScript?.id, editorInstance, updateScript, pushUndo, showToast])
  // Контент скриптов по сериям — для встроенного просмотра сцены в модале карточек
  const contentByEp = useMemo(
    () => Object.fromEntries(episodeScripts.map((ep) => [ep.episodeNumber ?? 1, ep.content || ''])),
    [episodeScripts],
  )
  // Маркеры актов по сериям — для линий-разделителей на доске карточек
  const actMarkersByEp = useMemo(
    () => Object.fromEntries(
      episodeScripts.map((ep) => [ep.episodeNumber ?? 1, (ep.actMarkers || {}) as Record<string, string>]),
    ),
    [episodeScripts],
  )
  const handleMarkerSet = useCallback((key: string, sceneId: string, episode: number) => {
    const owner = episodeScripts.find((ep) => (ep.episodeNumber ?? 1) === episode)
    if (!owner) return
    pushUndo({ kind: 'meta', scriptId: owner.id, patch: { actMarkers: owner.actMarkers } })
    updateScript(owner.id, { actMarkers: { ...(owner.actMarkers || {}), [key]: sceneId } })
  }, [episodeScripts, updateScript, pushUndo])

  // T-133: слияние персонажей справочника (вариант B — имя заменяется и в тексте).
  // undo: снапшот development + всех серий до слияния.
  const handleMergeCharacters = useCallback(async (keepId: string, dropId: string) => {
    if (!project) return
    const dev = project.development ?? { characters: [], locations: [], synopsis: {} }
    const keep = dev.characters.find((c) => c.id === keepId)
    const drop = dev.characters.find((c) => c.id === dropId)
    if (!keep || !drop) return

    // T-325: операции патчат content всех серий — догружаем заранее,
    // иначе undefined → '' затирал бы реальный текст
    const eps = await ensureProjectContents()

    pushUndo({
      kind: 'merge',
      development: dev,
      scripts: eps.map((ep) => ({ id: ep.id, content: ep.content, scenes: ep.scenes })),
    })

    const r = mergeCharacters({
      characters: dev.characters,
      folders: dev.folders,
      keepId, dropId,
      scenes: allScenes,
      contents: eps.map((ep) => ep.content || ''),
    })

    eps.forEach((ep, i) => {
      const patched = r.contentsPatched[i]
      const scenePatches = (ep.scenes ?? [])
        .filter((sc) => r.sceneCastPatches.has(sc.id))
        .map((sc) => {
          const p = r.sceneCastPatches.get(sc.id)!
          return { ...sc, cast: p.cast, dialogCharacters: p.dialogCharacters }
        })
      const scenesPatch = scenePatches.length
        ? (ep.scenes ?? []).map((sc) => scenePatches.find((p) => p.id === sc.id) ?? sc)
        : undefined
      if (patched !== (ep.content || '') || scenesPatch) {
        updateScript(ep.id, {
          ...(patched !== (ep.content || '') ? { content: patched } : {}),
          ...(scenesPatch ? { scenes: scenesPatch } : {}),
        })
        if (ep.id === currentScript?.id && editorInstance && patched !== (ep.content || '')) {
          setEditorContentNoHistory(editorInstance, patched)
        }
      }
    })

    useNormalizedProjectStore.getState().updateProject(project.id, {
      development: {
        ...dev, characters: r.characters, folders: r.folders,
        // T-363: граф связей и позиции узлов — концы рёбер перепривязываем к выжившему
        relations: remapRelations(dev.relations, { [dropId]: keepId }),
        relMapPos: remapRelPos(dev.relMapPos, { [dropId]: keepId }),
        ...(remapPlanTags(dev, { [dropId]: keepId }) ?? {}),
      },
    })
    showToast(`«${drop.name}» → «${keep.name}» · замен в тексте: ${r.replacedInText}`, 'success')
  }, [project, ensureProjectContents, allScenes, currentScript?.id, editorInstance, updateScript, pushUndo, showToast])

  // Слияние локаций справочника — тот же паттерн: название заменяется
  // в шапках сцен и scene.location, undo — снапшот development + серий.
  const handleMergeLocations = useCallback(async (keepId: string, dropId: string) => {
    if (!project) return
    const dev = project.development ?? { characters: [], locations: [], synopsis: {} }
    const keep = dev.locations.find((l) => l.id === keepId)
    const drop = dev.locations.find((l) => l.id === dropId)
    if (!keep || !drop) return

    // T-325: операции патчат content всех серий — догружаем заранее,
    // иначе undefined → '' затирал бы реальный текст
    const eps = await ensureProjectContents()

    pushUndo({
      kind: 'merge',
      development: dev,
      scripts: eps.map((ep) => ({ id: ep.id, content: ep.content, scenes: ep.scenes })),
    })

    const r = mergeLocations({
      locations: dev.locations,
      folders: dev.folders,
      keepId, dropId,
      scenes: allScenes,
      contents: eps.map((ep) => ep.content || ''),
    })

    eps.forEach((ep, i) => {
      const patched = r.contentsPatched[i]
      const scenesPatch = r.sceneLocPatches.size
        ? (ep.scenes ?? []).map((sc) => {
            const p = r.sceneLocPatches.get(sc.id)
            return p ? { ...sc, location: p.location, sublocation: p.sublocation } : sc
          })
        : undefined
      const scenesChanged = scenesPatch && scenesPatch.some((sc, idx) => sc !== (ep.scenes ?? [])[idx])
      if (patched !== (ep.content || '') || scenesChanged) {
        updateScript(ep.id, {
          ...(patched !== (ep.content || '') ? { content: patched } : {}),
          ...(scenesChanged ? { scenes: scenesPatch } : {}),
        })
        if (ep.id === currentScript?.id && editorInstance && patched !== (ep.content || '')) {
          setEditorContentNoHistory(editorInstance, patched)
        }
      }
    })

    useNormalizedProjectStore.getState().updateProject(project.id, {
      development: { ...dev, locations: r.locations, folders: r.folders, ...(remapPlanTags(dev, {}, { [dropId]: keepId }) ?? {}) },
    })
    showToast(`«${drop.name}» → «${keep.name}» · замен в тексте: ${r.replacedInText}`, 'success')
  }, [project, ensureProjectContents, allScenes, currentScript?.id, editorInstance, updateScript, pushUndo, showToast])

  // ── T-354: план сцен Разработки → реальный сценарий ──
  // episode=null → план фильма (dev.scenePlan), иначе серия (dev.episodes[N].scenePlan)

  /** Script-владелец плана: серия → script.episodeNumber=N, фильм → первый без серии.
   *  Нет — создаём (наследуем формат/хронометраж от текущего). */
  const ensurePlanScript = useCallback((episode: number | null): Script | null => {
    if (!project) return null
    const isSerial = project.type === 'serial'
    const store = useScriptStore.getState()
    const scripts = store.scripts.filter((s) => s.projectId === project.id)
    const found = episode != null && isSerial
      ? scripts.find((s) => s.episodeNumber === episode)
      : scripts.find((s) => s.episodeNumber == null) ?? scripts[0]
    if (found) return found
    const base = currentScript ?? scripts[0]
    const script: Script = {
      id: crypto.randomUUID(),
      projectId: project.id,
      title: isSerial && episode != null ? `${project.name} — Серия ${episode}` : project.name,
      version: 'Черновик v1',
      format: base?.format || 'russian',
      scenes: [],
      characters: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      timingSystem: base?.timingSystem || 'page',
      genreCoefficient: base?.genreCoefficient || 1.0,
      fontFamily: base?.fontFamily || 'Courier New',
      fontSize: base?.fontSize || 12,
      autoExtractCharacters: base?.autoExtractCharacters ?? true,
      episodeNumber: isSerial ? (episode ?? 1) : undefined,
    }
    store.addScript(script)
    return script
  }, [project, currentScript])

  /** Пуш пункта плана в сценарий: создаёт/находит Script, вставляет сцену по позиции плана */
  const handlePushPlanScene = useCallback((episode: number | null, itemId: string) => {
    if (!project) return
    const ctx = getPlanContext(project.id, episode)
    const item = ctx?.plan.find((p) => p.id === itemId)
    if (!ctx || !item || !item.text.trim()) return
    const script = ensurePlanScript(episode)
    if (!script) return
    const isSerial = project?.type === 'serial'
    const content = script.content || ''
    const sceneId = crypto.randomUUID()
    const num = nextSceneNumber(content, episode, !!isSerial)
    // T-355: локация из тега плана → в шапку вместо заглушки «ЛОКАЦИЯ»
    const locName = item.locTag ? (ctx.dev.locations ?? []).find((l) => l.id === item.locTag)?.name : undefined
    const html = buildPlanSceneHtml({ sceneId, number: num, isSerial: !!isSerial, episode, text: item.text, location: locName })
    const at = planInsertIndex(content, ctx.plan, itemId)
    const patched = insertHtmlBeforeHeader(content, html, at)
    // T-354: note → scene.synopsis. Сцена ещё не распарсена — кладём stub-запись
    // с тем же data-scene-id: mergeIncomingScenes сматчит по id и сохранит synopsis,
    // остальные поля stub перезапишет реальным разбором при открытии редактора.
    const stub: Scene = {
      id: sceneId, projectId: project.id, scriptId: script.id,
      number: num, type: '', location: '', time: '', pages: 0, cast: [],
      synopsis: item.note?.trim() || undefined,
    }
    // T-355/P0: undo — слепок dev (план без sceneId) + скрипта до вставки
    pushUndo({ kind: 'merge', development: ctx.dev, scripts: [{ id: script.id, content, scenes: script.scenes }] })
    updateScript(script.id, { content: patched, scenes: [...(script.scenes ?? []), stub] })
    if (script.id === currentScript?.id && editorInstance && patched !== content) {
      setEditorContentNoHistory(editorInstance, patched)
    }
    ctx.setPlan(ctx.plan.map((p) => p.id === itemId
      ? { ...p, sceneId, scriptId: script.id, pushedText: item.text, pushedNote: item.note ?? undefined }
      : p))
    showToast(`Сцена ${num} добавлена в сценарий`, 'success')
  }, [project?.id, ensurePlanScript, project?.type, currentScript?.id, editorInstance, updateScript, showToast, pushUndo])

  /** Обновить сцену из изменённого плана: тело сцены = новому text, шапка сохраняется.
   *  Если автор уже переписал тело — только по подтверждению (force). */
  const handleUpdatePlanScene = useCallback((episode: number | null, itemId: string, force = false) => {
    const ctx = getPlanContext(project?.id, episode)
    const item = ctx?.plan.find((p) => p.id === itemId)
    if (!ctx || !item?.sceneId || !item.scriptId) return
    const script = useScriptStore.getState().scripts.find((s) => s.id === item.scriptId)
    if (!script?.content) return
    const current = sceneActionText(script.content, item.sceneId)
    const pushed = item.pushedText ?? ''
    if (!force && current && current !== pushed.trim()) {
      if (!window.confirm('Сцена в сценарии уже изменена вручную. Обновить её текстом плана? Ваши правки будут затёрты.')) return
    }
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const actionHtml = item.text.split(/\n+/).filter(Boolean)
      .map((t) => `<div data-type="scene-action" class="scene-action">${esc(t.trim())}</div>`).join('')
    const patched = replaceSceneBody(script.content, item.sceneId, actionHtml)
    if (!patched) return
    // note → synopsis: если synopsis пуст ИЛИ равен старому pushedNote — обновляем
    const note = item.note?.trim()
    const scenesPatch = note
      ? (script.scenes ?? []).map((sc) =>
          sc.id === item.sceneId && (!sc.synopsis || sc.synopsis === item.pushedNote) ? { ...sc, synopsis: note } : sc)
      : undefined
    updateScript(script.id, {
      content: patched,
      ...(scenesPatch && scenesPatch.some((sc, i) => sc !== (script.scenes ?? [])[i]) ? { scenes: scenesPatch } : {}),
    })
    if (script.id === currentScript?.id && editorInstance) setEditorContentNoHistory(editorInstance, patched)
    ctx.setPlan(ctx.plan.map((p) => p.id === itemId ? { ...p, pushedText: item.text, pushedNote: item.note ?? undefined } : p))
    showToast('Сцена обновлена из плана', 'success')
  }, [project?.id, currentScript?.id, editorInstance, updateScript, showToast])

  /** Ручная привязка/отвязка пункта плана к существующей сцене */
  const handleLinkPlanScene = useCallback((episode: number | null, itemId: string, sceneId: string | null) => {
    const ctx = getPlanContext(project?.id, episode)
    if (!ctx) return
    ctx.setPlan(ctx.plan.map((p) => {
      if (p.id !== itemId) return p
      if (!sceneId) return { ...p, sceneId: undefined, scriptId: undefined, pushedText: undefined, pushedNote: undefined }
      const owner = episodeScripts.find((ep) => ep.scenes?.some((sc) => sc.id === sceneId))
      // note → synopsis при ручной привязке (если synopsis сцены пуст)
      if (owner && p.note?.trim()) {
        const sc = owner.scenes?.find((s) => s.id === sceneId)
        if (sc && !sc.synopsis) {
          updateScript(owner.id, { scenes: (owner.scenes ?? []).map((s) => s.id === sceneId ? { ...s, synopsis: p.note!.trim() } : s) })
        }
      }
      return { ...p, sceneId, scriptId: owner?.id, pushedText: undefined, pushedNote: undefined }
    }))
  }, [project?.id, episodeScripts, updateScript])

  // T-355: ядро авто-синка — приводит порядок связанных сцен скрипта к плану.
  // Возвращает снапшот «до» для undo или null, если менять нечего.
  const applyPlanSceneOrder = useCallback((episode: number | null, planOrderSceneIds: string[]): { id: string; content?: string; scenes?: Scene[] } | null => {
    if (!project) return null
    const isSerial = project.type === 'serial'
    const script = episode != null && isSerial
      ? useScriptStore.getState().scripts.find((s) => s.projectId === project.id && s.episodeNumber === episode)
      : useScriptStore.getState().scripts.find((s) => s.projectId === project.id && s.episodeNumber == null)
        ?? useScriptStore.getState().scripts.find((s) => s.projectId === project.id)
    if (!script?.content) return null
    const reordered = reorderScenesByPlan(script.content, planOrderSceneIds)
    if (!reordered || reordered === script.content) return null
    // шапки хранят номер текстом — после перестановки перенумеровываем,
    // scenes[] приводим к новому порядку (номер + order)
    const patched = renumberHeaders(reordered, script.episodeNumber ?? 1, isSerial)
    const ids = orderedSceneIds(patched)
    const byId = new Map((script.scenes ?? []).map((s) => [s.id, s]))
    const ordered = ids.map((id) => byId.get(id)).filter((s): s is Scene => !!s)
    const rest = (script.scenes ?? []).filter((s) => !ids.includes(s.id))
    const snap = { id: script.id, content: script.content, scenes: script.scenes }
    updateScript(script.id, { content: patched, scenes: renumberScenesArr([...ordered, ...rest], script.episodeNumber ?? 1, isSerial) })
    if (script.id === currentScript?.id && editorInstance) setEditorContentNoHistory(editorInstance, patched)
    return snap
  }, [project, currentScript?.id, editorInstance, updateScript])

  // T-355: «план = источник порядка» — если в development изменился порядок
  // связанных сцен плана, переставляем блоки сцен в HTML сценария авто-синхронно.
  const syncPlanSceneOrder = useCallback((oldDev: ProjectDevelopment | undefined, newDev: ProjectDevelopment) => {
    if (!project || !oldDev) return
    const isSerial = project.type === 'serial'
    const orderOf = (plan?: DevPlannedScene[]) => (plan ?? []).filter((p) => p.sceneId).map((p) => p.sceneId!)
    const plans: Array<{ episode: number | null; oldOrder: string[]; newOrder: string[] }> = isSerial
      ? (newDev.episodes ?? []).map((e) => ({
          episode: e.number,
          oldOrder: orderOf(oldDev?.episodes?.find((x) => x.number === e.number)?.scenePlan),
          newOrder: orderOf(e.scenePlan),
        }))
      : [{ episode: null, oldOrder: orderOf(oldDev?.scenePlan), newOrder: orderOf(newDev.scenePlan) }]
    const snaps: Array<{ id: string; content?: string; scenes?: Scene[] }> = []
    for (const { episode, oldOrder, newOrder } of plans) {
      // дешёвый отсев: порядок связей не менялся — HTML не трогаем
      if (newOrder.length < 2 || oldOrder.join('|') === newOrder.join('|')) continue
      const snap = applyPlanSceneOrder(episode, newOrder)
      if (snap) snaps.push(snap)
    }
    // T-355/P0: undo — один merge-слепок (development «до» + затронутые скрипты)
    if (snaps.length) {
      pushUndo({ kind: 'merge', development: oldDev, scripts: snaps })
    }
  }, [project, applyPlanSceneOrder, pushUndo])

  // T-355/P1: ручная синхронизация — сцены в сценарии переставлены мимо плана,
  // возвращаем порядок плана по кнопке из списка.
  const handleApplyPlanOrder = useCallback((episode: number | null) => {
    const ctx = getPlanContext(project?.id, episode)
    if (!ctx) return
    const order = ctx.plan.filter((p) => p.sceneId).map((p) => p.sceneId!)
    if (order.length < 2) return
    const snap = applyPlanSceneOrder(episode, order)
    if (snap) pushUndo({ kind: 'merge', development: project?.development, scripts: [snap] })
    showToast('Порядок сцен приведён к плану', 'success')
  }, [project?.id, project?.development, applyPlanSceneOrder, pushUndo, showToast])

  // T-354: данные панели «План» в редакторе — серия из development.episodes,
  // фильм — development.scenePlan. Статусы совпадают с DevelopmentView.
  const planDock = useMemo(() => {
    const dev = project?.development
    if (!dev) return null
    const isSerial = project?.type === 'serial'
    // T-358/P1: док читает рабочий план (saved + черновик) — иначе правки
    // из Поэпизодника были бы невидимы в доке и промптах до «Сохранить»
    const items = isSerial
      ? dev.episodeDrafts?.[currentSeries]?.scenePlan
          ?? dev.episodes?.find((e) => e.number === currentSeries)?.scenePlan ?? []
      : dev.scenePlan ?? []
    if (!items.length) return null
    const epScenes = isSerial ? allScenes.filter((s) => s._episode === currentSeries) : allScenes
    return { isSerial, epNum: isSerial ? currentSeries : null, items, epScenes }
  }, [project?.development, project?.type, currentSeries, allScenes])

  // T-355: action-тексты сцен эпизода дока — детект «сцена переписана после пуша»
  const planDockActionTexts = useMemo(() => {
    if (!planDock) return new Map<string, string>()
    const html = planDock.epNum != null ? contentByEp[planDock.epNum] : currentScript?.content
    return html ? sceneActionTexts(html) : new Map<string, string>()
  }, [planDock, contentByEp, currentScript?.content])

  // T-355/P2: sceneId → промпт плана для строки-подсказки внутри сцены
  const showPlanPrompts = useUiStore((s) => s.showPlanPrompts)
  const planPrompts = useMemo(() => {
    if (!planDock || !showPlanPrompts) return undefined
    const m: Record<string, { text: string; note?: string; beats?: string[]; changed?: boolean }> = {}
    for (const p of planDock.items) {
      if ((p.kind ?? 'scene') !== 'scene' || !p.sceneId || !p.text.trim()) continue
      m[p.sceneId] = {
        text: p.text,
        note: p.note,
        beats: p.beats,
        changed: p.pushedText != null && (p.text !== p.pushedText || (p.note ?? '') !== (p.pushedNote ?? '')),
      }
    }
    return Object.keys(m).length ? m : undefined
  }, [planDock, showPlanPrompts])

  // T-355/P2: клик по промпту «ПЛАН: …» внутри сцены → док-панель с раскрытым пунктом
  useEffect(() => {
    const onOpen = (e: Event) => {
      const sceneId = (e as CustomEvent<{ sceneId?: string }>).detail?.sceneId
      if (!sceneId || !planDock) return
      const item = planDock.items.find((p) => p.sceneId === sceneId)
      setPlanDockOpen(true)
      setPlanDockExpanded(item?.id ?? null)
    }
    window.addEventListener('plan-prompt:open', onOpen)
    return () => window.removeEventListener('plan-prompt:open', onOpen)
  }, [planDock, showPlanPrompts])

  // T-355: точечная правка пункта плана из док-панели (без полного onDevelopmentChange)
  const patchPlanItem = useCallback((episode: number | null, itemId: string, patch: Partial<DevPlannedScene>) => {
    const ctx = getPlanContext(project?.id, episode)
    if (!ctx) return
    ctx.setPlan(ctx.plan.map((p) => (p.id === itemId ? { ...p, ...patch } : p)))
  }, [project?.id])

  // Переименование объекта библии через ПКМ: имя меняется в тексте всех серий
  // и полях сцен — как merge, но объект сохраняет id и метаданные.
  const handleRenameDevItem = useCallback(async (kind: 'chars' | 'locs', id: string, rawName: string) => {
    if (!project) return
    const dev = project.development ?? { characters: [], locations: [], synopsis: {} }
    const name = rawName.trim().toUpperCase()
    const item = (kind === 'chars' ? dev.characters : dev.locations).find((x) => x.id === id)
    if (!item || !name || item.name === name) return
    const oldName = item.name

    // T-325: операции патчат content всех серий — догружаем заранее,
    // иначе undefined → '' затирал бы реальный текст
    const eps = await ensureProjectContents()

    pushUndo({
      kind: 'merge',
      development: dev,
      scripts: eps.map((ep) => ({ id: ep.id, content: ep.content, scenes: ep.scenes })),
    })

    const re = nameBoundaryRegex(oldName)
    const dot = name.indexOf('.')
    const newLoc = dot > 0 ? name.slice(0, dot) : name
    const newSub = dot > 0 ? name.slice(dot + 1) : undefined
    const oldNorm = norm(oldName)
    let replaced = 0

    eps.forEach((ep) => {
      const patched = (ep.content || '').replace(re, () => { replaced++; return name })
      const scenesPatch = (ep.scenes ?? []).map((sc) => {
        if (kind === 'chars') {
          const hit = sc.cast?.includes(oldName) || sc.dialogCharacters?.includes(oldName)
          return hit
            ? { ...sc,
                cast: (sc.cast ?? []).map((n) => (n === oldName ? name : n)),
                dialogCharacters: (sc.dialogCharacters ?? []).map((n) => (n === oldName ? name : n)) }
            : sc
        }
        if (sc.location && norm(sc.location) === oldNorm) {
          return { ...sc, location: newLoc, sublocation: newSub ?? sc.sublocation }
        }
        if (sc.location && sc.sublocation && norm(`${sc.location}.${sc.sublocation}`) === oldNorm) {
          return { ...sc, location: newLoc, sublocation: newSub }
        }
        return sc
      })
      const scenesChanged = scenesPatch.some((s, i) => s !== (ep.scenes ?? [])[i])
      if (patched !== (ep.content || '') || scenesChanged) {
        updateScript(ep.id, {
          ...(patched !== (ep.content || '') ? { content: patched } : {}),
          ...(scenesChanged ? { scenes: scenesPatch } : {}),
        })
        if (ep.id === currentScript?.id && editorInstance && patched !== (ep.content || '')) {
          setEditorContentNoHistory(editorInstance, patched)
        }
      }
    })

    useNormalizedProjectStore.getState().updateProject(project.id, {
      development: kind === 'chars'
        ? { ...dev, characters: dev.characters.map((c) => (c.id === id ? { ...c, name } : c)) }
        : { ...dev, locations: dev.locations.map((l) => (l.id === id ? { ...l, name } : l)) },
    })
    showToast(`«${oldName}» → «${name}» · замен в тексте: ${replaced}`, 'success')
  }, [project, ensureProjectContents, currentScript?.id, editorInstance, updateScript, pushUndo, showToast])

  // Удаление персонажа: имя убирается из составов сцен в тексте всех серий
  // и метаданных сцен — иначе авто-синк библии «воскресит» карточку.
  // removeDialogues=true — стираются и реплики (character + remark/dialog).
  const handleDeleteCharacter = useCallback(async (id: string, removeDialogues: boolean) => {
    if (!project) return
    const dev = project.development ?? { characters: [], locations: [], synopsis: {} }
    const char = dev.characters.find((c) => c.id === id)
    if (!char) return

    // T-325: операции патчат content всех серий — догружаем заранее,
    // иначе undefined → '' затирал бы реальный текст
    const eps = await ensureProjectContents()

    pushUndo({
      kind: 'merge',
      development: dev,
      scripts: eps.map((ep) => ({ id: ep.id, content: ep.content, scenes: ep.scenes })),
    })

    const r = deleteCharacterEverywhere({
      characters: dev.characters, folders: dev.folders, id,
      scenes: allScenes,
      contents: eps.map((ep) => ep.content || ''),
      removeDialogues,
    })

    eps.forEach((ep, i) => {
      const patched = r.contentsPatched[i]
      const scenesPatch = (ep.scenes ?? []).map((sc) => {
        const p = r.sceneCastPatches.get(sc.id)
        return p ? { ...sc, cast: p.cast, dialogCharacters: p.dialogCharacters } : sc
      })
      const scenesChanged = scenesPatch.some((s, idx) => s !== (ep.scenes ?? [])[idx])
      if (patched !== (ep.content || '') || scenesChanged) {
        updateScript(ep.id, {
          ...(patched !== (ep.content || '') ? { content: patched } : {}),
          ...(scenesChanged ? { scenes: scenesPatch } : {}),
        })
        if (ep.id === currentScript?.id && editorInstance && patched !== (ep.content || '')) {
          setEditorContentNoHistory(editorInstance, patched)
        }
      }
    })

    useNormalizedProjectStore.getState().updateProject(project.id, {
      development: {
        ...dev, characters: r.characters, folders: r.folders,
        // T-363: ребра удалённого персонажа и его узел на карте исчезают вместе с ним
        relations: remapRelations(dev.relations, { [id]: null }),
        relMapPos: remapRelPos(dev.relMapPos, { [id]: null }),
        ...(remapPlanTags(dev, { [id]: null }) ?? {}),
      },
    })
    showToast(
      `«${char.name}» удалён · сцен затронуто: ${r.touchedScenes}${r.removedReplicas ? ` · реплик стёрто: ${r.removedReplicas}` : ''}`,
      'success',
    )
  }, [project, ensureProjectContents, allScenes, currentScript?.id, editorInstance, updateScript, pushUndo, showToast])

  // Удаление локации: название убирается из шапок сцен в тексте всех серий
  // («ИНТ. ДОМ — ДЕНЬ» → «ИНТ. — ДЕНЬ») и полей сцен — авто-синк не вернёт её.
  const handleDeleteLocation = useCallback(async (id: string) => {
    if (!project) return
    const dev = project.development ?? { characters: [], locations: [], synopsis: {} }
    const loc = dev.locations.find((l) => l.id === id)
    if (!loc) return

    // T-325: операции патчат content всех серий — догружаем заранее,
    // иначе undefined → '' затирал бы реальный текст
    const eps = await ensureProjectContents()

    pushUndo({
      kind: 'merge',
      development: dev,
      scripts: eps.map((ep) => ({ id: ep.id, content: ep.content, scenes: ep.scenes })),
    })

    const r = deleteLocationEverywhere({
      locations: dev.locations, folders: dev.folders, id,
      scenes: allScenes,
      contents: eps.map((ep) => ep.content || ''),
    })

    eps.forEach((ep, i) => {
      const patched = r.contentsPatched[i]
      const scenesPatch = (ep.scenes ?? []).map((sc) => {
        const p = r.sceneLocPatches.get(sc.id)
        return p ? { ...sc, location: p.location, sublocation: p.sublocation } : sc
      })
      const scenesChanged = scenesPatch.some((s, idx) => s !== (ep.scenes ?? [])[idx])
      if (patched !== (ep.content || '') || scenesChanged) {
        updateScript(ep.id, {
          ...(patched !== (ep.content || '') ? { content: patched } : {}),
          ...(scenesChanged ? { scenes: scenesPatch } : {}),
        })
        if (ep.id === currentScript?.id && editorInstance && patched !== (ep.content || '')) {
          setEditorContentNoHistory(editorInstance, patched)
        }
      }
    })

    useNormalizedProjectStore.getState().updateProject(project.id, {
      development: { ...dev, locations: r.locations, folders: r.folders, ...(remapPlanTags(dev, {}, { [id]: null }) ?? {}) },
    })
    showToast(`«${loc.name}» удалена · шапок исправлено: ${r.headersPatched}`, 'success')
  }, [project, ensureProjectContents, allScenes, currentScript?.id, editorInstance, updateScript, pushUndo, showToast])

  // Группы карточек по сериям (фаза 5)
  // На одну серию может быть несколько скриптов (версии) — объединяем группы,
  // иначе Object.fromEntries затирает группы более поздними пустыми скриптами
  const sceneGroupsByEp = useMemo(() => {
    const out: Record<number, import('../../types/scene').SceneGroup[]> = {}
    episodeScripts.forEach((ep) => {
      const n = ep.episodeNumber ?? 1
      out[n] = [...(out[n] || []), ...(ep.sceneGroups || [])]
    })
    return out
  }, [episodeScripts])
  const handleGroupsChange = useCallback((episode: number, groups: import('../../types/scene').SceneGroup[]) => {
    // Владелец — скрипт серии, которому принадлежат сцены группы (не первый по номеру!)
    const allIds = new Set(groups.flatMap((g) => g.sceneIds))
    const owner = episodeScripts.find((ep) =>
      (ep.episodeNumber ?? 1) === episode && (ep.scenes || []).some((sc) => allIds.has(sc.id)),
    ) || episodeScripts.find((ep) => (ep.episodeNumber ?? 1) === episode)
    if (owner) { pushUndo({ kind: 'meta', scriptId: owner.id, patch: { sceneGroups: owner.sceneGroups } }); updateScript(owner.id, { sceneGroups: groups }) }
  }, [episodeScripts, updateScript, pushUndo])

  // Связи между сценами (фаза 6) — плоский список, может пересекать серии.
  // Мержим со всех версий скриптов с дедупликацией по id (как группы).
  const sceneLinks = useMemo(() => {
    const seen = new Set<string>()
    return episodeScripts.flatMap((ep) => ep.sceneLinks || []).filter((l) => {
      if (seen.has(l.id)) return false
      seen.add(l.id); return true
    })
  }, [episodeScripts])
  const handleLinksChange = useCallback((links: import('../../types/scene').SceneLink[]) => {
    // Владелец — скрипт, содержащий сцены-связи; иначе первый
    const ids = new Set(links.flatMap((l) => [l.from, l.to]))
    const owner = episodeScripts.find((ep) => (ep.scenes || []).some((sc) => ids.has(sc.id)))
      || episodeScripts[0]
    if (owner) { pushUndo({ kind: 'meta', scriptId: owner.id, patch: { sceneLinks: owner.sceneLinks } }); updateScript(owner.id, { sceneLinks: links }) }
  }, [episodeScripts, updateScript, pushUndo])

  // T-99: модалка отдаёт ФРАГМЕНТ сцены (getHTML мини-редактора).
  // Открытая серия — транзакция splice по UUID в живой документ (undo/курсор живы);
  // закрытая — строковая хирургия в контенте стора.
  const handleSaveScene = useCallback(async (sceneHtml: string) => {
    if (!editSceneOwner || !editScene) { console.warn('[sceneSave] владелец сцены не найден — не сохранено'); return }
    if (editSceneOwner.id === currentScript?.id && editorInstance
        && replaceSceneInEditor(editorInstance, editScene.id, sceneHtml, editScene.number)) {
      return // пересчёт сцен и content пойдёт через onUpdate редактора
    }
    // T-325: контент серии мог быть ещё не загружен (ленивая загрузка) —
    // splice по '' уничтожил бы весь сценарий
    await useScriptStore.getState().ensureContentLoaded(editSceneOwner.id)
    const fresh = useScriptStore.getState().scripts.find((s) => s.id === editSceneOwner.id)
    if (!fresh || fresh.content === undefined) {
      showToast('Не удалось загрузить сценарий — сохранение отменено', 'error')
      return
    }
    const idx = (fresh.scenes ?? []).findIndex((s) => s.id === editScene.id)
    const newContent = spliceSceneHtml(fresh.content, editScene.number, Math.max(0, idx), sceneHtml, editScene.id)
    updateScript(editSceneOwner.id, { content: newContent })
    if (editSceneOwner.id === currentScript?.id && editorInstance) {
      editorInstance.commands.setContent(newContent)
    }
  }, [editSceneOwner, editScene, currentScript?.id, editorInstance, updateScript, showToast])

  const handleContentChange = useCallback((html: string) => {
    if (currentScript?.id) {
      updateScript(currentScript.id, { content: html })
      triggerAutoSave()
    }
  }, [currentScript?.id, updateScript, triggerAutoSave])

  // Применение авто-исправления из панели валидации: заменяем текст ноды блока
  const handleApplyIssueFix = useCallback((issue: ValidationIssue, suggestion?: string) => {
    const fix = suggestion ?? issue.suggestion
    if (!editorInstance || !fix) return
    const targetIdx = (issue.lineNumber ?? 0) - 1
    const want = issue.content?.trim()
    let target: { from: number; to: number; text: string } | null = null

    // T-326: lineNumber считается по блокам с data-type (extractBlocksFromHtml),
    // а doc.forEach отдаёт ВСЕ top-level ноды, включая обычные <p>-параграфы —
    // поэтому индексируем только scene-* ноды, иначе фикс улетает в чужой блок
    const DATA_TYPE_NODES = new Set([
      'sceneHeader', 'sceneCast', 'sceneAction', 'sceneCharacter',
      'sceneDialog', 'sceneParenthetical', 'sceneTransition',
    ])
    // Собираем кандидатов в массив — присваивания внутри forEach-колбэков
    // TS не отслеживает и сужает target к null → never
    const candidates: { from: number; to: number; text: string }[] = []
    editorInstance.state.doc.forEach((node, offset) => {
      if (!DATA_TYPE_NODES.has(node.type.name)) return
      candidates.push({
        from: offset + 1,
        to: offset + node.nodeSize - 1,
        text: (node.textContent || '').trim(),
      })
    })
    if (targetIdx >= 0 && targetIdx < candidates.length) {
      target = candidates[targetIdx]
    }
    // Страховка по тексту — только если индексный кандидат отсутствует
    // или его текст не совпал с issue.content; первый матч, не последний
    if (want && (!target || target.text !== want)) {
      target = candidates.find((c) => c.text === want) ?? null
    }
    if (!target) return
    const textNode = editorInstance.schema.text(fix)
    editorInstance
      .chain()
      .focus()
      .insertContentAt({ from: target.from, to: Math.max(target.to, target.from) }, textNode)
      .run()
  }, [editorInstance])

  // T-227 Ч4: диалоги сценарных дней — конфликт переноса и пересчёт
  const [moveConflict, setMoveConflict] = useState<null | {
    scene: Scene; fromIndex: number; toIndex: number; analysis: MoveAnalysis
  }>(null)
  const [renumberPlan, setRenumberPlan] = useState<RenumberRow[] | null>(null)

  /** Переписывает слот «режим день» в шапке сцены в живом документе (по sceneId). */
  const applyDayRewrite = useCallback((sceneId: string, mode: string, day: number) => {
    if (!editorInstance) return
    const pos = posOfSceneId(editorInstance.state.doc, sceneId)
    if (pos == null) return
    const node = editorInstance.state.doc.nodeAt(pos)
    if (!node) return
    const textNode = editorInstance.schema.text(rewriteHeaderDay(node.textContent, mode, day))
    editorInstance.chain().focus()
      .insertContentAt({ from: pos + 1, to: pos + node.nodeSize - 1 }, textNode)
      .run()
  }, [editorInstance])

  /** Перестановка сцены с проверкой сценарного дня: конфликт → диалог с рекомендацией. */
  const requestSceneReorder = useCallback((fromIndex: number, toIndex: number) => {
    // T-275: в режиме «Все серии» индексы навигатора не совпадают с scenes — стоп
    if (viewAllSeries) return
    const sc = scenes[fromIndex]
    if (!sc || !storyDaysEnabled(project) || sc.storyDay?.kind !== 'normal' || sc.storyDay.value == null) {
      handleSceneReorder(fromIndex, toIndex)
      return
    }
    // Соседи по месту вставки — ближайшие сцены с обычным днём (спец/УДАЛЕНА не границы).
    // toIndex — индекс в массиве БЕЗ перетаскиваемой сцены (как splice в
    // handleSceneReorder): omitted-сцены сохраняем для выравнивания позиций
    // и отсекаем только при поиске соседей — иначе под omitted
    // смотрел не на тех соседей.
    const rest = scenes.filter((s) => s.id !== sc.id)
    const isOrd = (s: Scene) => !s.isOmitted && s.storyDay?.kind === 'normal' && s.storyDay.value != null
    const prev = [...rest.slice(0, toIndex)].reverse().find(isOrd) ?? null
    const next = rest.slice(toIndex).find(isOrd) ?? null
    const analysis = analyzeSceneMove(sc, prev, next)
    if (analysis.fits) handleSceneReorder(fromIndex, toIndex)
    else setMoveConflict({ scene: sc, fromIndex, toIndex, analysis })
  }, [scenes, project, handleSceneReorder, viewAllSeries])

  /** Пересчёт дней: применяет план — переписывает токены дня в шапках текущей серии. */
  const applyRenumber = useCallback(() => {
    if (!renumberPlan) return
    for (const r of renumberPlan) {
      if (r.to == null || r.missing) continue
      const sc = scenes.find((s) => s.id === r.sceneId)
      if (sc?.mode) applyDayRewrite(r.sceneId, sc.mode, r.to)
    }
    setRenumberPlan(null)
  }, [renumberPlan, scenes, applyDayRewrite])

  // Сохранение отредактированного текста сцены из модала карточек (встроенный редактор)
  const handleSaveSceneHtml = useCallback(async (sc: Scene, html: string) => {
    const owner = episodeScripts.find((ep) => ep.scenes?.some((s) => s.id === sc.id))
    if (!owner) return
    // T-99: открытая серия — транзакция по UUID в живой документ, не setContent
    if (owner.id === currentScript?.id && editorInstance
        && replaceSceneInEditor(editorInstance, sc.id, html, sc.number)) {
      return
    }
    // T-325: контент мог быть не загружен — splice по '' затирал бы серию
    await useScriptStore.getState().ensureContentLoaded(owner.id)
    const fresh = useScriptStore.getState().scripts.find((s) => s.id === owner.id)
    if (!fresh || fresh.content === undefined) {
      showToast('Не удалось загрузить сценарий — сохранение отменено', 'error')
      return
    }
    const idx = (fresh.scenes ?? []).findIndex((s) => s.id === sc.id)
    const newContent = spliceSceneHtml(fresh.content, sc.number, Math.max(0, idx), html, sc.id)
    updateScript(owner.id, { content: newContent })
    if (owner.id === currentScript?.id && editorInstance) editorInstance.commands.setContent(newContent)
  }, [episodeScripts, currentScript?.id, editorInstance, updateScript, showToast])

  // «Пропустить» проблему валидации — сохраняется в сценарии.
  // flushWrites сразу: dismiss — редкое точечное действие, ждать debounce 400мс
  // незачем, а при закрытии вкладки «сразу после клика» запись могла не успеть.
  const handleDismissIssue = useCallback((issueId: string) => {
    if (!currentScript?.id) return
    const cur = currentScript.dismissedIssues || []
    if (cur.includes(issueId)) return
    updateScript(currentScript.id, { dismissedIssues: [...cur, issueId] })
    void flushWrites('kinoplan-scripts')
  }, [currentScript?.id, currentScript?.dismissedIssues, updateScript])

  // Массовый «пропустить» для группы одинаковых ошибок валидации
  const handleDismissIssues = useCallback((issueIds: string[]) => {
    if (!currentScript?.id || issueIds.length === 0) return
    const cur = new Set(currentScript.dismissedIssues || [])
    issueIds.forEach((id) => cur.add(id))
    updateScript(currentScript.id, { dismissedIssues: [...cur] })
    void flushWrites('kinoplan-scripts')
  }, [currentScript?.id, currentScript?.dismissedIssues, updateScript])

  // Глобальные горячие клавиши — диспетчер по реестру (src/hotkeys/registry.ts)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => runHotkeyDispatch(e, {
      'script.save':          { run: handleSave },
      'script.search':        { run: () => search.open(false) },
      'script.replace':       { run: () => search.open(true) },
      'script.help':          { run: () => setShowHelpModal(true) },
      'script.exit-focus':    { when: () => focusMode.isFocused && !search.isOpen, run: focusMode.exit },
      'script.exit-dialogue': { when: () => dialogueMode.isActive && !search.isOpen && !focusMode.isFocused, run: dialogueMode.exit },
    })
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleSave, search.open, search.isOpen, focusMode.isFocused, focusMode.exit, dialogueMode.isActive, dialogueMode.exit])

  const blocks = useMemo(() => {
    return extractBlocksFromHtml(currentScript?.content || '')
  }, [currentScript?.content])

  const defaultTitlePage = useMemo<TitlePage>(() => ({
    title: project?.name || currentScript?.title || '',
    writtenBy: '',
    basedOn: '',
    director: '',
    company: '',
    email: '',
    phone: '',
    address: '',
    draftNumber: '1',
    date: localISODate(),
    print: true,
  }), [project?.name, currentScript?.title])

  const handleTitlePageChange = useCallback((titlePage: TitlePage) => {
    if (currentScript?.id) {
      updateScript(currentScript.id, { titlePage })
    }
  }, [currentScript?.id, updateScript])

  const { bg, sidebarBg, border, textPrimary, textSecondary } = colors

  // Стабильный объект colors для memo-компонентов (ScriptHeader, ScriptStatusBar)
  const headerColors = useMemo(() => ({ sidebarBg, border, textPrimary, textSecondary }), [sidebarBg, border, textPrimary, textSecondary])

  // Стабильные колбэки для ScriptHeader
  const handleBack = useCallback(() => setView('empty'), [])
  const handleOpenSettings = useCallback(() => setShowTimingSettingsModal(true), [])
  const handleHelp = useCallback(() => setShowHelpModal(true), [])
  const handleOpenFormat = useCallback(() => {
    const text = formatEditorRef.current?.() || ''
    setFormatRawText(text)
    setShowAutoFormatModal(true)
  }, [formatEditorRef])
  const handleToggleAutoFix = useCallback(() => setEnableAutoFix(prev => !prev), [])
  const handleToggleRightPanel = useCallback(() => setRightPanelOpen(prev => !prev), [])
  const handleOpenSearch = useCallback(() => search.open(false), [search.open])

  // Стабильный массив сцен для SceneNavigator (без нового массива каждый рендер)
  const navigatorScenes = useMemo(() => (viewAllSeries ? allScenes : scenes).map(s => ({
    id: s.id,
    number: s.number,
    type: s.type,
    location: s.location,
    sublocation: s.sublocation,
    time: s.time,
    mode: s.mode,
    storyDay: s.storyDay,
    pages: s.pages || 0,
    charCount: s.charCount,
    cast: s.cast,
    draftStatus: s.draftStatus,
    synopsis: s.synopsis,
    autoSynopsis: s.autoSynopsis,
    isBookmarked: s.isBookmarked,
    bookmarkLabel: s.bookmarkLabel,
    colorTag: s.colorTag,
    isOmitted: s.isOmitted,
    status: s.status,
  })), [viewAllSeries, allScenes, scenes])

  const scriptCharacters = useMemo(() => currentScript?.characters || [], [currentScript?.characters])

  // Блоки всех серий — парсим из сохранённого HTML каждого скрипта (data-type у блоков).
  // Нужно статистике и разбивке: id/sceneId несут идентичность сцены-владельца,
  // у каждой серии свой документ
  const allBlocks = useMemo(() => {
    const out: FormatBlock[] = []
    for (const ep of episodeScripts) {
      out.push(...episodeBlocksFor(ep))
    }
    return out
  }, [episodeScripts])

  // SmartType: подсказки по всем сериям проекта — персонаж/локация из С1
  // должна подсказываться и в С2 (иначе в каждой серии словарь пустой)
  const smartTypeCharacters = useMemo(() => {
    const set = new Set<string>()
    episodeScripts.forEach((ep) => {
      ep.characters?.forEach((c) => c.name && set.add(c.name.toUpperCase().trim()))
      ep.scenes?.forEach((sc) => (sc.cast || []).forEach((n) => {
        const k = n.toUpperCase().trim()
        if (k) set.add(k)
      }))
    })
    return [...set]
  }, [episodeScripts])
  const smartTypeLocations = useMemo(() => {
    const set = new Set<string>()
    episodeScripts.forEach((ep) => ep.scenes?.forEach((sc) => {
      const loc = (sc.location || '').trim()
      if (!loc) return
      set.add(loc) // базовая локация — всегда, чтобы предлагать подлокации
      const sub = (sc.sublocation || '').trim()
      if (sub) set.add(`${loc}.${sub}`)
    }))
    return [...set]
  }, [episodeScripts])

  // T-31: импорт сценария из .docx (mammoth → parseScreenplayText → blocksToHtml)
  const handleImportDocx = useCallback(async () => {
    if (!project) return
    try {
      const { name, buffer } = await browserFS.uploadFileBinary('.docx')
      // T-111: accept в диалоге — лишь подсказка, формат проверяем явно
      if (!/\.docx$/i.test(name)) {
        showToast('Это не файл Word. Выберите документ .docx', 'error')
        return
      }
      const { html, blockCount } = await docxToScreenplayHtml(buffer)
      if (blockCount === 0) {
        showToast('Файл открылся, но текста сценария в нём нет', 'error')
        return
      }
      const newScript = {
        id: crypto.randomUUID(),
        projectId: project.id,
        title: name.replace(/\.docx$/i, ''),
        version: 'Импорт DOCX',
        format: 'russian' as const,
        scenes: [],
        characters: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        timingSystem: 'page' as const,
        genreCoefficient: 1.0,
        fontFamily: 'Courier New',
        fontSize: 12,
        autoExtractCharacters: true,
      }
      const store = useScriptStore.getState()
      store.addScript(newScript)
      saveScriptContent(newScript.id, html)
      store.setCurrentScript(newScript.id)
      showToast(`Сценарий импортирован: ${name} (${blockCount} блоков)`, 'success')
    } catch (e) {
      // T-326: отмена выбора файла — не ошибка
      if (e instanceof FileSelectionCancelled) return
      if (e instanceof DocxImportError) {
        showToast(e.kind === 'not-docx'
          ? 'Не удалось прочитать файл — это не .docx. Убедитесь, что выбран документ Word'
          : 'Файл повреждён и не читается. Попробуйте пересохранить его в Word', 'error')
        return
      }
      showToast('Не удалось импортировать DOCX-файл', 'error')
    }
  }, [project, showToast])

  if (view === 'empty') {
    return (
      <>
        <ScriptEmptyState
          isDark={isDark}
          projectName={project?.name}
          colors={colors}
          onImportClick={handleImportDocx}
          onCreateClick={() => navigate(`/project/${project?.id}/script/create`)}
        />
        {showHelpModal && (
          <HelpModal
            pageId={helpRequest?.pageId ?? 'text'}
            anchor={helpRequest?.anchor}
            isDark={isDark}
            onClose={() => { setShowHelpModal(false); setHelpRequest(null) }}
          />
        )}
      </>
    )
  }

  return (
    <div className="flex-1 flex overflow-hidden" style={{ background: bg }}>
      {focusMode.isFocused && (
        <FocusModeOverlay
          scriptTitle={currentScript?.title}
          isDark={isDark}
          onExit={focusMode.exit}
        />
      )}
      {/* Центральная область: редактор */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {!focusMode.isFocused && <ScriptHeader
          isDark={isDark}
          colors={headerColors}
          selectedScene={activeTab === 'text' ? selectedScene : null}
          currentScript={currentScript}
          isSaving={isSaving}
          enableAutoFix={enableAutoFix}
          rightPanelOpen={rightPanelOpen}
          formatLocked={formatLocked}
          onBack={handleBack}
          onSave={handleSave}
          onOpenSettings={handleOpenSettings}
          onHelp={handleHelp}
          onToggleAutoFix={handleToggleAutoFix}
          onToggleRightPanel={activeTab === 'text' ? handleToggleRightPanel : undefined}
          onToggleFormatLock={toggleFormatLock}
          onOpenSearch={handleOpenSearch}
          isFocusMode={focusMode.isFocused}
          onToggleFocusMode={focusMode.toggle}
          isSplitScreen={splitScreen.isActive}
          onToggleSplitScreen={splitScreen.toggle}
          dialogueActiveCharacter={dialogueMode.activeCharacter}
          onToggleDialoguePicker={dialogueMode.togglePicker}
          onFormat={handleOpenFormat}
          onExport={currentScript ? () => setShowExportModal(true) : undefined}
          onStartTour={isDemoProject ? () => setTourState('replay') : undefined}
          onExitDemo={isDemoProject ? handleExitDemo : undefined}
        />}

        {/* Dialogue Character Picker — dropdown под шапкой */}
        {dialogueMode.pickerOpen && (
          <div style={{ position: 'relative', zIndex: 9000 }}>
            <DialogueCharacterPicker
              characters={dialogueMode.characters}
              activeCharacter={dialogueMode.activeCharacter}
              isDark={isDark}
              onSelect={dialogueMode.selectCharacter}
              onClose={() => dialogueMode.setPickerOpen(false)}
              povMode={dialogueMode.povMode}
              onTogglePovMode={dialogueMode.togglePovMode}
            />
          </div>
        )}

        {/* Панель поиска */}
        {search.isOpen && (
          <SearchBar
            isDark={isDark}
            query={search.query}
            setQuery={search.setQuery}
            filter={search.filter}
            setFilter={search.setFilter}
            matches={search.matches}
            currentIndex={search.currentIndex}
            isReplaceOpen={search.isReplaceOpen}
            replaceText={search.replaceText}
            setReplaceText={search.setReplaceText}
            onSearch={search.search}
            onNext={search.goNext}
            onPrev={search.goPrev}
            onClose={search.close}
            onReplaceCurrent={search.replaceCurrent}
            onReplaceAll={search.replaceAll}
            onToggleReplace={() => search.open(!search.isReplaceOpen)}
          />
        )}

        <ScriptTabs
          isDark={isDark}
          border={border}
          activeTab={activeTab}
          onTabChange={setActiveTab}
        />

        {/* Область контента по вкладкам */}
        {activeTab === 'title' ? (
          <TitlePageEditor
            isDark={isDark}
            data={currentScript?.titlePage || defaultTitlePage}
            onChange={handleTitlePageChange}
          />
        ) : activeTab === 'statistics' ? (
          <StatisticsView
            isDark={isDark}
            scenes={allScenes}
            blocks={allBlocks}
            precisePages={scriptStats?.precisePages ?? scriptStats?.pages ?? 0}
            onSceneClick={handleSceneClickRouted}
            isSerial={project?.type === 'serial'}
            episodesCount={project?.episodesCount || 8}
            episodeDuration={project?.episodeDuration}
          />
        ) : activeTab === 'cards' ? (
          <CardsView
            isDark={isDark}
            scenes={allScenes}
            blocks={allBlocks}
            isSerial={project?.type === 'serial'}
            episodesCount={project?.episodesCount || 8}
            onSceneClick={(id) => {
              handleSceneClickRouted(id)
              setActiveTab('text')
            }}
            onUpdateScene={handleUpdateScene}
            onOpenSceneEditor={setEditScene}
            onMoveScenes={handleMoveScenes}
            actMarkers={actMarkersByEp}
            onMarkerSet={handleMarkerSet}
            groupsByEpisode={sceneGroupsByEp}
            onGroupsChange={handleGroupsChange}
            sceneLinks={sceneLinks}
            onLinksChange={handleLinksChange}
            onUndo={handleUndo}
            undoCount={undoCount}
            contentsByEpisode={contentByEp}
            scriptFormat={scriptFormat}
            onSaveSceneHtml={handleSaveSceneHtml}
            draftStatuses={project?.draftStatuses}
            onDraftStatusesChange={(list) => project && useNormalizedProjectStore.getState().updateProject(project.id, { draftStatuses: list })}
            onDeleteDraftStatus={handleDeleteDraftStatus}
          />
        ) : activeTab === 'development' ? (
          <DevelopmentView
            isDark={isDark}
            scenes={allScenes}
            isSerial={project?.type === 'serial'}
            episodesCount={project?.episodesCount || 8}
            targetMinutes={targetDuration}
            development={project?.development}
            onSceneClick={(id) => {
              handleSceneClickRouted(id)
              setActiveTab('text')
            }}
            contentsByEpisode={contentByEp}
            scriptFormat={scriptFormat}
            onSaveSceneHtml={handleSaveSceneHtml}
            onMergeCharacters={handleMergeCharacters}
            onMergeLocations={handleMergeLocations}
            onRenameCharacter={(id, name) => handleRenameDevItem('chars', id, name)}
            onRenameLocation={(id, name) => handleRenameDevItem('locs', id, name)}
            onDeleteCharacter={handleDeleteCharacter}
            onDeleteLocation={handleDeleteLocation}
            onDevelopmentChange={(devOrFn) => {
              if (project?.id) {
                // T-356: функциональный апдейт — патч накатывается на свежее
                // состояние стора, а не на устаревший project.development
                const cur = useNormalizedProjectStore.getState().projects[project.id]?.development
                  ?? { characters: [], locations: [], synopsis: {} } as ProjectDevelopment
                const dev = typeof devOrFn === 'function' ? devOrFn(cur) : devOrFn
                syncPlanSceneOrder(cur, dev)
                useNormalizedProjectStore.getState().updateProject(project.id, { development: dev })
              }
            }}
            onPushPlanScene={handlePushPlanScene}
            onUpdatePlanScene={handleUpdatePlanScene}
            onLinkPlanScene={handleLinkPlanScene}
            onPlanOrderSync={handleApplyPlanOrder}
            devFocus={devFocus}
          />
        ) : activeTab === 'breakdown' ? (
          <ScriptBreakdown
            isDark={isDark}
            scenes={allScenes}
            blocks={allBlocks}
            onUpdateScene={handleUpdateScene}
            onSendToDevelopment={handleSendToDevelopment}
          />
        ) : ['plan'].includes(activeTab) ? (
          <div className="flex-1 flex items-center justify-center" style={{ background: bg }}>
            <div className="text-center">
              <div className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center"
                style={{ background: isDark ? 'rgba(99,102,241,0.1)' : 'rgba(99,102,241,0.05)' }}>
                <Settings size={32} style={{ color: isDark ? '#818cf8' : '#6366f1' }} />
              </div>
              <p className="text-lg font-medium mb-2" style={{ color: textPrimary }}>
                В разработке
              </p>
              <p className="text-sm" style={{ color: textSecondary }}>
                Этот раздел появится в будущих обновлениях
              </p>
            </div>
          </div>
        ) : (
          <div className={`flex-1 flex overflow-hidden relative${focusMode.isFocused ? ' justify-center' : ''}`}>
            {!focusMode.isFocused && <SceneNavigator
              scenes={navigatorScenes}
              isDark={isDark}
              timingSystem={currentScript?.timingSystem || 'page'}
              genreCoefficient={currentScript?.genreCoefficient || 1.0}
              currentSeries={currentSeries}
              episodeDuration={targetDuration}
              isSerial={project?.type === 'serial'}
              episodesCount={project?.episodesCount || 8}
              onSeriesChange={setCurrentSeries}
              onSeriesDurationChange={setSeriesDuration}
              onSeriesPagesChange={setSeriesPages}
              totalPages={scriptStats.precisePages ?? scriptStats.pages}
              onSceneClick={handleSceneClickRouted}
              onSceneReorder={requestSceneReorder}
              activeSceneId={selectedScene?.id || ''}
              draftStatuses={project?.draftStatuses}
              onUpdateScene={handleUpdateScene}
              onSceneContextMenu={(sceneId, x, y) => setNavCtxMenu({ sceneId, x, y })}
              // T-325: в режиме «Все серии» маркеры одной серии нельзя
              // натягивать на объединённый список — act-разбивка отключается
              actMarkers={viewAllSeries ? undefined : actMarkersByEp[currentSeries]}
              reorderDisabled={viewAllSeries}
            />}

            {/* ─── Split Screen container ─── */}
            <div
              ref={splitScreen.isActive ? splitScreen.containerRef : undefined}
              data-tour="editor-area"
              className="flex-1 h-full flex overflow-hidden relative"
              style={focusMode.isFocused ? { maxWidth: 860, margin: '0 auto', width: '100%' } : undefined}
            >
              {/* Левая / единственная панель */}
              <div
                className="h-full overflow-hidden"
                style={splitScreen.isActive ? { width: `${splitScreen.leftWidthPct}%`, flexShrink: 0 } : { flex: 1 }}
                onClick={() => splitScreen.isActive && splitScreen.setActivePanel('left')}
              >
                {splitScreen.isActive && (
                  <div style={{
                    height: 3,
                    background: splitScreen.activePanel === 'left' ? '#818cf8' : 'transparent',
                    transition: 'background 0.15s',
                  }} />
                )}
                {currentScript && currentScript.content === undefined ? (
                  contentErrors[currentScript.id] ? (
                    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
                      <div style={{ color: '#f87171', fontSize: 14 }}>Не удалось загрузить сценарий: {contentErrors[currentScript.id]}</div>
                      <button className="hover:brightness-110 transition-all"
                        onClick={() => void useScriptStore.getState().ensureContentLoaded(currentScript.id)}
                        style={{ padding: '8px 16px', borderRadius: 8, background: '#818cf8', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 14 }}
                      >Повторить</button>
                    </div>
                  ) : (
                  <div style={{ padding: 24, color: '#64748b', fontSize: 14 }}>Загрузка сценария…</div>
                  )
                ) : (
                <ScriptEditorTiptap
                  key={currentScript?.id || 'no-script'}
                  format={scriptFormat}
                  projectType={project?.type || 'film'}
                  storyDays={storyDaysEnabled(project)}
                  projectId={project?.id}
                  currentSeries={currentSeries}
                  // T-325: шрифт — из записи скрипта (Script.fontFamily/fontSize),
                  // дефолт — канонический screenplay-стек
                  fontFamily={currentScript?.fontFamily || "'Courier Prime', 'Courier New', monospace"}
                  fontSize={currentScript?.fontSize || 12}
                  isDark={isDark}
                  genreCoefficient={currentScript?.genreCoefficient || 1.0}
                  timingSystem={currentScript?.timingSystem || 'page'}
                  onSceneCountChange={setSceneCount}
                  onStatsChange={setScriptStats}
                  onScenesChange={handleScenesChange}
                  focusSceneId={splitScreen.isActive ? splitScreen.leftFocusSceneId : focusSceneId}
                  onConvertReady={(fn) => { convertFormatRef.current = fn }}
                  onReorderReady={(reorderFn) => { reorderEditorRef.current = reorderFn }}
                  onBookmarkScene={(sceneId, sceneNumber, x, y) => {
                    const sc = navigatorScenes.find((s) => s.id === sceneId)
                      ?? navigatorScenes.find((s) => s.number === sceneNumber)
                    if (!sc) return
                    if (sc.isBookmarked) {
                      handleUpdateScene(sc.id, { isBookmarked: false, bookmarkLabel: undefined })
                    } else {
                      setBmName('')
                      setBmInput({ sceneId: sc.id, x, y })
                    }
                  }}
                  onFormatReady={(formatFn) => { formatEditorRef.current = formatFn }}
                  onActiveSceneChange={(sceneId) => {
                    // T-101 scrollspy: навигатор подсвечивает сцену под курсором
                    if (!sceneId) return
                    const sc = scenes.find((s) => s.id === sceneId)
                    if (sc && sc.id !== selectedScene?.id) setSelectedScene(sc)
                  }}
                  formatLocked={formatLocked}
                  autoExtractCharacters={currentScript?.autoExtractCharacters ?? true}
                  initialContent={currentScript?.content}
                  smartTypeCharacters={smartTypeCharacters}
                  smartTypeLocations={smartTypeLocations}
                  onContentChange={handleContentChange}
                  onEditorReady={setEditorInstance}
                  dialogueCharacter={dialogueMode.activeCharacter}
                  povCharacter={dialogueMode.povMode ? dialogueMode.activeCharacter : null}
                  planPrompts={planPrompts}
                />
                )}
              </div>

              {/* Divider */}
              {splitScreen.isActive && (
                <div
                  onMouseDown={splitScreen.onDividerMouseDown}
                  style={{
                    width: 5,
                    flexShrink: 0,
                    cursor: 'col-resize',
                    background: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)',
                    borderLeft: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(0,0,0,0.1)',
                    borderRight: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(0,0,0,0.1)',
                    transition: 'background 0.15s',
                    userSelect: 'none',
                  }}
                />
              )}

              {/* Правая панель — только в Split Mode */}
              {splitScreen.isActive && (
                <div
                  className="h-full flex flex-col overflow-hidden"
                  style={{ flex: 1 }}
                  onClick={() => splitScreen.setActivePanel('right')}
                >
                  {/* Индикатор активной панели */}
                  <div style={{
                    height: 3,
                    background: splitScreen.activePanel === 'right' ? '#818cf8' : 'transparent',
                    transition: 'background 0.15s',
                    flexShrink: 0,
                  }} />

                  {/* Мини-заголовок с выбором серии (только для сериала) */}
                  {project?.type === 'serial' && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 12px',
                        flexShrink: 0,
                        borderBottom: `1px solid ${border}`,
                        background: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)',
                      }}
                      onClick={e => e.stopPropagation()}
                    >
                      <span style={{ fontSize: 11, color: textSecondary, whiteSpace: 'nowrap' }}>Серия:</span>
                      <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                        {Array.from({ length: project?.episodesCount || 8 }, (_, i) => i + 1).map(n => (
                          <button className="hover:brightness-110 transition-all"
                            key={n}
                            onClick={() => splitScreen.setRightSeries(n)}
                            style={{
                              padding: '2px 8px',
                              borderRadius: 5,
                              fontSize: 11,
                              fontWeight: splitScreen.rightSeries === n ? 700 : 400,
                              background: splitScreen.rightSeries === n
                                ? 'rgba(99,102,241,0.2)'
                                : 'transparent',
                              border: splitScreen.rightSeries === n
                                ? '1px solid rgba(99,102,241,0.4)'
                                : `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}`,
                              color: splitScreen.rightSeries === n ? '#818cf8' : textSecondary,
                              cursor: 'pointer',
                            }}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{ flex: 1, overflow: 'hidden' }}>
                    {rightScript && rightScript.content === undefined ? (
                      contentErrors[rightScript.id] ? (
                        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
                          <div style={{ color: '#f87171', fontSize: 14 }}>Не удалось загрузить сценарий: {contentErrors[rightScript.id]}</div>
                          <button className="hover:brightness-110 transition-all"
                            onClick={() => void useScriptStore.getState().ensureContentLoaded(rightScript.id)}
                            style={{ padding: '8px 16px', borderRadius: 8, background: '#818cf8', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 14 }}
                          >Повторить</button>
                        </div>
                      ) : (
                      <div style={{ padding: 24, color: '#64748b', fontSize: 14 }}>Загрузка сценария…</div>
                      )
                    ) : (
                    <ScriptEditorTiptap
                      key={`right-${rightScript?.id || 'none'}`}
                      format={scriptFormat}
                      projectType={project?.type || 'film'}
                      storyDays={storyDaysEnabled(project)}
                      projectId={project?.id}
                      currentSeries={splitScreen.rightSeries}
                      fontFamily={rightScript?.fontFamily || "'Courier Prime', 'Courier New', monospace"}
                      fontSize={rightScript?.fontSize || 12}
                      isDark={isDark}
                      genreCoefficient={rightScript?.genreCoefficient || 1.0}
                      timingSystem={rightScript?.timingSystem || 'page'}
                      focusSceneId={splitScreen.rightFocusSceneId}
                      formatLocked={formatLocked}
                      autoExtractCharacters={rightScript?.autoExtractCharacters ?? true}
                      initialContent={rightScript?.content}
                      smartTypeCharacters={smartTypeCharacters}
                      smartTypeLocations={smartTypeLocations}
                      onContentChange={(html) => {
                        // T-98: общий путь сохранения — статусбар честно
                        // показывает unsaved/saving и при правках справа
                        if (rightScript?.id) {
                          useScriptStore.getState().updateScript(rightScript.id, { content: html })
                          triggerAutoSave()
                        }
                      }}
                    />
                    )}
                  </div>
                </div>
              )}

              {/* T-136: «Каркас сцен» — оверлей поверх редактора, навигатор виден */}
              {outlineMode && (
                <OutlineView
                  scenes={scenes}
                  getSceneHtml={getOutlineSceneHtml}
                  onSaveSceneHtml={handleSaveSceneHtml}
                  scriptFormat={scriptFormat}
                  isDark={isDark}
                  withSynopsis={outlineSynopsis}
                  onToggleSynopsis={toggleOutlineSynopsis}
                  onClose={() => setOutlineMode(false)}
                  onReorder={requestSceneReorder}
                />
              )}
            </div>

            {/* T-354: док «План серии/фильма» — оверлей справа, свёрнут по умолчанию */}
            {planDock && !focusMode.isFocused && (
              <>
                {/* Тумблер */}
                <button
                  onClick={() => setPlanDockOpen((v) => !v)}
                  title={planDockOpen ? 'Скрыть план' : 'План сцен'}
                  className="absolute right-0 top-1/2 -translate-y-1/2 z-30 flex items-center gap-1 px-1.5 py-3 rounded-l-lg hover:brightness-110 transition-all"
                  style={{
                    background: isDark ? 'rgba(30,30,55,0.92)' : 'rgba(255,255,255,0.92)',
                    borderTop: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'}`,
                    borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'}`,
                    borderLeft: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'}`,
                    borderRight: 'none',
                    color: planDockOpen ? '#fb923c' : textSecondary,
                    writingMode: 'vertical-rl',
                    fontSize: 10,
                    fontWeight: 600,
                    letterSpacing: 1,
                    backdropFilter: 'blur(4px)',
                  }}
                >
                  ПЛАН{planDock.epNum != null ? ` · С${planDock.epNum}` : ''}
                </button>
                {planDockOpen && (
                  <div
                    className="absolute right-0 top-0 bottom-0 z-20 flex flex-col overflow-hidden"
                    style={{
                      width: 300,
                      background: isDark ? 'rgba(18,18,35,0.97)' : 'rgba(255,255,255,0.97)',
                      borderLeft: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`,
                      boxShadow: '-8px 0 24px rgba(0,0,0,0.25)',
                      backdropFilter: 'blur(6px)',
                    }}
                  >
                    <div className="flex items-center justify-between px-3 py-2.5 shrink-0"
                      style={{ borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}` }}>
                      <span className="text-xs font-bold" style={{ color: textPrimary }}>
                        План{planDock.epNum != null ? ` серии ${planDock.epNum}` : ' сцен'}
                      </span>
                      <button onClick={() => setPlanDockOpen(false)} className="p-1 rounded kp-hover-icon" style={{ color: textSecondary }}>
                        <X size={13} />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2 space-y-1">
                      {planDock.items.map((p, i) => {
                        const kind = p.kind ?? 'scene'
                        const isScene = kind === 'scene'
                        const scene = p.sceneId ? planDock.epScenes.find((s) => s.id === p.sceneId) : undefined
                        const actionText = p.sceneId ? planDockActionTexts.get(p.sceneId) : undefined
                        const lost = !!p.sceneId && !scene
                        const changed = !!p.sceneId && p.pushedText != null && (p.text !== p.pushedText || (p.note ?? '') !== (p.pushedNote ?? ''))
                        const rewritten = !!p.sceneId && !!scene && p.pushedText != null && actionText != null && actionText !== p.pushedText.trim()
                        const st = !isScene ? null
                          : lost ? { l: '✕', c: '#ef4444', label: 'потеряна' }
                          : !p.sceneId ? { l: '○', c: textSecondary, label: 'в плане' }
                          : changed ? { l: '⚠', c: '#f59e0b', label: 'план изменился' }
                          : { l: '✓', c: '#34d399', label: 'в сценарии' }
                        const expanded = planDockExpanded === p.id
                        const charName = (id: string) => project?.development?.characters.find((c) => c.id === id)?.name ?? '?'
                        const locName = (id?: string) => id ? project?.development?.locations.find((l) => l.id === id)?.name ?? '?' : ''
                        const kindLabel = kind === 'sequence' ? 'секвенция' : kind === 'act' ? 'акт' : kind === 'note' ? 'заметка' : ''
                        return (
                          <div key={p.id} className="rounded-lg transition-colors"
                            style={{ background: expanded ? (isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)') : 'transparent' }}>
                            <button
                              onClick={() => setPlanDockExpanded(expanded ? null : p.id)}
                              className="w-full text-left rounded-lg px-2.5 py-2 kp-hover"
                              title={expanded ? 'Свернуть' : 'Развернуть детали'}
                            >
                              <div className="flex items-start gap-2">
                                <span className="text-[10px] font-bold shrink-0 pt-0.5 w-4" style={{ color: textSecondary }}>{i + 1}</span>
                                {kindLabel && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-1 rounded shrink-0 mt-0.5"
                                    style={{ background: 'rgba(129,140,248,0.18)', color: '#a5b4fc', border: '1px solid rgba(129,140,248,0.45)' }}>{kindLabel}</span>
                                )}
                                <span className="flex-1 text-[11px] leading-snug" style={{ color: textPrimary }}>
                                  {p.text || <span style={{ color: textSecondary }}>пустой пункт…</span>}
                                </span>
                                {st && (
                                  <span className="text-[10px] font-bold shrink-0 pt-0.5" style={{ color: st.c }} title={st.label}>{st.l}</span>
                                )}
                              </div>
                            </button>
                            {expanded && (
                              <div className="px-2.5 pb-2.5 pt-1 space-y-2">
                                <textarea
                                  value={p.text}
                                  onChange={(e) => patchPlanItem(planDock.epNum, p.id, { text: e.target.value })}
                                  placeholder={isScene ? 'Что происходит в сцене…' : 'Описание пункта…'}
                                  rows={Math.min(4, Math.max(2, p.text.split('\n').length + 1))}
                                  className="w-full rounded-md px-2 py-1.5 text-[11px] resize-y outline-none"
                                  style={{ background: isDark ? 'rgba(255,255,255,0.04)' : '#fff', border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`, color: textPrimary }} />
                                {isScene && (
                                  <textarea
                                    value={p.note ?? ''}
                                    onChange={(e) => patchPlanItem(planDock.epNum, p.id, { note: e.target.value || undefined })}
                                    placeholder="Зачем сцена / её значимость…"
                                    rows={2}
                                    className="w-full rounded-md px-2 py-1.5 text-[11px] resize-y outline-none italic"
                                    style={{ background: 'transparent', border: `1px dashed ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)'}`, color: textSecondary }} />
                                )}
                                {/* T-356: биты сцены — видны в доке, редактируются */}
                                {isScene && (p.beats?.length ?? 0) > 0 && (
                                  <div className="space-y-1 pl-2" style={{ borderLeft: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)'}` }}>
                                    {(p.beats ?? []).map((b, bi) => (
                                      <div key={bi} className="flex items-center gap-1">
                                        <span className="text-[9px] w-7 shrink-0" style={{ color: textSecondary }}>бит {bi + 1}</span>
                                        <input
                                          value={b}
                                          onChange={(e) => patchPlanItem(planDock.epNum, p.id, { beats: (p.beats ?? []).map((x, xi) => xi === bi ? e.target.value : x) })}
                                          className="flex-1 rounded px-1.5 py-0.5 text-[10px] outline-none"
                                          style={{ background: 'transparent', border: `1px dashed ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`, color: textSecondary }} />
                                        <button onClick={() => patchPlanItem(planDock.epNum, p.id, { beats: (p.beats ?? []).filter((_, xi) => xi !== bi) })}
                                          className="p-0.5 kp-hover-icon transition-all" style={{ color: textSecondary }} title="Убрать бит">×</button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {isScene && (
                                  <button
                                    onClick={() => patchPlanItem(planDock.epNum, p.id, { beats: [...(p.beats ?? []), ''] })}
                                    className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full kp-hover"
                                    style={{ color: textSecondary, border: `1px dashed ${isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)'}` }}>
                                    + бит
                                  </button>
                                )}
                                {(p.charTags?.length || p.locTag) ? (
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {(p.charTags ?? []).map((id) => (
                                      <span key={id} className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                                        style={{ background: 'rgba(129,140,248,0.12)', color: '#818cf8' }}>{charName(id)}</span>
                                    ))}
                                    {p.locTag && (
                                      <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                                        style={{ background: 'rgba(52,211,153,0.1)', color: '#34d399' }}>📍 {locName(p.locTag)}</span>
                                    )}
                                  </div>
                                ) : null}
                                {isScene && (
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {rewritten && (
                                      <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                                        style={{ background: 'rgba(129,140,248,0.1)', color: '#818cf8', border: '1px solid rgba(129,140,248,0.3)' }}>
                                        текст изменён
                                      </span>
                                    )}
                                    {scene && (
                                      <button
                                        onClick={() => handleSceneClickRouted(scene.id)}
                                        className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full hover:brightness-125"
                                        style={{ background: 'rgba(129,140,248,0.12)', color: '#818cf8', border: '1px solid rgba(129,140,248,0.3)' }}>
                                        → сцена {scene.number}
                                      </button>
                                    )}
                                    {/* T-355: сниппет текста сцены — различает сцены с одинаковой шапкой */}
                                    {scene && actionText && (
                                      <span
                                        className="text-[9px] truncate max-w-[180px] opacity-70"
                                        style={{ color: textSecondary }}
                                        title={actionText}>
                                        {actionText.slice(0, 48)}{actionText.length > 48 ? '…' : ''}
                                      </span>
                                    )}
                                    {!p.sceneId && (
                                      <button
                                        onClick={() => handlePushPlanScene(planDock.epNum, p.id)}
                                        disabled={!p.text.trim()}
                                        className="text-[9px] font-semibold px-2 py-1 rounded-md disabled:opacity-40"
                                        style={{ background: 'rgba(52,211,153,0.12)', color: '#34d399', border: '1px solid rgba(52,211,153,0.35)' }}>
                                        В сценарий
                                      </button>
                                    )}
                                    {changed && (
                                      <button
                                        onClick={() => handleUpdatePlanScene(planDock.epNum, p.id)}
                                        className="text-[9px] font-semibold px-2 py-1 rounded-md hover:brightness-110 transition-all"
                                        style={{ background: 'rgba(245,158,11,0.12)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.35)' }}>
                                        Обновить сцену
                                      </button>
                                    )}
                                    {lost && (
                                      <>
                                        <button
                                          onClick={() => handlePushPlanScene(planDock.epNum, p.id)}
                                          disabled={!p.text.trim()}
                                          className="text-[9px] font-semibold px-2 py-1 rounded-md disabled:opacity-40"
                                          style={{ background: 'rgba(239,68,68,0.1)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.35)' }}>
                                          Пересоздать
                                        </button>
                                        <button
                                          onClick={() => handleLinkPlanScene(planDock.epNum, p.id, null)}
                                          className="text-[9px] font-semibold px-2 py-1 rounded-md hover:brightness-110 transition-all"
                                          style={{ background: 'rgba(156,163,175,0.1)', color: textSecondary, border: `1px solid ${isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)'}` }}>
                                          Отвязать
                                        </button>
                                      </>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    <button
                      onClick={() => {
                        setPlanDockOpen(false)
                        setActiveTab('development')
                        setDevFocus({ episode: planDock?.epNum ?? null, seq: Date.now() })
                      }}
                      className="shrink-0 px-3 py-2 text-[11px] font-semibold text-center hover:brightness-110 transition-all"
                      style={{ color: '#fb923c', borderTop: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}` }}
                    >
                      Открыть в Разработке →
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Статусбар внизу — только для текстового редактора */}
        {activeTab === 'text' && (
          <ScriptStatusBar
            isDark={isDark}
            colors={headerColors}
            scenesCount={scriptStats.scenes}
            seriesPages={scriptStats.precisePages ?? scriptStats.pages}
            seriesDuration={seriesDuration}
            targetDuration={targetDuration}
            saveStatus={saveStatus}
            selectionStats={selectionStats}
            onOpenStatistics={() => setActiveTab('statistics')}
          />
        )}
      </div>

      {/* Правая панель: валидация, заметки, версии — на статистике/карточках/разработке/титуле не нужна */}
      {rightPanelOpen && !focusMode.isFocused && activeTab === 'text' && (
        <ScriptRightPanel
          isDark={isDark}
          textPrimary={textPrimary}
          textSecondary={textSecondary}
          blocks={blocks}
          format={scriptFormat === 'custom' ? 'russian' : scriptFormat}
          storyDays={storyDaysEnabled(project)}
          enableAutoFix={enableAutoFix}
          onApplyFix={handleApplyIssueFix}
          onRenumberDays={storyDaysEnabled(project) ? () => setRenumberPlan(planDayRenumber(scenes)) : undefined}
          dismissedIssueIds={currentScript?.dismissedIssues || []}
          onDismissIssue={handleDismissIssue}
          onDismissIssues={handleDismissIssues}
          scenes={scenes}
          characters={scriptCharacters}
          timingSystem={currentScript?.timingSystem || 'page'}
          onIssueClick={(issue) => {
            const s = scenes.find(x => x.id === issue.sceneId) || scenes.find(x => x.number === issue.sceneNumber)
            if (s) handleSceneClickRouted(s.id)
            // Выделяем конкретный блок, к которому относится предупреждение
            // (lineNumber — 1-based индекс блока = индекс верхнего узла документа)
            if (issue.lineNumber != null && editorInstance) {
              const targetIdx = issue.lineNumber - 1
              let from: number | null = null
              let to: number | null = null
              editorInstance.state.doc.forEach((node, offset, index) => {
                if (index === targetIdx) {
                  from = offset + 1
                  to = offset + node.nodeSize - 1
                }
              })
              if (from != null && to != null && to > from) {
                editorInstance
                  .chain()
                  .focus()
                  .setTextSelection({ from, to })
                  .scrollIntoView()
                  .run()
              }
            }
          }}
        />
      )}

      {/* Модальное окно выбора формата сценария */}
      {showFormatModal && (
        <FormatSelectModal
          isDark={isDark}
          textPrimary={textPrimary}
          textSecondary={textSecondary}
          onSelect={(format) => {
            setScriptFormat(format)
            setShowFormatModal(false)
            navigate(`/project/${project?.id}/script/create`)
          }}
          onClose={() => setShowFormatModal(false)}
        />
      )}

      {/* Модальное окно экспорта сцен в .doc */}
      {/* T-227 Ч4: конфликт дня при переносе + превью пересчёта */}
      {moveConflict && (
        <MoveConflictDialog
          isDark={isDark}
          scene={moveConflict.scene}
          analysis={moveConflict.analysis}
          onPickVariant={(v) => {
            applyDayRewrite(moveConflict.scene.id, v.mode, v.day)
            handleSceneReorder(moveConflict.fromIndex, moveConflict.toIndex)
            setMoveConflict(null)
          }}
          onKeep={() => {
            handleSceneReorder(moveConflict.fromIndex, moveConflict.toIndex)
            setMoveConflict(null)
          }}
          onManual={() => {
            handleSceneReorder(moveConflict.fromIndex, moveConflict.toIndex)
            setMoveConflict(null)
          }}
          onCancel={() => setMoveConflict(null)}
        />
      )}
      {renumberPlan && (
        <RenumberDialog
          isDark={isDark}
          rows={renumberPlan}
          scenesById={new Map(scenes.map((s) => [s.id, s]))}
          onApply={applyRenumber}
          onCancel={() => setRenumberPlan(null)}
        />
      )}
      {showExportModal && currentScript && (
        <ExportModal
          script={currentScript}
          isDark={isDark}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {/* Модальное окно помощи */}
      {showHelpModal && (
        <HelpModal
          pageId={helpRequest?.pageId ?? activeTab}
          anchor={helpRequest?.anchor}
          isDark={isDark}
          onClose={() => { setShowHelpModal(false); setHelpRequest(null) }}
        />
      )}

      {/* T-351: демо-тур — автозапуск один раз (флаг demoTourPending) + кнопка «Тур» для replay */}
      {tourVisible && (
        <DemoTour
          steps={DEMO_TOUR_STEPS}
          currentTab={activeTab}
          onTabChange={setActiveTab}
          onClose={handleTourClose}
          isDark={isDark}
          onExitDemo={handleExitDemo}
        />
      )}

      {/* Блок B: правый клик по сцене в навигаторе — операции со сценой */}
      {navCtxMenu && editorInstance && (() => {
        const doc = editorInstance.state.doc
        const start = posOfSceneId(doc, navCtxMenu.sceneId)
          ?? sceneAtPos(doc, 1)?.range.start ?? null // крайний фолбэк
        const scene = navigatorScenes.find((s) => s.id === navCtxMenu.sceneId)
        const byNumber = start === null && scene
          ? allSceneRanges(doc).find((r) => r.number === scene.number)?.start ?? null
          : start
        if (byNumber === null) return null
        const pos = byNumber + 1
        const hit = sceneAtPos(doc, pos)!
        const total = allSceneRanges(doc).length
        return (
          <ContextMenu
            x={navCtxMenu.x}
            y={navCtxMenu.y}
            onClose={() => setNavCtxMenu(null)}
            items={[
              // I-150: закладка на сцене
              scene?.isBookmarked
                ? { label: 'Убрать закладку', icon: <Bookmark size={14} />, onClick: () => handleUpdateScene(scene.id, { isBookmarked: false, bookmarkLabel: undefined }) }
                : { label: 'В закладку…', icon: <Bookmark size={14} />, onClick: () => { setBmName(''); setBmInput({ sceneId: navCtxMenu.sceneId, x: navCtxMenu.x, y: navCtxMenu.y }) } },
              // T-314: серийность из типа проекта, не из регекса номера сцены
              { label: 'Дублировать сцену', icon: <Copy size={14} />, onClick: () => duplicateScene(editorInstance, pos, sceneOpsCtxNav) },
              ...(hit.index > 0 ? [{ label: 'Объединить с предыдущей', icon: <ArrowUpToLine size={14} />, onClick: () => mergeScenes(editorInstance, pos, 'prev' as const, sceneOpsCtxNav) }] : []),
              ...(hit.index < total - 1 ? [{ label: 'Объединить со следующей', icon: <ArrowDownToLine size={14} />, onClick: () => mergeScenes(editorInstance, pos, 'next' as const, sceneOpsCtxNav) }] : []),
              { label: 'Удалить сцену', icon: <Trash2 size={14} />, danger: true, onClick: () => deleteScene(editorInstance, pos, sceneOpsCtxNav) },
            ]}
          />
        )
      })()}

      {/* I-150: имя закладки — мини-поле у точки клика */}
      {bmInput && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => {
              // клик вне поля = применить (закладка без имени тоже ставится)
              handleUpdateScene(bmInput.sceneId, { isBookmarked: true, bookmarkLabel: bmName.trim() || undefined })
              setBmInput(null)
            }}
          />
          <div
            className="fixed z-50 flex items-center gap-2 rounded-xl border px-3 py-2 shadow-xl"
            style={{
              left: Math.max(8, Math.min(bmInput.x, window.innerWidth - 260)),
              top: Math.max(8, Math.min(bmInput.y, window.innerHeight - 60)),
              background: isDark ? '#1e1e3a' : '#ffffff',
              borderColor: isDark ? 'rgba(255,255,255,0.15)' : '#e5e7eb',
            }}
          >
            <Bookmark size={14} style={{ color: '#ef4444' }} />
            <input
              autoFocus
              value={bmName}
              onChange={(e) => setBmName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  handleUpdateScene(bmInput.sceneId, { isBookmarked: true, bookmarkLabel: bmName.trim() || undefined })
                  setBmInput(null)
                }
                if (e.key === 'Escape') setBmInput(null)
              }}
              placeholder="Имя закладки (можно пусто)"
              className="w-44 bg-transparent text-sm outline-none"
              style={{ color: textPrimary }}
              data-testid="bookmark-name-input"
            />
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                handleUpdateScene(bmInput.sceneId, { isBookmarked: true, bookmarkLabel: bmName.trim() || undefined })
                setBmInput(null)
              }}
              className="p-1 rounded-md transition-colors hover:brightness-110"
              style={{ color: '#ef4444', background: 'rgba(239,68,68,0.12)' }}
              title="Поставить закладку"
              data-testid="bookmark-apply-btn"
            >
              <Check size={13} />
            </button>
          </div>
        </>
      )}

      {/* Модальное окно автоформатирования */}
      {showAutoFormatModal && (
        <FormatModal
          isDark={isDark}
          rawText={formatRawText}
          onApply={(html) => {
            if (editorInstance) {
              editorInstance.chain().focus().setContent(html).run()
            }
            setShowAutoFormatModal(false)
          }}
          onClose={() => setShowAutoFormatModal(false)}
        />
      )}

      {/* Модальное окно настроек хронометража */}
      {showTimingSettingsModal && (
        <TimingSettingsModal
          isDark={isDark}
          textPrimary={textPrimary}
          textSecondary={textSecondary}
          initialTimingSystem={currentScript?.timingSystem || 'page'}
          initialGenreCoefficient={currentScript?.genreCoefficient === 1.0 ? 'auto' : currentScript?.genreCoefficient?.toString() || 'auto'}
          initialFormat={scriptFormat}
          onFormatSwitch={handleFormatSwitch}
          onApply={handleApplyTimingSettings}
          onClose={() => setShowTimingSettingsModal(false)}
          autoExtractCharacters={currentScript?.autoExtractCharacters ?? true}
          onToggleAutoExtractCharacters={handleToggleAutoExtract}
        />
      )}

      {/* Одиночный редактор сцены («Перейти к сцене» из карточек) */}
      {editScene && editSceneOwner && editSceneIndex >= 0 && (
        <SceneEditModal
          scene={editScene}
          script={editSceneOwner}
          sceneIndex={editSceneIndex}
          isDark={isDark}
          onClose={() => setEditScene(null)}
          onSave={handleSaveScene}
        />
      )}
    </div>
  )
}
