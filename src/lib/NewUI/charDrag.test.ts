import { afterEach, describe, expect, test, vi } from 'vitest'
import { autoScrollStep, computeDrop, createRowDrag, passedThreshold, type DragRow } from './charDrag'

// Rows 40px tall: a(0), [f1 open](1) with b(0), c(1), d(2), [f2 closed](3)
const rows: DragRow[] = [
    { kind: 'char', orderIndex: 0, top: 0, bottom: 40 },
    { kind: 'folder', orderIndex: 1, folderId: 'f1', open: true, top: 40, bottom: 80 },
    { kind: 'char', orderIndex: 0, folderId: 'f1', top: 80, bottom: 120 },
    { kind: 'char', orderIndex: 1, folderId: 'f1', top: 120, bottom: 160 },
    { kind: 'char', orderIndex: 2, top: 160, bottom: 200 },
    { kind: 'folder', orderIndex: 3, folderId: 'f2', open: false, top: 200, bottom: 240 },
]
const char = { kind: 'char' as const, chaId: 'd', index: 2 }
const folder = { kind: 'folder' as const, folderId: 'f2' }

describe('computeDrop for a character', () => {
    test('upper / lower half of a top-level character', () => {
        expect(computeDrop(rows, 5, char, 4)).toMatchObject({ target: { kind: 'slot', index: 0 }, lineY: 0, indent: false })
        expect(computeDrop(rows, 35, char, 4)).toMatchObject({ target: { kind: 'slot', index: 1 }, lineY: 40 })
    })
    test('folder header: top quarter before it, middle into it, bottom quarter first inside (open) or after it (closed)', () => {
        expect(computeDrop(rows, 45, char, 4)).toMatchObject({ target: { kind: 'slot', index: 1 }, lineY: 40, into: null })
        expect(computeDrop(rows, 60, char, 4)).toMatchObject({ target: { kind: 'into', folderId: 'f1' }, lineY: null, into: 'f1' })
        expect(computeDrop(rows, 75, char, 4)).toMatchObject({ target: { kind: 'slot', folderId: 'f1', index: 0 }, lineY: 80, indent: true })
        expect(computeDrop(rows, 220, char, 4)).toMatchObject({ target: { kind: 'into', folderId: 'f2' } })
        expect(computeDrop(rows, 236, char, 4)).toMatchObject({ target: { kind: 'slot', index: 4 }, lineY: 240, indent: false })
    })
    test('rows inside a folder place inside that folder', () => {
        expect(computeDrop(rows, 85, char, 4)).toMatchObject({ target: { kind: 'slot', folderId: 'f1', index: 0 }, indent: true })
        expect(computeDrop(rows, 155, char, 4)).toMatchObject({ target: { kind: 'slot', folderId: 'f1', index: 2 }, lineY: 160, indent: true })
    })
    test('below every row: end of the top level; above: the start; no rows: start', () => {
        expect(computeDrop(rows, 500, char, 4)).toMatchObject({ target: { kind: 'slot', index: 4 }, lineY: 240 })
        expect(computeDrop(rows, -20, char, 4)).toMatchObject({ target: { kind: 'slot', index: 0 }, lineY: 0 })
        expect(computeDrop([], 10, char, 0)).toMatchObject({ target: { kind: 'slot', index: 0 } })
    })
})

describe('computeDrop for a folder', () => {
    test('never into a folder; an open folder and its rows count as one entry', () => {
        expect(computeDrop(rows, 60, folder, 4)).toMatchObject({ target: { kind: 'slot', index: 1 }, lineY: 40 })
        // Lower half of f1's group (40..160): after f1, line under its last character.
        expect(computeDrop(rows, 130, folder, 4)).toMatchObject({ target: { kind: 'slot', index: 2 }, lineY: 160 })
        expect(computeDrop(rows, 165, folder, 4)).toMatchObject({ target: { kind: 'slot', index: 2 }, lineY: 160 })
        expect(computeDrop(rows, 195, folder, 4)).toMatchObject({ target: { kind: 'slot', index: 3 }, lineY: 200 })
        expect(computeDrop(rows, 5, folder, 4)).toMatchObject({ target: { kind: 'slot', index: 0 } })
    })
})

describe('drag helpers', () => {
    test('auto-scroll near the edges only, faster closer to the edge', () => {
        expect(autoScrollStep(300, 100, 500)).toBe(0)
        expect(autoScrollStep(101, 100, 500)).toBeLessThan(0)
        expect(autoScrollStep(499, 100, 500)).toBeGreaterThan(0)
        expect(Math.abs(autoScrollStep(100, 100, 500))).toBeGreaterThan(Math.abs(autoScrollStep(130, 100, 500)))
        expect(autoScrollStep(600, 100, 500)).toBe(14)
    })
    test('a small move is still a click', () => {
        expect(passedThreshold(3, 3)).toBe(false)
        expect(passedThreshold(6, 0)).toBe(true)
        expect(passedThreshold(-4, -5)).toBe(true)
    })
})

// Review 0.7.5 (A-1): Esc, then the button held for a long time, then released:
// the release must not click the row.
describe('createRowDrag', () => {
    afterEach(() => { vi.useRealTimers() })

    function pointer(type: string, x: number, y: number, extra: Record<string, unknown> = {}) {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
        Object.defineProperty(e, 'pointerId', { value: 1 })
        Object.defineProperty(e, 'pointerType', { value: 'mouse', configurable: true })
        for (const [k, v] of Object.entries(extra)) Object.defineProperty(e, k, { value: v })
        return e as unknown as PointerEvent
    }
    function setup() {
        document.body.innerHTML = '<button id="row">row</button>'
        const row = document.getElementById('row')!
        const clicks: string[] = []
        row.addEventListener('click', () => clicks.push('click'))
        const log: string[] = []
        const d = createRowDrag<string>({
            begin: () => 'src',
            start: () => log.push('start'),
            move: () => log.push('move'),
            drop: () => log.push('drop'),
            cancel: () => log.push('cancel'),
        })
        const fire = (type: string, x: number, y: number) => {
            const e = pointer(type, x, y)
            if (type === 'pointerdown') d.pointerdown(e)
            else window.dispatchEvent(e)
        }
        return { d, row, clicks, log, fire }
    }

    test('Esc cancels; a release long after still does not click the row', () => {
        vi.useFakeTimers()
        const { d, row, clicks, log, fire } = setup()
        fire('pointerdown', 10, 10)
        fire('pointermove', 10, 40)
        expect(log).toEqual(['start', 'move'])
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
        expect(log).toContain('cancel')
        expect(d.phase).toBe('cancelled')
        vi.advanceTimersByTime(2000) // held well past the old 300ms guard
        fire('pointermove', 10, 60)
        fire('pointerup', 10, 60)
        row.click()
        expect(clicks).toEqual([])
        expect(log).not.toContain('drop')
        expect(d.phase).toBe('idle')
        // The next ordinary click works again.
        vi.advanceTimersByTime(400)
        row.click()
        expect(clicks).toEqual(['click'])
    })

    test('a small move is a click; a drag drops and swallows its click', () => {
        const { clicks, log, fire, row } = setup()
        fire('pointerdown', 10, 10)
        fire('pointermove', 12, 13)
        fire('pointerup', 12, 13)
        row.click()
        expect(clicks).toEqual(['click'])
        expect(log).toEqual([])
        fire('pointerdown', 10, 10)
        fire('pointermove', 10, 30)
        fire('pointerup', 10, 30)
        row.click()
        expect(log).toEqual(['start', 'move', 'drop'])
        expect(clicks).toEqual(['click'])
    })

    test('touch never drags', () => {
        const { d } = setup()
        const e = pointer('pointerdown', 1, 1, { pointerType: 'touch' })
        d.pointerdown(e)
        expect(d.phase).toBe('idle')
    })
})
