import { useNormalizedProjectStore } from '../store/useProjectStore'
import { useScriptStore, type Script } from '../store/scriptStore'
import { useToastStore } from '../store/toastStore'
import type { Project } from '../types/project'
import type { Scene } from '../types/scene'
import { safeGetLocalStorage, safeLocalStorageKeys, safeRemoveLocalStorage, safeSetLocalStorage } from '../utils/env'


interface ImportProjectPayload {
  schemaVersion?: number
  project?: {
    id?: unknown
    name?: unknown
    type?: unknown
    [key: string]: unknown
  }
  /** v2: полные скрипты с content/titlePage/development */
  scripts?: Array<Record<string, unknown>>
  scenes?: Array<{
    id?: unknown
    number?: unknown
    type?: unknown
    location?: unknown
    time?: unknown
    cast?: unknown
    pages?: unknown
  }>
}

function validateImportedData(raw: unknown): { project: Partial<Project>; scenes?: Scene[]; scripts?: Script[] } {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Некорректный формат JSON: ожидался объект')
  }

  const parsed = raw as ImportProjectPayload

  // 1. Валидация проекта
  if (!parsed.project || typeof parsed.project !== 'object') {
    throw new Error('Неверный формат: отсутствует объект project')
  }

  const proj = parsed.project
  if (typeof proj.name !== 'string' || proj.name.trim() === '') {
    throw new Error('Поле project.name обязательно и должно быть непустой строкой')
  }

  const VALID_TYPES: Project['type'][] = ['film', 'serial', 'ad', 'clip', 'other']
  if (!VALID_TYPES.includes(proj.type as Project['type'])) {
    throw new Error(`Поле project.type должно быть одним из: ${VALID_TYPES.join(', ')}`)
  }

  const restOfProj = { ...proj }
  delete restOfProj.id
  const validatedProject: Partial<Project> = {
    ...(restOfProj as Partial<Project>),
    name: proj.name.trim(),
    type: proj.type as Project['type'],
  }

  // T-323: санитизация — поля с неверным типом удаляем, импорт подставит
  // дефолты. Иначе мусор из JSON (строка вместо числа) протекал в стор
  // и undefined-поля затирали дефолты импорта при спреде.
  const NUM_PROJ_FIELDS = [
    'dailyOutput', 'plannedShootingDays', 'episodesCount', 'episodeDuration',
    'totalDuration', 'scriptProgress', 'castingProgress', 'locationsProgress',
    'scheduleProgress', 'shotDays', 'scheduledDays', 'callSheetsSent',
    'callSheetsConfirmed', 'locationsTotal', 'locationsApproved', 'locationsInScout',
    'shotMinutes', 'totalMinutes', 'conflicts', 'sortOrder',
  ] as const
  NUM_PROJ_FIELDS.forEach((f) => {
    const v = validatedProject[f]
    if (v !== undefined && (typeof v !== 'number' || !isFinite(v))) {
      delete validatedProject[f]
    }
  })
  if (validatedProject.shootingGroups !== undefined && ![1, 2, 3].includes(validatedProject.shootingGroups)) {
    delete validatedProject.shootingGroups
  }
  const VALID_STATUS: Project['status'][] = ['preproduction', 'shooting', 'postproduction', 'completed']
  if (validatedProject.status !== undefined && !VALID_STATUS.includes(validatedProject.status)) {
    delete validatedProject.status
  }
  const VALID_STORAGE: Project['cloudStorage'][] = ['none', 'yandex', 'vk', 'later']
  if (validatedProject.cloudStorage !== undefined && !VALID_STORAGE.includes(validatedProject.cloudStorage)) {
    delete validatedProject.cloudStorage
  }
  if (validatedProject.shootingDays !== undefined && !Array.isArray(validatedProject.shootingDays)) {
    delete validatedProject.shootingDays
  }
  if (validatedProject.tags !== undefined &&
      (!Array.isArray(validatedProject.tags) || !validatedProject.tags.every((t) => typeof t === 'string'))) {
    delete validatedProject.tags
  }
  ;(['isFavorite', 'isArchived', 'archiveOverride'] as const).forEach((f) => {
    if (validatedProject[f] !== undefined && typeof validatedProject[f] !== 'boolean') {
      delete validatedProject[f]
    }
  })
  // T-323: белый список ключей Project — посторонние поля (fontSize, timingSystem
  // и прочий мусор из чужого JSON) в стор не попадают
  const VALID_PROJ_KEYS = new Set<string>([
    'name', 'description', 'type', 'status', 'episodesCount', 'episodeDuration',
    'totalDuration', 'dailyOutput', 'shootingGroups', 'plannedShootingDays',
    'startDate', 'endDate', 'cloudStorage', 'createdAt', 'updatedAt',
    'lastOpenedAt', 'isFavorite', 'isArchived', 'archiveOverride', 'sortOrder',
    'storyDays', 'tags', 'scriptProgress', 'castingProgress', 'locationsProgress',
    'scheduleProgress', 'shotDays', 'scheduledDays', 'callSheetsSent',
    'callSheetsConfirmed', 'shootingDays', 'locationsTotal', 'locationsApproved',
    'locationsInScout', 'shotMinutes', 'totalMinutes', 'conflicts',
    'development', 'draftStatuses',
  ])
  Object.keys(validatedProject).forEach((k) => {
    if (!VALID_PROJ_KEYS.has(k)) delete (validatedProject as Record<string, unknown>)[k]
  })

  // 2. Валидация сцен (если есть)
  let validatedScenes: Scene[] | undefined
  if ('scenes' in parsed && parsed.scenes !== undefined) {
    if (!Array.isArray(parsed.scenes)) {
      throw new Error('Поле scenes должно быть массивом')
    }

    validatedScenes = parsed.scenes.map((scene, idx: number) => {
      if (!scene || typeof scene !== 'object') {
        throw new Error(`Сцена под индексом ${idx} не является объектом`)
      }

      const importedScene = scene as Record<string, unknown>

      if (typeof importedScene.id !== 'string' || importedScene.id.trim() === '') {
        throw new Error(`У сцены под индексом ${idx} отсутствует или некорректен id`)
      }

      if (typeof importedScene.number !== 'string' || (importedScene.number as string).trim() === '') {
        throw new Error(`У сцены ${importedScene.id} отсутствует или некорректен номер`)
      }

      // Валидируем и нормализуем тип сцены (ИНТ | ЭКСТ | ИНТ-ЭКСТ | ПАВ)
      let sceneType = importedScene.type
      if (typeof sceneType === 'string') {
        sceneType = sceneType.toUpperCase().trim()
        if (sceneType === 'INT') sceneType = 'ИНТ'
        if (sceneType === 'EXT') sceneType = 'ЭКСТ'
        if (sceneType === 'INT-EXT' || sceneType === 'INT/EXT' || sceneType === 'ИНТ/ЭКСТ') sceneType = 'ИНТ-ЭКСТ'
        if (sceneType === 'PAV' || sceneType === 'ПАВ') sceneType = 'ПАВ'
      }

      if (sceneType !== 'ИНТ' && sceneType !== 'ЭКСТ' && sceneType !== 'ИНТ-ЭКСТ' && sceneType !== 'ПАВ') {
        throw new Error(`У сцены ${importedScene.id} некорректный тип: ${importedScene.type}. Ожидалось ИНТ, ЭКСТ, ИНТ-ЭКСТ или ПАВ`)
      }

      if (typeof importedScene.location !== 'string') {
        throw new Error(`У сцены ${importedScene.id} поле location должно быть строкой`)
      }

      if (typeof importedScene.time !== 'string') {
        throw new Error(`У сцены ${importedScene.id} поле time должно быть строкой`)
      }

      if (!Array.isArray(importedScene.cast) || !(importedScene.cast as unknown[]).every((item: unknown) => typeof item === 'string')) {
        throw new Error(`У сцены ${importedScene.id} поле cast должно быть массивом строк`)
      }

      if (typeof importedScene.pages !== 'number' || isNaN(importedScene.pages as number) || (importedScene.pages as number) < 0) {
        throw new Error(`У сцены ${importedScene.id} поле pages должно быть положительным числом`)
      }

      return {
        id: importedScene.id as string,
        projectId: '', // будет заменено на id импортированного проекта
        number: (importedScene.number as string).trim(),
        type: sceneType as 'ИНТ' | 'ЭКСТ' | 'ИНТ-ЭКСТ' | 'ПАВ',
        location: (importedScene.location as string).trim(),
        sublocation: typeof importedScene.sublocation === 'string'
          ? importedScene.sublocation.trim()
          : undefined,
        time: (importedScene.time as string).trim(),
        cast: (importedScene.cast as string[]).map((c: string) => c.trim()).filter(Boolean),
        pages: importedScene.pages as number,
        manualDuration: typeof importedScene.manualDuration === 'number' && !isNaN(importedScene.manualDuration)
          ? importedScene.manualDuration
          : undefined,
      }
    })
  }

  // 3. Скрипты (v2) — сами скрипты с текстом сценария
  let validatedScripts: Script[] | undefined
  if (Array.isArray(parsed.scripts) && parsed.scripts.length > 0) {
    validatedScripts = parsed.scripts.map((raw, idx) => {
      const s = raw as Partial<Script>
      if (!s || typeof s !== 'object' || typeof s.title !== 'string') {
        throw new Error(`Скрипт под индексом ${idx} некорректен`)
      }
      // T-292: массивы внутри скрипта тоже валидируем — битый JSON не должен
      // ронять UI позже
      if (s.scenes !== undefined) {
        if (!Array.isArray(s.scenes)) {
          throw new Error(`У скрипта под индексом ${idx} поле scenes должно быть массивом`)
        }
        s.scenes.forEach((sc, j) => {
          const bad =
            !sc || typeof sc !== 'object' ||
            typeof (sc as { id?: unknown }).id !== 'string' || ((sc as { id: string }).id).trim() === '' ||
            typeof (sc as { number?: unknown }).number !== 'string' || ((sc as { number: string }).number).trim() === ''
          if (bad) {
            throw new Error(`Сцена ${j} скрипта под индексом ${idx} некорректна: нужны непустые строковые id и number`)
          }
        })
      }
      if (s.characters !== undefined && !Array.isArray(s.characters)) {
        throw new Error(`У скрипта под индексом ${idx} поле characters должно быть массивом`)
      }
      if (s.content !== undefined && typeof s.content !== 'string') {
        throw new Error(`У скрипта под индексом ${idx} поле content должно быть строкой`)
      }
      // T-323: enum/числовые поля скрипта — невалидные значения сбрасываем в undefined,
      // чтобы не протекали в стор (format/timingSystem/genreCoefficient/fontSize)
      const VALID_FORMATS = ['russian', 'hollywood', 'custom']
      const VALID_TIMING = ['page', 'character', 'flexible', 'manual']
      const out = { ...s } as Script
      if (out.format !== undefined && !VALID_FORMATS.includes(out.format)) delete (out as Partial<Script>).format
      if (out.timingSystem !== undefined && !VALID_TIMING.includes(out.timingSystem)) delete (out as Partial<Script>).timingSystem
      if (out.genreCoefficient !== undefined && (typeof out.genreCoefficient !== 'number' || !isFinite(out.genreCoefficient))) delete (out as Partial<Script>).genreCoefficient
      if (out.fontSize !== undefined && (typeof out.fontSize !== 'number' || !isFinite(out.fontSize))) delete (out as Partial<Script>).fontSize
      return {
        ...out,
        id: '', // будет перегенерирован при импорте — чужие id не сохраняем
        projectId: '',
      } as Script
    })
  }

  return { project: validatedProject, scenes: validatedScenes, scripts: validatedScripts }
}

export const projectService = {
  async getProjects(signal?: AbortSignal): Promise<Project[]> {
    try {
      useNormalizedProjectStore.getState().setLoading(true)
      // T-326: новая операция стирает прошлую ошибку — иначе экран ошибки
      // на HomePage не снимался до перезагрузки
      useNormalizedProjectStore.getState().setError(null)
      if (signal?.aborted) { throw new DOMException('Aborted', 'AbortError') }
      const { projects } = useNormalizedProjectStore.getState()
      return Object.values(projects)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error
      }
      useNormalizedProjectStore.getState().setError('Не удалось загрузить проекты')
      useToastStore.getState().showToast('Не удалось загрузить проекты', 'error')
      throw error
    } finally {
      useNormalizedProjectStore.getState().setLoading(false)
    }
  },

  async createProject(data: Partial<Project>, signal?: AbortSignal): Promise<Project> {
    try {
      useNormalizedProjectStore.getState().setLoading(true)
      // T-326: новая операция стирает прошлую ошибку — иначе экран ошибки
      // на HomePage не снимался до перезагрузки
      useNormalizedProjectStore.getState().setError(null)
      if (signal?.aborted) { throw new DOMException('Aborted', 'AbortError') }

      const newProject: Project = {
        name: data.name ?? 'Новый проект',
        type: data.type ?? 'film',
        status: data.status ?? 'preproduction',
        dailyOutput: data.dailyOutput ?? 3,
        shootingGroups: data.shootingGroups ?? 1,
        plannedShootingDays: data.plannedShootingDays ?? 30,
        cloudStorage: data.cloudStorage ?? 'none',
        scriptProgress: 0,
        castingProgress: 0,
        locationsProgress: 0,
        scheduleProgress: 0,
        shotDays: 0,
        scheduledDays: 0,
        callSheetsSent: 0,
        callSheetsConfirmed: 0,
        shootingDays: [],
        locationsTotal: 0,
        locationsApproved: 0,
        locationsInScout: 0,
        shotMinutes: 0,
        totalMinutes: 0,
        conflicts: 0,
        ...data,
        // T-323: id и метки времени — не от вызывающего: createProject не должен
        // принимать чужие id (коллизия в сторе) или поддельный createdAt
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }

      const existing = Object.values(useNormalizedProjectStore.getState().projects)
      useNormalizedProjectStore.getState().setProjects([...existing, newProject])

      return newProject
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') { throw error }
      useNormalizedProjectStore.getState().setError('Не удалось создать проект')
      useToastStore.getState().showToast('Не удалось создать проект', 'error')
      throw error
    } finally {
      useNormalizedProjectStore.getState().setLoading(false)
    }
  },

  async saveScenesBatch(projectId: string, scenes: Scene[], signal?: AbortSignal): Promise<void> {
    try {
      useNormalizedProjectStore.getState().setLoading(true)
      // T-326: новая операция стирает прошлую ошибку — иначе экран ошибки
      // на HomePage не снимался до перезагрузки
      useNormalizedProjectStore.getState().setError(null)
      if (signal?.aborted) { throw new DOMException('Aborted', 'AbortError') }
      const scopedScenes = scenes.map((s) => ({ ...s, projectId }))
      useNormalizedProjectStore.getState().setScenesBatch(scopedScenes)
      // Честный статус «Сохранено»: ждём реальной записи на диск,
      // иначе UI показывал бы «Сохранено» до фактической записи
      const { flushWrites } = await import('./storageService')
      // T-326: контент сценариев живёт в script-content:{id} — без flush
      // статус «Сохранено» мог опередить реальную запись текста
      const contentKeys = [...new Set(scopedScenes.map((s) => s.scriptId).filter((v): v is string => !!v))]
        .map((sid) => `script-content:${sid}`)
      await Promise.all([
        flushWrites('kinoplan-normalized-projects'),
        flushWrites('kinoplan-scripts'),
        ...contentKeys.map((k) => flushWrites(k)),
      ])
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') { throw error }
      useNormalizedProjectStore.getState().setError('Не удалось сохранить сцены')
      useToastStore.getState().showToast('Не удалось сохранить сцены', 'error')
      throw error
    } finally {
      useNormalizedProjectStore.getState().setLoading(false)
    }
  },

  async deleteProject(projectId: string, signal?: AbortSignal): Promise<void> {
    try {
      useNormalizedProjectStore.getState().setLoading(true)
      // T-326: новая операция стирает прошлую ошибку — иначе экран ошибки
      // на HomePage не снимался до перезагрузки
      useNormalizedProjectStore.getState().setError(null)
      if (signal?.aborted) { throw new DOMException('Aborted', 'AbortError') }
      useNormalizedProjectStore.getState().deleteProject(projectId)

      // Каскад: удаляем все сценарии проекта (самый тяжёлый контент — HTML)
      const { scripts, currentScriptId } = useScriptStore.getState()
      const orphanIds = scripts.filter((s) => s.projectId === projectId).map((s) => s.id)
      orphanIds.forEach((id) => useScriptStore.getState().deleteScript(id))
      if (currentScriptId && orphanIds.includes(currentScriptId)) {
        useScriptStore.setState({ currentScriptId: null })
      }

      // Удаляем черновики редактора из localStorage
      safeRemoveLocalStorage(`kinoplan_draft_${projectId}`)
      // T-328: только через safeLocalStorageKeys — прямой доступ к Storage API
      // (length/key) обходил safe-обёртки и не ловился arch:check
      const draftPrefix = `kinoplan_draft_${projectId}_s`
      safeLocalStorageKeys()
        .filter((key) => key.startsWith(draftPrefix))
        .forEach((key) => safeRemoveLocalStorage(key))
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') { throw error }
      useNormalizedProjectStore.getState().setError('Не удалось удалить проект')
      useToastStore.getState().showToast('Не удалось удалить проект', 'error')
      throw error
    } finally {
      useNormalizedProjectStore.getState().setLoading(false)
    }
  },

  // Удаление с возможностью отмены: снапшот → удаление → тост «Отменить» (10 сек)
  async deleteProjectWithUndo(projectId: string, signal?: AbortSignal): Promise<void> {
    // T-270: тексты живут в script-content:{id} и лениво грузятся — снапшот
    // без content при undo потерял бы ВСЕ тексты проекта. Догружаем до удаления.
    await Promise.all(
      useScriptStore.getState().scripts
        .filter((s) => s.projectId === projectId)
        .map((s) => useScriptStore.getState().ensureContentLoaded(s.id))
    )
    // Нельзя удалять то, что не сможем восстановить
    const { contentErrors } = useScriptStore.getState()
    const unreadable = useScriptStore.getState().scripts
      .filter((s) => s.projectId === projectId && contentErrors[s.id])
    if (unreadable.length) {
      useToastStore.getState().showToast('Не удалось прочитать тексты сценариев — удаление отменено', 'error')
      throw new Error('Не удалось прочитать тексты сценариев — удаление отменено')
    }

    const proj = useNormalizedProjectStore.getState().projects[projectId]
    const normScenes = useNormalizedProjectStore.getState().scenes
    const scenesSnapshot = Object.values(normScenes).filter((s) => s.projectId === projectId)
    const scriptState = useScriptStore.getState()
    const scriptsSnapshot = scriptState.scripts.filter((s) => s.projectId === projectId)
    const prevScriptId = scriptState.currentScriptId

    // Снапшот черновиков редактора из localStorage
    const draftSnapshot: Record<string, string> = {}
    for (const key of safeLocalStorageKeys()) {
      if (key.startsWith(`kinoplan_draft_${projectId}`)) {
        const v = safeGetLocalStorage(key)
        if (v !== null) draftSnapshot[key] = v
      }
    }

    await this.deleteProject(projectId, signal)

    useToastStore.getState().showToast(`Проект «${proj?.name ?? ''}» удалён`, 'info', 10000, {
      label: 'Отменить',
      onClick: () => {
        if (proj) {
          useNormalizedProjectStore.setState((state) => ({
            projects: { ...state.projects, [proj.id]: proj },
            scenes: {
              ...state.scenes,
              ...Object.fromEntries(scenesSnapshot.map((s) => [s.id, s])),
            },
          }))
        }
        scriptsSnapshot.forEach((s) => useScriptStore.getState().addScript(s))
        if (prevScriptId) useScriptStore.setState({ currentScriptId: prevScriptId })
        Object.entries(draftSnapshot).forEach(([k, v]) => safeSetLocalStorage(k, v))
        useToastStore.getState().showToast('Проект восстановлен', 'success')
      },
    })
  },

  async updateScene(sceneId: string, updates: Partial<Scene>, signal?: AbortSignal): Promise<void> {
    // T-21: снимок источника до записи — при ошибке откатываем оба стора
    const scriptStore = useScriptStore.getState()
    const owner = scriptStore.scripts.find((s) => s.scenes?.some((sc) => sc.id === sceneId))
    const prevScenes = owner?.scenes
    try {
      useNormalizedProjectStore.getState().setError(null)
      // SSoT: источник — scriptStore (script.scenes), normalized — проекция.
      // Сначала пишем в источник, иначе следующая синхронизация редактора затрёт правку.
      if (owner && prevScenes) {
        scriptStore.updateScript(owner.id, {
          scenes: prevScenes.map((sc) => (sc.id === sceneId ? { ...sc, ...updates } : sc)),
        })
      }
      useNormalizedProjectStore.getState().updateScene(sceneId, updates)
      if (signal?.aborted) { throw new DOMException('Aborted', 'AbortError') }
      useNormalizedProjectStore.getState().commitScene(sceneId)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') { throw error }
      if (owner && prevScenes) {
        scriptStore.updateScript(owner.id, { scenes: prevScenes })
      }
      useNormalizedProjectStore.getState().revertScene(sceneId)
      useNormalizedProjectStore.getState().setError('Не удалось сохранить сцену')
      useToastStore.getState().showToast('Не удалось сохранить сцену', 'error')
      throw error
    }
  },

  async exportProjectToJSON(projectId: string): Promise<string> {
    try {
      useNormalizedProjectStore.getState().setError(null)
      const { projects, scenes } = useNormalizedProjectStore.getState()
      const project = projects[projectId]
      if (!project) {
        throw new Error('Проект не найден')
      }
      const projectScenes = Object.values(scenes).filter((s) => s.projectId === projectId)
      // T-35: контент — в отдельных документах; догружаем всё, что ещё не поднято
      await Promise.all(
        useScriptStore.getState().scripts
          .filter((s) => s.projectId === projectId)
          .map((s) => useScriptStore.getState().ensureContentLoaded(s.id))
      )
      // T-272: частичный бэкап запрещён — текст не прочитался → отменяем экспорт целиком
      const { contentErrors } = useScriptStore.getState()
      const unreadable = useScriptStore.getState().scripts
        .filter((s) => s.projectId === projectId && contentErrors[s.id])
      if (unreadable.length) {
        throw new Error(
          `Не удалось прочитать тексты сценариев: ${unreadable.map((s) => s.title).join(', ')}. ` +
          'Экспорт отменён — повторите после перезагрузки'
        )
      }
      const projectScripts = useScriptStore.getState().scripts.filter((s) => s.projectId === projectId)
      const exportData = {
        schemaVersion: 2,
        project,
        scripts: projectScripts,
        scenes: projectScenes,
        exportedAt: new Date().toISOString(),
      }
      return JSON.stringify(exportData, null, 2)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') { throw error }
      useNormalizedProjectStore.getState().setError('Не удалось экспортировать проект')
      useToastStore.getState().showToast('Не удалось экспортировать проект', 'error')
      throw error
    }
  },

  async importProjectFromJSON(jsonString: string, signal?: AbortSignal): Promise<Project> {
    try {
      useNormalizedProjectStore.getState().setLoading(true)
      // T-326: новая операция стирает прошлую ошибку — иначе экран ошибки
      // на HomePage не снимался до перезагрузки
      useNormalizedProjectStore.getState().setError(null)
      if (signal?.aborted) { throw new DOMException('Aborted', 'AbortError') }

      const parsed = JSON.parse(jsonString)
      const { project: validatedProj, scenes: validatedScenes, scripts: validatedScripts } = validateImportedData(parsed)

      const importedProject: Project = {
        // Дефолты обязательных полей — защита от минимального JSON (краш Dashboard на shootingDays)
        dailyOutput: 0, shootingGroups: 1, plannedShootingDays: 0,
        scriptProgress: 0, castingProgress: 0, locationsProgress: 0, scheduleProgress: 0,
        shotDays: 0, scheduledDays: 0, callSheetsSent: 0, callSheetsConfirmed: 0,
        shootingDays: [], locationsTotal: 0, locationsApproved: 0, locationsInScout: 0,
        shotMinutes: 0, totalMinutes: 0, conflicts: 0, cloudStorage: 'none',
        ...validatedProj,
        // T-323: status обязателен — невалидный из файла заменяем дефолтом
        status: validatedProj.status ?? 'preproduction',
        id: crypto.randomUUID(),
        createdAt: validatedProj.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as Project

      const existing = Object.values(useNormalizedProjectStore.getState().projects)
      useNormalizedProjectStore.getState().setProjects([...existing, importedProject])

      // Скрипты импортируем с новыми id — они несут текст сценария
      if (validatedScripts && validatedScripts.length > 0) {
        const { addScript } = useScriptStore.getState()

        // T-96: регенерируем data-scene-id с КАРТОЙ old→new (глобальной на все
        // скрипты — sceneLinks могут пересекать серии), затем ремапим ссылки:
        // scenes[].id, actMarkers, sceneGroups, sceneLinks
        const sceneIdMap = new Map<string, string>()
        const contentsWithNewIds = validatedScripts.map((s) =>
          s.content?.replace(/data-scene-id="([^"]*)"/g, (_m, oldId: string) => {
            if (!sceneIdMap.has(oldId)) sceneIdMap.set(oldId, crypto.randomUUID())
            return `data-scene-id="${sceneIdMap.get(oldId)}"`
          }),
        )
        const remapId = (id: string) => sceneIdMap.get(id) ?? `${id}-imp-${importedProject.id}`

        validatedScripts.forEach((s, i) => {
          const scenes = s.scenes?.map((sc) => ({
            ...sc,
            id: remapId(sc.id),
            projectId: importedProject.id,
          }))
          const actMarkers = s.actMarkers
            ? Object.fromEntries(Object.entries(s.actMarkers).map(([k, v]) => [k, remapId(v)]))
            : s.actMarkers
          const sceneGroups = s.sceneGroups?.map((g) => ({
            ...g,
            id: crypto.randomUUID(),
            sceneIds: g.sceneIds.map(remapId).filter((id) => scenes?.some((sc) => sc.id === id) ?? true),
          }))
          const sceneLinks = s.sceneLinks?.map((l) => ({
            ...l,
            id: crypto.randomUUID(),
            from: remapId(l.from),
            to: remapId(l.to),
          }))
          addScript({
            ...s,
            content: contentsWithNewIds[i],
            scenes,
            actMarkers,
            sceneGroups,
            sceneLinks,
            id: crypto.randomUUID(),
            projectId: importedProject.id,
          })
        })
      }

      // Нормализованные сцены — только если скриптов нет (они регенерируются при открытии)
      if ((!validatedScripts || validatedScripts.length === 0) && validatedScenes && validatedScenes.length > 0) {
        const importedScenes = validatedScenes.map((s) => ({
          ...s,
          // Уникальные id — scene-1 из файла не должна перезаписать scene-1 другого проекта
          id: `${s.id}-imp-${importedProject.id}`,
          projectId: importedProject.id,
        }))
        const { scenes: existingScenes } = useNormalizedProjectStore.getState()
        useNormalizedProjectStore.getState().setScenesBatch([
          ...Object.values(existingScenes),
          ...importedScenes,
        ])
      }

      return importedProject
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') { throw error }
      useNormalizedProjectStore.getState().setError('Не удалось импортировать проект')
      useToastStore.getState().showToast('Не удалось импортировать проект', 'error')
      throw error
    } finally {
      useNormalizedProjectStore.getState().setLoading(false)
    }
  },
}
