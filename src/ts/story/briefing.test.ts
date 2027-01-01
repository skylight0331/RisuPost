import { describe, expect, it } from 'vitest'
import {
    readWindow,
    reviewRecap,
    recapPlan,
    parseRecap,
    availableRecap,
    briefKey,
    recapPreviews,
    recapSingleRequest,
    summarizeRecapOnce
} from './briefing'
import { anchor, readEnd, readSlices, storyLines } from './passages'
import type { Chat } from '../storage/databaseTypes'
function example(...msgs: string[]) {
    const chat = { message: msgs.map((data, i) => ({ data, chatId: 'm' + i, role: 'char' })) } as Chat
    const lines = storyLines(chat, { char: '하나', user: '나' })
    return { chat, lines }
}
describe('returning reader', () => {
    it('can summarize the first half of the first answer without sending an unread sentence', () => {
        const { chat, lines } = example('문이 열렸다. *fx-dark*\n\n불빛이 보였다. 범인은 창밖에 있었다.', '미래의 일')
        const offset = '불빛이 보였다.'.length
        const mark = readSlices(chat, {}, [
            { p: lines[0], start: 0, end: lines[0].text.length, last: false },
            { p: lines[1], start: 0, end: offset, last: true }
        ])
        expect(readEnd(chat, mark)).toBe(-1)
        const window = readWindow(lines, mark, -1)
        expect(window.map((p) => p.text)).toEqual(['문이 열렸다.', '불빛이 보였다.'])
        const { parts, groups } = recapPlan(window)
        const requests = JSON.stringify(recapPreviews(groups, true))
        expect(requests).not.toMatch(/범인|미래의|fx-dark/)
        const source = { items: [{ id: 2, kind: 'event', quote: '불빛이', summary: '불빛' }] }
        const items = parseRecap(source, parts)
        expect(availableRecap({ version: 1, items, key: briefKey(parts) }, parts)).toHaveLength(1)
        expect(
            availableRecap({ version: 1, items, key: briefKey(parts) }, recapPlan(lines.slice(0, 2)).parts)
        ).toHaveLength(0)
        expect(() => parseRecap({ items: [{ ...source.items[0], quote: '범인' }] }, parts)).toThrow('format')
        expect(readWindow(lines, { ...mark, cursor: anchor(lines[2], 1) }, -1)).toEqual(window)
        expect(readWindow(lines, { cursor: anchor(lines[2], 1) }, -1)).toEqual([])
        expect(readWindow(lines, { ...mark, partial: { ...mark.partial, version: 'old' } }, -1)).toEqual([])
    })
    it('uses a completed paragraph boundary and respects an earlier reread', () => {
        const { chat, lines } = example('시작했다.\n\n계속 읽었다.\n\n다음 이야기.')
        const marked = readSlices(chat, {}, [{ p: lines[0], start: 0, end: lines[0].text.length, last: false }])
        expect(readWindow(lines, marked, -1).map((p) => p.text)).toEqual(['시작했다.'])
        const mark = { cursor: anchor(lines[1], 2) }
        expect(readWindow(lines, mark, 0).map((p) => p.text)).toEqual(['시작했다.', '계속'])
        expect(readWindow(lines, mark, 0, true)).toEqual(lines)
    })
    it('actually sends draft, audit, revision and rechecks exact evidence after feedback', async () => {
        const { lines } = example('내일을 기약했다. <dm-memo>비밀</dm-memo>')
        const plan = recapPlan(lines)
        const calls: string[] = []
        const result = await reviewRecap(plan.groups, true, async (req, phase) => {
            calls.push(phase)
            const data = JSON.stringify(req.payload)
            expect(data).not.toContain('비밀')
            if (phase === 'audit') {
                expect(data).toContain('완료했다')
                return { issues: [{ id: 1, code: 'unsupported', note: '계획만 함' }] }
            }
            if (phase === 'revise') expect(data).toContain('계획만 함')
            return {
                items: [
                    {
                        id: 1,
                        kind: 'open',
                        quote: '내일을 기약했다.',
                        summary: phase === 'draft' ? '완료했다' : '내일을 기약했다.'
                    }
                ]
            }
        })
        expect(calls).toEqual(['draft', 'audit', 'revise'])
        expect(result).toMatchObject({ corrections: 1, items: [{ summary: '내일을 기약했다.' }] })
        expect(JSON.stringify(result)).not.toContain('완료했다')
    })
    it('batches a huge paragraph without losing the end or citing a different slice', async () => {
        const { lines } = example('이야기를 나누었다. '.repeat(8000) + '끝났다.')
        const { groups, parts } = recapPlan(lines)
        expect(groups.length).toBeGreaterThan(5)
        expect(parts.map((e) => e.text).join('')).toBe(lines[0].text)
        expect(() =>
            parseRecap({ items: [{ id: 1, kind: 'event', quote: '끝났다.', summary: '끝' }] }, parts)
        ).toThrow()
        const result = await reviewRecap(groups, true, async (req, phase) => {
            expect(JSON.stringify(req.payload).length).toBeLessThanOrEqual(26000)
            const source = (req.payload as { source: { id: number; text: string }[] }).source
            if (phase === 'audit') return { issues: [] }
            const last = source.at(-1)
            return {
                items: [{ id: last.id, quote: last.text.slice(-15).trim(), kind: 'event', summary: '근거가 있는 문장' }]
            }
        })
        expect(result.items[0].source.quote).toContain('끝났다.')
        expect(result.items[0].source.spot.offset).toBeGreaterThan(70000)
    })
    it('summarizes an entire read scope including huge text in a single LLM call without unread leaks', async () => {
        const { chat, lines } = example(
            '첫 만남이 시작되었다. <dm-memo>숨김</dm-memo>\n\n' + '긴 여정이 이어졌다. '.repeat(3500) + '약속을 남겼다.',
            '아직 읽지 않은 뒷이야기'
        )
        const mark = readSlices(chat, {}, [
            { p: lines[0], start: 0, end: lines[0].text.length, last: false },
            { p: lines[1], start: 0, end: lines[1].text.length, last: true }
        ])
        const window = readWindow(lines, mark, 0)
        const { parts } = recapPlan(window, 0)
        expect(parts.length).toBeGreaterThan(5)
        let callCount = 0
        const result = await summarizeRecapOnce(parts, true, async (req) => {
            callCount++
            const serialized = JSON.stringify(req.payload)
            expect(serialized).not.toContain('숨김')
            expect(serialized).not.toContain('아직 읽지 않은')
            const source = (req.payload as { source: { id: number; text: string }[] }).source
            expect(source).toHaveLength(parts.length)
            const last = source.at(-1)!
            return {
                items: [
                    { id: 1, kind: 'event', quote: '첫 만남이 시작되었다.', summary: '첫 만남이 시작됐다.' },
                    { id: last.id, kind: 'open', quote: '약속을 남겼다.', summary: '약속이 남아 있다.' }
                ]
            }
        })
        expect(callCount).toBe(1)
        expect(result.corrections).toBe(0)
        expect(result.items).toHaveLength(2)
        expect(result.items[1].source.quote).toBe('약속을 남겼다.')
        expect(result.items[1].source.spot.offset).toBeGreaterThan(30000)
        expect(recapSingleRequest(parts, true).tokens).toBeGreaterThanOrEqual(2000)
    })
})
