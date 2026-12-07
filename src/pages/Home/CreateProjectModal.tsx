import { useEffect, useState } from 'react'
import { X, Film, Tv, Megaphone, Music, Folder, Sparkles, ChevronDown } from 'lucide-react'
import type { Project, ProjectType } from '../../types/project'
import { useToastStore } from '../../store/toastStore'

interface CreateProjectModalProps {
  onClose: () => void
  onCreate: (data: Partial<Project>) => Promise<void>
  isDark?: boolean
}

const TYPE_OPTIONS: { value: ProjectType; label: string; sub: string; icon: React.ReactNode }[] = [
  { value: 'film',   label: 'Фильм',    sub: 'Полный метр',    icon: <Film size={18} />      },
  { value: 'serial', label: 'Сериал',   sub: 'Сериал / минисериал', icon: <Tv size={18} />   },
  { value: 'ad',     label: 'Реклама',  sub: 'Рекламный ролик', icon: <Megaphone size={18} /> },
  { value: 'clip',   label: 'Клип',     sub: 'Музыкальный клип', icon: <Music size={18} />   },
  { value: 'other',  label: 'Другое',   sub: 'Иной формат',    icon: <Folder size={18} />    },
]

// SVG логотипы облачных сервисов
const CloudIcons: Record<string, React.ReactNode> = {
  none: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1"/>
      <rect x="14" y="3" width="7" height="7" rx="1"/>
      <rect x="3" y="14" width="7" height="7" rx="1"/>
      <rect x="14" y="14" width="7" height="7" rx="1"/>
    </svg>
  ),
  yandex: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
      <path d="M14.4 2H13c-3.9 0-6.3 2-6.3 5.3 0 2.7 1.3 4.3 3.8 5.9L7 22h3.2l3.3-8.4h1.1V22H17.6V2h-3.2zm0 9.3h-1c-1.9 0-3-1.1-3-3.2C10.4 5.9 11.5 4.4 13.5 4.4h.9v6.9z"/>
    </svg>
  ),
  vk: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12.785 16.241s.288-.032.436-.194c.136-.148.132-.427.132-.427s-.02-1.304.587-1.496c.598-.19 1.365 1.26 2.179 1.815.615.422 1.082.33 1.082.33l2.172-.03s1.136-.071.597-1.09c-.044-.078-.312-.658-1.607-1.862-1.355-1.259-1.173-1.055.459-3.229.999-1.332 1.398-2.146 1.273-2.494-.12-.331-.855-.243-.855-.243l-2.443.015s-.181-.025-.315.055c-.132.078-.216.26-.216.26s-.386 1.03-.9 1.904c-1.086 1.843-1.52 1.94-1.698 1.824-.413-.267-.31-1.075-.31-1.648 0-1.793.272-2.54-.529-2.733-.266-.065-.461-.107-1.141-.115-.872-.008-1.609.004-2.027.208-.278.136-.492.439-.362.456.161.022.526.098.72.362.25.341.242 1.107.242 1.107s.144 2.11-.336 2.372c-.329.18-.781-.187-1.751-1.865-.498-.858-.874-1.808-.874-1.808s-.072-.176-.202-.27c-.156-.115-.375-.151-.375-.151l-2.322.015s-.348.01-.476.161c-.114.135-.009.414-.009.414s1.819 4.256 3.878 6.402c1.889 1.97 4.034 1.84 4.034 1.84h.972z"/>
    </svg>
  ),
  later: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9"/>
      <path d="M12 7v5l3 3"/>
    </svg>
  ),
}

const CLOUD_OPTIONS = [
  { value: 'none',   label: 'На устройстве',  sub: 'Только локально' },
  { value: 'yandex', label: 'Яндекс.Диск',    sub: 'Облачная копия' },
  { value: 'vk',     label: 'VK Cloud',        sub: 'Облачная копия' },
  { value: 'later',  label: 'Настроить позже', sub: 'Выбрать потом' },
]

function Field({ label, hint, children, isDark = true }: { label: string; hint?: string; children: React.ReactNode; isDark?: boolean }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <label className="text-sm font-medium" style={{ color: isDark ? '#d1d5db' : '#374151' }}>{label}</label>
        {hint && <span className="text-xs" style={{ color: isDark ? '#4b5563' : '#9ca3af' }}>{hint}</span>}
      </div>
      {children}
    </div>
  )
}

function Input({ value, onChange, type = 'text', placeholder, isDark = true, hasError = false, min }: {
  value: string; onChange: (v: string) => void; type?: string; placeholder?: string
  isDark?: boolean; hasError?: boolean; min?: number
}) {
  return (
    <input
      type={type}
      min={min}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full rounded-2xl text-sm placeholder-gray-600
        focus:outline-none transition-all duration-200"
      style={{
        colorScheme: isDark ? 'dark' : 'light',
        background: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
        border: `1px solid ${hasError ? '#f87171' : isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)'}`,
        color: isDark ? '#ffffff' : '#111827',
        padding: '12px 16px',
      }}
    />
  )
}

export default function CreateProjectModal({ onClose, onCreate, isDark = true }: CreateProjectModalProps) {
  const [name, setName] = useState('')
  const [type, setType] = useState<ProjectType>('film')
  const [episodesCount, setEpisodesCount] = useState('')
  const [episodeDuration, setEpisodeDuration] = useState('')
  const [totalDuration, setTotalDuration] = useState('')
  const [dailyOutput, setDailyOutput] = useState('')
  const [shootingGroups, setShootingGroups] = useState<1 | 2 | 3>(1)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [cloudStorage, setCloudStorage] = useState<Project['cloudStorage']>('none')
  const [description, setDescription] = useState('')
  const [descOpen, setDescOpen] = useState(false)

  const calcDays = (): number => {
    const daily = parseFloat(dailyOutput)
    if (!daily || daily <= 0) return 0
    if (type === 'serial') {
      const eps = parseFloat(episodesCount)
      const dur = parseFloat(episodeDuration)
      if (!eps || !dur) return 0
      return Math.ceil((eps * dur) / (daily * shootingGroups))
    } else {
      const total = parseFloat(totalDuration)
      if (!total) return 0
      return Math.ceil(total / (daily * shootingGroups))
    }
  }

  const plannedDays = calcDays()

  const [submitting, setSubmitting] = useState(false)
  // T-325: валидация — показываем ошибку при попытке отправить без названия
  const [nameError, setNameError] = useState(false)

  // T-325: Esc закрывает модалку
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, submitting])

  // T-325: светлая тема — модалка была захардкожена под dark
  const surfaceBg = isDark
    ? 'linear-gradient(160deg, #1e1e42 0%, #16162e 100%)'
    : 'linear-gradient(160deg, #ffffff 0%, #f6f7fb 100%)'
  const overlayBg = isDark ? 'rgba(5,5,15,0.85)' : 'rgba(15,15,30,0.45)'
  const titleColor = isDark ? '#ffffff' : '#111827'
  const subColor = isDark ? '#6b7280' : '#6b7280'
  const labelColor = isDark ? '#9ca3af' : '#4b5563'
  const inputBg = isDark ? 'rgba(255,255,255,0.06)' : '#ffffff'
  const inputBorder = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.12)'
  const inputText = isDark ? '#ffffff' : '#111827'
  const sectionBg = isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc'
  const sectionBorder = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'
  const dividerColor = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)'
  const footerBg = isDark ? 'rgba(14,14,30,0.8)' : 'rgba(255,255,255,0.9)'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    if (!name.trim()) { setNameError(true); return }
    setNameError(false)
    setSubmitting(true)
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim() || undefined,
        type,
        status: 'preproduction',
        episodesCount: type === 'serial' && episodesCount ? parseInt(episodesCount) : undefined,
        episodeDuration: type === 'serial' && episodeDuration ? parseInt(episodeDuration) : undefined,
        totalDuration: type !== 'serial' && totalDuration ? parseInt(totalDuration) : undefined,
        // T-326: дефолт как в projectService.createProject (3), иначе расхождение
        dailyOutput: dailyOutput ? parseFloat(dailyOutput) : 3,
        shootingGroups,
        plannedShootingDays: plannedDays || 0,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        cloudStorage,
      })
    } catch {
      // T-326: onCreate может реджектиться (projectService) — без catch был
      // unhandled rejection и молчаливый провал создания
      useToastStore.getState().showToast('Не удалось создать проект', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center"
      style={{ background: overlayBg, backdropFilter: 'blur(20px)', padding: '32px' }}
    >
      <div
        className="relative w-full mx-auto flex flex-col"
        style={{
          maxWidth: '880px',
          maxHeight: 'calc(100vh - 64px)',
          background: surfaceBg,
          border: `1px solid ${isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.08)'}`,
          borderRadius: '28px',
          boxShadow: isDark ? '0 0 0 1px rgba(255,255,255,0.05), 0 60px 120px rgba(0,0,0,0.9)' : '0 0 0 1px rgba(0,0,0,0.04), 0 60px 120px rgba(0,0,0,0.25)',
          overflow: 'hidden',
        }}
      >
        {/* Свечение */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-48 pointer-events-none"
          style={{ background: 'radial-gradient(ellipse, rgba(249,115,22,0.15) 0%, transparent 70%)', filter: 'blur(30px)' }}
        />

        {/* ── ШАПКА ── */}
        <div className="shrink-0 flex items-center justify-between"
          style={{ padding: '36px 48px 28px', borderBottom: `1px solid ${dividerColor}` }}
        >
          <div>
            <h2 className="text-3xl font-bold tracking-tight" style={{ color: titleColor }}>Новый проект</h2>
            <p className="text-sm mt-2" style={{ color: subColor }}>Заполните основные параметры производства</p>
          </div>
          <button onClick={onClose}
            className="w-11 h-11 flex items-center justify-center rounded-2xl transition-colors"
            style={{ color: labelColor, background: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.04)', border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'}` }}
          >
            <X size={20} />
          </button>
        </div>

        {/* ── СКРОЛЛИРУЕМЫЙ КОНТЕНТ ── */}
        <div className="flex-1 overflow-y-auto" style={{ padding: '36px 48px' }}>
          <form id="create-form" onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '36px' }}>

              {/* Название */}
              <div>
                <label className="block text-sm font-semibold mb-3 uppercase tracking-wider" style={{ color: labelColor }}>Название проекта</label>
                <div className="relative">
                  <input
                    type="text" value={name} onChange={(e) => { setName(e.target.value); if (nameError) setNameError(false) }}
                    placeholder="Например: «Север», «Побег», «Горизонт»"
                    autoFocus
                    className="w-full rounded-2xl text-xl font-medium focus:outline-none transition-all duration-200"
                    style={{
                      background: inputBg,
                      border: `1px solid ${nameError ? '#f87171' : name ? 'rgba(249,115,22,0.55)' : inputBorder}`,
                      color: inputText,
                      padding: '18px 24px',
                    }}
                  />
                  {name && !nameError && <div className="absolute right-5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-orange-400" />}
                </div>
                {nameError && (
                  <p className="text-xs mt-2" style={{ color: '#f87171' }}>Введите название проекта</p>
                )}
              </div>

              {/* Описание — скрытое, разворачивается по клику */}
              <div>
                <button
                  type="button"
                  onClick={() => setDescOpen((v) => !v)}
                  className="flex items-center gap-2 text-sm font-medium transition-colors"
                  style={{ color: descOpen ? '#fb923c' : '#6b7280' }}
                >
                  <ChevronDown
                    size={16}
                    style={{ transform: descOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.25s ease' }}
                  />
                  {descOpen ? 'Скрыть описание' : '+ Добавить описание проекта'}
                </button>

                <div style={{
                  display: 'grid',
                  gridTemplateRows: descOpen ? '1fr' : '0fr',
                  transition: 'grid-template-rows 0.3s ease',
                }}>
                  <div style={{ overflow: 'hidden' }}>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Краткое описание: жанр, история, особенности производства..."
                      rows={4}
                      className="w-full rounded-2xl text-sm focus:outline-none transition-all duration-200 resize-none"
                      style={{
                        marginTop: '12px',
                        background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff',
                        border: `1px solid ${isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.12)'}`,
                        color: inputText,
                        padding: '16px 20px',
                        lineHeight: '1.6',
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Разделитель */}
              <div style={{ height: '1px', background: dividerColor }} />

              {/* Тип проекта */}
              <div>
                <label className="block text-sm font-semibold mb-4 uppercase tracking-wider" style={{ color: labelColor }}>Тип проекта</label>
                <div className="grid grid-cols-5 gap-3">
                  {TYPE_OPTIONS.map((opt) => {
                    const active = type === opt.value
                    return (
                      <button key={opt.value} type="button" onClick={() => setType(opt.value)}
                        className="flex flex-col items-center justify-center gap-3 rounded-2xl border transition-all duration-200"
                        style={{
                          padding: '20px 12px',
                          background: active ? 'rgba(249,115,22,0.18)' : isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                          borderColor: active ? 'rgba(249,115,22,0.6)' : isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.1)',
                          color: active ? '#fb923c' : isDark ? '#6b7280' : '#4b5563',
                        }}
                      >
                        {opt.icon}
                        <span className="text-sm font-semibold">{opt.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Разделитель */}
              <div style={{ height: '1px', background: dividerColor }} />

              {/* Хронометраж + Планирование — две колонки */}
              <div className="grid grid-cols-2 gap-8">
                {/* Хронометраж */}
                <div style={{ padding: '28px', background: sectionBg, border: `1px solid ${sectionBorder}`, borderRadius: '20px' }}>
                  <p className="text-xs font-bold uppercase tracking-widest mb-6" style={{ color: labelColor }}>Хронометраж</p>
                  {type === 'serial' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                      <Field isDark={isDark} label="Количество серий">
                        <Input isDark={isDark} value={episodesCount} onChange={setEpisodesCount} type="number" min={0} placeholder="8" />
                      </Field>
                      <Field isDark={isDark} label="Минут в одной серии">
                        <Input isDark={isDark} value={episodeDuration} onChange={setEpisodeDuration} type="number" min={0} placeholder="45" />
                      </Field>
                    </div>
                  ) : (
                    <Field isDark={isDark} label={type === 'film' ? 'Хронометраж фильма (минут)' : 'Хронометраж (минут)'}>
                      <Input isDark={isDark} value={totalDuration} onChange={setTotalDuration} type="number" min={0}
                        placeholder={type === 'film' ? '100' : type === 'ad' ? '2' : '4'} />
                    </Field>
                  )}
                </div>

                {/* Планирование */}
                <div style={{ padding: '28px', background: sectionBg, border: `1px solid ${sectionBorder}`, borderRadius: '20px' }}>
                  <p className="text-xs font-bold uppercase tracking-widest mb-6" style={{ color: labelColor }}>Планирование съёмок</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    <Field isDark={isDark} label="Выработка в день" hint="мин. экранного времени">
                      <Input isDark={isDark} value={dailyOutput} onChange={setDailyOutput} type="number" min={0} placeholder="3" />
                    </Field>
                    <Field isDark={isDark} label="Съёмочных групп">
                      <div className="flex gap-3">
                        {([1, 2, 3] as const).map((n) => (
                          <button key={n} type="button" onClick={() => setShootingGroups(n)}
                            className="flex-1 rounded-2xl text-base font-bold border transition-all duration-200"
                            style={{
                              padding: '14px',
                              background: shootingGroups === n ? 'rgba(249,115,22,0.18)' : isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                              borderColor: shootingGroups === n ? 'rgba(249,115,22,0.6)' : isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.1)',
                              color: shootingGroups === n ? '#fb923c' : isDark ? '#6b7280' : '#4b5563',
                            }}
                          >{n}</button>
                        ))}
                      </div>
                    </Field>
                    <div className="flex items-center justify-between rounded-2xl"
                      style={{
                        padding: '16px 20px',
                        background: plannedDays > 0 ? 'rgba(249,115,22,0.1)' : sectionBg,
                        border: `1px solid ${plannedDays > 0 ? 'rgba(249,115,22,0.25)' : isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)'}`,
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <Sparkles size={16} className={plannedDays > 0 ? 'text-orange-400' : isDark ? 'text-gray-700' : 'text-gray-400'} />
                        <span className="text-sm" style={{ color: isDark ? '#9ca3af' : '#4b5563' }}>Расчётных дней</span>
                      </div>
                      <span className={`text-3xl font-bold ${plannedDays > 0 ? 'text-orange-400' : isDark ? 'text-gray-500' : 'text-gray-400'}`}>
                        {plannedDays > 0 ? plannedDays : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Разделитель */}
              <div style={{ height: '1px', background: dividerColor }} />

              {/* Даты */}
              <div>
                <label className="block text-sm font-semibold mb-4 uppercase tracking-wider" style={{ color: labelColor }}>Даты производства</label>
                <div className="grid grid-cols-2 gap-6">
                  <Field isDark={isDark} label="Дата начала съёмок">
                    <Input isDark={isDark} value={startDate} onChange={setStartDate} type="date" />
                  </Field>
                  <Field isDark={isDark} label="Дата завершения">
                    <Input isDark={isDark} value={endDate} onChange={setEndDate} type="date" />
                  </Field>
                </div>
              </div>

              {/* Разделитель */}
              <div style={{ height: '1px', background: dividerColor }} />

              {/* Хранение */}
              <div>
                <label className="block text-sm font-semibold mb-4 uppercase tracking-wider" style={{ color: labelColor }}>Хранение данных</label>
                <div className="grid grid-cols-4 gap-3">
                  {CLOUD_OPTIONS.map((opt) => {
                    const active = cloudStorage === opt.value
                    return (
                      <button key={opt.value} type="button"
                        onClick={() => setCloudStorage(opt.value as Project['cloudStorage'])}
                        className="flex flex-col items-center gap-3 rounded-2xl border text-center transition-all duration-200"
                        style={{
                          padding: '20px 12px',
                          background: active ? 'rgba(249,115,22,0.14)' : isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                          borderColor: active ? 'rgba(249,115,22,0.5)' : isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.1)',
                          color: active ? '#fb923c' : isDark ? '#6b7280' : '#4b5563',
                        }}
                      >
                        {CloudIcons[opt.value]}
                        <div>
                          <p className="text-sm font-semibold" style={{ color: active ? '#fdba74' : isDark ? '#d1d5db' : '#374151' }}>{opt.label}</p>
                          <p className="text-xs mt-1" style={{ color: isDark ? '#4b5563' : '#9ca3af' }}>{opt.sub}</p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

            </div>
          </form>
        </div>

        {/* ── КНОПКИ — прилипают к низу ── */}
        <div className="shrink-0"
          style={{ padding: '24px 48px', background: footerBg, borderTop: `1px solid ${dividerColor}`, display: 'flex', gap: '16px' }}
        >
          <button type="button" onClick={onClose}
            className="rounded-2xl text-base font-medium transition-colors"
            style={{
              padding: '16px 32px',
              background: isDark ? 'rgba(255,255,255,0.06)' : '#f3f4f6',
              border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`,
              color: isDark ? '#9ca3af' : '#4b5563',
            }}
          >
            Отмена
          </button>
          <button type="submit" form="create-form" disabled={!name.trim() || submitting}
            className="flex-1 rounded-2xl text-white text-base font-bold transition-all duration-200 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-3"
            style={{
              padding: '16px 32px',
              background: name.trim() ? 'linear-gradient(135deg, #f97316, #dc2626)' : isDark ? 'rgba(255,255,255,0.06)' : '#e5e7eb',
              boxShadow: name.trim() ? '0 8px 32px rgba(249,115,22,0.35)' : 'none',
            }}
          >
            <Film size={18} />
            {submitting ? 'Создание...' : 'Создать проект'}
          </button>
        </div>

      </div>
    </div>
  )
}
