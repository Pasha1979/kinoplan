import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Settings, Film, Search, Upload, Star, ArrowUpDown, X, FolderOpen, Tag, Copy, Download, Archive, ArchiveRestore, Trash2, HelpCircle, FlaskConical } from 'lucide-react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy } from '@dnd-kit/sortable'
import { useNormalizedProjectStore } from '../../store/useProjectStore'
import { useToastStore } from '../../store/toastStore'
import { projectService } from '../../services/projectService'
import { createDemoProject } from '../../services/demoProjectService'
import { useUiStore } from '../../store/uiStore'
import { browserFS, FileSelectionCancelled } from '../../adapters/BrowserFS'
import ProjectCard, { TYPE_LABELS, STATUS_LABELS, getOverallProgress } from './ProjectCard'
import FilterDropdown from './FilterDropdown'
import SortableCard from './SortableCard'
import ContextMenu from './ContextMenu'
import TagEditor from './TagEditor'
import HelpModal from '../../components/HelpModal'
import { useHelpRequest } from '../../help/openHelp'
import { runHotkeyDispatch } from '../../hotkeys/registry'
import CreateProjectModal from './CreateProjectModal'
import type { Project } from '../../types/project'

type TabKey = 'all' | 'favorites' | 'recent' | 'archive'
type SortBy = 'updated' | 'name' | 'created' | 'progress' | 'manual'

const SORT_OPTIONS = [
  { value: 'updated', label: 'Сначала изменённые' },
  { value: 'name', label: 'По названию (А–Я)' },
  { value: 'created', label: 'По дате создания' },
  { value: 'progress', label: 'По прогрессу' },
  { value: 'manual', label: 'Свой порядок' },
]

const TYPE_OPTIONS = [
  { value: 'all', label: 'Все типы' },
  ...Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
]

// Авто-архив: завершённые или старше 24 месяцев (T-294 — единый хелпер
// для бейджей и списка, раньше дублировался и счётчик «Все» расходился)
export const isAutoArchived = (p: Project) =>
  p.archiveOverride ?? (!!p.isArchived || p.status === 'completed' ||
  (p.updatedAt ? Date.now() - new Date(p.updatedAt).getTime() > 24 * 30.44 * 864e5 : false))

// T-293: «Дублировать» = проверенный export→import round-trip —
// раньше копировалась только карточка без сценариев и сцен
export async function duplicateProjectData(project: Project): Promise<void> {
  const json = await projectService.exportProjectToJSON(project.id)
  const obj = JSON.parse(json) as { project: { name: string } }
  obj.project.name = `${project.name} (копия)`
  await projectService.importProjectFromJSON(JSON.stringify(obj))
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'Все статусы' },
  ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
]

// Обёртка блока: раньше применяла пиксельные смещения/размеры (APPLIED_LAYOUT), собранные
// под один экран, — на других разрешениях блоки плыли и перекрывались. Теперь раскладка
// только адаптивная (flex/grid), а компонент на уровне модуля — не ремаунтится при рендере.
function LB({ className, style, children }: { id: string; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  return <div className={className} style={style}>{children}</div>
}

export default function HomePage() {
  const navigate = useNavigate()
  const { projects, isLoading, error, toggleFavorite, updateLastOpenedAt, updateProject, reorderProjects } = useNormalizedProjectStore()
  const { theme, toggleTheme } = useUiStore()
  const { showToast } = useToastStore()
  const [showModal, setShowModal] = useState(false)
  const [search, setSearch] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [activeTab, setActiveTab] = useState<TabKey>('all')
  const [sortBy, setSortBy] = useState<SortBy>('updated')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState('all')
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; project: Project } | null>(null)
  const [tagEditor, setTagEditor] = useState<{ x: number; y: number; project: Project } | null>(null)
  const [showHelp, setShowHelp] = useState(false)
  const [helpRequest, setHelpRequest] = useState<{ pageId: string; anchor?: string } | null>(null)
  // Deep-link: openHelp(pageId, anchor) из любого места приложения
  useHelpRequest(useCallback((req) => { setHelpRequest(req); setShowHelp(true) }, []))
  const [cardWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('kinoplan_card_width'))
    return saved >= 180 && saved <= 640 ? saved : 403 // дефолт выбран пользователем
  })
  const [cardHeight] = useState<number>(() => {
    const saved = Number(localStorage.getItem('kinoplan_card_height'))
    return saved >= 140 && saved <= 700 ? saved : 210 // дефолт выбран пользователем
  })
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  )

  const projectList = useMemo(() => Object.values(projects), [projects])

  // Бейдж «Все» — только неархивные (как и список на этой вкладке)
  const allCount = useMemo(() => projectList.filter((p) => !isAutoArchived(p)).length, [projectList])

  // Количество недавно открытых проектов (за 6 месяцев, без архива)
  const recentCount = useMemo(() => {
    const sixMonthsAgo = Date.now() - 6 * 30.44 * 864e5
    return projectList.filter((p: Project) => p.lastOpenedAt && !isAutoArchived(p) && new Date(p.lastOpenedAt).getTime() > sixMonthsAgo).length
  }, [projectList])

  const archiveCount = useMemo(() => {
    return projectList.filter(isAutoArchived).length
  }, [projectList])

  // Все уникальные теги для фильтра
  const allTags = useMemo(() => {
    const set = new Set<string>()
    projectList.forEach((p: Project) => p.tags?.forEach((t) => set.add(t)))
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'))
  }, [projectList])

  const tagOptions = useMemo(() => [
    { value: 'all', label: 'Все теги' },
    ...allTags.map((t) => ({ value: t, label: t })),
  ], [allTags])

  const hasActiveFilters = typeFilter !== 'all' || statusFilter !== 'all' || tagFilter !== 'all'

  // Размер карточек сохранён в localStorage (меняется через режим макета)
  const gridStyle = { gridTemplateColumns: `repeat(auto-fill, minmax(${cardWidth}px, 1fr))` }
  const gridClass = 'grid gap-4'


  const resetFilters = () => {
    setTypeFilter('all')
    setStatusFilter('all')
    setTagFilter('all')
  }

  // Фильтрация по вкладкам, поиску, типу, статусу и тегу + сортировка
  const displayProjects = useMemo(() => {
    let filtered = projectList.filter((p: Project) =>
      p.name.toLowerCase().includes(search.toLowerCase())
    )

    // Архив показывается только на своей вкладке
    if (activeTab === 'archive') {
      filtered = filtered.filter(isAutoArchived)
    } else {
      filtered = filtered.filter((p: Project) => !isAutoArchived(p))
    }

    if (typeFilter !== 'all') {
      filtered = filtered.filter((p: Project) => p.type === typeFilter)
    }
    if (statusFilter !== 'all') {
      filtered = filtered.filter((p: Project) => p.status === statusFilter)
    }
    if (tagFilter !== 'all') {
      filtered = filtered.filter((p: Project) => p.tags?.includes(tagFilter))
    }

    if (activeTab === 'favorites') {
      filtered = filtered.filter((p: Project) => p.isFavorite)
    }

    if (activeTab === 'recent') {
      // Только открытые за последние 6 месяцев
      const sixMonthsAgo = Date.now() - 6 * 30.44 * 864e5
      return filtered
        .filter((p: Project) => p.lastOpenedAt && new Date(p.lastOpenedAt).getTime() > sixMonthsAgo)
        .sort((a: Project, b: Project) =>
          new Date(b.lastOpenedAt!).getTime() - new Date(a.lastOpenedAt!).getTime()
        )
    }

    const bySort = (a: Project, b: Project): number => {
      switch (sortBy) {
        case 'name':
          return a.name.localeCompare(b.name, 'ru')
        case 'created':
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        case 'progress':
          return getOverallProgress(b) - getOverallProgress(a)
        case 'manual':
          return (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9)
            || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        default:
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      }
    }

    // Избранные всегда сверху (кроме ручного порядка), затем выбранная сортировка
    return filtered.sort((a: Project, b: Project) => {
      if (sortBy !== 'manual') {
        const fav = Number(b.isFavorite ?? false) - Number(a.isFavorite ?? false)
        if (fav !== 0) return fav
      }
      return bySort(a, b)
    })
  }, [projectList, search, activeTab, sortBy, typeFilter, statusFilter, tagFilter])

  const cardsToShow = displayProjects
  const cardOpen = (p: Project) => handleOpen(p)
  const cardDelete = (p: Project) => handleDelete(p.id)
  const cardExport = (p: Project) => handleExport(p.id, p.name)
  const cardFav = (p: Project) => toggleFavorite(p.id)

  // Drag-and-drop доступен на вкладке «Все» в ручном порядке без фильтров
  const isDraggable = activeTab === 'all' && sortBy === 'manual' && !search && !hasActiveFilters

  // Локальный порядок карточек (включая тестовые) — override после drag
  const [cardOrder, setCardOrder] = useState<string[]>([])
  const orderedCards = useMemo(() => {
    const byId = new Map(cardsToShow.map((p) => [p.id, p]))
    const ordered = cardOrder.map((id) => byId.get(id)).filter((p): p is Project => !!p)
    return ordered.length === cardsToShow.length ? ordered : cardsToShow
  }, [cardOrder, cardsToShow])

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const ids = orderedCards.map((p) => p.id)
    const from = ids.indexOf(active.id as string)
    const to = ids.indexOf(over.id as string)
    if (from === -1 || to === -1) return
    const newOrder = arrayMove(ids, from, to)
    setCardOrder(newOrder)
    reorderProjects(newOrder.filter((id) => !id.startsWith('dummy-')))
  }

  useEffect(() => {
    projectService.getProjects()
  }, [])

  // F1 — справка по главной странице (диспетчер по реестру)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => runHotkeyDispatch(e, {
      'home.help': { run: () => setShowHelp(true) },
    })
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const handleCreate = async (data: Partial<Project>) => {
    const created = await projectService.createProject(data)
    setShowModal(false)
    updateLastOpenedAt(created.id)
    navigate(`/project/${created.id}`)
  }

  const handleOpen = (project: Project) => {
    updateLastOpenedAt(project.id)
    navigate(`/project/${project.id}`)
  }

  // T-175: «Продолжить» — сценарий на последней вкладке проекта
  const handleContinue = (project: Project) => {
    updateLastOpenedAt(project.id)
    const last = useUiStore.getState().lastScriptTabByProject[project.id]
    useUiStore.getState().setPendingScriptTab(last || 'text')
    navigate(`/project/${project.id}/script`)
  }

  const handleDelete = async (id: string) => {
    // T-325: deleteProjectWithUndo может реджектиться — без catch был
    // unhandled rejection и молчаливый провал удаления.
    // T-326: сервис уже показывает конкретный тост — общий здесь дублировал его
    try {
      await projectService.deleteProjectWithUndo(id)
    } catch {
      // ошибка уже показана сервисом
    }
  }

  // T-160: демо-проект — одна кнопка, открывает сразу сценарий
  const [isCreatingDemo, setIsCreatingDemo] = useState(false)
  const handleCreateDemo = async () => {
    if (isCreatingDemo) return
    setIsCreatingDemo(true)
    try {
      const project = await createDemoProject()
      updateLastOpenedAt(project.id)
      useUiStore.getState().setPendingScriptTab('text')
      navigate(`/project/${project.id}/script`)
    } catch {
      showToast('Не удалось создать демо-проект', 'error')
    } finally {
      setIsCreatingDemo(false)
    }
  }

  const handleDuplicate = async (project: Project) => {
    try {
      await duplicateProjectData(project)
      showToast('Проект продублирован', 'success')
    } catch {
      showToast('Не удалось продублировать проект', 'error')
    }
  }

  const handleToggleArchive = (project: Project) => {
    // T-316: решение по isAutoArchived, а не по ручному флагу — иначе
    // completed/старый проект «возвращался» только на словах
    const wasArchived = isAutoArchived(project)
    updateProject(project.id, wasArchived
      ? { isArchived: false, archiveOverride: false }
      : { isArchived: true, archiveOverride: true })
    showToast(wasArchived ? 'Проект возвращён из архива' : 'Проект перемещён в архив', 'info')
  }

  const menuItems = contextMenu ? [
    {
      label: 'Открыть',
      icon: <FolderOpen size={14} />,
      onClick: () => handleOpen(contextMenu.project),
    },
    {
      label: contextMenu.project.isFavorite ? 'Убрать из избранного' : 'В избранное',
      icon: <Star size={14} fill={contextMenu.project.isFavorite ? 'currentColor' : 'none'} />,
      onClick: () => toggleFavorite(contextMenu.project.id),
    },
    {
      label: 'Теги…',
      icon: <Tag size={14} />,
      onClick: () => setTagEditor({ x: contextMenu.x, y: contextMenu.y, project: contextMenu.project }),
    },
    {
      label: 'Дублировать',
      icon: <Copy size={14} />,
      onClick: () => { void handleDuplicate(contextMenu.project) },
    },
    {
      label: 'Экспорт',
      icon: <Download size={14} />,
      onClick: () => { void handleExport(contextMenu.project.id, contextMenu.project.name) },
    },
    {
      label: isAutoArchived(contextMenu.project) ? 'Вернуть из архива' : 'В архив',
      icon: isAutoArchived(contextMenu.project) ? <ArchiveRestore size={14} /> : <Archive size={14} />,
      onClick: () => handleToggleArchive(contextMenu.project),
    },
    {
      label: 'Удалить',
      icon: <Trash2 size={14} />,
      danger: true,
      onClick: () => {
        if (confirm(`Удалить проект "${contextMenu.project.name}"? 10 секунд можно отменить в уведомлении.`)) {
          void handleDelete(contextMenu.project.id)
        }
      },
    },
  ] : []

  const handleExport = async (projectId: string, projectName: string) => {
    if (isExporting) return
    setIsExporting(true)
    try {
      const json = await projectService.exportProjectToJSON(projectId)
      const filename = `${projectName.replace(/[^a-zа-яё0-9]/gi, '_')}.json`
      await browserFS.downloadFile(filename, json, 'application/json')
      showToast('Проект экспортирован', 'success')
    } catch {
      showToast('Не удалось экспортировать проект', 'error')
    } finally {
      setIsExporting(false)
    }
  }

  const handleImportClick = async () => {
    if (isImporting) return
    setIsImporting(true)
    try {
      const text = await browserFS.uploadFile('.json')
      const imported = await projectService.importProjectFromJSON(text)
      updateLastOpenedAt(imported.id)
      navigate(`/project/${imported.id}`)
      showToast('Проект импортирован', 'success')
    } catch (e) {
      // T-326: отмена диалога выбора файла — не ошибка
      if (e instanceof FileSelectionCancelled) return
      showToast('Не удалось импортировать проект', 'error')
    } finally {
      setIsImporting(false)
    }
  }

  return (
    <div className={`home-root h-screen flex flex-col ${theme === 'dark' ? 'bg-[#0d0d1a] text-white' : 'bg-gray-50 text-gray-900'}`}>
      {/* Верхняя панель */}
      <header className={`sticky top-0 z-30 flex items-center justify-between px-6 h-16 border-b ${
        theme === 'dark' ? 'bg-[#0d0d1a]/80 border-white/8 backdrop-blur-md' : 'bg-white border-gray-200'
      }`}>
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-red-600 flex items-center justify-center">
            <Film size={16} className="text-white" />
          </div>
          <span className={`font-bold text-lg ${theme === 'dark' ? 'text-white' : 'text-gray-900'}`}>
            КиноПлан
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Кнопка Импорт */}
          <button
            onClick={handleImportClick}
            disabled={isImporting}
            className={`w-9 h-9 flex items-center justify-center rounded-xl transition-colors ${
              theme === 'dark'
                ? 'text-gray-400 hover:text-white hover:bg-white/8 disabled:opacity-50'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-50'
            }`}
            title="Импорт проекта">
            <Upload size={18} />
          </button>
          {/* Переключатель темы */}
          <button
            onClick={toggleTheme}
            className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
              theme === 'dark'
                ? 'border-white/10 text-gray-400 hover:border-white/20 hover:text-gray-300'
                : 'border-gray-200 text-gray-500 hover:border-gray-300'
            }`}
          >
            {theme === 'dark' ? '☀️ Светлая' : '🌙 Тёмная'}
          </button>
          {/* Помощь по разделу */}
          <button
            onClick={() => setShowHelp(true)}
            className={`w-9 h-9 flex items-center justify-center rounded-xl transition-colors ${
              theme === 'dark'
                ? 'text-gray-400 hover:text-white hover:bg-white/8'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
            }`}
            title="Помощь (F1)">
            <HelpCircle size={18} />
          </button>
          {/* T-325: заглушка — раздел настроек появится в следующих версиях */}
          <button
            onClick={() => showToast('Настройки приложения будут реализованы позже', 'info')}
            className={`w-9 h-9 flex items-center justify-center rounded-xl transition-colors ${
              theme === 'dark'
                ? 'text-gray-400 hover:text-white hover:bg-white/8'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
            }`}>
            <Settings size={18} />
          </button>
        </div>
      </header>

      {/* Основной контент */}
      <main className="flex-1 flex flex-col px-8 py-8 max-w-7xl mx-auto w-full">
        {isLoading && projectList.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <span className={`text-sm ${theme === 'dark' ? 'text-gray-500' : 'text-gray-400'}`}>Загрузка...</span>
          </div>
        ) : error ? (
          <div className="flex-1 flex items-center justify-center">
            <span className="text-sm text-red-400">{error}</span>
          </div>
        ) : projectList.length === 0 ? (
          /* Приветственный экран — первый запуск */
          <div className="flex-1 flex flex-col items-center justify-center text-center pb-24">
            <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-orange-500/20 to-red-500/20 border border-orange-500/20 flex items-center justify-center mb-6">
              <Film size={36} className="text-orange-400" />
            </div>
            <h2 className={`text-2xl font-semibold mb-3 ${theme === 'dark' ? 'text-white' : 'text-gray-900'}`}>
              У вас пока нет проектов
            </h2>
            <p className={`text-base mb-8 max-w-sm ${theme === 'dark' ? 'text-gray-400' : 'text-gray-500'}`}>
              Создайте первый проект и начните планировать производство
            </p>
            <button
              onClick={() => setShowModal(true)}
              className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-400 hover:to-red-400 text-white rounded-2xl font-semibold text-base transition-all shadow-lg shadow-orange-500/20 hover:shadow-orange-500/50 hover:shadow-orange-500/40 hover:-translate-y-0.5 active:translate-y-0"
            >
              <Plus size={20} />
              Создать первый проект
            </button>
            <button
              onClick={() => void handleCreateDemo()}
              disabled={isCreatingDemo}
              className={`mt-4 flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                theme === 'dark'
                  ? 'border border-white/15 text-gray-300 hover:border-orange-500/40 hover:text-white hover:bg-white/5'
                  : 'border border-gray-300 text-gray-600 hover:border-orange-400 hover:text-gray-900 hover:bg-gray-50'
              } ${isCreatingDemo ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <FlaskConical size={16} />
              {isCreatingDemo ? 'Создаём демо…' : 'Попробовать демо-проект'}
            </button>
            <p className={`mt-3 text-xs ${theme === 'dark' ? 'text-gray-600' : 'text-gray-400'}`}>
              Готовый пример: 15 сцен, все вкладки заполнены
            </p>
          </div>
        ) : (
          <>
            {/* Горизонтальные вкладки */}
            <div className="flex items-center justify-between gap-4 flex-wrap mb-10">
              <div className="flex items-center gap-3 flex-wrap">
                <LB id="tab-all">
                <button
                  onClick={() => setActiveTab('all')}
                  className={`w-full h-full px-2 py-1 rounded-xl text-xs font-medium transition-colors ${
                    activeTab === 'all'
                      ? 'bg-orange-500 text-white'
                      : theme === 'dark'
                        ? 'text-gray-400 hover:text-white hover:bg-white/5 hover:shadow-lg hover:shadow-orange-500/25'
                        : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  Все <span className={`ml-1 text-[10px] opacity-70`}>{allCount}</span>
                </button>
                </LB>
                <LB id="tab-fav">
                <button
                  onClick={() => setActiveTab('favorites')}
                  className={`w-full h-full px-2 py-1 rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1 ${
                    activeTab === 'favorites'
                      ? 'bg-orange-500 text-white'
                      : theme === 'dark'
                        ? 'text-gray-400 hover:text-white hover:bg-white/5 hover:shadow-lg hover:shadow-orange-500/25'
                        : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <Star size={12} fill={activeTab === 'favorites' ? 'currentColor' : 'none'} />
                  Избранное <span className={`ml-1 text-[10px] opacity-70`}>{projectList.filter(p => p.isFavorite && !isAutoArchived(p)).length}</span>
                </button>
                </LB>
                <LB id="tab-recent">
                <button
                  onClick={() => setActiveTab('recent')}
                  className={`w-full h-full px-2 py-1 rounded-xl text-xs font-medium transition-colors ${
                    activeTab === 'recent'
                      ? 'bg-orange-500 text-white'
                      : theme === 'dark'
                        ? 'text-gray-400 hover:text-white hover:bg-white/5 hover:shadow-lg hover:shadow-orange-500/25'
                        : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  Недавние <span className={`ml-1 text-[10px] opacity-70`}>{recentCount}</span>
                </button>
                </LB>
                <LB id="tab-archive">
                <button
                  onClick={() => setActiveTab('archive')}
                  className={`w-full h-full px-2 py-1 rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-1 ${
                    activeTab === 'archive'
                      ? 'bg-orange-500 text-white'
                      : theme === 'dark'
                        ? 'text-gray-400 hover:text-white hover:bg-white/5 hover:shadow-lg hover:shadow-orange-500/25'
                        : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <Archive size={12} />
                  Архив <span className={`ml-1 text-[10px] opacity-70`}>{archiveCount}</span>
                </button>
                </LB>
              </div>
              <div className="flex items-center gap-3">
                <LB id="btn-import">
                <button
                  onClick={handleImportClick}
                  disabled={isImporting}
                  className={`flex items-center gap-2 px-5 py-3 rounded-xl font-medium text-sm transition-colors border disabled:opacity-50 ${
                    theme === 'dark'
                      ? 'border-white/15 text-gray-300 hover:border-orange-500/40 hover:text-white hover:shadow-lg hover:shadow-orange-500/25'
                      : 'border-gray-200 text-gray-600 hover:border-orange-400 hover:text-gray-900'
                  }`}
                >
                  <Upload size={16} />
                  Импорт
                </button>
                </LB>
                <LB id="btn-new">
                <button
                  onClick={() => setShowModal(true)}
                  className="flex items-center gap-2 px-5 py-3 rounded-xl font-medium text-sm transition-colors bg-gradient-to-r from-orange-500 to-red-500 text-white hover:from-orange-400 hover:to-red-400 shadow-lg shadow-orange-500/20 hover:shadow-orange-500/50"
                >
                  <Plus size={20} />
                  Новый проект
                </button>
                </LB>
                <LB id="btn-demo">
                <button
                  onClick={() => void handleCreateDemo()}
                  disabled={isCreatingDemo}
                  className={`flex items-center gap-2 px-4 py-3 rounded-xl font-medium text-sm transition-colors ${
                    theme === 'dark'
                      ? 'border border-white/10 text-gray-300 hover:border-orange-500/40 hover:text-white hover:bg-white/5'
                      : 'border border-gray-200 text-gray-600 hover:border-orange-400 hover:text-gray-800 hover:bg-gray-50'
                  } ${isCreatingDemo ? 'opacity-50 cursor-not-allowed' : ''}`}
                  title="Создать демо-проект с готовым сценарием"
                >
                  <FlaskConical size={16} />
                  {isCreatingDemo ? 'Создаём…' : 'Демо'}
                </button>
                </LB>
              </div>
            </div>

            {/* Поиск + сортировка + фильтры */}
            <div className="flex items-center gap-3 flex-wrap mb-12">
              <LB id="search" className="relative flex-1 min-w-[220px] max-w-md">
                <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Найти проект..."
                  className={`w-full pl-12 pr-4 py-3 rounded-xl text-sm border focus:outline-none transition-colors ${
                    theme === 'dark'
                      ? 'bg-white/5 border-white/10 text-white placeholder-gray-600 focus:border-orange-500/40'
                      : 'bg-white border-gray-200 text-gray-900 placeholder-gray-400 focus:border-orange-400'
                  }`}
                />
              </LB>

              {activeTab !== 'recent' && (
                <LB id="sort">
                <FilterDropdown
                  icon={<ArrowUpDown size={14} />}
                  options={SORT_OPTIONS}
                  value={sortBy}
                  onChange={(v) => setSortBy(v as SortBy)}
                />
                </LB>
              )}
              <LB id="filter-type">
              <FilterDropdown
                options={TYPE_OPTIONS}
                value={typeFilter}
                onChange={setTypeFilter}
                highlight={typeFilter !== 'all'}
              />
              </LB>
              <LB id="filter-status">
              <FilterDropdown
                options={STATUS_OPTIONS}
                value={statusFilter}
                onChange={setStatusFilter}
                highlight={statusFilter !== 'all'}
              />
              </LB>
              {allTags.length > 0 && (
                <LB id="filter-tag">
                <FilterDropdown
                  icon={<Tag size={14} />}
                  options={tagOptions}
                  value={tagFilter}
                  onChange={setTagFilter}
                  highlight={tagFilter !== 'all'}
                />
                </LB>
              )}

              {hasActiveFilters && (
                <LB id="btn-reset">
                <button
                  onClick={resetFilters}
                  className={`flex items-center gap-1.5 px-3 py-3 rounded-xl text-sm transition-colors ${
                    theme === 'dark'
                      ? 'text-gray-400 hover:text-white hover:bg-white/5 hover:shadow-lg hover:shadow-orange-500/25'
                      : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                  }`}
                  title="Сбросить фильтры"
                >
                  <X size={14} />
                  Сбросить
                </button>
                </LB>
              )}
            </div>

            {/* Сетка карточек */}
            {displayProjects.length === 0 ? (
              <div className={`py-16 text-center text-sm ${theme === 'dark' ? 'text-gray-500' : 'text-gray-400'}`}>
                {search || hasActiveFilters
                  ? 'Ничего не найдено'
                  : activeTab === 'favorites'
                    ? 'Нет избранных проектов — нажмите на звёздочку на карточке проекта'
                    : activeTab === 'archive'
                      ? 'Архив пуст — переместить проект можно через правый клик по карточке'
                      : activeTab === 'recent'
                        ? 'Нет недавно открытых проектов'
                        // T-344: на «Все» проекты есть, но все в архиве —
                        // «создайте первый» было бы ложью
                        : projectList.length > 0
                          ? 'Все проекты в архиве — смотрите вкладку «Архив»'
                          : 'Нет проектов — создайте первый'}
              </div>
            ) : isDraggable ? (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext items={orderedCards.map((p) => p.id)} strategy={rectSortingStrategy}>
                  <LB id="grid" className={`relative rounded-2xl h-[60vh] ${theme === 'dark' ? 'border border-white/10 bg-black/10' : 'border border-gray-200 bg-white'}`}>
                    {/* Водяной знак — неподвижен при скролле */}
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-5 select-none z-0 opacity-[0.12]">
                      <div className="w-24 h-24 rounded-3xl bg-gradient-to-br from-orange-500 to-red-600 flex items-center justify-center" style={{ boxShadow: "0 0 45px rgba(249,115,22,0.45), 0 0 90px rgba(249,115,22,0.2)" }}>
                        <Film size={52} className="text-white" />
                      </div>
                      <span className="w-full text-center font-black tracking-widest bg-gradient-to-r from-orange-500 to-red-500 bg-clip-text text-transparent" style={{ fontSize: "clamp(4rem, 11vw, 11rem)", textShadow: "0 0 25px rgba(249,115,22,0.6), 0 0 60px rgba(239,68,68,0.35), 0 0 120px rgba(249,115,22,0.2)" }}>КИНОПЛАН</span>
                    </div>
                    <div className={`${gridClass} relative z-10 h-full overflow-y-auto p-4`} style={gridStyle}>
                    {orderedCards.map((project: Project) => (
                      <SortableCard key={project.id} id={project.id}>
                        <LB id={`card-${project.id}`}>
                        <ProjectCard
                          project={project}
                          onClick={() => cardOpen(project)}
                          onDelete={() => cardDelete(project)}
                          onExport={() => cardExport(project)}
                          onToggleFavorite={() => cardFav(project)}
                          onContinue={() => handleContinue(project)}
                          cardHeight={cardHeight || undefined}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            setContextMenu({ x: e.clientX, y: e.clientY, project })
                          }}
                        />
                        </LB>
                      </SortableCard>
                    ))}
                    </div>
                  </LB>
                </SortableContext>
              </DndContext>
            ) : (
              <LB id="grid" className={`relative rounded-2xl h-[60vh] ${theme === 'dark' ? 'border border-white/10 bg-black/10' : 'border border-gray-200 bg-white'}`}>
                {/* Водяной знак — неподвижен при скролле */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-5 select-none z-0 opacity-[0.12]">
                  <div className="w-24 h-24 rounded-3xl bg-gradient-to-br from-orange-500 to-red-600 flex items-center justify-center" style={{ boxShadow: "0 0 45px rgba(249,115,22,0.45), 0 0 90px rgba(249,115,22,0.2)" }}>
                    <Film size={52} className="text-white" />
                  </div>
                  <span className="w-full text-center font-black tracking-widest bg-gradient-to-r from-orange-500 to-red-500 bg-clip-text text-transparent" style={{ fontSize: "clamp(4rem, 11vw, 11rem)", textShadow: "0 0 25px rgba(249,115,22,0.6), 0 0 60px rgba(239,68,68,0.35), 0 0 120px rgba(249,115,22,0.2)" }}>КИНОПЛАН</span>
                </div>
                <div className={`${gridClass} relative z-10 h-full overflow-y-auto p-4`} style={gridStyle}>
                {orderedCards.map((project: Project) => (
                  <LB key={project.id} id={`card-${project.id}`}>
                  <ProjectCard
                    key={project.id}
                    project={project}
                    onClick={() => cardOpen(project)}
                    onDelete={() => cardDelete(project)}
                    onExport={() => cardExport(project)}
                    onToggleFavorite={() => cardFav(project)}
                          onContinue={() => handleContinue(project)}
                    cardHeight={cardHeight || undefined}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      setContextMenu({ x: e.clientX, y: e.clientY, project })
                    }}
                  />
                  </LB>
                ))}
                </div>
              </LB>
            )}
          </>
        )}
      </main>

      {/* Футер: версия берётся из package.json через __APP_VERSION__ (vite define) —
          обновляется автоматически при смене версии, руками не трогаем */}
      <footer className={`shrink-0 border-t px-8 py-3 flex items-center justify-between text-xs ${
        theme === 'dark' ? 'border-white/8 text-gray-500' : 'border-gray-200 text-gray-400'
      }`}>
        <span>КиноПлан v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}</span>
        <span>Данные хранятся локально на устройстве</span>
      </footer>

      {/* Контекстное меню карточки */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={menuItems}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* Редактор тегов проекта */}
      {tagEditor && (
        <TagEditor
          x={tagEditor.x}
          y={tagEditor.y}
          tags={projects[tagEditor.project.id]?.tags ?? []}
          onChange={(tags) => updateProject(tagEditor.project.id, { tags })}
          onClose={() => setTagEditor(null)}
        />
      )}

      {/* Помощь по странице */}
      {showHelp && (
        <HelpModal
          pageId={helpRequest?.pageId ?? 'home'}
          anchor={helpRequest?.anchor}
          isDark={theme === 'dark'}
          onClose={() => { setShowHelp(false); setHelpRequest(null) }}
        />
      )}

      {/* Модальное окно создания проекта */}
      {showModal && (
        <CreateProjectModal
          onClose={() => setShowModal(false)}
          onCreate={handleCreate}
          isDark={theme === 'dark'}
        />
      )}

    </div>
  )
}
