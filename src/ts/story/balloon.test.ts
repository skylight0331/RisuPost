import { describe, expect, it } from 'vitest'
import { outline, tail } from './balloon'
import { dialogueRows } from './comicLayout'

describe('comic dialogue', () => {
    const rect = { x: 124, y: 90, w: 212, h: 154 }
    it('points at the speaker without crossing a panel', () => {
        const target = { x: 1250, y: 670 }
        const p = tail(rect, 2, 36, target, false)!
        const edge = outline(rect, 2, p.angle)
        expect(Math.hypot(p.end.x - edge.x, p.end.y - edge.y)).toBeCloseTo(1.48 * 36)
        const full = tail(rect, 2, 36, target, true)!
        expect(full.end.x).toBeCloseTo(target.x)
        expect(full.end.y).toBeCloseTo(target.y)
        expect(tail(rect, 2, 36, { x: 230, y: 167 }, false)).toBeUndefined()
    })
    it('balances a Korean speech line without changing the original', () => {
        const line = '선장님이 남긴 거야.'
        const rows = dialogueRows(line, 560, 36, 685, (s) => s.length * 34)
        expect(rows).toEqual(['선장님이 ', '남긴 거야.'])
        expect(rows.join('')).toBe(line)
        expect(dialogueRows('그때의 약속은\n잊어 줘.', 460, 36, 500, (s) => s.length * 34)).toEqual([
            '그때의 약속은',
            '잊어 줘.'
        ])
        expect(dialogueRows(line, 560, 36, 122, (s) => s.length * 34)).toEqual([line])
    })
    it('respects the maximum line length and cluster boundaries in mixed text', () => {
        for (const value of [
            '맞아? 정말로 그랬단 말이야?',
            'ずっと待っていたんだよ。',
            'You wanted to leave, too.',
            '손가락 👨‍👩‍👦 두 개 반!'
        ]) {
            const rows = dialogueRows(value, 234, 36, 820, (s) => Array.from(s).length * 27)
            expect(rows.join('')).toEqual(value)
            for (const row of rows) expect(Array.from(row).length * 27).toBeLessThanOrEqual(234)
        }
    })
})
