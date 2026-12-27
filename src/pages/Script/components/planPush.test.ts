// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import {
  buildPlanSceneHtml,
  insertHtmlBeforeHeader,
  nextSceneNumber,
  orderedSceneIds,
  planInsertIndex,
  reorderScenesByPlan,
  sceneActionText,
  sceneActionTexts,
} from './planPush'
import type { DevPlannedScene } from '../../../types/development'

const HDR = (id: string, num: string, loc = 'ЛОКАЦИЯ') =>
  `<div data-type="scene-header" data-scene-id="${id}">${num}. ИНТ. ${loc} — ДЕНЬ</div>`
const ACT = (t: string) => `<div data-type="scene-action" class="scene-action">${t}</div>`

const DOC3 = HDR('a', '1') + ACT('раз') + HDR('b', '2') + ACT('два') + HDR('c', '3') + ACT('три')

const item = (id: string, sceneId?: string): DevPlannedScene => ({ id, text: 'x', sceneId })

describe('reorderScenesByPlan (T-355: план = источник порядка)', () => {
  it('переставляет связанные сцены в порядке плана, несвязанные остаются на местах', () => {
    // документ: a b c d ; план связывает a,c,d → порядок плана d,a,c
    const doc = HDR('a', '1') + ACT('A') + HDR('b', '2') + ACT('B') + HDR('c', '3') + ACT('C') + HDR('d', '4') + ACT('D')
    const out = reorderScenesByPlan(doc, ['d', 'a', 'c'])!
    expect(out).toBeTruthy()
    const ids = orderedSceneIds(out)
    expect(ids).toEqual(['d', 'b', 'a', 'c'])
  })

  it('no-op: порядок уже совпадает → null', () => {
    expect(reorderScenesByPlan(DOC3, ['a', 'b', 'c'])).toBeNull()
  })

  it('sceneId не из этого документа игнорируются', () => {
    const out = reorderScenesByPlan(DOC3, ['zzz', 'c', 'a'])!
    expect(orderedSceneIds(out)).toEqual(['c', 'b', 'a'])
  })

  it('сцены без связей в плане не двигаются', () => {
    // план знает только a и c; b остаётся между ними
    const out = reorderScenesByPlan(DOC3, ['c', 'a'])!
    expect(orderedSceneIds(out)).toEqual(['c', 'b', 'a'])
  })

  it('контент до первой шапки сохраняется', () => {
    const doc = '<div data-type="scene-action">Интро-текст</div>' + DOC3
    const out = reorderScenesByPlan(doc, ['c', 'a', 'b'])!
    expect(out.startsWith('<div data-type="scene-action">Интро-текст</div>')).toBe(true)
    expect(orderedSceneIds(out)).toEqual(['c', 'a', 'b'])
  })
})

describe('planInsertIndex', () => {
  it('вставляет перед следующей связанной сценой плана', () => {
    const plan = [item('p1', 'a'), item('p2'), item('p3', 'c')]
    // p2 пушится → следующая связанная c (header idx 2) → вставка перед ней
    expect(planInsertIndex(DOC3, plan, 'p2')).toBe(2)
  })
  it('нет следующих связей → в конец', () => {
    const plan = [item('p1', 'a'), item('p2'), item('p3')]
    expect(planInsertIndex(DOC3, plan, 'p2')).toBe(3)
  })
  it('предыдущая связь не влияет — ищем только вперёд', () => {
    const plan = [item('p1'), item('p2', 'b'), item('p3')]
    expect(planInsertIndex(DOC3, plan, 'p3')).toBe(3)
  })
})

describe('buildPlanSceneHtml + sceneActionTexts', () => {
  it('location из тега попадает в шапку вместо «ЛОКАЦИЯ»', () => {
    const html = buildPlanSceneHtml({ sceneId: 'x1', number: '4', isSerial: false, episode: null, text: 'Он входит', location: 'Квартира Марка' })
    expect(html).toContain('4. ИНТ. КВАРТИРА МАРКА — ДЕНЬ')
    expect(html).toContain('data-scene-id="x1"')
  })

  it('без location — заглушка ЛОКАЦИЯ', () => {
    const html = buildPlanSceneHtml({ sceneId: 'x2', number: '5', isSerial: false, episode: null, text: 'Текст' })
    expect(html).toContain('5. ИНТ. ЛОКАЦИЯ — ДЕНЬ')
  })

  it('serial: номер получает префикс серии', () => {
    const html = buildPlanSceneHtml({ sceneId: 'x3', number: '2', isSerial: true, episode: 3, text: 'Текст' })
    expect(html).toContain('3-2. ИНТ.')
  })

  it('sceneActionTexts собирает action всех сцен за один проход', () => {
    const doc = HDR('a', '1') + ACT('первая') + ACT('строка два') + HDR('b', '2') + ACT('вторая')
    const m = sceneActionTexts(doc)
    expect(m.get('a')).toBe('первая\nстрока два')
    expect(m.get('b')).toBe('вторая')
    expect(m.size).toBe(2)
  })

  it('sceneActionText одной сцены + insertHtmlBeforeHeader roundtrip', () => {
    const doc = insertHtmlBeforeHeader(DOC3, buildPlanSceneHtml({ sceneId: 'n', number: '9', isSerial: false, episode: null, text: 'новая сцена' }), 1)
    const ids = orderedSceneIds(doc)
    expect(ids).toEqual(['a', 'n', 'b', 'c'])
    expect(sceneActionText(doc, 'n')).toBe('новая сцена')
    expect(sceneActionText(doc, 'b')).toBe('два')
  })
})

describe('nextSceneNumber', () => {
  it('фильм: max+1', () => {
    expect(nextSceneNumber(DOC3, null, false)).toBe('4')
  })
  it('сериал: префикс серии, игнорирует другие серии', () => {
    const doc = HDR('a', '1-2') + ACT('x') + HDR('b', '1-7') + ACT('y') + HDR('c', '2-9') + ACT('z')
    expect(nextSceneNumber(doc, 1, true)).toBe('1-8')
  })
})
