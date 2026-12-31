import { describe, expect, it } from 'vitest'
import type { DevPlannedScene } from '../types/development'
import { buildSkeleton, parseScheme, skeletonFromPlan } from './planSkeleton'

let seq = 0
const mkId = () => `t-${seq++}`

describe('planSkeleton (T-362)', () => {
  it('buildSkeleton — авто-имена и порядок', () => {
    const items = buildSkeleton(['teaser', 'act', 'sequence', 'act'], mkId)
    expect(items.map((x) => x.text)).toEqual(['Тизер', 'Акт 1', 'Секвенция 1', 'Акт 2'])
    expect(items.map((x) => x.kind)).toEqual(['teaser', 'act', 'sequence', 'act'])
    expect(new Set(items.map((x) => x.id)).size).toBe(4)
  })

  it('buildSkeleton — несколько тизеров нумеруются', () => {
    const items = buildSkeleton(['teaser', 'teaser'], mkId)
    expect(items.map((x) => x.text)).toEqual(['Тизер 1', 'Тизер 2'])
  })

  it('parseScheme — ru и en буквы, разделители', () => {
    expect(parseScheme('т, а, с, с, з')).toEqual(['teaser', 'act', 'sequence', 'sequence', 'note'])
    expect(parseScheme('T A S')).toEqual(['teaser', 'act', 'sequence'])
    expect(parseScheme('акт секвенция')).toEqual(['act', 'sequence'])
    expect(parseScheme('')).toBeNull()
    expect(parseScheme('х, а')).toBeNull()
  })

  it('skeletonFromPlan — только границы и заметки, без привязок', () => {
    const plan: DevPlannedScene[] = [
      { id: '1', kind: 'act', text: 'Акт 1' },
      { id: '2', text: 'сцена', sceneId: 's1', pushedText: 'x', charTags: ['c'], lineTags: ['l'] },
      { id: '3', kind: 'note', text: 'клиффхэнгер' },
      { id: '4', kind: 'sequence', text: 'Секвенция: Погоня', locTag: 'l1', beats: ['b'], beatLines: [['l']] },
    ]
    const sk = skeletonFromPlan(plan, mkId)
    expect(sk.length).toBe(3)
    expect(sk.map((x) => x.text)).toEqual(['Акт 1', 'клиффхэнгер', 'Секвенция: Погоня'])
    expect(sk.every((x) => !x.sceneId && !x.charTags && !x.lineTags && !x.beats && !x.beatLines && !x.locTag)).toBe(true)
    expect(sk.every((x) => x.id.startsWith('t-'))).toBe(true)
  })
})
