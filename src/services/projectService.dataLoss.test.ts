// @vitest-environment jsdom
// T-270/T-272 (спринт-3): регрессии потери данных — undo удаления проекта и экспорт
// не должны терять тексты сценариев, живущие в script-content:{id} документах
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { projectService } from './projectService'
import { useNormalizedProjectStore } from '../store/useProjectStore'
import { useToastStore } from '../store/toastStore'
import type { Project } from '../types/project'

// loadScriptContent мокаем, чтобы симулировать сбой БД не-404 (контент-ошибка);
// остальной storageService остаётся настоящим (memory-адаптер в тестах)
vi.mock('./storageService', async (orig) => {
  const m = await orig<typeof import('./storageService')>()
  const realLoad = m.loadScriptContent
  const loadMock = vi.fn((id: string) => realLoad(id))
  return { ...m, loadScriptContent: loadMock }
})

const baseProject = (id: string): Project => ({
  id, name: 'Проект Делита', type: 'film', status: 'preproduction',
  dailyOutput: 3, shootingGroups: 1, plannedShootingDays: 30, cloudStorage: 'none',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  scriptProgress: 0, castingProgress: 0, locationsProgress: 0, scheduleProgress: 0,
  shotDays: 0, scheduledDays: 0, callSheetsSent: 0, callSheetsConfirmed: 0,
  shootingDays: [], locationsTotal: 0, locationsApproved: 0, locationsInScout: 0,
  shotMinutes: 0, totalMinutes: 0, conflicts: 0,
})

const mkScript = (id: string, projectId: string, title: string, content?: string) => ({
  id, projectId, title, content,
  scenes: [], format: 'russian',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})

const flushContent = async (id: string) => {
  const m = await import('./storageService')
  await m.flushWrites(`script-content:${id}`)
}

// Реальная семантика loadScriptContent через pouchStorage — «проходной» мок
const passthroughLoad = async (id: string) => {
  const m = await import('./storageService')
  const raw = await m.pouchStorage.getItem(`script-content:${id}`)
  if (!raw) return null
  try { return JSON.parse(raw).html ?? null } catch { return raw }
}
const resetLoadMock = async () => {
  const m = await import('./storageService')
  vi.mocked(m.loadScriptContent).mockReset().mockImplementation(passthroughLoad)
}

const undoOfLastToast = () => {
  const toast = [...useToastStore.getState().toasts].reverse().find((t) => t.action)
  return toast?.action?.onClick
}

describe('T-270: deleteProjectWithUndo — тексты сценариев выживают undo', () => {
  beforeEach(async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    useNormalizedProjectStore.setState({ projects: {}, scenes: {}, isLoading: false, error: null })
    useScriptStore.setState({ scripts: [], currentScriptId: null, contentErrors: {} })
    useToastStore.setState({ toasts: [] })
    await resetLoadMock()
  })

  it('контент неоткрытых сценариев возвращается по «Отменить»', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    const m = await import('./storageService')
    useNormalizedProjectStore.setState({ projects: { 'p-del': baseProject('p-del') }, scenes: {} })
    // контент на диске (script-content:*), в сторе НЕ загружен — как на HomePage
    m.saveScriptContent('s-1', '<p>Текст первой серии</p>')
    m.saveScriptContent('s-2', '<p>Текст второй серии</p>')
    await flushContent('s-1'); await flushContent('s-2')
    useScriptStore.setState({
      scripts: [mkScript('s-1', 'p-del', 'Серия 1'), mkScript('s-2', 'p-del', 'Серия 2')] as never,
    })

    await projectService.deleteProjectWithUndo('p-del')
    expect(useNormalizedProjectStore.getState().projects['p-del']).toBeUndefined()
    expect(useScriptStore.getState().scripts).toHaveLength(0)

    const undo = undoOfLastToast()
    expect(undo).toBeTypeOf('function')
    undo!()

    const restored = useScriptStore.getState().scripts
    expect(restored).toHaveLength(2)
    expect(restored.find((s) => s.id === 's-1')?.content).toBe('<p>Текст первой серии</p>')
    expect(await m.loadScriptContent('s-1')).toBe('<p>Текст первой серии</p>')
    expect(await m.loadScriptContent('s-2')).toBe('<p>Текст второй серии</p>')
  })

  it('сбой чтения контента — удаление прерывается, данные целы', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    const m = await import('./storageService')
    useNormalizedProjectStore.setState({ projects: { 'p-del': baseProject('p-del') }, scenes: {} })
    m.saveScriptContent('s-1', '<p>ценный текст</p>')
    await flushContent('s-1')
    useScriptStore.setState({ scripts: [mkScript('s-1', 'p-del', 'Серия 1')] as never })
    vi.mocked(m.loadScriptContent).mockRejectedValueOnce({ status: 500, message: 'IndexedDB упал' })

    await expect(projectService.deleteProjectWithUndo('p-del')).rejects.toThrow()

    expect(useNormalizedProjectStore.getState().projects['p-del']).toBeDefined()
    expect(useScriptStore.getState().scripts.find((s) => s.id === 's-1')).toBeDefined()
    expect(await m.pouchStorage.getItem('script-content:s-1')).toContain('ценный текст')
  })
})

describe('T-272: exportProjectToJSON — частичный бэкап запрещён', () => {
  beforeEach(async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    useNormalizedProjectStore.setState({ projects: {}, scenes: {}, isLoading: false, error: null })
    useScriptStore.setState({ scripts: [], contentErrors: {} })
    useToastStore.setState({ toasts: [] })
    await resetLoadMock()
  })

  it('ошибка чтения контента сценария → экспорт реджектится с именем скрипта', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    const m = await import('./storageService')
    useNormalizedProjectStore.setState({ projects: { 'p-exp': baseProject('p-exp') }, scenes: {} })
    useScriptStore.setState({ scripts: [mkScript('s-bad', 'p-exp', 'Серия Битая')] as never })
    vi.mocked(m.loadScriptContent).mockRejectedValueOnce({ status: 500, message: 'IndexedDB упал' })

    await expect(projectService.exportProjectToJSON('p-exp'))
      .rejects.toThrow('Серия Битая')
  })

  it('штатный кейс: контент загружен — экспортируется в JSON', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    const m = await import('./storageService')
    useNormalizedProjectStore.setState({ projects: { 'p-ok': baseProject('p-ok') }, scenes: {} })
    m.saveScriptContent('s-ok', '<p>текст</p>')
    await flushContent('s-ok')
    useScriptStore.setState({ scripts: [mkScript('s-ok', 'p-ok', 'Серия ОК')] as never })

    const json = await projectService.exportProjectToJSON('p-ok')
    const data = JSON.parse(json)
    expect(data.scripts[0].content).toBe('<p>текст</p>')
  })
})
