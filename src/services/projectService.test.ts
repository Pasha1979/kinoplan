// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { projectService } from './projectService'
import { useNormalizedProjectStore } from '../store/useProjectStore'
import type { Scene } from '../store/useProjectStore'
import type { Project } from '../types/project'

beforeEach(() => {
  useNormalizedProjectStore.setState({
    projects: {},
    scenes: {},
    isLoading: false,
    error: null,
  })
})

describe('projectService.getProjects', () => {
  it('должен успешно разрешить промис и вернуть массив', async () => {
    const mockProject: Project = {
      id: 'p1',
      name: 'Тестовый проект',
      type: 'film',
      status: 'preproduction',
      dailyOutput: 3,
      shootingGroups: 1,
      plannedShootingDays: 30,
      cloudStorage: 'none',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      scriptProgress: 0,
      castingProgress: 0,
      locationsProgress: 0,
      scheduleProgress: 0,
      shotDays: 0,
      scheduledDays: 0,
      callSheetsSent: 0,
      callSheetsConfirmed: 0,
      shootingDays: [],
      locationsTotal: 0,
      locationsApproved: 0,
      locationsInScout: 0,
      shotMinutes: 0,
      totalMinutes: 0,
      conflicts: 0,
    }

    useNormalizedProjectStore.setState({ projects: { p1: mockProject } })

    const result = await projectService.getProjects()

    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('p1')
    expect(result[0].name).toBe('Тестовый проект')
  })

  it('должен сбрасывать isLoading после завершения', async () => {
    await projectService.getProjects()
    expect(useNormalizedProjectStore.getState().isLoading).toBe(false)
  })
})

describe('projectService.createProject', () => {
  it('должен создать проект и добавить его в стор', async () => {
    const created = await projectService.createProject({ name: 'Новый фильм', type: 'film' })

    expect(created.id).toBeTruthy()
    expect(created.name).toBe('Новый фильм')
    expect(created.type).toBe('film')

    const { projects } = useNormalizedProjectStore.getState()
    expect(projects[created.id]).toBeDefined()
    expect(projects[created.id].name).toBe('Новый фильм')
  })

  it('должен сбрасывать isLoading после завершения', async () => {
    await projectService.createProject({ name: 'Проект' })
    expect(useNormalizedProjectStore.getState().isLoading).toBe(false)
  })
})

describe('projectService.updateScene', () => {
  it('должен обновить данные сцены в сторе и разрешить промис', async () => {
    const scene: Scene = {
      id: 'scene-1',
      projectId: 'proj-1',
      number: '1',
      type: 'ИНТ',
      location: 'КВАРТИРА',
      time: 'ДЕНЬ',
      cast: ['ИВАН'],
      pages: 1,
    }
    useNormalizedProjectStore.setState({ scenes: { 'scene-1': scene } })

    await projectService.updateScene('scene-1', { location: 'ОФИС', pages: 2 })

    const updated = useNormalizedProjectStore.getState().scenes['scene-1']
    expect(updated.location).toBe('ОФИС')
    expect(updated.pages).toBe(2)
    expect(updated.type).toBe('ИНТ')
  })

  it('должен вызывать setError и revertScene при ошибке внутри updateScene', async () => {
    const setErrorSpy = vi.spyOn(useNormalizedProjectStore.getState(), 'setError')
    const revertSpy = vi.spyOn(useNormalizedProjectStore.getState(), 'revertScene')

    vi.spyOn(useNormalizedProjectStore.getState(), 'updateScene').mockImplementationOnce(() => {
      throw new Error('Ошибка сети')
    })

    await expect(
      projectService.updateScene('scene-1', { location: 'ОФИС' })
    ).rejects.toThrow('Ошибка сети')

    expect(revertSpy).toHaveBeenCalledWith('scene-1')
    expect(setErrorSpy).toHaveBeenCalledWith('Не удалось сохранить сцену')
  })

  // T-21: реальный откат, не заглушка
  it('revertScene восстанавливает сцену к состоянию до первого updateScene', () => {
    const store = useNormalizedProjectStore.getState()
    const scene: Scene = {
      id: 'scene-2', projectId: 'proj-1', number: '2', type: 'ИНТ',
      location: 'КВАРТИРА', time: 'ДЕНЬ', cast: [], pages: 1,
    }
    useNormalizedProjectStore.setState({ scenes: { 'scene-2': scene } })

    store.updateScene('scene-2', { location: 'ОФИС' })
    store.updateScene('scene-2', { pages: 5 })
    expect(useNormalizedProjectStore.getState().scenes['scene-2'].location).toBe('ОФИС')

    store.revertScene('scene-2')
    const reverted = useNormalizedProjectStore.getState().scenes['scene-2']
    expect(reverted.location).toBe('КВАРТИРА')
    expect(reverted.pages).toBe(1)
  })

  it('commitScene очищает снимок — следующий revert не откатывает сохранённое', () => {
    const store = useNormalizedProjectStore.getState()
    const scene: Scene = {
      id: 'scene-3', projectId: 'proj-1', number: '3', type: 'ИНТ',
      location: 'КВАРТИРА', time: 'ДЕНЬ', cast: [], pages: 1,
    }
    useNormalizedProjectStore.setState({ scenes: { 'scene-3': scene } })

    store.updateScene('scene-3', { location: 'ОФИС' })
    store.commitScene('scene-3')
    store.updateScene('scene-3', { location: 'САД' })
    store.revertScene('scene-3')

    // откат к 'ОФИС' (последний commit), не к исходной 'КВАРТИРА'
    expect(useNormalizedProjectStore.getState().scenes['scene-3'].location).toBe('ОФИС')
  })

  it('при ошибке восстанавливает сцены и в scriptStore (источник)', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    const scene: Scene = {
      id: 'scene-4', projectId: 'proj-1', number: '4', type: 'ИНТ',
      location: 'КВАРТИРА', time: 'ДЕНЬ', cast: [], pages: 1,
    }
    useScriptStore.setState({
      scripts: [{
        id: 'script-1', projectId: 'proj-1', title: 'Серия 1', scenes: [scene],
        format: 'russian', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      }] as never,
    })

    vi.spyOn(useNormalizedProjectStore.getState(), 'updateScene').mockImplementationOnce(() => {
      throw new Error('Ошибка записи')
    })

    await expect(
      projectService.updateScene('scene-4', { location: 'ОФИС' })
    ).rejects.toThrow('Ошибка записи')

    const src = useScriptStore.getState().scripts[0].scenes.find((s) => s.id === 'scene-4')
    expect(src?.location).toBe('КВАРТИРА')
    useScriptStore.setState({ scripts: [] })
  })
})

describe('projectService.importProjectFromJSON', () => {
  it('должен успешно импортировать корректный проект со сценами', async () => {
    const validJson = JSON.stringify({
      project: {
        id: 'some-old-id',
        name: 'Новый фильм для импорта',
        type: 'film',
        status: 'production',
      },
      scenes: [
        {
          id: 'scene-id-1',
          number: '1',
          type: 'INT',
          location: 'ДОМ',
          time: 'УТРО',
          cast: ['АЛИСА'],
          pages: 1.5,
        },
      ],
    })

    const imported = await projectService.importProjectFromJSON(validJson)

    expect(imported.id).toBeTruthy()
    expect(imported.name).toBe('Новый фильм для импорта')
    expect(imported.type).toBe('film')

    const storeState = useNormalizedProjectStore.getState()
    expect(storeState.projects[imported.id]).toBeDefined()

    // Сцена должна быть импортирована, а её тип нормализован к 'ИНТ'
    const importedScene = Object.values(storeState.scenes).find(s => s.number === '1')
    expect(importedScene).toBeDefined()
    expect(importedScene?.location).toBe('ДОМ')
    expect(importedScene?.type).toBe('ИНТ') // Нормализовано из INT
    expect(importedScene?.projectId).toBe(imported.id)
  })

  it('должен выбросить ошибку если отсутствует имя проекта', async () => {
    const invalidJson = JSON.stringify({
      project: {
        type: 'film',
      },
    })

    await expect(
      projectService.importProjectFromJSON(invalidJson)
    ).rejects.toThrow('Поле project.name обязательно')
  })

  it('должен выбросить ошибку если сцена невалидна', async () => {
    const invalidJson = JSON.stringify({
      project: {
        name: 'Фильм',
        type: 'film',
      },
      scenes: [
        {
          id: 'sc-1',
          number: '1',
          type: 'INVALID_TYPE', // Ошибка!
        },
      ],
    })

    await expect(
      projectService.importProjectFromJSON(invalidJson)
    ).rejects.toThrow('некорректный тип')
  })
})

describe('projectService round-trip: экспорт → импорт', () => {
  const baseProject = (id: string): Project => ({
    id, name: 'Сериал Тест', type: 'serial', status: 'preproduction',
    dailyOutput: 3, shootingGroups: 1, plannedShootingDays: 30, cloudStorage: 'none',
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    scriptProgress: 50, castingProgress: 10, locationsProgress: 20, scheduleProgress: 0,
    shotDays: 0, scheduledDays: 0, callSheetsSent: 0, callSheetsConfirmed: 0,
    shootingDays: [], locationsTotal: 5, locationsApproved: 2, locationsInScout: 1,
    shotMinutes: 0, totalMinutes: 0, conflicts: 0,
  })

  it('проект без скриптов: сцены идентичны, id регенерированы', async () => {
    const proj = baseProject('p-rt')
    const scene: Scene = {
      id: 'sc-1', projectId: 'p-rt', number: '1', type: 'ИНТ',
      location: 'КВАРТИРА', time: 'НОЧЬ', cast: ['ИВАН'], pages: 1.5,
    } as Scene
    useNormalizedProjectStore.setState({
      projects: { 'p-rt': proj },
      scenes: { 'sc-1': scene },
    })

    const json = await projectService.exportProjectToJSON('p-rt')
    const imported = await projectService.importProjectFromJSON(json)

    expect(imported.id).not.toBe('p-rt')
    expect(imported.name).toBe('Сериал Тест')
    expect(imported.type).toBe('serial')

    const scenes = Object.values(useNormalizedProjectStore.getState().scenes)
    const imp = scenes.find((x) => x.projectId === imported.id)
    expect(imp).toBeDefined()
    expect(imp!.number).toBe('1')
    expect(imp!.location).toBe('КВАРТИРА')
    expect(imp!.cast).toEqual(['ИВАН'])
    expect(imp!.id).not.toBe('sc-1')
    // Оригинал не затронут
    expect(useNormalizedProjectStore.getState().scenes['sc-1']).toBeDefined()
  })

  it('проект с 3 сериями: скрипты и content идентичны, id новые, чужой проект не затирается', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    const proj = baseProject('p-rt2')
    const other = baseProject('p-other')
    other.name = 'Чужой проект'
    useNormalizedProjectStore.setState({
      projects: { 'p-rt2': proj, 'p-other': other },
      scenes: {},
    })

    const mkScript = (n: number) => ({
      id: `script-${n}`, projectId: 'p-rt2', title: `Серия ${n}`,
      content: `<div data-scene-id="uuid-${n}">Текст серии ${n}</div>`,
      scenes: [], format: 'russian', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    })
    useScriptStore.setState({ scripts: [mkScript(1), mkScript(2), mkScript(3)] as never })

    const json = await projectService.exportProjectToJSON('p-rt2')
    const imported = await projectService.importProjectFromJSON(json)

    const impScripts = useScriptStore.getState().scripts.filter((x) => x.projectId === imported.id)
    expect(impScripts).toHaveLength(3)
    impScripts.forEach((s, i) => {
      expect(s.title).toBe(`Серия ${i + 1}`)
      expect(s.id).not.toMatch(/^script-/)
      // content идентичен с точностью до регенерированных data-scene-id
      expect(s.content?.replace(/data-scene-id="[^"]*"/g, 'X'))
        .toBe('<div X>Текст серии ' + (i + 1) + '</div>')
    })
    // Чужой проект нетронут
    const { projects } = useNormalizedProjectStore.getState()
    expect(projects['p-other'].name).toBe('Чужой проект')
    expect(projects['p-rt2'].name).toBe('Сериал Тест')
    useScriptStore.setState({ scripts: [] })
  })
})

// T-96: при импорте data-scene-id регенерируются с картой old→new;
// все ссылки на сцены (scenes[].id, actMarkers, sceneGroups, sceneLinks) ремапятся
describe('projectService.importProjectFromJSON — ремап связей (T-96)', () => {
  it('id сцен и все ссылки на них единообразно переведены на новые UUID', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    useScriptStore.setState({ scripts: [] })

    const content = [
      '<div data-type="scene-header" data-scene-id="old-1">1. ИНТ. ДОМ — ДЕНЬ.</div>',
      '<div data-type="scene-action">Текст</div>',
      '<div data-type="scene-header" data-scene-id="old-2">2. ЭКСТ. ЛЕС — НОЧЬ.</div>',
      '<div data-type="scene-action">Текст</div>',
    ].join('')

    const json = JSON.stringify({
      project: { name: 'Проект со связями', type: 'film' },
      scripts: [{
        title: 'Сценарий 1',
        content,
        scenes: [
          { id: 'old-1', number: '1', type: 'ИНТ', location: 'ДОМ', time: 'ДЕНЬ', cast: [], pages: 1 },
          { id: 'old-2', number: '2', type: 'ЭКСТ', location: 'ЛЕС', time: 'НОЧЬ', cast: [], pages: 1 },
        ],
        actMarkers: { act2: 'old-2' },
        sceneGroups: [{ id: 'grp-1', name: 'Группа', color: '#fff', sceneIds: ['old-1', 'old-2'] }],
        sceneLinks: [{ id: 'lnk-1', from: 'old-1', to: 'old-2', label: 'связь' }],
      }],
    })

    const imported = await projectService.importProjectFromJSON(json)
    const script = useScriptStore.getState().scripts.find((s) => s.projectId === imported.id)!
    expect(script).toBeDefined()

    // Старые id нигде не остались
    expect(script.content).not.toContain('old-1')
    expect(script.content).not.toContain('old-2')

    // Каждый scene.id соответствует data-scene-id своей шапки в контенте
    const headerIds = [...(script.content || '').matchAll(/data-scene-id="([^"]+)"/g)].map((m) => m[1])
    expect(headerIds).toHaveLength(2)
    expect(script.scenes!.map((s) => s.id)).toEqual(headerIds)

    // Ссылки ремаплены на те же новые id
    const [new1, new2] = headerIds
    expect(script.actMarkers).toEqual({ act2: new2 })
    expect(script.sceneGroups![0].sceneIds).toEqual([new1, new2])
    expect(script.sceneLinks![0].from).toBe(new1)
    expect(script.sceneLinks![0].to).toBe(new2)

    // Идентичность внутренних сущностей тоже регенерирована
    expect(script.sceneGroups![0].id).not.toBe('grp-1')
    expect(script.sceneLinks![0].id).not.toBe('lnk-1')

    useScriptStore.setState({ scripts: [] })
  })
})

// B8: каскадное удаление и порядок записи
describe('projectService.deleteProject — каскад (B8)', () => {
  const mkProj = (id: string): Project => ({
    id, name: `Проект ${id}`, type: 'film', status: 'preproduction',
    dailyOutput: 3, shootingGroups: 1, plannedShootingDays: 30, cloudStorage: 'none',
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    scriptProgress: 0, castingProgress: 0, locationsProgress: 0, scheduleProgress: 0,
    shotDays: 0, scheduledDays: 0, callSheetsSent: 0, callSheetsConfirmed: 0,
    shootingDays: [], locationsTotal: 0, locationsApproved: 0, locationsInScout: 0,
    shotMinutes: 0, totalMinutes: 0, conflicts: 0,
  })
  const mkScene = (id: string, projectId: string): Scene => ({
    id, projectId, number: '1', type: 'ИНТ', location: 'ДОМ', time: 'ДЕНЬ', cast: [], pages: 1,
  }) as Scene

  it('удаляет проект, его сцены и скрипты; currentScriptId сбрасывается', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    useNormalizedProjectStore.setState({
      projects: { 'p-del': mkProj('p-del'), 'p-keep': mkProj('p-keep') },
      scenes: { 's-del': mkScene('s-del', 'p-del'), 's-keep': mkScene('s-keep', 'p-keep') },
    })
    useScriptStore.setState({
      scripts: [
        { id: 'scr-del', projectId: 'p-del', title: 'С1', format: 'russian', scenes: [], characters: [], createdAt: '', updatedAt: '', timingSystem: 'page', genreCoefficient: 1, fontFamily: 'Courier', fontSize: 12, autoExtractCharacters: false },
        { id: 'scr-keep', projectId: 'p-keep', title: 'С2', format: 'russian', scenes: [], characters: [], createdAt: '', updatedAt: '', timingSystem: 'page', genreCoefficient: 1, fontFamily: 'Courier', fontSize: 12, autoExtractCharacters: false },
      ] as never,
      currentScriptId: 'scr-del',
    })

    await projectService.deleteProject('p-del')

    const norm = useNormalizedProjectStore.getState()
    expect(norm.projects['p-del']).toBeUndefined()
    expect(norm.projects['p-keep']).toBeDefined()
    expect(norm.scenes['s-del']).toBeUndefined()
    expect(norm.scenes['s-keep']).toBeDefined()

    const ss = useScriptStore.getState()
    expect(ss.scripts.find((s) => s.id === 'scr-del')).toBeUndefined()
    expect(ss.scripts.find((s) => s.id === 'scr-keep')).toBeDefined()
    expect(ss.currentScriptId).toBeNull()
    useScriptStore.setState({ scripts: [] })
  })

  it('чужой currentScriptId НЕ сбрасывается', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    useNormalizedProjectStore.setState({ projects: { 'p-del': mkProj('p-del') }, scenes: {} })
    useScriptStore.setState({
      scripts: [
        { id: 'scr-keep', projectId: 'p-other', title: 'С', format: 'russian', scenes: [], characters: [], createdAt: '', updatedAt: '', timingSystem: 'page', genreCoefficient: 1, fontFamily: 'Courier', fontSize: 12, autoExtractCharacters: false },
      ] as never,
      currentScriptId: 'scr-keep',
    })
    await projectService.deleteProject('p-del')
    expect(useScriptStore.getState().currentScriptId).toBe('scr-keep')
    useScriptStore.setState({ scripts: [] })
  })
})

describe('projectService.updateScene — scriptStore пишется первым (B8)', () => {
  it('источник (scriptStore) обновляется ДО normalized-проекции', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    const scene: Scene = {
      id: 'sc-ord', projectId: 'p1', number: '1', type: 'ИНТ',
      location: 'ДОМ', time: 'ДЕНЬ', cast: [], pages: 1,
    } as Scene
    useScriptStore.setState({
      scripts: [{ id: 'scr-1', projectId: 'p1', title: 'С', format: 'russian', scenes: [scene], characters: [], createdAt: '', updatedAt: '', timingSystem: 'page', genreCoefficient: 1, fontFamily: 'Courier', fontSize: 12, autoExtractCharacters: false }] as never,
    })
    useNormalizedProjectStore.setState({ scenes: { 'sc-ord': scene } })

    const order: string[] = []
    const updateScriptSpy = vi.spyOn(useScriptStore.getState(), 'updateScript')
      .mockImplementation(() => {
        order.push('scriptStore')
        return (useScriptStore.getState() as unknown as { updateScript: (i: string, u: never) => void })
      })
    vi.spyOn(useNormalizedProjectStore.getState(), 'updateScene')
      .mockImplementation(() => { order.push('normalized') })

    await projectService.updateScene('sc-ord', { location: 'ПАРК' })

    expect(updateScriptSpy).toHaveBeenCalled()
    expect(order[0]).toBe('scriptStore')
    expect(order[1]).toBe('normalized')
    useScriptStore.setState({ scripts: [] })
  })
})

describe('projectService.importProjectFromJSON — закладки (B8)', () => {
  it('bookmarkColor сцены сохраняется при ремапе на новый UUID', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    useScriptStore.setState({ scripts: [] })
    const json = JSON.stringify({
      project: { name: 'Закладки', type: 'film' },
      scripts: [{
        title: 'С',
        content: '<div data-type="scene-header" data-scene-id="bm-1">1. ИНТ. ДОМ — ДЕНЬ.</div>',
        scenes: [
          { id: 'bm-1', number: '1', type: 'ИНТ', location: 'ДОМ', time: 'ДЕНЬ', cast: [], pages: 1, bookmarkColor: 'red' },
        ],
      }],
    })
    const imported = await projectService.importProjectFromJSON(json)
    const script = useScriptStore.getState().scripts.find((s) => s.projectId === imported.id)!
    const scene = script.scenes![0]
    expect(scene.id).not.toBe('bm-1')
    expect((scene as unknown as { bookmarkColor?: string }).bookmarkColor).toBe('red')
    // content указывает на тот же новый id, что и сцена
    expect(script.content).toContain(`data-scene-id="${scene.id}"`)
    useScriptStore.setState({ scripts: [] })
  })
})

// T-292: валидация полей скриптов при импорте + UUID вместо Date.now()
describe('T-292: validateImportedData — поля скриптов; id не от Date.now', () => {
  const jsonWith = (script: unknown) => JSON.stringify({
    project: { name: 'Фильм', type: 'film' },
    scripts: [script],
  })

  it('scenes не массив → реджект', async () => {
    await expect(
      projectService.importProjectFromJSON(jsonWith({ title: 'S', scenes: 'не массив' }))
    ).rejects.toThrow(/должно быть массивом/)
  })

  it('scenes:[{без id}] → реджект', async () => {
    await expect(
      projectService.importProjectFromJSON(jsonWith({ title: 'S', scenes: [{ number: '1' }] }))
    ).rejects.toThrow(/id/i)
  })

  it('scenes:[{id, без number}] → реджект', async () => {
    await expect(
      projectService.importProjectFromJSON(jsonWith({ title: 'S', scenes: [{ id: 'a' }] }))
    ).rejects.toThrow(/number|номер/i)
  })

  it('characters не массив → реджект', async () => {
    await expect(
      projectService.importProjectFromJSON(jsonWith({ title: 'S', characters: 'x' }))
    ).rejects.toThrow(/должно быть массивом/)
  })

  it('content не строка → реджект', async () => {
    await expect(
      projectService.importProjectFromJSON(jsonWith({ title: 'S', content: 42 }))
    ).rejects.toThrow(/должно быть строкой/)
  })

  it('валидный скрипт с массивами проходит', async () => {
    const imported = await projectService.importProjectFromJSON(jsonWith({
      title: 'Серия 1',
      scenes: [{ id: 'sc-1', number: '1' }],
      characters: [{ id: 'c1', name: 'ИВАН' }],
      content: '<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ</div>',
    }))
    expect(imported.name).toBe('Фильм')
  })

  it('два createProject подряд → разные id (crypto.randomUUID)', async () => {
    const a = await projectService.createProject({ name: 'A' })
    const b = await projectService.createProject({ name: 'B' })
    expect(a.id).not.toBe(b.id)
    expect(a.id).not.toBe(`proj-${Date.now()}`)
    expect(b.id).not.toBe(`proj-${Date.now()}`)
  })
})

// T-293: дублирование проекта через export→import — новые id, данные идентичны
describe('T-293: дублирование проекта (export→import round-trip)', () => {
  it('дубликат: новые id проекта/скрипта/сцен, content и сцены идентичны, оригинал не тронут', async () => {
    const { useScriptStore } = await import('../store/scriptStore')
    const project: Project = {
      id: 'p-dup', name: 'Оригинал', type: 'film', status: 'preproduction',
      dailyOutput: 3, shootingGroups: 1, plannedShootingDays: 30, cloudStorage: 'none',
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      scriptProgress: 0, castingProgress: 0, locationsProgress: 0, scheduleProgress: 0,
      shotDays: 0, scheduledDays: 0, callSheetsSent: 0, callSheetsConfirmed: 0,
      shootingDays: [], locationsTotal: 0, locationsApproved: 0, locationsInScout: 0,
      shotMinutes: 0, totalMinutes: 0, conflicts: 0,
    }
    useNormalizedProjectStore.setState({ projects: { 'p-dup': project }, scenes: {}, isLoading: false, error: null })
    const script = {
      id: 's-dup', projectId: 'p-dup', title: 'Сценарий', format: 'russian',
      content: '<div data-type="scene-header">1. ИНТ. ДОМ — ДЕНЬ</div>',
      scenes: [{ id: 'sc-1', number: '1', type: 'ИНТ', location: 'ДОМ', time: 'ДЕНЬ', cast: [], pages: 1 }],
      characters: [], createdAt: '', updatedAt: '',
    }
    useScriptStore.setState({ scripts: [script] as never, contentErrors: {} })

    const json = await projectService.exportProjectToJSON('p-dup')
    const obj = JSON.parse(json)
    obj.project.name = 'Оригинал (копия)'
    const copy = await projectService.importProjectFromJSON(JSON.stringify(obj))

    expect(copy.id).not.toBe('p-dup')
    expect(copy.name).toBe('Оригинал (копия)')

    const scripts = useScriptStore.getState().scripts
    expect(scripts).toHaveLength(2)
    const copyScript = scripts.find((s) => s.projectId === copy.id)!
    expect(copyScript).toBeDefined()
    expect(copyScript.id).not.toBe('s-dup')
    expect(copyScript.content).toBe(script.content)
    expect(copyScript.scenes?.[0]?.number).toBe('1')
    expect(copyScript.scenes?.[0]?.location).toBe('ДОМ')
    expect(copyScript.scenes?.[0]?.id).not.toBe('sc-1')

    // оригинал не тронут
    const orig = useScriptStore.getState().scripts.find((s) => s.id === 's-dup')!
    expect(orig.content).toBe(script.content)
    expect(orig.scenes?.[0]?.id).toBe('sc-1')
    expect(useNormalizedProjectStore.getState().projects['p-dup'].name).toBe('Оригинал')

    useScriptStore.setState({ scripts: [], contentErrors: {} })
  })
})

// T-323: валидация импорта и createProject — мусор не протекает в стор
describe('T-323: санитизация импорта и createProject', () => {
  it('createProject игнорирует чужие id/createdAt из data', async () => {
    const created = await projectService.createProject({
      name: 'Тест',
      id: 'hacked-id',
      createdAt: '2000-01-01T00:00:00.000Z',
    } as never)
    expect(created.id).not.toBe('hacked-id')
    expect(created.createdAt).not.toBe('2000-01-01T00:00:00.000Z')
  })

  it('импорт: невалидные типы полей заменяются дефолтами, а не протекают', async () => {
    const json = JSON.stringify({
      project: {
        name: 'Мусорный проект',
        type: 'film',
        status: 'production',        // невалидный статус
        dailyOutput: 'много',          // строка вместо числа
        shootingGroups: 9,             // вне 1|2|3
        fontSize: 'big',               // мусорное поле вообще
        isFavorite: 'yes',             // не boolean
      },
      scenes: [],
    })
    const imported = await projectService.importProjectFromJSON(json)
    expect(imported.status).toBe('preproduction')
    expect(imported.dailyOutput).toBe(0)       // дефолт импорта, не 'много'
    expect(imported.shootingGroups).toBe(1)
    expect((imported as unknown as Record<string, unknown>).fontSize).toBeUndefined()
    expect(imported.isFavorite).toBeUndefined()
  })
})
