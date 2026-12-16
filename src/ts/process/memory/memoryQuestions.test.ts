import { describe, expect, it } from 'vitest'
import { normalizeQuestions, sourceOf, type MemoryCard } from './memoryBook'
import { exportCards, parseCards } from './memoryTransfer'
import { rankCards } from './recall'
import { planRecall } from './recallPlan'
import { noteInput } from './semantic/documents'
import type { Message } from '../../storage/databaseTypes'

const message: Message = { role: 'char', chatId:'turn', data:'세탁실 옷장 아래에 뒀어요.' }
const prompt = 'How do I collect ticket 451?'
const card = (): MemoryCard => ({
    id: 'q', kind: 'fact', text: message.data, title: '보관 장소', state:'related',
    keywords: [], sources:[sourceOf(message)], updated:1, recallQuestions:[prompt],
})
const history = (content: string) => [{ role: 'user' as const, memo: 'user', content }]

describe('user-linked questions', () => {
    it('matches a saved query independently of lexical and semantic matches without copying it to prompts', async () => {
        const item = card()
        const marks = { postMemory: {cards:[item]}, message:[message] }
        const query = 'HOW  do I collect ticket 451！？'
        const result = await planRecall({ history:history(query), marks, remaining:600, mode:'balanced',
            model:'claude', context:8192, cut:0, costs:[20], alive:()=>true, measure: async text => text.length })
        expect(result.selected[0]).toMatchObject({ cardId:'q', reason:'question' })
        expect(result.content).toContain('세탁실')
        expect(result.content).not.toContain('451')
        expect(noteInput(item).text).not.toContain('451')
        expect(rankCards(history('How do I collect ticket 452?'), marks)).toEqual([])
        expect(rankCards(history('ticket'), marks)).toEqual([])
        item.recallQuestions[0] = '바로 가도 되나요?'
        expect(rankCards(history(query), marks)).toEqual([])
        expect(rankCards(history('바로 가도 되나요'), marks)).toHaveLength(1)
        expect(parseCards(exportCards(marks.postMemory))[0].recallQuestions).toEqual(item.recallQuestions)
    })
    it('never bypasses the active version, access or source validation', () => {
        const item = card()
        const book = { cards:[item] }
        const marks = { postMemory:book, message:[{ ...message }] }
        const selected = () => rankCards(history(prompt), marks)
        item.knownBy = ['Mine']
        expect(selected()).toEqual([])
        delete item.knownBy
        book.cards.push({ ...item, id:'new', series:item.id, recallQuestions:undefined, text:'다른 장소' })
        expect(selected()).toEqual([])
        book.cards.pop()
        expect(selected()).toHaveLength(1)
        marks.message[0].data = '리롤'
        expect(selected()).toEqual([])
    })
    it('rejects unbounded or executable markup and folds equivalent questions', () => {
        expect(normalizeQuestions(['test',' Test? '])).toEqual(['test'])
        expect(normalizeQuestions(Array(9).fill('a'))).toBeNull()
        expect(normalizeQuestions(['x'.repeat(201)])).toBeNull()
        expect(normalizeQuestions(['{{getvar::test}}'])).toBeNull()
        expect(normalizeQuestions(['??'])).toBeNull()
    })
})
