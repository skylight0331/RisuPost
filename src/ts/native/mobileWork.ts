export function mobileShell() {
    const host = globalThis as typeof globalThis & {
        RisuPostApp?: { setBusy?: (busy: boolean) => void }
        webkit?: { messageHandlers?: { risupostIOS?: { postMessage: (data: unknown) => void } } }
    }
    return !!(host.RisuPostApp?.setBusy || host.webkit?.messageHandlers?.risupostIOS)
}

// Keep the native hold across short gaps between steps and the final save.
export function workReporter(send: (busy: boolean) => void) {
    let active = false
    let timer: ReturnType<typeof setTimeout> | undefined
    return (busy: boolean) => {
        clearTimeout(timer)
        if (busy) {
            if (!active) send(true)
            active = true
        } else if (active) {
            timer = setTimeout(() => {
                active = false
                send(false)
            }, 4000)
        } else {
            send(false)
        }
    }
}

const marker = 'risupost.pluginBoot.pending'

// A killed WebView cannot run a catch/finally. Skip just one boot, preserving settings.
export async function mobilePluginBoot(load: () => Promise<void>, report: (busy: boolean) => void) {
    try {
        if (localStorage.getItem(marker)) {
            localStorage.removeItem(marker)
            return false
        }
        localStorage.setItem(marker, '1')
    } catch { /* Storage unavailable: still start plugins. */ }
    report(true)
    try {
        await load()
        return true
    } finally {
        try { localStorage.removeItem(marker) } catch { /* best effort */ }
        report(false)
    }
}

// No timer while idle. Only fresh model bytes can renew a long reply's lease.
let renew: (() => void) | undefined
let nextRenewal = 0
export function setReplyRenewal(callback?: () => void) {
    renew = callback
    nextRenewal = Date.now() + 300_000
}

export function replyProgress() {
    if (!renew || Date.now() < nextRenewal) return
    nextRenewal = Date.now() + 300_000
    if (typeof document !== 'undefined' && document.hidden) {
        try { renew() } catch { /* native view is closing */ }
    }
}
