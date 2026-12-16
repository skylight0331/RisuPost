import { describe, expect, it, vi } from 'vitest'
import { sourceOf, type MemoryCard } from '../memoryBook'
import type { Chat, Message } from '../../../storage/databaseTypes'
import { broadClues, strongClues, dimensions, maxPerDocument, noteInput, noteKey, semanticQuery, splitPassages, turnKey, turnStamp } from './documents'
import { planIndex } from './indexPlan'
import { compress, nearest, prepareCorpus, validateDocs } from './vectors'
import { planRecall } from '../recallPlan'
import { lookupMeaning } from '../recallFusion'
import type { OpenAIChat } from '../../index.svelte'

function row(chatId: string, data: string, extra?: Partial<Message>): Message {
    return { chatId, data, role: 'char', ...extra }
}
const current: MemoryCard = { id: 'now', text: '상자는 다락방에 있다.', title: '위치', updated: 1, keywords: [],
    kind: 'fact', state: 'related', sources: [] }
const muted: MemoryCard = { ...current, id: 'mute', knownBy: ['Mia'], sources: [sourceOf(row('secret','비밀'))] }
const room = (...message: Message[]) => ({ id: 'c', message,
    postMemory: { cards: [current, muted], excluded: ['mute'] } } as Chat)
const alive = () => true

describe('device-only indexing', () => {
    it('indexes only non-ambiguous, visible sources and validated notes from the current branch', async () => {
        const chat = room(row('cut', '이전'), row('barrier','', { disabled: 'allBefore' }),
            row('mute','금지'), row('secret','비밀'), row('disabled', '제외', { disabled: true }),
            row('comment', '제외', { isComment: true }), row('a', '허용'), row('same','1'), row('same','2'),
            row('user','<think>private</think>안녕', { role: 'user' }))
        const first = await planIndex(chat, [], alive)
        expect(first.inputs.map(r => r.text)).toEqual(['위치 · 상자는 다락방에 있다.', '안녕', '허용'])
        const entries = first.inputs.map(r => [r.key, r.stamp, r.parts] as [string, string, number])
        const reused = await planIndex(chat, entries, alive)
        expect(reused).toMatchObject({ unchanged: 3, remove: [], inputs: [] })
        chat.message.at(-1).role = 'char'
        chat.postMemory.excluded.push('a')
        const changed = await planIndex(chat, entries, alive)
        expect(changed.unchanged).toBe(1)
        expect(changed.remove.sort()).toEqual([turnKey('user'), turnKey('a')].sort())
        expect(changed.inputs).toMatchObject([{ key: turnKey('user'), text: '안녕' }])
        expect(await planIndex(chat, entries, () => false)).toBeNull()
    })

    it('prioritizes notes and bookmarks, bounds huge pastes and handles Unicode passages', async () => {
        const chat = room(row('a','bookmarked'), row('b','ordinary'), row('c','y'.repeat(260000)))
        chat.bookmarks = ['a']
        const index = await planIndex(chat, [], alive, 2)
        expect(index.inputs.map(c => c.key)).toEqual([noteKey('now'), turnKey('a')])
        expect(index.skipped).toBe(2)
        const paste = '👩🌟안녕하세요.'.repeat(4000)
        const parts = splitPassages(paste)
        expect(parts).toHaveLength(maxPerDocument)
        expect(parts.at(-1).end).toBe(paste.length)
        for (const part of parts) {
            expect(part.end - part.start).toBeLessThanOrEqual(381)
            expect(paste.slice(part.start, part.end)).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/)
        }
        const short = splitPassages('가나다라. '.repeat(300))
        expect(short.slice(1).every((p, i) => p.start < short[i].end && p.start > short[i].start)).toBe(true)
        expect(splitPassages('')).toEqual([])
    })

    it('limits chat injection on weak or near-tied guesses while retaining clear outliers', () => {
        const hits = (...scores: number[]) => scores.map(score => ({ key: 'a', stamp: '', score, start: 0, end: 1 }))
        expect(strongClues(hits())).toEqual([])
        expect(strongClues(hits(.28))).toEqual([])
        expect(strongClues(hits(.37,.36))).toEqual([])
        expect(strongClues(hits(.47,.44,.43))).toEqual([])
        expect(strongClues(hits(.33))).toEqual([])
        expect(strongClues(hits(.33,.29))).toEqual([])
        expect(strongClues(hits(.33,.20))).toHaveLength(1)
        expect(strongClues(hits(.41,.36))).toHaveLength(1)
        expect(strongClues(hits(.55,.54,.53))).toHaveLength(2)
        expect(broadClues(hits(.21,.2,.19))).toEqual([])
        expect(broadClues(hits(.42,.41,.41,.41,.4,.4,.39,.39))).toEqual([])
        expect(broadClues(hits(.31,.29,.28,.21))).toHaveLength(3)
        expect(broadClues(hits(.72,.6,.35))).toHaveLength(1)
    })

    it('uses compact vectors and rejects damaged or missing data without returning text', () => {
        const v = new Float32Array(dimensions)
        v[11] = 1
        const entity = { key: turnKey('id'), stamp: turnStamp('char', 'private'), parts: [{ start: 3, end: 19, v: compress(v) }] }
        const docs = validateDocs([null, { ...entity, key: 'plain' }, { ...entity, key: turnKey('x'), parts: [{ v }] }, entity])
        expect(docs.size).toBe(1)
        expect(nearest(prepareCorpus(docs.values()), v)).toEqual([
            { key: entity.key, stamp: entity.stamp, start: 3, end: 19, score: .4 },
        ])
        const corpus = prepareCorpus([entity])
        expect(nearest(corpus, v, 0)).toEqual([])
        expect(nearest(corpus, new Float32Array(dimensions))).toEqual([])
        expect(nearest(corpus, new Float32Array(20))).toEqual([])
        expect(() => compress(new Float32Array(2))).toThrow()
        expect(() => compress(new Float32Array(dimensions))).toThrow()
        v[20] = NaN
        expect(nearest(corpus, v)).toEqual([])
        expect(() => compress(v)).toThrow()
    })
})

describe('recall-time revalidation', () => {
    function request() {
        const old = row('old', '단풍잎이 펄럭였다.')
        const history: OpenAIChat[] = [
            { role: 'assistant', content: old.data, memo: old.chatId },
            ...Array.from({ length: 7 }, (_, i) => ({ role: 'user' as const, content: '…', memo: 'm' + i })),
            { role: 'user', content: '서리가 내리기 전에는?', memo: 'question' },
        ]
        const note = noteInput(current)
        return {
            marks: room(old), history, costs: history.map(() => 20), mode: 'balanced' as const,
            cut: 1, model: 'gpt', alive, remaining: 500, context: 32_000, measure: async (text: string) => text.length,
            semantic: async () => ({ state: 'ready' as const, hits: [
                { key: turnKey(old.chatId), stamp: turnStamp('assistant', old.data), start: 0, end: old.data.length, score: .82 },
                { key: note.key, stamp: note.stamp, start: 0, end: 8, score: .72 },
            ] }),
        }
    }
    it('retrieves eligible words only once, allowing for edits, summaries, and the context window', async () => {
        const req = request()
        const result = await planRecall(req)
        expect(result.selected.map(s => s.reason)).toEqual(['semantic', 'semantic'])
        expect(result.content).toContain('단풍잎')
        expect(result.content).toContain('상자')
        expect((await planRecall({ ...req, summary: result.content })).content).toBe('')
        expect((await planRecall({ ...req, cut: 0 })).content).not.toContain('단풍잎')
        expect((await planRecall({ ...req, remaining: 1 })).content).toBe('')
        req.marks.postMemory.cards[0] = { ...current, text: '상자가 사라졌다.' }
        req.history[0].content += ' 수정'
        expect((await planRecall(req)).content).toBe('')
    })
    it('does not use an indexed turn across speakers, duplicate ids, or exclusions', async () => {
        const req = request()
        req.marks.postMemory.cards = []
        req.history[0].role = 'user'
        expect((await planRecall(req)).content).toBe('')
        req.history[0].role = 'assistant'
        req.history[2].memo = 'old'
        expect((await planRecall(req)).content).toBe('')
        req.history[2].memo = 'other'
        req.marks.postMemory.excluded.push('old')
        expect((await planRecall(req)).content).toBe('')
    })
    it('avoids trivial prompts and falls back to normal search after an error or timeout', async () => {
        expect(semanticQuery('계속해줘')).toBe('')
        expect(semanticQuery('<think>anything</think>...')).toBe('')
        const offline = vi.fn().mockRejectedValue(Error('offline'))
        expect(await lookupMeaning('continue', offline)).toBeUndefined()
        expect(offline).not.toHaveBeenCalled()
        const req = request()
        req.history.at(-1).content = '다락방에 있는 상자는?'
        const fallback = await planRecall({ ...req, semantic: offline })
        expect(fallback.meaning).toBe('unavailable')
        expect(fallback.content).toContain('상자')
        const late = await planRecall({ ...req, semantic: async () => ({ hits: [], state: 'timeout' }) })
        expect(late.content).toEqual(fallback.content)
    })
})
