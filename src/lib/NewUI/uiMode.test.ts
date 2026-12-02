import { describe, expect, test } from 'vitest'
import { parseUiMode } from './uiMode.svelte'

describe('UI mode preference', () => {
    test('New UI unless Classic was chosen', () => {
        expect(parseUiMode(null)).toBe('new')
        expect(parseUiMode(undefined)).toBe('new')
        expect(parseUiMode('')).toBe('new')
        expect(parseUiMode('something-else')).toBe('new')
        expect(parseUiMode('new')).toBe('new')
        expect(parseUiMode('classic')).toBe('classic')
    })
})
