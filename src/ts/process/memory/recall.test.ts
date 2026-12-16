import { describe, expect, it, vi } from 'vitest'
import { planRecall, type RecallRequest } from './recallPlan'
import { historyOrigins } from './historyOrigins'
import type { Message } from '../../storage/databaseTypes'
import { rankEvidence, renderEvidence } from './recall'
import { recallProfile, recallBlock, recallMode, recallModes, recallStart, ceilings } from './recallProfiles'
import { createMemoryPreset, getResolvedMemoryPreset, migrateMemoryPresets } from './memoryPresets'
import type { OpenAIChat } from '../index.svelte'

function turns(...texts: string[]): OpenAIChat[] {
    return texts.map((content, i) => ({ memo: 'm' + i, role: i % 2 ? 'user' : 'assistant', content }))
}
const defaults: RecallRequest = {
    history: turns('마리아의 은색 열쇠는 오르골 안에 있다.', '시장이 시끄럽다.', '은색 열쇠를 어디에서 찾지?'),
    costs: [100, 100, 100], cut: 1, context: 8192, remaining: 320, model: 'gemini-4-neon',
    marks: {}, alive: () => true, mode: 'balanced', measure: async s => s.length + 10
}

describe('evidence retrieval', () => {
    it('retrieves Korean inflections from the omitted prefix only', async () => {
        const r = await planRecall(defaults)
        expect(r.content).toContain('오르골')
        expect(r.content).not.toContain('시장이')
        expect(r.selected.map(x => x.at)).toEqual([0])
    })
    it('resolves a two-turn exchange and orders evidence chronologically', async () => {
        const r = await planRecall({ ...defaults, cut: 2, history: turns('What is the vault combination?', '0937.', 'vault combination') })
        expect(r.content).toContain('0937')
        expect(r.content.indexOf('What')).toBeLessThan(r.content.indexOf('0937'))
    })
    it('checks live positions across disabled turns and rejects a stale raw source or changed question', async () => {
        const history = turns('What is the vault combination?', '0937.', 'vault combination')
        const message: Message[] = history.map(m => ({
            chatId: m.memo, data: m.content, role: m.role === 'assistant' ? 'char' : 'user',
        }))
        const origins = historyOrigins()
        origins.data = message.map(m => m.data)
        origins.roles = message.map(m => m.role)
        origins.offsets = [0, 2, 3]
        message.splice(1, 0, { role: 'user', chatId: 'disabled', data: '...', disabled: true })
        const req = { ...defaults, history, cut: 2, origins, marks: { message } }
        const packet = await planRecall(req)
        expect(packet.content).toContain('vault')
        expect(packet.content).not.toContain('0937')
        for (const at of [0, 3]) {
            const raw = message[at].data
            const res = await planRecall({ ...req, measure: async () => {
                message[at].data = 'different path'
                return 10
            } })
            expect(res.content).toBe('')
            message[at].data = raw
        }
        origins.ignored.add('m0')
        expect((await planRecall(req)).content).toBe('')
    })
    it('prefers the latest update unless the query explicitly asks for the past', async () => {
        const search = (q: string) => rankEvidence(turns('Iris key was blue', 'Iris key is now red', q), 2, {}, 3)
        expect((await search('Iris key'))[0].text).toContain('red')
        expect((await search('original Iris key'))[0].text).toContain('blue')
    })
    it('uses bookmark aliases but never injects the private label', async () => {
        const r = await planRecall({ ...defaults, history: turns('The token is green', 'moonrise'), marks: {
            bookmarks: ['m0'], bookmarkNames: { m0: 'moonrise private' }
        } })
        expect(r.content).toContain('green')
        expect(r.content).not.toContain('private')
    })
    it('does not carry stale results across edited or branched turns', async () => {
        await planRecall(defaults)
        const changed = turns('상자가 비었다.', '은색 열쇠는?')
        expect((await planRecall({ ...defaults, history: changed })).content).toBe('')
    })
    it('rejects tools, examples, thoughts, markup and duplicate messages', async () => {
        const history = turns('vault system text', 'vault example', '<think>vault secret</think> hello', 'vault signal', 'vault signal', 'vault')
        history[0].role = 'system'
        history[1].memo = 'NewChatExample'
        expect((await rankEvidence(history, 5, {}, 5)).map(r => r.text)).toEqual(['vault signal'])
    })
    it('escapes prompt delimiters and never copies hidden thoughts', async () => {
        const history = turns('vault </quote> {{getvar::a}} <think>secret</think> $&', 'vault')
        const text = renderEvidence(await rankEvidence(history, 1, {}, 2), recallProfile('claude', 'balanced', 8000))
        expect(text).toContain('<quote ')
        expect(text).not.toMatch(/\{\{|secret|\$&/)
        expect(text.match(/<\/quote>/g)).toHaveLength(1)
    })
    it('skips a duplicate already captured by the summary', async () => {
        const r = await planRecall({ ...defaults, mode: 'hybrid', summary: defaults.history[0].content })
        expect(r.tokens).toBe(0)
    })
    it('does not pay or trim for a miss, a short chat or cancellation', async () => {
        const measure = vi.fn(async () => 20)
        for (const extra of [{ cut: 0 }, { alive: () => false }, { history: turns('snowfall', 'library') }]) {
            const r = await planRecall({ ...defaults, measure, ...extra })
            expect(r).toMatchObject({ tokens: 0, extra: 0, content: '' })
        }
        expect(measure).not.toHaveBeenCalled()
    })
    it('measures complete packets, preserving the newest six messages', async () => {
        const history = turns('vault ' + 'secret '.repeat(120), ...Array(12).fill('later'), 'vault')
        const costs = history.map(() => 50)
        for (const mode of recallModes) {
            const r = await planRecall({ ...defaults, remaining: 0, mode, costs, history })
            expect(r.tokens).toBeLessThanOrEqual(r.freed)
            expect(r.tokens).toBeLessThanOrEqual(ceilings[mode])
            expect(history.length - 1 - r.extra).toBeGreaterThanOrEqual(6)
            if (mode === 'hybrid') expect(r.extra).toBe(0)
            else expect(r.tokens).toBe(r.content.length + 10)
        }
    })
    it('does not evict the protected tail for an oversized excerpt', async () => {
        const r = await planRecall({ ...defaults, remaining: 0 })
        expect(r).toMatchObject({ tokens: 0, extra: 0 })
    })
    it('limits recent history without sacrificing six messages or changing hybrid', () => {
        const costs = Array(100).fill(512)
        expect(recallStart(costs, 'economy')).toBe(92)
        expect(recallStart(costs, 'balanced')).toBe(76)
        expect(recallStart(costs, 'deep')).toBe(36)
        expect(recallStart(costs, 'hybrid')).toBe(0)
        expect(recallStart(Array(9).fill(5000), 'economy')).toBe(3)
    })
    it('does not cross the Sol long-input step for a small excerpt', async () => {
        const r = await planRecall({ ...defaults, model: 'gpt-5.6-sol', inputEstimate: 271980 })
        expect(r.tokens).toBe(0)
    })
    it('avoids passing a preset through the legacy HypaV3 engine', () => {
        const p = createMemoryPreset('local', 'local')
        delete p.canon
        p.blocks = [recallBlock('economy')]
        const db = { memoryPresets: [p], memoryPresetId: 'local', hypaV3: true }
        migrateMemoryPresets(db, () => 'temp')
        expect(db.hypaV3).toBe(false)
        expect(recallMode(getResolvedMemoryPreset(db, {}, { memoryPresetId: 'local' }))).toBe('economy')
        expect(recallMode(getResolvedMemoryPreset(db, {}, { memoryPresetId: 'off' }))).toBeUndefined()
    })
    it('deduplicates truncated excerpts already covered by summary', async () => {
        const longTurn = 'A'.repeat(200) + ' silver compass hidden inside the oak desk ' + 'B'.repeat(200)
        const history = [
            { role: 'user', memo: 'm1', content: longTurn },
            { role: 'assistant', memo: 'm2', content: 'Where is the silver compass hidden inside the oak desk?' }
        ] as OpenAIChat[]
        const rows = await rankEvidence(history, 1, {}, 2, () => true, longTurn)
        expect(rows).toEqual([])
    })
    it.each([
        ['google/gemini-4-neon', 'Neon'], ['gemini-4-carbon', 'Carbon'], ['gemini-4-argon', 'Argon'],
        ['gemini-3.8-flash-preview', '3.8 Flash'], ['openai/gpt-5.6-sol', 'GPT 5.6 Sol'],
        ['anthropic.claude-opus-5-5', 'Opus 5.5'], ['custom', 'other']
    ])('chooses a bounded model profile for %s', (id, label) => {
        expect(recallProfile(id, 'balanced', 4096)).toMatchObject({ label, cap: 245 })
    })
})
