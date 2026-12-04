// 0.9.0 verify D2: with no prompt template (db.promptTemplate unset, the
// legacy prompt order) the prompt / memory settings pages count 0 tokens for
// it instead of throwing (PromptSettings executeTokenize, MemorySettings
// getMaxMemoryRatio).
import { describe, expect, test, vi } from 'vitest'

vi.mock('../tokenizer', () => ({ tokenizeAccurate: async (s: string) => String(s ?? '').length }))
vi.mock('../alert', () => ({ alertError: () => {}, notifySuccess: () => {} }))

const { tokenizePreset } = await import('./prompt')

describe('tokenizePreset', () => {
    test('no template: 0', async () => {
        expect(await tokenizePreset(undefined)).toBe(0)
        expect(await tokenizePreset(null, true)).toBe(0)
        expect(await tokenizePreset([])).toBe(0)
    })
    test('a template is still counted', async () => {
        expect(await tokenizePreset([{ type: 'plain', text: 'abcd', role: 'system', type2: 'normal' } as any])).toBe(4)
    })
})
