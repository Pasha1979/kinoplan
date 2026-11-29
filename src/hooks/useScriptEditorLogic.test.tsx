// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useScriptEditorLogic } from './useScriptEditorLogic'
import type { SmartTypeSuggestion } from './useSmartType'
import { useUiStore } from '../store/uiStore'
import type { Editor } from '@tiptap/core'

// jsdom не реализует elementFromPoint — нужен Placeholder-расширению прода
if (typeof document !== 'undefined' && !document.elementFromPoint) {
  ;(document as Document & { elementFromPoint: () => null }).elementFromPoint = () => null
}

const baseOpts = {
  format: 'russian' as const,
  projectType: 'film' as const,
  projectId: 'p1',
  currentSeries: 0,
  fontFamily: 'Courier New',
  fontSize: 12,
  isDark: true,
  genreCoefficient: 1,
  timingSystem: 'page' as const,
}

// Реальный DOM-евент — проходит весь плагинный порядок прода
const enter = (editor: Editor) => {
  editor.view.dom.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  )
}

const blockTypes = (editor: Editor) => {
  const types: string[] = []
  editor.state.doc.forEach((n) => types.push(n.type.name))
  return types
}

/** Позиция в КОНЦЕ первого top-level блока нужного типа (как курсор набравшего) */
const posInside = (editor: Editor, type: string, occurrence = 0) => {
  let found: number | null = null
  editor.state.doc.forEach((n, pos) => {
    if (n.type.name === type && occurrence-- === 0 && found === null) found = pos + n.nodeSize - 1
  })
  return found!
}


beforeEach(() => {
  useUiStore.setState({ enterPreset: 'kinoplan' })
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => { useUiStore.setState({ enterPreset: 'kinoplan' }) })

describe('useScriptEditorLogic: Enter-цепочки (пресет kinoplan)', () => {
  it('шапка с «— ВРЕМЯ.» авто-переходит в состав, Enter в составе → действие', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    // Шапка с точкой после времени → авто-сплит в sceneCast (прод-фича onUpdate)
    act(() => { editor.commands.setContent('<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ.</div>') })
    expect(blockTypes(editor)).toContain('sceneCast')
    // Enter внутри состава → действие
    act(() => { editor.commands.setTextSelection(posInside(editor, 'sceneCast')) })
    act(() => { enter(editor) })
    expect(blockTypes(editor)).toContain('sceneAction')
    unmount()
  })

  it('Enter в шапке без точки → переход в состав', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => { editor.commands.setContent('<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ</div>') })
    act(() => { editor.commands.setTextSelection(posInside(editor, 'sceneHeader')) })
    act(() => { enter(editor) })
    const types = blockTypes(editor)
    const headerIdx = types.indexOf('sceneHeader')
    expect(types[headerIdx + 1]).toBe('sceneCast')
    unmount()
  })

  it('персонаж → реплика', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => { editor.commands.setContent('<div data-type="scene-character">ИВАН</div>') })
    act(() => { editor.commands.setTextSelection(posInside(editor, 'sceneCharacter')) })
    act(() => { enter(editor) })
    const types = blockTypes(editor)
    expect(types[types.indexOf('sceneCharacter') + 1]).toBe('sceneDialog')
    unmount()
  })

  it('пустой диалог + Enter → действие (двойной Enter)', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => { editor.commands.setContent('<div data-type="scene-dialog"></div>') })
    act(() => { editor.commands.setTextSelection(posInside(editor, 'sceneDialog')) })
    act(() => { enter(editor) })
    const types = blockTypes(editor)
    expect(types).toContain('sceneAction')
    unmount()
  })

  it('пустое действие + Enter (kinoplan) → paragraph, НЕ новая сцена', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => { editor.commands.setContent('<div data-type="scene-action"></div>') })
    act(() => { editor.commands.setTextSelection(posInside(editor, 'sceneAction')) })
    const before = blockTypes(editor).filter((t) => t === 'sceneHeader').length
    act(() => { enter(editor) })
    expect(blockTypes(editor).filter((t) => t === 'sceneHeader').length).toBe(before)
    expect(blockTypes(editor)).toContain('paragraph')
    unmount()
  })
})

describe('useScriptEditorLogic: пресет kit', () => {
  it('пустое действие + Enter (kit) → новая сцена с номером', async () => {
    useUiStore.setState({ enterPreset: 'kit' })
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent(
        '<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ</div><div data-type="scene-action"></div>'
      )
    })
    act(() => { editor.commands.setTextSelection(posInside(editor, 'sceneAction')) })
    act(() => { enter(editor) })
    expect(blockTypes(editor).filter((t) => t === 'sceneHeader')).toHaveLength(2)
    const lastHeader = editor.state.doc.child(
      blockTypes(editor).lastIndexOf('sceneHeader')
    )
    expect(lastHeader.textContent).toMatch(/^2\.\s*$/)
    unmount()
  })
})

describe('useScriptEditorLogic: автокапс и автонумерация', () => {
  it('«иван» в блоке персонажа → «ИВАН», курсор сохраняется', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-character"></div>')
      editor.commands.insertContent('иван')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(editor.state.doc.firstChild?.textContent).toBe('ИВАН')
    const { from } = editor.state.selection
    const nodeStart = editor.state.selection.$from.start()
    expect(from).toBe(nodeStart + 'ИВАН'.length)
    unmount()
  })

  it('автонумерация film: «инт.» → «1. ИНТ.»', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic({ ...baseOpts, projectType: 'film' }))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-header"></div>')
      editor.commands.insertContent('ИНТ. ДОМ — ДЕНЬ')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(editor.state.doc.firstChild?.textContent).toMatch(/^1\.\s*ИНТ\./)
    unmount()
  })

  it('автонумерация serial: «инт.» → «S-N. ИНТ.»', async () => {
    const { result, unmount } = renderHook(() =>
      useScriptEditorLogic({ ...baseOpts, projectType: 'serial', currentSeries: 3 })
    )
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-header"></div>')
      editor.commands.insertContent('ИНТ. ДОМ — ДЕНЬ')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(editor.state.doc.firstChild?.textContent).toMatch(/^3-1\.\s*ИНТ\./)
    unmount()
  })
})

describe('useScriptEditorLogic: спецсимволы и Shift+Enter', () => {
  it('имя с & и < не искажается при вставке через insertText', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-action"></div>')
      editor.chain().command(({ tr }) => { tr.insertText('ТОМ & ДЖЕРРИ <x>'); return true }).run()
    })
    expect(editor.state.doc.firstChild?.textContent).toBe('ТОМ & ДЖЕРРИ <x>')
    unmount()
  })

  it('Shift+Enter — мягкий перенос внутри блока (hardBreak)', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-dialog">Строка один</div>')
      editor.commands.setTextSelection(posInside(editor, 'sceneDialog'))
    })
    act(() => { editor.commands.setHardBreak() })
    const dialog = blockTypes(editor).filter((t) => t === 'sceneDialog')
    expect(dialog).toHaveLength(1) // блок не разделился
    let hasBreak = false
    editor.state.doc.forEach((n) => {
      if (n.type.name === 'sceneDialog') {
        n.forEach((c) => { if (c.type.name === 'hardBreak') hasBreak = true })
      }
    })
    expect(hasBreak).toBe(true)
    unmount()
  })
})

// ─── T-279: НАТ и смешанные типы — детект и автонумерация ──────────────────
describe('useScriptEditorLogic: НАТ и смешанные типы (T-279)', () => {
  it('film: «НАТ. УЛИЦА — ДЕНЬ» → «1. НАТ. УЛИЦА — ДЕНЬ»', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic({ ...baseOpts, projectType: 'film' }))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-header"></div>')
      editor.commands.insertContent('НАТ. УЛИЦА — ДЕНЬ')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(editor.state.doc.firstChild?.textContent).toMatch(/^1\.\s*НАТ\.\s*УЛИЦА/)
    unmount()
  })

  it('«НАТ/ИНТ. МАШИНА — ДЕНЬ» детектится как шапка и нумеруется', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic({ ...baseOpts, projectType: 'film' }))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-action"></div>')
      editor.commands.insertContent('НАТ/ИНТ. МАШИНА — ДЕНЬ')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(editor.state.doc.firstChild?.type.name).toBe('sceneHeader')
    expect(editor.state.doc.firstChild?.textContent).toMatch(/^\d+\.\s*НАТ\/ИНТ\./)
    unmount()
  })

  it('serial (серия 2): «НАТ. …» → «2-1. НАТ. …», «5. НАТ. …» → «2-5. НАТ. …»', async () => {
    const { result, unmount } = renderHook(() =>
      useScriptEditorLogic({ ...baseOpts, projectType: 'serial', currentSeries: 2 })
    )
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-header"></div>')
      editor.commands.insertContent('НАТ. УЛИЦА — ДЕНЬ')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(editor.state.doc.firstChild?.textContent).toMatch(/^2-1\.\s*НАТ\./)
    unmount()

    const t2 = renderHook(() =>
      useScriptEditorLogic({ ...baseOpts, projectType: 'serial', currentSeries: 2 })
    )
    await act(async () => {})
    const editor2 = t2.result.current.editor!
    act(() => {
      editor2.commands.setContent('<div data-type="scene-header"></div>')
      editor2.commands.insertContent('5. НАТ. УЛИЦА — ДЕНЬ')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(editor2.state.doc.firstChild?.textContent).toMatch(/^2-5\.\s*НАТ\./)
    t2.unmount()
  })

  it('«ИНТРИГА героя» в действии НЕ становится шапкой (ложный детект)', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => { editor.commands.setContent('<div data-type="scene-action"></div>') })
    act(() => { editor.commands.insertContent('ИНТРИГА героя') })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(editor.state.doc.firstChild?.type.name).toBe('sceneAction')
    unmount()
  })

  it('round-trip: «1. ИНТ/ЭКСТ. ДОМ — ДЕНЬ» → экстрактор видит сцену типа ИНТ-ЭКСТ', async () => {
    const { createTestEditor } = await import('../test-utils/createTestEditor')
    const { extractScenesFromDocument } = await import('../utils/sceneExtractor')
    const e = createTestEditor({ content: '<div data-type="scene-header">1. ИНТ/ЭКСТ. ДОМ — ДЕНЬ</div>' })
    const scenes = extractScenesFromDocument({
      doc: e.state.doc, forcedPages: 1.0, precisePagesFallback: 1.0,
      timingSystem: 'page', genreCoefficient: 1.0,
    }).scenes
    expect(scenes).toHaveLength(1)
    expect(scenes[0].type).toBe('ИНТ-ЭКСТ')
    e.destroy()
  })
})

// ─── T-283: авто-переход к составу не плодит дубли cast ────────────────────
describe('useScriptEditorLogic: авто-переход к составу без дублей (T-283)', () => {
  it('шапка + существующий sceneCast → переход в него, второго cast нет', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent(
        '<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ</div><div data-type="scene-cast">ИВАН</div>')
    })
    // перенабор точки в конце шапки → триггер авто-перехода
    act(() => {
      editor.commands.setTextSelection(posInside(editor, 'sceneHeader'))
      editor.commands.insertContent('.')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    const casts = blockTypes(editor).filter((t) => t === 'sceneCast')
    expect(casts).toHaveLength(1)
    expect(editor.state.doc.textContent).toContain('ИВАН')
    // курсор ушёл в cast-блок
    expect(editor.state.selection.$from.node().type.name).toBe('sceneCast')
    unmount()
  })

  it('шапка без cast → авто-переход создаёт cast (регрессия)', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ</div>')
      editor.commands.setTextSelection(posInside(editor, 'sceneHeader'))
      editor.commands.insertContent('.')
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 150)) })
    expect(blockTypes(editor)).toContain('sceneCast')
    unmount()
  })

  it('Enter в шапке-последнем блоке документа → не бросает, создаёт cast', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ</div>')
      editor.commands.setTextSelection(posInside(editor, 'sceneHeader'))
    })
    expect(() => enter(editor)).not.toThrow()
    expect(blockTypes(editor)).toContain('sceneCast')
    unmount()
  })
})

// ─── T-285: Ctrl+D — ровно одно совпадение и только в редакторе ────────────
describe('useScriptEditorLogic: Ctrl+D без дубля и вне-фокуса (T-285)', () => {
  const ctrlD = (target: EventTarget) => target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true, cancelable: true }))

  it('одно нажатие в редакторе → ровно ОДНО совпадение (не два)', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-action">ИВАН ИВАН ИВАН</div>')
      editor.commands.setTextSelection(2) // внутри первого ИВАН
      editor.commands.focus()
    })
    act(() => { ctrlD(editor.view.dom) })
    await act(async () => {})
    // activeCount = исходное выделение + совпадения: одно нажатие → 2,
    // двойной вызов (старый баг) дал бы 3
    expect(result.current.multiCursorCount).toBe(2)
    unmount()
  })

  it('Ctrl+D при фокусе вне редактора → не перехватывается, совпадений нет', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      editor.commands.setContent('<div data-type="scene-action">ИВАН ИВАН ИВАН</div>')
      editor.commands.blur()
    })
    const ev = new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { document.body.dispatchEvent(ev) })
    await act(async () => {})
    expect(ev.defaultPrevented).toBe(false)
    expect(result.current.multiCursorCount).toBe(0)
    unmount()
  })
})

// ─── T-286: SmartType — мышь и клавиатура дают одинаковый результат ─────────
describe('useScriptEditorLogic: принятие подсказки — единая логика (T-286)', () => {
  const mkEditor = async (opts: Record<string, unknown>, html: string) => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic({ ...baseOpts, ...opts }))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => { editor.commands.setContent(html) })
    return { result, editor, unmount }
  }
  const timeSug: SmartTypeSuggestion = { id: 't1', text: 'ДЕНЬ', type: 'time', frequency: 0 }
  const daySug: SmartTypeSuggestion = { id: 'd1', text: '32', type: 'day', frequency: 0 }
  const charSug: SmartTypeSuggestion = { id: 'c1', text: 'ИВАН', type: 'character', frequency: 0 }
  const locSug: SmartTypeSuggestion = { id: 'l1', text: 'ДОМ', type: 'location', frequency: 0 }
  type HookResult = ReturnType<typeof useScriptEditorLogic>
  const openWith = (result: { current: HookResult }, sug: SmartTypeSuggestion) =>
    act(() => { result.current.smartType.openSuggestions([sug]) })
  const acceptEnter = (editor: Editor) =>
    act(() => { editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })

  it('storyDays=true: «ДЕНЬ » (пробел) — клавиатурой и мышью одинаково', async () => {
    const opts = { projectType: 'film' as const, storyDays: true }
    const a = await mkEditor(opts, '<div data-type="scene-header">1. ИНТ. ДОМ — Д</div>')
    act(() => { a.editor.commands.setTextSelection(posInside(a.editor, 'sceneHeader')) })
    openWith(a.result, timeSug)
    acceptEnter(a.editor)
    const viaKey = a.editor.state.doc.firstChild!.textContent
    a.unmount()

    const b = await mkEditor(opts, '<div data-type="scene-header">1. ИНТ. ДОМ — Д</div>')
    act(() => { b.editor.commands.setTextSelection(posInside(b.editor, 'sceneHeader')) })
    act(() => { b.result.current.acceptSmartTypeSuggestion(timeSug) })
    expect(b.editor.state.doc.firstChild!.textContent).toBe(viaKey)
    expect(viaKey).toMatch(/ДЕНЬ\s$/)
    b.unmount()
  })

  it('storyDays=false: «ДЕНЬ.» обоими путями', async () => {
    const opts = { projectType: 'film' as const, storyDays: false }
    const a = await mkEditor(opts, '<div data-type="scene-header">1. ИНТ. ДОМ — Д</div>')
    act(() => { a.editor.commands.setTextSelection(posInside(a.editor, 'sceneHeader')) })
    openWith(a.result, timeSug)
    acceptEnter(a.editor)
    expect(a.editor.state.doc.firstChild!.textContent).toMatch(/ДЕНЬ\.$/)
    a.unmount()

    const b = await mkEditor(opts, '<div data-type="scene-header">1. ИНТ. ДОМ — Д</div>')
    act(() => { b.editor.commands.setTextSelection(posInside(b.editor, 'sceneHeader')) })
    act(() => { b.result.current.acceptSmartTypeSuggestion(timeSug) })
    expect(b.editor.state.doc.firstChild!.textContent).toMatch(/ДЕНЬ\.$/)
    b.unmount()
  })

  it('day-подсказка → «32.» обоими путями', async () => {
    const html = '<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ 3</div>'
    const a = await mkEditor({}, html)
    act(() => { a.editor.commands.setTextSelection(posInside(a.editor, 'sceneHeader')) })
    openWith(a.result, daySug)
    acceptEnter(a.editor)
    expect(a.editor.state.doc.firstChild!.textContent).toContain('32.')
    a.unmount()

    const b = await mkEditor({}, html)
    act(() => { b.editor.commands.setTextSelection(posInside(b.editor, 'sceneHeader')) })
    act(() => { b.result.current.acceptSmartTypeSuggestion(daySug) })
    expect(b.editor.state.doc.firstChild!.textContent).toContain('32.')
    b.unmount()
  })

  it('character-подсказка → следующий блок sceneDialog, курсор в нём (мышью тоже)', async () => {
    const html = '<div data-type="scene-character">ИВ</div>'
    const b = await mkEditor({}, html)
    act(() => { b.editor.commands.setTextSelection(posInside(b.editor, 'sceneCharacter')) })
    act(() => { b.result.current.acceptSmartTypeSuggestion(charSug) })
    const types = blockTypes(b.editor)
    // trailing paragraph — обязательный хвост документа по схеме редактора
    expect(types).toEqual(['sceneCharacter', 'sceneDialog', 'paragraph'])
    expect(b.editor.state.doc.textContent).toContain('ИВАН')
    expect(b.editor.state.selection.$from.node().type.name).toBe('sceneDialog')
    b.unmount()
  })

  it('подлокация: «ДОМ» из «ДОМ.КУХНЯ» → «ДОМ.» + второй уровень (мышью тоже)', async () => {
    const opts = { smartTypeLocations: ['ДОМ', 'ДОМ.КУХНЯ'] }
    const b = await mkEditor(opts, '<div data-type="scene-header">1. ИНТ. Д</div>')
    act(() => { b.editor.commands.setTextSelection(posInside(b.editor, 'sceneHeader')) })
    act(() => { b.result.current.acceptSmartTypeSuggestion(locSug) })
    expect(b.editor.state.doc.firstChild!.textContent).toContain('ДОМ.')
    expect(b.result.current.smartType.isOpen).toBe(true)
    expect(b.result.current.smartType.suggestions[0]?.insertText).toBe('КУХНЯ')
    b.unmount()
  })
})

// ─── T-287: вставка — внутренний HTML и отступные диалоги ──────────────────
describe('useScriptEditorLogic: вставка (T-287)', () => {
  const paste = (editor: Editor, data: Record<string, string>) => {
    const ev = {
      clipboardData: { getData: (t: string) => data[t] || '' },
      preventDefault: () => {},
    } as unknown as ClipboardEvent
    const hp = editor.view.someProp('handlePaste')
    const fns = (Array.isArray(hp) ? hp : [hp]).filter(Boolean) as Array<
      (v: Editor['view'], e: ClipboardEvent, s?: unknown) => boolean>
    return fns.some((f) => f(editor.view, ev))
  }

  it('внутренний HTML с data-type scene-* → типы блоков сохранены', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      paste(editor, {
        'text/html': '<div data-type="scene-character">ИВАН</div><div data-type="scene-dialog">Привет</div>',
      })
    })
    expect(blockTypes(editor)).toContain('sceneCharacter')
    expect(blockTypes(editor)).toContain('sceneDialog')
    unmount()
  })

  it('plain text сценария с таб-отступом → реплика sceneDialog', async () => {
    const { result, unmount } = renderHook(() => useScriptEditorLogic(baseOpts))
    await act(async () => {})
    const editor = result.current.editor!
    act(() => {
      // имя после шапки попадает в cast — персонаж отделяем строкой действия
      paste(editor, { 'text/plain': '1. ИНТ. ДОМ — ДЕНЬ\n\nДействие в комнате.\n\nИВАН\n\n\t\tЯ не пойду.' })
    })
    expect(blockTypes(editor)).toContain('sceneDialog')
    expect(editor.state.doc.textContent).toContain('Я не пойду')
    unmount()
  })
})
