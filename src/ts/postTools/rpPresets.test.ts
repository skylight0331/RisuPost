import { describe, expect, it } from 'vitest'
import { getRpPreset, RP_PRESETS } from './rpPresets'

describe('RP_PRESETS', () => {
    it('defines all 4 distinct RP assistant presets', () => {
        expect(RP_PRESETS.map(p => p.id)).toEqual([
            'reply-3-tones',
            'polish-ooc',
            'lore-check',
            'new-greeting',
        ])
        for (const preset of RP_PRESETS) {
            expect(preset.label(true).length).toBeGreaterThan(2)
            expect(preset.label(false).length).toBeGreaterThan(2)
            expect(preset.description(true).length).toBeGreaterThan(5)
            expect(preset.description(false).length).toBeGreaterThan(5)
        }
    })

    it('requests character and history access for scene-aware presets', () => {
        expect(getRpPreset('reply-3-tones')?.recommendedAccess).toEqual({ character: true, history: true })
        expect(getRpPreset('polish-ooc')?.recommendedAccess).toEqual({ character: true, history: true })
        expect(getRpPreset('lore-check')?.recommendedAccess).toEqual({ character: true, history: true })
        expect(getRpPreset('new-greeting')?.recommendedAccess).toEqual({ character: true, history: false })
    })

    it('embeds user draft into polish-ooc and optional theme into new-greeting', () => {
        const polish = getRpPreset('polish-ooc')!
        expect(polish.needsDraftInput).toBe(true)
        expect(polish.buildPrompt(true, '창문 밖을 보며 한숨')).toContain('창문 밖을 보며 한숨')
        expect(polish.buildPrompt(false, 'sighs at window')).toContain('sighs at window')

        const greeting = getRpPreset('new-greeting')!
        expect(greeting.needsDraftInput).toBe(false)
        expect(greeting.buildPrompt(true, '비 오는 편의점')).toContain('비 오는 편의점')
        expect(greeting.buildPrompt(true)).not.toContain('[원하는 상황/테마]')
    })
})
