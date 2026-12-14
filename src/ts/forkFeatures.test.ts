import { expect, test } from 'vitest'
import { WeightedCache } from './weightedCache'
import { cardFileName } from './cardFileName'
import { neighborIndex } from './characterNavigation'

test('LRU evicts by bytes and count, preserves hot items and accounts for replacements', () => {
    const cache = new WeightedCache<string>(12, 3, v => v.length)
    cache.set('a', '12')
    cache.set('b', '34')
    cache.set('c', '56')
    expect(cache.get('a')).toBe('12')
    cache.set('d', '1')
    expect(cache.get('b')).toBeUndefined()
    cache.set('d', '123456')
    expect([...cache]).toEqual([['a', '12'], ['d', '123456']])
    cache.set('e', 'x'.repeat(20))
    expect(cache.get('a')).toBe('12')
    cache.clear()
    for (const key of 'abcd') cache.set(key, '')
    expect([...cache].map(([key]) => key)).toEqual(['b', 'c', 'd'])
})

test('export names preserve UTF-8 characters and suffixes', () => {
    for (const ext of ['jpeg', 'png', 'json', 'charx'] as const) {
        const name = cardFileName('봇🌰'.repeat(120), ext)
        expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255)
        expect(name.endsWith('.' + ext)).toBe(true)
        expect(name).not.toContain('�')
    }
    expect(cardFileName('CON', 'png')).toBe('Character.png')
    expect(cardFileName('a/b', 'json')).toBe('a_b_export.json')
})

test('character shortcuts skip hidden, trashed and playground entries in stable order', () => {
    const list = ['b', 'a', 'a', '§playground', 'hidden', 'trash'].map((id, i) =>
        ({ name: i < 3 ? id : '0', chaId: i === 2 ? 'other' : id, trashTime: i === 5 ? 1 : 0 }))
    const next = (i: number, step: 1 | -1 = 1) => neighborIndex(list, ['hidden'], i, step)
    expect([next(-1), next(1), next(2), next(0)]).toEqual([1, 2, 0, -1])
    expect([next(0, -1), next(2, -1), next(1, -1)]).toEqual([2, 1, -1])
    expect(next(3)).toBe(-1)
})
