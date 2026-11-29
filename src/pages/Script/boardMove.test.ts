// T-289: позиция вставки при переносе — разрозненный мультивыбор тоже точный
import { describe, it, expect } from 'vitest'
import { computeMoveInsertIndex } from './boardMove'

const S = (id: string) => ({ id })
const ARR = () => ['A', 'B', 'C', 'D', 'E'].map(S)

// Имитация handleMoveScenes: вырезать moved, вставить на вычисленную позицию
const apply = (ids: string[], toIndex: number) => {
  const moved = new Set(ids)
  const arr = ARR()
  const moving = arr.filter((s) => moved.has(s.id))
  const rest = arr.filter((s) => !moved.has(s.id))
  rest.splice(computeMoveInsertIndex(arr, moved, toIndex), 0, ...moving)
  return rest.map((s) => s.id)
}

describe('computeMoveInsertIndex — перенос на доске (T-289)', () => {
  it('смежный вниз: {A,B} на D(3) → [C,A,B,D,E] (регрессия)', () => {
    expect(apply(['A', 'B'], 3)).toEqual(['C', 'A', 'B', 'D', 'E'])
  })
  it('разрозненный: {A,C,E} на D(3) → [B,A,C,E,D]', () => {
    expect(apply(['A', 'C', 'E'], 3)).toEqual(['B', 'A', 'C', 'E', 'D'])
  })
  it('смежный вверх: {D} на B(1) → [A,D,B,C,E]', () => {
    expect(apply(['D'], 1)).toEqual(['A', 'D', 'B', 'C', 'E'])
  })
  it('перенос на 0 → все переносимые в начало, порядок сохранён', () => {
    expect(apply(['B', 'D'], 0)).toEqual(['B', 'D', 'A', 'C', 'E'])
  })
})
