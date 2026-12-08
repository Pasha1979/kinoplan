import { useRef, useCallback, useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'

export interface MultiRange {
  from: number
  to: number
  blockType: string
}

interface MultiCursorState {
  ranges: MultiRange[]
}

const pluginKey = new PluginKey<MultiCursorState>('multiCursor')

/**
 * Текстовый узел, содержащий позицию pos, и смещение внутри его текста.
 * Необходим потому, что textContent склеивает inline-узлы (hardBreak
 * не даёт символа, но занимает позицию) — pos-смещения по textContent
 * «плывут» (та же ловушка, что в T-336 для поиска по документу).
 */
function textNodeInfo(doc: PMNode, pos: number): { text: string; index: number; start: number; blockType: string } | null {
  const $pos = doc.resolve(pos)
  const parent = $pos.parent
  const contentStart = $pos.start()
  let off = 0
  for (let i = 0; i < parent.childCount; i++) {
    const child = parent.child(i)
    const next = off + child.nodeSize
    if (pos <= contentStart + next || i === parent.childCount - 1) {
      if (child.isText && child.text) {
        return { text: child.text, index: Math.max(0, Math.min(pos - (contentStart + off), child.text.length)), start: contentStart + off, blockType: parent.type.name }
      }
      return null
    }
    off = next
  }
  return null
}

export function useMultiCursor() {
  // rangesRef/isActiveRef — синхронные зеркала plugin state (источник
  // истины — плагин: PM сам мапит позиции через ЛЮБУЮ транзакцию,
  // включая hardBreak, вставки и чужие delete — дрейфа нет).
  const rangesRef = useRef<MultiRange[]>([])
  const isActiveRef = useRef(false)
  const [activeCount, setActiveCount] = useState(0)

  const syncFromState = useCallback((editor: Editor | null) => {
    if (!editor) return
    const st = pluginKey.getState(editor.state)
    rangesRef.current = st ? st.ranges.map((r) => ({ ...r })) : []
    isActiveRef.current = rangesRef.current.length > 0
    setActiveCount(rangesRef.current.length)
  }, [])

  const commitRanges = useCallback((editor: Editor, ranges: MultiRange[]) => {
    editor.view.dispatch(editor.state.tr.setMeta(pluginKey, { ranges }))
    syncFromState(editor)
  }, [syncFromState])

  // ProseMirror plugin: ranges живут в state и мапятся через mapping
  // каждой транзакции; decorations выводятся из ranges — отдельный
  // meta-канал не нужен.
  const pluginRef = useRef(
    new Plugin<MultiCursorState>({
      key: pluginKey,
      state: {
        init(): MultiCursorState { return { ranges: [] } },
        apply(tr, old): MultiCursorState {
          const meta = tr.getMeta(pluginKey) as { ranges?: MultiRange[] } | undefined
          if (meta?.ranges) return { ranges: meta.ranges }
          return {
            ranges: old.ranges.map((r) => ({
              ...r,
              from: tr.mapping.map(r.from, -1),
              to: tr.mapping.map(r.to, 1),
            })),
          }
        },
      },
      props: {
        decorations(state) {
          const st = pluginKey.getState(state)
          const ranges = st?.ranges ?? []
          if (ranges.length <= 1) return null
          return DecorationSet.create(
            state.doc,
            ranges.map((r) => Decoration.inline(r.from, r.to, { class: 'multi-cursor-selection' })),
          )
        },
      },
    })
  )

  const exitMultiSelection = useCallback((editor: Editor | null) => {
    if (editor) {
      commitRanges(editor, [])
    } else {
      rangesRef.current = []
      isActiveRef.current = false
      setActiveCount(0)
    }
  }, [commitRanges])

  // Поиск следующего совпадения внутри блока — по ТЕКСТОВЫМ узлам,
  // чтобы hardBreak не ломал позиции (матч через границу hardBreak
  // не находится — тот же осознанный trade-off, что в T-336).
  const findInBlock = useCallback((node: PMNode, pos: number, searchText: string, searchFrom: number, taken: MultiRange[]): MultiRange | null => {
    const startPos = pos + 1
    let found: MultiRange | null = null
    node.forEach((child, childOffset) => {
      if (found || !child.isText || !child.text) return
      const base = startPos + childOffset
      const idx = child.text.indexOf(searchText, Math.max(0, searchFrom - base))
      if (idx === -1) return
      const matchFrom = base + idx
      const matchTo = matchFrom + searchText.length
      if (!taken.some((r) => r.from === matchFrom && r.to === matchTo)) {
        found = { from: matchFrom, to: matchTo, blockType: node.type.name }
      }
    })
    return found
  }, [])

  const findNext = useCallback((editor: Editor, searchText: string, searchFrom: number, blockType: string, taken: MultiRange[]): MultiRange | null => {
    const { doc } = editor.state
    let found: MultiRange | null = null
    doc.descendants((node, pos) => {
      if (found) return false
      if (node.type.name !== blockType || !node.isBlock) return true
      const hit = findInBlock(node, pos, searchText, searchFrom, taken)
      if (hit) found = hit
      return true
    })
    return found
  }, [findInBlock])

  // Ctrl+D — добавить следующее совпадение (только в том же типе блока).
  // T-347: wrap-around — дойдя до конца, ищем с начала документа.
  const addNextMatch = useCallback((editor: Editor): boolean => {
    syncFromState(editor)
    const { state } = editor
    const { selection, doc } = state
    const { from, to } = selection

    let searchText: string
    let searchFrom: number
    let searchBlockType: string

    const ranges = rangesRef.current
    if (ranges.length === 0) {
      // Первый Ctrl+D: если нет выделения — выделяем слово под курсором
      if (from === to) {
        const info = textNodeInfo(doc, from)
        if (!info) return false
        const before = info.text.slice(0, info.index).match(/[\p{L}\p{N}_\-']*$/u)
        const after = info.text.slice(info.index).match(/^[\p{L}\p{N}_\-']*/u)
        const wordStart = info.index - (before ? before[0].length : 0)
        const wordEnd = info.index + (after ? after[0].length : 0)
        if (wordEnd === wordStart) return false
        searchText = info.text.slice(wordStart, wordEnd)
        searchFrom = info.start + wordEnd
        searchBlockType = info.blockType
        // Коммитим в plugin state — источник истины; иначе следующий
        // syncFromState «потеряет» первый range
        const first: MultiRange = {
          from: info.start + wordStart,
          to: info.start + wordEnd,
          blockType: searchBlockType,
        }
        commitRanges(editor, [first])
        // Визуальный фидбек: слово реально выделяется (как в VS Code)
        editor.chain().setTextSelection({ from: first.from, to: first.to }).run()
      } else {
        searchText = doc.textBetween(from, to)
        searchFrom = to
        searchBlockType = doc.resolve(from).parent.type.name || 'paragraph'
        const first: MultiRange = { from, to, blockType: searchBlockType }
        commitRanges(editor, [first])
      }
    } else {
      const lastRange = ranges[ranges.length - 1]
      searchText = doc.textBetween(lastRange.from, lastRange.to)
      searchFrom = lastRange.to
      searchBlockType = lastRange.blockType
    }

    if (!searchText || rangesRef.current.length >= 50) return false

    const taken = [...rangesRef.current]
    // Сначала от курсора вперёд, при промахе — с начала документа (wrap)
    let found = findNext(editor, searchText, searchFrom, searchBlockType, taken)
    if (!found && searchFrom > 0) {
      found = findNext(editor, searchText, 0, searchBlockType, taken)
    }

    if (found) {
      const next = [...rangesRef.current, found]
      isActiveRef.current = true
      commitRanges(editor, next)
      editor.chain().setTextSelection({ from: found.to, to: found.to }).run()
    }
    return !!found
  }, [syncFromState, findNext, commitRanges])

  // Применить введённый текст ко всем ranges одной транзакцией
  const applyTextToRanges = useCallback((editor: Editor, text: string): boolean => {
    syncFromState(editor)
    const ranges = rangesRef.current
    if (ranges.length <= 1) return false
    const originalRanges = [...ranges]
    const sorted = [...originalRanges].sort((a, b) => b.from - a.from)
    const tr = editor.state.tr
    sorted.forEach((range) => { tr.insertText(text, range.from, range.to) })
    const mapping = tr.mapping
    const next = originalRanges.map((range) => {
      const newFrom = mapping.map(range.from)
      return { from: newFrom, to: newFrom + text.length, blockType: range.blockType }
    })
    // Meta едет в ТОЙ ЖЕ транзакции — один шаг undo, не два
    tr.setMeta(pluginKey, { ranges: next })
    editor.view.dispatch(tr)
    syncFromState(editor)
    return true
  }, [syncFromState, commitRanges])

  // T-347: Backspace/Delete по ВСЕМ ranges (раньше удалялся только
  // диапазон под курсором, остальные «плыли»). Collapsed-каретка
  // удаляет соседний символ внутри того же текстового блока.
  const deleteRanges = useCallback((editor: Editor, direction: 'backward' | 'forward'): boolean => {
    syncFromState(editor)
    const ranges = rangesRef.current
    if (ranges.length === 0) return false
    const tr = editor.state.tr
    const sorted = [...ranges].sort((a, b) => b.from - a.from)
    for (const r of sorted) {
      if (r.from !== r.to) {
        tr.delete(r.from, r.to)
        continue
      }
      const $pos = tr.doc.resolve(r.from)
      if (!$pos.parent.isTextblock) continue
      if (direction === 'backward' && $pos.parentOffset > 0) {
        tr.delete(r.from - 1, r.from)
      } else if (direction === 'forward' && $pos.parentOffset < $pos.parent.content.size) {
        tr.delete(r.from, r.from + 1)
      }
    }
    if (!tr.docChanged) return false
    // Все ranges схлопываются в точки на местах удаления
    const collapsed = ranges
      .map((r) => {
        const pos = tr.mapping.map(r.from, -1)
        return { from: pos, to: pos, blockType: r.blockType }
      })
      .sort((a, b) => a.from - b.from)
    tr.setMeta(pluginKey, { ranges: collapsed })
    editor.view.dispatch(tr)
    syncFromState(editor)
    return true
  }, [syncFromState])

  // Обратная совместимость: decorations теперь выводятся из state,
  // внешних вызовов нет — оставлен no-op для API.
  const updateDecorations = useCallback((_editor: Editor | null) => {
    // decorations вычисляются пропом plugin'а на каждое состояние
  }, [])

  return {
    plugin: pluginRef.current,
    isActiveRef,
    rangesRef,
    activeCount,
    addNextMatch,
    exitMultiSelection,
    applyTextToRanges,
    deleteRanges,
    refresh: syncFromState,
    updateDecorations,
  }
}
