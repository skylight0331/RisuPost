// svelte/store keeps one module-wide subscriber queue for every store
// (svelte/src/store/shared/index.js, set()). Unpatched (5.56.8), a
// subscriber that threw left that queue filled: every later set() of every
// store only queued its subscribers and none of them ran again until a
// reload ($store UI and .subscribe callbacks all stopped; get() still read
// the new value). patches/svelte@5.56.8.patch runs each subscriber in its
// own try, always empties the queue and throws the first error on. These
// tests fail without the patch (the last three directly check the queue
// is not left behind).

import { describe, expect, it } from 'vitest'
import { derived, get, writable } from 'svelte/store'

function throwingOnChange() {
    let first = true
    return () => {
        if (first) { first = false; return }   // the call subscribe() makes
        throw new Error('subscriber boom')
    }
}

describe('svelte/store set() with a subscriber that throws', () => {
    it('still notifies the other subscribers of the same set, and throws on to the caller', () => {
        const a = writable(0)
        const seen: number[] = []
        a.subscribe(throwingOnChange())
        a.subscribe((v) => seen.push(v))
        expect(() => a.set(1)).toThrow('subscriber boom')
        expect(seen).toEqual([0, 1])
        expect(get(a)).toBe(1)
    })

    it('leaves no queue behind: another store set afterwards calls its subscriber at once', () => {
        const a = writable(0)
        a.subscribe(throwingOnChange())
        expect(() => a.set(1)).toThrow()

        const b = writable('x')
        const seen: string[] = []
        b.subscribe((v) => seen.push(v))
        b.set('y')
        expect(seen).toEqual(['x', 'y'])   // unpatched: ['x'] for good
    })

    it('the same store keeps notifying after the throw', () => {
        let calls = 0
        const a = writable(0)
        a.subscribe(() => { calls++; if (calls === 2) throw new Error('once') })
        const seen: number[] = []
        a.subscribe((v) => seen.push(v))
        expect(() => a.set(1)).toThrow('once')
        a.set(2)
        expect(seen).toEqual([0, 1, 2])
    })

    it('derived stores keep updating after a throw elsewhere', () => {
        const bad = writable(0)
        bad.subscribe(throwingOnChange())
        expect(() => bad.set(1)).toThrow()

        const base = writable(1)
        const doubled = derived(base, (v) => v * 2)
        const seen: number[] = []
        doubled.subscribe((v) => seen.push(v))
        base.set(5)
        expect(seen).toEqual([2, 10])
    })

    it('a throw inside a nested set (a subscriber setting another store) empties the queue too', () => {
        const inner = writable(0)
        inner.subscribe(throwingOnChange())
        const outer = writable(0)
        outer.subscribe((v) => { if (v) inner.set(v) })
        expect(() => outer.set(1)).toThrow('subscriber boom')

        const later = writable(0)
        const seen: number[] = []
        later.subscribe((v) => seen.push(v))
        later.set(3)
        expect(seen).toEqual([0, 3])
    })
})
