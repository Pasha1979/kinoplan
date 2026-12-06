// T-288: merge сцен из редактора — дубли номеров не съедают сцены
import { describe, it, expect } from 'vitest'
import { mergeIncomingScenes, type IncomingScene } from './sceneMerge'
import type { Scene } from '../../store/scriptStore'

const inc = (id: string, number: string): IncomingScene => ({
  id, number, type: 'ИНТ', location: 'ЛОК', time: 'ДЕНЬ', cast: [], pages: 1,
})
const exist = (id: string, number: string, extra: Partial<Scene> = {}): Scene =>
  ({ id, number, projectId: 'p1', synopsis: '', ...extra } as Scene)

describe('mergeIncomingScenes — дубли номеров (T-288)', () => {
  it('стор: одна «5» (UUID + synopsis); редактор: две «5» → обе живы, метаданные у первой', () => {
    const out = mergeIncomingScenes(
      [exist('uuid-5', '5', { synopsis: 'X' })],
      [inc('scene-5a', '5'), inc('scene-5b', '5')],
      'p1',
    )
    expect(out).toHaveLength(2)
    expect(out[0].id).toBe('uuid-5')
    expect(out[0].synopsis).toBe('X')
    expect(out[1].id).toBe('scene-5b') // вторая — со своим id, не съедена дедупом
  })

  it('стор: две «5» с разными UUID → по номеру не матчится никто, обе входящие со своими id', () => {
    const out = mergeIncomingScenes(
      [exist('u1', '5'), exist('u2', '5')],
      [inc('a', '5'), inc('b', '5')],
      'p1',
    )
    expect(out.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('регрессия: уникальный номер матчится по номеру — id и метаданные стора', () => {
    const out = mergeIncomingScenes(
      [exist('u5', '5', { synopsis: 'keep', colorTag: 'red' })],
      [inc('scene-5', '5')],
      'p1',
    )
    expect(out).toHaveLength(1)
    expect(out[0].id).toBe('u5')
    expect(out[0].synopsis).toBe('keep')
    expect(out[0].colorTag).toBe('red')
  })

  it('матч по id — как и раньше, поверх номера', () => {
    const out = mergeIncomingScenes(
      [exist('u5', '5', { synopsis: 'by-id' }), exist('u6', '5')],
      [inc('u5', '5')],
      'p1',
    )
    expect(out[0].id).toBe('u5')
    expect(out[0].synopsis).toBe('by-id')
  })
})

describe('mergeIncomingScenes — isOmitted (T-310) и manualDuration (T-320)', () => {
  it('снятие «УДЕЛАНА» текстом: incoming omitted=false побеждает старый true', () => {
    const out = mergeIncomingScenes(
      [exist('u5', '5', { isOmitted: true })],
      [{ ...inc('scene-5', '5'), omitted: false }],
      'p1',
    )
    expect(out[0].isOmitted).toBe(false)
  })

  it('incoming без omitted — сохраняет флаг стора', () => {
    const out = mergeIncomingScenes(
      [exist('u5', '5', { isOmitted: true })],
      [inc('scene-5', '5')],
      'p1',
    )
    expect(out[0].isOmitted).toBe(true)
  })

  it('manualDuration из шапки обновляет поле; без входящего — хранит старое', () => {
    const out = mergeIncomingScenes(
      [exist('u5', '5', { manualDuration: 128 })],
      [{ ...inc('scene-5', '5'), manualDuration: 200 }, inc('scene-6', '6')],
      'p1',
    )
    expect(out[0].manualDuration).toBe(200)
  })
})
