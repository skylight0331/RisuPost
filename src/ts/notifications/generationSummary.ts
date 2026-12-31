// Generation info card: the record kept per main-model request and the
// numbers shown on its summary. Pure, so the card and its tests agree.
import { estimateUsageCost, type PriceTable } from '../model/usagePricing'
import { countReply } from './replyCounter'

export type GenerationPhase =
    | 'preparing'    // building the prompt / plugin hooks, request not sent yet
    | 'waiting'      // request sent, nothing back yet
    | 'thinking'     // reasoning arriving
    | 'responding'   // answer arriving
    | 'retrying'
    | 'stalled'      // chunks stopped for a while
    | 'finishing'    // reply received; output scripts, triggers and plugin listeners run
    | 'silent'       // no sign of progress for minutes: the reply may never come
    | 'done' | 'failed' | 'aborted'

export interface GenerationRecord {
    /** Transient tool / plugin activity never enters the chat reply ledger. */
    activity?: string
    id: string
    chatKey: string
    chaId?: string
    chatId?: string
    charName: string
    chatName?: string
    model: string
    /** Wire model id when it differs from the label (presets). */
    modelId?: string
    provider?: string
    startedAt: number
    endedAt?: number
    firstChunkAt?: number
    phase: GenerationPhase
    /** Characters of the reply received so far (streaming). */
    receivedChars: number
    /** Words of the answer so far (Korean: eojeol, space separated), thinking excluded. */
    words?: number
    /** Words of the thinking (reasoning) text so far, when the reply carries it. */
    thinkingWords?: number
    /** Where the live words come from: the reply text, or the model response a plugin fetched. */
    wordSource?: 'reply' | 'upstream'
    /** Bytes a provider plugin has received so far (whole-at-the-end providers). */
    receivedBytes?: number
    /** Request detail while preparing / waiting ("plugin hooks", "memory"...). */
    stageNote?: string
    inputTokens?: number
    inputEstimated?: boolean
    outputTokens?: number
    outputEstimated?: boolean
    thinkingTokens?: number
    cachedTokens?: number
    cacheWriteTokens?: number
    reasoningTokens?: number
    /** Live rate from the request status channel, when it reports one. */
    liveTokPerSec?: number
    retryAttempt?: number
    error?: string
    costUsd?: number
}

export function isFinished(phase: GenerationPhase): boolean {
    return phase === 'done' || phase === 'failed' || phase === 'aborted'
}

export interface GenerationSummary {
    durationMs: number
    /** Output tokens per second over the receiving time, when tokens are known. */
    tokensPerSec?: number
    /** Characters per second, the fallback rate while tokens are unknown. */
    charsPerSec?: number
    totalTokens?: number
}

export function summarizeGeneration(rec: GenerationRecord, now: number): GenerationSummary {
    const end = rec.endedAt ?? now
    const durationMs = Math.max(0, end - rec.startedAt)
    // Rate over the receiving span (first chunk to end) when known; the wait
    // before the first chunk is not output speed.
    const from = rec.firstChunkAt && rec.firstChunkAt <= end ? rec.firstChunkAt : rec.startedAt
    const spanSec = Math.max(end - from, 1) / 1000
    const out: GenerationSummary = { durationMs }
    if (typeof rec.outputTokens === 'number' && rec.outputTokens > 0) {
        out.tokensPerSec = spanSec >= 0.25 ? rec.outputTokens / spanSec : undefined
    } else if (rec.receivedChars > 0 && spanSec >= 0.25) {
        out.charsPerSec = rec.receivedChars / spanSec
    }
    if (typeof rec.inputTokens === 'number' || typeof rec.outputTokens === 'number') {
        out.totalTokens = (rec.inputTokens ?? 0) + (rec.outputTokens ?? 0)
    }
    return out
}

/** USD estimate from the price list; undefined when the model has no price or tokens are unknown. */
export function estimateGenerationCost(table: PriceTable | null | undefined, rec: GenerationRecord): number | undefined {
    if (!table) return undefined
    if (typeof rec.outputTokens !== 'number' && typeof rec.inputTokens !== 'number') return undefined
    // The custom endpoint labels its model "custom-<requested model>" (getGenerationModelString).
    const candidates = [rec.modelId, rec.model, rec.model?.replace(/^custom-/, '')].filter((m, i, a): m is string => !!m && a.indexOf(m) === i)
    try {
        for (const model of candidates) {
            const usd = estimateUsageCost(table, rec.provider ?? null, model, {
                inputTokens: rec.inputTokens ?? 0,
                outputTokens: rec.outputTokens ?? 0,
                cachedTokens: rec.cachedTokens ?? 0,
                cacheWriteTokens: rec.cacheWriteTokens ?? 0,
                reasoningTokens: rec.reasoningTokens ?? 0,
                requests: 1,
            })
            if (typeof usd === 'number' && Number.isFinite(usd)) return usd
        }
    } catch { /* unpriced */ }
    return undefined
}

/** "0.8s", "12.3s", "2m 05s", "1h 02m". */
export function formatDuration(ms: number): string {
    const safe = Math.max(0, ms)
    if (safe < 60_000) return `${(safe / 1000).toFixed(1)}s`
    const totalSec = Math.round(safe / 1000)
    if (totalSec < 3600) {
        const m = Math.floor(totalSec / 60)
        const s = totalSec % 60
        return `${m}m ${String(s).padStart(2, '0')}s`
    }
    const h = Math.floor(totalSec / 3600)
    const m = Math.floor((totalSec % 3600) / 60)
    return `${h}h ${String(m).padStart(2, '0')}m`
}

/** "987", "1,234", "12.3k", "1.2M". */
export function formatCount(n: number): string {
    const v = Math.max(0, Math.round(n))
    if (v < 10_000) return v.toLocaleString('en-US')
    if (v < 1_000_000) return `${(v / 1000).toFixed(v < 100_000 ? 1 : 0).replace(/\.0$/, '')}k`
    return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

export function formatRate(perSec: number): string {
    return perSec >= 100 ? String(Math.round(perSec)) : perSec.toFixed(1).replace(/\.0$/, '')
}

/** "512 B", "12.3 KB", "1.2 MB". */
export function formatBytes(n: number): string {
    const v = Math.max(0, Math.round(n))
    if (v < 1024) return `${v} B`
    if (v < 1024 * 1024) return `${(v / 1024).toFixed(v < 10 * 1024 ? 1 : 0)} KB`
    return `${(v / 1024 / 1024).toFixed(1)} MB`
}

/** "$0.0123" below a cent, "$1.23" otherwise. */
export function formatCost(usd: number): string {
    if (!Number.isFinite(usd) || usd < 0) return ''
    if (usd === 0) return '$0'
    if (usd < 0.01) return `$${usd.toFixed(4)}`
    if (usd < 1000) return `$${usd.toFixed(2)}`
    return `$${Math.round(usd).toLocaleString('en-US')}`
}

/** One readable line from a raw error: no fences, no stack, collapsed whitespace. */
export function summarizeError(raw: unknown, max = 160): string {
    let text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : raw == null ? '' : String(raw)
    text = text.replace(/```[a-z]*\n?/gi, ' ')
    // Keep the first meaningful line: the rest is usually a body dump or stack.
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^at\s/.test(l))
    text = (lines[0] ?? '').replace(/\s+/g, ' ').trim()
    // A JSON error body: prefer its message field.
    const message = text.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/)
    if (message && message[1]) text = message[1].replace(/\\"/g, '"').replace(/\\n/g, ' ')
    if (!text) return ''
    return text.length > max ? text.slice(0, max - 1) + '…' : text
}

/**
 * The model's main name only, for the card and notices:
 * "pluginmodel:::[PM] gemini-4-argon (Vertex AI 4)" -> "gemini-4-argon",
 * "custom-openai/gpt-4o" -> "gpt-4o". Drops the plugin / custom prefixes,
 * [tags] at either end, a trailing "(description)" and a "vendor/" path.
 * Falls back to the trimmed original when nothing would be left.
 */
export function displayModelName(model: unknown): string {
    const original = typeof model === 'string' ? model.trim() : ''
    if (!original) return ''
    let m = original
        .replace(/^(?:pluginmodel|xcustom)\s*:{2,3}\s*/i, '')
        .replace(/^(?:custom|openrouter)-(?=\S)/i, '')
        .replace(/^NanoGPT\s+/i, '')
    for (let i = 0; i < 6; i++) {
        const next = m
            .replace(/^\s*[\[【][^\]】]*[\]】]\s*/, '')
            .replace(/\s*[\[【][^\]】]*[\]】]\s*$/, '')
            .replace(/\s*[(（][^()（）]*[)）]\s*$/, '')
            .trim()
        if (next === m) break
        m = next
    }
    const slash = m.lastIndexOf('/')
    if (slash >= 0 && slash < m.length - 1) m = m.slice(slash + 1)
    m = m.trim()
    return m || original
}

/** Kept for older callers: same as displayModelName. */
export function shortModelName(model: string): string {
    return displayModelName(model)
}

/**
 * Words of a text, answer and thinking together (rules in replyCounter.ts:
 * space separated runs, Han/kana one a character, markup and symbol-only
 * runs are not words).
 */
export function countWords(text: unknown): number {
    if (typeof text !== 'string' || !text) return 0
    const c = countReply(text)
    return c.bodyWords + c.thinkingWords
}

/**
 * Rough output token count from the text alone, for the live card before the
 * provider reports usage (shown with "~"): ASCII ~4 chars a token, other
 * scripts (Hangul, Han, kana...) ~1 token a character.
 */
export function estimateTokens(text: unknown): number {
    if (typeof text !== 'string' || !text) return 0
    let ascii = 0
    let other = 0
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        if (c < 0x80) ascii++
        else if (c >= 0xdc00 && c <= 0xdfff) continue // low surrogate: counted with its pair
        else other++
    }
    return Math.max(1, Math.round(ascii / 4 + other * 0.9))
}
