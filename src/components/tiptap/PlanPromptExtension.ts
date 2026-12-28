import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from 'prosemirror-model'

const pluginKey = new PluginKey('planPrompt')

export interface PlanPromptInfo {
  text: string
  note?: string
  /** T-356: биты сцены — под-пункты, рендерятся списком под текстом */
  beats?: string[]
  /** план изменился после пуша — подсветить янтарным */
  changed?: boolean
}

/** T-355/P2: серая строка «план сцены» сразу под шапкой — как бит-промпт
 *  в Arc Studio. Widget-декорация: в документ не попадает, при экспорте
 *  и Ctrl+Z не участвует. */
function promptEl(p: PlanPromptInfo, sceneId: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'plan-scene-prompt'
  el.setAttribute('contenteditable', 'false')
  el.dataset.sceneId = sceneId
  const accent = p.changed ? 'rgba(245,158,11,0.55)' : 'rgba(148,163,184,0.4)'
  el.style.cssText = [
    'font-family: inherit',
    'font-size: 11px',
    'line-height: 1.45',
    'font-style: italic',
    'color: #94a3b8',
    'padding: 3px 10px 3px 12px',
    'margin: 0 0 4px',
    `border-left: 2px solid ${accent}`,
    'background: rgba(148,163,184,0.07)',
    'border-radius: 0 4px 4px 0',
    'user-select: none',
    'pointer-events: auto',
    'cursor: pointer',
    'white-space: pre-wrap',
  ].join(';')
  el.title = 'План сцены — нажмите, чтобы открыть в панели «План»'
  el.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    window.dispatchEvent(new CustomEvent('plan-prompt:open', { detail: { sceneId } }))
  })
  const label = document.createElement('span')
  label.textContent = 'ПЛАН: '
  label.style.fontWeight = '600'
  label.style.fontStyle = 'normal'
  el.appendChild(label)
  el.appendChild(document.createTextNode(p.text))
  if (p.note?.trim()) {
    const note = document.createElement('span')
    note.textContent = ` — ${p.note.trim()}`
    note.style.opacity = '0.75'
    el.appendChild(note)
  }
  const beats = (p.beats ?? []).filter((b) => b.trim())
  beats.forEach((b, i) => {
    const line = document.createElement('div')
    line.style.cssText = 'margin-top:2px;opacity:0.85'
    const tag = document.createElement('span')
    tag.textContent = `бит ${i + 1}: `
    tag.style.fontWeight = '600'
    tag.style.fontStyle = 'normal'
    line.appendChild(tag)
    line.appendChild(document.createTextNode(b.trim()))
    el.appendChild(line)
  })
  if (p.changed) {
    const badge = document.createElement('span')
    badge.textContent = ' · план изменился'
    badge.style.color = '#f59e0b'
    badge.style.fontStyle = 'normal'
    el.appendChild(badge)
  }
  return el
}

function computeDecorations(doc: PMNode, prompts: Record<string, PlanPromptInfo>): DecorationSet {
  const keys = Object.keys(prompts)
  if (!keys.length) return DecorationSet.empty
  const decos: Decoration[] = []
  let pos = 0
  for (let i = 0; i < doc.content.childCount; i++) {
    const node = doc.content.child(i)
    const size = node.nodeSize
    if (node.type.name === 'sceneHeader') {
      const p = prompts[node.attrs?.sceneId]
      if (p?.text?.trim()) {
        const at = pos + size
        decos.push(Decoration.widget(at, () => promptEl(p, node.attrs.sceneId), {
          side: -1,
          key: `plan-${node.attrs.sceneId}`,
          ignoreSelection: true,
        }))
      }
    }
    pos += size
  }
  return DecorationSet.create(doc, decos)
}

export const PlanPromptExtension = Extension.create({
  name: 'planPrompt',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: pluginKey,
        state: {
          init() {
            return { prompts: {} as Record<string, PlanPromptInfo>, decorationSet: DecorationSet.empty }
          },
          apply(tr, value) {
            const meta = tr.getMeta(pluginKey) as { prompts?: Record<string, PlanPromptInfo> } | undefined
            const prompts = meta?.prompts ?? value.prompts
            if (meta?.prompts || tr.docChanged) {
              return { prompts, decorationSet: computeDecorations(tr.doc, prompts) }
            }
            return value
          },
        },
        props: {
          decorations(state) {
            return pluginKey.getState(state)?.decorationSet ?? DecorationSet.empty
          },
        },
      }),
    ]
  },
})

export { pluginKey }
