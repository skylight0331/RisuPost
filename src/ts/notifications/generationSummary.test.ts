import { describe, expect, it } from 'vitest'
import {
    countWords, displayModelName, estimateGenerationCost, estimateTokens, formatCost, formatCount, formatDuration, shortModelName, summarizeError, summarizeGeneration,
    type GenerationRecord,
} from './generationSummary'

const rec = (over: Partial<GenerationRecord> = {}): GenerationRecord => ({
    id: 'g', chatKey: 'c', charName: 'Ann', model: 'openai/gpt-4o', startedAt: 1000, phase: 'responding', receivedChars: 0, ...over,
})

describe('summarizeGeneration', () => {
    it('uses the end time when finished, now otherwise', () => {
        expect(summarizeGeneration(rec({ endedAt: 4000, phase: 'done' }), 99_000).durationMs).toBe(3000)
        expect(summarizeGeneration(rec(), 2500).durationMs).toBe(1500)
    })

    it('rates output tokens over the receiving span (after the first chunk)', () => {
        const s = summarizeGeneration(rec({ firstChunkAt: 2000, endedAt: 6000, phase: 'done', outputTokens: 400, inputTokens: 1000 }), 0)
        expect(s.tokensPerSec).toBe(100)
        expect(s.totalTokens).toBe(1400)
        expect(s.charsPerSec).toBeUndefined()
    })

    it('falls back to characters per second without tokens', () => {
        const s = summarizeGeneration(rec({ firstChunkAt: 1000, receivedChars: 500 }), 3000)
        expect(s.charsPerSec).toBe(250)
        expect(s.tokensPerSec).toBeUndefined()
        expect(s.totalTokens).toBeUndefined()
    })

    it('gives no rate for a span too short to mean anything', () => {
        expect(summarizeGeneration(rec({ receivedChars: 50 }), 1100).charsPerSec).toBeUndefined()
    })
})

describe('estimateGenerationCost', () => {
    const table = { openai: { 'gpt-4o': { input: 2.5, output: 10 } } }
    it('prices known models from the cached list', () => {
        const usd = estimateGenerationCost(table, rec({ inputTokens: 1_000_000, outputTokens: 100_000 }))
        expect(usd).toBeCloseTo(3.5)
    })
    it('omits the cost without a list, without tokens or for an unknown model', () => {
        expect(estimateGenerationCost(null, rec({ outputTokens: 10 }))).toBeUndefined()
        expect(estimateGenerationCost(table, rec())).toBeUndefined()
        expect(estimateGenerationCost(table, rec({ model: 'my-local-model', outputTokens: 10 }))).toBeUndefined()
    })
    it('understands the custom endpoint label', () => {
        expect(estimateGenerationCost(table, rec({ model: 'custom-gpt-4o', outputTokens: 1_000_000 }))).toBeCloseTo(10)
    })
    it('prefers the wire model id over the label', () => {
        expect(estimateGenerationCost(table, rec({ model: 'My preset', modelId: 'gpt-4o', outputTokens: 1_000_000 }))).toBeCloseTo(10)
    })
})

describe('formatting', () => {
    it('durations', () => {
        expect(formatDuration(800)).toBe('0.8s')
        expect(formatDuration(12_345)).toBe('12.3s')
        expect(formatDuration(125_000)).toBe('2m 05s')
        expect(formatDuration(3_720_000)).toBe('1h 02m')
        expect(formatDuration(-5)).toBe('0.0s')
    })
    it('counts and costs', () => {
        expect(formatCount(987)).toBe('987')
        expect(formatCount(1234)).toBe('1,234')
        expect(formatCount(12_345)).toBe('12.3k')
        expect(formatCount(250_000)).toBe('250k')
        expect(formatCount(1_200_000)).toBe('1.2M')
        expect(formatCost(0.00123)).toBe('$0.0012')
        expect(formatCost(1.234)).toBe('$1.23')
        expect(formatCost(Number.NaN)).toBe('')
    })
    it('model names', () => {
        expect(shortModelName('anthropic/claude-x')).toBe('claude-x')
        expect(shortModelName('gpt-4o')).toBe('gpt-4o')
        expect(shortModelName('')).toBe('')
    })
})

describe('summarizeError', () => {
    it('strips fences and keeps the first line', () => {
        expect(summarizeError('```risuerror\nHTTP 429 Too Many Requests\nat foo (x.js:1)\n```')).toBe('HTTP 429 Too Many Requests')
    })
    it('prefers a JSON message field', () => {
        expect(summarizeError('{"error":{"message":"Invalid API key","code":401}}')).toBe('Invalid API key')
    })
    it('handles errors and empty values, and truncates', () => {
        expect(summarizeError(new Error('boom'))).toBe('boom')
        expect(summarizeError(null)).toBe('')
        expect(summarizeError('x'.repeat(400)).length).toBe(160)
    })
})

describe('displayModelName', () => {
    it('keeps only the main name', () => {
        expect(displayModelName('pluginmodel:::[PM] gemini-4-argon (Vertex AI 4)')).toBe('gemini-4-argon')
        expect(displayModelName('pluginmodel::[PM] gemini-4-argon (Vertex AI 4)')).toBe('gemini-4-argon')
        expect(displayModelName('[PM Batch] claude-opus-5 (Bedrock)')).toBe('claude-opus-5')
        expect(displayModelName('custom-openai/gpt-4o')).toBe('gpt-4o')
        expect(displayModelName('openrouter-anthropic/claude-sonnet-4.5')).toBe('claude-sonnet-4.5')
        expect(displayModelName('google/gemini-2.5-pro')).toBe('gemini-2.5-pro')
        expect(displayModelName('models/gemini-2.5-flash')).toBe('gemini-2.5-flash')
        expect(displayModelName('NanoGPT deepseek-v3 [SUB]')).toBe('deepseek-v3')
        expect(displayModelName('xcustom:::my-model')).toBe('my-model')
        expect(displayModelName('  gpt-4o  ')).toBe('gpt-4o')
        expect(displayModelName('My Preset (fast) (beta)')).toBe('My Preset')
        expect(displayModelName('claude-3-5-sonnet-20241022')).toBe('claude-3-5-sonnet-20241022')
    })

    it('falls back to the original when nothing would be left', () => {
        expect(displayModelName('(Vertex AI 4)')).toBe('(Vertex AI 4)')
        expect(displayModelName('[PM]')).toBe('[PM]')
        expect(displayModelName('')).toBe('')
        expect(displayModelName(undefined)).toBe('')
    })
})

describe('countWords', () => {
    it('counts Korean eojeol and English words by spaces', () => {
        expect(countWords('안녕하세요 오늘은 날씨가 맑네요.')).toBe(4)
        expect(countWords('Hello there,  world\nagain')).toBe(4)
        expect(countWords('')).toBe(0)
        expect(countWords(undefined)).toBe(0)
    })
    it('counts each Han / kana character and skips markup tags', () => {
        expect(countWords('你好世界')).toBe(4)
        expect(countWords('<p>하나 둘</p> <b>셋</b>')).toBe(3)
    })
})

describe('estimateTokens', () => {
    it('is about a quarter of ASCII characters and one per other character', () => {
        expect(estimateTokens('a'.repeat(400))).toBe(100)
        expect(estimateTokens('가'.repeat(100))).toBe(90)
        expect(estimateTokens('')).toBe(0)
        expect(estimateTokens('a')).toBe(1)
    })
})
