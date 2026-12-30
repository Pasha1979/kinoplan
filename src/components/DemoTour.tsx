// T-351: демо-тур — интерактивный walkthrough по модулю «Сценарий».
// Оверлей с «прожектором» (вырезка box-shadow) вокруг целевого элемента
// + карточка с текстом и кнопками Назад/Далее/Пропустить.
// Цели помечаются атрибутом data-tour="..." в разметке.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { ScriptTab } from '../pages/Script/useScriptPageLogic'

export interface DemoTourStep {
  /** Переключить вкладку перед показом шага */
  tab?: ScriptTab
  /** CSS-селектор цели (обычно [data-tour="..."]); без него — центральная карточка */
  target?: string
  title: string
  text: string
  /** true — область цели остаётся кликабельной (шаг предлагает что-то нажать/напечатать) */
  interactive?: boolean
}

interface DemoTourProps {
  steps: DemoTourStep[]
  currentTab: ScriptTab
  onTabChange: (tab: ScriptTab) => void
  onClose: () => void
  isDark: boolean
  /** T-160/R-96: выход из демо-режима — удалить демо-проект и вернуться на Home */
  onExitDemo?: () => void
}

const PAD = 8
const TIP_W = 300

export default function DemoTour({ steps, currentTab, onTabChange, onClose, isDark, onExitDemo }: DemoTourProps) {
  const [idx, setIdx] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const [tipPos, setTipPos] = useState<{ left: number; top: number; placement: 'top' | 'bottom' }>({ left: 0, top: 0, placement: 'bottom' })
  const measureRef = useRef<() => void>(() => {})
  const currentTabRef = useRef(currentTab)

  useEffect(() => {
    currentTabRef.current = currentTab
  }, [currentTab])

  const step = steps[Math.min(idx, steps.length - 1)]

  const measure = useCallback(() => {
    if (!step?.target) { setRect(null); return }
    const el = document.querySelector(step.target)
    if (!el) { setRect(null); return }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' as ScrollBehavior })
    const r = el.getBoundingClientRect()
    setRect(r)
    const vw = window.innerWidth
    const vh = window.innerHeight
    const left = Math.max(12, Math.min(r.left + r.width / 2 - TIP_W / 2, vw - TIP_W - 12))
    const spaceBelow = vh - r.bottom
    const spaceAbove = r.top
    // карточка ~170px высотой + отступ
    if (spaceBelow > 190 || spaceBelow >= spaceAbove) {
      setTipPos({ left, top: Math.min(r.bottom + 12, vh - 200), placement: 'bottom' })
    } else {
      setTipPos({ left, top: Math.max(12, r.top - 190), placement: 'top' })
    }
  }, [step])

  useEffect(() => {
    measureRef.current = measure
  }, [measure])

  // Переключение вкладки — ТОЛЬКО при смене шага: ручной клик пользователя
  // по другой вкладке не должен «дёргать» тур обратно
  useEffect(() => {
    if (step.tab && step.tab !== currentTabRef.current) onTabChange(step.tab)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx])

  // Поиск и замер цели — при смене шага и при смене вкладки (в т.ч. ручной)
  useEffect(() => {
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const tick = () => {
      tries++
      measureRef.current()
      // до ~1.6с ждём появления цели (рендер вкладки), потом сдаёмся → центр
      if (tries < 20) timer = setTimeout(tick, 80)
    }
    timer = setTimeout(tick, 60)
    return () => { if (timer) clearTimeout(timer) }
  }, [idx, currentTab])

  // Перепозиционирование при скролле/ресайзе
  useEffect(() => {
    const onMove = () => measureRef.current()
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [])

  // Esc — пропустить
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const last = idx === steps.length - 1
  const cardBg = isDark ? '#1e1e3a' : '#ffffff'
  const textPrimary = isDark ? '#f1f5f9' : '#0f172a'
  const textSecondary = isDark ? '#94a3b8' : '#64748b'
  const border = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)'

  return (
    <div className="fixed inset-0 z-[10000] pointer-events-none" data-testid="demo-tour">
      {/* Блокер кликов по странице — на интерактивных шагах область цели
          остаётся свободной (дим собирается из 4 прямоугольников вокруг неё).
          pointer-events-auto обязателен: корень pointer-events-none,
          иначе клики проходили бы и сквозь дим */}
      {(!rect || !step.interactive) && (
        <div className="absolute inset-0" style={{ background: 'transparent', pointerEvents: 'auto' }} />
      )}

      {/* Прожектор: вырезка вокруг цели */}
      {rect && (
        <>
          <div
            className="absolute pointer-events-none transition-all duration-200"
            style={{
              left: rect.left - PAD,
              top: rect.top - PAD,
              width: rect.width + PAD * 2,
              height: rect.height + PAD * 2,
              borderRadius: 12,
              boxShadow: step.interactive
                ? '0 0 0 2px rgba(129,140,248,0.9)'
                : '0 0 0 9999px rgba(0,0,0,0.62), 0 0 0 2px rgba(129,140,248,0.9)',
            }}
          />
          {step.interactive && (() => {
            const vw = window.innerWidth
            const vh = window.innerHeight
            const x1 = rect.left - PAD
            const y1 = rect.top - PAD
            const x2 = rect.right + PAD
            const y2 = rect.bottom + PAD
            const dim = { position: 'absolute' as const, background: 'rgba(0,0,0,0.62)', pointerEvents: 'auto' as const }
            return (
              <>
                <div style={{ ...dim, left: 0, top: 0, width: vw, height: Math.max(0, y1) }} />
                <div style={{ ...dim, left: 0, top: y2, width: vw, height: Math.max(0, vh - y2) }} />
                <div style={{ ...dim, left: 0, top: y1, width: Math.max(0, x1), height: y2 - y1 }} />
                <div style={{ ...dim, left: x2, top: y1, width: Math.max(0, vw - x2), height: y2 - y1 }} />
              </>
            )
          })()}
        </>
      )}
      {!rect && (
        <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.62)', pointerEvents: 'auto' }} />
      )}

      {/* Карточка подсказки */}
      <div
        className="absolute rounded-2xl shadow-2xl"
        style={{
          left: rect ? tipPos.left : Math.max(12, (window.innerWidth - TIP_W) / 2),
          top: rect ? tipPos.top : '50%',
          transform: rect ? undefined : 'translateY(-50%)',
          width: TIP_W,
          background: cardBg,
          border: `1px solid ${border}`,
          padding: '16px 18px',
          zIndex: 1,
          pointerEvents: 'auto',
        }}
      >
        <div className="flex items-start justify-between gap-3 mb-1">
          <h3 className="text-sm font-bold" style={{ color: textPrimary }}>{step.title}</h3>
          <button
            onClick={onClose}
            className="shrink-0 rounded-md p-1 transition-colors kp-hover"
            style={{ color: textSecondary }}
            title="Пропустить тур (Esc)"
          >
            <X size={14} />
          </button>
        </div>
        <p className="text-xs leading-relaxed mb-3" style={{ color: textSecondary }}>{step.text}</p>

        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium" style={{ color: textSecondary }}>
            {idx + 1} / {steps.length}
          </span>
          <div className="flex gap-2">
            {last && onExitDemo && (
              <button
                onClick={onExitDemo}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors hover:brightness-110"
                style={{
                  color: '#f87171',
                  background: isDark ? 'rgba(248,113,113,0.12)' : '#fef2f2',
                  border: `1px solid ${isDark ? 'rgba(248,113,113,0.3)' : 'rgba(248,113,113,0.4)'}`,
                }}
                title="Демо-проект не сохраняется — удалит его и вернёт на главную"
              >
                Выйти из демо
              </button>
            )}
            <button
              onClick={() => setIdx((i) => Math.max(0, i - 1))}
              disabled={idx === 0}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-30"
              style={{
                color: textPrimary,
                background: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)',
                border: `1px solid ${border}`,
              }}
            >
              <ChevronLeft size={13} /> Назад
            </button>
            <button
              onClick={() => (last ? onClose() : setIdx((i) => i + 1))}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-colors hover:brightness-110"
              style={{ background: 'linear-gradient(135deg, #f97316, #ef4444)' }}
            >
              {last ? 'Завершить' : 'Далее'} {!last && <ChevronRight size={13} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
