// Restarting a plugin whose fullscreen screen the back key hid
// (pluginOverlays.ts). The plugin still thinks its screen is open (S2D.VN:
// its player, which blocks the next autoplay, and the app's send button it
// lifted out of the input bar); a restart runs its unload clean-up and starts
// it fresh, like turning it off and on.
//
// A restart takes the plugin down, so it must not land while the plugin may
// be needed:
// - no live reply (the plugin may be a hook or the provider of it). One send
//   can end a generation and start the next one at once (auto-continue,
//   resend), so a single "nothing live" moment is not enough: the app must
//   stay quiet for QUIET_MS on end, checked again at every poll;
// - the plugin's own sandbox has no call or stream in flight (a translation,
//   a summary, its own request), for at most BUSY_MAX_MS;
// - and the plugin did not open its screen again meanwhile (cancel()).

export const RESTART_QUIET_MS = 2000
export const RESTART_POLL_MS = 250
export const RESTART_BUSY_MAX_MS = 30000

export type RestartDeps = {
    /** A live reply (or a send) is running in this client. */
    live: () => boolean
    /** The plugin's sandbox has calls or streams in flight. */
    busy: (pluginName: string) => boolean
    restart: (pluginName: string) => Promise<void> | void
    now?: () => number
}

export function createRestartScheduler(deps: RestartDeps) {
    const now = deps.now ?? (() => Date.now())
    const pending = new Map<string, () => void>()

    function schedule(pluginName: string) {
        if (pending.has(pluginName)) return
        const started = now()
        let quietSince: number | null = null
        let timer: ReturnType<typeof setTimeout> | null = null
        let done = false
        const stop = () => {
            done = true
            if (timer) clearTimeout(timer)
            timer = null
            if (pending.get(pluginName) === stop) pending.delete(pluginName)
        }
        const tick = () => {
            timer = null
            if (done) return
            const t = now()
            const busy = t - started < RESTART_BUSY_MAX_MS && deps.busy(pluginName)
            if (deps.live() || busy) quietSince = null
            else if (quietSince === null) quietSince = t
            if (quietSince !== null && t - quietSince >= RESTART_QUIET_MS) {
                stop()
                void Promise.resolve().then(() => deps.restart(pluginName)).catch((error) => {
                    console.error(`[RisuAI Plugin: ${pluginName}] Restart after back failed:`, error)
                })
                return
            }
            timer = setTimeout(tick, RESTART_POLL_MS)
        }
        pending.set(pluginName, stop)
        tick()
    }

    function cancel(pluginName: string) {
        pending.get(pluginName)?.()
    }

    return { schedule, cancel, pending: (pluginName: string) => pending.has(pluginName) }
}
