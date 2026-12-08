// @vitest-environment jsdom
// T-160/T-351: createDemoProject — проект+сценарий в сторах, флаг тура, ссылки валидны
import { describe, it, expect, beforeEach } from 'vitest'
import { createDemoProject } from './demoProjectService'
import { useNormalizedProjectStore } from '../store/useProjectStore'
import { useScriptStore } from '../store/scriptStore'

beforeEach(() => {
  useNormalizedProjectStore.setState({ projects: {}, scenes: {}, isLoading: false, error: null })
  useScriptStore.setState({ scripts: [], contentErrors: {}, currentScriptId: null })
})

describe('createDemoProject', () => {
  it('создаёт проект с development/тегом/флагом тура и сценарий с 15 сценами', async () => {
    const project = await createDemoProject()

    expect(project.name).toContain('Демо')
    expect(project.tags).toContain('демо')
    expect(project.demoTourPending).toBe(true)
    expect(project.development?.characters.length).toBeGreaterThan(0)

    const script = useScriptStore.getState().scripts.find((s) => s.projectId === project.id)!
    expect(script).toBeTruthy()
    expect(script.content).toContain('data-scene-id="demo-s01"')
    expect(script.content).toContain('data-scene-id="demo-s15"')
    expect(script.scenes).toHaveLength(15)
    expect(script.actMarkers?.act2).toBe('demo-s06')
    expect(script.sceneGroups).toHaveLength(3)
    expect(script.sceneLinks?.length).toBeGreaterThan(0)
    expect(script.titlePage?.title).toBe('Последняя правка')
    expect(useScriptStore.getState().currentScriptId).toBe(script.id)

    // сцены в нормализованном сторе с scriptId
    const normScenes = Object.values(useNormalizedProjectStore.getState().scenes)
    expect(normScenes.filter((s) => s.projectId === project.id).length).toBe(15)
    expect(normScenes.every((s) => s.scriptId === script.id)).toBe(true)
  })
})
