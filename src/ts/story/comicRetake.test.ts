import { describe, expect, it } from 'vitest'
import type { Chat } from '../storage/databaseTypes'
import { normalizeLook } from '../postTools/illustrations'
import { storyLines } from './passages'
import { sourceIndex } from './evidence'
import { composeEpisode, copy, letter } from './edition'
import { adaptEpisode, type Draft } from './adaptation'
import { partialPanels } from './partialRows'
import { boardPrompt, decodeBoard } from './comicRetake'
import { sheets } from './comicLayout'
import { picturePlan } from './printPlan'

const lines = storyLines(
    {
        message: [
            {
                role: 'char',
                chatId: 'post',
                data: '등대 너머로 해가 저문다.\n\n서윤: “What does the map say?”\n\n비가 내리기 시작했다.\n\n<dm-memo>다음 화의 비밀</dm-memo>'
            }
        ]
    } as Chat,
    { char: '서윤', user: '나' }
)
const index = sourceIndex(lines, Infinity).rows
const make = () =>
    composeEpisode(
        '지도',
        'manga',
        lines,
        normalizeLook(),
        [
            {
                id: 'keeper',
                name: '서윤',
                description: '',
                prompt: 'private appearance',
                enabled: true,
                outfits: [{ id: 'coat', name: '겉옷', tags: 'private clothing' }]
            }
        ],
        1,
        6,
        'auto'
    )
const beats = [
    { sources: [1], purpose: 'open', action: 'Sunset beyond a lighthouse.', quotes: [] },
    { sources: [2], purpose: 'lead', action: 'A keeper turns to the chart.', quotes: [1] },
    { sources: [3], purpose: 'rest', action: 'Rain runs down the glass.', quotes: [] }
]
const panels = beats.map((b, i) => ({
    beat: i + 1,
    visual: b.action,
    actors: [],
    space: 'right',
    shot: ['wide', 'close', 'detail'][i]
}))
const response = {
    number: 1,
    visual: 'Her hand cups the stray lamp flame.',
    actors: [1],
    space: 'left',
    shot: 'low',
    anchor: 'right',
    gaze: 'down',
    view: 'below',
    intention: '심지를 바라보는 눈을 비춘다.',
    acting: [{ actor: 1, outfit: 1, position: 'right', gaze: 'down', pose: 'She shields the lamp.' }]
}

describe('directed panel revisions', () => {
    it('keeps accepted instructions after a truncated response and requests only missing IDs', async () => {
        const base = make()
        const opts = { tempo: 'natural', shot: 'auto', dialogue: true, planPages: true } as const
        let draft: Draft
        const save = async (d: Draft) => {
            draft = copy(d)
        }
        const partial =
            '{"panels":[' +
            JSON.stringify({ ...panels[0], unknown: 'secret data' }) +
            ',' +
            JSON.stringify(panels[2]) +
            ',{"beat":2,"visual":"unfinished'
        expect(() => partialPanels('{"debug":' + partial)).toThrow('format')
        await expect(
            adaptEpisode(
                base,
                lines,
                opts,
                async (_, step) => {
                    if (step === 'beats') return { beats }
                    if (step === 'pages')
                        return {
                            pages: [
                                {
                                    intent: '지도를 펼치다',
                                    focus: 2,
                                    frames: panels.map((p) => ({ id: p.beat, shot: p.shot }))
                                }
                            ]
                        }
                    return partialPanels(partial)
                },
                { save }
            )
        ).rejects.toThrow('format')
        expect(draft.panels.map((p) => p.beat)).toEqual([1, 3])
        expect(JSON.stringify(draft)).not.toMatch(/unfinished|secret data/)
        const result = await adaptEpisode(
            base,
            lines,
            opts,
            async (req, step) => {
                expect(step).toBe('panels')
                const sent = JSON.parse(JSON.stringify(req.payload))
                expect(sent.beats.map((b) => b.id)).toEqual([2])
                expect(sent.plan.map((b) => b.id)).toEqual([2])
                expect(sent.fixed.map((p) => p.beat)).toEqual([1, 3])
                expect(JSON.stringify(sent)).not.toMatch(/What does|private|dm-memo/)
                return { panels: [{ ...panels[0], visual: 'Incorrect replacement.' }, panels[1]] }
            },
            { save, draft }
        )
        expect(result.cuts.map((c) => c.visual)).toEqual(beats.map((b) => b.action))
        expect(result.cuts[1].letters[0].text).toBe('What does the map say?')
    })
    it('sends actual rectangles and current staging, never manual poses, reference paths, or adjacent prose', () => {
        const work = make()
        work.cuts[0].custom = true
        work.cuts[0].visual = 'keep this secret'
        work.cuts[0].ref = 'assets/privatefile'
        work.cuts[1].acting = [{ actor: 'keeper', position: 'left', gaze: 'up', pose: 'private pose' }]
        work.cuts[2].visual = 'Rain on the window.'
        const [sheet] = sheets(work)
        const req = boardPrompt([work.cuts[1]], index, work, sheet, '구도를 낮춰줘')
        const s = JSON.stringify(req)
        expect(s).toContain('Rain on the window')
        expect(s).toContain('구도를 낮춰줘')
        expect(s).toMatch(/"page":1,"x":\d+,"y":\d+,"w":\d+,"h":\d+/)
        expect(s).not.toMatch(/private|비가 내리|secret|등대 너머|dm-memo|다음 화의 비밀/)
        expect(JSON.stringify(boardPrompt([work.cuts[1]], index, work, sheet, '', false))).not.toMatch(
            /Rain on the window/
        )
    })
    it('preserves layout, manual balloons and art while replacing acting, viewpoint and automatic tails', () => {
        const work = make(),
            cut = work.cuts[1]
        cut.ref = 'old.png'
        cut.composition = {
            anchor: 'left',
            gaze: 'up',
            view: 'above',
            scale: 1.4,
            row: 2,
            page: 'key',
            focus: true,
            intention: 'old'
        }
        cut.actors = ['keeper']
        cut.acting = [{ actor: 'keeper', position: 'left', gaze: 'up', pose: 'Old pose.' }]
        cut.letters = [
            letter('What does the map say?', 'speech', 0, true, '서윤'),
            { ...letter('Here.', 'speech', 1, false, '서윤'), auto: false, tailX: 26 }
        ]
        const original = copy(cut)
        const [after] = decodeBoard({ panels: [response] }, [cut], work, index)
        expect(cut).toEqual(original)
        expect(after.composition).toMatchObject({
            anchor: 'right',
            gaze: 'down',
            view: 'below',
            focus: true,
            row: 2,
            page: 'key',
            scale: 1.4
        })
        expect(after.ref).toBe('old.png')
        expect(after.letters[1]).toEqual(original.letters[1])
        expect(after.letters[0]).toMatchObject({ text: 'What does the map say?', x: 5, tailX: 71 })
        expect(after.acting[0]).toMatchObject({
            actor: 'keeper',
            position: 'right',
            outfit: 'coat',
            pose: response.acting[0].pose
        })
        const print = JSON.stringify(picturePlan(work, [after], undefined, 'nai-diffusion-5-full').request)
        expect(print).toContain('She shields the lamp')
        expect(print).not.toMatch(/Old pose|What does|old.png/)
        const [empty] = decodeBoard({ panels: [{ ...response, shot: 'empty' }] }, [cut], work)
        expect(empty.actors).toEqual([])
        expect(empty.acting).toEqual([])
        expect(empty.composition.anchor).toBe('empty')
    })
    it('drops only invalid directions, copied speech, unlisted cast and duplicate numbers', () => {
        const work = make()
        for (const bad of [
            { visual: 'What does the map say?' },
            { visual: '<dm-memo>reveal</dm-memo>' },
            { visual: 'image_prompt: do this' },
            { actors: [2] },
            { acting: [{ actor: 1, pose: 'What does the map say?' }] },
            { shot: 'unknown' }
        ]) {
            const next = decodeBoard(
                {
                    panels: [
                        { ...response, number: 1 },
                        { ...response, number: 2, ...bad }
                    ]
                },
                work.cuts,
                work,
                index
            )
            expect(next[0]).toBeTruthy()
            expect(next[1]).toBeUndefined()
            expect(next[2]).toBeUndefined()
        }
        expect(
            decodeBoard({ panels: [response, response] }, work.cuts, work, index).every((p) => p === undefined)
        ).toBe(true)
    })
})
