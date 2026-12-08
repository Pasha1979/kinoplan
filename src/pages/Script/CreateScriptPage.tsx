import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, Save, X } from 'lucide-react'
import { useScriptStore, type ScriptFormat, type TimingSystem } from '../../store/scriptStore'
import { useNormalizedProjectStore } from '../../store/useProjectStore'
import { useUiStore } from '../../store/uiStore'
import { useToastStore } from '../../store/toastStore'
import { safeGetDocument } from '../../utils/env'

export default function CreateScriptPage() {
  const navigate = useNavigate()
  const { addScript, setCurrentScript, scripts } = useScriptStore()
  const { currentProjectId, projects } = useNormalizedProjectStore()
  const { theme } = useUiStore()
  const { showToast } = useToastStore()
  const project = currentProjectId ? projects[currentProjectId] : null
  const isDark = theme === 'dark'

  useEffect(() => {
    const doc = safeGetDocument()
    if (!doc) return
    if (doc.getElementById('tooltip-styles')) return
    const style = doc.createElement('style')
    style.id = 'tooltip-styles'
    style.textContent = `
      [data-tooltip]:hover::after {
        content: attr(data-tooltip);
        position: absolute;
        bottom: calc(100% + 8px);
        left: 50%;
        transform: translateX(-50%);
        background: #1e1e42;
        color: #fff;
        padding: 8px 12px;
        border-radius: 8px;
        font-size: 12px;
        white-space: nowrap;
        z-index: 1000;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        border: 1px solid rgba(255,255,255,0.1);
        pointer-events: none;
      }
      [data-tooltip]:hover::before {
        content: '';
        position: absolute;
        bottom: calc(100% + 2px);
        left: 50%;
        transform: translateX(-50%);
        border: 6px solid transparent;
        border-top-color: #1e1e42;
        z-index: 1000;
      }
    `
    doc.head.appendChild(style)
  }, [])

  const [title, setTitle] = useState(project?.name || '')
  const [format, setFormat] = useState<ScriptFormat>('russian')
  const [fontFamily, setFontFamily] = useState('Courier New')
  const [fontSize, setFontSize] = useState(12)
  const [timingSystem, setTimingSystem] = useState<TimingSystem>('page')
  const [genreCoefficient, setGenreCoefficient] = useState('auto')

  const bg = isDark ? '#0f0f20' : '#f8fafc'
  const cardBg = isDark ? '#1a1a35' : '#ffffff'
  const border = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)'
  const textPrimary = isDark ? '#f1f5f9' : '#0f172a'
  const textSecondary = isDark ? '#94a3b8' : '#64748b'
  const inputBg = isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9'
  const inputBorder = isDark ? 'rgba(255,255,255,0.15)' : '#e2e8f0'
  const activeBg = isDark ? 'rgba(99,102,241,0.2)' : 'rgba(99,102,241,0.1)'
  const activeBorder = isDark ? 'rgba(99,102,241,0.5)' : 'rgba(99,102,241,0.4)'
  const activeText = isDark ? '#a5b4fc' : '#4f46e5'

  const handleCreate = () => {
    if (!title.trim()) {
      showToast('Введите название сценария', 'error')
      return
    }

    if (!project) {
      showToast('Проект не выбран', 'error')
      return
    }

    // T-339: у проекта уже есть сценарии — повторное создание
    // дало бы дубликат комплекта серий. Уводим на существующий.
    const existing = scripts.find((s) => s.projectId === project.id)
    if (existing) {
      setCurrentScript(existing.id)
      showToast('Сценарий для этого проекта уже создан', 'error')
      navigate(`/project/${project.id}/script`)
      return
    }

    const coefficient = genreCoefficient === 'auto' ? 1.0 : parseFloat(genreCoefficient)

    if (project.type === 'serial') {
      // Сериал: создаём отдельный Script на каждую серию
      const episodesCount = project.episodesCount || 8
      let firstEpisodeId = ''
      for (let ep = 1; ep <= episodesCount; ep++) {
        const episodeScript = {
          id: crypto.randomUUID(),
          projectId: project.id,
          title: `${title.trim()} — Серия ${ep}`,
          version: 'Черновик v1',
          format,
          scenes: [],
          characters: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          timingSystem,
          genreCoefficient: coefficient,
          fontFamily,
          fontSize,
          episodeNumber: ep,
          autoExtractCharacters: true,
        }
        addScript(episodeScript)
        if (ep === 1) firstEpisodeId = episodeScript.id
      }
      if (firstEpisodeId) setCurrentScript(firstEpisodeId)
    } else {
      // Фильм: один Script
      const newScript = {
        id: crypto.randomUUID(),
        projectId: project.id,
        title: title.trim(),
        version: 'Черновик v1',
        format,
        scenes: [],
        characters: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        timingSystem,
        genreCoefficient: coefficient,
        fontFamily,
        fontSize,
        autoExtractCharacters: true,
      }
      addScript(newScript)
      setCurrentScript(newScript.id)
    }

    navigate(`/project/${project.id}/script`)
  }

  const handleCancel = () => {
    navigate(`/project/${project?.id}/script`)
  }

  return (
    <div className="flex-1 flex flex-col" style={{ background: bg }}>
      {/* Шапка */}
      <div className="shrink-0 flex items-center justify-between px-8 py-5 border-b" style={{ borderColor: border }}>
        <div className="flex items-center gap-3">
          <button
            onClick={handleCancel}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all"
            style={{
              background: isDark ? 'rgba(255,255,255,0.08)' : '#f0f0f0',
              color: isDark ? '#e5e7eb' : '#374151',
              border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#d1d5db'}`,
            }}
          >
            <ChevronLeft size={14} />
            Отмена
          </button>
          <div>
            <h1 className="text-sm font-bold" style={{ color: textPrimary }}>Создание сценария</h1>
            {project && <p className="text-xs" style={{ color: textSecondary }}>{project.name}</p>}
          </div>
        </div>
      </div>

      {/* Форма */}
      <div className="flex-1 flex items-center justify-center px-8 py-12">
        <div className="w-full max-w-3xl">
          <div className="rounded-3xl p-10" style={{ background: cardBg, border: `1px solid ${border}`, boxShadow: isDark ? '0 20px 60px rgba(0,0,0,0.4)' : '0 20px 60px rgba(0,0,0,0.08)' }}>
            
            {/* Название */}
            <div className="mb-8">
              <label className="block text-sm font-semibold mb-3" style={{ color: textPrimary }}>
                Название сценария
              </label>
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="Мой новый фильм"
                className="w-full px-5 py-4 rounded-xl text-base outline-none transition-all"
                style={{
                  background: inputBg,
                  border: `1px solid ${inputBorder}`,
                  color: textPrimary,
                }}
                onFocus={e => (e.currentTarget as HTMLElement).style.borderColor = activeBorder}
                onBlur={e => (e.currentTarget as HTMLElement).style.borderColor = inputBorder}
              />
            </div>

            {/* Формат сценария */}
            <div className="mb-8">
              <label className="block text-sm font-semibold mb-3" style={{ color: textPrimary }}>
                Формат сценария
              </label>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { value: 'hollywood' as ScriptFormat, label: 'Голливудский (WGA)', tooltip: 'Стандарт WGA: отступы 1 дюйм, Courier 12pt, 1 стр = 55 сек' },
                  { value: 'russian' as ScriptFormat, label: 'Российский (КИТ)', tooltip: 'Российский стандарт по ГОСТ с отступами для кириллицы' },
                  { value: 'custom' as ScriptFormat, label: 'Пользовательский', tooltip: 'Настройте отступы и шрифт вручную (пока не реализовано)' },
                ].map((option) => (
                  <button
                    key={option.value}
                    onClick={() => setFormat(option.value)}
                    className="px-5 py-4 rounded-xl text-sm font-medium transition-all relative group"
                    style={{
                      background: format === option.value ? activeBg : inputBg,
                      border: `1px solid ${format === option.value ? activeBorder : inputBorder}`,
                      color: format === option.value ? activeText : textPrimary,
                      boxShadow: format === option.value ? '0 4px 20px rgba(99,102,241,0.25)' : 'none',
                    }}
                    data-tooltip={option.tooltip}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Шрифт */}
            <div className="mb-8">
              <label className="block text-sm font-semibold mb-3" style={{ color: textPrimary }}>
                Шрифт
              </label>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { value: 'Courier New', label: 'Courier New', tooltip: 'Классический моноширинный шрифт, стандарт для сценариев' },
                  { value: 'Courier Prime', label: 'Courier Prime', tooltip: 'Оптимизированный для чтения шрифт с лучшей читаемостью' },
                  { value: 'Другой', label: 'Другой', tooltip: 'Выберите свой шрифт из списка (пока не реализовано)' },
                ].map((option) => (
                  <button
                    key={option.value}
                    onClick={() => setFontFamily(option.value)}
                    className="px-5 py-4 rounded-xl text-sm font-medium transition-all relative group"
                    style={{
                      background: fontFamily === option.value ? activeBg : inputBg,
                      border: `1px solid ${fontFamily === option.value ? activeBorder : inputBorder}`,
                      color: fontFamily === option.value ? activeText : textPrimary,
                      boxShadow: fontFamily === option.value ? '0 4px 20px rgba(99,102,241,0.25)' : 'none',
                    }}
                    data-tooltip={option.tooltip}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Размер шрифта */}
            <div className="mb-8">
              <label className="block text-sm font-semibold mb-3" style={{ color: textPrimary }}>
                Размер шрифта
              </label>
              <div className="flex items-center gap-4">
                <input
                  type="number"
                  value={fontSize}
                  onChange={e => setFontSize(Number(e.target.value))}
                  min={10}
                  max={16}
                  className="w-32 px-5 py-4 rounded-xl text-base outline-none transition-all"
                  style={{
                    background: inputBg,
                    border: `1px solid ${inputBorder}`,
                    color: textPrimary,
                  }}
                  onFocus={e => (e.currentTarget as HTMLElement).style.borderColor = activeBorder}
                  onBlur={e => (e.currentTarget as HTMLElement).style.borderColor = inputBorder}
                />
                <span className="text-sm font-medium" style={{ color: textSecondary }}>pt</span>
              </div>
            </div>

            {/* Система хронометража */}
            <div className="mb-8">
              <label className="block text-sm font-semibold mb-3" style={{ color: textPrimary }}>
                Система хронометража
              </label>
              <div className="grid grid-cols-2 gap-4">
                {[
                  { value: 'page' as TimingSystem, label: 'Постраничный (1 стр = 55 сек)', tooltip: '1 страница = 55 секунд × жанровый коэффициент. Стандартный метод.' },
                  { value: 'character' as TimingSystem, label: 'Посимвольный', tooltip: '1 символ = 0.05 секунды. Точный расчёт по количеству символов.' },
                  { value: 'flexible' as TimingSystem, label: 'Гибкий', tooltip: 'Комбинированный метод: страницы × 55 сек + строки диалога × 3 сек. Учитывает темп реплик.' },
                  { value: 'manual' as TimingSystem, label: 'Ручной', tooltip: 'Установите время для каждой сцены вручную (пока не реализовано)' },
                ].map((option) => (
                  <button
                    key={option.value}
                    onClick={() => setTimingSystem(option.value)}
                    className="px-5 py-4 rounded-xl text-sm font-medium transition-all relative group"
                    style={{
                      background: timingSystem === option.value ? activeBg : inputBg,
                      border: `1px solid ${timingSystem === option.value ? activeBorder : inputBorder}`,
                      color: timingSystem === option.value ? activeText : textPrimary,
                      boxShadow: timingSystem === option.value ? '0 4px 20px rgba(99,102,241,0.25)' : 'none',
                    }}
                    data-tooltip={option.tooltip}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Жанровый коэффициент */}
            <div className="mb-10">
              <label className="block text-sm font-semibold mb-3" style={{ color: textPrimary }}>
                Жанровый коэффициент
              </label>
              <div className="grid grid-cols-2 gap-4">
                {[
                  { value: 'auto', label: 'Авто', tooltip: 'Автоматический расчёт по типу проекта (мюзикл 0.9, комедия 1.15, драма 1.0)' },
                  { value: '0.9', label: 'Мюзикл (0.9)', tooltip: 'Мюзиклы быстрее: 1 страница = 49.5 сек (0.9 × 55)' },
                  { value: '1.15', label: 'Комедия (1.15)', tooltip: 'Комедии медленнее: 1 страница = 63.25 сек (1.15 × 55)' },
                  { value: '1.0', label: 'Драма (1.0)', tooltip: 'Стандарт: 1 страница = 55 секунд' },
                ].map((option) => (
                  <button
                    key={option.value}
                    onClick={() => setGenreCoefficient(option.value)}
                    className="px-5 py-4 rounded-xl text-sm font-medium transition-all relative group"
                    style={{
                      background: genreCoefficient === option.value ? activeBg : inputBg,
                      border: `1px solid ${genreCoefficient === option.value ? activeBorder : inputBorder}`,
                      color: genreCoefficient === option.value ? activeText : textPrimary,
                      boxShadow: genreCoefficient === option.value ? '0 4px 20px rgba(99,102,241,0.25)' : 'none',
                    }}
                    data-tooltip={option.tooltip}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Кнопки */}
            <div className="flex items-center justify-end gap-4 pt-4" style={{ borderTop: `1px solid ${border}` }}>
              <button
                onClick={handleCancel}
                className="flex items-center gap-2 px-8 py-4 rounded-xl text-sm font-medium transition-all"
                style={{
                  background: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9',
                  color: isDark ? '#e5e7eb' : '#475569',
                  border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#e2e8f0'}`,
                }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.12)' : '#e2e8f0' }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9' }}
              >
                <X size={16} />
                Отмена
              </button>
              <button
                onClick={handleCreate}
                className="flex items-center gap-2 px-8 py-4 rounded-xl text-sm font-medium transition-all"
                style={{
                  background: 'linear-gradient(135deg, #6366f1, #818cf8)',
                  color: '#ffffff',
                  border: '1px solid rgba(99,102,241,0.3)',
                  boxShadow: '0 4px 20px rgba(99,102,241,0.4)',
                }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.boxShadow = '0 6px 25px rgba(99,102,241,0.5)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.boxShadow = '0 4px 20px rgba(99,102,241,0.4)' }}
              >
                <Save size={16} />
                Создать сценарий
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
