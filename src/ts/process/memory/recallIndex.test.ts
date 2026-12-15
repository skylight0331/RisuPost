import { describe, expect, it } from 'vitest'
import { matchColumns, recallDocument, recallIndex } from './recallIndex'
import { prepareRecall, rankEvidence } from './recall'
import { sourceOf } from './memoryBook'
import type { OpenAIChat } from '../index.svelte'
import type { Message } from '../../storage/databaseTypes'

const history = (n = 300): OpenAIChat[] => Array.from({ length: n + 1 }, (_, i) => ({
    memo: 'm' + i, role: i === n ? 'user' : 'assistant', content: i === n ? 'secret password' : 'ordinary row ' + i,
}))

describe('term reuse in long conversations', () => {
    it('rechecks hits and misses for edits and bookmark labels with a stable turn id', async () => {
        const rows = history()
        const owner = { bookmarks: ['m14'], bookmarkNames: { m14: '' } }
        const find = async () => (await rankEvidence(rows, 300, owner, 8)).map(hit => hit.at)
        expect(await find()).toEqual([])
        rows[13].content = 'The secret password is wildflowers'
        expect(await find()).toEqual([13])
        rows[13].content = 'ordinary'
        owner.bookmarkNames.m14 = 'The secret password'
        expect(await find()).toEqual([14])
        owner.bookmarkNames.m14 = ''
        expect(await find()).toEqual([])
    })
    it('cannot reuse a hit when a branch shrinks and grows with a different source', async () => {
        const owner = {}
        const rows = history()
        rows[250].content = 'A long-lost secret password'
        expect((await rankEvidence(rows, 300, owner, 8))[0].at).toBe(250)
        expect(await rankEvidence(history(135), 135, owner, 8)).toEqual([])
        expect(await rankEvidence(history(), 300, owner, 8)).toEqual([])
    })
    it('clears each term on replacement, grows columns and invalidates evictions across a yield', () => {
        const index = recallIndex({}, 200)!
        const [col] = matchColumns(index, ['term'], 200)!
        recallDocument(index, 130, 'first term', '')
        col.rows[130] = 2
        expect(matchColumns(index, ['term'], 1400)![0].rows[130]).toBe(2)
        recallDocument(index, 130, 'second', '')
        expect(col.rows[130]).toBe(0)
        matchColumns(index, Array.from({length: 70}, (_,i) => String(i)), 1400)
        expect(index.columns.size).toBe(64)
        expect(col.active).toBe(false)
        expect(matchColumns(index, ['term'], 1400)![0].rows[130]).toBe(0)
        expect(recallDocument(index, 24001, 'past the cache', '').bytes).toBe(0)
    })
    it('ranks only relevant candidates with the same recency and historic tie breaks', async () => {
        const rows = history(900)
        for (let i=0; i<900; i+=3) rows[i].content = 'A secret password ' + i
        const fresh = await rankEvidence(rows, 900, {}, 3)
        expect(fresh[0].at).toBe(897)
        rows[900].content = 'original secret password'
        expect((await rankEvidence(rows, 900, {}, 3))[0].at).toBe(0)
    })
    it('allows mixed-script substrings but does not treat a partial Latin word as a hit', async () => {
        const rows = history()
        const owner = {}
        rows[5].content = 'secrets and passwords'
        rows[7].content = '古い青銅の鍵を大切に保管します'
        expect(await rankEvidence(rows, 300, owner, 4)).toEqual([])
        rows[300].content = '青銅'
        expect((await rankEvidence(rows, 300, owner, 4))[0].at).toBe(7)
        rows[300].content = 'secret password'
        rows[5].content = 'the SECRET password, yes'
        expect((await rankEvidence(rows, 300, owner, 4))[0].at).toBe(5)
    })
    it('revalidates role and content and never returns an obsolete source id', async () => {
        const msg: Message = { role: 'char', chatId: 'a', data: 'same text' }
        const original = sourceOf(msg)
        msg.chatId = 'b'
        expect(sourceOf(msg)).toEqual({ ...original, id: 'b' })
        msg.role = 'user'
        expect(sourceOf(msg).hash).not.toBe(original.hash)
        msg.data = 'edited'
        const marks = { message: [msg], postMemory: { cards: [{ id:'x', title:'old', text:'old', state:'pinned' as const,
            kind:'fact' as const, keywords:[], updated:1, sources:[{ ...original, id:'b' }] }] } }
        expect((await prepareRecall(marks, () => true))?.cards).toEqual([])
    })
})
