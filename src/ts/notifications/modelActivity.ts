import { writable } from 'svelte/store'
import type { RequestStatusEntry } from '../status/requestStatus'
import { isFinished, type GenerationRecord } from './generationSummary'
import type { UpstreamCounts } from './upstreamReply'
import { ReplyCounter } from './replyCounter'

const labels = {
    vn: ['비주얼노벨 연출', 'VN direction'],
    beats: ['만화 각색', 'Comic adaptation'],
    board: ['만화 콘티', 'Storyboard'],
    artPlan: ['만화 작화 지시', 'Comic art direction'],
    illustration: ['삽화', 'Illustration'],
    comic: ['만화 그리기', 'Draw comic'],
    recap: ['지난 이야기', 'Recap'],
    critique: ['지난 이야기 검토', 'Review recap'],
    rewrite: ['지난 이야기 다듬기', 'Revise recap'],
    wiki: ['세계관 위키', 'World wiki'],
    repair: ['답변 교정', 'Reply review'],
    model: ['모델 요청', 'Model request'],
    submodel: ['보조 모델', 'Auxiliary model'],
    translate: ['번역', 'Translation'],
    emotion: ['감정 분석', 'Expression'],
    memory: ['장기기억', 'Memory'],
    plugin: ['플러그인', 'Plugin'],
    module: ['모듈', 'Module'],
    suggestion: ['답장 제안', 'Suggestions'],
    test: ['모델 시험', 'Test model'],
    tts: ['음성 읽기', 'Read aloud'],
    script: ['스크립트', 'Script'],
    tools: ['도구', 'Tools']
} as const
export type ActivityKind = keyof typeof labels
export type ActivityInfo = { kind: ActivityKind; source?: string }
type Settings = { enabled: boolean; ko: boolean; done: boolean; failed: boolean }
let readSettings: (() => Settings) | undefined
let serial = 0
let interval: ReturnType<typeof setInterval> | undefined
type End = 'done' | 'aborted' | 'failed'
type Active = {
    rec: GenerationRecord
    ctrl: AbortController
    detach: () => void
    hidden?: boolean
    held?: boolean
    expire?: number
    changed: number
    count?: ReplyCounter
    dirty?: boolean
    endpoint?: string
}
const active = new Map<string, Active>()
export const activityCards = writable<GenerationRecord[]>([])
const TICK = 150
const MAX_WAIT = 20 * 60_000

// Registration belongs to the app surface. No requests, global timers or
// state reads are introduced in a headless worker or an unmounted client.
export function installActivityCards(settings: () => Settings) {
    readSettings = settings
    return () => {
        if (readSettings !== settings) return
        readSettings = undefined
        if (interval) clearInterval(interval)
        interval = undefined
        for (const item of active.values()) if (isFinished(item.rec.phase)) item.detach()
        active.clear()
        activityCards.set([])
    }
}
function publish() {
    try {
        const next: GenerationRecord[] = []
        for (const item of active.values()) {
            if (!item.hidden) next.push({ ...item.rec })
            item.dirty = false
        }
        activityCards.set(next)
    } catch {
        /* A subscriber must not interrupt a generation. */
    }
}
// A three-step task should occupy a single slot as it goes from
// planning to drawing. Leave room for real answers and active requests.
export function visibleCards(replies: GenerationRecord[], tools: GenerationRecord[], limit: number) {
    if (!tools.length) return replies.slice(-limit)
    const ongoing = [...replies, ...tools].filter((r) => !isFinished(r.phase))
    const finished = replies.filter((r) => isFinished(r.phase))
    const latest = tools.filter((r) => isFinished(r.phase)).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
    if (!ongoing.length && latest.length) finished.push(latest[0])
    return [
        ...ongoing.sort((a, b) => b.startedAt - a.startedAt),
        ...finished.sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
    ].slice(0, limit)
}
function tick() {
    const now = Date.now()
    let changed = false
    for (const [id, item] of active) {
        if (item.expire !== undefined) {
            if ((!item.held || item.rec.phase === 'aborted' || now > item.expire + 60000) && now >= item.expire) {
                active.delete(id)
                changed = true
            }
            continue
        }
        const elapsed = now - item.changed
        if (elapsed > MAX_WAIT) {
            // Do not cancel a slow, legitimate model call. Release abandoned
            // UI bookkeeping even if the caller never consumes a stream.
            active.delete(id)
            item.count = undefined
            changed = true
            continue
        }
        if (elapsed > 180_000 && item.rec.phase !== 'silent') {
            item.rec.phase = 'silent'
            changed = true
        } else if (elapsed > 3000 && item.rec.phase === 'responding') {
            item.rec.phase = 'stalled'
            changed = true
        }
        if (item.dirty) changed = true
    }
    if (changed) publish()
    if (!active.size && interval) {
        clearInterval(interval)
        interval = undefined
    }
}
function safeLabel(name: unknown) {
    if (!name || typeof name !== 'string') return ''
    // Labels come only from the preset/provider registry. Raw request,
    // response, URL, headers and provider errors are never card fields.
    return /(?:https?:\/\/|[?&](?:key|token|api_key)=|bearer\s|sk-[\w-]{12})/i.test(name)
        ? ''
        : name
              .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
              .trim()
              .slice(0, 96)
}
export function activityAction(id: string, action: 'stop' | 'dismiss' | 'hold' | 'release') {
    const item = active.get(id)
    if (!item) return
    if (action === 'stop') {
        if (!isFinished(item.rec.phase)) item.ctrl.abort()
    } else if (action === 'dismiss') {
        if (isFinished(item.rec.phase)) active.delete(id)
        else {
            item.hidden = true
            item.held = false
        }
        publish()
    } else item.held = action === 'hold'
}
export function presetProgress(status: RequestStatusEntry) {
    const item = active.get(status.activityId)
    if (!item || isFinished(item.rec.phase) || status.id !== item.endpoint) return
    const rec = item.rec
    if (
        status.phase === 'responding' ||
        status.phase === 'thinking' ||
        status.phase === 'retrying' ||
        status.phase === 'stalled'
    )
        rec.phase = status.phase
    if (status.responseTokens > 0) {
        rec.outputTokens = status.responseTokens
        rec.outputEstimated = !status.endedAt
    }
    if (status.thinkingTokens > 0) rec.thinkingTokens = status.thinkingTokens
    if (status.tokPerSec > 0) rec.liveTokPerSec = status.tokPerSec
    if (status.retryAttempt) rec.retryAttempt = status.retryAttempt
    item.changed = Math.max(item.changed, status.lastChunkAt)
    item.dirty = true
}
export type ModelActivity = {
    id: string
    signal: AbortSignal
    model: (name: string, endpoint?: string) => void
    attempt: () => void
    bytes: (size: number) => void
    stats: (counts: UpstreamCounts) => void
    text: (reply: string) => void
    end: (result: End) => void
}
export function beginActivity(info: ActivityInfo, signal?: AbortSignal): ModelActivity | undefined {
    try {
        const prefs = readSettings?.()
        if (!prefs?.enabled || signal?.aborted) return
        const ctrl = new AbortController()
        const id = 'activity-' + ++serial
        const kind = Object.hasOwn(labels, info.kind) ? info.kind : 'model'
        const name = [labels[kind][prefs.ko ? 0 : 1], safeLabel(info.source)].filter(Boolean).join(' · ')
        const now = Date.now()
        const rec: GenerationRecord = {
            id,
            activity: kind,
            chatKey: '',
            charName: name,
            model: '',
            startedAt: now,
            phase: 'waiting',
            receivedChars: 0
        }
        let done = false
        const abort = () => ctrl.abort(signal?.reason)
        const cancel = () => end('aborted')
        const item: Active = {
            rec,
            ctrl,
            changed: now,
            detach: () => {
                signal?.removeEventListener('abort', abort)
                ctrl.signal.removeEventListener('abort', cancel)
            }
        }
        function end(outcome: End) {
            if (done) return
            done = true
            item.detach()
            item.count = undefined
            if (!active.has(id)) return
            rec.phase = ctrl.signal.aborted ? 'aborted' : outcome
            rec.endedAt = Date.now()
            item.expire = rec.endedAt + (rec.phase === 'failed' ? 5500 : rec.phase === 'aborted' ? 1100 : 2300)
            const settings = readSettings?.()
            if (
                item.hidden ||
                !settings?.enabled ||
                (rec.phase === 'failed' && !settings.failed) ||
                (rec.phase === 'done' && !settings.done)
            )
                active.delete(id)
            publish()
        }
        signal?.addEventListener('abort', abort, { once: true })
        ctrl.signal.addEventListener('abort', cancel, { once: true })
        active.set(id, item)
        if (!interval) interval = setInterval(tick, TICK)
        publish()
        return {
            id,
            signal: ctrl.signal,
            end,
            attempt() {
                if (done) return
                item.changed = Date.now()
                item.endpoint = undefined
                item.count = undefined
                item.dirty = true
                rec.retryAttempt = (rec.retryAttempt ?? 0) + 1
                rec.phase = 'retrying'
                rec.receivedChars = rec.receivedBytes = 0
                rec.words = rec.thinkingWords = rec.outputTokens = rec.thinkingTokens = rec.liveTokPerSec = undefined
            },
            model(model, endpoint) {
                if (done) return
                rec.model = safeLabel(model)
                item.endpoint = endpoint
                item.dirty = true
            },
            bytes(size) {
                if (done || !size) return
                rec.firstChunkAt ??= Date.now()
                rec.receivedBytes = (rec.receivedBytes || 0) + size
                rec.phase = 'responding'
                item.dirty = true
                item.changed = Date.now()
            },
            stats(counts) {
                if (done || !counts.known) return
                rec.receivedChars = counts.bodyChars + counts.thinkingChars
                rec.words = counts.bodyWords
                rec.thinkingWords = counts.thinkingWords
                rec.phase = counts.thinkingOpen ? 'thinking' : 'responding'
                item.dirty = true
            },
            text(text) {
                if (done || !text || typeof text !== 'string' || !active.has(id)) return
                try {
                    const counts = (item.count ??= new ReplyCounter()).update(text)
                    rec.receivedChars = text.length
                    rec.firstChunkAt ??= Date.now()
                    rec.words = counts.bodyWords
                    rec.thinkingWords = counts.thinkingWords
                    rec.phase = counts.thinkingOpen ? 'thinking' : 'responding'
                    item.changed = Date.now()
                    item.dirty = true
                } catch {
                    /* Counters are best effort. */
                }
            }
        }
    } catch {
        return
    }
}
