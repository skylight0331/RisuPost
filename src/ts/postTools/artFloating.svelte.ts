import { parseFloatPos, type FloatPos } from '../../lib/NewUI/yumiFloatingDrag'

const ENABLED_KEY = 'risupost:artFloatingEnabled'
const CHAT_BUTTON_KEY = 'risupost:artChatButtonEnabled'
const POS_KEY = 'risupost:artFloatPos'

export const DEFAULT_ART_FLOAT_POS: FloatPos = { h: 'right', x: 18, v: 'bottom', y: 120 }

function readFlag(key: string): boolean {
    try {
        const raw = localStorage.getItem(key)
        if (raw === '0' || raw === 'false') return false
        return true
    } catch {
        return true
    }
}

export function readArtFloatPos(): FloatPos {
    try {
        return parseFloatPos(localStorage.getItem(POS_KEY)) ?? DEFAULT_ART_FLOAT_POS
    } catch {
        return DEFAULT_ART_FLOAT_POS
    }
}

export function writeArtFloatPos(pos: FloatPos | null): void {
    try {
        if (pos) localStorage.setItem(POS_KEY, JSON.stringify(pos))
        else localStorage.removeItem(POS_KEY)
    } catch {
        /* ignore storage restrictions */
    }
}

export const artFloating = $state({
    enabled: readFlag(ENABLED_KEY),
    chatButton: readFlag(CHAT_BUTTON_KEY),
    pos: readArtFloatPos()
})

export function setArtFloatingEnabled(enabled: boolean): void {
    artFloating.enabled = enabled
    try {
        localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0')
    } catch {
        /* ignore */
    }
}

export function setArtChatButtonEnabled(enabled: boolean): void {
    artFloating.chatButton = enabled
    try {
        localStorage.setItem(CHAT_BUTTON_KEY, enabled ? '1' : '0')
    } catch {
        /* ignore */
    }
}

export function setArtFloatingPos(pos: FloatPos): void {
    artFloating.pos = pos
    writeArtFloatPos(pos)
}

export function resetArtFloatingPos(): void {
    artFloating.pos = { ...DEFAULT_ART_FLOAT_POS }
    writeArtFloatPos(null)
}
