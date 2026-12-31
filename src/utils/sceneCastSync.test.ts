import { describe, it, expect } from 'vitest'
import { refreshSceneCastFromHtml, sceneCastNames } from './sceneCastSync'
import type { Scene } from '../types/scene'

const sc = (partial: Partial<Scene> & { id: string }): Scene => ({
  number: '1',
  type: 'ИНТ',
  location: 'КАФЕ',
  sublocation: '',
  time: 'ДЕНЬ',
  pages: 1,
  charCount: 0,
  cast: [],
  ...partial,
})

const html = [
  '<div data-scene-id="s1" data-type="scene-header" class="scene-header">1-1. ИНТ. КАФЕ — ДЕНЬ</div>',
  '<div data-type="scene-cast" class="scene-cast">ИВАН, ПЁТР</div>',
  '<div data-type="scene-character" class="scene-character">ИВАН</div>',
  '<div data-type="scene-dialog" class="scene-dialog">Привет.</div>',
  '<div data-scene-id="s2" data-type="scene-header" class="scene-header">1-2. ЭКСТ. УЛИЦА — НОЧЬ</div>',
  '<div data-type="scene-action" class="scene-action">Борис звонит Диме.</div>',
].join('')

describe('refreshSceneCastFromHtml', () => {
  it('восстанавливает составы сцен из контента (cast-блок + говорящие)', () => {
    const scenes = [sc({ id: 's1' }), sc({ id: 's2' })]
    const healed = refreshSceneCastFromHtml(html, scenes)!
    expect(healed[0].cast).toEqual(['ИВАН', 'ПЁТР'])
    expect(healed[0].dialogCharacters).toEqual(['ИВАН'])
    // упоминание в действии не считается присутствием
    expect(healed[1].cast ?? []).toEqual([])
    expect(healed[1].dialogCharacters ?? []).toEqual([])
  })

  it('null — когда составы уже совпадают (нет лишних записей)', () => {
    const scenes = [
      sc({ id: 's1', cast: ['ИВАН', 'ПЁТР'], dialogCharacters: ['ИВАН'] }),
      sc({ id: 's2', cast: [], dialogCharacters: [] }),
    ]
    expect(refreshSceneCastFromHtml(html, scenes)).toBeNull()
  })

  it('сцены, которых нет в контенте, не трогает', () => {
    const scenes = [sc({ id: 's1' }), sc({ id: 's2' }), sc({ id: 's3', cast: ['МАРК'] })]
    const healed = refreshSceneCastFromHtml(html, scenes)!
    expect(healed[2].cast).toEqual(['МАРК'])
  })

  it('позиционный фолбэк, когда у шапок нет data-scene-id', () => {
    const noIds = html.replace(/ data-scene-id="[^"]*"/g, '')
    const scenes = [sc({ id: 'x1' }), sc({ id: 'x2' })]
    const healed = refreshSceneCastFromHtml(noIds, scenes)!
    expect(healed[0].cast).toEqual(['ИВАН', 'ПЁТР'])
    expect(healed[1].cast ?? []).toEqual([])
  })

  it('без id и при несовпадении числа сцен — null (не гадать)', () => {
    const noIds = html.replace(/ data-scene-id="[^"]*"/g, '')
    const scenes = [sc({ id: 'x1' }), sc({ id: 'x2' }), sc({ id: 'x3' })]
    expect(refreshSceneCastFromHtml(noIds, scenes)).toBeNull()
  })
})

describe('sceneCastNames', () => {
  it('присутствие = состав + говорящие + теги Разбивки (cast)', () => {
    const s = sc({
      id: 's1',
      cast: ['ИВАН'],
      dialogCharacters: ['ПЁТР'],
      breakdownElements: [
        { id: 't1', category: 'cast', name: 'БОРИС' },
        { id: 't2', category: 'props', name: 'ПИСТОЛЕТ' },
      ],
    })
    expect(sceneCastNames(s)).toEqual(['ИВАН', 'ПЁТР', 'БОРИС'])
  })

  it('дедуп по регистру: тег «Борис» при cast «БОРИС» не дублируется', () => {
    const s = sc({
      id: 's1',
      cast: ['БОРИС'],
      breakdownElements: [{ id: 't1', category: 'cast', name: 'Борис' }],
    })
    expect(sceneCastNames(s)).toEqual(['БОРИС'])
  })
})
