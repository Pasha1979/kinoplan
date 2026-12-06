// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { useNormalizedProjectStore } from './useProjectStore'
import type { Scene } from './useProjectStore'

beforeEach(() => {
  useNormalizedProjectStore.setState({
    projects: {},
    scenes: {},
    isLoading: false,
    error: null,
  })
})

describe('useNormalizedProjectStore — начальное состояние', () => {
  it('должно иметь нормализованную структуру (словари по ID, не массивы)', () => {
    const state = useNormalizedProjectStore.getState()
    expect(state.projects).toEqual({})
    expect(state.scenes).toEqual({})
    expect(state.isLoading).toBe(false)
    expect(state.error).toBeNull()
  })
})

describe('useNormalizedProjectStore — updateScene', () => {
  it('должно обновлять конкретную сцену по ID', () => {
    const sceneA: Scene = {
      id: 'scene-1',
      projectId: 'proj-1',
      number: '1',
      type: 'ИНТ',
      location: 'КВАРТИРА ИВАНА',
      time: 'ДЕНЬ',
      cast: ['ИВАН'],
      pages: 1,
    }
    const sceneB: Scene = {
      id: 'scene-2',
      projectId: 'proj-1',
      number: '2',
      type: 'ЭКСТ',
      location: 'УЛИЦА',
      time: 'НОЧЬ',
      cast: ['МАРИЯ'],
      pages: 0.5,
    }

    useNormalizedProjectStore.setState({ scenes: { 'scene-1': sceneA, 'scene-2': sceneB } })

    useNormalizedProjectStore.getState().updateScene('scene-1', { location: 'КВАРТИРА МАШИ', pages: 2 })

    const updated = useNormalizedProjectStore.getState().scenes
    expect(updated['scene-1'].location).toBe('КВАРТИРА МАШИ')
    expect(updated['scene-1'].pages).toBe(2)
    expect(updated['scene-1'].type).toBe('ИНТ')
  })

  it('не должно мутировать другие сцены при обновлении одной', () => {
    const sceneA: Scene = {
      id: 'scene-1',
      projectId: 'proj-1',
      number: '1',
      type: 'ИНТ',
      location: 'КВАРТИРА',
      time: 'ДЕНЬ',
      cast: [],
      pages: 1,
    }
    const sceneB: Scene = {
      id: 'scene-2',
      projectId: 'proj-1',
      number: '2',
      type: 'ЭКСТ',
      location: 'УЛИЦА',
      time: 'НОЧЬ',
      cast: [],
      pages: 0.5,
    }

    useNormalizedProjectStore.setState({ scenes: { 'scene-1': sceneA, 'scene-2': sceneB } })

    useNormalizedProjectStore.getState().updateScene('scene-1', { pages: 3 })

    const after = useNormalizedProjectStore.getState().scenes
    expect(after['scene-2'].location).toBe('УЛИЦА')
    expect(after['scene-2'].pages).toBe(0.5)
    expect(after['scene-2'].type).toBe('ЭКСТ')
  })
})

describe('useNormalizedProjectStore — setProjects', () => {
  it('должно нормализовать массив проектов в словарь по ID', () => {
    const mockProjects = [
      { id: 'p1', name: 'Проект 1' },
      { id: 'p2', name: 'Проект 2' },
    ]

    useNormalizedProjectStore.getState().setProjects(mockProjects as never)

    const { projects } = useNormalizedProjectStore.getState()
    expect(projects['p1']).toBeDefined()
    expect(projects['p2']).toBeDefined()
    expect(projects['p1'].name).toBe('Проект 1')
    expect(Array.isArray(projects)).toBe(false)
  })
})

describe('useNormalizedProjectStore — setError / setLoading', () => {
  it('должно устанавливать и сбрасывать ошибку', () => {
    const store = useNormalizedProjectStore.getState()
    store.setError('Тестовая ошибка')
    expect(useNormalizedProjectStore.getState().error).toBe('Тестовая ошибка')
    store.setError(null)
    expect(useNormalizedProjectStore.getState().error).toBeNull()
  })

  it('должно устанавливать isLoading', () => {
    const store = useNormalizedProjectStore.getState()
    store.setLoading(true)
    expect(useNormalizedProjectStore.getState().isLoading).toBe(true)
    store.setLoading(false)
    expect(useNormalizedProjectStore.getState().isLoading).toBe(false)
  })
})

// T-315: setScenesBatch заменяет сцены только своего сценария —
// сохранение одной серии сериала не затирает остальные
describe('T-315: setScenesBatch — изоляция по scriptId', () => {
  const mk = (id: string, scriptId?: string): Scene =>
    ({ id, projectId: 'p1', scriptId, number: '1' }) as Scene

  it('батч серии 2 не удаляет сцены серии 1 того же проекта', () => {
    const store = useNormalizedProjectStore.getState()
    store.setScenesBatch([mk('s1a', 'script-1'), mk('s1b', 'script-1')])
    store.setScenesBatch([mk('s2a', 'script-2')])
    const { scenes } = useNormalizedProjectStore.getState()
    expect(scenes['s1a']).toBeDefined()
    expect(scenes['s1b']).toBeDefined()
    expect(scenes['s2a']).toBeDefined()
  })

  it('повторный батч того же scriptId заменяет его сцены (удалённые уходят)', () => {
    const store = useNormalizedProjectStore.getState()
    store.setScenesBatch([mk('s1a', 'script-1'), mk('s1b', 'script-1')])
    store.setScenesBatch([mk('s1c', 'script-1')])
    const { scenes } = useNormalizedProjectStore.getState()
    expect(scenes['s1a']).toBeUndefined()
    expect(scenes['s1b']).toBeUndefined()
    expect(scenes['s1c']).toBeDefined()
  })

  it('легаси-сцены без scriptId: батч без scriptId чистит их по projectId', () => {
    const store = useNormalizedProjectStore.getState()
    store.setScenesBatch([mk('old-1'), mk('old-2')])
    store.setScenesBatch([mk('new-1')])
    const { scenes } = useNormalizedProjectStore.getState()
    expect(scenes['old-1']).toBeUndefined()
    expect(scenes['old-2']).toBeUndefined()
    expect(scenes['new-1']).toBeDefined()
  })

  it('батч со scriptId НЕ трогает легаси-сцены без scriptId', () => {
    const store = useNormalizedProjectStore.getState()
    store.setScenesBatch([mk('old-1')])
    store.setScenesBatch([mk('s1a', 'script-1')])
    const { scenes } = useNormalizedProjectStore.getState()
    expect(scenes['old-1']).toBeDefined()
    expect(scenes['s1a']).toBeDefined()
  })
})
