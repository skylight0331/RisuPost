// Per-device Keep-Screen-Awake controller ("기기 상시 활성화").
// - Android: WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON via RisuPostApp.setKeepScreenOn()
// - iOS: UIApplication.shared.isIdleTimerDisabled via webkit.messageHandlers.risupostIOS
// - Desktop (Tauri): POST /api/app/keep-awake (OS-level execution state) + navigator.wakeLock
// - Web / PWA: Screen Wake Lock API (navigator.wakeLock) with visibilitychange re-acquire
import { appApi, appShellKind } from './shell'

const STORAGE_KEY = 'risupost-keep-screen-awake'

function readStored(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === '1'
    } catch {
        return false
    }
}

export const keepAwakeState = $state({
    on: readStored(),
    active: false,
})

type WakeLockSentinelLike = {
    released?: boolean
    release(): Promise<void>
    addEventListener?(type: string, listener: () => void): void
}

let sentinel: WakeLockSentinelLike | null = null
let initialized = false
let applySeq = 0

async function acquireWebWakeLock(seq: number): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return false
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false
    if (sentinel && !sentinel.released) return true
    try {
        const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } }
        const lock = await nav.wakeLock?.request('screen')
        if (!lock) return false
        if (seq !== applySeq || !keepAwakeState.on) {
            try { await lock.release() } catch { /* ignore */ }
            return false
        }
        sentinel = lock
        lock.addEventListener?.('release', () => {
            if (sentinel === lock) {
                sentinel = null
                if (!keepAwakeState.on) keepAwakeState.active = false
            }
        })
        return true
    } catch {
        return false
    }
}

async function releaseWebWakeLock(): Promise<void> {
    const current = sentinel
    sentinel = null
    if (current && !current.released) {
        try { await current.release() } catch { /* ignore */ }
    }
}

async function applyKeepAwake(on: boolean): Promise<void> {
    const seq = ++applySeq
    const kind = appShellKind()
    if (kind === 'android') {
        try {
            const bridge = (globalThis as { RisuPostApp?: { setKeepScreenOn?(enabled: boolean): void } }).RisuPostApp
            if (typeof bridge?.setKeepScreenOn === 'function') {
                bridge.setKeepScreenOn(on)
                keepAwakeState.active = on
                return
            }
        } catch {
            // Fall through to web wakeLock
        }
    }
    if (kind === 'ios') {
        try {
            const handler = (globalThis as { webkit?: { messageHandlers?: { risupostIOS?: { postMessage(msg: unknown): void } } } })
                .webkit?.messageHandlers?.risupostIOS
            if (typeof handler?.postMessage === 'function') {
                handler.postMessage({ type: 'keepAwake', on })
                keepAwakeState.active = on
                return
            }
        } catch {
            // Fall through to web wakeLock
        }
    }
    if (kind === 'windows' || kind === 'macos' || kind === 'linux') {
        let serverOk = false
        try {
            const res = await appApi('/api/app/keep-awake', { on })
            serverOk = res.ok
        } catch {
            // Fall back to WebView Screen Wake Lock API below
        }
        if (seq !== applySeq) return
        if (on) {
            const webOk = await acquireWebWakeLock(seq)
            if (seq === applySeq) keepAwakeState.active = serverOk || webOk
        } else {
            await releaseWebWakeLock()
            if (seq === applySeq) keepAwakeState.active = false
        }
        return
    }
    if (on) {
        const webOk = await acquireWebWakeLock(seq)
        if (seq === applySeq) keepAwakeState.active = webOk
    } else {
        await releaseWebWakeLock()
        if (seq === applySeq) keepAwakeState.active = false
    }
}

export function setKeepAwake(on: boolean) {
    keepAwakeState.on = on
    try {
        localStorage.setItem(STORAGE_KEY, on ? '1' : '0')
    } catch { /* session only */ }
    void applyKeepAwake(on)
}

export function initKeepAwake() {
    if (initialized) return
    initialized = true
    if (keepAwakeState.on) {
        void applyKeepAwake(true)
    }
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
            if (!keepAwakeState.on) return
            if (document.visibilityState === 'visible') {
                void applyKeepAwake(true)
            }
        })
    }
    if (typeof window !== 'undefined') {
        window.addEventListener('pagehide', () => {
            void releaseWebWakeLock()
        })
    }
}
