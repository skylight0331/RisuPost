// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
    CHAT_FONT_PRESETS,
    CHAT_FONT_STORAGE_KEY,
    applyChatFont,
    chatFont,
    formatCustomFontFamily,
    parseChatFontState,
    resetChatFont,
    resolveChatFontCss,
    sanitizeFontName,
    setChatCustomFontName,
    setChatFontPreset,
    setChatFontWeight
} from './chatFont.svelte'

describe('chatFont preferences', () => {
    beforeEach(() => {
        const happy = (
            window as unknown as {
                happyDOM?: { settings?: { disableCSSFileLoading?: boolean; handleDisabledFileLoadingAsSuccess?: boolean } }
            }
        ).happyDOM
        if (happy?.settings) {
            happy.settings.disableCSSFileLoading = true
            happy.settings.handleDisabledFileLoadingAsSuccess = true
        }
        localStorage.clear()
        document.head.querySelectorAll('link[data-rp-chat-font-sheet]').forEach((el) => el.remove())
        document.documentElement.removeAttribute('data-rp-chat-font')
        document.documentElement.removeAttribute('data-rp-chat-font-weight')
        document.documentElement.style.removeProperty('--rp-chat-font')
        document.documentElement.style.removeProperty('--rp-chat-font-weight')
        chatFont.preset = 'theme'
        chatFont.customName = ''
        chatFont.uploadedName = ''
        chatFont.weight = 'auto'
    })

    afterEach(() => {
        document.head.querySelectorAll('link[data-rp-chat-font-sheet]').forEach((el) => el.remove())
    })

    it('exposes curated Korean serif, sans, and monospace presets plus theme default', () => {
        const ids = CHAT_FONT_PRESETS.map((p) => p.id)
        expect(ids).toContain('theme')
        expect(ids).toContain('gowun-batang')
        expect(ids).toContain('noto-serif')
        expect(ids).toContain('pretendard')
        expect(ids).toContain('mono')
    })

    it('sanitizes custom font names and blocks CSS injection characters', () => {
        expect(sanitizeFontName('RIDIBatang; background:url(x){}')).toBe('RIDIBatang background:urlx')
        expect(formatCustomFontFamily('RIDIBatang')).toBe(
            '"RIDIBatang", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif'
        )
        expect(formatCustomFontFamily('KoPubWorldBatang, Georgia, serif')).toBe(
            '"KoPubWorldBatang", "Georgia", serif'
        )
        expect(formatCustomFontFamily('   ')).toBe('')
    })

    it('parses stored state defensively and falls back on invalid presets or weights', () => {
        expect(parseChatFontState(null)).toEqual({
            preset: 'theme',
            customName: '',
            uploadedName: '',
            weight: 'auto'
        })
        expect(
            parseChatFontState({
                preset: 'unknown-font',
                customName: 'MaruBuri',
                weight: 999
            })
        ).toEqual({
            preset: 'theme',
            customName: 'MaruBuri',
            uploadedName: '',
            weight: 'auto'
        })
        expect(
            parseChatFontState({
                preset: 'gowun-batang',
                weight: 500
            })
        ).toMatchObject({ preset: 'gowun-batang', weight: 500 })
    })

    it('lazily injects Google Fonts only when a webfont preset is selected and deduplicates links', () => {
        applyChatFont()
        expect(document.head.querySelectorAll('link[data-rp-chat-font-sheet]')).toHaveLength(0)
        expect(document.documentElement.hasAttribute('data-rp-chat-font')).toBe(false)

        setChatFontPreset('gowun-batang')
        expect(document.documentElement.getAttribute('data-rp-chat-font')).toBe('1')
        expect(document.documentElement.style.getPropertyValue('--rp-chat-font')).toContain('Gowun Batang')
        expect(document.head.querySelectorAll('link[data-rp-chat-font-sheet]')).toHaveLength(1)

        // Re-applying should not duplicate the stylesheet link
        applyChatFont()
        expect(document.head.querySelectorAll('link[data-rp-chat-font-sheet]')).toHaveLength(1)

        // Switching to another webfont preset should replace the old stylesheet link cleanly
        setChatFontPreset('noto-serif')
        expect(document.head.querySelectorAll('link[data-rp-chat-font-sheet]')).toHaveLength(1)

        // Selecting a local-only preset should remove unused Google Fonts stylesheet links
        setChatFontPreset('pretendard')
        expect(document.head.querySelectorAll('link[data-rp-chat-font-sheet]')).toHaveLength(0)
        expect(document.documentElement.style.getPropertyValue('--rp-chat-font')).toContain('Pretendard')
    })

    it('applies custom system font, font weight, persists to localStorage, and resets cleanly', () => {
        setChatCustomFontName('RIDIBatang')
        setChatFontWeight(500)
        expect(chatFont.preset).toBe('system')
        expect(document.documentElement.getAttribute('data-rp-chat-font')).toBe('1')
        expect(document.documentElement.getAttribute('data-rp-chat-font-weight')).toBe('500')
        expect(document.documentElement.style.getPropertyValue('--rp-chat-font-weight')).toBe('500')
        expect(JSON.parse(localStorage.getItem(CHAT_FONT_STORAGE_KEY) || '{}')).toMatchObject({
            preset: 'system',
            customName: 'RIDIBatang',
            weight: 500
        })
        expect(resolveChatFontCss(chatFont)).toContain('"RIDIBatang"')

        resetChatFont()
        expect(chatFont.preset).toBe('theme')
        expect(chatFont.weight).toBe('auto')
        expect(document.documentElement.hasAttribute('data-rp-chat-font')).toBe(false)
        expect(document.documentElement.hasAttribute('data-rp-chat-font-weight')).toBe(false)
    })
})
