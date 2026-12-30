import { expect, it } from 'vitest'
import { layoutBook, pageFor, spreadSlots, spreadStart, tapAt, tapZones } from './pagination'
import { books } from './preferences'
import type { Passage } from './passages'
const ctl = new AbortController()
const look = books[0]
it('keeps every character in order across page breaks, including a single 8000-word paragraph', async () => {
    const text = '한글👩‍👩‍👧‍👦 '.repeat(8000)
    const items = [
        { text, speaker: 'A' },
        { text: 'Closing line', speaker: 'B' }
    ] as Passage[]
    const result = await layoutBook(
        items,
        look,
        {
            capacity: 500,
            line: 20,
            label: 26,
            gap: 18,
            picture: (i) => (i === 0 ? 240 : 0),
            extent: (s) => Math.ceil(s.length / 38) * 20
        },
        ctl.signal
    )
    const parts = result.flat().filter((i) => i.index === 0 && !i.picture)
    expect(parts.map((i) => text.slice(i.start, i.end)).join('')).toBe(text)
    expect(parts.every((i) => !text.slice(i.start, i.end).endsWith('‍'))).toBe(true)
    expect(pageFor(result, 1)).toBe(result.length - 1)
    expect(result.flat().filter((i) => i.speaker)).toHaveLength(2)
    expect(result.flat().filter((i) => i.picture)).toHaveLength(1)
})
it('separates spreads, taps and control-only mode', () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => spreadStart(i, true))).toEqual([0, 1, 1, 3, 3, 5])
    expect(tapAt(look, 0.24)).toBe('prev')
    expect(tapAt(look, 0.25)).toBe('tools')
    expect(tapAt(books[1], 0.44)).toBe('next')
    expect(tapZones({ ...books[1], zone: 55 })).toEqual([55, 30, 15])
    expect(tapAt({ ...look, hand: 'buttons' }, 0.95)).toBeNull()
})

it('reserves the first left page and uses only an unoccupied right page for the ending', () => {
    for (const two of [true, false]) {
        for (let count = 1; count <= 12; count++) {
            for (let first = 0; first < count;) {
                const slot = spreadSlots(first, count, two)
                expect(slot.cover).toBe(two && first === 0)
                expect(slot.end).toBe(two && first + 1 === count && count % 2 === 0)
                expect(slot.length + Number(slot.cover) + Number(slot.end)).toBe(two ? 2 : 1)
                for (let i = first; i < first + slot.length; i++) expect(spreadStart(i, two)).toBe(first)
                first += slot.length
            }
        }
    }
})

it('places inline spoiler chip slots without disturbing text offsets or pageFor lookups', async () => {
    const items = [
        { text: 'First paragraph.', speaker: 'A', spoilers: [{ id: 's1', title: 'Secret', text: 'Hidden text' }] },
        { text: 'Second paragraph.', speaker: 'A' },
    ] as Passage[]
    const result = await layoutBook(
        items,
        look,
        {
            capacity: 200,
            line: 20,
            label: 26,
            gap: 18,
            picture: () => 0,
            spoilers: (i) => (items[i].spoilers?.length ? [44] : []),
            extent: () => 20,
        },
        ctl.signal
    )
    const spoilerFrags = result.flat().filter((f) => f.spoiler)
    expect(spoilerFrags).toHaveLength(1)
    expect(spoilerFrags[0]).toMatchObject({ index: 0, spoiler: 44, spoilerIndex: 0 })
    expect(pageFor(result, 0, 0)).toBe(0)
    expect(pageFor(result, 1, 0)).toBe(0)
})

it('restores a card-only location without treating it as prose', () => {
    const first = { index: 0, start: 0, end: 10, speaker: true }
    expect(pageFor([[first], [{ ...first, index: 1, timeSkip: 100 }]], 1)).toBe(1)
})
