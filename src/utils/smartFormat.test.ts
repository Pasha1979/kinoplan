import { describe, it, expect } from 'vitest'
import { formatScreenplayToBlocks } from './smartFormat'

// T-326: скобки в прозе действия — не ремарки
describe('smartFormat — скобки в тексте действия (T-326)', () => {
  it('«МИША (10 лет) входит в комнату.» — одно действие, не персонаж+ремарка+диалог', () => {
    const blocks = formatScreenplayToBlocks('МИША (10 лет) входит в комнату.')
    expect(blocks).toHaveLength(1)
    expect(blocks[0].type).toBe('sceneAction')
  })

  it('«Он достал ключи (от машины) и пошёл к двери.» — один блок действия', () => {
    const blocks = formatScreenplayToBlocks('Он достал ключи (от машины) и пошёл к двери.')
    expect(blocks).toHaveLength(1)
    expect(blocks[0].type).toBe('sceneAction')
  })

  it('настоящая ремарка после имени по-прежнему разбивается', () => {
    const blocks = formatScreenplayToBlocks('ИВАН (шёпотом) Привет.')
    expect(blocks.map((b) => b.type)).toEqual(['sceneCharacter', 'sceneParenthetical', 'sceneDialog'])
  })
})
