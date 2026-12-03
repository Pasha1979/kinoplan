import { useState, useCallback, useEffect, useRef } from 'react'
import { safeGetDocument } from '../utils/env'

type DocWithWebkit = Document & {
  webkitExitFullscreen?: () => void
  webkitFullscreenElement?: Element
}

export function useFocusMode() {
  const [isFocused, setIsFocused] = useState(false)
  const containerRef = useRef<HTMLElement | null>(null)

  const enter = useCallback(async () => {
    const el = safeGetDocument()?.documentElement
    try {
      if (el?.requestFullscreen) {
        await el.requestFullscreen()
      } else if (el && (el as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }).webkitRequestFullscreen) {
        await (el as HTMLElement & { webkitRequestFullscreen: () => Promise<void> }).webkitRequestFullscreen()
      }
    } catch {
      // Если fullscreen заблокирован — просто ставим флаг (fallback)
    }
    setIsFocused(true)
  }, [])

  const exit = useCallback(() => {
    setIsFocused(false)
    const doc = safeGetDocument() as DocWithWebkit | null
    if (!doc) return
    if (doc.fullscreenElement) {
      doc.exitFullscreen().catch(() => {})
    } else if (doc.webkitFullscreenElement) {
      doc.webkitExitFullscreen?.()
    }
  }, [])

  const toggle = useCallback(() => {
    if (isFocused) exit()
    else enter()
  }, [isFocused, enter, exit])

  // Слушаем выход из fullscreen через браузерную кнопку / Escape браузера
  useEffect(() => {
    const doc = safeGetDocument() as DocWithWebkit | null
    if (!doc) return
    const onFullscreenChange = () => {
      const isFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement)
      if (!isFs && isFocused) {
        setIsFocused(false)
      }
    }
    doc.addEventListener('fullscreenchange', onFullscreenChange)
    doc.addEventListener('webkitfullscreenchange', onFullscreenChange)
    return () => {
      doc.removeEventListener('fullscreenchange', onFullscreenChange)
      doc.removeEventListener('webkitfullscreenchange', onFullscreenChange)
    }
  }, [isFocused])

  return { isFocused, enter, exit, toggle, containerRef }
}
