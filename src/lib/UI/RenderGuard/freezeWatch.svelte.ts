// Safety net for a frozen root (renderGuard.ts has the cause): even when a
// boundary did not catch an error, the user can get out without restarting
// the app.
//
// Every few seconds a $state counter is bumped. Roots that matter read it:
// the App root draws it into a hidden element (FreezeProbe.svelte, a render
// effect) and the save tracking root notes it from an $effect
// (globalApi.svelte.ts). A Svelte update runs in a microtask, so by the next
// tick each reader should show the value bumped on the previous one. A reader
// left behind on several ticks in a row is a frozen root: a notice made of
// plain DOM (not Svelte, which is what stopped) offers a reload.
//
// No judgement while the page is hidden, or when a tick came much later than
// planned (timers throttled, device asleep, the main thread busy): the
// misses start over.

import { writable, type Writable } from 'svelte/store'
import { language } from 'src/lang'
import { addLog } from 'src/ts/log'
import { recentErrors, watchUncaughtErrors } from './renderGuard'

export const FREEZE_LOG_SOURCE = 'ui-freeze'
export const FREEZE_TICK_MS = 4000
/** Ticks in a row a reader may lag before it counts as frozen. */
export const FREEZE_MISSES = 3
/** Tick spacing for the check right after an uncaught error. */
const QUICK_TICK_MS = 500

export const freezeProbe = $state({ n: 0 })

const notedValues = new Map<string, number>()

/** For roots without DOM: note the probe value from an $effect that reads freezeProbe.n. */
export function noteFreezeProbe(name: string, value: number) {
    notedValues.set(name, value)
}

export type FreezeReader = { name: string, read: () => number | null }

/**
 * The svelte/store side: a store set on every tick and a subscriber noting
 * what it got. svelte/store runs all subscribers from one module-wide queue;
 * if that queue stops (5.56.8 unpatched: one subscriber that threw, see
 * patches/svelte@5.56.8.patch), $store UI and every .subscribe callback stop
 * while the rune roots above go on. This reader then lags like a frozen root.
 */
export function createStoreProbe(store: Writable<number> = writable(0)) {
    let seen: number | null = null
    const unsubscribe = store.subscribe((value) => { seen = value })
    return {
        reader: { name: 'store', read: () => seen } as FreezeReader,
        bump(n: number) {
            // A throw from the queue is someone else's subscriber: the patch
            // throws it on after notifying everyone, including ours.
            try { store.set(n) } catch { /* judged by what our subscriber saw */ }
        },
        unsubscribe,
    }
}

export interface FreezeJudgeOptions {
    readers: FreezeReader[]
    bump: () => number
    visible: () => boolean
    now: () => number
    onFrozen: (name: string) => void
    tickMs?: number
    misses?: number
}

/** The judging part, with its clock and probe passed in (tests drive it tick by tick). */
export function createFreezeJudge(opts: FreezeJudgeOptions) {
    const tickMs = opts.tickMs ?? FREEZE_TICK_MS
    const limit = opts.misses ?? FREEZE_MISSES
    let pending: number | null = null
    let pendingAt = 0
    let fired = false
    const misses = new Map<string, number>()

    function startOver() {
        pending = null
        misses.clear()
    }

    return {
        tick() {
            if (fired) return
            if (!opts.visible()) { startOver(); return }
            const now = opts.now()
            if (pending !== null) {
                if (now - pendingAt > tickMs * 3) {
                    startOver()
                } else {
                    for (const reader of opts.readers) {
                        const value = reader.read()
                        // Not mounted / not started yet: nothing to judge.
                        if (value === null) { misses.delete(reader.name); continue }
                        const count = value === pending ? 0 : (misses.get(reader.name) ?? 0) + 1
                        misses.set(reader.name, count)
                        if (count >= limit) {
                            fired = true
                            opts.onFrozen(reader.name)
                            return
                        }
                    }
                }
            }
            pending = opts.bump()
            pendingAt = now
        },
        /** After the user closed the notice: judge again from scratch. */
        rearm() {
            fired = false
            startOver()
        },
        get fired() { return fired },
    }
}

// ─── Reloading: save first, say what may be lost ───────────────────────────

/** How long "Saving…" waits before the user may choose to reload anyway. */
export const FREEZE_SAVE_WAIT_MS = 20_000

export type ReloadFlowState =
    /** The notice as first shown: close or reload. */
    | 'ask'
    /** Reload pressed: saving everything first. */
    | 'saving'
    /** The save has not answered within the wait: keep waiting, or reload anyway. */
    | 'slow'
    /** The save failed: try again, or reload anyway. */
    | 'failed'
    | 'reloading'

export interface ReloadFlowDeps {
    /** Saves everything; true only when it is all saved. */
    save: () => Promise<boolean>
    suppressUnloadPrompt: () => void
    reload: () => void
    onState: (state: ReloadFlowState) => void
    waitMs?: number
}

/**
 * What the reload button does. The leave-page question is turned off only
 * after a save that answered "all saved"; any other way out (the save failed,
 * or the user stopped waiting) is a choice the user makes after being told
 * that unsaved changes may be lost, and the browser may still ask.
 */
export function createReloadFlow(deps: ReloadFlowDeps) {
    const waitMs = deps.waitMs ?? FREEZE_SAVE_WAIT_MS
    let state: ReloadFlowState = 'ask'
    let run: Promise<boolean> | null = null
    let waitTimer: ReturnType<typeof setTimeout> | null = null

    const set = (next: ReloadFlowState) => {
        state = next
        try { deps.onState(next) } catch { /* the notice must not break the flow */ }
    }
    const clearWait = () => { if (waitTimer !== null) clearTimeout(waitTimer); waitTimer = null }
    const armWait = () => {
        clearWait()
        waitTimer = setTimeout(() => { waitTimer = null; if (state === 'saving') set('slow') }, waitMs)
    }
    const reloadNow = (saved: boolean) => {
        clearWait()
        set('reloading')
        if (saved) {
            try { deps.suppressUnloadPrompt() } catch { /* the browser asks then */ }
        }
        deps.reload()
    }
    const startSave = () => {
        set('saving')
        let mine: Promise<boolean>
        try { mine = deps.save().then((ok) => ok === true, () => false) } catch { mine = Promise.resolve(false) }
        run = mine
        armWait()
        void mine.then((ok) => {
            if (run !== mine) return
            run = null
            clearWait()
            if (state === 'reloading') return
            // Still waiting, or stopped waiting but not reloaded yet: the user asked to reload.
            if (ok) reloadNow(true)
            else set('failed')
        })
    }

    return {
        get state() { return state },
        reload() { if (state === 'ask') startSave() },
        keepWaiting() { if (state === 'slow') { set('saving'); armWait() } },
        retrySave() { if (state === 'failed') startSave() },
        reloadAnyway() { if (state === 'slow' || state === 'failed') reloadNow(false) },
    }
}

/** A reply streaming in this tab (a server-side job is picked up again after a reload). */
async function liveGenerationRunning(): Promise<boolean> {
    try {
        const { generationStates } = await import('src/ts/process/generationState')
        const { get } = await import('svelte/store')
        for (const entry of get(generationStates).values()) if (entry.kind === 'live') return true
    } catch { /* unknown: say nothing */ }
    return false
}

async function saveEverything(): Promise<boolean> {
    // flushSavesFull marks everything first: the edit tracking may be the
    // root that froze, and plain flushSaves would answer "nothing to save".
    const { flushSavesFull } = await import('src/ts/globalApi.svelte')
    return flushSavesFull()
}

async function suppressUnloadPromptNow() {
    const { suppressUnloadPrompt } = await import('src/preload')
    suppressUnloadPrompt()
}

// ─── The notice (plain DOM) ────────────────────────────────────────────────

const NOTICE_ID = 'risupost-freeze-notice'

function showNotice(onDismiss: () => void) {
    if (document.getElementById(NOTICE_ID)) return
    const t = language.renderGuard
    const box = document.createElement('div')
    box.id = NOTICE_ID
    box.setAttribute('role', 'alertdialog')
    box.setAttribute('aria-live', 'assertive')
    box.style.cssText = [
        'position:fixed', 'left:50%', 'bottom:max(16px, env(safe-area-inset-bottom, 0px))', 'transform:translateX(-50%)',
        'z-index:2147483647', 'max-width:min(92vw, 420px)', 'box-sizing:border-box',
        'padding:12px 14px', 'border-radius:10px', 'border:1px solid rgba(255,255,255,0.18)',
        'background:#1f2330', 'color:#f3f4f6', 'box-shadow:0 8px 28px rgba(0,0,0,0.45)',
        'font:14px/1.45 system-ui, sans-serif', 'pointer-events:auto',
    ].join(';')
    const last = recentErrors().at(-1)
    const title = document.createElement('div')
    title.style.cssText = 'font-weight:600;margin-bottom:4px'
    title.textContent = t.frozenTitle
    const detail = document.createElement('div')
    detail.style.cssText = 'opacity:0.85;margin-bottom:6px'
    const warning = document.createElement('div')
    warning.style.cssText = 'color:#fbbf24;margin-bottom:6px'
    warning.hidden = true
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:4px'
    const button = (label: string, primary: boolean, onClick: () => void) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.textContent = label
        b.style.cssText = `padding:6px 12px;border-radius:8px;border:1px solid ${primary ? '#6366f1' : 'rgba(255,255,255,0.25)'};`
            + `background:${primary ? '#6366f1' : 'transparent'};color:#fff;cursor:pointer;font:inherit`
        b.addEventListener('click', (ev) => { ev.stopPropagation(); onClick() })
        return b
    }

    let generating = false
    // The save answering "all saved" is awaited before the reload; the
    // suppress import is quick (preload is already loaded) and is started
    // in the same task as the reload, so it can still land first.
    let suppress: Promise<void> = Promise.resolve()
    const flow = createReloadFlow({
        save: saveEverything,
        suppressUnloadPrompt: () => { suppress = suppressUnloadPromptNow().catch(() => {}) },
        reload: () => { void suppress.finally(() => location.reload()) },
        onState: (state) => render(state),
    })
    const close = () => { box.remove(); onDismiss() }
    const openSafeMode = () => {
        try { sessionStorage.setItem('risupost-safe-mode', '1') } catch { /* ignore */ }
        const u = new URL(location.href)
        u.searchParams.set('safemode', '1')
        location.assign(u.toString())
    }
    const buttons: Record<ReloadFlowState, HTMLButtonElement[]> = {
        ask: [
            button(t.frozenDismiss, false, close),
            button('안전모드로 재시작', false, openSafeMode),
            button(t.frozenReload, true, () => flow.reload()),
        ],
        saving: [],
        slow: [button(t.frozenReloadAnyway, false, () => flow.reloadAnyway()), button(t.frozenKeepWaiting, true, () => flow.keepWaiting())],
        failed: [button(t.frozenReloadAnyway, false, () => flow.reloadAnyway()), button(t.frozenRetrySave, true, () => flow.retrySave())],
        reloading: [],
    }
    const texts: Record<ReloadFlowState, string> = {
        ask: t.frozenDetail,
        saving: t.frozenSaving,
        slow: t.frozenSaveSlow,
        failed: t.frozenSaveFailed,
        reloading: t.frozenSaving,
    }
    function render(state: ReloadFlowState) {
        box.dataset.state = state
        detail.textContent = texts[state]
        warning.textContent = t.frozenGenerating
        warning.hidden = !generating || state === 'reloading'
        row.replaceChildren(...buttons[state])
    }

    render('ask')
    box.append(title, detail, warning)
    if (last) {
        // What broke it, for a bug report (the full stack is in the system logs).
        const cause = document.createElement('div')
        cause.style.cssText = 'font:12px/1.4 ui-monospace, monospace;opacity:0.7;margin-bottom:6px;word-break:break-word;max-height:4.2em;overflow:hidden'
        cause.textContent = last.message
        box.append(cause)
    }
    box.append(row)
    document.body.appendChild(box)
    void liveGenerationRunning().then((running) => { generating = running; render(flow.state) })
}

let started = false

/** Called once from the App root (FreezeProbe.svelte). */
export function startFreezeWatch(appProbe: () => HTMLElement | null) {
    if (started || typeof window === 'undefined') return
    started = true
    // An uncaught error is what freezes a root: check right away instead of
    // on the next slow ticks (alertError's dialog cannot be drawn by a frozen
    // App root, so this notice is the only thing the user would see).
    let quick: ReturnType<typeof setInterval> | null = null
    watchUncaughtErrors(() => {
        if (quick !== null || judge.fired) return
        let left = FREEZE_MISSES + 2
        quick = setInterval(() => {
            judge.tick()
            if (--left <= 0 || judge.fired) { clearInterval(quick!); quick = null }
        }, QUICK_TICK_MS)
    })
    const readDom = () => {
        const el = appProbe()
        if (!el || !el.isConnected) return null
        const v = Number(el.dataset.freezeProbe)
        return Number.isFinite(v) ? v : null
    }
    const storeProbe = createStoreProbe()
    const judge = createFreezeJudge({
        readers: [
            { name: 'app', read: readDom },
            { name: 'save', read: () => notedValues.get('save') ?? null },
            storeProbe.reader,
        ],
        bump: () => {
            const n = ++freezeProbe.n
            storeProbe.bump(n)
            return n
        },
        visible: () => document.visibilityState === 'visible',
        now: () => Date.now(),
        onFrozen: (name) => {
            try {
                addLog({
                    level: 'error',
                    message: `Screen updates stopped (${name} root)`,
                    description: JSON.stringify(recentErrors().map(e => ({ at: new Date(e.at).toISOString(), where: e.where, message: e.message, stack: e.stack })), null, 1),
                    source: FREEZE_LOG_SOURCE,
                })
            } catch { /* never break the notice */ }
            // Closed (a false alarm, or the user wants to save something first):
            // judge again after a minute, not at once.
            showNotice(() => { setTimeout(() => judge.rearm(), 60_000) })
        },
    })
    let timer: ReturnType<typeof setInterval> | null = null
    const startTimer = () => {
        if (timer) return
        timer = setInterval(() => judge.tick(), FREEZE_TICK_MS)
    }
    const stopTimer = () => {
        if (!timer) return
        clearInterval(timer)
        timer = null
    }
    if (document.visibilityState === 'visible') startTimer()
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') startTimer()
        else stopTimer()
    })
}
