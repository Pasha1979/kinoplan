// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useScriptStats } from './useScriptStats'
import type { Scene } from '../types/scene'

function sc(partial: Partial<Scene> & { id: string; number: string }): Scene {
  return {
    type: 'ИНТ',
    location: 'ДОМ',
    time: 'ДЕНЬ',
    charCount: 100,
    cast: [],
    pages: 1,
    ...partial,
  } as Scene
}

const s1a = sc({ id: 'a', number: '1-1', duration: 60, cast: ['ИВАН'] })
const s1b = sc({ id: 'b', number: '1-2', type: 'ЭКСТ', duration: 30, cast: ['МАША'], pages: 2 })
const s2a = sc({ id: 'c', number: '2-1', duration: 90, cast: ['ИВАН'], pages: 3 })
const ALL = [s1a, s1b, s2a]

const BLOCKS = [
  { type: 'scene_header', content: 'ИНТ. ДОМ - ДЕНЬ' },
  { type: 'dialog', content: 'привет' },          // 6
  { type: 'action', content: 'входит в комнату' }, // 15
  { type: 'scene_header', content: 'ЭКСТ. УЛИЦА - НОЧЬ' },
  { type: 'dialog', content: 'ок' },             // 2
  { type: 'scene_header', content: 'ИНТ. ДОМ - УТРО' },
  { type: 'action', content: 'спит' },            // 4
]

describe('useScriptStats', () => {
  it('считает итоги по всем сценам без фильтра', () => {
    const { result } = renderHook(() => useScriptStats(ALL, BLOCKS, 6, false))
    expect(result.current.totalScenes).toBe(3)
    expect(result.current.totalDurationSec).toBe(180)
    expect(result.current.totalPages).toBe(6) // 1+2+3
    expect(result.current.intCount).toBe(2)
    expect(result.current.extCount).toBe(1)
    expect(result.current.characters.map(c => c.name)).toContain('ИВАН')
  })

  it('под фильтром серии считает только её сцены', () => {
    const s2 = [s2a]
    const { result } = renderHook(() => useScriptStats(s2, BLOCKS, 6, true, ALL))
    expect(result.current.totalScenes).toBe(1)
    expect(result.current.totalDurationSec).toBe(90)
    expect(result.current.totalPages).toBe(3) // только страница сцены 2-1
  })

  it('темп считается по всем сценам и маппится по id', () => {
    const { result } = renderHook(() => useScriptStats([s2a], BLOCKS, 6, true, ALL))
    const tempo = result.current.tempo
    expect(tempo).toHaveLength(3)
    const t2 = tempo.find(t => t.id === 'c')!
    expect(t2.dialogChars).toBe(0)
    expect(t2.actionChars).toBe(4)
    const t1 = tempo.find(t => t.id === 'a')!
    expect(t1.ratio).toBeCloseTo(6 / 22, 3) // 6 диалог / (6+16 действие)
  })

  it('диалог/действие под фильтром — только выбранная серия', () => {
    const { result } = renderHook(() => useScriptStats([s2a], BLOCKS, 6, true, ALL))
    // серия 2: 0 диалог / 4 действие → ratio = 0
    expect(result.current.dialogRatio).toBe(0)
  })

  it('диалог/действие без фильтра — весь документ', () => {
    const { result } = renderHook(() => useScriptStats(ALL, BLOCKS, 6, false, ALL))
    // диалог 8, действие 20 → 8/28
    expect(result.current.dialogRatio).toBeCloseTo(8 / 28, 3)
  })

  it('пустой набор — нулевые метрики без падений', () => {
    const { result } = renderHook(() => useScriptStats([], BLOCKS, 0, false, ALL))
    expect(result.current.totalScenes).toBe(0)
    expect(result.current.alerts).toEqual([])
  })

  it('алерт: длинная сцена >3 минут', () => {
    const long = sc({ id: 'x', number: '1-9', duration: 200 })
    const { result } = renderHook(() => useScriptStats([long], [], 1, false))
    expect(result.current.alerts.some(a => a.message.includes(long.number))).toBe(true)
  })

  it('алерт «только диалог» работает и под фильтром через темп', () => {
    // две сцены серии 2 только с диалогом
    const d1 = sc({ id: 'd1', number: '2-1' })
    const d2 = sc({ id: 'd2', number: '2-2' })
    const d3 = sc({ id: 'd3', number: '2-3' })
    const blocks = [
      { type: 'scene_header', content: 'h' }, { type: 'dialog', content: 'aa' },
      { type: 'scene_header', content: 'h' }, { type: 'dialog', content: 'aa' },
      { type: 'scene_header', content: 'h' }, { type: 'dialog', content: 'aa' },
    ]
    const { result } = renderHook(() => useScriptStats([d1, d2, d3], blocks, 3, true, [d1, d2, d3]))
    expect(result.current.alerts.some(a => a.id.startsWith('dialog-streak-f'))).toBe(true)
  })
})

// T-103: темп устойчив к нераспарсенным шапкам — маппинг по sceneId, не по позиции
describe('темп по sceneId (T-103)', () => {
  const ID_BLOCKS = [
    { type: 'scene_header', content: '1-1. ИНТ. ДОМ - ДЕНЬ', sceneId: 'a' },
    { type: 'dialog', content: 'диалог-A' },                  // 7
    // «Лишняя» шапка, которой нет в списке сцен (нераспарсенная) —
    // со старым позиционным маппингом всё ниже сдвигалось
    { type: 'scene_header', content: 'ЗАГОЛОВОК БЕЗ СЦЕНЫ', sceneId: 'ghost' },
    { type: 'dialog', content: 'сирота' },
    { type: 'scene_header', content: '1-2. ЭКСТ. УЛИЦА - НОЧЬ', sceneId: 'b' },
    { type: 'action', content: 'действие-B' },                 // 9
    { type: 'scene_header', content: '2-1. ИНТ. ДОМ - УТРО', sceneId: 'c' },
    { type: 'dialog', content: 'две' },                        // 3
  ]

  it('символы привязываются к своим сценам несмотря на лишнюю шапку', () => {
    const { result } = renderHook(() => useScriptStats(ALL, ID_BLOCKS, 6, false))
    const tempo = result.current.tempo
    const a = tempo.find(t => t.id === 'a')!
    const b = tempo.find(t => t.id === 'b')!
    const c = tempo.find(t => t.id === 'c')!
    expect(a.dialogChars).toBe(8)
    expect(b.actionChars).toBe(10)
    expect(c.dialogChars).toBe(3)
  })

  it('шапка без sceneId — fallback по номеру из текста', () => {
    const blocks = [
      { type: 'scene_header', content: '1-1. ИНТ. ДОМ - ДЕНЬ' },
      { type: 'dialog', content: 'aaaa' },                     // 4
      { type: 'scene_header', content: '2-1. ИНТ. ДОМ - УТРО' }, // без id, но номер '2-1'
      { type: 'action', content: 'bb' },                       // 2
    ]
    const { result } = renderHook(() => useScriptStats(ALL, blocks, 6, false))
    const a = result.current.tempo.find(t => t.id === 'a')!
    const c = result.current.tempo.find(t => t.id === 'c')!
    expect(a.dialogChars).toBe(4)
    expect(c.actionChars).toBe(2)
  })

  it('призрачная шапка (ни sceneId, ни номер) НЕ приписывает контент чужой сцене', () => {
    // В смешанном документе (есть data-scene-id) позиционный fallback — ложный:
    // «шапка-сирота» иначе молча садится на следующую реальную сцену.
    const blocks = [
      { type: 'scene_header', content: '1-1. ИНТ. ДОМ - ДЕНЬ', sceneId: 'a' },
      { type: 'dialog', content: 'aaaa' },                     // 4 → сцена a
      { type: 'scene_header', content: 'ЗАГОЛОВОК БЕЗ СЦЕНЫ' }, // ничем не резолвится
      { type: 'dialog', content: 'сирота-не-чья-то' },         // НЕ должна попасть в b!
      { type: 'scene_header', content: '1-2. ЭКСТ. УЛИЦА - НОЧЬ', sceneId: 'b' },
      { type: 'dialog', content: 'bb' },                       // 2 → сцена b
      { type: 'scene_header', content: '2-1. ИНТ. ДОМ - УТРО', sceneId: 'c' },
      { type: 'action', content: 'ccc' },                      // 3 → сцена c
    ]
    const { result } = renderHook(() => useScriptStats(ALL, blocks, 6, false))
    const tempo = result.current.tempo
    expect(tempo.find(t => t.id === 'a')!.dialogChars).toBe(4)
    // сцены ниже призрака — не сдвинулись и не унаследовали его контент
    expect(tempo.find(t => t.id === 'b')!.dialogChars).toBe(2)
    expect(tempo.find(t => t.id === 'c')!.actionChars).toBe(3)
    // сиротский контент ни у кого не учтён
    const total = tempo.reduce((s, t) => s + t.dialogChars + t.actionChars, 0)
    expect(total).toBe(4 + 2 + 3)
  })

  it('чистое легаси (sceneId нет нигде) — позиционный fallback сохраняется', () => {
    // В документе без единого data-scene-id порядок шапок = порядок сцен:
    // призрак тут неотличим от реальной сцены — позиция единственный сигнал.
    const { result } = renderHook(() => useScriptStats(ALL, BLOCKS, 6, false))
    expect(result.current.tempo).toHaveLength(3)
    expect(result.current.tempo[0].dialogChars).toBe(6)
    expect(result.current.tempo[1].dialogChars).toBe(2)
    expect(result.current.tempo[2].actionChars).toBe(4)
  })
})

describe('сценарные дни (T-227)', () => {
  const scenes = [
    sc({ id: 'd1a', number: '1-1', mode: 'ДЕНЬ', storyDay: { kind: 'normal', value: 1, raw: '1' }, duration: 60 }),
    sc({ id: 'd1b', number: '1-2', mode: 'НОЧЬ', storyDay: { kind: 'normal', value: 1, raw: '1' }, duration: 30 }),
    sc({ id: 'd2a', number: '1-3', mode: 'УТРО', storyDay: { kind: 'normal', value: 2, raw: '2' }, duration: 45 }),
    sc({ id: 'fb', number: '1-4', mode: 'ДЕНЬ', storyDay: { kind: 'special', value: null, raw: 'ФЛЕШБЕК' } }),
    sc({ id: 'ff', number: '1-5', mode: 'ДЕНЬ', storyDay: { kind: 'special', value: null, raw: 'ФФ' } }),
    sc({ id: 'x', number: '1-6', mode: 'ДЕНЬ', storyDay: { kind: 'special', value: null, raw: 'Х' } }),
    sc({ id: 'none', number: '1-7', mode: 'ДЕНЬ' }),
    sc({ id: 'del', number: '1-8', mode: 'ДЕНЬ', storyDay: { kind: 'normal', value: 3, raw: '3' }, isOmitted: true }),
  ]

  it('обычные дни в счётчике, спец отдельно, УДАЛЕНА пропускается', () => {
    const { result } = renderHook(() => useScriptStats(scenes, [], 0, false))
    const st = result.current
    expect(st.storyDayCount).toBe(2)
    expect(st.storyDays.map((d) => [d.day, d.count])).toEqual([[1, 2], [2, 1]])
    expect(st.flashbacks).toBe(1)
    expect(st.flashforwards).toBe(1)
    expect(st.specialDayScenes).toBe(3)   // ФБ + ФФ + Х
    expect(st.unassignedDayScenes).toBe(1) // только сцена без дня
    expect(st.storyDays.find((d) => d.day === 1)?.durationSec).toBe(90)
  })

  it('пустой набор — нули без падений', () => {
    const { result } = renderHook(() => useScriptStats([], [], 0, false))
    expect(result.current.storyDayCount).toBe(0)
    expect(result.current.storyDays).toEqual([])
    expect(result.current.specialDayScenes).toBe(0)
  })
})

// T-298: «персонаж пропал» — имена с уточнениями в скобках не дают ложных алертов
describe('T-298: missing-character alert — нормализация cast', () => {
  it('«ИВАН (З/К)» в cast матчится с «ИВАН» — ложного алерта нет', () => {
    const scenes = Array.from({ length: 10 }, (_, i) =>
      sc({ id: `s${i}`, number: `${i + 1}`, cast: i === 0 ? ['ИВАН'] : i === 5 ? ['ИВАН (З/К)'] : ['ПЕТР'] }))
    const { result } = renderHook(() => useScriptStats(scenes, [], 10, false))
    const miss = result.current.alerts.filter((a) => a.message.includes('ИВАН'))
    // индексы 0 и 5: gap=4 < 5, хвост=4 < 5 → алерта быть не должно
    expect(miss).toEqual([])
  })

  it('реальный пропуск (имени нет N+ сцен до конца) → алерт создаётся', () => {
    const scenes = Array.from({ length: 10 }, (_, i) =>
      sc({ id: `s${i}`, number: `${i + 1}`, cast: i <= 1 ? ['ИВАН'] : ['ПЕТР'] }))
    const { result } = renderHook(() => useScriptStats(scenes, [], 10, false))
    expect(result.current.alerts.some((a) => a.id === 'missing-end-ИВАН')).toBe(true)
  })
})

// T-311: «УДЕЛАНА»-сцены исключаются из ВСЕХ агрегатов статистики, не только из дней
 describe('T-311: isOmitted фильтрация', () => {
  const del = sc({
    id: 'del', number: '1-2', isOmitted: true, duration: 999, charCount: 9999,
    pages: 9, cast: ['ЛИШНИЙ'], location: 'ЛИШНЯЯ',
  })
  const scenes = [s1a, del, s2a]
  const blocks = [
    { type: 'scene_header', content: 'h1', sceneId: 'a' },
    { type: 'dialog', content: 'aaaa' },        // 4
    { type: 'scene_header', content: 'h2', sceneId: 'del' },
    { type: 'dialog', content: 'bbbbbbbb' },    // 8 — должна отвалиться
    { type: 'action', content: 'cccccccccc' },  // 10 — должна отвалиться
    { type: 'scene_header', content: 'h3', sceneId: 'c' },
    { type: 'action', content: 'dd' },          // 2
  ]

  it('сцена и её блоки не участвуют в метриках', () => {
    const { result } = renderHook(() => useScriptStats(scenes, blocks, 0, false))
    const st = result.current
    expect(st.totalScenes).toBe(2)
    expect(st.totalDurationSec).toBe(150) // 60+90, без 999
    expect(st.totalChars).toBe(200)       // 100+100, без 9999
    expect(st.totalPages).toBe(4)         // 1+3, без 9
    expect(st.characters.map((c) => c.name)).not.toContain('ЛИШНИЙ')
    expect(st.locations.map((l) => l.name)).not.toContain('ЛИШНЯЯ')
    expect(st.sceneTimings.map((t) => t.id)).not.toContain('del')
    expect(st.tempo.map((t) => t.id)).not.toContain('del')
    // dialogRatio: только сцены a и c → 4 / (4+2), блоки del не считаются
    expect(st.dialogRatio).toBeCloseTo(4 / 6, 3)
  })
})

// T-299: непрерывность — сравниваем mode (режим без номера дня), не сырое time
describe('T-299: continuity alert — сравнение по mode', () => {
  it('«ДЕНЬ 32»→«ДЕНЬ 33» в одной локации → алерта нет', () => {
    const scenes = [
      sc({ id: 'a', number: '1', location: 'ДОМ', time: 'ДЕНЬ 32', mode: 'ДЕНЬ' }),
      sc({ id: 'b', number: '2', location: 'ДОМ', time: 'ДЕНЬ 33', mode: 'ДЕНЬ' }),
    ]
    const { result } = renderHook(() => useScriptStats(scenes, [], 2, false))
    expect(result.current.alerts.filter((a) => a.message.includes('время сменилось'))).toEqual([])
  })

  it('«ДЕНЬ»→«НОЧЬ» в одной локации → алерт есть', () => {
    const scenes = [
      sc({ id: 'a', number: '1', location: 'ДОМ', time: 'ДЕНЬ', mode: 'ДЕНЬ' }),
      sc({ id: 'b', number: '2', location: 'ДОМ', time: 'НОЧЬ', mode: 'НОЧЬ' }),
    ]
    const { result } = renderHook(() => useScriptStats(scenes, [], 2, false))
    expect(result.current.alerts.some((a) => a.message.includes('время сменилось'))).toBe(true)
  })

  it('без mode — fallback на сырое time (режим меняется → алерт)', () => {
    const scenes = [
      sc({ id: 'a', number: '1', location: 'ДОМ', time: 'ДЕНЬ' }),
      sc({ id: 'b', number: '2', location: 'ДОМ', time: 'НОЧЬ' }),
    ]
    const { result } = renderHook(() => useScriptStats(scenes, [], 2, false))
    expect(result.current.alerts.some((a) => a.message.includes('время сменилось'))).toBe(true)
  })
})
