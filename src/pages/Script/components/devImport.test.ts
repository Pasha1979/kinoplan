// @vitest-environment jsdom
// T-278: импорт имён в Разработке — иммутабельно, frozen-объекты (immer) не ломают
import { describe, it, expect } from 'vitest'
import { mergeImportedNames } from './devImport'

describe('T-278: mergeImportedNames — иммутабельный импорт', () => {
  interface TChar { id: string; name: string; type: string; sceneIds?: string[] }
  it('frozen элементы: обновление sceneIds без TypeError, исходные не тронуты', () => {
    const frozen: TChar = Object.freeze({ id: 'c1', name: 'ИВАН', type: 'secondary', sceneIds: ['s1'] })
    const items = Object.freeze([frozen])
    // ключи входящей карты — norm()-нутые (как charNamesInText в проде: norm() → uppercase)
    const incoming = new Map([['ИВАН', ['s1', 's5']], ['ПЕТР', ['s2']]])

    let out: typeof items[number][]
    expect(() => { out = mergeImportedNames(items, incoming, (name, sceneIds) => ({ id: 'new-1', name, type: 'secondary' as const, sceneIds })) }).not.toThrow()

    expect(out!.find((c) => c.id === 'c1')!.sceneIds).toEqual(['s1', 's5'])
    expect(frozen.sceneIds).toEqual(['s1']) // оригинал не мутирован
    expect(out!).toHaveLength(2)
    expect(out![1].name).toBe('ПЕТР')
  })

  it('новое имя добавляется через makeNew, неизвестные не задеты', () => {
    const items = Object.freeze([Object.freeze<TChar>({ id: 'l1', name: 'ДОМ', type: 'x', sceneIds: ['s1'] })])
    const incoming = new Map([['лес', ['s9']]])
    const out = mergeImportedNames(items, incoming, (name, sceneIds) => ({ id: 'new', name, type: 'x', sceneIds }))
    expect(out).toHaveLength(2)
    expect(out[0]).toEqual(items[0])
    expect(out[1].sceneIds).toEqual(['s9'])
  })
})
