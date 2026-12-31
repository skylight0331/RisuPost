// Generation info card: follows every main-model reply, whatever the model
// or provider, and leaves a "reply done / failed" notification.
//
// Inputs (all already in the app):
//  - three one-line hooks in sendChat (process/index.svelte.ts): request
//    start, request result, streamed text length;
//  - generationStates (process/generationState.ts): the reply's end;
//  - requestStatuses (status/requestStatus.ts): live phase, tokens and retries
//    for model presets;
//  - request log entries (requestLog.ts observeRequestLogs): provider token usage;
//  - the price list already cached on this device (usagePricingCatalog): cost.
//
// The hooks only copy a few values into a plain Map and return: no awaits,
// no reactive writes, every one wrapped so it can never slow down or break a
// generation. All reactive updates happen on this module's own timer.
import {
    displayModelName, estimateGenerationCost, isFinished, summarizeError,
    formatCount, formatCost, formatDuration,
    type GenerationPhase, type GenerationRecord,
} from './generationSummary'
import { notificationState, notify, patchNotification } from './center.svelte'
import { notificationGroup } from './model'
import { countReply, phaseFromCounts, ReplyCounter, type ReplyCounts } from './replyCounter'
import { UpstreamReplyReader, type UpstreamCounts } from './upstreamReply'
import { awaitedProviderGenerations, isInAwaitedPluginHook } from '../process/generationState'
import { activityAction } from './modelActivity'
import { language } from '../../lang'
import * as stores from '../stores.svelte'
import { mobileShell } from '../native/mobileWork'
import { isMobile } from '../platform'
import { askReplyPermission, notifyMobileReply, replyAlerts, reportReplyProgress } from '../native/replyNotifications'

/** How long a finished card stays before it leaves. */
export const CARD_DONE_MS = 4500
export const CARD_FAILED_MS = 12000
export const CARD_ABORTED_MS = 1500
/** Card refresh while replies are live: counts and phase are batched to this. */
const TICK_MS = 150
/** No sign of progress for this long: the card says the reply is not coming. */
export const CARD_SILENT_MS = 3 * 60_000
/** Streamed chunks stopped for this long after some arrived. */
const STALL_MS = 3000

interface Live {
    rec: GenerationRecord
    abortSignal?: AbortSignal
    expireAt?: number
    notificationId?: string
    /** Hovered or focused: the card does not leave. */
    held: boolean
    /** Closed by the user: the reply is still followed and recorded. */
    hidden?: boolean
    alertError?: string
    finalizing?: boolean
    lastCharsAt?: number
    /** Last sign of life (start, stage change, chunk, status update). */
    lastProgressAt: number
    /** Latest streamed text (a reference; counted on the tick, not per chunk). */
    text?: string
    /** Incremental word counter over `text` (answer and thinking apart). */
    counter: ReplyCounter
    /** Counts at the previous tick: what grew since tells the phase. */
    lastCounts?: ReplyCounts
    /** Model responses a provider plugin fetched for this reply, read on the side. */
    upstreams?: UpstreamReplyReader[]
}

const live = new Map<string, Live>()
/** What the cards showed last; the tick publishes only on a change. */
let publishedKey = ''

/** What the toast layer renders: one card per tracked reply, oldest first. */
export const generationCards = $state<{ items: GenerationRecord[] }>({ items: [] })

let timer: ReturnType<typeof setInterval> | null = null
let started = false
let unsubscribers: (() => void)[] = []

function cardKey(): string {
    let key = notificationState.settings.generationCard ? '1' : '0'
    for (const l of live.values()) {
        const r = l.rec
        key += `|${r.id}:${l.hidden ? 1 : 0}:${r.phase}:${r.stageNote ?? ''}:${r.words ?? ''}:${r.thinkingWords ?? ''}:${r.receivedChars}:${r.receivedBytes ?? ''}:${r.outputTokens ?? ''}:${r.thinkingTokens ?? ''}:${r.liveTokPerSec ?? ''}:${r.retryAttempt ?? ''}:${r.costUsd ?? ''}:${r.model}`
    }
    return key
}

function publish(): void {
    publishedKey = cardKey()
    generationCards.items = notificationState.settings.generationCard
        ? [...live.values()].filter(l => !l.hidden).map(l => ({ ...l.rec }))
        : []
}

function ensureTimer(): void {
    if (timer || typeof setInterval !== 'function') return
    timer = setInterval(tick, TICK_MS)
}

function tick(): void {
    try {
        const now = Date.now()
        for (const [id, l] of live) {
            if (l.expireAt && !l.held && now >= l.expireAt) { live.delete(id); continue }
            if (isFinished(l.rec.phase)) continue
            const counts = countText(l)
            if (counts) applyTextPhase(l, counts)
            if (now - l.lastProgressAt > CARD_SILENT_MS) l.rec.phase = 'silent'
            else if (l.rec.phase === 'responding' && l.lastCharsAt && now - l.lastCharsAt > STALL_MS) l.rec.phase = 'stalled'
        }
        reportReplyProgress(now, live.values(), stores.DBState?.db, live.size === 0)
        if (cardKey() !== publishedKey) publish()
        if (live.size === 0 && timer) {
            clearInterval(timer)
            timer = null
        }
    } catch { /* keep ticking */ }
}

// Answer and thinking words, at most once a tick (the chunk hook only keeps a
// reference; the counter rescans only the new tail). The reply text the
// provider hands to the app comes first; while it has nothing, the words read
// from the model response the provider fetched (a plugin that returns the
// reply whole at the end, or keeps its thinking to itself) stand in.
function countText(l: Live, final = false): ReplyCounts | undefined {
    const text = l.text
    const reply = typeof text === 'string' ? l.counter.update(text, final) : undefined
    const upstream = upstreamCounts(l, final)
    const replyHas = !!reply && (reply.bodyChars > 0 || reply.thinkingChars > 0)
    let counts: ReplyCounts | undefined
    let thinkingWords: number
    if (replyHas) {
        counts = reply!
        // Thinking the provider did not pass on (hidden by its settings) was still received.
        thinkingWords = reply!.thinkingChars > 0 || !upstream ? reply!.thinkingWords : upstream.thinkingWords
        l.rec.wordSource = 'reply'
    } else if (upstream) {
        counts = { ...upstream, thinkingOpen: upstream.thinkingOpen || !!reply?.thinkingOpen }
        thinkingWords = upstream.thinkingWords
        l.rec.wordSource = 'upstream'
    } else {
        counts = reply
        thinkingWords = reply?.thinkingWords ?? 0
    }
    if (!counts) return undefined
    l.rec.words = counts.bodyWords
    l.rec.thinkingWords = thinkingWords > 0 ? thinkingWords : undefined
    return counts
}

/** Sum of the readable model responses of this reply, or undefined if none was readable. */
function upstreamCounts(l: Live, final: boolean): UpstreamCounts | undefined {
    if (!l.upstreams?.length) return undefined
    let sum: UpstreamCounts | undefined
    for (const reader of l.upstreams) {
        const c = reader.counts(final)
        if (!c.known) continue
        if (!sum) { sum = { ...c }; continue }
        sum.bodyWords += c.bodyWords
        sum.thinkingWords += c.thinkingWords
        sum.bodyChars += c.bodyChars
        sum.thinkingChars += c.thinkingChars
        sum.thinkingOpen = c.thinkingOpen
    }
    return sum
}

// Live phase from the text itself (every provider path, plugins included):
// the answer grew -> responding, only thinking grew -> thinking. Phases the
// text does not decide (retrying, finishing...) are left alone.
function applyTextPhase(l: Live, counts: ReplyCounts): void {
    const phase = l.rec.phase
    const prev = l.lastCounts
    l.lastCounts = counts
    if (phase !== 'waiting' && phase !== 'thinking' && phase !== 'responding' && phase !== 'stalled' && phase !== 'silent') return
    const grew = !prev || counts.bodyChars !== prev.bodyChars || counts.thinkingChars !== prev.thinkingChars
    const current = phase === 'thinking' || phase === 'responding' ? phase : 'waiting'
    const next = phaseFromCounts(prev, counts, current)
    if (grew && (counts.bodyChars > 0 || counts.thinkingChars > 0)) l.rec.phase = next
    else if (phase === 'waiting' && next === 'thinking') l.rec.phase = 'thinking'
}

function progress(l: Live, phase?: GenerationPhase): void {
    l.lastProgressAt = Date.now()
    if (phase) l.rec.phase = phase
    else if (l.rec.phase === 'silent') l.rec.phase = l.rec.receivedChars > 0 ? 'responding' : 'waiting'
}

/** A plugin provider model ('custom') is shown by the provider's name. */
function modelLabel(model?: string): string {
    if (model === 'custom') {
        try {
            const provider = stores?.DBState?.db?.currentPluginProvider
            if (provider) return provider
        } catch { /* keep the id */ }
    }
    return model || ''
}

// ─── Hooks called from sendChat ─────────────────────────────────────────────

export interface GenerationStartInfo {
    generationId: string
    chatKey: string
    chaId?: string
    chatId?: string
    charName?: string
    chatName?: string
    model?: string
    inputTokens?: number
    abortSignal?: AbortSignal
}

function needsReplyTracking(): boolean {
    const { generationCard, kinds: { generation, generationError } } = notificationState.settings
    return generationCard || generation.record || generation.toast || generationError.record || generationError.toast
}

/** sendChat began (before the prompt is built): the card says "preparing". */
export function trackGenerationPrepare(info: Omit<GenerationStartInfo, 'model' | 'inputTokens'>): void {
    try {
        const mobileNotice = mobileShell() && replyAlerts(stores.DBState?.db, true)
        if (!mobileNotice && !needsReplyTracking()) return
        if (mobileNotice) askReplyPermission()
        void startTracker()
        const now = Date.now()
        live.set(info.generationId, {
            rec: {
                id: info.generationId,
                chatKey: info.chatKey,
                chaId: info.chaId,
                chatId: info.chatId,
                charName: info.charName || language.risuHome?.unnamed || 'RisuPost',
                chatName: info.chatName,
                model: '',
                startedAt: now,
                phase: 'preparing',
                receivedChars: 0,
            },
            abortSignal: info.abortSignal,
            held: false,
            lastProgressAt: now,
            counter: new ReplyCounter(),
        })
        if (mobileNotice) reportReplyProgress(now, live.values(), stores.DBState.db, true)
        ensureTimer()
    } catch { /* never affects the generation */ }
}

/** Request-side detail while preparing / waiting: 'memory', 'plugins', 'request'. */
export function noteGenerationStage(generationId: string | undefined, note: 'memory' | 'plugins' | 'request'): void {
    try {
        const l = generationId ? live.get(generationId) : undefined
        if (!l || isFinished(l.rec.phase)) return
        l.rec.stageNote = note === 'request' ? undefined : note
        progress(l)
    } catch { /* ignore */ }
}

/** The reply is in (stream drained or whole text back); post-processing runs. */
export function trackGenerationReceived(generationId: string): void {
    try {
        const l = live.get(generationId)
        if (!l || isFinished(l.rec.phase)) return
        countText(l, true)
        progress(l, 'finishing')
    } catch { /* ignore */ }
}

export function trackGenerationStart(info: GenerationStartInfo): void {
    try {
        const mobileNotice = mobileShell() && replyAlerts(stores.DBState?.db, true)
        if (!mobileNotice && !needsReplyTracking()) return
        void startTracker()
        const now = Date.now()
        const prev = live.get(info.generationId)
        // The same send's card from trackGenerationPrepare: keep it (its start time).
        live.set(info.generationId, {
            rec: {
                id: info.generationId,
                chatKey: info.chatKey,
                chaId: info.chaId,
                chatId: info.chatId,
                charName: info.charName || language.risuHome?.unnamed || 'RisuPost',
                chatName: info.chatName,
                model: modelLabel(info.model),
                startedAt: prev && !isFinished(prev.rec.phase) ? prev.rec.startedAt : now,
                phase: 'waiting',
                receivedChars: 0,
                inputTokens: typeof info.inputTokens === 'number' && info.inputTokens > 0 ? info.inputTokens : undefined,
                inputEstimated: true,
            },
            abortSignal: info.abortSignal,
            held: false,
            hidden: prev?.hidden,
            notificationId: prev?.notificationId,
            lastProgressAt: now,
            counter: new ReplyCounter(),
        })
        if (mobileNotice) reportReplyProgress(now, live.values(), stores.DBState.db, true)
        ensureTimer()
    } catch { /* never affects the generation */ }
}

/** Streamed text so far (the whole reply, not the delta). */
export function trackGenerationChunk(generationId: string, text: unknown): void {
    try {
        const l = live.get(generationId)
        if (!l || isFinished(l.rec.phase)) return
        const length = typeof text === 'string' ? text.length : 0
        if (length === l.rec.receivedChars) return
        const now = Date.now()
        l.rec.receivedChars = length
        l.text = text as string
        l.lastCharsAt = now
        l.lastProgressAt = now
        l.rec.firstChunkAt ??= now
        // Phase (thinking / responding) is read from the text on the tick.
    } catch { /* ignore */ }
}

type RequestResult = { type?: string, result?: unknown, model?: string, modelLabel?: string }

/** The main request returned (for streaming: the stream opened). */
export function trackGenerationResponse(generationId: string, req: RequestResult, info?: { model?: string, modelId?: string }): void {
    try {
        const l = live.get(generationId)
        if (!l) return
        if (info?.model) l.rec.model = modelLabel(info.model)
        if (info?.modelId) l.rec.modelId = info.modelId
        progress(l)
        if (req?.type === 'fail') {
            if (l.abortSignal?.aborted) finish(l, 'aborted')
            else finish(l, 'failed', summarizeError(req.result))
            return
        }
        if (req?.type === 'streaming') return
        // Non-streaming reply: complete text is here.
        const text = typeof req?.result === 'string' ? req.result : ''
        l.rec.receivedChars = text.length
        l.text = text
        l.rec.firstChunkAt ??= Date.now()
        countText(l, true)
        progress(l, 'finishing')
    } catch { /* ignore */ }
}

// ─── End of a reply ─────────────────────────────────────────────────────────

function finish(l: Live, phase: Extract<GenerationPhase, 'done' | 'failed' | 'aborted'>, error?: string): void {
    if (isFinished(l.rec.phase) || l.finalizing) return
    const now = Date.now()
    countText(l, true)
    l.rec.phase = phase
    l.rec.endedAt = now
    reportReplyProgress(now, live.values(), stores.DBState?.db, true)
    // Only the final, owned turn in sendFinish may signal success.
    if (phase === 'failed') notifyMobileReply(l.rec, stores.DBState?.db)
    if (error) l.rec.error = error
    const settings = notificationState.settings
    l.expireAt = now + (phase === 'failed' ? CARD_FAILED_MS : phase === 'aborted' ? CARD_ABORTED_MS : CARD_DONE_MS)
    if (!settings.generationCard) l.expireAt = now
    // A stopped reply is the user's own action: no notification.
    if (phase !== 'aborted') {
        const notice = buildNotice(l.rec)
        // The live card normally becomes the completion toast. Respect
        // each outcome's popup preference without hiding in-flight progress.
        if (!settings.kinds[notificationGroup(notice)].toast) {
            l.hidden = true
            l.held = false
            l.expireAt = now
        }
        const row = notify(notice, { toast: !settings.generationCard })
        l.notificationId = row?.id
    }
    publish()
    ensureTimer()
    void finalize(l)
}

function buildNotice(rec: GenerationRecord) {
    const text = languageText()
    const failed = rec.phase === 'failed'
    return {
        id: `gen-${rec.id}`,
        kind: 'generation' as const,
        event: failed ? 'generation.failed' : 'generation.done',
        level: failed ? 'error' as const : 'success' as const,
        title: failed ? text.genFailedTitle(rec.charName) : text.genDoneTitle(rec.charName),
        body: noticeBody(rec),
        target: rec.chaId ? { type: 'chat' as const, chaId: rec.chaId, chatId: rec.chatId } : undefined,
        meta: {
            model: rec.model || null,
            durationMs: rec.endedAt ? rec.endedAt - rec.startedAt : null,
            outputTokens: rec.outputTokens ?? null,
            inputTokens: rec.inputTokens ?? null,
            costUsd: rec.costUsd ?? null,
            words: rec.words ?? null,
        },
    }
}

/** "model · 12.3s · 1,234 out · ≈ $0.01" or the error line. */
export function noticeBody(rec: GenerationRecord): string {
    const text = languageText()
    if (rec.phase === 'failed') return [displayModelName(rec.model), rec.error || ''].filter(Boolean).join(' · ')
    const parts = [displayModelName(rec.model)]
    // Words first: the number people look for.
    if (typeof rec.words === 'number' && rec.words > 0) parts.push(text.genWords(formatCount(rec.words)))
    if (rec.endedAt) parts.push(formatDuration(rec.endedAt - rec.startedAt))
    if (typeof rec.outputTokens === 'number' && rec.outputTokens > 0) parts.push(text.genTokensOut((rec.outputEstimated ? '~' : '') + formatCount(rec.outputTokens)))
    else if (rec.receivedChars > 0) parts.push(text.genReceived(formatCount(rec.receivedChars)))
    if (typeof rec.costUsd === 'number') parts.push(text.genCost(formatCost(rec.costUsd)))
    if (rec.chatName) parts.push(rec.chatName)
    return parts.filter(Boolean).join(' · ')
}

/**
 * Body of the system notification for a finished reply (app hidden): a first
 * line "gemini-4-argon · 완료 · 412단어", then the reply itself.
 */
export function systemNoticeBody(generationId: string | undefined, reply: string): string {
    try {
        const text = languageText()
        const l = generationId ? live.get(generationId) : undefined
        const words = countReply(reply).bodyWords
        const head = [displayModelName(l?.rec.model ?? ''), text.genDone, words > 0 ? text.genWords(formatCount(words)) : ''].filter(Boolean).join(' · ')
        return head ? `${head}\n${reply}` : reply
    } catch {
        return reply
    }
}

// Async completion after the card switched to its summary: provider usage
// (arrives when the request log closes), a local token count when the
// provider gave none, and the cost. Runs off the generation path.
async function finalize(l: Live): Promise<void> {
    l.finalizing = true
    try {
        // Request logs close right after the stream drains; give them a moment.
        await new Promise(r => setTimeout(r, 1200))
        const rec = l.rec
        const reply = rec.phase === 'done' ? lastReplyText(rec) : ''
        // Words of the reply as saved (after output scripts), when it is there.
        if (reply) {
            const counts = countReply(reply)
            rec.words = counts.bodyWords
            if (counts.thinkingWords > 0) rec.thinkingWords = counts.thinkingWords
        }
        if (rec.phase === 'done' && typeof rec.outputTokens !== 'number') {
            if (reply) {
                // On mobile/Android shells, avoid loading the multi-MB tiktoken BPE table
                // right as a reply finishes and saveLoop serializes the chat (prevents OOM/LMK).
                if (mobileShell() || isMobile) {
                    rec.outputTokens = Math.max(1, Math.round(reply.length / 3.2))
                    rec.outputEstimated = true
                } else {
                    try {
                        const { encodeWithTokenizer } = await import('../tokenizer')
                        rec.outputTokens = (await encodeWithTokenizer(reply, 'tik')).length
                        rec.outputEstimated = true
                    } catch { /* keep chars */ }
                }
            }
        }
        if (rec.phase === 'done') {
            try {
                const { peekUsagePriceTable } = await import('../model/usagePricingCatalog')
                rec.costUsd = estimateGenerationCost(await peekUsagePriceTable(), rec)
            } catch { /* no cost */ }
            stampMessageUsage(rec)
        }
        if (l.notificationId) {
            const notice = buildNotice(rec)
            patchNotification(l.notificationId, { body: notice.body, meta: notice.meta })
        }
        publish()
    } catch { /* best effort */ } finally {
        l.finalizing = false
    }
}

function lastReplyText(rec: GenerationRecord): string {
    try {
        const db = stores?.DBState?.db
        const char = (db?.characters ?? []).find((c: { chaId?: string }) => c?.chaId === rec.chaId)
        const chat = (char?.chats ?? []).find((c: { id?: string }) => c?.id === rec.chatId) ?? char?.chats?.[char.chatPage]
        const messages = chat?.message ?? []
        for (let i = messages.length - 1; i >= 0; i--) {
            const m = messages[i]
            if (m?.chatId === rec.id || m?.generationInfo?.generationId === rec.id) return String(m.data ?? '')
        }
    } catch { /* none */ }
    return ''
}

function stampMessageUsage(rec: GenerationRecord): void {
    try {
        const db = stores?.DBState?.db
        const char = (db?.characters ?? []).find((c: { chaId?: string }) => c?.chaId === rec.chaId)
        const chat = (char?.chats ?? []).find((c: { id?: string }) => c?.id === rec.chatId) ?? char?.chats?.[char.chatPage]
        const messages = chat?.message ?? []
        for (let i = messages.length - 1; i >= 0; i--) {
            const m = messages[i]
            if (m?.chatId === rec.id || m?.generationInfo?.generationId === rec.id) {
                const info = m.generationInfo ?? {}
                if (!rec.inputEstimated && typeof rec.inputTokens === 'number') info.inputTokens = rec.inputTokens
                if (!rec.outputEstimated && typeof rec.outputTokens === 'number') info.outputTokens = rec.outputTokens
                if (typeof rec.cachedTokens === 'number') info.cachedTokens = rec.cachedTokens
                if (typeof rec.cacheWriteTokens === 'number') info.cacheWriteTokens = rec.cacheWriteTokens
                if (typeof rec.reasoningTokens === 'number') info.reasoningTokens = rec.reasoningTokens
                if (typeof rec.costUsd === 'number' && Number.isFinite(rec.costUsd)) info.costUsd = rec.costUsd
                m.generationInfo = info
                break
            }
        }
    } catch { /* best effort */ }
}

// ─── Wiring ─────────────────────────────────────────────────────────────────

function languageText() {
    return language.notifications
}

/** Idempotent; called by the notification center at app start. */
export async function startTracker(): Promise<void> {
    if (started) return
    started = true
    try {
        const [generationState, requestStatus, requestLog] = await Promise.all([
            import('../process/generationState'),
            import('../status/requestStatus'),
            import('../requestLog'),
        ])

        // End of a reply: its generation entry is gone (or replaced).
        unsubscribers.push(generationState.generationStates.subscribe((map) => {
            try {
                const running = new Set<string>()
                for (const entry of map.values()) running.add(entry.generationId)
                for (const l of live.values()) {
                    if (isFinished(l.rec.phase) || running.has(l.rec.id)) continue
                    // Ended before any request went out (nothing to send, the
                    // chat moved away): not a reply, so no "done" notice.
                    if (l.rec.phase === 'preparing' && !l.abortSignal?.aborted && !l.alertError) {
                        live.delete(l.rec.id)
                        reportReplyProgress(Date.now(), live.values(), stores.DBState?.db, true)
                        publish()
                        continue
                    }
                    if (l.abortSignal?.aborted) finish(l, 'aborted')
                    else if (l.alertError) finish(l, 'failed', l.alertError)
                    else finish(l, 'done')
                }
            } catch { /* ignore */ }
        }))

        // Prompt building stage of each live send: 2 = long-term memory.
        // Per chat (0.8.5: several sends can build prompts at once).
        const lastStages = new Map<string, number>()
        unsubscribers.push(generationState.generationStages.subscribe((stages) => {
            try {
                for (const l of live.values()) {
                    if (l.rec.phase !== 'preparing' || !l.rec.chatKey) continue
                    const stage = stages.get(l.rec.chatKey) ?? 0
                    if (lastStages.get(l.rec.id) === stage) continue
                    lastStages.set(l.rec.id, stage)
                    l.rec.stageNote = stage === 2 ? 'memory' : undefined
                    l.lastProgressAt = Date.now()
                }
                for (const id of [...lastStages.keys()]) {
                    if (!live.has(id)) lastStages.delete(id)
                }
            } catch { /* ignore */ }
        }))

        // Live detail from the request status channel (model presets).
        unsubscribers.push(requestStatus.requestStatuses.subscribe((map) => {
            try {
                for (const [id, entry] of map) {
                    const l = live.get(id)
                    if (!l || isFinished(l.rec.phase)) continue
                    l.lastProgressAt = Date.now()
                    if (entry.phase === 'thinking' || entry.phase === 'responding' || entry.phase === 'retrying' || entry.phase === 'stalled') l.rec.phase = entry.phase
                    if (entry.retryAttempt) l.rec.retryAttempt = entry.retryAttempt
                    if (entry.thinkingTokens > 0) l.rec.thinkingTokens = entry.thinkingTokens
                    if (entry.responseTokens > 0) { l.rec.outputTokens = entry.responseTokens; l.rec.outputEstimated = true }
                    l.rec.liveTokPerSec = entry.tokPerSec > 0 ? entry.tokPerSec : undefined
                }
            } catch { /* ignore */ }
        }))

        // Provider usage, once a request log closes.
        unsubscribers.push(requestLog.observeRequestLogs((entries) => {
            for (const e of entries) {
                const id = e.generationId ?? e.chatId
                const l = id ? live.get(id) : undefined
                if (!l || e.category !== 'llm') continue
                if (e.model && !l.rec.modelId) l.rec.modelId = e.model
                if (e.provider) l.rec.provider = e.provider
                if (typeof e.inputTokens === 'number' && e.inputTokens > 0) { l.rec.inputTokens = e.inputTokens; l.rec.inputEstimated = false }
                if (typeof e.outputTokens === 'number' && e.outputTokens > 0) { l.rec.outputTokens = e.outputTokens; l.rec.outputEstimated = false }
                if (typeof e.cachedTokens === 'number') l.rec.cachedTokens = e.cachedTokens
                if (typeof e.reasoningTokens === 'number') l.rec.reasoningTokens = e.reasoningTokens
            }
        }))

        // A blocking error dialog during a live reply is that reply's failure
        // (errors thrown while streaming end up there).
        // 0.8.5: with several replies running, it belongs to the send whose
        // code raised it (the one holding the send lock); with none holding
        // it, to the only reply running. Otherwise the screen names the reply
        // itself (noteGenerationError) and no card is guessed.
        unsubscribers.push(stores.alertStore.subscribe((alert) => {
            try {
                if (alert?.type !== 'error' || !alert.msg) return
                const open = [...live.values()].filter((l) => !isFinished(l.rec.phase))
                // Shown by the screen for a reply it names (alertGenerationError).
                if (alertOwnerKey !== null) {
                    for (const l of open) if (l.rec.chatKey === alertOwnerKey) l.alertError = summarizeError(alert.msg)
                    return
                }
                const scope = generationState.currentGenerationScope()
                const owners = scope !== null
                    ? open.filter((l) => l.rec.chatKey === scope)
                    : (open.length === 1 ? open : [])
                for (const l of owners) l.alertError = summarizeError(alert.msg)
            } catch { /* ignore */ }
        }))
    } catch (error) {
        started = false
        console.warn('[notifications] generation tracker failed to start', error)
    }
}

// Set while alertGenerationError shows its dialog (the store notifies
// subscribers synchronously): the error belongs to that chat's reply only.
let alertOwnerKey: string | null = null

/**
 * Shows `error` (alertError) as the failure of this chat's reply: the
 * screen's catch runs outside its send's turn, when another chat's send may
 * hold the send lock, so the dialog must not be put on that one's card.
 */
export function alertGenerationError(chatKey: string, error: unknown, show: (error: unknown) => void): void {
    try {
        const msg = summarizeError(error)
        for (const l of live.values()) {
            if (!isFinished(l.rec.phase) && l.rec.chatKey === chatKey) l.alertError = msg
        }
    } catch { /* ignore */ }
    const outer = alertOwnerKey
    alertOwnerKey = chatKey
    try {
        show(error)
    } finally {
        alertOwnerKey = outer
    }
}

/** Card hover/focus: hold a finished card on screen. */
export function holdGenerationCard(id: string, held: boolean): void {
    if (id.startsWith('activity-')) return activityAction(id, held ? 'hold' : 'release')
    const l = live.get(id)
    if (!l) return
    l.held = held
    if (!held && l.expireAt && l.expireAt < Date.now() + 1500) l.expireAt = Date.now() + 1500
}

/** Response kinds that are never model text. */
const NOT_TEXT = /^(?:image|audio|video|font)\/|application\/(?:octet-stream|pdf|zip|gzip)/i

/** Which live reply a plugin response belongs to, and whether its text may be read. */
function tapTarget(): { l: Live, read: boolean } | undefined {
    const providers = awaitedProviderGenerations()
    if (providers.length > 0) {
        // A provider call is awaited: the response is its, if exactly one is
        // (several at once, or a call for no reply: it cannot be told apart).
        const id = providers.length === 1 ? providers[0] : undefined
        const l = id ? live.get(id) : undefined
        return l && !isFinished(l.rec.phase) ? { l, read: true } : undefined
    }
    // A hook (before / after the request): bytes only, to the one reply
    // still waiting for text.
    let found: Live | undefined
    for (const l of live.values()) {
        if (isFinished(l.rec.phase) || l.text) continue
        if (found) return undefined
        found = l
    }
    return found ? { l: found, read: false } : undefined
}

/**
 * A plugin's network response read while the app awaits that plugin's
 * provider (or hook) for a live reply: count the bytes so the card shows the
 * reply is arriving even when the provider returns it whole at the end, and
 * (0.6.3) read the model's text out of it so the card can count its words.
 * Only the body is wrapped; what crosses to the plugin (body, status,
 * headers) is the same, chunk for chunk: each chunk is passed on first, then
 * looked at, and a failure to read only turns the reader off.
 */
export function tapProviderResponse(res: Response): Response {
    try {
        if (!(res instanceof Response) || !res.body || !isInAwaitedPluginHook()) return res
        const target = tapTarget()
        if (!target) return res
        const l = target.l
        let reader: UpstreamReplyReader | undefined
        if (target.read && res.ok && !NOT_TEXT.test(res.headers.get('content-type') ?? '')) {
            reader = new UpstreamReplyReader()
            ;(l.upstreams ??= []).push(reader)
        }
        const counter = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
                controller.enqueue(chunk)
                try {
                    l.rec.receivedBytes = (l.rec.receivedBytes ?? 0) + (chunk?.byteLength ?? 0)
                    l.lastProgressAt = Date.now()
                    if (l.rec.phase === 'silent') l.rec.phase = 'waiting'
                    if (reader?.active && !isFinished(l.rec.phase)) reader.feed(chunk)
                } catch { /* counting only */ }
            },
            flush() {
                try { reader?.end() } catch { /* counting only */ }
            },
        })
        return new Response(res.body.pipeThrough(counter), { status: res.status, statusText: res.statusText, headers: res.headers })
    } catch {
        return res
    }
}

/** The card's stop button: same as the chat's Stop (escalates if ignored). */
export async function stopGenerationFromCard(id: string): Promise<void> {
    if (id.startsWith('activity-')) return activityAction(id, 'stop')
    const l = live.get(id)
    if (!l || isFinished(l.rec.phase)) return
    try {
        const { stopGeneration } = await import('../process/generationState')
        stopGeneration(l.rec.chatKey)
    } catch { /* nothing to stop */ }
}

export function dismissGenerationCard(id: string): void {
    if (id.startsWith('activity-')) return activityAction(id, 'dismiss')
    const l = live.get(id)
    if (!l) return
    // A finished card goes; a live one hides and its reply is still recorded.
    if (isFinished(l.rec.phase)) live.delete(id)
    else l.hidden = true
    publish()
}
