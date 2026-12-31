import { describe, it, expect } from 'vitest'
import type { Chat } from '../storage/databaseTypes'
import { normalizeLook } from '../postTools/illustrations'
import { storyLines } from './passages'
import { sourceIndex } from './evidence'
import { composeEpisode, copy, validCut } from './edition'
import { bridgeCuts, bridgeRequest, spliceComic } from './comicBridge'
import { sheets } from './comicLayout'
import { compareScript } from './lettering'

const lines = storyLines(
    {
        message: [
            {
                role: 'char',
                chatId: 'rain',
                data: '아주 오래 전의 일.\n\n“Close the window!”\n\n서윤은 창문을 닫았다.\n\n아직 모르는 일.\n\n<dm-memo>숨긴 데이터</dm-memo>'
            }
        ]
    } as Chat,
    { char: '서윤', user: '나' }
)
const index = sourceIndex(lines, Infinity).rows
const create = () =>
    composeEpisode(
        '소나기',
        'manga',
        lines,
        normalizeLook(),
        [{ id: 'watch', name: '서윤', description: '', prompt: 'secret wardrobe', enabled: true }],
        1,
        2,
        'auto'
    )
const options = { at: 2, count: 2, note: '닫기 직전과 직후를 나눠 줘' } as const
const result = {
    pages: [
        {
            intent: '손이 움직인다',
            focus: 1,
            frames: [
                {
                    id: 1,
                    source: 'before',
                    shot: 'detail',
                    purpose: 'lead',
                    visual: 'A slender hand reaches toward the wet frame.',
                    actors: [],
                    row: 1,
                    gap: 130,
                    width: 70
                },
                {
                    id: 2,
                    source: 'after',
                    shot: 'profile',
                    purpose: 'move',
                    visual: 'One palm pushes the pane away.',
                    actors: [1],
                    row: 1
                }
            ]
        },
        {
            intent: '바람이 멎는다',
            focus: 3,
            frames: [
                {
                    id: 3,
                    source: 'after',
                    shot: 'empty',
                    purpose: 'rest',
                    visual: 'Water trickles down the glass.',
                    row: 1,
                    actors: []
                }
            ]
        }
    ]
}

describe('silent scene insertions', () => {
    it('limits context to the adjacent source ranges and never includes custom prompts or reference paths', () => {
        const work = create()
        const cut = work.cuts[1]
        Object.assign(cut, { ref: 'private.png', visual: 'private cue', custom: true })
        work.cuts[2].sources[0].range = [4, 7]
        const request = JSON.stringify(bridgeRequest(work, index, options))
        expect(request).toContain('Close the window!')
        expect(request).toContain('창문을')
        expect(request).not.toMatch(/닫았다|오래 전|아직 모르는|숨긴 데이터|private|secret wardrobe/)
    })
    it('keeps old art, text and page boundaries and restores two inserted pages in reading order', () => {
        const work = create()
        work.cuts[2].ref = 'old'
        const old = copy(work.cuts)
        const cuts = bridgeCuts(result, work, index, options)
        expect(work.cuts).toEqual(old)
        expect(cuts.every((c) => !c.letters.length && !c.ref && validCut(c, index))).toBe(true)
        expect(new Set(cuts.map((c) => c.id)).size).toBe(3)
        expect(cuts[1].actors).toEqual(['watch'])
        expect(spliceComic(work, 2, 0, cuts)).toBe(2)
        expect(sheets(work).map((s) => s.frames.length)).toEqual([2, 2, 1, 2])
        expect(work.cuts[5].ref).toBe('old')
        expect(compareScript(work, index).map((c) => c.status)).toEqual(['same'])
        spliceComic(work, 0, 2)
        expect(work.cuts[0].breakBefore).toBe(false)
        expect(compareScript(work, index).map((c) => c.status)).toEqual(['missing'])
    })
    it('preserves the requested phone widths and pauses and does not force extra export breaks', () => {
        const work = create()
        work.format = 'webtoon'
        const cuts = bridgeCuts(result, work, index, options)
        expect(cuts[0]).toMatchObject({ width: 70, gap: 130 })
        spliceComic(work, 2, 0, cuts)
        expect(work.cuts.some((c) => c.breakBefore)).toBe(false)
        expect(sheets(work).every((s) => s.h <= 4096)).toBe(true)
    })
    it('refuses invented neighbors, changed source, leaked dialogue or an invalid page before touching the book', () => {
        const work = create(),
            saved = copy(work)
        expect(() => bridgeCuts(result, work, index, { ...options, at: 0 })).toThrow('format')
        expect(() => bridgeCuts(result, work, new Map(), options)).toThrow('changed')
        expect(() => bridgeCuts(result, work, index, { ...options, count: 1 })).toThrow('format')
        const bad = copy(result)
        bad.pages[0].frames[0].visual = 'The words Close the window! in bold'
        expect(() => bridgeCuts(bad, work, index, options)).toThrow('format')
        bad.pages[0].frames = []
        expect(() => bridgeCuts(bad, work, index, options)).toThrow('format')
        expect(() => spliceComic(work, 0, work.cuts.length)).toThrow()
        expect(work).toEqual(saved)
    })
})
