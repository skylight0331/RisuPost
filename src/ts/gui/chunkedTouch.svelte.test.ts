import { describe, expect, test } from 'vitest'
import { flushSync } from 'svelte'
import { chatTouch, chunkedTouch, deepTouch } from './deepTouch.svelte'

describe('chunked autosave dependencies', () => {
    test('a streamed word leaves notebook and gallery metadata untouched, but both remain save dependencies', () => {
        let reads = 0
        function sample() {
            return {
                message: [{ chatId: '1', data: 'Hello', swipes: ['Hello'] }],
                postMemory: { cards: [{ title: 'initial', get extra() { reads++; return '' } }] },
                postArt: { items: [{ attached: true }] }
            }
        }
        const chat = $state({ active: sample() })
        const log: symbol[] = []
        const stop = $effect.root(() => {
            const touch = chatTouch(() => chat.active)
            $effect(() => { log.push(touch()) })
        })
        flushSync()
        expect(reads).toBeGreaterThan(0)
        reads = 0
        chat.active.message[0].data += ' again'
        flushSync()
        chat.active.message[0].swipes.push('Hello again')
        flushSync()
        expect(reads).toBe(0)
        expect(new Set(log).size).toBe(3)
        chat.active.postMemory.cards[0].title = 'updated'
        flushSync()
        chat.active.postArt.items[0].attached = false
        flushSync()
        Object.assign(chat.active, { newMetadata: { nested: true } })
        flushSync()
        delete (chat.active as any).newMetadata
        flushSync()
        expect(log).toHaveLength(7)
        expect(log.slice(3).every(n => n === log[2])).toBe(true)
        const old = chat.active
        chat.active = sample()
        flushSync()
        expect(log[7]).not.toBe(log[2])
        old.postMemory.cards[0].title = 'old'
        old.message[0].data = 'old'
        flushSync()
        expect(log).toHaveLength(8)
        stop()
    })

    test('tracks deep updates, structural edits, boundary crossings and chat switches', () => {
        const make = (n: number) => Array.from({ length: n }, (_, i) => ({ data: String(i), nested: { rows: [i] } }))
        const state = $state({ rows: make(130) })
        let chunked = 0
        let ordinary = 0
        const stop = $effect.root(() => {
            const read = chunkedTouch(() => state.rows)
            $effect(() => { read(); chunked++ })
            $effect(() => { deepTouch(state.rows); ordinary++ })
        })
        flushSync()
        function edit(change: () => void) {
            const before = ordinary
            change()
            flushSync()
            expect(ordinary).toBe(before + 1)
            expect(chunked).toBe(ordinary)
        }
        edit(() => state.rows[129].data += '!')
        edit(() => state.rows[0].nested.rows.push(0))
        edit(() => state.rows[64].nested.rows[0]++)
        edit(() => state.rows.splice(62, 5))
        edit(() => state.rows[124].nested.rows[0]++)
        edit(() => state.rows.push(...make(5)))
        edit(() => state.rows[128] = make(1)[0])
        edit(() => state.rows[128].data += '.')
        edit(() => state.rows.reverse())
        const old = state.rows
        edit(() => state.rows = make(130))
        const n = chunked
        old[80].nested.rows.push(98)
        flushSync()
        expect(chunked).toBe(n)
        edit(() => state.rows[80].nested.rows.push(98))
        edit(() => state.rows.length = 0)
        edit(() => state.rows = [])
        edit(() => state.rows.push(...make(128)))
        edit(() => state.rows[127].data += '.')
        stop()
    })

    test('streaming and appending do not revisit older blocks', () => {
        let reads = 0
        const rows = $state(Array.from({ length: 1000 }, (_, i) => ({
            data: 'text', get old() { if (i < 900) reads++; return i },
        })))
        const stop = $effect.root(() => {
            const read = chunkedTouch(() => rows)
            $effect(() => { read() })
        })
        flushSync()
        expect(reads).toBeGreaterThan(0)
        reads = 0
        rows[999].data += ' chunk'
        flushSync()
        rows.push({ data: 'next', old: 1000 })
        flushSync()
        expect(reads).toBe(0)
        stop()
    })
})
