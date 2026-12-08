import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUiStore } from '../../store/uiStore'
import { useNormalizedProjectStore } from '../../store/useProjectStore'
import { projectService } from '../../services/projectService'
import { useScriptStore } from '../../store/scriptStore'
import { renumberSceneNumbers } from '../../utils/sceneNumbering'
import { syncBibleWithScenes } from './components/bibleSync'
import { useToastStore } from '../../store/toastStore'
import type { ScriptFormat, TimingSystem, Scene } from '../../store/scriptStore'
import { mergeIncomingScenes } from './sceneMerge'
import { pruneDanglingSceneRefs } from './danglingSceneRefs'

export type ScriptView = 'empty' | 'editor'
export type ScriptTab = 'text' | 'title' | 'cards' | 'development' | 'plan' | 'statistics' | 'breakdown'

export function useScriptPageLogic(opts?: { onBeforeSceneReorder?: (scriptId: string, fromIndex: number, toIndex: number) => void }) {
  const navigate = useNavigate()
  const { theme } = useUiStore()
  const { currentProjectId, projects } = useNormalizedProjectStore()
  const { scripts, currentScriptId, updateScript, setCurrentScript, addScript } = useScriptStore()
  const currentScript = useScriptStore(state =>
    state.scripts.find(s => s.id === state.currentScriptId) || null
  )
  const { showToast } = useToastStore()
  const project = currentProjectId ? projects[currentProjectId] : null
  const isDark = theme === 'dark'

  const [view, setView] = useState<ScriptView>('empty')
  // scenes — только текущего Script'а (серии/фильма)
  const scenes = useMemo(() => currentScript?.scenes || [], [currentScript?.scenes])
  // «Все серии» — режим объединённого навигатора (0), не отдельный скрипт
  const [viewAllSeries, setViewAllSeries] = useState(false)
  // Номер текущей серии из Script.episodeNumber (для фильмов = 1, 0 = «Все серии»)
  const currentSeries = viewAllSeries ? 0 : (currentScript?.episodeNumber || 1)
  // Все Script'ы текущего проекта (для сериалов — с episodeNumber, fallback=1 для старых данных)
  const episodeScripts = useMemo(() => {
    if (!project) return []
    return scripts
      .filter(s => s.projectId === project.id)
      .map(s => ({ ...s, episodeNumber: s.episodeNumber ?? 1 }))
  }, [scripts, project])

  const [selectedScene, setSelectedScene] = useState<Scene | null>(null)
  // T-175: «Продолжить работу» — вкладка, заданная карточкой проекта, берётся один раз
  const [activeTab, setActiveTab] = useState<ScriptTab>(() => {
    const pending = useUiStore.getState().pendingScriptTab
    return (pending as ScriptTab) || 'text'
  })
  // T-326: pendingScriptTab сбрасываем в эффекте, а не в инициализаторе —
  // set() стора во время рендера дёргал подписчиков → dev-warning
  // «Cannot update … while rendering …» при навигации Home→Script
  useEffect(() => {
    useUiStore.getState().setPendingScriptTab(null)
  }, [])
  // Запоминаем последнюю вкладку сценария на проект
  useEffect(() => {
    if (currentProjectId) useUiStore.getState().setLastScriptTab(currentProjectId, activeTab)
  }, [activeTab, currentProjectId])
  const [rightPanelOpen, setRightPanelOpen] = useState(true)
  const [, setSceneCount] = useState(0)
  const [scriptStats, setScriptStats] = useState<{ scenes: number; pages: number; duration: number; precisePages?: number }>({ scenes: 0, pages: 0, duration: 0 })
  const [seriesDuration, setSeriesDuration] = useState(0)
  const [seriesPages, setSeriesPages] = useState(0)
  const [enableAutoFix, setEnableAutoFix] = useState(false)

  // Целевой хронометраж из настроек проекта
  const targetDuration = project?.type === 'serial'
    ? project.episodeDuration
    : project?.totalDuration
  const [focusSceneId, setFocusSceneId] = useState<string>()
  const [scriptFormat, setScriptFormat] = useState<ScriptFormat>('russian')
  const [showFormatModal, setShowFormatModal] = useState(false)
  const [showTimingSettingsModal, setShowTimingSettingsModal] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const autoSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevFormatRef = useRef<ScriptFormat>('russian')
  // 4.1 Ссылка на функцию конвертации внутри редактора
  const convertFormatRef = useRef<((from: ScriptFormat, to: ScriptFormat) => void) | null>(null)
  // Ссылка на функцию перестановки сцен в редакторе
  const reorderEditorRef = useRef<((fromIndex: number, toIndex: number, newNumbers?: Array<{ id: string; number: string }>) => void) | null>(null)
  // Ссылка на функцию получения текста редактора для автоформатирования
  const formatEditorRef = useRef<(() => string) | null>(null)
  // AbortController для отмены устаревших запросов сохранения
  const abortControllerRef = useRef<AbortController | null>(null)
  // T-296: вызов сохранения во время isSaving — не пропускаем, а ставим
  // флаг догоняющего сейва (правки, внесённые во время записи, не теряются)
  const resaveNeededRef = useRef(false)
  // Ref для актуальной handleSave — чтобы triggerAutoSave всегда вызывал свежую версию
  const handleSaveRef = useRef<() => void>(() => {})
  // T-329: отложенная чистка висячих ссылок — см. handleScenesChange
  const pruneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // T-346: id sceneHeader-узлов, ЖИВЫХ в документе (включая нераспарсенные
  // шапки на середине правки) — отличаем «сцена удалена» от «шапка невалидна»
  const docSceneIdsRef = useRef<Set<string>>(new Set())

  // Автосохранение с debounce — ставит 'unsaved' и запускает таймер на 2.5с
  const triggerAutoSave = useCallback(() => {
    setSaveStatus('unsaved')
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current)
    }
    autoSaveTimeoutRef.current = setTimeout(() => {
      handleSaveRef.current()
    }, 2500)
  }, [])

  // При получении новых сцен из редактора — синхронизируем со всеми stores
  const handleScenesChange = useCallback((newScenes: Array<{ id: string; number: string; type: string; location: string; sublocation?: string; time: string; mode?: string; storyDay?: Scene['storyDay']; omitted?: boolean; cast: string[]; dialogCharacters?: string[]; autoSynopsis?: string; pages: number; charCount?: number; duration?: number; manualDuration?: number }>, docSceneIds?: string[]) => {
    if (!currentScriptId) return
    if (docSceneIds) docSceneIdsRef.current = new Set(docSceneIds)

    // Merge с существующими сценами из scriptStore: сохраняем metadata (synopsis, breakdownElements и т.д.)
    // T-288: вынесено в чистую функцию — матч по номеру только для уникальных номеров
    const dedupedScenes = mergeIncomingScenes(currentScript?.scenes, newScenes, project?.id || '')

    // 1. Синхронизируем scriptStore (единый источник истины)
    useScriptStore.getState().updateScript(currentScriptId, { scenes: dedupedScenes })

    // T-329: чистим висячие ссылки на РЕАЛЬНО удалённые сцены — actMarkers,
    // sceneLinks, sceneGroups и заметки иначе копят мёртвые UUID.
    // Чистка ОТЛОЖЕНА на 1.5с: транзиентная «потеря» сцены (шапка на
    // середине правки не парсится) не должна сносить заметки/маркеры —
    // сцена вернётся с тем же data-scene-id, а удалённое не восстановить.
    // На момент срабатывания таймера validSceneIds считается по АКТУАЛЬНОМУ
    // стору — вернувшаяся сцена уже в нём и её ссылки не пострадают.
    if (pruneTimerRef.current) clearTimeout(pruneTimerRef.current)
    const scriptIdToPrune = currentScriptId
    pruneTimerRef.current = setTimeout(() => {
      pruneTimerRef.current = null
      const st = useScriptStore.getState()
      const scr = st.scripts.find((s) => s.id === scriptIdToPrune)
      if (!scr) return
      // validSceneIds — id сцен ВСЕХ скриптов: notes глобальны
      // и не имеют scriptId, validIds только текущей серии сносил бы
      // заметки/маркеры других серий
      const validSceneIds = new Set<string>()
      st.scripts.forEach((s) => s.scenes?.forEach((sc) => validSceneIds.add(sc.id)))
      // T-346 tombstone: сцена, чей sceneHeader-узел ещё в документе
      // (шапка временно не парсится), — НЕ удалена: её ссылки живы
      // независимо от того, сколько секунд идёт правка шапки.
      docSceneIdsRef.current.forEach((id) => validSceneIds.add(id))
      // pruneNotes:false — заметки не чистим автоматом (см. danglingSceneRefs):
      // это пользовательский текст, а отображения заметок пока нет —
      // мёртвая заметка безвредна, потерянная невосстановима
      const pruned = pruneDanglingSceneRefs({ script: scr, validSceneIds, notes: st.notes, pruneNotes: false })
      if (!pruned.changed) return
      st.updateScript(scriptIdToPrune, {
        actMarkers: pruned.actMarkers,
        sceneLinks: pruned.sceneLinks,
        sceneGroups: pruned.sceneGroups,
      })
      if (pruned.notes.length !== st.notes.length) {
        useScriptStore.setState({ notes: pruned.notes })
      }
    }, 1500)

    // 2. Синхронизируем нормализованный store
    const pid = currentProjectId ?? project?.id
    if (pid) {
      useNormalizedProjectStore.getState().setScenesBatch(
        // Полный объект — setScenesBatch заменяет сцены проекта целиком, срезанный маппинг теряет поля
        // T-343: scriptId и в live-пути — иначе батч без scriptId работает
        // по legacy-семантике и сносит no-scriptId сцены других серий
        dedupedScenes.map(s => ({ ...s, projectId: pid, scriptId: currentScriptId ?? undefined }))
      )
    }

    // Если selectedScene больше нет — выбираем первую.
    // T-325: проверяем по НОВОМУ массиву dedupedScenes — scenes в замыкании
    // ещё старый, поэтому при первой загрузке/первой сцене выбор терялся.
    if (dedupedScenes.length > 0) {
      const stillExists = selectedScene && dedupedScenes.find(s => s.id === selectedScene.id)
      if (!stillExists) {
        setSelectedScene(dedupedScenes[0])
      }
    } else {
      setSelectedScene(null)
    }

    // Триггерим автосохранение при изменении сцен
    triggerAutoSave()
  }, [currentScriptId, currentScript?.scenes, project, currentProjectId, scenes, selectedScene, triggerAutoSave])

  // Проверяем, есть ли сценарий для текущего проекта и загружаем его формат
  useEffect(() => {
    if (project) {
      const projectScripts = scripts.filter(s => s.projectId === project.id)
      if (projectScripts.length > 0) {
        const script = projectScripts[0]
        Promise.resolve().then(() => {
          setView('editor')
          if (script.format) {
            setScriptFormat(script.format)
          }
        })
        if (script.format) {
          prevFormatRef.current = script.format
        }
        // Выбираем скрипт текущего проекта если не выбран или выбран чужой
        // (currentScriptId глобален и мог остаться от другого проекта)
        const belongsToProject = currentScriptId && projectScripts.some(s => s.id === currentScriptId)
        if (!belongsToProject) {
          const firstEpisode = projectScripts.find(s => s.episodeNumber === 1) || projectScripts[0]
          setCurrentScript(firstEpisode.id)
        }
      }
    }
  }, [project, scripts, currentScriptId, setCurrentScript])

  // 4.1 Конвертация формата — вызываем функцию из редактора при переключении RU/EN
  const handleFormatSwitch = useCallback((newFormat: ScriptFormat) => {
    if (newFormat === scriptFormat) return
    if (convertFormatRef.current) {
      convertFormatRef.current(prevFormatRef.current, newFormat)
    }
    prevFormatRef.current = newFormat
    setScriptFormat(newFormat)
  }, [scriptFormat])

  // Сохранение сцен (batch) с защитой от повторных запросов
  const handleSave = useCallback(async () => {
    // T-296: guard по ref, а не по state — замыкание handleSaveRef.current
    // при догоняющем вызове может держать устаревший isSaving
    if (abortControllerRef.current) { resaveNeededRef.current = true; return }
    const pid = currentProjectId ?? project?.id
    if (!pid) return
    const controller = new AbortController()
    abortControllerRef.current = controller
    setIsSaving(true)
    setSaveStatus('saving')
    try {
      // T-315: scriptId — чтобы setScenesBatch заменял сцены только этого
      // сценария и не затирал остальные серии проекта в нормализованном сторе
      await projectService.saveScenesBatch(pid, scenes.map(s => ({
        ...s,
        projectId: pid,
        scriptId: currentScriptId ?? undefined,
      })), controller.signal)
      setSaveStatus('saved')
    } catch (error) {
      // Игнорируем ошибки отмены запроса
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }
      setSaveStatus('unsaved')
    } finally {
      setIsSaving(false)
      abortControllerRef.current = null
      // Догоняющий сейв правок, внесённых во время этой записи
      if (resaveNeededRef.current) {
        resaveNeededRef.current = false
        setTimeout(() => handleSaveRef.current(), 0)
      }
    }
  }, [isSaving, currentProjectId, project?.id, scenes, currentScriptId])
  handleSaveRef.current = handleSave

  // Перестановка сцен из навигатора → scriptStore + редактор
  const handleSceneReorder = useCallback((fromIndex: number, toIndex: number) => {
    // Валидация индексов
    if (scenes.length === 0) return
    if (fromIndex < 0 || fromIndex >= scenes.length) return
    if (toIndex < 0 || toIndex >= scenes.length) return
    if (fromIndex === toIndex) return
    if (!currentScriptId) return

    // Запись для кнопки «Отменить» на доске — до любых изменений (T-107: обратная операция, не снапшот)
    opts?.onBeforeSceneReorder?.(currentScriptId, fromIndex, toIndex)

    // Переставляем сцены в scriptStore (единый источник истины)
    const reordered = [...(currentScript?.scenes || [])]
    const [movedScene] = reordered.splice(fromIndex, 1)
    reordered.splice(toIndex, 0, movedScene)

    // Перенумеровываем с сохранением литерных суффиксов (1-9-А → 1-6-А и т.п.)
    const newNumbers = renumberSceneNumbers(
      reordered.map((s) => s.number),
      project?.type === 'serial',
      currentScript?.episodeNumber ?? 1,
    )
    const renumberedScenes = reordered.map((scene, index) => ({
      ...scene,
      number: newNumbers[index],
      order: index,
    }))

    // 1. Обновляем scriptStore
    useScriptStore.getState().updateScript(currentScriptId, { scenes: renumberedScenes })

    // 2. Переставляем блоки + перенумеровываем в ОДНОЙ транзакции редактора (T-43):
    //    один Ctrl+Z отменяет и порядок, и номера.
    if (reorderEditorRef.current) {
      reorderEditorRef.current(fromIndex, toIndex, renumberedScenes)
    }
  }, [scenes, currentScriptId, currentScript?.scenes, currentScript?.episodeNumber, project?.type, opts?.onBeforeSceneReorder])

  // Клик по сцене в навигаторе → выделение + скролл редактора
  const handleSceneClick = useCallback((sceneId: string) => {
    const selected = scenes.find(s => s.id === sceneId)
    // T-326: неизвестный id — не прыгаем молча на scenes[0]:
    // навигация «не туда» без сигнала хуже, чем честный тост
    if (!selected) {
      showToast('Сцена не найдена в текущем сценарии', 'info')
      return
    }
    setSelectedScene(selected)
    // T-101: фокус по стабильному UUID (data-scene-id), не по номеру.
    // Композит «id|номер»: у литерных сцен persistent-id в сторе может не
    // совпадать с sceneId ноды — тогда хук скролла матчит по номеру.
    setFocusSceneId(`${selected.id}|${selected.number}`)
    // T-325: повторный клик по уже выбранной сцене — focusSceneId не меняется,
    // эффект скролла не перезапускается. Скроллим напрямую по data-scene-id.
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-scene-id="${CSS.escape(selected.id)}"]`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }, [scenes, showToast])

  // T-313: клик по сцене другой серии в режиме «Все серии» — скрипт-владелец
  // переключается асинхронно, scenes ещё старые. Откладываем фокус до загрузки.
  const [pendingFocusSceneId, setPendingFocusSceneId] = useState<string | null>(null)
  useEffect(() => {
    if (!pendingFocusSceneId) return
    if (!scenes.some((s) => s.id === pendingFocusSceneId)) return
    const id = pendingFocusSceneId
    setPendingFocusSceneId(null)
    handleSceneClick(id)
  }, [pendingFocusSceneId, scenes, handleSceneClick])

  // Фокус по сцене: если она уже в текущем скрипте — сразу, иначе в очередь
  const requestSceneFocus = useCallback((sceneId: string) => {
    if (scenes.some((s) => s.id === sceneId)) {
      handleSceneClick(sceneId)
    } else {
      setPendingFocusSceneId(sceneId)
    }
  }, [scenes, handleSceneClick])

  // Применение настроек хронометража из модального окна
  const handleApplyTimingSettings = useCallback((timingSystem: TimingSystem, genreCoefficient: string) => {
    if (currentScript) {
      const coefficient = genreCoefficient === 'auto' ? 1.0 : parseFloat(genreCoefficient)
      updateScript(currentScript.id, {
        timingSystem,
        genreCoefficient: coefficient,
      })
    }
    setShowTimingSettingsModal(false)
  }, [currentScript, updateScript])

  // Toggle autoExtractCharacters for current script (per-script, not global)
  const handleToggleAutoExtract = useCallback(() => {
    if (currentScript) {
      updateScript(currentScript.id, {
        autoExtractCharacters: !currentScript.autoExtractCharacters,
      })
    }
  }, [currentScript, updateScript])

  // Переключение серии: поиск или автосоздание скрипта
  const setCurrentSeries = useCallback((series: number) => {
    // «Все серии» — только включаем объединённый вид, скрипт не создаём
    if (series === 0) {
      setViewAllSeries(true)
      return
    }
    setViewAllSeries(false)
    let script = episodeScripts.find(s => s.episodeNumber === series)
    if (!script && project) {
      const newScript = {
        id: crypto.randomUUID(),
        projectId: project.id,
        title: `${project.name} — Серия ${series}`,
        version: 'Черновик v1',
        format: currentScript?.format || 'russian',
        scenes: [],
        characters: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        timingSystem: currentScript?.timingSystem || 'page',
        genreCoefficient: currentScript?.genreCoefficient || 1.0,
        fontFamily: currentScript?.fontFamily || 'Courier New',
        fontSize: currentScript?.fontSize || 12,
        autoExtractCharacters: currentScript?.autoExtractCharacters ?? true,
        episodeNumber: series,
      }
      addScript(newScript)
      setCurrentScript(newScript.id)
      return
    }
    if (script) {
      setCurrentScript(script.id)
    }
  }, [episodeScripts, project, currentScript, addScript, setCurrentScript])

  // Все сцены всех серий — каждая помечена своей серией (скрипт-владелец),
  // чтобы фильтры не зависели от формата номера сцены
  const allScenes = useMemo(
    () => episodeScripts.flatMap((s) =>
      (s.scenes || []).map((sc) => ({ ...sc, _episode: s.episodeNumber ?? 1 }) as Scene & { _episode: number })),
    [episodeScripts],
  )

  // Авто-синк библии Разработки с текстом: новые локации/персонажи появляются сами,
  // sceneIds пересчитываются; НЕ удаляем — переименованное автором имя остаётся
  // «не в сценах» и сливается вручную через «Объединить с…».
  const allScenesSig = useMemo(
    () => allScenes.map((s) => `${s.id}:${s.location}|${(s.cast || []).join(',')}|${(s.dialogCharacters || []).join(',')}`).join('§'),
    [allScenes],
  )
  useEffect(() => {
    if (!currentProjectId || !useUiStore.getState().devBibleAutoSync) return
    const timer = setTimeout(() => {
      const proj = useNormalizedProjectStore.getState().projects[currentProjectId]
      if (!proj) return
      const dev = proj.development
      const { locations, characters, changed } = syncBibleWithScenes(dev, allScenes)
      if (changed) {
        useNormalizedProjectStore.getState().updateProject(proj.id, {
          development: { ...(dev ?? { characters: [], locations: [], synopsis: {} }), locations, characters },
        })
      }
    }, 1200)
    return () => clearTimeout(timer)
  }, [allScenesSig, currentProjectId, allScenes])

  // Очистка таймаутов при размонтировании
  useEffect(() => {
    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current)
      }
      if (pruneTimerRef.current) {
        clearTimeout(pruneTimerRef.current)
      }
    }
  }, [])

  // Цветовая палитра
  const colors = useMemo(() => ({
    bg: isDark ? '#0f0f20' : '#f5f5f5',
    sidebarBg: isDark ? '#13132a' : '#ffffff',
    border: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
    textPrimary: isDark ? '#f1f5f9' : '#111827',
    textSecondary: isDark ? '#6b7280' : '#9ca3af',
    textMuted: isDark ? '#374151' : '#d1d5db',
  }), [isDark])

  return {
    // navigation / context
    navigate,
    project,
    isDark,
    colors,
    showToast,
    // script data
    currentScript,
    scenes,
    selectedScene,
    setSelectedScene,
    // view state
    view,
    setView,
    activeTab,
    setActiveTab,
    rightPanelOpen,
    setRightPanelOpen,
    enableAutoFix,
    setEnableAutoFix,
    // series / stats
    currentSeries,
    setCurrentSeries,
    episodeScripts,
    viewAllSeries,
    allScenes,
    targetDuration,
    scriptStats,
    setScriptStats,
    seriesDuration,
    setSeriesDuration,
    seriesPages,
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
    // scenes actions
    handleScenesChange,
    handleSceneReorder,
    handleSceneClick,
    requestSceneFocus,
    // editor refs
    convertFormatRef,
    reorderEditorRef,
    formatEditorRef,
  }
}
