import { describe, expect, it } from 'vitest'
import { previewRecall } from './previewRecall'
import { rankCards } from './recall'
import { sourceOf, type MemoryCard } from './memoryBook'
import type { Chat, Message } from '../../storage/databaseTypes'

function room(): Chat {
    const message: Message[] = ['로비에는 윤하가 있었다.', 'Reset', '윤하는 기록을 숨겼다.', '북쪽 문에 윤하가 도착했다.',
        '윤하의 비밀 일기', '저녁에 온실에서 만날게.'].map((data, i) => ({ data, role: 'char', chatId: String(i) }))
    message[1].disabled = 'allBefore'
    message[2].disabled = true
    const person: MemoryCard = { id: 'a', title: '윤하', kind: 'person', text: '설계사로 일한다.', keywords: ['하늘꽃'], updated: 1,
        state: 'related', sources: [sourceOf(message[5])] }
    const promise: MemoryCard = { ...person, id: 'b', title: '약속', kind: 'promise', text: '윤하가 저녁에 오기로 했다.', keywords: [], sources: [] }
    return { message, postMemory: { cards: [person,promise], excluded: ['4'] } } as Chat
}
const yes = () => true
describe('local recall rehearsal', () => {
    it('follows one verified nickname into other notes and eligible quotes without sending the nickname', async () => {
        const chat = room()
        const results = await previewRecall(chat, '하늘꽃은 누구지?', yes)
        expect(results.map(r => r.cardId).filter(Boolean)).toEqual(['a','b'])
        expect(results.filter(r => r.at >= 0).map(r => r.at)).toEqual([3])
        expect(results.map(r => r.text).join(' ')).not.toContain('하늘꽃')
    })
    it('refuses ambiguous or stale aliases and rechecks edits made in place', async () => {
        const chat = room()
        const query = '하늘꽃'
        const cards = chat.postMemory.cards
        cards.push({ ...cards[0], id: 'c', title: '명진', text: '경비원이다.' })
        expect((await previewRecall(chat, query, yes)).map(r => r.cardId)).toEqual(['a','c'])
        cards.pop()
        chat.message[5].data = 'changed'
        expect(await previewRecall(chat, query, yes)).toEqual([])
        const history = [{ role: 'user' as const, content: '저녁에', memo: 'q' }]
        expect(rankCards(history, chat)[0].cardId).toBe('b')
        cards[1].text = '새벽에 출발한다.'
        expect(rankCards(history, chat)).toEqual([])
        cards[1].keywords.push('저녁')
        expect(rankCards(history, chat)[0].cardId).toBe('b')
        expect(await previewRecall(chat, '저녁', () => false)).toEqual([])
    })
})
