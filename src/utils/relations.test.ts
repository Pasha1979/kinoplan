import { describe, expect, it } from 'vitest'
import type { DevCharacter, DevRelation } from '../types/development'
import {
  dirOf, migrateRelations, otherEnd, relColor, remapRelPos,
  remapRelations, removeRel, setDir, stripCharFromRelations,
} from './relations'

let seq = 0
const mk = () => `r${++seq}`

const char = (id: string, relationships?: DevCharacter['relationships']): DevCharacter =>
  ({ id, name: id.toUpperCase(), type: 'main', relationships })

describe('migrateRelations', () => {
  it('undefined → собирает односторонние записи в ребро', () => {
    const { relations, changed } = migrateRelations(
      [char('a', [{ id: 'x', type: 'ally', targetId: 'b', note: 'друг' }]), char('b')],
      undefined, mk,
    )
    expect(changed).toBe(true)
    expect(relations).toHaveLength(1)
    const r = relations[0]
    expect([r.a, r.b].sort()).toEqual(['a', 'b'])
    expect(dirOf(r, 'a')).toEqual({ type: 'ally', note: 'друг' })
    expect(dirOf(r, 'b')).toBeUndefined()
  })

  it('встречные записи схлопываются в одно ребро с двумя направлениями', () => {
    const { relations } = migrateRelations([
      char('mark', [{ id: '1', type: 'enemy', targetId: 'petr' }]),
      char('petr', [{ id: '2', type: 'friend', targetId: 'mark' }]),
    ], undefined, mk)
    expect(relations).toHaveLength(1)
    const r = relations[0]
    expect(dirOf(r, 'mark')?.type).toBe('enemy')
    expect(dirOf(r, 'petr')?.type).toBe('friend')
  })

  it('пропускает self-link и висячие ссылки; уже мигрированное не трогает', () => {
    const { relations } = migrateRelations(
      [char('a', [{ id: '1', type: 'ally', targetId: 'a' }, { id: '2', type: 'enemy', targetId: 'ghost' }])],
      undefined, mk,
    )
    expect(relations).toHaveLength(0)
    const ex: DevRelation[] = [{ id: 'r', a: 'a', b: 'b', aToB: { type: 'ally' } }]
    expect(migrateRelations([char('a')], ex, mk)).toEqual({ relations: ex, changed: false })
  })
})

describe('setDir', () => {
  it('создаёт ребро, ставит/снимает направления, удаляет пустое', () => {
    let rels = setDir([], 'a', 'b', { type: 'ally' }, mk)
    expect(rels).toHaveLength(1)
    rels = setDir(rels, 'b', 'a', { type: 'enemy' }, mk)
    expect(rels).toHaveLength(1)
    expect(dirOf(rels[0], 'a')?.type).toBe('ally')
    expect(dirOf(rels[0], 'b')?.type).toBe('enemy')
    // снять оба — ребро исчезает
    rels = setDir(rels, 'a', 'b', undefined, mk)
    expect(rels).toHaveLength(1)
    rels = setDir(rels, 'b', 'a', undefined, mk)
    expect(rels).toHaveLength(0)
  })

  it('обновляет метку существующего направления', () => {
    let rels = setDir([], 'a', 'b', { type: 'ally' }, mk)
    rels = setDir(rels, 'a', 'b', { type: 'rival', note: 'конкурент' }, mk)
    expect(rels).toHaveLength(1)
    expect(dirOf(rels[0], 'a')).toEqual({ type: 'rival', note: 'конкурент' })
  })
})

describe('remapRelations', () => {
  const rels: DevRelation[] = [
    { id: '1', a: 'a', b: 'b', aToB: { type: 'ally' }, bToA: { type: 'friend' } },
    { id: '2', a: 'b', b: 'c', bToA: { type: 'enemy' } },
  ]
  it('удаление (null) убирает ребра персонажа', () => {
    const out = remapRelations(rels, { b: null })!
    expect(out).toHaveLength(0)
  })
  it('слияние перепривязывает концы и сливает дубли', () => {
    const dup: DevRelation[] = [
      { id: '1', a: 'a', b: 'x', aToB: { type: 'ally' } },
      { id: '2', a: 'b', b: 'x', bToA: { type: 'enemy' } },
    ]
    const out = remapRelations(dup, { b: 'a' })! // b сливается в a: оба ребра становятся a-x
    expect(out).toHaveLength(1)
    expect(out[0].aToB?.type).toBe('ally')      // метка существующего не затирается
    expect(out[0].bToA?.type).toBe('enemy')     // вторая сторона доехала
  })
  it('self-loop после слияния удаляется', () => {
    const out = remapRelations([{ id: '1', a: 'a', b: 'b', aToB: { type: 'ally' } }], { b: 'a' })!
    expect(out).toHaveLength(0)
  })
})

describe('прочее', () => {
  it('relColor: ручной цвет > тип aToB > тип bToA > other', () => {
    expect(relColor({ id: '1', a: 'a', b: 'b', aToB: { type: 'love' } })).toBe('#f472b6')
    expect(relColor({ id: '1', a: 'a', b: 'b', bToA: { type: 'enemy' } })).toBe('#dc2626')
    expect(relColor({ id: '1', a: 'a', b: 'b', aToB: { type: 'ally' }, color: '#123456' })).toBe('#123456')
  })
  it('otherEnd / stripCharFromRelations / removeRel / remapRelPos', () => {
    const rels: DevRelation[] = [{ id: '1', a: 'a', b: 'b' }, { id: '2', a: 'a', b: 'c' }]
    expect(otherEnd(rels[0], 'a')).toBe('b')
    expect(stripCharFromRelations(rels, 'b')).toHaveLength(1)
    expect(removeRel(rels, '1')).toHaveLength(1)
    expect(remapRelPos({ a: { x: 1, y: 2 }, b: { x: 3, y: 4 } }, { b: 'a' })).toEqual({ a: { x: 1, y: 2 } })
  })
})
