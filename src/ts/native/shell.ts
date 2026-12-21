// Talks to the native app shell around the page, when there is one:
//  - Android: the WebView's `RisuPostApp` JavaScript interface (MainActivity.kt).
//  - Desktop: the embedded server's /api/app/* routes (server/rust/crates/server/src/app_shell.rs),
//    which pass requests on to the Tauri shell.
//  - iOS (experimental, ios/): the same /api/app/* routes as Windows, plus
//    `webkit.messageHandlers.risupostIOS` for what only the page knows
//    (loaded, generating). See ios/RisuPost/WebViewController.swift.
// In a plain browser neither exists and callers keep their web behavior.
import { derived } from 'svelte/store'
import { toolsBusy } from '../postTools/activity'
import { workReporter, setReplyRenewal } from './mobileWork'
import { forageStorage } from "../globalApi.svelte"
import { language } from "src/lang"
import { alertConfirm, notifyError } from "../alert"
import { isAnyGenerating } from "../process/generationState"
import { safeSubscriber } from 'src/ts/safeSubscriber'

type AndroidBridge = {
    notify(title: string, body: string): void
    notificationPermission?(): string
    requestNotificationPermission?(): void
    takeIncomingFiles?(): string
    readIncoming?(id: string, offset: number, length: number): string
    releaseIncoming?(id: string): void
    setBusy?(busy: boolean): void
    setKeepScreenOn?(on: boolean): void
}

export type AppInfo = {
    platform: string
    dataDir: string
    defaultDataDir: string | null
    isDefault: boolean
    freeBytes: number | null
    dataBytes: number
    dataFiles: number
    canMove: boolean
    canPickFolder: boolean
    pending: { target: string, mode: 'move' | 'use-existing' } | null
    lastResult: { ok: boolean, message: string, at: number, code?: string, warning?: string } | null
}

function androidBridge(): AndroidBridge | null {
    const bridge = (globalThis as { RisuPostApp?: AndroidBridge }).RisuPostApp
    return bridge && typeof bridge.notify === 'function' ? bridge : null
}

type IOSBridge = { postMessage(message: unknown): void }

function iosBridge(): IOSBridge | null {
    const handler = (globalThis as { webkit?: { messageHandlers?: { risupostIOS?: IOSBridge } } }).webkit?.messageHandlers?.risupostIOS
    return handler && typeof handler.postMessage === 'function' ? handler : null
}

function postToIOS(message: { type: string, [key: string]: unknown }) {
    try { iosBridge()?.postMessage(message) } catch { /* the shell is gone */ }
}

function hasShellToken(): boolean {
    return typeof (globalThis as { __RISUPOST_SHELL__?: { token?: unknown } }).__RISUPOST_SHELL__?.token === 'string'
}

export function appShellKind(): 'android' | 'windows' | 'linux' | 'macos' | 'ios' | null {
    if (androidBridge()) return 'android'
    if (iosBridge() && hasShellToken()) return 'ios'
    if (hasShellToken()) {
        const platform = (globalThis as { __RISUPOST_SHELL__?: { platform?: unknown } }).__RISUPOST_SHELL__?.platform
        return platform === 'linux' || platform === 'macos' ? platform : 'windows'
    }
    return null
}

export async function appApi(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
    const run = async (forceRefresh: boolean) => {
        const headers: Record<string, string> = { 'risu-auth': await forageStorage.createAuth(forceRefresh) }
        if (path === '/api/browser-server' || path === '/api/app/phone-window' || path === '/api/app/keep-awake' || path === '/api/app/pick-backup' || path === '/api/app/desktop-prefs') {
            const shell = (globalThis as { __RISUPOST_SHELL__?: { token?: string } }).__RISUPOST_SHELL__
            headers['x-risupost-shell'] = shell?.token ?? ''
        }
        if (body !== undefined) headers['content-type'] = 'application/json'
        const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
        const data = await res.json().catch(() => ({}))
        return { ok: res.ok, status: res.status, data }
    }
    const first = await run(false)
    if ((first.status === 400 || first.status === 401) &&
        ['No auth header', 'Invalid Signature', 'Token Expired'].includes(first.data?.error)) {
        return await run(true)
    }
    return first
}

/** The shell's info, or null when this page has no app shell (404 in a plain server). */
export async function fetchAppInfo(): Promise<AppInfo | null> {
    try {
        const result = await appApi('/api/app/info')
        return result.ok ? result.data as AppInfo : null
    } catch {
        return null
    }
}

export type DesktopPrefs = {
    closeToTray: boolean
    startMinimized: boolean
    autostart: boolean
}

export async function fetchDesktopPrefs(): Promise<DesktopPrefs | null> {
    try {
        const result = await appApi('/api/app/desktop-prefs')
        return result.ok ? result.data as DesktopPrefs : null
    } catch {
        return null
    }
}

export async function saveDesktopPrefs(patch: Partial<DesktopPrefs>): Promise<{ ok: boolean, data?: DesktopPrefs, error?: string }> {
    try {
        const result = await appApi('/api/app/desktop-prefs', patch, 'PUT')
        if (result.ok) return { ok: true, data: result.data as DesktopPrefs }
        return { ok: false, error: result.data?.error || String(result.status) }
    } catch (e) {
        return { ok: false, error: String(e) }
    }
}

/**
 * Opens the desktop shell's native `.bin` file picker and returns a one-time
 * server-side token so multi-GB backups can stream directly from disk without
 * crossing WebView or loopback HTTP. Returns `null` when unavailable (web/mobile).
 */
export async function pickBackupFile(
    title?: string
): Promise<{ token: string, name: string, size: number } | { cancelled: true } | null> {
    const kind = appShellKind()
    if (kind !== 'windows' && kind !== 'linux' && kind !== 'macos') return null
    try {
        const result = await appApi('/api/app/pick-backup', { title: title ?? '' })
        if (!result.ok) return null
        if (result.data?.cancelled) return { cancelled: true }
        if (typeof result.data?.token === 'string' && result.data.token) {
            return {
                token: result.data.token,
                name: String(result.data.name || 'backup.bin'),
                size: Number(result.data.size) || 0,
            }
        }
        return null
    } catch {
        return null
    }
}

/**
 * Generation-finished notification. Returns true when the app shell handled it
 * (including deciding nothing is needed because the window is in front), and
 * false when the caller should fall back to the web notification.
 */
export async function notifyGenerationDone(title: string, body: string): Promise<boolean> {
    const kind = appShellKind()
    if (!kind) return false
    if (!document.hidden && document.hasFocus()) return true
    const text = body.replace(/\s+/g, ' ').trim().slice(0, 300)
    const android = androidBridge()
    if (android) {
        try {
            android.notify(title || 'RisuPost', text)
            return true
        } catch {
            return false
        }
    }
    try {
        const result = await appApi('/api/app/notify', { title: title || 'RisuPost', body: text })
        return result.ok
    } catch {
        return false
    }
}

export function androidNotificationPermission(): string | null {
    try { return androidBridge()?.notificationPermission?.() ?? null } catch { return null }
}

export function requestAndroidNotificationPermission() {
    try { androidBridge()?.requestNotificationPermission?.() } catch { /* not supported */ }
}

const CHUNK = 3 * 262144

function decodeBase64(text: string): Uint8Array {
    const bin = atob(text)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
}

async function confirmAndImport(name: string, readBytes: () => Promise<Uint8Array>) {
    if (!await alertConfirm(language.appShell.importConfirm(name))) return
    try {
        const { importFileByName } = await import("../characterCards")
        const ok = await importFileByName(name, await readBytes())
        if (!ok) notifyError(language.appShell.importFailed(name))
    } catch (error) {
        console.error('[AppShell] import failed', error)
        notifyError(language.appShell.importFailed(name))
    }
}

let importing: Promise<void> = Promise.resolve()

function enqueueImport(task: () => Promise<void>) {
    importing = importing.then(task, task)
}

async function drainAndroidIncoming() {
    const bridge = androidBridge()
    if (!bridge?.takeIncomingFiles || !bridge.readIncoming) return
    let files: { id: string, name: string, size: number }[] = []
    try { files = JSON.parse(bridge.takeIncomingFiles() || '[]') } catch { return }
    for (const file of files) {
        enqueueImport(() => confirmAndImport(file.name, async () => {
            const out = new Uint8Array(file.size)
            let offset = 0
            while (offset < file.size) {
                const part = decodeBase64(bridge.readIncoming!(file.id, offset, CHUNK))
                if (part.length === 0) break
                out.set(part, offset)
                offset += part.length
            }
            return offset === file.size ? out : out.subarray(0, offset)
        }).finally(() => {
            try { bridge.releaseIncoming?.(file.id) } catch { /* gone */ }
        }))
    }
}

async function pollPageEvents() {
    let failures = 0
    while (true) {
        try {
            const result = await appApi('/api/app/page-events')
            if (result.status === 404) return
            if (!result.ok) throw new Error(String(result.status))
            failures = 0
            for (const event of (result.data.events ?? []) as { type: string, name?: string, url?: string }[]) {
                if (event.type === 'open-file' && event.name && event.url) {
                    const { name, url } = event
                    enqueueImport(() => confirmAndImport(name, async () => {
                        const res = await fetch(url, { headers: { 'risu-auth': await forageStorage.createAuth() } })
                        if (!res.ok) throw new Error(`open-file ${res.status}`)
                        return new Uint8Array(await res.arrayBuffer())
                    }))
                }
            }
        } catch {
            failures++
            await new Promise((r) => setTimeout(r, Math.min(30_000, 2_000 * failures)))
        }
    }
}

export const reportMobileWork = workReporter((busy) => {
    try {
        if (androidBridge()) androidBridge()?.setBusy?.(busy)
        else if (!started || !busy) postToIOS({ type: 'busy', busy, generating: false })
    } catch { /* native view already closed */ }
})

let started = false

/** Called once the app has loaded; files opened before that wait in the shell or server. */
export function startAppShell() {
    if (started) return
    started = true
    const busyWork = derived([isAnyGenerating, toolsBusy], ([generating, tools]) => generating || tools)
    const kind = appShellKind()
    if (kind === 'android') {
        (globalThis as { __risupostIncoming?: () => void }).__risupostIncoming = () => { void drainAndroidIncoming() }
        void drainAndroidIncoming()
        // The back key: MainActivity asks window.__risupostBack first (0.7.3).
        void import('./backButton').then((m) => m.installShellBack()).catch(() => {})
        // Hidden and idle, the shell pauses this page's timers; never while generating.
        const bridge = androidBridge()
        if (bridge?.setBusy) busyWork.subscribe(busy => {
            reportMobileWork(busy)
            setReplyRenewal(busy ? () => bridge.setBusy?.(true) : undefined)
        })
    } else if (kind === 'windows' || kind === 'linux' || kind === 'macos') {
        void pollPageEvents()
    } else if (kind === 'ios') {
        // Opened files and the like come through the server, as on Windows.
        void pollPageEvents()
        // While generating, the shell asks iOS for a little background time.
        busyWork.subscribe(safeSubscriber('ios-busy', busy => {
            reportMobileWork(busy)
            if (busy) postToIOS({ type: 'busy', busy, generating: true })
            setReplyRenewal(busy ? () => postToIOS({ type: 'progress' }) : undefined)
        }))
        postToIOS({ type: 'ready' })
    }
}
