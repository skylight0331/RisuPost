// Adapted from PocketRisu-Kei (src/ts/model/usagePricing.ts, GPL-3.0): reworked for RisuPost's usage table.
//
// Estimated USD cost of recorded token usage, from the public models.dev
// price list (USD per 1M tokens). Pure functions only: the price list is
// passed in, so tests run against a small fixed sample and never touch the
// network. Fetching and caching live in usagePricingCatalog.ts.

export interface PriceRates {
    input: number
    output: number
    reasoning?: number
    cache_read?: number
    cache_write?: number
}

export interface PriceTier extends PriceRates {
    tier: { type?: string, size: number }
}

export interface ModelPrice extends PriceRates {
    context_over_200k?: PriceRates
    tiers?: PriceTier[]
}

/** provider id → model id → price. Only what cost estimation needs. */
export type PriceTable = Record<string, Record<string, ModelPrice>>

/** One aggregated usage bucket as the usage table reports it. */
export interface UsageTokens {
    /** Prompt tokens, cached ones included (they are a subset). */
    inputTokens: number
    outputTokens: number
    cachedTokens: number
    /** Optional cache-creation prompt tokens (subset of inputTokens, billed at cache_write rate). */
    cacheWriteTokens?: number
    reasoningTokens: number
    /** Requests in the bucket; tiered prices are chosen by the average prompt size. */
    requests?: number
}

function finiteRate(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function tokens(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
}

function compactRates(raw: unknown): PriceRates | undefined {
    if (!raw || typeof raw !== 'object') return undefined
    const r = raw as Record<string, unknown>
    const input = finiteRate(r.input)
    const output = finiteRate(r.output)
    if (input === undefined || output === undefined) return undefined
    const out: PriceRates = { input, output }
    const reasoning = finiteRate(r.reasoning)
    const cacheRead = finiteRate(r.cache_read)
    const cacheWrite = finiteRate(r.cache_write)
    if (reasoning !== undefined) out.reasoning = reasoning
    if (cacheRead !== undefined) out.cache_read = cacheRead
    if (cacheWrite !== undefined) out.cache_write = cacheWrite
    return out
}

/**
 * Reduce the full models.dev catalog (several MB) to the price fields only.
 * Returns null when the payload does not look like the catalog at all.
 */
export function compactModelsDevCatalog(raw: unknown): PriceTable | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const table: PriceTable = {}
    for (const [providerId, provider] of Object.entries(raw as Record<string, unknown>)) {
        const models = (provider as { models?: unknown } | null)?.models
        if (!models || typeof models !== 'object') continue
        const priced: Record<string, ModelPrice> = {}
        for (const [modelId, model] of Object.entries(models as Record<string, unknown>)) {
            const cost = (model as { cost?: unknown } | null)?.cost
            const base = compactRates(cost)
            if (!base) continue
            const price: ModelPrice = base
            const c = cost as Record<string, unknown>
            const over = compactRates(c.context_over_200k)
            if (over) price.context_over_200k = over
            if (Array.isArray(c.tiers)) {
                const tiers: PriceTier[] = []
                for (const t of c.tiers) {
                    const rates = compactRates(t)
                    const size = (t as { tier?: { size?: unknown } } | null)?.tier?.size
                    if (rates && typeof size === 'number' && Number.isFinite(size)) {
                        tiers.push({ ...rates, tier: { type: 'context', size } })
                    }
                }
                if (tiers.length) price.tiers = tiers
            }
            priced[modelId] = price
        }
        if (Object.keys(priced).length) table[providerId.toLowerCase()] = priced
    }
    return Object.keys(table).length ? table : null
}

// RisuPost provider ids (model-preset providerBaseId / legacy request
// provider) that are named differently on models.dev.
const PROVIDER_ALIASES: Record<string, string[]> = {
    'nanogpt': ['nano-gpt'],
    'vertex-gemini-native': ['google-vertex', 'google'],
    'vertex-openai': ['google-vertex', 'google'],
    'vertex': ['google-vertex', 'google'],
    'gemini': ['google'],
    'googleai': ['google'],
    'bedrock': ['amazon-bedrock'],
    'bedrock-anthropic': ['amazon-bedrock', 'anthropic'],
    'anthropic-compatible': ['anthropic'],
    'claude': ['anthropic'],
    'grok': ['xai'],
}

// First-party price lists tried when the provider itself is unknown (a
// custom OpenAI-compatible endpoint, a plugin) or does not list the model.
const FIRST_PARTY = ['openai', 'anthropic', 'google', 'deepseek', 'xai', 'mistral', 'moonshotai', 'zai', 'alibaba', 'cohere', 'groq']

function stripVersionSuffix(model: string): string {
    return model
        .replace(/@.*$/, '')
        .replace(/-v\d+(:\d+)?$/, '')
        .replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, '')
}

function findInProvider(models: Record<string, ModelPrice> | undefined, model: string): ModelPrice | undefined {
    if (!models) return undefined
    if (models[model]) return models[model]
    const lower = model.toLowerCase()
    const entries = Object.entries(models)
    const ci = entries.find(([id]) => id.toLowerCase() === lower)
    if (ci) return ci[1]
    // A dated snapshot the list does not carry: its undated alias first,
    // then any other snapshot of the same model.
    const stripped = stripVersionSuffix(lower)
    const alias = entries.find(([id]) => id.toLowerCase() === stripped)
    if (alias) return alias[1]
    const loose = entries.find(([id]) => stripVersionSuffix(id.toLowerCase()) === stripped)
    return loose?.[1]
}

/**
 * Price for a recorded (provider, model) pair, or undefined when the price
 * list has no matching entry. Matching: the provider's own list (with known
 * aliases), case-insensitively, then ignoring a trailing date/version; a
 * "vendor/model" id falls back to that vendor's list; finally the major
 * first-party lists by bare model id.
 */
export function findModelPrice(table: PriceTable | null | undefined, provider: string | null | undefined, model: string | null | undefined): ModelPrice | undefined {
    if (!table || !model) return undefined
    const p = (provider ?? '').trim().toLowerCase()
    const candidates = p ? [p, ...(PROVIDER_ALIASES[p] ?? [])] : []
    for (const id of candidates) {
        const hit = findInProvider(table[id], model)
        if (hit) return hit
    }
    const slash = model.lastIndexOf('/')
    const bare = slash >= 0 ? model.slice(slash + 1) : model
    if (slash > 0) {
        const vendor = model.slice(0, model.indexOf('/')).toLowerCase()
        for (const id of [vendor, ...(PROVIDER_ALIASES[vendor] ?? [])]) {
            const hit = findInProvider(table[id], bare)
            if (hit) return hit
        }
    }
    for (const id of FIRST_PARTY) {
        if (candidates.includes(id)) continue
        const hit = findInProvider(table[id], bare)
        if (hit) return hit
    }
    return undefined
}

function selectRates(price: ModelPrice, promptTokensPerRequest: number): PriceRates {
    let selected: PriceRates = price
    let threshold = -1
    for (const tier of price.tiers ?? []) {
        const size = tier.tier?.size
        if (Number.isFinite(size) && promptTokensPerRequest > size && size > threshold) {
            selected = tier
            threshold = size
        }
    }
    if (threshold < 0 && promptTokensPerRequest > 200_000 && price.context_over_200k) {
        selected = price.context_over_200k
    }
    return selected
}

/**
 * Whether the recorded output count already includes reasoning tokens.
 * OpenAI-style usage counts reasoning inside completion_tokens; Gemini's
 * native usageMetadata reports thoughts separately from candidates.
 */
export function reasoningIncludedInOutput(provider: string | null | undefined, model: string | null | undefined): boolean {
    const p = (provider ?? '').toLowerCase()
    if (p === 'google' || p === 'gemini' || p === 'googleai' || p === 'vertex' || p === 'vertex-gemini-native') return false
    return true
}

/** Estimated USD for one bucket at the given price. */
export function estimateCost(price: ModelPrice, usage: UsageTokens, reasoningInOutput = true): number {
    const input = tokens(usage.inputTokens)
    const output = tokens(usage.outputTokens)
    const cached = Math.min(input, tokens(usage.cachedTokens))
    const cacheWrite = Math.min(input - cached, tokens(usage.cacheWriteTokens ?? 0))
    const plainInput = input - cached - cacheWrite
    const reasoningRaw = tokens(usage.reasoningTokens)
    const requests = Math.max(1, tokens(usage.requests ?? 1))
    const rates = selectRates(price, input / requests)
    const cacheReadRate = finiteRate(rates.cache_read) ?? rates.input
    const cacheWriteRate = finiteRate(rates.cache_write) ?? rates.input
    const reasoningRate = finiteRate(rates.reasoning) ?? rates.output

    // Reasoning inside the output count is billed once: at its own rate when
    // the list has one, otherwise as plain output.
    const reasoning = reasoningInOutput ? Math.min(output, reasoningRaw) : reasoningRaw
    const plainOutput = reasoningInOutput ? output - reasoning : output
    const perMillion =
        plainInput * rates.input
        + cached * cacheReadRate
        + cacheWrite * cacheWriteRate
        + plainOutput * rates.output
        + reasoning * reasoningRate
    return perMillion / 1_000_000
}

export interface CacheMetrics {
    /** Cached prompt tokens / total prompt tokens in [0, 1]. */
    hitRate: number
    totalInputTokens: number
    cachedInputTokens: number
    /** Estimated USD saved by prompt caching relative to uncached input billing. */
    savedUsd: number
}

/**
 * Computes aggregate prompt-cache hit rate and estimated USD savings across per-model usage rows.
 */
export function computeCacheMetrics(
    table: PriceTable | null | undefined,
    rows: Array<UsageTokens & { provider?: string | null; model?: string | null }>,
): CacheMetrics {
    let totalInputTokens = 0
    let cachedInputTokens = 0
    let savedUsd = 0
    for (const row of rows) {
        const input = tokens(row.inputTokens)
        const cached = Math.min(input, tokens(row.cachedTokens))
        totalInputTokens += input
        cachedInputTokens += cached
        if (cached > 0 && table) {
            const price = findModelPrice(table, row.provider, row.model)
            if (price) {
                const requests = Math.max(1, tokens(row.requests ?? 1))
                const rates = selectRates(price, input / requests)
                const cacheReadRate = finiteRate(rates.cache_read) ?? rates.input
                if (rates.input > cacheReadRate) {
                    savedUsd += (cached * (rates.input - cacheReadRate)) / 1_000_000
                }
            }
        }
    }
    return {
        hitRate: totalInputTokens > 0 ? cachedInputTokens / totalInputTokens : 0,
        totalInputTokens,
        cachedInputTokens,
        savedUsd,
    }
}

/** Convenience: look the price up and estimate, undefined when unpriced. */
export function estimateUsageCost(
    table: PriceTable | null | undefined,
    provider: string | null | undefined,
    model: string | null | undefined,
    usage: UsageTokens,
): number | undefined {
    const price = findModelPrice(table, provider, model)
    if (!price) return undefined
    return estimateCost(price, usage, reasoningIncludedInOutput(provider, model))
}

export interface CostEstimate {
    /** Sum of the buckets whose price is known. */
    usd: number
    /** Requests covered by `usd`. */
    pricedRequests: number
    /** All requests in the group; more than pricedRequests = partial sum. */
    totalRequests: number
}

export interface ModelProviderShare { provider: string | null, requests: number }

/**
 * Per-group (character / chat) estimates when each group's usage is only
 * known per model. `perModel` holds one entry per model with the usage of
 * every group for that model; `providers` lists the providers that served the
 * model (from the per-model breakdown), so a model reached through two
 * providers is priced by their request share. `totals` gives every group's
 * request count, so usage without a model (or a model not queried) counts as
 * unpriced.
 */
export function estimateGroupCosts(
    table: PriceTable | null | undefined,
    perModel: { model: string, providers: ModelProviderShare[], groups: (UsageTokens & { key: string, requests: number })[] }[],
    totals: { key: string, requests: number }[],
): Map<string, CostEstimate> {
    const out = new Map<string, CostEstimate>()
    for (const t of totals) out.set(t.key, { usd: 0, pricedRequests: 0, totalRequests: t.requests })
    for (const entry of perModel) {
        const priced = entry.providers
            .map(p => ({ ...p, price: findModelPrice(table, p.provider, entry.model) }))
            .filter(p => p.price)
        const weightSum = priced.reduce((s, p) => s + Math.max(0, p.requests), 0)
        if (priced.length === 0) continue
        for (const g of entry.groups) {
            let usd = 0
            for (const p of priced) {
                const share = weightSum > 0 ? Math.max(0, p.requests) / weightSum : 1 / priced.length
                usd += share * estimateCost(p.price!, g, reasoningIncludedInOutput(p.provider, entry.model))
            }
            const cur = out.get(g.key) ?? { usd: 0, pricedRequests: 0, totalRequests: g.requests }
            cur.usd += usd
            cur.pricedRequests += g.requests
            out.set(g.key, cur)
        }
    }
    return out
}

/** "$1.23", or more digits for sub-cent amounts. */
export function formatUsd(usd: number): string {
    if (!Number.isFinite(usd)) return '—'
    if (usd === 0) return '$0.00'
    if (usd < 0.01) return `$${usd.toFixed(4)}`
    if (usd < 1000) return `$${usd.toFixed(2)}`
    return `$${Math.round(usd).toLocaleString('en-US')}`
}

/** Formats USD either as USD or converted KRW (`₩1,234`). */
export function formatCurrency(usd: number, currency: 'USD' | 'KRW', krwRate = 1400): string {
    if (!Number.isFinite(usd)) return '—'
    if (currency === 'USD') return formatUsd(usd)
    const rate = Number.isFinite(krwRate) && krwRate > 0 ? krwRate : 1400
    const krw = usd * rate
    if (krw === 0) return '₩0'
    if (krw < 10) return `₩${krw.toFixed(1)}`
    return `₩${Math.round(krw).toLocaleString('ko-KR')}`
}
