import { describe, it, expect } from 'vitest'
import { SCENE_NUMBER, bumpSceneNumber, literaVariantNumber } from './sceneNumber'

const HEADER_RE = new RegExp(`^(${SCENE_NUMBER})\\.\\s*(ИНТ-ЭКСТ\\.?|ИНТ\\.?|ЭКСТ\\.?|ПАВ\\.?|НАТ\\/ИНТ\\.?|НАТ\\.?)\\s+(.+)$`, 'i')

describe('SCENE_NUMBER', () => {
  it.each([
    ['1. ИНТ. ДОМ — ДЕНЬ', '1'],
    ['12. ЭКСТ. УЛИЦА — НОЧЬ', '12'],
    ['1-1. ИНТ. КВАРТИРА — ДЕНЬ', '1-1'],
    ['1-9-А. ИНТ. ДОМ — ДЕНЬ', '1-9-А'],
    ['1-9-G. ЭКСТ. УЛИЦА — НОЧЬ', '1-9-G'],
    ['1-9 (бывш). ИНТ. ОФИС — УТРО', '1-9 (бывш)'],
    ['15-2-Б. ПАВ. Студия — ВЕЧЕР', '15-2-Б'],
  ])('распознаёт шапку %s', (input, num) => {
    const m = input.match(HEADER_RE)
    expect(m).not.toBeNull()
    expect(m![1]).toBe(num)
  })

  it('не принимает строку без типа сцены', () => {
    expect('Просто текст. ДОМ — ДЕНЬ'.match(HEADER_RE)).toBeNull()
  })
})

// T-340/T-341: bumpSceneNumber — форма номера сохраняется
describe('bumpSceneNumber', () => {
  it('plain и серия', () => {
    expect(bumpSceneNumber('5')).toBe('6')
    expect(bumpSceneNumber('1-5')).toBe('1-6')
  })
  it('литеры и суффиксы', () => {
    expect(bumpSceneNumber('5-А')).toBe('5-Б')
    expect(bumpSceneNumber('1.a')).toBe('1.b')
    expect(bumpSceneNumber('14-16-ФБ')).toBe('14-17-ФБ')
    expect(bumpSceneNumber('1-9 (бывш)')).toBe('1-10 (бывш)')
  })
  it('offset > 1', () => {
    expect(bumpSceneNumber('3', 3)).toBe('6')
    expect(bumpSceneNumber('5-А', 2)).toBe('5-В')
  })
  it('канонический алфавит LETTERS (без Й/О/Ъ/Ы/Ь) и границы', () => {
    expect(bumpSceneNumber('5-И')).toBe('5-К')   // не '5-Й'
    expect(bumpSceneNumber('5-Н')).toBe('5-П')   // не '5-О'
    expect(bumpSceneNumber('5-Щ')).toBe('5-Э')   // не '5-Ъ'
    expect(bumpSceneNumber('5-Я')).toBe('5-А2')  // перенос, не '5-а'
    expect(bumpSceneNumber('5-Z')).toBe('5-A2')  // латиница: перенос как у кириллицы
  })
})

// T-345: literaVariantNumber — вставка в середину без дубля номера
describe('literaVariantNumber', () => {
  const none = new Set<string>()
  it('первый вариант — «-А»', () => {
    expect(literaVariantNumber('2', none)).toBe('2-А')
    expect(literaVariantNumber('1-5', none)).toBe('1-5-А')
  })
  it('занятые литеры пропускаются', () => {
    expect(literaVariantNumber('2', new Set(['2-А', '2-Б']))).toBe('2-В')
  })
  it('вариант сам становится базой: «2-А» → «2-Б»', () => {
    expect(literaVariantNumber('2-А', new Set(['2-А']))).toBe('2-Б')
  })
  it('флеш-суффикс не срезается как литера', () => {
    expect(literaVariantNumber('14-16-ФБ', none)).toBe('14-16-ФБ-А')
  })
  it('пометка «(бывш)» сохраняется в конце', () => {
    expect(literaVariantNumber('3 (бывш)', none)).toBe('3-А (бывш)')
  })
})
