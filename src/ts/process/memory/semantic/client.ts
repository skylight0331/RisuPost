import { writable } from 'svelte/store'
import { hash64 } from '../../../storage/chatFingerprint'
import type { Chat } from '../../../storage/databaseTypes'
import { canUseMeaning, modelBytes } from './modelFiles'
import { clearIndex, clearModelFiles } from './storage'
import type { Job, Reply, WorkerResult } from './protocol'
import { maxDocumentsPerBatch, broadClues, strongClues, type SemanticResult, type SemanticSearch } from './documents'

export type MeaningMode = 'off' | 'preview' | 'careful' | 'wide'
type State = 'off' | 'download' | 'load' | 'scan' | 'index' | 'ready' | 'error' | 'paused'
type Status = {
    room: string, state: State, mode: MeaningMode, done: number, total: number,
    passages: number, skipped: number, sampled: number, error?: string
}
const initial = (room: string, mode: MeaningMode): Status => ({
    room, mode, state: 'off', done: 0, total: 0, passages: 0, skipped: 0, sampled: 0,
})
const storageKey = 'risupost.postmemory.meaning.v1'
export const meaningRoom = (chat: Pick<Chat,'id'>) => chat?.id ? hash64(chat.id) : ''
export const meaningStatus = writable<Status>(initial('', 'off'))

function prefs(): Record<string, MeaningMode> {
    try {
        const data = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
        if (data && typeof data === 'object' && !Array.isArray(data)) return data
    } catch { /* Private mode may deny storage. */ }
    return {}
}

export function meaningMode(chat: Pick<Chat,'id'>): MeaningMode {
    if (!chat?.id) return 'off'
    const value = prefs()[meaningRoom(chat)]
    return value === 'preview' || value === 'careful' || value === 'wide' ? value : 'off'
}

function setMode(room: string, mode: MeaningMode) {
    if (!room) throw Error('missing')
    const options = prefs()
    if (mode === 'off') delete options[room]
    else options[room] = mode
    localStorage.setItem(storageKey, JSON.stringify(options))
}

type Pending = { resolve: (reply: Reply) => void, reject: (error: Error) => void, timer: ReturnType<typeof setTimeout> }
let session: LocalSearch | undefined
let release: ReturnType<typeof setTimeout>

// A phone can kill the tab while the model is opening without delivering
// an error to the worker. On session restore don't loop through another
// automatic startup. Keep the index and preferences, and allow a manual
// retry in the panel. No room, user or chat information is recorded.
const openingKey = storageKey + '.opening'
function opening(value: boolean) {
    try {
        if (value) sessionStorage.setItem(openingKey, '1')
        else sessionStorage.removeItem(openingKey)
    } catch { /* Session storage may be unavailable. */ }
}
function interrupted() {
    try { return !session && sessionStorage.getItem(openingKey) === '1' }
    catch { return false }
}

// Only one model. An idle worker can be reused across rooms, but its
// corpus, references and all live requests belong to a single room.
class LocalSearch {
    status: Status
    worker: Worker
    seq = 0
    pending = new Map<number, Pending>()
    refs: Reply['entries'] = []
    busy = false
    usable = false
    stopped = false
    private readonly leavePage = () => this.stop()

    constructor(room: string, mode: MeaningMode) {
        this.status = initial(room, mode)
        this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
        // A navigation can keep the old document alive in the back/forward
        // cache. Release the model there as well as on room changes.
        globalThis.addEventListener?.('pagehide', this.leavePage, { once: true })
        this.worker.onerror = () => this.stop('engine')
        this.worker.onmessageerror = () => this.stop('engine')
        this.worker.onmessage = (event: MessageEvent<WorkerResult>) => {
            const data = event.data
            const item = this.pending.get(data.seq)
            if (!item || this.stopped) return
            if ('progress' in data) {
                this.update({ state: data.progress < modelBytes ? 'download' : 'load', done: data.progress, total: modelBytes })
                return
            }
            this.pending.delete(data.seq)
            clearTimeout(item.timer)
            if ('error' in data) item.reject(Error(data.error))
            else item.resolve(data.reply)
        }
    }

    rebind(room: string, mode: MeaningMode) {
        if (this.stopped || this.busy || this.pending.size || !this.usable) {
            this.stop()
            return
        }
        this.refs = []
        this.usable = false
        this.status = initial(room, mode)
    }

    request(job: Job, timeout: number) {
        return new Promise<Reply>((resolve, reject) => {
            if (this.stopped) return reject(Error('closed'))
            const seq = ++this.seq
            const timer = setTimeout(() => {
                this.pending.delete(seq)
                reject(Error('timeout'))
            }, timeout)
            this.pending.set(seq, { resolve, reject, timer })
            try { this.worker.postMessage({ seq, job }) }
            catch (e) { clearTimeout(timer); this.pending.delete(seq); reject(e) }
        })
    }

    update(value: Partial<Status>) {
        if (this.stopped || this !== session) return
        this.status = { ...this.status, ...value }
        meaningStatus.set(this.status)
    }

    stop(error?: string) {
        if (this.stopped) return
        this.update({ state: error ? 'error' : 'paused', error })
        this.stopped = true
        globalThis.removeEventListener?.('pagehide', this.leavePage)
        this.worker.terminate()
        for (const req of this.pending.values()) {
            clearTimeout(req.timer)
            req.reject(Error('closed'))
        }
        this.pending.clear()
        if (this === session) {
            if (error !== 'engine' && error !== 'timeout') opening(false)
            session = undefined
        }
    }

    async sync(chat: Chat, install: boolean) {
        if (this.busy || this.stopped) return
        this.busy = true
        const live = () => session === this && !this.stopped && meaningRoom(chat) === this.status.room
        try {
            if (!this.usable) {
                this.update({ state: install ? 'download' : 'load', total: modelBytes })
                opening(true)
                const res = await this.request({ type: 'open', room: this.status.room, install }, install ? 600_000 : 60_000)
                if (!live()) return
                opening(false)
                this.refs = res.entries
                this.usable = true
                if (install || meaningMode(chat) !== this.status.mode) setMode(this.status.room, this.status.mode)
                this.update({ passages: res.passages })
            }
            this.update({ state: 'scan', done: 0, total: 0 })
            const { planIndex } = await import('./indexPlan')
            if (!live()) return
            const plan = await planIndex(chat, this.refs, live)
            if (!plan || !live()) return
            const total = plan.unchanged + plan.inputs.length
            const removed = new Set(plan.remove)
            if (removed.size) {
                const res = await this.request({ type: 'drop', keys: plan.remove }, 30_000)
                if (!live()) return
                this.refs = this.refs.filter(([key]) => !removed.has(key))
                this.update({ passages: res.passages })
            }
            this.update({ state: 'index', done: plan.unchanged, total, skipped: plan.skipped, sampled: plan.sampled })
            for (let i = 0; i < plan.inputs.length;) {
                if (!live()) return
                const start = i
                let chars = 0
                do { chars += plan.inputs[i++].text.length }
                while (i < plan.inputs.length && i - start < maxDocumentsPerBatch && chars < 4000)
                const batch = plan.inputs.slice(start, i)
                const res = await this.request({ type: 'add', batch }, 120_000)
                if (!live()) return
                for (const input of batch) this.refs.push([input.key, input.stamp, input.parts])
                this.update({ done: res.count, passages: res.passages })
            }
            this.update({ state: 'ready' })
        } catch (err) {
            if (live()) this.stop(err instanceof Error ? err.message : 'engine')
        } finally { this.busy = false }
    }

    async query(text: string, preview: boolean): Promise<SemanticResult> {
        if (!this.usable) return { state: 'unavailable', hits: [] }
        try {
            const res = await this.request({ type: 'query', text }, preview ? 15_000 : 350)
            const hits = res.hits ?? []
            const scope = preview ? 'preview' : this.status.mode === 'careful' ? 'careful' : 'wide'
            return { state: this.busy ? 'building' : 'ready', scope,
                hits: preview ? hits : scope === 'careful' ? strongClues(hits) : broadClues(hits) }
        } catch (err) {
            return { state: err instanceof Error && err.message === 'timeout' ? 'timeout' : 'unavailable', hits: [] }
        }
    }
}

export async function buildMeaning(chat: Chat, mode: MeaningMode, install = false) {
    const room = meaningRoom(chat)
    if (!room || mode === 'off') return
    try {
        if (!canUseMeaning()) throw Error('unsupported')
        clearTimeout(release)
        if (session && (session.status.room !== room || install)) session.rebind(room, mode)
        const local = session ??= new LocalSearch(room, mode)
        if (local.status.mode !== mode) {
            setMode(room, mode)
            local.update({ mode })
        }
        await local.sync(chat, install)
    } catch (e) {
        session?.stop()
        meaningStatus.set({ ...initial(room, mode), state: 'error', error: e instanceof Error ? e.message : 'engine' })
    }
}

export function pauseMeaning(chat: Chat) {
    const room = meaningRoom(chat)
    if (session?.status.room === room) session.stop()
    setMode(room, 'off')
    meaningStatus.set({ ...initial(room, 'off'), state: 'paused' })
}

export async function deleteMeaning(chat?: Chat) {
    if (chat) {
        const room = meaningRoom(chat)
        if (!room) return
        pauseMeaning(chat)
        await clearIndex(room)
    } else {
        session?.stop()
        opening(false)
        localStorage.removeItem(storageKey)
        await clearIndex()
        await clearModelFiles()
    }
    meaningStatus.set(initial('', 'off'))
}

/** A request never starts a download or a full build. A cold or interrupted
 * worker falls through to the normal local search, without delaying a send. */
export function semanticFor(chat: Chat, preview = false): SemanticSearch | undefined {
    const mode = meaningMode(chat)
    if (mode === 'off' || (mode === 'preview' && !preview)) return
    const room = meaningRoom(chat)
    return async text => {
        const here = session
        if (!here || here.status.room !== room) return { state: 'unavailable', hits: [] }
        const result = await here.query(text, preview)
        if (here !== session || here.status.room !== room || mode !== meaningMode(chat)) return { state: 'unavailable', hits: [] }
        return result
    }
}

// Keep all new work off the navigation and send paths. A room has to be
// explicitly enabled on this device first. Closing it releases its worker.
export function enterMeaning(chat: Chat) {
    const room = meaningRoom(chat)
    if (!room) return
    // Returning to the chat alone doesn't reopen the optional preview.
    if (session?.status.room === room && session.status.mode !== 'preview') clearTimeout(release)
    return () => {
        if (session?.status.room !== room) return
        // Don't keep indexing an abandoned conversation. Keep a warm idle
        // engine briefly for the next room, avoiding two WASM allocations.
        if (session.busy || session.pending.size) { session.stop(); return }
        clearTimeout(release)
        release = setTimeout(() => {
            if (session?.status.room === room) session.stop()
        }, 20_000)
    }
}

// Preview-only mode must not allocate a model every time a room opens.
// The panel owns its warm-up. Its cleanup leaves the preference and index
// intact. An idle worker stays reusable briefly when switching views.
export function enterMeaningPreview(chat: Chat) {
    const room = meaningRoom(chat)
    if (!room) return
    if (session?.status.room === room) clearTimeout(release)
    const mode = meaningMode(chat)
    if (mode !== 'off' && interrupted()) {
        meaningStatus.set({ ...initial(room, mode), state: 'error', error: 'interrupted' })
    } else if (mode === 'preview') void buildMeaning(chat, 'preview')
    return () => {
        if (session?.status.room !== room || session.status.mode !== 'preview') return
        clearTimeout(release)
        const releasePreview = () => {
            if (session?.status.room !== room || session.status.mode !== 'preview') return
            if (session.busy || session.pending.size) release = setTimeout(releasePreview, 5000)
            else session.stop()
        }
        release = setTimeout(releasePreview, 20_000)
    }
}

function chatMode(chat: Chat) {
    const mode = meaningMode(chat)
    return mode === 'careful' || mode === 'wide' ? mode : undefined
}

export function scheduleMeaning(chat: Chat) {
    if (!chatMode(chat)) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const run = async () => {
        if (!active) return
        const mode = chatMode(chat)
        if (!mode || interrupted()) return
        if (chat.isStreaming || document.hidden || session?.busy) {
            timer = setTimeout(run, 2500)
            return
        }
        await buildMeaning(chat, mode)
    }
    // Leave the first render, recovery and previous tab's teardown a
    // little headroom. Regular incremental updates use the shorter delay.
    const delay = session ? 1500 : Math.max(1500, 4000 - performance.now())
    timer = setTimeout(run, delay)
    return () => { active = false; clearTimeout(timer) }
}
