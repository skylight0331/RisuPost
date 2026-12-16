import { describe, expect, it } from 'vitest'
import { previewRecall, currentPreviewRow, excludePreviewRow, undoExclusion } from './previewRecall'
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

describe('reviewing the exact source of a rehearsal hit', () => {
    it('excludes without deleting messages, restores just that exclusion and refuses a changed room', async () => {
        const chat = room()
        const original = structuredClone(chat.message)
        const row = (await previewRecall(chat, '윤하', yes)).find(r => r.at === 3)
        expect(currentPreviewRow(chat, row)).toBe(true)
        const undo = excludePreviewRow(chat, row)
        expect(chat.postMemory.excluded).toEqual(['4','3'])
        expect((await previewRecall(chat, '윤하', yes)).some(r => r.at === 3)).toBe(false)
        expect(chat.message).toEqual(original)
        expect(undoExclusion(chat, undo)).toBe(true)
        expect(undoExclusion(chat, undo)).toBe(false)
        expect(chat.postMemory.excluded).toEqual(['4'])
        const later = excludePreviewRow(chat, row)
        chat.postMemory.excluded.push('5')
        expect(undoExclusion(chat, later)).toBe(false)
        expect(chat.postMemory.excluded).toEqual(['4','3','5'])
    })
    it('does not act on changed text, duplicate ids, new viewpoint restrictions or shifted positions', async () => {
        const chat = room()
        const row = (await previewRecall(chat, '윤하', yes)).find(r => r.at === 3)
        chat.message.push({ ...chat.message[3] })
        expect(excludePreviewRow(chat, row)).toBeUndefined()
        expect((await previewRecall(chat, '윤하', yes)).some(r => r.original?.id === '3')).toBe(false)
        chat.message.pop()
        chat.postMemory.cards[0].knownBy = ['Mark']
        chat.postMemory.cards[0].sources = [sourceOf(chat.message[3])]
        expect(currentPreviewRow(chat, row)).toBe(false)
        chat.postMemory.viewpoint = 'Mark'
        expect(currentPreviewRow(chat, row)).toBe(true)
        chat.message[3].data += 'changed'
        expect(excludePreviewRow(chat, row)).toBeUndefined()
        chat.message.splice(0, 1)
        expect(excludePreviewRow(chat, row)).toBeUndefined()
    })
    it('never attaches a reply across a disabled message and reports a semantic fallback', async () => {
        const chat = room()
        chat.message[3].role = 'user'
        chat.message[3].data = 'Where is the diary?'
        chat.message[4].disabled = true
        const states = []
        const rows = await previewRecall(chat, 'diary', yes, async () => { throw Error() }, state => states.push(state))
        expect(states).toEqual(['unavailable'])
        expect(rows.map(row => row.at)).toEqual([3])
        chat.message[4].disabled = false
        chat.postMemory.excluded = []
        expect((await previewRecall(chat, 'diary', yes)).map(row => row.at)).toEqual([3,4])
    })
})

it('keeps exploratory matches out of the live broad scope on a topic-only collision', async () => {
    const chat = room()
    chat.postMemory = { cards:[] }
    chat.message[3].data = 'Noel lives by the shore.'
    chat.message[5].data = 'The school is closed.'
    chat.message.push(...Array.from({ length: 50 }, (_, i): Message => ({
        chatId: 'background' + i, data:'Street lights ' + i, role:'char',
    })))
    const { turnKey } = await import('./semantic/documents')
    const hits = [3,5].map((at,i) => {
        const m = chat.message[at]
        return { key:turnKey(m.chatId), stamp:sourceOf(m).hash, start:0, end:m.data.length, score:i ? .31 : .38 }
    })
    const q = 'What degree did Noel obtain?'
    const search = (scope: 'wide' | 'preview') => previewRecall(chat, q, yes, async () => ({ state:'ready', scope, hits }))
    expect((await search('preview')).some(r => r.reason === 'semantic')).toBe(true)
    expect((await search('wide')).filter(r => r.reason === 'semantic')).toEqual([])
})
