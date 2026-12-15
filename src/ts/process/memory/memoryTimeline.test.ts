import { describe, expect, it } from 'vitest'
import { readBook, memoryTimeline, sourceOf, type MemoryCard } from './memoryBook'
import { exportCards, parseCards, importCards } from './memoryTransfer'
import { rankCards, rankEvidence } from './recall'
import type { Message } from '../../storage/databaseTypes'
import type { OpenAIChat } from '../index.svelte'

const message: Message[] = [
    { chatId: 'a', role: 'char', data: '윤하는 유리 온실에서 기다린다.' },
    { chatId: 'b', role: 'char', data: '윤하는 이제 역으로 이동했다.' },
    { chatId: 'c', role: 'user', data: '윤하가 지금 유리 온실에 있을까?' },
]
const history = message.map(m => ({ role: m.role === 'char' ? 'assistant' : 'user', content: m.data, memo: m.chatId })) as OpenAIChat[]
const old: MemoryCard = {id: 'greenhouse', title: '윤하의 위치', text: '온실에 있다.', state: 'pinned', keywords: [], updated: 9999,
    sources: [sourceOf(message[0])], kind: 'scene'}
const now: MemoryCard = {...old, id: 'station', series: old.id, text: '현재 역에 있다.', updated: 2, sources: [sourceOf(message[1])]}
const book = {cards: [old, now], excluded: ['hidden'], budget: 456}

describe('versioned facts', () => {
    it('prefers the reviewed revision over timestamps and hides the obsolete quote', async () => {
        const marks = { postMemory: book, message }
        expect(rankCards(history, marks).map(c => c.cardId)).toEqual(['station'])
        expect(await rankEvidence(history, 2, marks, 6)).not.toContainEqual(expect.objectContaining({ at: 0 }))
        const stale = message.map(m => m.chatId === 'b' ? {...m, data: 'rewritten'} : m)
        expect(rankCards(history, {...marks, message: stale})).toEqual([])
        expect(rankCards(history, { message, postMemory: { cards: [old, {...now, state: 'archived'}] } })[0]?.cardId).toBe(old.id)
    })
    it('keeps unrelated sources even if a past revision cited them', () => {
        expect(memoryTimeline([old, now, {...old, id: 'different'}]).retired.size).toBe(0)
        expect(memoryTimeline([old, now]).retired.has('a')).toBe(true)
    })
    it('does not let malformed entries create duplicate keyed rows', () => {
        expect(readBook({ cards: [old, old] }).cards).toHaveLength(1)
        expect(() => parseCards(JSON.stringify({format:'risupost.postmemory/1', cards:[old,old]}))).toThrow()
        expect(() => parseCards('{"cards":[]}')).toThrow()
    })
    it('transfers versions and immutable links without touching preferences or sending raw turns', () => {
        const json = exportCards(book)
        expect(json).not.toContain('hidden')
        expect(json).not.toContain('budget')
        expect(json).not.toContain(message[0].data)
        const parsed = parseCards(json)
        let n = 0
        const uuid = () => 'new-' + (++n)
        const cards = importCards({cards: []}, parsed, uuid)
        expect(cards[1].series).toEqual(cards[0].id)
        expect(cards[0].id).not.toEqual(old.id)
        expect(rankCards(history, {postMemory: {cards}, message})).toMatchObject([{cardId: 'new-2'}])
        expect(importCards({cards}, parsed, uuid)).toEqual([])
        expect(importCards({cards: [{...old, text: 'independent'}]}, parsed, uuid)).toHaveLength(2)
    })
})
