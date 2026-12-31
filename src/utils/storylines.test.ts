import { describe, expect, it } from 'vitest'
import type { DevPlannedScene } from '../types/development'
import {
  LINE_GAP_THRESHOLD, gapRuns, itemHasLine, itemLines, lineCountInPlan,
  lineStripGradient, nextLineColor, stripLineFromPlan,
} from './storylines'

const scene = (over: Partial<DevPlannedScene>): DevPlannedScene => ({ id: 'p', text: 't', ...over })

describe('storylines utils (T-361)', () => {
  it('itemHasLine — по тегу сцены', () => {
    expect(itemHasLine(scene({ lineTags: ['a'] }), 'a')).toBe(true)
    expect(itemHasLine(scene({ lineTags: ['a'] }), 'b')).toBe(false)
    expect(itemHasLine(scene({}), 'a')).toBe(false)
  })

  it('itemHasLine — по тегу бита', () => {
    const p = scene({ beats: ['x', 'y'], beatLines: [undefined, ['a']] })
    expect(itemHasLine(p, 'a')).toBe(true)
  })

  it('itemLines — union тегов сцены и битов без дублей', () => {
    const p = scene({ lineTags: ['a', 'b'], beats: ['x'], beatLines: [['b', 'c']] })
    expect(itemLines(p)).toEqual(['a', 'b', 'c'])
  })

  it('lineCountInPlan — только пункты-сцены, не границы', () => {
    const plan = [
      scene({ lineTags: ['a'] }),
      scene({ kind: 'act', lineTags: ['a'] }),
      scene({ lineTags: ['a'], beatLines: [['a']] }),
      scene({}),
    ]
    expect(lineCountInPlan(plan, 'a')).toBe(2)
  })

  it('gapRuns — прогон пустых ячеек длиной >= порога', () => {
    const gaps = gapRuns([true, false, false, false, false, true, false], LINE_GAP_THRESHOLD)
    expect([...gaps].sort()).toEqual([1, 2, 3, 4])
    expect(gapRuns([false, false, false], LINE_GAP_THRESHOLD).size).toBe(0)
  })

  it('stripLineFromPlan — снимает тег с пунктов и битов', () => {
    const plan = [
      scene({ id: '1', lineTags: ['a', 'b'] }),
      scene({ id: '2', beats: ['x'], beatLines: [['a']] }),
    ]
    const out = stripLineFromPlan(plan, 'a')!
    expect(out[0].lineTags).toEqual(['b'])
    expect(out[1].beatLines).toEqual([[]])
    expect(stripLineFromPlan(undefined, 'a')).toBeUndefined()
  })

  it('nextLineColor — циклическая палитра', () => {
    expect(nextLineColor(0)).toBe('#fb923c')
    expect(nextLineColor(8)).toBe('#fb923c')
  })

  it('lineStripGradient — стек цветов или undefined', () => {
    const lines = [
      { id: 'a', name: 'A', color: '#f00' },
      { id: 'b', name: 'B', color: '#0f0' },
    ]
    expect(lineStripGradient(lines, [])).toBeUndefined()
    expect(lineStripGradient(lines, ['a'])).toContain('#f00')
    const g = lineStripGradient(lines, ['a', 'b'])!
    expect(g).toContain('#f00'); expect(g).toContain('#0f0')
  })
})
