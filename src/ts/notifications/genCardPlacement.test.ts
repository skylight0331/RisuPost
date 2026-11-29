import { describe, expect, it } from 'vitest'
import {
    clampPos, fromPlacement, insetBounds, isDoubleTap, loadPrefs, nudge, parsePrefs, passedThreshold, pillText,
    PREFS_KEY, savePrefs, serializePrefs, toPlacement,
} from './genCardPlacement'

const desk = insetBounds({ left: 0, top: 0, width: 1280, height: 800 })
const card = { w: 420, h: 60 }

describe('insetBounds', () => {
    it('keeps a gap and avoids the safe area', () => {
        expect(desk).toEqual({ left: 8, top: 8, right: 1272, bottom: 792 })
        const phone = insetBounds({ left: 0, top: 0, width: 390, height: 844 }, { top: 47, bottom: 34, left: 0, right: 0 })
        expect(phone).toEqual({ left: 8, top: 55, right: 382, bottom: 802 })
    })
    it('follows the visual viewport (keyboard up)', () => {
        const b = insetBounds({ left: 0, top: 120, width: 390, height: 400 }, { top: 47 })
        expect(b.top).toBe(175)
        expect(b.bottom).toBe(512)
    })
    it('never inverts on a tiny screen', () => {
        const b = insetBounds({ left: 0, top: 0, width: 10, height: 10 })
        expect(b.right).toBeGreaterThanOrEqual(b.left)
        expect(b.bottom).toBeGreaterThanOrEqual(b.top)
    })
    it('ignores junk insets', () => {
        expect(insetBounds({ left: 0, top: 0, width: 100, height: 100 }, { top: NaN, left: -5 })).toEqual({ left: 8, top: 8, right: 92, bottom: 92 })
    })
})

describe('clampPos', () => {
    it('keeps the stack on screen', () => {
        expect(clampPos({ x: -100, y: -100 }, card, desk)).toEqual({ x: 8, y: 8 })
        expect(clampPos({ x: 5000, y: 5000 }, card, desk)).toEqual({ x: 1272 - 420, y: 792 - 60 })
        expect(clampPos({ x: 300, y: 200 }, card, desk)).toEqual({ x: 300, y: 200 })
    })
    it('larger than the room: keeps to the left / top edge', () => {
        const small = insetBounds({ left: 0, top: 0, width: 300, height: 50 })
        expect(clampPos({ x: 100, y: 100 }, card, small)).toEqual({ x: 8, y: 8 })
    })
    it('NaN place falls back to the edge', () => {
        expect(clampPos({ x: NaN, y: NaN }, card, desk)).toEqual({ x: 8, y: 8 })
    })
})

describe('placement share', () => {
    it('round-trips on the same screen', () => {
        const pos = { x: 400, y: 300 }
        const p = toPlacement(pos, card, desk)
        const back = fromPlacement(p, card, desk)
        expect(Math.abs(back.x - pos.x)).toBeLessThan(1)
        expect(Math.abs(back.y - pos.y)).toBeLessThan(1)
    })
    it('edges stay edges on another screen size', () => {
        const right = toPlacement({ x: 99999, y: 99999 }, card, desk)
        expect(right).toEqual({ fx: 1, fy: 1 })
        const phone = insetBounds({ left: 0, top: 0, width: 390, height: 844 }, { top: 47, bottom: 34 })
        const small = { w: 120, h: 32 }
        const pos = fromPlacement(right, small, phone)
        expect(pos.x + small.w).toBe(phone.right)
        expect(pos.y + small.h).toBe(phone.bottom)
        const topLeft = toPlacement({ x: 8.5, y: 8.5 }, card, desk)
        expect(topLeft).toEqual({ fx: 0, fy: 0 })
    })
    it('the middle stays the middle when the window shrinks', () => {
        const mid = toPlacement({ x: (1280 - 420) / 2, y: (800 - 60) / 2 }, card, desk)
        expect(mid.fx).toBeCloseTo(0.5, 2)
        const half = insetBounds({ left: 0, top: 0, width: 640, height: 400 })
        const pos = fromPlacement(mid, card, half)
        expect(pos.x + card.w / 2).toBeCloseTo(320, 0)
        expect(pos.y + card.h / 2).toBeCloseTo(200, 0)
    })
    it('no free room on an axis (phone-wide card) → share 0, place at the edge', () => {
        const phone = insetBounds({ left: 0, top: 0, width: 390, height: 844 })
        const wide = { w: 374, h: 60 }
        const p = toPlacement({ x: 30, y: 400 }, wide, phone)
        expect(p.fx).toBe(0)
        expect(fromPlacement(p, wide, phone).x).toBe(8)
    })
    it('a stored place is clamped back in after the window shrinks', () => {
        const pos = fromPlacement({ fx: 1, fy: 1 }, { w: 420, h: 300 }, insetBounds({ left: 0, top: 0, width: 400, height: 200 }))
        expect(pos).toEqual({ x: 8, y: 8 })
    })
})

describe('press / drag', () => {
    it('needs a little movement, less on the handle', () => {
        expect(passedThreshold(3, 0, 'mouse', false)).toBe(false)
        expect(passedThreshold(5, 0, 'mouse', false)).toBe(true)
        expect(passedThreshold(6, 0, 'touch', false)).toBe(false)
        expect(passedThreshold(9, 0, 'touch', false)).toBe(true)
        expect(passedThreshold(3, 0, 'touch', true)).toBe(true)
    })
    it('double tap: close in time and place', () => {
        expect(isDoubleTap(null, { t: 0, x: 0, y: 0 })).toBe(false)
        expect(isDoubleTap({ t: 0, x: 0, y: 0 }, { t: 300, x: 10, y: 5 })).toBe(true)
        expect(isDoubleTap({ t: 0, x: 0, y: 0 }, { t: 500, x: 0, y: 0 })).toBe(false)
        expect(isDoubleTap({ t: 0, x: 0, y: 0 }, { t: 100, x: 40, y: 0 })).toBe(false)
    })
    it('arrow keys nudge', () => {
        expect(nudge({ x: 100, y: 100 }, 'ArrowLeft', false)).toEqual({ x: 84, y: 100 })
        expect(nudge({ x: 100, y: 100 }, 'ArrowDown', true)).toEqual({ x: 100, y: 164 })
        expect(nudge({ x: 100, y: 100 }, 'Enter', false)).toBeNull()
    })
})

describe('prefs', () => {
    it('parses what it writes', () => {
        const prefs = { placement: { fx: 0.25, fy: 1 }, collapsed: true }
        expect(parsePrefs(serializePrefs(prefs))).toEqual(prefs)
        expect(parsePrefs(serializePrefs({ placement: null, collapsed: false }))).toEqual({ placement: null, collapsed: false })
    })
    it('junk is the default', () => {
        for (const raw of [null, '', '{', '[]', '{"v":2,"collapsed":true}', '{"v":1,"placement":{"fx":"a"}}', 'null']) {
            const p = parsePrefs(raw)
            expect(p.collapsed).toBe(false)
            expect(p.placement).toBeNull()
        }
        expect(parsePrefs('{"v":1,"placement":{"fx":4,"fy":-1},"collapsed":true}')).toEqual({ placement: { fx: 1, fy: 0 }, collapsed: true })
    })
    it('works with a storage, and without one', () => {
        const map = new Map<string, string>()
        const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v) } }
        savePrefs({ placement: { fx: 0.5, fy: 0.5 }, collapsed: true }, storage)
        expect(JSON.parse(map.get(PREFS_KEY)!)).toEqual({ v: 1, placement: { fx: 0.5, fy: 0.5 }, collapsed: true })
        expect(loadPrefs(storage)).toEqual({ placement: { fx: 0.5, fy: 0.5 }, collapsed: true })
        const broken = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('full') } }
        expect(() => savePrefs({ placement: null, collapsed: true }, broken)).not.toThrow()
        expect(loadPrefs(broken)).toEqual({ placement: null, collapsed: false })
        expect(loadPrefs(undefined)).toEqual({ placement: null, collapsed: false })
    })
})

describe('pillText', () => {
    const base = { wordsText: (n: number) => `${n}단어`, thinkingText: (n: number) => `추론 ${n}단어` }
    it('live: count, else phase', () => {
        expect(pillText({ ...base, finished: false, phaseLabel: '응답 대기 중', words: 0, thinkingWords: 0 })).toBe('응답 대기 중')
        expect(pillText({ ...base, finished: false, phaseLabel: '추론 중', words: 0, thinkingWords: 12 })).toBe('추론 12단어')
        expect(pillText({ ...base, finished: false, phaseLabel: '출력 중', words: 37, thinkingWords: 12 })).toBe('37단어')
    })
    it('finished: leads with the end', () => {
        expect(pillText({ ...base, finished: true, phaseLabel: '완료', words: 37, thinkingWords: 0 })).toBe('완료 · 37단어')
        expect(pillText({ ...base, finished: true, phaseLabel: '실패', words: 0, thinkingWords: 0 })).toBe('실패')
    })
})
