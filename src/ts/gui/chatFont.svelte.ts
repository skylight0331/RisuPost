// Per-device chat message font preferences (preset, custom system font, or uploaded font file).
// Stored in localStorage (+ per-device IndexedDB for uploaded binary fonts) so devices keep
// independent fonts without bloating synced chats or character exports.

import { readDeviceBinary, writeDeviceBinary } from '../story/device'

export const CHAT_FONT_STORAGE_KEY = 'risupost-chat-font'
export const CHAT_FONT_FILE_KEY = 'chat-font-file'
export const CHAT_FONT_UPLOAD_FAMILY = 'RisuPost Custom Chat Font'
export const CHAT_FONT_MAX_BYTES = 24 * 1024 * 1024

export type ChatFontPresetId =
    | 'theme'
    | 'pretendard'
    | 'gowun-batang'
    | 'noto-serif'
    | 'nanum-myeongjo'
    | 'hahmlet'
    | 'gowun-dodum'
    | 'noto-sans'
    | 'ibm-plex-sans'
    | 'nanum-gothic'
    | 'mono'
    | 'system'
    | 'upload'

export type ChatFontWeight = 'auto' | 300 | 400 | 500 | 600

export interface ChatFontState {
    preset: ChatFontPresetId
    customName: string
    uploadedName: string
    weight: ChatFontWeight
}

export interface ChatFontPreset {
    id: Exclude<ChatFontPresetId, 'system' | 'upload'>
    group: 'default' | 'serif' | 'sans' | 'mono'
    labelKo: string
    labelEn: string
    descKo: string
    descEn: string
    /** CSS font-family stack applied when active. Empty string means use theme default. */
    stack: string
    /** Optional Google Fonts CSS2 family query (loaded lazily ONLY when selected). */
    googleFamily?: string
}

export const CHAT_FONT_PRESETS: readonly ChatFontPreset[] = [
    {
        id: 'theme',
        group: 'default',
        labelKo: '테마 기본',
        labelEn: 'Theme Default',
        descKo: '현재 테마의 기본 글꼴 사용',
        descEn: 'Follow the active theme font',
        stack: '',
    },
    {
        id: 'gowun-batang',
        group: 'serif',
        labelKo: '고운 바탕',
        labelEn: 'Gowun Batang',
        descKo: '부드러운 소설·책 느낌 명조',
        descEn: 'Soft literary Korean serif',
        stack: '"Gowun Batang", "KoPub Batang", "Batang", "AppleMyungjo", Georgia, serif',
        googleFamily: 'Gowun+Batang:wght@400;700',
    },
    {
        id: 'noto-serif',
        group: 'serif',
        labelKo: '본명조 (Noto Serif)',
        labelEn: 'Noto Serif KR',
        descKo: '단정하고 정갈한 정통 명조',
        descEn: 'Crisp editorial serif',
        stack: '"Noto Serif KR", "KoPub Batang", "Batang", "AppleMyungjo", Georgia, serif',
        googleFamily: 'Noto+Serif+KR:wght@300;400;500;600;700',
    },
    {
        id: 'nanum-myeongjo',
        group: 'serif',
        labelKo: '나눔명조',
        labelEn: 'Nanum Myeongjo',
        descKo: '고전적이고 편안한 출판 서체',
        descEn: 'Classic book serif',
        stack: '"Nanum Myeongjo", "Batang", "AppleMyungjo", Georgia, serif',
        googleFamily: 'Nanum+Myeongjo:wght@400;700',
    },
    {
        id: 'hahmlet',
        group: 'serif',
        labelKo: '함렛 (Hahmlet)',
        labelEn: 'Hahmlet',
        descKo: '획이 또렷한 현대적 명조',
        descEn: 'Modern high-clarity serif',
        stack: '"Hahmlet", "Noto Serif KR", "Batang", Georgia, serif',
        googleFamily: 'Hahmlet:wght@300;400;500;600;700',
    },
    {
        id: 'pretendard',
        group: 'sans',
        labelKo: '깔끔 고딕 (시스템)',
        labelEn: 'Clean Sans (Local)',
        descKo: '오프라인·기기 기본 산세리프',
        descEn: 'Local Pretendard / system sans',
        stack: '"Pretendard Variable", "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif',
    },
    {
        id: 'gowun-dodum',
        group: 'sans',
        labelKo: '고운 돋움',
        labelEn: 'Gowun Dodum',
        descKo: '둥글고 따뜻한 감성 고딕',
        descEn: 'Warm, gentle rounded sans',
        stack: '"Gowun Dodum", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
        googleFamily: 'Gowun+Dodum',
    },
    {
        id: 'noto-sans',
        group: 'sans',
        labelKo: '본고딕 (Noto Sans)',
        labelEn: 'Noto Sans KR',
        descKo: '균형 잡힌 표준 고딕',
        descEn: 'Balanced standard sans',
        stack: '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
        googleFamily: 'Noto+Sans+KR:wght@300;400;500;600;700',
    },
    {
        id: 'ibm-plex-sans',
        group: 'sans',
        labelKo: 'IBM 플렉스 고딕',
        labelEn: 'IBM Plex Sans KR',
        descKo: '또렷하고 세련된 가독성 고딕',
        descEn: 'Sharp technical sans',
        stack: '"IBM Plex Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
        googleFamily: 'IBM+Plex+Sans+KR:wght@300;400;500;600;700',
    },
    {
        id: 'nanum-gothic',
        group: 'sans',
        labelKo: '나눔고딕',
        labelEn: 'Nanum Gothic',
        descKo: '친숙하고 부드러운 한글 고딕',
        descEn: 'Friendly Korean sans',
        stack: '"Nanum Gothic", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
        googleFamily: 'Nanum+Gothic:wght@400;700',
    },
    {
        id: 'mono',
        group: 'mono',
        labelKo: '고정폭 (D2Coding)',
        labelEn: 'Monospace',
        descKo: '타자기·터미널 감성 고정폭',
        descEn: 'Typewriter / terminal monospace',
        stack: '"D2Coding", "JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, monospace',
    },
] as const

export const SYSTEM_FONT_SUGGESTIONS: readonly string[] = [
    'RIDIBatang',
    'KoPubWorldBatang',
    'MaruBuri',
    '맑은 고딕',
    '나눔스퀘어',
    '바탕',
    'Georgia',
] as const

const VALID_PRESETS = new Set<ChatFontPresetId>([
    ...CHAT_FONT_PRESETS.map((p) => p.id),
    'system',
    'upload',
])

const GENERIC_FAMILIES = new Set([
    'serif',
    'sans-serif',
    'monospace',
    'cursive',
    'fantasy',
    'system-ui',
    'ui-serif',
    'ui-sans-serif',
    'ui-monospace',
    'ui-rounded',
])

const DEFAULT_STATE: ChatFontState = {
    preset: 'theme',
    customName: '',
    uploadedName: '',
    weight: 'auto',
}

function parseWeight(value: unknown): ChatFontWeight {
    const n = Number(value)
    if (n === 300 || n === 400 || n === 500 || n === 600) return n
    return 'auto'
}

export function sanitizeFontName(raw: unknown): string {
    if (typeof raw !== 'string') return ''
    return raw
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/[;{}<>\\()/*"'`]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180)
}

/** Formats user-typed font name(s) into a safe CSS font-family stack. */
export function formatCustomFontFamily(raw: string): string {
    const parts = raw
        .split(',')
        .map((part) => sanitizeFontName(part).slice(0, 80))
        .filter(Boolean)
        .slice(0, 4)
    if (!parts.length) return ''
    const formatted = parts.map((name) =>
        GENERIC_FAMILIES.has(name.toLowerCase()) ? name.toLowerCase() : `"${name}"`
    )
    const hasGeneric = parts.some((name) => GENERIC_FAMILIES.has(name.toLowerCase()))
    if (!hasGeneric) formatted.push('"Apple SD Gothic Neo"', '"Malgun Gothic"', 'sans-serif')
    return formatted.join(', ')
}

export function parseChatFontState(raw: unknown): ChatFontState {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_STATE }
    const obj = raw as Record<string, unknown>
    const preset: ChatFontPresetId =
        typeof obj.preset === 'string' && VALID_PRESETS.has(obj.preset as ChatFontPresetId)
            ? (obj.preset as ChatFontPresetId)
            : 'theme'
    return {
        preset,
        customName: sanitizeFontName(obj.customName),
        uploadedName: sanitizeFontName(obj.uploadedName).slice(0, 120),
        weight: parseWeight(obj.weight),
    }
}

function readStored(): ChatFontState {
    try {
        if (typeof localStorage === 'undefined') return { ...DEFAULT_STATE }
        const raw = localStorage.getItem(CHAT_FONT_STORAGE_KEY)
        if (!raw) return { ...DEFAULT_STATE }
        return parseChatFontState(JSON.parse(raw))
    } catch {
        return { ...DEFAULT_STATE }
    }
}

export const chatFont = $state<ChatFontState>(readStored())

function persist() {
    try {
        if (typeof localStorage === 'undefined') return
        if (
            chatFont.preset === 'theme' &&
            !chatFont.customName &&
            !chatFont.uploadedName &&
            chatFont.weight === 'auto'
        ) {
            localStorage.removeItem(CHAT_FONT_STORAGE_KEY)
            return
        }
        localStorage.setItem(
            CHAT_FONT_STORAGE_KEY,
            JSON.stringify({
                preset: chatFont.preset,
                customName: chatFont.customName,
                uploadedName: chatFont.uploadedName,
                weight: chatFont.weight,
            })
        )
    } catch {
        // Private window or blocked storage: keep in-memory for this session.
    }
}

export function resolveChatFontCss(state: ChatFontState = chatFont): string {
    if (state.preset === 'theme') return ''
    if (state.preset === 'system') return formatCustomFontFamily(state.customName)
    if (state.preset === 'upload') {
        return state.uploadedName
            ? `"${CHAT_FONT_UPLOAD_FAMILY}", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`
            : ''
    }
    return CHAT_FONT_PRESETS.find((p) => p.id === state.preset)?.stack ?? ''
}

function ensureWebFont(presetId: ChatFontPresetId) {
    if (typeof document === 'undefined' || !document.head) return
    const preset = CHAT_FONT_PRESETS.find((p) => p.id === presetId)
    const marker = preset?.googleFamily ? `google:${preset.id}` : ''
    // Remove inactive Google Fonts stylesheets so <head> does not accumulate hundreds of @font-face rules
    for (const old of Array.from(document.head.querySelectorAll('link[data-rp-chat-font-sheet]'))) {
        if (old.getAttribute('data-rp-chat-font-sheet') !== marker) old.remove()
    }
    if (!preset?.googleFamily) return
    if (document.head.querySelector(`link[data-rp-chat-font-sheet="${marker}"]`)) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = `https://fonts.googleapis.com/css2?family=${preset.googleFamily}&display=swap`
    link.setAttribute('data-rp-chat-font-sheet', marker)
    document.head.appendChild(link)
}

let activeUploadedFace: FontFace | undefined
let restoringUploaded: Promise<boolean> | undefined

function base64ToBytes(encoded: string): Uint8Array {
    if (typeof Buffer !== 'undefined') return Uint8Array.from(Buffer.from(encoded, 'base64'))
    const binary = atob(encoded)
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
    return out
}

export async function restoreUploadedChatFont(): Promise<boolean> {
    if (typeof document === 'undefined' || typeof FontFace === 'undefined') return false
    if (activeUploadedFace) return true
    if (restoringUploaded) return restoringUploaded
    restoringUploaded = (async () => {
        try {
            const stored = await readDeviceBinary(CHAT_FONT_FILE_KEY)
            if (!stored) return false
            const buf: ArrayBuffer =
                stored instanceof ArrayBuffer ? stored : (base64ToBytes(stored).buffer as ArrayBuffer)
            const face = new FontFace(CHAT_FONT_UPLOAD_FAMILY, buf, { weight: '100 900' })
            await face.load()
            if (activeUploadedFace) document.fonts.delete(activeUploadedFace)
            document.fonts.add(face)
            activeUploadedFace = face
            // Silently migrate legacy base64 string into fast binary ArrayBuffer
            if (typeof stored === 'string') void writeDeviceBinary(CHAT_FONT_FILE_KEY, buf).catch(() => {})
            return true
        } catch {
            return false
        } finally {
            restoringUploaded = undefined
        }
    })()
    return restoringUploaded
}

export async function uploadChatFont(file: File): Promise<void> {
    if (!file || !/\.(ttf|otf|woff2?)$/i.test(file.name) || file.size === 0 || file.size > CHAT_FONT_MAX_BYTES) {
        throw new Error('Invalid font file')
    }
    if (typeof FontFace === 'undefined' || typeof document === 'undefined') {
        throw new Error('FontFace API unavailable')
    }
    const buf = await file.arrayBuffer()
    const face = new FontFace(CHAT_FONT_UPLOAD_FAMILY, buf, { weight: '100 900' })
    await face.load()
    await writeDeviceBinary(CHAT_FONT_FILE_KEY, buf)
    if (activeUploadedFace) document.fonts.delete(activeUploadedFace)
    document.fonts.add(face)
    activeUploadedFace = face
    chatFont.uploadedName = sanitizeFontName(file.name).slice(0, 120) || 'custom-font'
    chatFont.preset = 'upload'
    persist()
    applyChatFont()
}

export async function removeUploadedChatFont(): Promise<void> {
    if (activeUploadedFace && typeof document !== 'undefined') {
        document.fonts.delete(activeUploadedFace)
        activeUploadedFace = undefined
    }
    try {
        await writeDeviceBinary(CHAT_FONT_FILE_KEY, null)
    } catch {
        // Ignore IndexedDB errors when cleaning up.
    }
    chatFont.uploadedName = ''
    if (chatFont.preset === 'upload') chatFont.preset = 'theme'
    persist()
    applyChatFont()
}

export function applyChatFont(state: ChatFontState = chatFont) {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    if (!root) return

    const family = resolveChatFontCss(state)
    if (family) {
        ensureWebFont(state.preset)
        if (state.preset === 'upload') void restoreUploadedChatFont()
        root.setAttribute('data-rp-chat-font', '1')
        root.style.setProperty('--rp-chat-font', family)
    } else {
        ensureWebFont('theme')
        root.removeAttribute('data-rp-chat-font')
        root.style.removeProperty('--rp-chat-font')
    }

    if (state.weight !== 'auto') {
        root.setAttribute('data-rp-chat-font-weight', String(state.weight))
        root.style.setProperty('--rp-chat-font-weight', String(state.weight))
    } else {
        root.removeAttribute('data-rp-chat-font-weight')
        root.style.removeProperty('--rp-chat-font-weight')
    }
}

export function setChatFontPreset(preset: ChatFontPresetId) {
    if (!VALID_PRESETS.has(preset)) return
    chatFont.preset = preset
    persist()
    applyChatFont()
}

let customNameTimer: ReturnType<typeof setTimeout> | undefined
export function setChatCustomFontName(name: string) {
    // Preserve trailing spaces while typing; sanitize unsafe CSS chars without trimming mid-edit
    const safe = typeof name === 'string'
        ? name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[;{}<>\\()/*"'`]/g, '').slice(0, 180)
        : ''
    chatFont.customName = safe
    if (chatFont.preset !== 'system') chatFont.preset = 'system'
    clearTimeout(customNameTimer)
    customNameTimer = setTimeout(() => {
        persist()
        applyChatFont()
    }, 180)
}

export function setChatFontWeight(weight: ChatFontWeight) {
    chatFont.weight = parseWeight(weight)
    persist()
    applyChatFont()
}

export function resetChatFont() {
    chatFont.preset = 'theme'
    chatFont.weight = 'auto'
    persist()
    applyChatFont()
}
