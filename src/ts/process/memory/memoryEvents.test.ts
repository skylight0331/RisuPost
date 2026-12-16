import { describe, expect, it } from 'vitest'
import type { Chat, Message } from '../../storage/databaseTypes'
import { eventCoverage, eventLine, eventPassages, pastEvents } from './memoryEvents'
import { locateSources, memoryTimeline, normalizeCard, sourceOf, type MemoryCard } from './memoryBook'
import { approveDrafts, enqueueSuggestions, extractionPrompt, topicKey } from './memorySuggestions'
import { exportCards, parseCards, importCards } from './memoryTransfer'
import { reviewCurrent } from './memoryReview'
import { previewRecall } from './previewRecall'
import { noteInput, turnKey, turnStamp } from './semantic/documents'

function message(id: string, text: string, extra: Partial<Message> = {}): Message {
    return { chatId: id, role: 'char', data: text, ...extra }
}
function note(m: Message, props: Partial<MemoryCard> = {}): MemoryCard {
    return { id: 'note-' + m.chatId, kind: 'scene', state: 'related', title: '본부', text: m.data,
        sources: [sourceOf(m)], keywords: [], updated: 2, ...props }
}
const yes = () => true
function fixture() {
    const rows = [
        message('earlier', '초대장'), message('cut', 'cut', { disabled: 'allBefore' }),
        message('a', '기차를 기다렸다.'), message('b', '첫 번째 역에서 출발했다.'),
        message('u', '다음으로', { role: 'user' }), message('c', '언덕의 본부에 도착했다.'),
        message('d', '보이지 않는 곳', { disabled: true }), message('e', 'comment', { isComment: true }),
        message('f', '잊어 버릴 것'), message('g', '[OOC: 점검]', { role: 'user' }), message('h', '답변입니다.'),
        message('x', 'duplicate'), message('x', 'duplicate again'), message('z', '아직 검토 중이다.'),
        message('j', '본부를 항구로 옮겼다.'), message('k', '숨겨진 이야기'), message('l', '마지막 밤이다.'),
    ]
    return { message: rows, postMemory: { cards: [note(rows[3]), note(rows[14]), note(rows[15], { knownBy: ['Bo'] })],
        excluded: ['f'], pending: [note(rows[13])], reviewed: { ...sourceOf(rows[14]), offset: 0 } } } as Chat
}

describe('historical event repair', () => {
    it('finds only eligible uncited replies and limits internal gaps to the interval between linked replies', async () => {
        const chat = fixture()
        const result = await eventCoverage(chat, yes)
        expect(result).toMatchObject({ total: 6, linked: 2, queued: 1, gaps: [{ id: 'c', at: 5 }] })
        expect(result.available.map(x => x.id)).toEqual(['a','c','l'])
        chat.message[3].data = '리롤'
        const reroll = await eventCoverage(chat, yes)
        expect(reroll.gaps).toEqual([])
        expect(reroll.available.map(x => x.id)).toContain('b')
        expect(await eventCoverage(chat, () => false)).toBeNull()
        chat.isStreaming = true
        expect(await eventCoverage(chat, yes)).toBeNull()
    })
    it('isolates each selected reply, validates it again and never advances the forward cursor', async () => {
        const chat = fixture()
        const turn = (await eventCoverage(chat, yes)).gaps[0]
        const line = eventLine(chat, turn)!
        const before = structuredClone(chat.postMemory)
        const prompt = extractionPrompt([line], true, true)
        expect(prompt[0].content).toContain('historical events')
        expect(prompt[1].content).toContain('언덕')
        expect(prompt[1].content).not.toContain('항구')
        expect(reviewCurrent(chat, [line])).toBe(true)
        const notes = eventPassages([line], () => 'proposed')
        expect(notes[0]).toMatchObject({ kind: 'event', pastEvent: true, text: '언덕의 본부에 도착했다.' })
        expect(topicKey({ ...notes[0], title: '본부' })).toBe('')
        expect(enqueueSuggestions(chat, notes)).toMatchObject({ added: 1, full: 0 })
        expect((await eventCoverage(chat, yes)).gaps).toEqual([])
        expect(chat.postMemory.cards).toEqual(before.cards)
        expect(chat.postMemory.reviewed).toEqual(before.reviewed)
        const found = locateSources(chat.message, chat.postMemory.pending)
        expect(approveDrafts(chat.postMemory, found, chat.message).accept).toContainEqual(notes[0])
        chat.message.push({ ...chat.message[5] })
        expect(reviewCurrent(chat, [line])).toBe(false)
        chat.message.pop()
        chat.message[5].data = '대신 강변을 지나갔다.'
        expect(reviewCurrent(chat, [line])).toBe(false)
        expect(eventLine(chat, { ...turn, id: 'different' })).toBeNull()
    })
    it('prevents older events from replacing state, becoming tasks or reviving superseded quotes', async () => {
        const chat = fixture()
        const row = chat.message[5]
        const current = note(chat.message[14])
        const [event] = pastEvents([note(row, { phase: 'open', state: 'pinned', series: current.id, updated: 500 })], sourceOf(row))
        expect(pastEvents([current], sourceOf(row))).toEqual([])
        expect(event).toMatchObject({ kind: 'event', state: 'related', pastEvent: true })
        expect(event.phase).toBeUndefined()
        expect(event.series).toBeUndefined()
        expect(normalizeCard({ ...event, state: 'pinned' })).toBeNull()
        expect(normalizeCard({ ...event, kind: 'person' })).toBeNull()
        expect(normalizeCard({ ...event, sources: [] })).toBeNull()
        const prior = note(row, { id: 'retired' })
        const cards = [prior, { ...current, series: prior.id }, event]
        expect(memoryTimeline(cards).retired.has(row.chatId)).toBe(true)
        let n = 0
        const copy = importCards({ cards: [] }, parseCards(exportCards({ cards })), () => 'id'+ ++n)
        expect(copy.at(-1).pastEvent).toBe(true)
        chat.postMemory = { cards: [current, event] }
        const semantic = async () => ({ state: 'ready' as const, hits: [
            { ...noteInput(event), score: .96, start: 0, end: 6 },
            { key: turnKey(row.chatId), stamp: turnStamp('assistant', row.data), score: .93, start: 0, end: row.data.length },
        ] })
        const hits = await previewRecall(chat, '지금 본부는 어디야?', yes, semantic)
        expect(hits.some(r => r.cardId === current.id)).toBe(true)
        expect(hits.some(r => r.text.includes('언덕'))).toBe(false)
        const past = await previewRecall(chat, '처음 본부는 어디였지?', yes, semantic)
        expect(past.some(r => r.cardId === event.id && r.text.includes('past event'))).toBe(true)
    })
})
