import { describe, expect, it } from 'vitest'
import { planRecall } from './recallPlan'
import { cleanMemory, parseCardSuggestions, readBook, recentScenes, sourceOf, type MemoryCard } from './memoryBook'
import { rankEvidence } from './recall'
import type { Chat, Message } from '../../storage/databaseTypes'
import type { OpenAIChat } from '../index.svelte'

const line = (id: string, data: string): Message => ({ chatId: id, role: 'char', data })
const history = (rows: Message[]): OpenAIChat[] => rows.map(m => ({ memo: m.chatId, role: 'assistant', content: m.data }))
const card: MemoryCard = {
    id: '1', kind: 'relationship', state: 'pinned', title: 'Alice', text: 'Alice and Min are sisters.',
    keywords: ['rabbit'], sources: [], updated: 1,
}
async function run(cards: MemoryCard[], message = [line('a', 'Hello')], excluded: string[] = [], budget?: number) {
    return planRecall({ history: history(message), costs: [50], context: 18000, remaining: 600, mode: 'balanced',
        model: 'claude', cut: 0, marks: { postMemory: { cards, excluded, budget }, message },
        measure: async text => text.length, alive: () => true })
}
describe('PostMemory notebook', () => {
    it('keeps whole pinned facts even when chat fits, never an incomplete claim', async () => {
        expect((await run([card])).content).toContain('sisters')
        expect((await run([card], undefined, [], 80)).content).toBe('')
        expect((await run([{ ...card, state: 'archived' }])).content).toBe('')
    })
    it('matches a private alias without exposing it to the model', async () => {
        const note: MemoryCard = { ...card, state: 'related' }
        expect((await run([note])).content).toBe('')
        const result = await run([note], [line('a', 'White rabbit')])
        expect(result.content).toContain('sisters')
        expect(result.content).not.toContain('rabbit')
    })
    it('suppresses sources on edits, switches, branch cuts, muting, comments and deletes', async () => {
        const original = line('a', 'hi')
        const note = { ...card, sources: [sourceOf(original)] }
        expect((await run([note], [original])).content).toContain('sisters')
        expect((await run([note], [original], ['a'])).content).toBe('')
        for (const rows of [[line('a', 'other')], [line('b', 'hi')], [original, original],
            [{ ...original, disabled: true }], [{ ...original, isComment: true }], [original, { ...line('b', 'cut'), disabled: 'allBefore' as const }]]) {
            expect((await run([note], rows)).content).toBe('')
        }
    })
    it('rejects invalid AI provenance and ignores untrusted settings', () => {
        const chat = { message: [line('a', 'hi'), { ...line('b', 'note'), isComment: true }, line('c', 'bye')] } as Chat
        const scenes = recentScenes(chat)
        const cards = parseCardSuggestions([{ ...card, turns: [1] }, { ...card, turns: [2] }, { ...card, turns: [22] }], scenes, () => 'new')
        expect(cards).toHaveLength(1)
        expect(cards[0]).toMatchObject({ state: 'related', id: 'new', sources: [sourceOf(chat.message[0])] })
        expect(readBook({ cards: [null, { ...card, sources: [{}] }] } as any).cards).toEqual([])
        expect(cleanMemory('<Thoughts>private</Thoughts> x{{var::a}}')).toBe('x')
    })
    it('reuses an index only for the same input, respecting edited aliases and numeric or CJK probes', async () => {
        const marks = { bookmarks: ['10'], bookmarkNames: { '10': 'orchestra' }, postMemory: { cards: [], excluded: [] as string[] } }
        const rows = history(Array.from({ length: 501 }, (_, i) => line(String(i), 'usual city streets')))
        rows[3].content = '온실에서 잃어버린 열쇠'
        rows[5].content = '図書館の鍵'
        rows[7].content = 'number 7'
        for (const [text, at] of [['온실 열쇠', 3], ['の鍵', 5], ['7', 7], ['orchestra', 10]] as const) {
            rows[500].content = text
            expect((await rankEvidence(rows, 500, marks, 4))[0]?.at).toBe(at)
        }
        marks.bookmarkNames['10'] = 'piano'
        expect(await rankEvidence(rows, 500, marks, 4)).toEqual([])
        rows[3].content = 'orchestra concert'
        expect((await rankEvidence(rows, 500, marks, 4))[0].at).toBe(3)
        marks.postMemory.excluded.push('3')
        expect(await rankEvidence(rows, 500, marks, 4)).toEqual([])
    })
})
