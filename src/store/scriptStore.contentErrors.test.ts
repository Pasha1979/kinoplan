// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/storageService', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../services/storageService')>()
  return {
    ...mod,
    loadScriptContent: vi.fn(),
  }
})

import { useScriptStore } from './scriptStore'
import { loadScriptContent } from '../services/storageService'

const mkScript = (id: string) => ({
  id, projectId: 'p1', title: 'Тест',
  scenes: [], format: 'russian',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
}) as never

describe('ensureContentLoaded — error-state (T-97)', () => {
  beforeEach(() => {
    useScriptStore.setState({ scripts: [mkScript('s-err'), mkScript('s-ok')], contentErrors: {} })
    vi.mocked(loadScriptContent).mockReset()
  })

  it('сбой чтения БД → contentErrors, контент НЕ подменяется пустым', async () => {
    vi.mocked(loadScriptContent).mockRejectedValue(new Error('DB corrupted'))
    await useScriptStore.getState().ensureContentLoaded('s-err')

    const st = useScriptStore.getState()
    expect(st.contentErrors['s-err']).toBe('DB corrupted')
    expect(st.scripts.find((s) => s.id === 's-err')!.content).toBeUndefined()
  })

  it('успех → контент загружен, ошибка сброшена', async () => {
    useScriptStore.setState({ contentErrors: { 's-ok': 'старая' } })
    vi.mocked(loadScriptContent).mockResolvedValue('<div data-type="scene-header">1. ИНТ. X — ДЕНЬ.</div>')
    await useScriptStore.getState().ensureContentLoaded('s-ok')

    const st = useScriptStore.getState()
    expect(st.scripts.find((s) => s.id === 's-ok')!.content).toContain('ИНТ. X')
    expect(st.contentErrors['s-ok']).toBeUndefined()
  })

  it('документа нет (null) → пустой контент, без ошибки (новый сценарий)', async () => {
    vi.mocked(loadScriptContent).mockResolvedValue(null)
    await useScriptStore.getState().ensureContentLoaded('s-ok')

    const st = useScriptStore.getState()
    expect(st.scripts.find((s) => s.id === 's-ok')!.content).toBe('')
    expect(st.contentErrors['s-ok']).toBeUndefined()
  })
})

// T-291: contentErrors очищается, когда контент записан другим путём
// (редактор/доска/импорт) — иначе ложная блокировка удаления/экспорта
describe('T-291: updateScript/addScript снимают contentErrors при записи контента', () => {
  beforeEach(() => {
    useScriptStore.setState({ scripts: [mkScript('s-err'), mkScript('s-new')], contentErrors: {} })
  })

  it('updateScript(id, {content}) → ошибка этого id исчезает', () => {
    useScriptStore.setState({ contentErrors: { 's-err': 'старая ошибка чтения' } })
    useScriptStore.getState().updateScript('s-err', { content: '<div>ok</div>' })
    expect(useScriptStore.getState().contentErrors['s-err']).toBeUndefined()
  })

  it('updateScript без content → ошибка сохраняется (не гасим чужие пути)', () => {
    useScriptStore.setState({ contentErrors: { 's-err': 'старая ошибка чтения' } })
    useScriptStore.getState().updateScript('s-err', { title: 'Новый тайтл' })
    expect(useScriptStore.getState().contentErrors['s-err']).toBe('старая ошибка чтения')
  })

  it('addScript с content → ошибка (если была) снимается', () => {
    useScriptStore.setState({ contentErrors: { 's-add': 'x' } })
    useScriptStore.getState().addScript({ ...(mkScript('s-add') as object), content: '<div>ok</div>' } as never)
    expect(useScriptStore.getState().contentErrors['s-add']).toBeUndefined()
  })
})
