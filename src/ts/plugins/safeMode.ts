export const SAFE_MODE_QUERY = 'safemode'
export const SAFE_MODE_SESSION_KEY = 'risupost-safe-mode'

/**
 * True when this session was started in Safe Mode (`?safemode=1` or session flag).
 * Safe Mode skips all V2/V3 plugins and disables custom CSS without altering saved settings.
 */
export function isSafeModeBoot(): boolean {
    if (typeof window === 'undefined') return false
    try {
        const params = new URLSearchParams(window.location.search)
        if (params.get(SAFE_MODE_QUERY) === '1' || params.get(SAFE_MODE_QUERY) === 'true') {
            sessionStorage.setItem(SAFE_MODE_SESSION_KEY, '1')
            return true
        }
        return sessionStorage.getItem(SAFE_MODE_SESSION_KEY) === '1'
    } catch {
        return false
    }
}

export async function enterSafeMode(): Promise<void> {
    if (typeof window === 'undefined') return
    try {
        sessionStorage.setItem(SAFE_MODE_SESSION_KEY, '1')
    } catch { /* ignore */ }
    try {
        const { suppressUnloadPrompt } = await import('src/preload')
        suppressUnloadPrompt()
    } catch { /* ignore */ }
    const url = new URL(window.location.href)
    url.searchParams.set(SAFE_MODE_QUERY, '1')
    window.location.assign(url.toString())
}

export async function exitSafeMode(): Promise<void> {
    if (typeof window === 'undefined') return
    try {
        sessionStorage.removeItem(SAFE_MODE_SESSION_KEY)
    } catch { /* ignore */ }
    try {
        const { suppressUnloadPrompt } = await import('src/preload')
        suppressUnloadPrompt()
    } catch { /* ignore */ }
    const url = new URL(window.location.href)
    url.searchParams.delete(SAFE_MODE_QUERY)
    window.location.assign(url.toString())
}
