// @vitest-environment jsdom
// T-160: демо-проект — данные целостны: контент парсится в 15 сцен,
// метаданные (группы/связи/маркеры/разработка) ссылаются на реальные id.
import { describe, it, expect } from 'vitest'
import { createTestEditor } from '../test-utils/createTestEditor'
import { extractScenesFromDocument } from '../utils/sceneExtractor'
import {
  DEMO_SCENES,
  buildDemoContent,
  buildDemoScenes,
  buildDemoActMarkers,
  buildDemoGroups,
  buildDemoLinks,
  buildDemoTitlePage,
  buildDemoCharacters,
  buildDemoDevelopment,
  buildDemoProjectData,
} from './demoProject'

describe('T-160: демо-проект «Последняя правка»', () => {
  it('контент редактора парсится в 15 сцен с стабильными id', () => {
    const editor = createTestEditor({ content: buildDemoContent() })
    const { scenes, docSceneIds } = extractScenesFromDocument({
      doc: editor.state.doc,
      precisePagesFallback: 20,
      timingSystem: 'page',
      genreCoefficient: 1.0,
    })
    editor.destroy()

    expect(scenes).toHaveLength(15)
    expect(docSceneIds).toHaveLength(15)
    // id сцен = id в data-scene-id, а не авто-генерация scene-N
    expect(scenes.map((s) => s.id)).toEqual(DEMO_SCENES.map((s) => s.id))
    // номера по порядку 1..15
    expect(scenes.map((s) => s.number)).toEqual(DEMO_SCENES.map((s) => s.number))
    // все сцены имеют локацию и время
    scenes.forEach((s) => {
      expect(s.location.length).toBeGreaterThan(0)
      expect(s.time.length).toBeGreaterThan(0)
      expect(s.cast.length).toBeGreaterThan(0) // авто-cast из диалогов
    })
  })

  it('buildDemoScenes: метаданные перенесены на каждую сцену', () => {
    const scenes = buildDemoScenes()
    expect(scenes).toHaveLength(15)
    // разные draftStatus — градация для доски/статистики
    const statuses = new Set(scenes.map((s) => s.draftStatus))
    expect(statuses.size).toBeGreaterThanOrEqual(5)
    // продакшн-статусы у части сцен
    const prod = scenes.filter((s) => s.status && s.status !== 'not_planned')
    expect(prod.length).toBeGreaterThanOrEqual(3)
    // закладки
    expect(scenes.filter((s) => s.isBookmarked).length).toBeGreaterThanOrEqual(3)
    // все id совпадают со spec
    expect(scenes.map((s) => s.id)).toEqual(DEMO_SCENES.map((s) => s.id))
  })

  it('группы, связи и маркеры ссылаются только на существующие сцены', () => {
    const ids = new Set(DEMO_SCENES.map((s) => s.id))
    for (const g of buildDemoGroups()) {
      expect(g.sceneIds.length).toBeGreaterThan(0)
      g.sceneIds.forEach((id) => expect(ids.has(id)).toBe(true))
    }
    for (const l of buildDemoLinks()) {
      expect(ids.has(l.from)).toBe(true)
      expect(ids.has(l.to)).toBe(true)
    }
    for (const id of Object.values(buildDemoActMarkers())) {
      expect(ids.has(id)).toBe(true)
    }
    // 3 акта покрывают все 15 сцен без пересечений
    const all = buildDemoGroups().flatMap((g) => g.sceneIds)
    expect(new Set(all).size).toBe(15)
  })

  it('разработка и титул заполнены', () => {
    const dev = buildDemoDevelopment()
    expect(dev.characters.length).toBeGreaterThanOrEqual(3)
    expect(dev.locations.length).toBeGreaterThanOrEqual(3)
    expect(dev.synopsis.logline).toBeTruthy()
    expect(dev.synopsis.synopsis).toBeTruthy()
    // связи между персонажами
    const withRels = dev.characters.filter((c) => (c.relationships?.length ?? 0) > 0)
    expect(withRels.length).toBeGreaterThanOrEqual(2)
    expect(buildDemoTitlePage().title).toBe('Последняя правка')
    expect(buildDemoCharacters('p1').length).toBe(4)
  })

  it('поля проекта: имя с «Демо», теги, тип film', () => {
    const data = buildDemoProjectData()
    expect(data.name).toContain('Демо')
    expect(data.type).toBe('film')
    expect(data.tags).toContain('демо')
    expect(data.development?.characters.length).toBeGreaterThan(0)
  })
})
