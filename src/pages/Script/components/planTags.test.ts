// remapPlanTags — merge/delete сущностей ремапит их id в тегах планов серий,
// иначе в пунктах остаются «мёртвые» ссылки (чип «?», locTag не в шапке).
import { describe, it, expect } from 'vitest'
import { remapPlanTags } from './planTags'
import type { DevPlannedScene, ProjectDevelopment } from '../../../types/development'

const item = (id: string, extra: Partial<DevPlannedScene> = {}): DevPlannedScene => ({
  id, text: 'x', ...extra,
})

const dev = (over: Partial<ProjectDevelopment> = {}): ProjectDevelopment => ({
  characters: [], locations: [], synopsis: {}, ...over,
})

describe('remapPlanTags', () => {
  it('delete: id убирается из charTags и locTag в episodes, drafts и плане фильма', () => {
    const d = dev({
      episodes: [{ number: 1, scenePlan: [item('a', { charTags: ['c1', 'c2'], locTag: 'l1' })] }],
      episodeDrafts: { 2: { scenePlan: [item('b', { charTags: ['c2'] })] } },
      scenePlan: [item('c', { locTag: 'l1' })],
    })
    const r = remapPlanTags(d, { c2: null }, { l1: null })!
    expect(r.episodes![0].scenePlan![0].charTags).toEqual(['c1'])
    expect(r.episodes![0].scenePlan![0].locTag).toBeUndefined()
    expect(r.episodeDrafts![2].scenePlan![0].charTags).toBeUndefined()
    expect(r.scenePlan![0].locTag).toBeUndefined()
  })

  it('merge: id ремапится и дедупится', () => {
    const d = dev({
      episodes: [{ number: 1, scenePlan: [item('a', { charTags: ['old', 'keep'] })] }],
    })
    const r = remapPlanTags(d, { old: 'keep' })!
    expect(r.episodes![0].scenePlan![0].charTags).toEqual(['keep'])
  })

  it('нет затронутых тегов → null (не трогает стор зря)', () => {
    const d = dev({
      episodes: [{ number: 1, scenePlan: [item('a', { charTags: ['c1'] })] }],
      scenePlan: [item('b')],
    })
    expect(remapPlanTags(d, { other: null }, { otherL: null })).toBeNull()
    expect(remapPlanTags(dev())).toBeNull()
  })
})
