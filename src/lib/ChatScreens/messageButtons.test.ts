import { describe, expect, test } from 'vitest'
import { bottomButtonsWanted, themeHasTopButtonRow, LONG_MESSAGE_CHARS } from './messageButtons'

const base = { newUi: true, desktop: true, theme: 'standardRisu', blank: false, comment: false, bodyHeight: 0, viewportHeight: 800, textLength: 100 }

describe('which themes draw the button row on top', () => {
    test('top: standardRisu, waifu, waifuMobile and the shared fallback layout', () => {
        for (const t of ['standardRisu', 'waifu', 'waifuMobile', 'classic']) expect(themeHasTopButtonRow(t)).toBe(true)
    })
    test('not top: NodeOnly Standard (footer), cardboard (corner), mobilechat (none), customHTML (user HTML)', () => {
        for (const t of ['', undefined, null, 'cardboard', 'mobilechat', 'customHTML']) expect(themeHasTopButtonRow(t as any)).toBe(false)
    })
})

describe('bottom copy of the row', () => {
    test('long message (taller than 3/4 of the window) in New UI on a computer', () => {
        expect(bottomButtonsWanted({ ...base, bodyHeight: 601 })).toBe(true)
        expect(bottomButtonsWanted({ ...base, bodyHeight: 600 })).toBe(false)
        expect(bottomButtonsWanted({ ...base, bodyHeight: 2000, viewportHeight: 3000 })).toBe(false)
    })
    test('before the first measurement: a character count stands in', () => {
        expect(bottomButtonsWanted({ ...base, textLength: LONG_MESSAGE_CHARS + 1 })).toBe(true)
        expect(bottomButtonsWanted({ ...base, textLength: LONG_MESSAGE_CHARS })).toBe(false)
        // a measurement wins over the count
        expect(bottomButtonsWanted({ ...base, textLength: 50_000, bodyHeight: 300 })).toBe(false)
    })
    test('never in Classic, on a phone, for blank / comment messages, or where the row is already at the bottom', () => {
        const long = { ...base, bodyHeight: 5000 }
        expect(bottomButtonsWanted({ ...long, newUi: false })).toBe(false)
        expect(bottomButtonsWanted({ ...long, desktop: false })).toBe(false)
        expect(bottomButtonsWanted({ ...long, blank: true })).toBe(false)
        expect(bottomButtonsWanted({ ...long, comment: true })).toBe(false)
        expect(bottomButtonsWanted({ ...long, theme: '' })).toBe(false)
        expect(bottomButtonsWanted({ ...long, theme: 'cardboard' })).toBe(false)
    })
})
