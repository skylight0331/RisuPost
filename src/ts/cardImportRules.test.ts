import { describe, expect, it } from 'vitest'
import { cardVersionString, importKindByName, lowerCaseExtension } from './cardImportRules'

describe('importKindByName', () => {
    it('ignores extension case (D1)', () => {
        expect(importKindByName('Card.PNG')).toBe('character')
        expect(importKindByName('X.CHARX')).toBe('character')
        expect(importKindByName('a.Jpeg')).toBe('character')
        expect(importKindByName('b.JPG')).toBe('character')
        expect(importKindByName('P.RISUP')).toBe('preset')
        expect(importKindByName('old.RisuPreset')).toBe('preset')
        expect(importKindByName('M.RISUM')).toBe('module')
    })
    it('keeps the lowercase cases as before', () => {
        expect(importKindByName('card.png')).toBe('character')
        expect(importKindByName('bot.charx')).toBe('character')
        expect(importKindByName('p.risup')).toBe('preset')
        expect(importKindByName('m.risum')).toBe('module')
    })
    it('rejects what it rejected before', () => {
        expect(importKindByName('card.json')).toBeNull()
        expect(importKindByName('notes.txt')).toBeNull()
        expect(importKindByName('png')).toBeNull()
        expect(importKindByName('')).toBeNull()
    })
})

describe('lowerCaseExtension', () => {
    it('lowercases only the extension', () => {
        expect(lowerCaseExtension('My Preset.RISUP')).toBe('My Preset.risup')
        expect(lowerCaseExtension('Ä.B.RisuM')).toBe('Ä.B.risum')
        expect(lowerCaseExtension('Name.risup')).toBe('Name.risup')
        expect(lowerCaseExtension('NOEXT')).toBe('NOEXT')
    })
})

describe('cardVersionString (D3)', () => {
    it('is empty when the card has no version', () => {
        expect(cardVersionString(undefined)).toBe('')
        expect(cardVersionString(null)).toBe('')
        expect(cardVersionString('')).toBe('')
    })
    it('keeps versions as text', () => {
        expect(cardVersionString('1.2.3')).toBe('1.2.3')
        expect(cardVersionString(7)).toBe('7')
        expect(cardVersionString(0)).toBe('0')
        // already-stored "undefined" text is data, not missing: left as is
        expect(cardVersionString('undefined')).toBe('undefined')
    })
})
