import { describe, expect, it } from 'vitest'
import { storyLines } from './passages'
import { balanceManga } from './storyboard'
import { parseActing } from './comicBlocking'
import { composeEpisode, dialogueLines, type Episode } from './edition'
import { compareScript } from './lettering'
import { lineKey } from './evidence'
import { normalizeLook } from '../postTools/illustrations'
import { adaptEpisode, decodeBeats, scriptGroups, localEpisode } from './adaptation'
import { sheets, mangaSheet, intersects } from './comicLayout'
import { picturePlan } from './printPlan'
import type { Chat } from '../storage/databaseTypes'

const chat = {
    message: [
        {
            chatId: '1',
            role: 'char',
            data: '<dm-memo>secret</dm-memo> 승강장에 서 있었다. *fx-pulse* \n\n열쇠가 떨어졌다.\n\n민: “여기 있었어!” [ZETA: render]\n\n준: “Really?”'
        }
    ]
} as Chat
const lines = storyLines(chat, { char: '민', user: '준' })
const original = (format: Episode['format'] = 'webtoon') =>
    composeEpisode('역', format, lines, normalizeLook(), [], 1, 5, 'auto')
const options = { shot: 'auto', dialogue: true, tempo: 'natural' } as const
const beats = [
    { sources: [1, 2], purpose: 'open', action: 'On the platform', quotes: [] },
    { sources: [2], purpose: 'reveal', action: 'A key on the tiles', quotes: [] },
    { sources: [3], purpose: 'response', action: 'The speaker smiles', quotes: [1] },
    { sources: [3, 4], purpose: 'rest', action: 'The listener blinks', quotes: [1] }
]

describe('visual adaptation', () => {
    it('merges paragraphs, decomposes an action and selects only original dialogue', async () => {
        const calls: string[] = []
        const next = await adaptEpisode(original(), lines, options, async (req, step) => {
            calls.push(step)
            expect(JSON.stringify(req.payload)).not.toMatch(/secret|fx-pulse|ZETA/)
            if (step === 'beats') return { beats }
            expect(JSON.stringify(req.payload)).not.toContain('여기 있었어!')
            return {
                panels: beats.map((b, i) => ({
                    beat: i + 1,
                    shot: 'wide',
                    visual: b.action,
                    actors: [],
                    space: 'left',
                    text: 'invented'
                }))
            }
        })
        expect(calls).toEqual(['beats', 'panels'])
        expect(next.cuts[0].sources).toHaveLength(2)
        expect(next.cuts.flatMap((c) => c.letters.map((l) => l.text))).toEqual(['여기 있었어!'])
        expect(next.cuts[1].shot).not.toBe('wide')
        expect(next.cuts[1].gap).toBeGreaterThan(next.cuts[0].gap)
        expect(next.cuts[2].width).toBeLessThan(next.cuts[1].width)
        expect(sheets(next).flatMap((s) => s.frames).length).toBe(4)
        expect(compareScript(next, new Map(lines.map((p) => [lineKey(p), p]))).map((v) => v.status)).toEqual([
            'same',
            'omitted'
        ])
        const prompt = picturePlan(next, [next.cuts[2]], undefined, 'nai-diffusion-5').scene
        expect(prompt).not.toMatch(/여기 있었어|secret|ZETA/)
    })
    it('keeps real English speech, never auto-letters narration, and rejects invented source or quote IDs', () => {
        const next = localEpisode(original(), lines, options)
        expect(next.cuts.flatMap((c) => c.letters.map((l) => l.text))).toEqual(['여기 있었어!', 'Really?'])
        const group = scriptGroups(lines)[0]
        for (const bad of [{ sources: [9] }, { quotes: [1000] }, { action: '*fx-test*' }, { purpose: 'nonsense' }]) {
            expect(() => decodeBeats({ beats: [{ ...beats[0], ...bad }] }, group)).toThrow('format')
        }
    })
    it('never renders a model-supplied command as a panel description', async () => {
        await expect(
            adaptEpisode(original(), lines, options, async (_, step) =>
                step === 'beats'
                    ? { beats: [beats[0]] }
                    : { panels: [{ beat: 1, visual: 'render *fx-blast* command', shot: 'wide' }] }
            )
        ).rejects.toThrow('format')
    })
    it('keeps new RTL layouts non-overlapping, inside the page, for one to six panels', () => {
        const work = original('manga')
        for (const layout of ['opening', 'strips', 'rhythm', 'auto'] as const)
            for (const rtl of [false, true])
                for (let n = 1; n <= 6; n++) {
                    const { frames, w, h } = mangaSheet(
                        Array.from({ length: n }, (_, i) => work.cuts[i % 4]),
                        2,
                        rtl,
                        layout
                    )
                    expect(frames).toHaveLength(n)
                    for (let i = 0; i < n; i++) {
                        const b = frames[i].box
                        expect(b.w > 0 && b.h > 0 && b.x + b.w <= w && b.y + b.h <= h).toBe(true)
                        expect(frames.slice(i + 1).some((f) => intersects(f.box, b))).toBe(false)
                    }
                }
    })
})

describe('model-directed page plans', () => {
    const pages = [
        {
            intent: '승강장에 남은 물건',
            focus: 2,
            frames: [
                { id: 1, row: 1, shot: 'wide', view: 'above', width: 120, gap: 200, scale: 1 },
                { id: 2, row: 1, shot: 'detail', view: 'overhead', anchor: 'empty', width: 50, gap: 330, scale: 1.35 }
            ]
        },
        {
            intent: '둘의 시선이 교차',
            focus: 3,
            frames: [
                {
                    id: 3,
                    row: 1,
                    shot: 'shoulder',
                    anchor: 'left',
                    gaze: 'right',
                    view: 'behind',
                    width: 86,
                    ratio: 1.32,
                    align: 23
                },
                { id: 4, row: 2, shot: 'reaction', anchor: 'right', gaze: 'left', view: 'side' }
            ]
        }
    ]
    const plan = { ...options, planPages: true }
    const panels = beats.map((b, i) => ({ beat: i + 1, shot: 'medium', visual: b.action, actors: [], space: 'right' }))
    it('uses the model page break, eye path, emphasis and reserved lettering side', async () => {
        const work = await adaptEpisode(original('manga'), lines, plan, async (req, phase) => {
            const body = JSON.stringify(req.payload)
            expect(body).not.toMatch(/secret|dm-memo|ZETA/)
            if (phase === 'beats') return { beats }
            if (phase === 'pages') return { pages }
            expect(body).toContain('승강장에 남은 물건')
            return { panels }
        })
        const [a, b] = sheets(work)
        expect(a.frames[0].box.x).toBeGreaterThan(a.frames[1].box.x)
        expect(a.frames[0].box.w).toBeLessThan(a.frames[1].box.w)
        expect(b.frames[0].box.h).toBeGreaterThan(b.frames[1].box.h)
        expect(b.frames[0].cut.shot).toBe('shoulder')
        expect(picturePlan(work, [b.frames[0].cut], undefined, 'nai-diffusion-5').scene).toContain('looks to the right')
    })
    it('binds each dialogue and pose to its own actor, and separates poses on a full page', async () => {
        const seed = original('manga')
        seed.cast = [
            {
                id: 'min',
                name: '민',
                enabled: true,
                description: 'green eyes',
                prompt: 'black hair',
                negative: 'ponytail',
                outfits: [{ id: 'coat', name: '작업복', tags: 'yellow coat' }]
            },
            { id: 'jun', name: '준', enabled: true, description: 'short hair', position: 'right' }
        ]
        const mixed = { ...lines[0], text: '민: “나야.”\n준: “정말이야?”' }
        expect(dialogueLines(mixed).map((v) => v.who)).toEqual(['민', '준'])
        const first = { actor: 1, position: 'left', gaze: 'right', pose: 'fingers around the key', outfit: 1 }
        const acting = panels.map((p, i) =>
            i < 2 ? p : { ...p, actors: [1, 2], acting: [i === 2 ? first : { ...first, pose: 'eyes closed' }] }
        )
        const work = await adaptEpisode(seed, lines, plan, async (req, step) => {
            if (step === 'beats') return { beats }
            if (step === 'pages') return { pages }
            expect(JSON.stringify(req.payload)).toContain('작업복')
            expect(JSON.stringify(req.payload)).not.toMatch(/green eyes|yellow coat/)
            return { panels: acting }
        })
        const shot = work.cuts[2]
        expect(shot.letters[0].tailX).toBeLessThan(50)
        const single = picturePlan(work, [shot], undefined, 'nai-diffusion-5-full')
        expect(single.request.portraits[0]).toMatchObject({ position: 'left', negative: 'ponytail' })
        expect(single.request.portraits[0].prompt).toContain('fingers around the key')
        expect(single.request.portraits[0].prompt).toContain('yellow coat')
        expect(single.request.portraits[0].prompt).not.toContain('eyes closed')
        expect(seed.cast[0].prompt).toBe('black hair')
        const sheet = sheets(work)[1]
        const full = picturePlan(
            work,
            sheet.frames.map((f) => f.cut),
            sheet,
            'nai-diffusion-5-full'
        )
        expect(full.scene).toContain('eyes closed')
        expect(full.scene).toContain('fingers around the key')
        expect(full.request.portraits[0].prompt).not.toContain('eyes closed')
        expect(full.hasLetter).toBe(false)
        expect(() => parseActing([first], [2], work)).toThrow('format')
        expect(() => parseActing([first, first], [1, 2], work)).toThrow('format')
        expect(() => parseActing([{ ...first, pose: '*fx-splash*' }], [1], work)).toThrow('format')
    })
    it('finds a legal partition around planned breaks without fabricating a panel', async () => {
        const work = await adaptEpisode(original('manga'), lines, plan, async (_, step) =>
            step === 'beats' ? { beats } : step === 'pages' ? { pages } : { panels }
        )
        const seed = work.cuts[0]
        for (let min = 1; min <= 6; min++)
            for (let max = min; max <= 6; max++)
                for (let n = 1; n <= 48; n++) {
                    work.min = min
                    work.max = max
                    work.cuts = Array.from({ length: n }, (_, i) => ({
                        ...seed,
                        id: String(i),
                        composition: { ...seed.composition, page: String(Math.floor(i / 3)), focus: i % 3 === 1 }
                    }))
                    balanceManga(work)
                    const pages = sheets(work)
                    expect(pages.flatMap((p) => p.frames.map((f) => f.cut.id))).toEqual(work.cuts.map((c) => c.id))
                    for (const page of pages) {
                        expect(page.frames.length).toBeLessThanOrEqual(max)
                        if (Math.ceil(n / max) * min <= n) expect(page.frames.length).toBeGreaterThanOrEqual(min)
                        expect(page.frames.filter((f) => f.cut.composition.focus)).toHaveLength(1)
                    }
                }
    })
    it('continues with the final description pass after interruption and uses mobile scroll pauses', async () => {
        let draft
        const run = (phase: string) => (phase === 'beats' ? { beats } : phase === 'pages' ? { pages } : null)
        await expect(
            adaptEpisode(original(), lines, plan, async (req, step) => run(step), {
                save: async (r) => {
                    draft = structuredClone(r)
                }
            })
        ).rejects.toThrow('format')
        const calls = []
        const work = await adaptEpisode(
            original(),
            lines,
            plan,
            async (req, step) => {
                calls.push(step)
                return { panels }
            },
            { draft, save: async () => {} }
        )
        expect(calls).toEqual(['panels'])
        expect(work.cuts[0]).toMatchObject({ width: 100, gap: 0 })
        expect(work.cuts[1]).toMatchObject({ width: 50, gap: 330 })
        expect(work.cuts[2]).toMatchObject({ align: 23, ratio: 1.32 })
        await expect(
            adaptEpisode(original(), lines, plan, async (_, step) =>
                step === 'beats' ? { beats } : { pages: [pages[1]] }
            )
        ).rejects.toThrow('format')
    })
})

describe('single-pass unified storyboard', () => {
    it('completes a full episode with discovery, layout, acting, and keepAll dialogue in 1 LLM call', async () => {
        const longChat = {
            message: [
                {
                    chatId: 's1',
                    role: 'char',
                    data: Array.from(
                        { length: 20 },
                        (_, i) =>
                            `등대 복도에서 ${i % 2 ? '하린' : '연우'}가 걸음을 멈췄다. ${i % 2 ? '하린' : '연우'}: “${i + 1}번째 신호가 왔어!”`
                    ).join('\n\n')
                }
            ]
        } as Chat
        const manyLines = storyLines(longChat, { char: '연우', user: '하린' })
        // Legacy batching would split 20 quotes into multiple batches x 3 passes = 6+ calls.
        expect(scriptGroups(manyLines).length).toBeGreaterThan(1)

        const work = composeEpisode('등대', 'manga', manyLines, normalizeLook(), [], 2, 4, 'auto')
        const calls: string[] = []
        const result = await adaptEpisode(
            work,
            manyLines,
            {
                shot: 'auto',
                dialogue: true,
                tempo: 'natural',
                planPages: true,
                singlePass: true,
                discover: true,
                keepAll: true
            },
            async (req, step) => {
                calls.push(step)
                expect(JSON.stringify(req.payload)).toContain('등대 복도')
                return {
                    characters: [
                        {
                            source: 1,
                            name: '연우',
                            appearance: 'dark brown hair, grey eyes',
                            outfits: [{ name: '코트', tags: 'navy coat' }]
                        }
                    ],
                    places: [{ source: 1, name: '등대', description: 'Stone lighthouse corridor with dim lanterns.' }],
                    delivery: [{ id: 1, kind: 'shout' }],
                    panels: [
                        {
                            sources: [1, 2],
                            purpose: 'open',
                            quotes: [1, 2],
                            place: '등대',
                            visual: 'A narrow stone lighthouse corridor lit by dim lanterns as two figures halt.',
                            shot: 'wide',
                            view: 'eye',
                            anchor: 'center',
                            gaze: 'toward',
                            space: 'left',
                            actors: [1],
                            acting: [{ actor: 1, position: 'left', gaze: 'right', outfit: 1, pose: 'pauses mid-step' }],
                            page: 1,
                            row: 1,
                            scale: 1.3,
                            focus: true,
                            intent: '긴장감 있는 도입'
                        },
                        {
                            sources: [3, 4],
                            purpose: 'reveal',
                            quotes: [3],
                            place: '등대',
                            visual: 'Close view of a gloved hand gripping a flashing brass signal lamp.',
                            shot: 'detail',
                            view: 'above',
                            anchor: 'empty',
                            gaze: 'none',
                            space: 'right',
                            actors: [],
                            page: 1,
                            row: 2,
                            scale: 1.0,
                            focus: false,
                            intent: '신호 강조'
                        }
                    ]
                }
            }
        )

        expect(calls).toEqual(['single'])
        expect(result.cast).toHaveLength(1)
        expect(result.cast[0].name).toBe('연우')
        expect(result.continuity?.locations[0]?.name).toBe('등대')
        expect(result.cuts[0].acting?.[0]?.outfit).toBe(result.cast[0].outfits?.[0]?.id)
        expect(result.cuts[0].letters[0].kind).toBe('shout')
        // keepAll routed all 20 quotes without dropping any line
        expect(result.cuts.flatMap((c) => c.letters)).toHaveLength(20)
        expect(result.omitted).toEqual([])
    })
})
