import { describe, expect, it } from 'vitest'
import type { Chat } from '../storage/databaseTypes'
import { storyLines } from './passages'
import { sourceIndex } from './evidence'
import { episodePins, composeEpisode, alternate, panelSets, quoted, splitLetter, localCut, validCut } from './edition'
import { decodeBoard } from './comicRetake'
import { compareScript, putBack } from './lettering'
import { mangaSheet, webSheets, intersects, textRows, placeLetters } from './comicLayout'
import { picturePlan, placePage } from './printPlan'
import { normalizeLook } from '../postTools/illustrations'

const cast = [{ id: 'k', name: '이준', description: 'a young archivist', enabled: true }]
const text = '이준: “그날 마지막 열차는 떠나지 않았어.”'
function make(n: number, format: 'manga' | 'webtoon' = 'manga') {
    const chat = {
        message: Array.from({ length: n }, (_, i) => ({ role: 'char', data: text + i, chatId: 'm' + i }))
    } as Chat
    const lines = storyLines(chat, { user: 'Me', char: 'Character' })
    return { chat, lines, work: composeEpisode('테스트', format, lines, normalizeLook(), cast, 1, 4, 'auto') }
}
describe('comic page layout and lettering', () => {
    it('keeps images shared by two devices until both episodes release them', () => {
        const { work } = make(2)
        const ref = '{{inlay::5b011d25-5b37-4b78-8abf-ab98af6791c2}}'
        for (const c of work.cuts) c.ref = ref
        const phone = { ...work, id: 'another' }
        const before = episodePins(undefined, [], [phone])
        const both = episodePins(before, [], [work])
        expect(both).toEqual({ another: [ref], [work.id]: [ref] })
        expect(episodePins(both, [work], [])).toEqual(before)
        expect(episodePins(before, [phone], [])).toEqual({})
    })
    it('keeps a 121+ character quote intact across two bubbles and wraps at grapheme boundaries', () => {
        const long = '비 오는 역에서 👩‍🚀 “중첩” 대사, '.repeat(10)
        const { lines } = make(1)
        const cut = localCut({ ...lines[0], text: '이준: 「' + long + '」' }, 0, 'manga', cast)
        expect(cut.letters).toHaveLength(2)
        expect(cut.letters.map((l) => l.text).join('')).toBe(long)
        splitLetter(cut, 0)
        expect(cut.letters.map((l) => l.text).join('')).toBe(long)
        expect(textRows(long, 14, (s) => Array.from(s).length).join('')).toBe(long)
        expect(quoted('“그가 ‘출발’이라고 읽었다.”')).toEqual(['그가 ‘출발’이라고 읽었다.'])
    })
    it('retains multi-panel dialogue provenance, with explicit omissions and recovery after deleting a panel', () => {
        const { work, lines } = make(3)
        const rows = sourceIndex(lines, Infinity).rows
        const status = () => compareScript(work, rows).map((row) => row.status)
        expect(status()).toEqual(['same', 'same', 'same'])
        splitLetter(work.cuts[0], 0)
        expect(status()[0]).toBe('same')
        work.cuts[1].letters[0].text += work.cuts[1].letters[0].text
        expect(status()[1]).toBe('duplicate')
        work.cuts.pop()
        const lost = compareScript(work, rows)[2]
        expect(lost.status).toBe('missing')
        work.omitted = [lost.id]
        expect(status()[2]).toBe('omitted')
        work.omitted = []
        putBack(work, lost, 1)
        expect(status()[2]).toBe('same')
        expect(work.cuts[1].sources).toHaveLength(2)
    })
    it('keeps a pinned balloon fixed while finding room for auto-placed text', () => {
        const { work } = make(2)
        const first = work.cuts[0],
            l = first.letters[0]
        l.auto = false
        first.letters.push({ ...l, id: 'second', auto: true })
        const frame = mangaSheet([first], 1, true, 'auto').frames[0]
        const [a, b] = placeLetters(frame, true, (s, n) => s.length * n)
        expect(a.overlap || b.overlap).toBe(false)
        expect(a.rect).not.toEqual(b.rect)
        first.letters[1].auto = false
        expect(placeLetters(frame, true, (s, n) => s.length * n)[1].overlap).toBe(true)
    })
    it('never duplicates art to pad groups and respects explicit page breaks', () => {
        const { work } = make(9)
        const groups = panelSets(work.cuts, 2, 4)
        expect(groups.map((g) => g.length)).toEqual([4, 3, 2])
        work.cuts[5].breakBefore = true
        expect(panelSets(work.cuts, 2, 4).map((g) => g.length)).toEqual([3, 2, 4])
        expect(
            panelSets(work.cuts, 4, 4)
                .flat()
                .map((c) => c.id)
        ).toEqual(work.cuts.map((c) => c.id))
    })
    it('fits all 1–6 panels in a page in both directions without ever mirroring a drawing', () => {
        for (let count = 1; count <= 6; count++)
            for (const layout of ['auto', 'even', 'side', 'impact'] as const)
                for (const rtl of [true, false]) {
                    const { work } = make(count)
                    const page = mangaSheet(work.cuts, 1, rtl, layout)
                    expect(page.frames.map((f) => f.cut.id)).toEqual(work.cuts.map((c) => c.id))
                    for (const [i, { box }] of page.frames.entries()) {
                        expect(box.x).toBeGreaterThan(0)
                        expect(box.x + box.w).toBeLessThan(page.w)
                        expect(box.y + box.h).toBeLessThan(page.h)
                        for (const other of page.frames.slice(i + 1)) expect(intersects(box, other.box)).toBe(false)
                    }
                    const attached = placePage(work.cuts, page, 'sheet')
                    expect(attached.every((c) => c.ref === 'sheet' && c.crop.w > 0 && c.crop.h > 0)).toBe(true)
                }
        const { work } = make(4)
        const page = mangaSheet(work.cuts, 1, true, 'even')
        expect(page.frames[0].box.x).toBeGreaterThan(page.frames[1].box.x)
        const flat = alternate(work)
        flat.cuts[0].letters[0].text = 'changed'
        expect(work.cuts[0].letters[0].text).not.toBe('changed')
    })
    it('splits webtoon files between panels only and flags lettering outside the frame', () => {
        const { work } = make(31, 'webtoon')
        work.cuts[1].letters[0].text = '너무 긴 문장 '.repeat(500)
        work.cuts[0].width = 100
        work.cuts[0].gap = 540
        work.cuts[0].ratio = 2.1
        const sheets = webSheets(work)
        expect(sheets.every((s) => s.w === 1080 && s.h <= 4096)).toBe(true)
        expect(sheets.flatMap((s) => s.frames.map((f) => f.cut.id))).toEqual(work.cuts.map((c) => c.id))
        const box = sheets.flatMap((s) => s.frames)[1]
        expect(placeLetters(box, false, (text, n) => text.length * n)[0].overflow).toBe(true)
    })
    it('keeps dialogue out of V5, validates cast ids and rejects fabricated or future sources', () => {
        const { work, lines } = make(2)
        const plan = picturePlan(work, work.cuts, mangaSheet(work.cuts, 1, true, 'even'), 'nai-diffusion-5-full')
        expect(plan.request.prompt).toContain('exactly 2')
        expect(plan.request.prompt).not.toContain('떠나지')
        expect(plan.request.portraits[0].prompt).toBe('a young archivist')
        const original = work.cuts[0].letters[0].text
        const panels = [
            { number: 1, visual: 'A young archivist pauses.', shot: 'close', actors: [1] },
            { number: 2, visual: 'Wrong actor', shot: 'wide', actors: [32] }
        ]
        const result = decodeBoard({ panels }, work.cuts, work)
        expect(result[0].letters[0].text).toBe(original)
        expect(result[1]).toBeUndefined()
        expect(validCut(work.cuts[1], sourceIndex(lines, 0).rows)).toBe(false)
    })
})
