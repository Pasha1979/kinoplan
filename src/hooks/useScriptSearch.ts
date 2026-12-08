import { useState, useCallback, useRef, useEffect } from 'react'
import type { Editor } from '@tiptap/react'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { Plugin, PluginKey } from 'prosemirror-state'

export type SearchBlockType = 'sceneHeader' | 'sceneCast' | 'sceneAction' | 'sceneCharacter' | 'sceneDialog' | 'sceneParenthetical' | 'sceneTransition'
export type SearchBlockFilter = SearchBlockType[]  // пустой массив = везде

export interface SearchMatch {
  from: number
  to: number
  text: string
  blockType: string
}

export const searchPluginKey = new PluginKey('scriptSearch')

const SEARCHABLE_BLOCKS = new Set([
  'sceneHeader', 'sceneCast', 'sceneAction', 'sceneCharacter',
  'sceneDialog', 'sceneParenthetical', 'sceneTransition', 'paragraph',
])

export function useScriptSearch(editor: Editor | null) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SearchBlockFilter>([])
  const [matches, setMatches] = useState<SearchMatch[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isOpen, setIsOpen] = useState(false)
  const [isReplaceOpen, setIsReplaceOpen] = useState(false)
  const [replaceText, setReplaceText] = useState('')

  const matchesRef = useRef<SearchMatch[]>([])
  const currentIndexRef = useRef(0)
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Запуск поиска (с дебаунсом для больших документов)
  const search = useCallback((q: string, f: SearchBlockFilter = filter) => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current)

    if (!editor || !q.trim()) {
      setMatches([])
      matchesRef.current = []
      clearDecorations(editor)
      return
    }

    searchTimeoutRef.current = setTimeout(() => {
      const lowerQuery = q.toLowerCase()
      const found: SearchMatch[] = []
      const { doc } = editor.state

      // T-336: итерируем текстовые БЛОКИ и собираем inline-текст
      // соседних text-узлов в «прогоны»: pos текстового узла уже
      // учитывает hardBreak/инлайн-ноды, поэтому позиции не «плывут».
      // T-336fix: соседние text-узлы (граница bold/italic — не нода)
      // склеиваются в один прогон → совпадение на стыке марок
      // («ИВАН» где «ИВ» жирное) снова находится; hardBreak — атом,
      // разрывает прогон (как и раньше — через границу строки не ищем).
      doc.descendants((node, pos) => {
        const blockType = node.type.name
        if (!node.isBlock || !SEARCHABLE_BLOCKS.has(blockType)) return
        if (f.length > 0 && !f.includes(blockType as SearchBlockType)) return false

        let runText = ''
        let runStart = -1
        let runEnd = -1
        const flush = () => {
          if (runStart < 0) return
          const lowerRun = runText.toLowerCase()
          let idx = lowerRun.indexOf(lowerQuery)
          while (idx !== -1) {
            found.push({
              from: runStart + idx,
              to: runStart + idx + q.length,
              text: runText.slice(idx, idx + q.length),
              blockType,
            })
            idx = lowerRun.indexOf(lowerQuery, idx + 1)
          }
          runText = ''
          runStart = -1
          runEnd = -1
        }

        node.forEach((child, offset) => {
          const cpos = pos + 1 + offset
          if (child.isText && child.text) {
            if (runStart >= 0 && cpos === runEnd) runText += child.text
            else { flush(); runText = child.text; runStart = cpos }
            runEnd = cpos + child.text.length
          } else {
            flush()
          }
        })
        flush()
        return false
      })

      setMatches(found)
      matchesRef.current = found
      setCurrentIndex(0)
      currentIndexRef.current = 0

      applyDecorations(editor, found, 0)

      // Скролл к первому совпадению
      if (found.length > 0) {
        scrollToMatch(editor, found[0])
      }
    }, 150)
  }, [editor, filter])

  // Навигация вперёд
  const goNext = useCallback(() => {
    const m = matchesRef.current
    if (!m.length || !editor) return
    const next = (currentIndexRef.current + 1) % m.length
    currentIndexRef.current = next
    setCurrentIndex(next)
    applyDecorations(editor, m, next)
    scrollToMatch(editor, m[next])
  }, [editor])

  // Навигация назад
  const goPrev = useCallback(() => {
    const m = matchesRef.current
    if (!m.length || !editor) return
    const prev = (currentIndexRef.current - 1 + m.length) % m.length
    currentIndexRef.current = prev
    setCurrentIndex(prev)
    applyDecorations(editor, m, prev)
    scrollToMatch(editor, m[prev])
  }, [editor])

  // Открыть поиск
  const open = useCallback((replace = false) => {
    setIsOpen(true)
    setIsReplaceOpen(replace)
  }, [])

  // Закрыть поиск
  const close = useCallback(() => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current)
    setIsOpen(false)
    setIsReplaceOpen(false)
    setQuery('')
    setReplaceText('')
    setMatches([])
    matchesRef.current = []
    clearDecorations(editor)
  }, [editor])

  // T-336: правки документа с открытой панелью поиска делали позиции
  // совпадений устаревшими → replaceCurrent удалял чужой диапазон.
  // Пересчитываем совпадения на каждое обновление документа (debounce внутри search).
  useEffect(() => {
    if (!editor || !isOpen || !query.trim()) return
    const handler = () => search(query, filter)
    editor.on('update', handler)
    return () => { editor.off('update', handler) }
  }, [editor, isOpen, query, filter, search])

  // Заменить текущее совпадение
  const replaceCurrent = useCallback(() => {
    const m = matchesRef.current
    if (!editor || !m.length) return
    // Безопасность: сбрасываем индекс если он вышел за границы
    if (currentIndexRef.current >= m.length) {
      currentIndexRef.current = 0
    }
    const match = m[currentIndexRef.current]
    if (!match) return
    // T-336: insertText — plain text, без HTML-парсинга
    // (replaceText с '<'/'&' раньше ломал содержимое документа)
    editor.view.dispatch(editor.state.tr.insertText(replaceText, match.from, match.to))
    // Сбрасываем индекс и очищаем matches перед асинхронным перезапуском поиска
    currentIndexRef.current = 0
    setCurrentIndex(0)
    matchesRef.current = []
    setMatches([])
    // Перезапускаем поиск после замены
    setTimeout(() => search(query, filter), 50)
  }, [editor, replaceText, query, filter, search])

  // Заменить все совпадения
  const replaceAll = useCallback(() => {
    const m = matchesRef.current
    if (!editor || !m.length) return
    // Заменяем с конца, чтобы не сбить позиции
    const sorted = [...m].sort((a, b) => b.from - a.from)
    const tr = editor.state.tr
    // T-336: пропускаем перекрывающиеся совпадения («аа» в «ааа») —
    // иначе вторая замена попадала в уже изменённый диапазон
    let prevFrom: number | null = null
    for (const match of sorted) {
      if (prevFrom !== null && match.to > prevFrom) continue
      tr.insertText(replaceText, match.from, match.to)
      prevFrom = match.from
    }
    editor.view.dispatch(tr)
    // Сбрасываем индекс и очищаем matches после массовой замены
    currentIndexRef.current = 0
    setCurrentIndex(0)
    matchesRef.current = []
    setMatches([])
    setTimeout(() => search(query, filter), 50)
  }, [editor, replaceText, query, filter, search])

  return {
    query, setQuery,
    filter, setFilter,
    matches, currentIndex,
    isOpen, isReplaceOpen,
    replaceText, setReplaceText,
    search, goNext, goPrev,
    open, close,
    replaceCurrent, replaceAll,
  }
}

// --- Утилиты ---

function scrollToMatch(editor: Editor, match: SearchMatch) {
  const { view } = editor
  const domNode = view.nodeDOM(match.from)
  if (domNode instanceof HTMLElement) {
    domNode.scrollIntoView({ behavior: 'smooth', block: 'center' })
  } else {
    // fallback — через координаты
    try {
      const coords = view.coordsAtPos(match.from)
      const editorEl = view.dom.parentElement
      if (editorEl) {
        editorEl.scrollTo({ top: coords.top + editorEl.scrollTop - 200, behavior: 'smooth' })
      }
    } catch {}
  }
}

function applyDecorations(editor: Editor, matches: SearchMatch[], currentIndex: number) {
  const { tr, doc } = editor.state
  const decorations: Decoration[] = matches.map((match, i) => {
    const isCurrent = i === currentIndex
    return Decoration.inline(match.from, match.to, {
      style: isCurrent
        ? 'background: #f97316; color: #fff; border-radius: 2px;'
        : 'background: #fbbf24; color: #111; border-radius: 2px;',
      class: isCurrent ? 'search-current' : 'search-match',
    })
  })

  const decoSet = DecorationSet.create(doc, decorations)
  const newTr = tr.setMeta(searchPluginKey, { decorations: decoSet })
  editor.view.dispatch(newTr)
}

function clearDecorations(editor: Editor | null) {
  if (!editor) return
  const { tr } = editor.state
  editor.view.dispatch(tr.setMeta(searchPluginKey, { decorations: DecorationSet.empty }))
}

// ProseMirror Plugin для хранения декораций
export function createSearchPlugin(): Plugin {
  return new Plugin({
    key: searchPluginKey,
    state: {
      init() {
        return DecorationSet.empty
      },
      apply(tr, old) {
        const meta = tr.getMeta(searchPluginKey)
        if (meta?.decorations !== undefined) {
          return meta.decorations
        }
        return old.map(tr.mapping, tr.doc)
      },
    },
    props: {
      decorations(state) {
        return this.getState(state)
      },
    },
  })
}
