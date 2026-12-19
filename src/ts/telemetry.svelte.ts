// Privacy-friendly anonymous active-user telemetry (DAU/WAU/MAU + platform/version).
// - Uses a separate random per-device UUID stored in localStorage (never linked to RisuRegion votes or user accounts).
// - Server stores ONLY SHA-256(clientId), KST date (YYYY-MM-DD), platform, app version, and language code.
// - Never sends IP-linked identity, chats, characters, prompts, or settings.
// - Opt-out toggle persisted on this device; pings at most once per KST day (or on version upgrade).
import { defaultSidecar } from '../lib/Region/sidecar'
import { risupostVer } from './appVersion'
import { appShellKind } from './native/shell'
import { standaloneWeb } from './web/standalone'

const CLIENT_ID_KEY = 'risupost.telemetry.id.v1'
const LAST_PING_KEY = 'risupost.telemetry.lastPing.v1'
const OPT_OUT_KEY = 'risupost.telemetry.optOut.v1'

export type TelemetryPlatform =
    | 'android'
    | 'ios'
    | 'windows'
    | 'macos'
    | 'linux'
    | 'web'
    | 'personal-web'
    | 'region-web'

function readOptOut(): boolean {
    try {
        return localStorage.getItem(OPT_OUT_KEY) === '1'
    } catch {
        return false
    }
}

export const telemetryState = $state({
    enabled: !readOptOut(),
})

export function setTelemetryEnabled(enabled: boolean) {
    telemetryState.enabled = enabled
    try {
        if (enabled) localStorage.removeItem(OPT_OUT_KEY)
        else localStorage.setItem(OPT_OUT_KEY, '1')
    } catch { /* ignore */ }
}

export function kstDayString(nowMs = Date.now()): string {
    return new Date(nowMs + 9 * 3600_000).toISOString().slice(0, 10)
}

function getOrCreateClientId(): string | null {
    try {
        let id = localStorage.getItem(CLIENT_ID_KEY)
        if (id && id.length >= 16) return id
        const bytes = new Uint8Array(16)
        crypto.getRandomValues(bytes)
        id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
        localStorage.setItem(CLIENT_ID_KEY, id)
        return id
    } catch {
        return null
    }
}

export function detectTelemetryPlatform(override?: TelemetryPlatform): TelemetryPlatform {
    if (override) return override
    const kind = appShellKind()
    if (kind) return kind
    return standaloneWeb ? 'web' : 'personal-web'
}

export function shouldSkipTelemetry(): boolean {
    if (!telemetryState.enabled) return true
    if (typeof window === 'undefined' || typeof fetch !== 'function') return true
    if (location.protocol === 'file:') return true
    try {
        if (import.meta.env?.DEV || import.meta.env?.MODE === 'test') return true
        if ((import.meta.env as Record<string, unknown> | undefined)?.VITE_RISUPOST_TEST_HOOKS === '1') return true
    } catch { /* ignore */ }
    return false
}

export async function sendActiveUserPing(opts?: {
    platform?: TelemetryPlatform
    version?: string
    lang?: string
    endpoint?: string
    force?: boolean
}): Promise<boolean> {
    if (!opts?.force && shouldSkipTelemetry()) return false
    const clientId = getOrCreateClientId()
    if (!clientId) return false
    const platform = detectTelemetryPlatform(opts?.platform)
    const version = (opts?.version || risupostVer || '0.0.0').slice(0, 24)
    const lang = (opts?.lang || (typeof localStorage !== 'undefined' ? localStorage.getItem('risu-lang') : '') || '').slice(0, 8)
    const day = kstDayString()
    const stamp = `${day}:${platform}:${version}`

    if (!opts?.force) {
        try {
            if (localStorage.getItem(LAST_PING_KEY) === stamp) return false
        } catch { /* ignore */ }
    }

    const base = (opts?.endpoint || defaultSidecar).replace(/\/+$/, '')
    if (!base) return false
    try {
        const res = await fetch(`${base}/api/telemetry/ping`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clientId, platform, version, lang }),
            keepalive: true,
        })
        if (!res.ok) return false
        try { localStorage.setItem(LAST_PING_KEY, stamp) } catch { /* ignore */ }
        return true
    } catch {
        return false
    }
}

let scheduled = false

export function scheduleTelemetryPing(lang?: string, platform?: TelemetryPlatform) {
    if (scheduled || shouldSkipTelemetry()) return
    scheduled = true
    setTimeout(() => {
        void sendActiveUserPing({ lang, platform })
    }, 5_000)
}
