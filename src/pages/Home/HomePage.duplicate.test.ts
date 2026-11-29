// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { useNormalizedProjectStore } from '../../store/useProjectStore'
import { useScriptStore } from '../../store/scriptStore'
import { duplicateProjectData, isAutoArchived } from './HomePage'
import type { Project } from '../../types/project'

const mkProject = (id: string, over: Partial<Project> = {}): Project => ({
  id, name: `Проект ${id}`, type: 'film', status: 'preproduction',
  dailyOutput: 3, shootingGroups: 1, plannedShootingDays: 30, cloudStorage: 'none',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: new Date().toISOString(),
  scriptProgress: 0, castingProgress: 0, locationsProgress: 0, scheduleProgress: 0,
  shotDays: 0, scheduledDays: 0, callSheetsSent: 0, callSheetsConfirmed: 0,
  shootingDays: [], locationsTotal: 0, locationsApproved: 0, locationsInScout: 0,
  shotMinutes: 0, totalMinutes: 0, conflicts: 0,
  ...over,
})

beforeEach(() => {
  useNormalizedProjectStore.setState({ projects: {}, scenes: {}, isLoading: false, error: null })
  useScriptStore.setState({ scripts: [], contentErrors: {} })
})

// T-293: «Дублировать» копирует проект целиком через export→import
describe('T-293: duplicateProjectData', () => {
  it('дубликат получает новые id, контент и сцены идентичны оригиналу', async () => {
    const project = mkProject('p-src', { name: 'Исходник' })
    useNormalizedProjectStore.setState({ projects: { 'p-src': project }, scenes: {}, isLoading: false, error: null })
    const script = {
      id: 's-src', projectId: 'p-src', title: 'Сценарий', format: 'russian',
      content: '<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ</div>',
      scenes: [{ id: 'sc-1', number: '1', type: 'ИНТ', location: 'ДОМ', time: 'ДЕНЬ', cast: [], pages: 1 }],
      characters: [], createdAt: '', updatedAt: '',
    }
    useScriptStore.setState({ scripts: [script] as never, contentErrors: {} })

    await duplicateProjectData(project)

    const projects = Object.values(useNormalizedProjectStore.getState().projects)
    expect(projects).toHaveLength(2)
    const copy = projects.find((p) => p.id !== 'p-src')!
    expect(copy.name).toBe('Исходник (копия)')

    const copyScript = useScriptStore.getState().scripts.find((s) => s.projectId === copy.id)!
    expect(copyScript.id).not.toBe('s-src')
    expect(copyScript.content).toBe(script.content)
    expect(copyScript.scenes?.[0]?.location).toBe('ДОМ')
    expect(copyScript.scenes?.[0]?.id).not.toBe('sc-1')
  })
})

// T-294: бейдж «Все» не считает авто-архивные проекты
describe('T-294: isAutoArchived — счётчик вкладки «Все»', () => {
  it('3 активных + 2 архивных → «Все»=3, «Архив»=2', () => {
    const list = [
      mkProject('a1'), mkProject('a2'), mkProject('a3'),
      mkProject('x1', { status: 'completed' }),
      mkProject('x2', { isArchived: true }),
    ]
    const allCount = list.filter((p) => !isAutoArchived(p)).length
    const archiveCount = list.filter(isAutoArchived).length
    expect(allCount).toBe(3)
    expect(archiveCount).toBe(2)
  })

  it('старше 24 месяцев без обновления → авто-архив', () => {
    const old = mkProject('old', { updatedAt: '2020-01-01T00:00:00.000Z' })
    expect(isAutoArchived(old)).toBe(true)
    expect(isAutoArchived(mkProject('fresh'))).toBe(false)
  })
})
