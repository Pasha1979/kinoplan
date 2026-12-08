import { describe, it, expect } from 'vitest'
import { parseScreenplayText, blocksToHtml } from './parseScreenplayText'

describe('parseScreenplayText', () => {
  it('returns empty array for empty string', () => {
    expect(parseScreenplayText('')).toEqual([])
    expect(parseScreenplayText('   ')).toEqual([])
  })

  it('recognizes scene headers', () => {
    const text = '15-1. ИНТ. КВАРТИРА. ДЕНЬ.'
    const blocks = parseScreenplayText(text)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toEqual({ type: 'sceneHeader', content: '15-1. ИНТ. КВАРТИРА. ДЕНЬ.' })
  })

  it('recognizes character names', () => {
    const text = 'ОСИНА'
    const blocks = parseScreenplayText(text)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toEqual({ type: 'sceneCharacter', content: 'ОСИНА' })
  })

  it('recognizes parentheticals after character', () => {
    const text = 'ОСИНА\n(не отвлекаясь от смартфона)'
    const blocks = parseScreenplayText(text)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toEqual({ type: 'sceneCharacter', content: 'ОСИНА' })
    expect(blocks[1]).toEqual({ type: 'sceneParenthetical', content: '(не отвлекаясь от смартфона)' })
  })

  it('recognizes dialog after character', () => {
    const text = 'ОСИНА\nДоброе утро!'
    const blocks = parseScreenplayText(text)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toEqual({ type: 'sceneCharacter', content: 'ОСИНА' })
    expect(blocks[1]).toEqual({ type: 'sceneDialog', content: 'Доброе утро!' })
  })

  it('recognizes full scene flow', () => {
    // После шапки: участники → действие → потом отдельно персонаж → ремарка → диалог
    const text = `15-1. ИНТ. МОНТАЖКА «ТВЕРЬ-ТВ».КПП. НОЧЬ.
ОСИНА, МАКАР КИРЕЕВ

[бодрая музыка]
КПП. На часах 6:30.

ОСИНА
(не отвлекаясь)
Доброе утро!`

    const blocks = parseScreenplayText(text)
    expect(blocks).toEqual([
      { type: 'sceneHeader', content: '15-1. ИНТ. МОНТАЖКА «ТВЕРЬ-ТВ».КПП. НОЧЬ.' },
      { type: 'sceneCast', content: 'ОСИНА, МАКАР КИРЕЕВ' },
      { type: 'sceneAction', content: '[бодрая музыка]\nКПП. На часах 6:30.' },
      { type: 'sceneCharacter', content: 'ОСИНА' },
      { type: 'sceneParenthetical', content: '(не отвлекаясь)' },
      { type: 'sceneDialog', content: 'Доброе утро!' },
    ])
  })

  it('recognizes character with extension (З.К.)', () => {
    const text = 'РОМА (З.К.)\nАлло?'
    const blocks = parseScreenplayText(text)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toEqual({ type: 'sceneCharacter', content: 'РОМА (З.К.)' })
    expect(blocks[1]).toEqual({ type: 'sceneDialog', content: 'Алло?' })
  })

  it('recognizes single cast after header', () => {
    const text = '1-1. ИНТ. КВАРТИРА. ДЕНЬ.\nОСИНА'
    const blocks = parseScreenplayText(text)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toEqual({ type: 'sceneHeader', content: '1-1. ИНТ. КВАРТИРА. ДЕНЬ.' })
    expect(blocks[1]).toEqual({ type: 'sceneCast', content: 'ОСИНА' })
  })

  it('recognizes multiple cast after header', () => {
    const text = '1-1. ИНТ. КВАРТИРА. ДЕНЬ.\nОСИНА, МАКАР КИРЕЕВ'
    const blocks = parseScreenplayText(text)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toEqual({ type: 'sceneHeader', content: '1-1. ИНТ. КВАРТИРА. ДЕНЬ.' })
    expect(blocks[1]).toEqual({ type: 'sceneCast', content: 'ОСИНА, МАКАР КИРЕЕВ' })
  })

  it('recognizes transitions', () => {
    const text = 'РАССВЕТ'
    const blocks = parseScreenplayText(text)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toEqual({ type: 'sceneTransition', content: 'РАССВЕТ' })
  })

  it('treats orphan parenthetical as action', () => {
    const text = '(шепчет)\nБоже...'
    const blocks = parseScreenplayText(text)
    // Без предшествующего персонажа ремарка считается действием
    expect(blocks[0].type).toBe('sceneAction')
  })
})

describe('blocksToHtml', () => {
  it('converts blocks to Tiptap-compatible HTML', () => {
    const blocks = [
      { type: 'sceneHeader' as const, content: 'ИНТ. КВАРТИРА. ДЕНЬ.' },
      { type: 'sceneCharacter' as const, content: 'ОСИНА' },
    ]
    const html = blocksToHtml(blocks)
    expect(html).toContain('<div data-type="scene-header">ИНТ. КВАРТИРА. ДЕНЬ.</div>')
    expect(html).toContain('<div data-type="scene-character">ОСИНА</div>')
  })

  it('escapes HTML in content', () => {
    const blocks = [{ type: 'sceneDialog' as const, content: '<b>Hello</b>' }]
    const html = blocksToHtml(blocks)
    expect(html).toContain('&lt;b&gt;Hello&lt;/b&gt;')
  })


    it('Word-отступы: диалог через пустую строку после персонажа', () => {
      const text = 'ИНТ. ДОМ - ДЕНЬ' + '\n\n' + 'Описание действия.' + '\n\n' + '                    ИВАН' + '\n\n' + '          Привет, как дела?' + '\n\n' + 'Ещё действие слева.'
      const blocks = parseScreenplayText(text)
      expect(blocks[0].type).toBe('sceneHeader')
      expect(blocks.find(b => b.content === 'ИВАН')?.type).toBe('sceneCharacter')
      expect(blocks.find(b => b.content === 'Привет, как дела?')?.type).toBe('sceneDialog')
      expect(blocks.find(b => b.content === 'Ещё действие слева.')?.type).toBe('sceneAction')
    })
})
// ─── T-284: ПАВ/ИНТ-ЭКСТ в HEADER_PATTERN ──────────────────────────────────
describe('parseScreenplayText — смешанные типы (T-284)', () => {
  it('ПАВ-шапка → sceneHeader', () => {
    const blocks = parseScreenplayText('1. ПАВ. СТУДИЯ — ДЕНЬ')
    expect(blocks[0].type).toBe('sceneHeader')
  })
  it('ИНТ/ЭКСТ-шапка → sceneHeader', () => {
    const blocks = parseScreenplayText('1. ИНТ/ЭКСТ. МАШИНА — ДЕНЬ')
    expect(blocks[0].type).toBe('sceneHeader')
  })
})

// ─── T-287: отступные диалоги Word-формата ─────────────────────────────────
describe('parseScreenplayText — таб-отступ диалога (T-287)', () => {
  it('«ИВАН\n\n\t\tЯ не пойду.» → реплика sceneDialog', () => {
    const blocks = parseScreenplayText('ИВАН\n\n\t\tЯ не пойду.')
    expect(blocks.find((b) => b.type === 'sceneDialog')?.content).toBe('Я не пойду.')
  })
})

// ─── T-326: аудит-5 — ложные срабатывания парсера ──────────────────────────
describe('parseScreenplayText — регрессии аудита-5 (T-326)', () => {
  it('строка действия после шапки не вклеивается в шапку', () => {
    const blocks = parseScreenplayText('1. ИНТ. КВАРТИРА — ДЕНЬ\nИван входит.')
    expect(blocks[0]).toEqual({ type: 'sceneHeader', content: '1. ИНТ. КВАРТИРА — ДЕНЬ' })
    expect(blocks[1]).toEqual({ type: 'sceneAction', content: 'Иван входит.' })
  })

  it('«ЗАТЕМНЕНИЕ» сразу после шапки — переход, а не состав', () => {
    const blocks = parseScreenplayText('1. ИНТ. КВАРТИРА — ДЕНЬ\nЗАТЕМНЕНИЕ')
    expect(blocks[1]).toEqual({ type: 'sceneTransition', content: 'ЗАТЕМНЕНИЕ' })
  })

  it('«ВЗРЫВ» после шапки — действие, а не состав/персонаж', () => {
    const blocks = parseScreenplayText('1. ИНТ. ДОМ — ДЕНЬ\nВЗРЫВ')
    expect(blocks[1]?.type).toBe('sceneAction')
  })

  it('строчное продолжение после cast — не вклеивается в список', () => {
    const blocks = parseScreenplayText('1. ИНТ. КВАРТИРА — ДЕНЬ\nИВАН, ПЕТР\nуходит')
    const cast = blocks.find((b) => b.type === 'sceneCast')
    expect(cast?.content).toBe('ИВАН, ПЕТР')
    expect(blocks.some((b) => b.content.includes('УХОДИТ'))).toBe(false)
  })

  it('имя с апострофом распознаётся как cast', () => {
    const blocks = parseScreenplayText("1. ИНТ. КВАРТИРА — ДЕНЬ\nD'ARTAGNAN")
    expect(blocks.some((b) => b.type === 'sceneCast' && b.content.includes('ARTAGNAN'))).toBe(true)
  })

  it('короткое caps-действие «ОН УШЁЛ.» не вклеивается в шапку', () => {
    const blocks = parseScreenplayText('1. ИНТ. КВАРТИРА — ДЕНЬ\nОН УШЁЛ.')
    expect(blocks[0]).toEqual({ type: 'sceneHeader', content: '1. ИНТ. КВАРТИРА — ДЕНЬ' })
    expect(blocks[1]?.type).toBe('sceneAction')
  })

  it('строка с закрывающей кавычкой не вклеивается в шапку', () => {
    const blocks = parseScreenplayText('1. ИНТ. КВАРТИРА — ДЕНЬ\nОН ГОВОРИТ: «ПРИВЕТ»')
    expect(blocks[0]).toEqual({ type: 'sceneHeader', content: '1. ИНТ. КВАРТИРА — ДЕНЬ' })
    expect(blocks[1]?.type).not.toBe('sceneHeader')
  })

  it('caps-аббревиатура без пробелов «КПП.» остаётся продолжением шапки', () => {
    const blocks = parseScreenplayText('15-1. ИНТ. ДОМ. НОЧЬ\nКПП.')
    expect(blocks[0].content).toContain('КПП.')
  })
})
