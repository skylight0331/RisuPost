import { describe, expect, it } from 'vitest'
import type { MemoryCard } from './memoryBook'
import { rankCards } from './recall'
import { planRecall } from './recallPlan'

function fact(id: string, title: string, text: string, ...people: string[]): MemoryCard {
    return { id, title, text, kind: 'fact', state: 'related', sources: [], people, updated: 1, keywords: [] }
}
const rows = (question: string, prior = '') => [
    { role: 'assistant' as const, memo: 'previous', content: prior },
    { role: 'user' as const, memo: 'new', content: question },
]
const fixtures = () => [
    fact('outsider', '배정표', '1층 안내 데스크.', '다온'),
    fact('when', '가을축제', '올해 진행을 맡았다.', '채윤'),
    fact('where', '배정표', '2층 창구를 담당한다.', '채윤'),
    fact('unrelated', '연락처', '주말에는 집으로.', '채윤'),
]

describe('connecting already verified clues', () => {
    it('prioritizes a complementary pair over a newer same-title distractor without bringing in other facts', async () => {
        const cards = fixtures()
        cards[0].updated = 100
        const history = rows('가을축제 진행자의 배정표를 확인할래.')
        const marks = { postMemory: { cards } }
        const ranked = rankCards(history, marks)
        expect(ranked.slice(0,2).map(c => c.cardId).sort()).toEqual(['when','where'])
        expect(ranked.slice(0,2).every(c => c.reason === 'connection')).toBe(true)
        expect(ranked.some(c => c.cardId === 'unrelated')).toBe(false)
        const packed = await planRecall({ history, cut: 0, costs: [20,20], context: 16384, remaining: 1200,
            mode: 'balanced', model: 'generic', marks, alive: () => true, measure: async s => s.length })
        expect(packed.selected.slice(0,2).map(c => c.cardId).sort()).toEqual(['when','where'])
    })
    it('does not use a hidden, uncertain, stale or ambiguous actor as a bridge', () => {
        const cards = fixtures()
        const history = rows('가을축제 배정표')
        const links = () => rankCards(history, { postMemory:{ cards } }).filter(c => c.reason === 'connection')
        cards[1].knownBy = ['Yun']
        expect(links()).toEqual([])
        delete cards[1].knownBy
        cards[1].phase = 'uncertain'
        expect(links()).toEqual([])
        delete cards[1].phase
        cards[1].sources = [{ id: 'gone', hash: '1'.repeat(16) }]
        expect(links()).toEqual([])
        cards[1].sources = []
        cards[1].people.push('다온')
        expect(links()).toEqual([])
    })
    it('uses an unambiguous previous mention for a pronoun but resets history at a scene cut', () => {
        const marks = { postMemory: { cards: fixtures() } }
        const ask = (q: string, prior = '채윤이 늦게 왔어.') => rankCards(rows(q, prior), marks)
        expect(ask('그 사람의 배정표는?')[0]).toMatchObject({ cardId:'where', reason:'connection' })
        expect(ask('그 사람의 배정표는?', '채윤과 다온이 인사했다.').some(r => r.reason === 'connection')).toBe(false)
        expect(ask('한편, 그 사람의 배정표는?').some(r => r.reason === 'connection')).toBe(false)
        expect(ask('새로운 책의 표지는?', '채윤의 가을축제 배정표가 왔다.')).toEqual([])
    })
})
