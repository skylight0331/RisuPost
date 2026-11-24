import { describe, it, expect } from 'vitest'
import pkg from './search.cjs'

const { parseQuery, findMatches, buildSnippet, searchCharacters, decodeCursor } = pkg as any

function chat(id: string, lastDate: number, texts: string[]) {
    const messages = texts.map((data, i) => ({ role: i % 2 ? 'char' : 'user', data, time: 1000 + i }))
    return { id, name: `chat ${id}`, lastDate, index: 0, getMessages: () => messages }
}

describe('parseQuery', () => {
    it('lowercases, dedupes and keeps quoted phrases', () => {
        expect(parseQuery('Hello  WORLD hello')).toEqual(['hello', 'world'])
        expect(parseQuery('"red apple" 사과')).toEqual(['red apple', '사과'])
        expect(parseQuery('   ')).toEqual([])
        expect(parseQuery(undefined)).toEqual([])
    })
})

describe('findMatches', () => {
    it('requires every term (AND), ignoring case', () => {
        expect(findMatches('The Quick brown fox', ['quick', 'fox'])).toEqual([[4, 9], [16, 19]])
        expect(findMatches('The Quick brown fox', ['quick', 'cat'])).toBeNull()
    })
    it('matches Korean substrings and merges overlaps', () => {
        expect(findMatches('안녕하세요 반가워요', ['하세'])).toEqual([[2, 4]])
        expect(findMatches('aaaa', ['aa', 'aaa'])).toEqual([[0, 4]])
    })
})

describe('buildSnippet', () => {
    it('cuts around the first match with relative highlight offsets', () => {
        const text = 'x'.repeat(100) + 'needle' + 'y'.repeat(200)
        const s = buildSnippet(text, findMatches(text, ['needle']), { before: 10, after: 20 })
        expect(s.before).toBe(true)
        expect(s.after).toBe(true)
        expect(s.text.slice(s.highlights[0].start, s.highlights[0].end)).toBe('needle')
    })
    it('does not flag ellipsis on a short message', () => {
        const s = buildSnippet('needle here', [[0, 6]])
        expect(s).toMatchObject({ before: false, after: false, text: 'needle here' })
    })
})

describe('searchCharacters', () => {
    const chars = [
        { chaId: 'a', name: 'Alice', chats: [chat('a1', 10, ['apple one', 'nothing', 'apple two'])] },
        { chaId: 'b', name: 'Bob', chats: [chat('b1', 20, ['apple three']), chat('b2', 5, ['apple four'])] },
    ]

    it('orders newest chats first and messages newest first', async () => {
        const { results, nextCursor } = await searchCharacters(chars, { terms: ['apple'] })
        expect(results.map((r: any) => r.snippet.text)).toEqual(['apple three', 'apple four', 'apple two', 'apple one'])
        expect(results[0]).toMatchObject({ chaId: 'b', characterName: 'Bob', chatId: 'b1', messageIndex: 0, role: 'user' })
        expect(nextCursor).toBeNull()
    })

    it('pages with a cursor without repeats or gaps', async () => {
        const seen: string[] = []
        let cursor: string | null = null
        let pages = 0
        do {
            const page: any = await searchCharacters(chars, { terms: ['apple'], limit: 1, cursor, batch: 1 })
            seen.push(...page.results.map((r: any) => r.snippet.text))
            cursor = page.nextCursor
            if (cursor) expect(decodeCursor(cursor)).not.toBeNull()
            pages++
        } while (cursor && pages < 10)
        expect(seen).toEqual(['apple three', 'apple four', 'apple two', 'apple one'])
    })

    it('returns nothing for an empty query', async () => {
        const { results } = await searchCharacters(chars, { terms: [] })
        expect(results).toEqual([])
    })
})
