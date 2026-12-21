import { describe, expect, it, vi } from 'vitest'
import {
    compactModelsDevCatalog,
    computeCacheMetrics,
    estimateCost,
    estimateGroupCosts,
    estimateUsageCost,
    findModelPrice,
    formatCurrency,
    formatUsd,
    type PriceTable,
} from './usagePricing'

// A small fixed sample shaped like https://models.dev/api.json (USD per 1M
// tokens). The tests never reach the network.
const SAMPLE_CATALOG = {
    openai: {
        id: 'openai', name: 'OpenAI', npm: '@ai-sdk/openai',
        models: {
            'gpt-5': { id: 'gpt-5', name: 'GPT-5', cost: { input: 1.25, output: 10, cache_read: 0.125 } },
            'gpt-4o-2024-08-06': { id: 'gpt-4o-2024-08-06', name: 'GPT-4o', cost: { input: 2.5, output: 10, cache_read: 1.25 } },
            'text-embedding-free': { id: 'text-embedding-free', name: 'no cost' },
        },
    },
    anthropic: {
        id: 'anthropic', name: 'Anthropic', npm: '@ai-sdk/anthropic',
        models: {
            'claude-sonnet-4-5': { id: 'claude-sonnet-4-5', cost: { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 } },
        },
    },
    google: {
        id: 'google', name: 'Google', npm: '@ai-sdk/google',
        models: {
            'gemini-2.5-pro': {
                id: 'gemini-2.5-pro',
                cost: {
                    input: 1.25, output: 10, cache_read: 0.31,
                    tiers: [{ input: 2.5, output: 15, cache_read: 0.625, tier: { type: 'context', size: 200000 } }],
                },
            },
        },
    },
    openrouter: {
        id: 'openrouter', name: 'OpenRouter', npm: '@openrouter/ai-sdk-provider',
        models: {
            'anthropic/claude-sonnet-4.5': { id: 'anthropic/claude-sonnet-4.5', cost: { input: 3.3, output: 16.5 } },
        },
    },
    'nano-gpt': {
        id: 'nano-gpt', name: 'NanoGPT', npm: '@ai-sdk/openai-compatible',
        models: { 'deepseek-chat': { id: 'deepseek-chat', cost: { input: 0.2, output: 0.8 } } },
    },
    'broken': { id: 'broken', name: 'x', npm: 'x', models: { m: { cost: { input: 'a', output: 1 } } } },
}

const table = compactModelsDevCatalog(SAMPLE_CATALOG) as PriceTable

const M = 1_000_000

describe('compactModelsDevCatalog', () => {
    it('keeps only priced models and their rate fields', () => {
        expect(Object.keys(table).sort()).toEqual(['anthropic', 'google', 'nano-gpt', 'openai', 'openrouter'])
        expect(table.openai['text-embedding-free']).toBeUndefined()
        expect(table.anthropic['claude-sonnet-4-5']).toEqual({ input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 })
        expect(table.google['gemini-2.5-pro'].tiers?.[0].tier.size).toBe(200000)
    })

    it('rejects payloads that are not the catalog', () => {
        expect(compactModelsDevCatalog(null)).toBeNull()
        expect(compactModelsDevCatalog([])).toBeNull()
        expect(compactModelsDevCatalog({ a: { models: {} } })).toBeNull()
    })
})

describe('findModelPrice', () => {
    it('matches the provider list exactly and case-insensitively', () => {
        expect(findModelPrice(table, 'openai', 'gpt-5')?.input).toBe(1.25)
        expect(findModelPrice(table, 'OpenAI', 'GPT-5')?.input).toBe(1.25)
    })

    it('maps RisuPost provider ids onto models.dev ids', () => {
        expect(findModelPrice(table, 'nanogpt', 'deepseek-chat')?.input).toBe(0.2)
        expect(findModelPrice(table, 'vertex-gemini-native', 'gemini-2.5-pro')?.input).toBe(1.25)
    })

    it('uses the gateway price for a vendor/model id it lists', () => {
        expect(findModelPrice(table, 'openrouter', 'anthropic/claude-sonnet-4.5')?.input).toBe(3.3)
    })

    it('ignores a trailing snapshot date both ways', () => {
        expect(findModelPrice(table, 'anthropic', 'claude-sonnet-4-5-20250929')?.input).toBe(3)
        expect(findModelPrice(table, 'openai', 'gpt-4o')?.input).toBe(2.5)
    })

    it('falls back to first-party lists for unknown providers', () => {
        expect(findModelPrice(table, 'openai-compatible', 'gpt-5')?.input).toBe(1.25)
        expect(findModelPrice(table, null, 'claude-sonnet-4-5')?.input).toBe(3)
        expect(findModelPrice(table, 'vercel', 'anthropic/claude-sonnet-4-5')?.input).toBe(3)
    })

    it('returns undefined when nothing matches', () => {
        expect(findModelPrice(table, 'openai', 'my-local-llama')).toBeUndefined()
        expect(findModelPrice(table, 'openai', null)).toBeUndefined()
        expect(findModelPrice(null, 'openai', 'gpt-5')).toBeUndefined()
    })
})

describe('estimateCost', () => {
    it('bills uncached input, cached input and output at their own rates', () => {
        const price = table.anthropic['claude-sonnet-4-5']
        // 1M prompt of which 400k cached, 100k output
        const usd = estimateCost(price, { inputTokens: M, cachedTokens: 400_000, outputTokens: 100_000, reasoningTokens: 0 })
        expect(usd).toBeCloseTo(0.6 * 3 + 0.4 * 0.3 + 0.1 * 15, 10)
    })

    it('does not double count reasoning already inside the output count', () => {
        const price = table.openai['gpt-5']
        const withReasoning = estimateCost(price, { inputTokens: 0, cachedTokens: 0, outputTokens: M, reasoningTokens: 600_000 })
        expect(withReasoning).toBeCloseTo(10, 10)
    })

    it('adds reasoning reported separately (Gemini) at the output rate', () => {
        const usd = estimateUsageCost(table, 'google', 'gemini-2.5-pro', { inputTokens: 0, cachedTokens: 0, outputTokens: M, reasoningTokens: M, requests: 1 })
        expect(usd).toBeCloseTo(20, 10)
    })

    it('uses the reasoning rate when the list has one', () => {
        const usd = estimateCost({ input: 1, output: 10, reasoning: 2 }, { inputTokens: 0, cachedTokens: 0, outputTokens: M, reasoningTokens: 500_000 })
        expect(usd).toBeCloseTo(0.5 * 10 + 0.5 * 2, 10)
    })

    it('picks a context tier by the average prompt size per request', () => {
        const price = table.google['gemini-2.5-pro']
        const small = estimateCost(price, { inputTokens: 300_000, cachedTokens: 0, outputTokens: 0, reasoningTokens: 0, requests: 3 })
        const large = estimateCost(price, { inputTokens: 300_000, cachedTokens: 0, outputTokens: 0, reasoningTokens: 0, requests: 1 })
        expect(small).toBeCloseTo(0.3 * 1.25, 10)
        expect(large).toBeCloseTo(0.3 * 2.5, 10)
    })

    it('clamps nonsense token counts', () => {
        const price = table.openai['gpt-5']
        expect(estimateCost(price, { inputTokens: -5, cachedTokens: 99, outputTokens: NaN, reasoningTokens: 0 })).toBe(0)
    })

    it('bills Anthropic cache_write tokens at the cache_write rate', () => {
        const price = table.anthropic['claude-sonnet-4-5']
        // 1M total input: 200k uncached ($3), 300k cache_write ($3.75), 500k cache_read ($0.3)
        const usd = estimateCost(price, {
            inputTokens: M,
            cachedTokens: 500_000,
            cacheWriteTokens: 300_000,
            outputTokens: 0,
            reasoningTokens: 0,
        })
        expect(usd).toBeCloseTo(0.2 * 3 + 0.3 * 3.75 + 0.5 * 0.3, 10)
    })
})

describe('computeCacheMetrics & formatCurrency', () => {
    it('computes hit rate and USD saved from prompt caching', () => {
        const metrics = computeCacheMetrics(table, [
            { provider: 'anthropic', model: 'claude-sonnet-4-5', inputTokens: M, cachedTokens: 800_000, outputTokens: 10_000, reasoningTokens: 0, requests: 2 },
        ])
        expect(metrics.hitRate).toBeCloseTo(0.8, 10)
        // 800k cached * ($3.00 - $0.30) / 1M = $2.16 saved
        expect(metrics.savedUsd).toBeCloseTo(2.16, 10)
    })

    it('formats USD and KRW cleanly', () => {
        expect(formatCurrency(1.5, 'USD', 1400)).toBe('$1.50')
        expect(formatCurrency(1.5, 'KRW', 1400)).toBe('₩2,100')
        expect(formatCurrency(0.002, 'KRW', 1400)).toBe('₩2.8')
    })
})

describe('estimateGroupCosts', () => {
    it('sums priced models per group and flags groups with unpriced usage', () => {
        const costs = estimateGroupCosts(table, [
            {
                model: 'gpt-5',
                providers: [{ provider: 'openai', requests: 3 }],
                groups: [
                    { key: 'alice', requests: 2, inputTokens: M, cachedTokens: 0, outputTokens: 0, reasoningTokens: 0 },
                    { key: 'bob', requests: 1, inputTokens: 0, cachedTokens: 0, outputTokens: M, reasoningTokens: 0 },
                ],
            },
            {
                model: 'my-local-llama',
                providers: [{ provider: 'ollama', requests: 4 }],
                groups: [{ key: 'bob', requests: 4, inputTokens: M, cachedTokens: 0, outputTokens: M, reasoningTokens: 0 }],
            },
        ], [
            { key: 'alice', requests: 2 },
            { key: 'bob', requests: 5 },
            { key: '', requests: 1 },
        ])
        expect(costs.get('alice')).toEqual({ usd: 1.25, pricedRequests: 2, totalRequests: 2 })
        expect(costs.get('bob')).toEqual({ usd: 10, pricedRequests: 1, totalRequests: 5 })
        expect(costs.get('')).toEqual({ usd: 0, pricedRequests: 0, totalRequests: 1 })
    })

    it('weights a model served by two providers by their request share', () => {
        const costs = estimateGroupCosts(table, [{
            model: 'anthropic/claude-sonnet-4.5',
            providers: [{ provider: 'openrouter', requests: 1 }, { provider: 'anthropic', requests: 1 }],
            groups: [{ key: 'x', requests: 2, inputTokens: M, cachedTokens: 0, outputTokens: 0, reasoningTokens: 0 }],
        }], [{ key: 'x', requests: 2 }])
        // openrouter 3.3, anthropic list (vendor prefix + date-less id "claude-sonnet-4.5" does not exist → first-party miss)
        // so only openrouter is priced and carries the whole weight.
        expect(costs.get('x')?.usd).toBeCloseTo(3.3, 10)
    })
})

describe('formatUsd', () => {
    it('formats amounts', () => {
        expect(formatUsd(0)).toBe('$0.00')
        expect(formatUsd(0.00123)).toBe('$0.0012')
        expect(formatUsd(12.345)).toBe('$12.35')
        expect(formatUsd(12345.6)).toBe('$12,346')
    })
})

describe('network isolation', () => {
    it('the pure module does not fetch', () => {
        const spy = vi.spyOn(globalThis, 'fetch')
        estimateUsageCost(table, 'openai', 'gpt-5', { inputTokens: 1, cachedTokens: 0, outputTokens: 1, reasoningTokens: 0 })
        expect(spy).not.toHaveBeenCalled()
        spy.mockRestore()
    })
})
