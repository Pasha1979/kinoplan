import { memo } from 'react'
import { ChevronLeft, Save, Settings, X, ChevronRight, AlertTriangle, HelpCircle, Clock, Lock, Unlock, Search, Maximize2, Columns2, MessageSquareText, Wand2, Download, AlignVerticalJustifyCenter, List, Compass, LogOut } from 'lucide-react'
import type { Scene, Script } from '../../../store/scriptStore'
import { calculateSceneTiming, formatDuration } from '../../../utils/sceneTiming'
import { useUiStore, type EnterPreset } from '../../../store/uiStore'

interface ScriptHeaderProps {
  isDark: boolean
  colors: {
    sidebarBg: string
    border: string
    textPrimary: string
    textSecondary: string
  }
  selectedScene: Scene | null
  currentScript: Script | null
  isSaving: boolean
  enableAutoFix: boolean
  rightPanelOpen: boolean
  formatLocked: boolean
  onBack: () => void
  onSave: () => void
  onOpenSettings: () => void
  onHelp: () => void
  onToggleAutoFix: () => void
  onToggleRightPanel?: () => void
  onToggleFormatLock: () => void
  onOpenSearch: () => void
  isFocusMode?: boolean
  onToggleFocusMode?: () => void
  isSplitScreen?: boolean
  onToggleSplitScreen?: () => void
  dialogueActiveCharacter?: string | null
  onToggleDialoguePicker?: () => void
  onFormat?: () => void
  onExport?: () => void
  /** T-351: кнопка «Тур» — только для демо-проектов */
  onStartTour?: () => void
  /** T-160/R-96: выход из демо — удалить демо-проект и вернуться на Home */
  onExitDemo?: () => void
}

function ScriptHeader({
  isDark,
  colors,
  selectedScene,
  currentScript,
  isSaving,
  enableAutoFix,
  rightPanelOpen,
  formatLocked,
  onBack,
  onSave,
  onOpenSettings,
  onHelp,
  onToggleAutoFix,
  onToggleRightPanel,
  onToggleFormatLock,
  onOpenSearch,
  isFocusMode = false,
  onToggleFocusMode,
  isSplitScreen = false,
  onToggleSplitScreen,
  dialogueActiveCharacter,
  onToggleDialoguePicker,
  onExport,
  onStartTour,
  onExitDemo,

  onFormat,
}: ScriptHeaderProps) {
  const { sidebarBg, border, textPrimary, textSecondary } = colors
  const enterPreset = useUiStore((s) => s.enterPreset)
  const setEnterPreset = useUiStore((s) => s.setEnterPreset)
  const autoTypography = useUiStore((s) => s.autoTypography)
  const toggleAutoTypography = useUiStore((s) => s.toggleAutoTypography)
  const typewriterMode = useUiStore((s) => s.typewriterMode)
  const toggleTypewriterMode = useUiStore((s) => s.toggleTypewriterMode)
  const outlineMode = useUiStore((s) => s.outlineMode)
  const toggleOutlineMode = useUiStore((s) => s.toggleOutlineMode)
  const autoCloseBrackets = useUiStore((s) => s.autoCloseBrackets)
  const toggleAutoCloseBrackets = useUiStore((s) => s.toggleAutoCloseBrackets)

  return (
    <div className="shrink-0 flex items-center justify-between px-6 py-3 border-b"
      style={{ background: sidebarBg, borderColor: border }}>

      <div className="flex items-center gap-3">
        {/* Кнопка возврата */}
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all"
          style={{
            background: isDark ? 'rgba(255,255,255,0.08)' : '#f0f0f0',
            color: isDark ? '#e5e7eb' : '#374151',
            border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#d1d5db'}`,
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.14)' : '#e5e5e5' }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f0f0f0' }}
        >
          <ChevronLeft size={14} />
          Назад
        </button>
        <span style={{ color: isDark ? 'rgba(255,255,255,0.12)' : '#e5e7eb' }}>|</span>

        {/* Информация о выбранной сцене */}
        <div>
          {selectedScene ? (
            <>
              <p className="text-sm font-bold" style={{ color: textPrimary }}>
                Сц. {selectedScene.number} · {selectedScene.type}. {selectedScene.location} — {selectedScene.time}
              </p>
              <div className="flex items-center gap-3 mt-0.5">
                {/* Хронометраж выбранной сцены */}
                {selectedScene.pages > 0 && (
                  <>
                    <span style={{ color: isDark ? 'rgba(255,255,255,0.12)' : '#e5e7eb' }}>·</span>
                    <span className="flex items-center gap-1 text-xs font-medium" style={{ color: isDark ? '#10b981' : '#059669' }}>
                      <Clock size={10} />
                      {(() => {
                        const { duration } = calculateSceneTiming(
                          { pages: selectedScene.pages, charCount: selectedScene.charCount },
                          currentScript?.timingSystem || 'page',
                          currentScript?.genreCoefficient || 1.0
                        )
                        return formatDuration(duration)
                      })()}
                    </span>
                  </>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm font-bold" style={{ color: textPrimary }}>
              {currentScript?.title || 'Сценарий'}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {/* Кнопка Автоформатирование */}
        {onFormat && (
          <button
            onClick={onFormat}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all"
            style={{
              background: 'rgba(168,85,247,0.15)',
              color: '#a855f7',
              border: '1px solid rgba(168,85,247,0.3)',
            }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'rgba(168,85,247,0.25)'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'rgba(168,85,247,0.15)'}
            title="Автоформатирование — распознать блоки и отформатировать"
            data-tour="btn-format"
          >
            <Wand2 size={13} />
            Формат
          </button>
        )}
        {/* Кнопка Сохранить — подтверждает автосохранение */}
        <button
          onClick={onSave}
          disabled={isSaving}
          data-tour="btn-save"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer disabled:opacity-50"
          style={{
            background: 'rgba(99,102,241,0.15)',
            color: '#818cf8',
            border: '1px solid rgba(99,102,241,0.3)',
          }}
          onMouseEnter={e => { if (!isSaving) (e.currentTarget as HTMLElement).style.background = 'rgba(99,102,241,0.25)' }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'rgba(99,102,241,0.15)' }}
        >
          <Save size={13} />
          {isSaving ? 'Сохранение...' : 'Сохранить'}
        </button>
        {/* Кнопка Dialogue Mode */}
        {onToggleDialoguePicker && (
          <button
            onClick={onToggleDialoguePicker}
            className="h-8 rounded-lg flex items-center justify-center gap-1 cursor-pointer px-2"
            style={{
              color: dialogueActiveCharacter ? '#f59e0b' : textSecondary,
              background: dialogueActiveCharacter ? 'rgba(245,158,11,0.15)' : 'transparent',
              border: dialogueActiveCharacter ? '1px solid rgba(245,158,11,0.3)' : '1px solid transparent',
              minWidth: 32,
            }}
            onMouseEnter={e => !dialogueActiveCharacter && ((e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6')}
            onMouseLeave={e => !dialogueActiveCharacter && ((e.currentTarget as HTMLElement).style.background = 'transparent')}
            title="Dialogue Mode — диалоги персонажа"
            data-tour="btn-dialogue"
          >
            <MessageSquareText size={15} />
            {dialogueActiveCharacter && (
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', maxWidth: 64, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {dialogueActiveCharacter}
              </span>
            )}
          </button>
        )}
        {/* Кнопка Split Screen */}
        {onToggleSplitScreen && (
          <button
            onClick={onToggleSplitScreen}
            className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
            style={{
              color: isSplitScreen ? '#818cf8' : textSecondary,
              background: isSplitScreen ? 'rgba(99,102,241,0.15)' : 'transparent',
            }}
            onMouseEnter={e => !isSplitScreen && ((e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6')}
            onMouseLeave={e => !isSplitScreen && ((e.currentTarget as HTMLElement).style.background = 'transparent')}
            title="Split Screen — два окна редактора"
            data-tour="btn-split"
          >
            <Columns2 size={15} />
          </button>
        )}
        {/* Кнопка «Каркас сцен» */}
        <button
          onClick={toggleOutlineMode}
          className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
          style={{
            color: outlineMode ? '#818cf8' : textSecondary,
            background: outlineMode ? 'rgba(99,102,241,0.15)' : 'transparent',
          }}
          onMouseEnter={e => !outlineMode && ((e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6')}
          onMouseLeave={e => !outlineMode && ((e.currentTarget as HTMLElement).style.background = 'transparent')}
          title="Каркас сцен — документ, свёрнутый до шапок"
          data-tour="btn-outline"
        >
          <List size={15} />
        </button>
        {/* Кнопка Focus Mode */}
        {onToggleFocusMode && (
          <button
            onClick={onToggleFocusMode}
            className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
            style={{
              color: isFocusMode ? '#818cf8' : textSecondary,
              background: isFocusMode ? 'rgba(99,102,241,0.15)' : 'transparent',
            }}
            onMouseEnter={e => !isFocusMode && ((e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6')}
            onMouseLeave={e => !isFocusMode && ((e.currentTarget as HTMLElement).style.background = 'transparent')}
            title="Focus Mode — полноэкранный режим"
            data-tour="btn-focus"
          >
            <Maximize2 size={15} />
          </button>
        )}
        {/* Кнопка Поиск */}
        <button
          onClick={onOpenSearch}
          className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
          style={{ color: textSecondary }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6'}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
          title="Поиск (Ctrl+F)"
          data-tour="btn-search"
        >
          <Search size={15} />
        </button>
        {/* Пресет клавиатуры: двойной Enter → действие / сцена */}
        <select
          data-tour="sel-preset"
          value={enterPreset}
          onChange={(e) => setEnterPreset(e.target.value as EnterPreset)}
          className="h-8 px-1.5 rounded-lg text-[11px] cursor-pointer"
          style={{
            color: textSecondary,
            background: 'transparent',
            border: `1px solid ${colors.border}`,
            outline: 'none',
          }}
          title="Пресет клавиатуры: KinoPlan/FD — Enter→действие, сцена Ctrl+Shift+S · КИТ — Enter→сцена"
        >
          <option value="kinoplan">KinoPlan</option>
          <option value="fd">Final Draft</option>
          <option value="kit">КИТ</option>
        </select>
        {/* T-171: автозакрытие скобок/кавычек */}
        <button
          onClick={toggleAutoCloseBrackets}
          className="h-8 px-2 rounded-lg text-[11px] cursor-pointer"
          style={{
            color: autoCloseBrackets ? '#a5b4fc' : textSecondary,
            background: autoCloseBrackets ? 'rgba(99,102,241,0.15)' : 'transparent',
            border: `1px solid ${autoCloseBrackets ? 'rgba(99,102,241,0.5)' : colors.border}`,
          }}
          title="Автозакрытие скобок и кавычек при наборе: (→() · «→«» · Backspace на пустой паре удаляет обе"
          data-tour="btn-brackets"
        >
          ()
        </button>
        {/* T-72: авто-типографика при наборе */}
        <button
          onClick={toggleAutoTypography}
          className="h-8 px-2 rounded-lg text-[11px] cursor-pointer"
          style={{
            color: autoTypography ? '#a5b4fc' : textSecondary,
            background: autoTypography ? 'rgba(99,102,241,0.15)' : 'transparent',
            border: `1px solid ${autoTypography ? 'rgba(99,102,241,0.5)' : colors.border}`,
          }}
          title='Авто-типографика при наборе: --→— · "→«» · (з/к)→(З/К)'
          data-tour="btn-typography"
        >
          «»
        </button>
        {/* Экспорт выбранных сцен в .doc */}
        {onExport && (
          <button
            onClick={onExport}
            className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ color: textSecondary }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
            title="Экспорт сценария в Word (.doc)"
            data-tour="btn-export"
          >
            <Download size={15} />
          </button>
        )}
        {/* Кнопка Настройки — открывает модальное окно */}
        <button
          onClick={onOpenSettings}
          className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
          style={{ color: textSecondary }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6'}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
          title="Настройки хронометража"
          data-tour="btn-settings"
        >
          <Settings size={15} />
        </button>
        {/* Кнопка Помощь — контекстная справка по текущей вкладке */}
        <button
          onClick={onHelp}
          className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
          style={{ color: textSecondary }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6'}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
          title="Помощь (F1)"
          data-tour="btn-help"
        >
          <HelpCircle size={15} />
        </button>
        {/* Кнопка Замок формата */}
        <button
          onClick={onToggleFormatLock}
          className="w-8 h-8 rounded-lg flex items-center justify-center relative"
          style={{
            color: formatLocked ? '#f59e0b' : textSecondary,
            background: formatLocked ? 'rgba(245,158,11,0.15)' : 'transparent',
          }}
          onMouseEnter={e => !formatLocked && ((e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6')}
          onMouseLeave={e => !formatLocked && ((e.currentTarget as HTMLElement).style.background = 'transparent')}
          title={formatLocked ? 'Формат заблокирован — автоопределение отключено' : 'Формат открыт — автоопределение включено'}
          data-tour="btn-lock"
        >
          {formatLocked ? <Lock size={15} /> : <Unlock size={15} />}
        </button>
        {/* T-105: Typewriter-режим — курсор держится по центру экрана */}
        <button
          onClick={toggleTypewriterMode}
          className="w-8 h-8 rounded-lg flex items-center justify-center relative"
          style={{
            color: typewriterMode ? '#818cf8' : textSecondary,
            background: typewriterMode ? 'rgba(99,102,241,0.15)' : 'transparent',
          }}
          onMouseEnter={e => !typewriterMode && ((e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6')}
          onMouseLeave={e => !typewriterMode && ((e.currentTarget as HTMLElement).style.background = 'transparent')}
          title={typewriterMode ? 'Typewriter: курсор по центру экрана — ВКЛ' : 'Typewriter: курсор по центру экрана'}
          data-tour="btn-typewriter"
        >
          <AlignVerticalJustifyCenter size={15} />
        </button>
        {/* Кнопка Format Assistant */}
        <button
          onClick={onToggleAutoFix}
          className="w-8 h-8 rounded-lg flex items-center justify-center relative"
          style={{
            color: enableAutoFix ? '#818cf8' : textSecondary,
            background: enableAutoFix ? 'rgba(99,102,241,0.15)' : 'transparent',
          }}
          onMouseEnter={e => !enableAutoFix && ((e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6')}
          onMouseLeave={e => !enableAutoFix && ((e.currentTarget as HTMLElement).style.background = 'transparent')}
          title="Проверка форматирования"
          data-tour="btn-autofix"
        >
          <AlertTriangle size={15} />
        </button>
        {/* T-351: Демо-тур — replay walkthrough для демо-проекта */}
        {onStartTour && (
          <button
            onClick={onStartTour}
            className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ color: '#f59e0b' }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(245,158,11,0.12)' : '#fef3c7'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
            title="Демо-тур по возможностям сценария"
            data-tour="btn-tour"
          >
            <Compass size={15} />
          </button>
        )}
        {/* T-160/R-96: выход из демо-режима — демо-проект не сохраняется */}
        {onExitDemo && (
          <button
            onClick={onExitDemo}
            className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ color: '#f87171' }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(248,113,113,0.12)' : '#fef2f2'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
            title="Выйти из демо — проект не сохранится, вернёт на главную"
          >
            <LogOut size={15} />
          </button>
        )}
        {/* Кнопка правой панели — только на вкладке ТЕКСТ */}
        {onToggleRightPanel && (
          <button
            onClick={onToggleRightPanel}
            data-tour="btn-rightpanel"
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ color: textSecondary }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
          >
            {rightPanelOpen ? <X size={15} /> : <ChevronRight size={15} />}
          </button>
        )}
      </div>
    </div>
  )
}

export default memo(ScriptHeader)
