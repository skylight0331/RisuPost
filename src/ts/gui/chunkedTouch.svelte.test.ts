import { describe, expect, test } from 'vitest'
import { flushSync } from 'svelte'
import { chunkedTouch, deepTouch } from './deepTouch.svelte'

describe('chunked autosave dependencies', () => {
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
