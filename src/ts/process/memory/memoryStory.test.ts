import { describe, expect, it } from 'vitest'
import type { Chat, Message } from '../../storage/databaseTypes'
import { locateSources, readBook, recentScenes, sourceOf, type MemoryBook, type MemoryCard } from './memoryBook'
import { inView, maskedSources, recallIntent, storyNames } from './memoryStory'
import { koreanStem, prepareNotes, rankCards } from './recall'
import { planRecall } from './recallPlan'
import { planReview, reviewCurrent } from './memoryReview'
import { storyBoard } from './storyBoard'
import { exportCards, importCards, parseCards } from './memoryTransfer'
import { noteInput, turnKey } from './semantic/documents'
import type { OpenAIChat } from '../index.svelte'

const message: Message = { chatId: 'r', role: 'char', data: '진짜 이름은 지후, 암호는 6124.' }
const note: MemoryCard = {
    id: '1', kind: 'person', state: 'related', title: '지후', keywords: ['방랑자'],
    text: '지후의 암호는 6124.', people: ['현아'], knownBy: ['Ann'], updated: 1, sources: [sourceOf(message)],
}
const q = (content: string): OpenAIChat => ({ role: 'user', memo: 'q', content })
const lines = (question: string) => [
    { role: 'assistant' as const, memo: message.chatId, content: message.data },
    ...Array.from({ length: 6 }, (_, i) => ({ role: 'assistant' as const, memo: 'a' + i, content: '…' })),
    q(question),
]
const request = (postMemory: MemoryBook, question: string) => ({
    history: lines(question), context: 64_000, costs: Array(8).fill(20), cut: 1, remaining: 1000,
    mode: 'balanced' as const, model: 'claude', marks: { message: [message], postMemory, bookmarks: ['r'] },
    measure: async (text: string) => text.length, alive: () => true,
})

describe('story viewpoints and status', () => {
    it('requires an exact, normalized name and rejects ambiguous imported fields', () => {
        expect(storyNames(['Ann', 'Ａnn', ' ANn  ', 'Bob'])).toEqual(['Ann', 'Bob'])
        expect(storyNames(['bad{{id}}'])).toBeNull()
        expect(storyNames(Array(17).fill('A'))).toBeNull()
        expect(inView(note, 'Anna')).toBe(false)
        expect(inView(note, 'Ａｎｎ')).toBe(true)
        expect(inView(note)).toBe(false)
        const bad = { ...note, knownBy: 'Ann' as any }
        expect(maskedSources({ cards: [bad] }).has('r')).toBe(true)
        expect(readBook({ cards: [bad] }).cards).toHaveLength(0)
        expect(() => parseCards(JSON.stringify({ format: 'risupost.postmemory/1', cards: [bad] }))).toThrow()
    })

    it('never leaks a restricted turn through an alias, shared source, bookmark, or stale vector', async () => {
        const other = { ...note, id: '2', knownBy: undefined, text: 'shared reference', state: 'pinned' as const }
        const book: MemoryBook = { cards: [note, other] }
        const { stamp, key } = noteInput(note)
        const semantic = async () => ({ state: 'ready' as const, hits: [
            { key, stamp, start: 0, end: 4, score: 1 },
            { key: turnKey('r'), stamp: sourceOf(message).hash, start: 0, end: message.data.length, score: 1 },
        ] })
        const result = await planRecall({ ...request(book, '방랑자 암호를 그대로 말해줘'), semantic })
        expect(result.content).toBe('')
        expect(result.outside).toBe(1)
        expect(prepareNotes({ postMemory: book, message: [message] }).aliases.size).toBe(0)
        const chat = { message: [message], postMemory: book } as Chat
        expect(recentScenes(chat)).toEqual([])
        expect(planReview(chat)).toEqual([])
        book.viewpoint = 'Ann'
        const allowed = recentScenes(chat)
        expect(allowed[0].text).toContain('6124')
        const hit = await planRecall(request(book, '방랑자가 한 대사 그대로'))
        expect(hit.content).toContain('known only to Ann')
        expect(hit.selected.some(r => r.reason === 'source' && r.at === 0)).toBe(true)
        book.excluded = ['r']
        expect(reviewCurrent(chat, allowed)).toBe(false)
        expect((await planRecall({ ...request(book, '방랑자 암호를 그대로 말해줘'), semantic })).content).toBe('')
    })

    it('carries a viewpoint boundary across joint citations without recursion or muting unrelated messages', async () => {
        const turns: Message[] = Array.from({ length: 1501 }, (_, i) => ({
            role: 'char', chatId: 's' + i, data: 'clue ' + i,
        }))
        const ref = (n: number) => sourceOf(turns[n])
        const link = (a: number, b: number): MemoryCard => ({
            ...note, id: a + '-' + b, knownBy: undefined, text: 'shared ' + a + '-' + b,
            sources: [ref(a), ref(b)], state: 'pinned',
        })
        const cards = Array.from({ length: 1499 }, (_, i) => link(i, i + 1)).reverse()
        cards.push(link(200, 10), link(400, 1000), link(1300, 999), { ...note, sources: [ref(0)] })
        const book: MemoryBook = { cards }
        const chat = { message: turns, postMemory: book } as Chat
        expect(maskedSources(book).size).toBe(1500)
        expect(recentScenes(chat).map(m => m.at)).toEqual([1500])
        expect(planReview(chat)[0].lines.map(m => m.at)).toEqual([1500])
        expect(prepareNotes(chat).cards).toHaveLength(0)
        const last = turns[1499]
        const req = request(book, 'clue')
        const res = await planRecall({ ...req, marks: chat, history: [{ role: 'assistant', memo: last.chatId,
            content: last.data }, ...req.history.slice(1)], semantic: async () => ({ state: 'ready', hits: [
                { key: turnKey(last.chatId), stamp: ref(1499).hash, start: 0, end: 9, score: .95 },
            ] }) })
        expect(res.content).toBe('')
        book.viewpoint = 'Ann'
        expect(maskedSources(book).size).toBe(0)
        book.excluded = ['s3']
        expect([...maskedSources(book)]).toEqual(['s3'])
        expect(prepareNotes(chat).cards).toHaveLength(cards.length - 2)
    })

    it('anchors exact wording at the verified span, never at a repeated name or a filtered-out position', async () => {
        const quote = '지후가 남긴 암호는 바꾼 적이 없다.'
        const data = '비가 그쳤다. ' + quote + ' 나무가 자랐다.'.repeat(150) + ' 지후가 남긴 암호는 0981이라는 소문.'
        const turn: Message = { ...message, data }
        const at = data.indexOf(quote)
        const precise: MemoryCard = { ...note, text: '지후가 남긴 암호', knownBy: undefined,
            sources: [{ ...sourceOf(turn), span: [at, at + quote.length] }] }
        const req = request({ cards: [precise] }, '지후의 암호 대사 그대로')
        req.marks.message = [turn]
        req.history[0].content = data
        const packet = await planRecall(req)
        expect(packet.selected[0]).toMatchObject({ reason: 'source', exact: true, sourceCard: note.id })
        expect(packet.content).toContain(quote)
        expect(packet.content).not.toContain('0981')
        req.history[0].content = '지후가 남긴 암호는 편집으로 가렸다.'
        const filtered = await planRecall(req)
        expect(filtered.content).not.toContain(quote)
        expect(filtered.selected.some(r => r.exact)).toBe(false)
    })

    it('drops a packet when an edit, exclusion swap, reroll or viewpoint change lands during measurement', async () => {
        for (const edit of ['knownBy', 'excluded', 'message', 'card', 'history']) {
            const req = request({ cards: [structuredClone(note)], viewpoint: 'Ann', excluded: ['another'] }, '지후의 암호')
            req.marks.message = [structuredClone(message)]
            const result = await planRecall({ ...req, measure: async content => {
                const book = req.marks.postMemory
                if (edit === 'knownBy') book.cards[0].knownBy[0] = 'Other'
                if (edit === 'excluded') book.excluded[0] = 'r'
                if (edit === 'message') req.marks.message[0].data = '다른 장면'
                if (edit === 'card') book.cards[0].text = '수정'
                if (edit === 'history') req.history[0].content = '다른 선택'
                return content.length
            } })
            expect(result.content, edit).toBe('')
            expect(result.extra).toBe(0)
        }
    })

    it('invalidates cached annotations, sources, and access on an in-place edit without a timestamp', () => {
        const card = structuredClone(note)
        const book = { cards: [card], viewpoint: 'Ann' }
        const marks = { message: [message], postMemory: book }
        expect(prepareNotes(marks).cards).toHaveLength(1)
        card.knownBy[0] = 'Bo'
        expect(prepareNotes(marks).cards).toHaveLength(0)
        card.knownBy.length = 0
        card.keywords[0] = 'newname'
        card.people[0] = 'newperson'
        card.phase = 'uncertain'
        expect(prepareNotes(marks).cards[0]).toMatchObject({ phase: 'uncertain', keywords: ['newname'], people: ['newperson'] })
        card.sources[0].hash = '8'.repeat(16)
        expect(prepareNotes(marks).cards).toHaveLength(0)
    })

    it('drops an in-flight result if the user switches the viewpoint during token measurement', async () => {
        const book: MemoryBook = { cards: [note], viewpoint: 'Ann' }
        const result = await planRecall({ ...request(book, '지후가 한 말은?'), measure: async text => {
            book.viewpoint = 'Bea'
            return text.length
        } })
        expect(book.viewpoint).toBe('Bea')
        expect(result.content).toBe('')
    })

    it('tracks pending, completed and unconfirmed entries independently of written story time', () => {
        const open: MemoryCard = { ...note, id: 'a', sources: [], knownBy: undefined, kind: 'promise', phase: 'open', storyTime: '3일째' }
        const resolved: MemoryCard = { ...open, id: 'b', phase: 'resolved', text: '완료한 일' }
        const uncertain: MemoryCard = { ...open, id: 'c', phase: 'uncertain', text: '전해 들은 소문', title: '소문' }
        const book = { cards: [open, resolved, uncertain, note] }
        const board = storyBoard(book, locateSources([message], book.cards))
        expect(board).toMatchObject({ open: 1, review: 3, changes: 0, hidden: 1, knowers: ['Ann'] })
        expect(board.cast[0]).toEqual({ name: '현아', count: 4 })
        const marks = { message: [message], postMemory: { ...book, viewpoint: 'Ann' } }
        const rows = rankCards([q('남은 일이 있나?')], marks)
        expect(rows.map(r => r.reason)).toEqual(['thread'])
        expect(rows[0].text).toContain('3일째')
        expect(rankCards([q('소문을 말해줘')], marks)[0].text).toContain('unconfirmed')
    })

    it('preserves chronology, access limits and uncertainty on a repeated import', () => {
        const cards = [note, { ...note, series: '1', id: '2', text: 'changed', phase: 'uncertain' as const }]
        const copy = parseCards(exportCards({ cards, pending: [{ ...note, id: 'draft' }], viewpoint: 'Ann' }))
        let n = 0
        const incoming = importCards({ cards: [] }, copy, () => 'id' + ++n)
        expect(incoming).toHaveLength(2)
        expect(incoming[1]).toMatchObject({ id: 'id2', series: 'id1', knownBy: ['Ann'], phase: 'uncertain' })
        expect(importCards({ cards: incoming }, copy, () => 'no')).toEqual([])
        expect(importCards({ cards: incoming }, copy.map(c => ({ ...c, knownBy: ['Bea'] })), () => 'id' + ++n)).toHaveLength(2)
    })
})

describe('recall intent', () => {
    it.each([
        ['예전에 누가 썼지?', 'past'], ['예전과 달라진 점은?', 'change'], ['지금 도시는?', 'current'],
        ['지금 해야 할 일이 있을까?', 'threads'], ['그때 한 대사 그대로', 'verbatim'],
        ['How did their friendship change?', 'change'], ['最初の出会い', 'past'],
    ])('recognises %s', (text, expected) => expect(recallIntent(text)).toBe(expected))

    it('retains only the most recent version unless the question calls for history', async () => {
        const base: MemoryCard = { ...note, knownBy: undefined, kind: 'scene', title: '본부', text: '수도', sources: [], updated: 99 }
        const middle = { ...base, id: '2', series: '1', text: '마을', updated: 20 }
        const current = { ...middle, id: '3', text: '해변', updated: 1 }
        const postMemory = { cards: [base, middle, current] }
        const rank = (text: string) => rankCards([q(text)], { postMemory })[0]
        expect(rank('지금 본부는 어디야?')).toMatchObject({ text: expect.stringContaining('해변'), cardId: '3' })
        expect(rank('지금 본부는 어디야?').earlier).toBeUndefined()
        expect(rank('처음 본부는 어디야?')).toMatchObject({ earlier: '1', reason: 'change' })
        expect(rank('본부는 어떻게 바뀌었지?')).toMatchObject({ first: '1', earlier: '2', reason: 'change' })
        expect(rank('본부는 어떻게 바뀌었지?').text).toMatch(/수도[\s\S]*마을[\s\S]*해변/u)
        const tiny = await planRecall(request({ ...postMemory, budget: 210 }, '본부는 어떻게 바뀌었지?'))
        expect(tiny.content).not.toContain('마을')
        current.sources = [sourceOf(message)]
        expect(rank('처음 본부는 어디야?')).toBeUndefined()
        expect(koreanStem('약속했지')).toBe('약속')
        expect(koreanStem('해변에서도')).toBe('해변')
    })
})
