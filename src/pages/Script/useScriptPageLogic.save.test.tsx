// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useScriptPageLogic } from './useScriptPageLogic'
import { useNormalizedProjectStore } from '../../store/useProjectStore'
import { useScriptStore } from '../../store/scriptStore'
import { projectService } from '../../services/projectService'
import type { Project } from '../../types/project'

const mkProject = (id: string): Project => ({
  id, name: 'Проект', type: 'film', status: 'preproduction',
  dailyOutput: 3, shootingGroups: 1, plannedShootingDays: 30, cloudStorage: 'none',
  createdAt: '', updatedAt: '',
  scriptProgress: 0, castingProgress: 0, locationsProgress: 0, scheduleProgress: 0,
  shotDays: 0, scheduledDays: 0, callSheetsSent: 0, callSheetsConfirmed: 0,
  shootingDays: [], locationsTotal: 0, locationsApproved: 0, locationsInScout: 0,
  shotMinutes: 0, totalMinutes: 0, conflicts: 0,
})

const mkScript = (id: string, projectId: string) => ({
  id, projectId, title: 'С', format: 'russian', scenes: [], characters: [],
  createdAt: '', updatedAt: '',
}) as never

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <MemoryRouter>{children}</MemoryRouter>
)

// T-296: правки, внесённые во время isSaving, не теряются — догоняющий сейв
describe('T-296: handleSave во время isSaving → resaveNeeded', () => {
  beforeEach(() => {
    useNormalizedProjectStore.setState({
      currentProjectId: 'p1', projects: { p1: mkProject('p1') },
      scenes: {}, isLoading: false, error: null,
    })
    useScriptStore.setState({
      scripts: [mkScript('s1', 'p1')], currentScriptId: 's1', contentErrors: {},
    })
    vi.restoreAllMocks()
  })

  it('второй вызов во время сейва ставит resave и догоняет после завершения', async () => {
    let resolveFirst: () => void = () => {}
    const spy = vi.spyOn(projectService, 'saveScenesBatch')
      .mockImplementationOnce(() => new Promise<void>((r) => { resolveFirst = r }))
      .mockResolvedValue(undefined)

    const { result, unmount } = renderHook(() => useScriptPageLogic(), { wrapper })
    await act(async () => {})

    act(() => { void result.current.handleSave() })
    await act(async () => {})
    expect(spy).toHaveBeenCalledTimes(1)
    expect(result.current.isSaving).toBe(true)

    // правка во время сейва — вызов должен отложиться, не потеряться
    act(() => { void result.current.handleSave() })
    expect(spy).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveFirst()
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(spy).toHaveBeenCalledTimes(2)
    expect(result.current.saveStatus).toBe('saved')
    unmount()
  })

  it('AbortError → поведение прежнее: статус не ломается', async () => {
    vi.spyOn(projectService, 'saveScenesBatch')
      .mockRejectedValue(new DOMException('Aborted', 'AbortError'))
    const { result, unmount } = renderHook(() => useScriptPageLogic(), { wrapper })
    await act(async () => {})
    await act(async () => { await result.current.handleSave() })
    expect(result.current.isSaving).toBe(false)
    unmount()
  })
})
