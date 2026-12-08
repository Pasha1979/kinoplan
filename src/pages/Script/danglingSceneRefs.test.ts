import { describe, it, expect } from 'vitest'
import { pruneDanglingSceneRefs } from './danglingSceneRefs'
import type { ScriptNote } from '../../store/scriptStore'

const note = (sceneId: string, id = sceneId): ScriptNote => ({
  id, sceneId, lineNumber: 1, text: 't', author: 'a', createdAt: 'x',
})

const ids = (...xs: string[]) => new Set(xs)

describe('pruneDanglingSceneRefs (T-329)', () => {
  it('actMarkers: фильтр по ЗНАЧЕНИЮ (sceneId), ключи act2/mid/climax сохраняются', () => {
    const r = pruneDanglingSceneRefs({
      script: { actMarkers: { act2: 's1', mid: 'dead', climax: 's2' } },
      validSceneIds: ids('s1', 's2'),
      notes: [],
    })
    expect(r.actMarkers).toEqual({ act2: 's1', climax: 's2' })
    expect(r.changed).toBe(true)
  })

  it('actMarkers: живые маркеры не трогаем даже если других ссылок нет', () => {
    const r = pruneDanglingSceneRefs({
      script: { actMarkers: { act2: 's1' } },
      validSceneIds: ids('s1'),
      notes: [],
    })
    expect(r.actMarkers).toEqual({ act2: 's1' })
    expect(r.changed).toBe(false)
  })

  it('sceneLinks: удаляется только если from ИЛИ to мёртв', () => {
    const links = [
      { id: 'l1', from: 's1', to: 's2' },
      { id: 'l2', from: 's1', to: 'dead' },
    ]
    const r = pruneDanglingSceneRefs({
      script: { sceneLinks: links },
      validSceneIds: ids('s1', 's2'),
      notes: [],
    })
    expect(r.sceneLinks).toEqual([links[0]])
  })

  it('sceneGroups: мёртвые id вычищаются из состава, пустая группа удаляется', () => {
    const groups = [
      { id: 'g1', name: 'A', color: '#fff', sceneIds: ['s1', 'dead'] },
      { id: 'g2', name: 'B', color: '#000', sceneIds: ['dead2'] },
    ]
    const r = pruneDanglingSceneRefs({
      script: { sceneGroups: groups },
      validSceneIds: ids('s1'),
      notes: [],
    })
    expect(r.sceneGroups).toEqual([{ ...groups[0], sceneIds: ['s1'] }])
  })

  it('notes: заметки сцен других серий НЕ трогаем (validIds — по всем скриптам)', () => {
    const notes = [note('s1'), note('other-series-scene'), note('dead')]
    const r = pruneDanglingSceneRefs({
      script: {},
      validSceneIds: ids('s1', 'other-series-scene'),
      notes,
    })
    expect(r.notes.map((n) => n.sceneId)).toEqual(['s1', 'other-series-scene'])
    expect(r.changed).toBe(true)
  })

  it('ничего не висит → changed=false, данные не тронуты', () => {
    const r = pruneDanglingSceneRefs({
      script: { actMarkers: { act2: 's1' }, sceneLinks: [{ id: 'l', from: 's1', to: 's2' }] },
      validSceneIds: ids('s1', 's2'),
      notes: [note('s1')],
    })
    expect(r.changed).toBe(false)
  })
})
