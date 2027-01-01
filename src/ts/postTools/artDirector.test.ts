import { describe, it, expect } from 'vitest'
import type { character, Chat, Database } from '../storage/databaseTypes'
import { reissueMessageIds } from '../chatClone'
import { artOptions, normalizeSceneCount, sceneCountLabel, sceneCountRange, type ScopedCard } from './artOptions'
import { framesFromBeats, lookForFrame, pendingRun } from './artPlan'
import {
    artId,
    artRequest,
    normalizeLook,
    saveIllustration,
    inlineIllustrations,
    type Illustration
} from './illustrations'
import { castCards, portraitCaptions } from './artCast'
import { formOptions, wear, newForm, dropForm, pinWardrobe, pinnedWardrobe, safeCenter } from './artForms'
import { resolveArtRoute, searchArtRoutes } from './artRoute'
import {
    cardReferences,
    inspectNaiSampling,
    isNaiV5,
    isNaiV5Medium,
    recommendedNaiSampling,
    referenceOwner,
    referenceStamp,
    type StoredReference
} from './artReference'
import { eligiblePeople, planArtScenes } from './artDirector'
import { illustrationAction } from './artActivity'
import {
    locateArtParagraph,
    renderedArtParagraph,
    localBeats,
    fromIllustration,
    lookForBeat,
    saveStudy,
    getStudy,
    initialStudy,
    readBeat,
    visualText,
    illustrationVersions
} from './artBoard'
import { sceneParagraphs, sourceOf } from './sceneSources'

const characterId = { chaId: 'a' } as character
const ref1 = '{{inlay::471c303d-01a1-4fbf-81eb-9df1a6fb723d}}'
const ref2 = '{{inlay::649e66fa-ac9c-4be7-8b7f-52c8326206f6}}'
const model = 'nai-diffusion-5-full'
const look = normalizeLook()
const row = () =>
    castCards([
        {
            name: '서윤',
            id: 'actor1',
            aliases: '하나, Yun',
            enabled: true,
            prompt: 'silver hair',
            outfit: 'a',
            negative: 'hat',
            outfits: [
                { id: 'a', name: '제복', tags: 'navy coat' },
                { id: 'b', name: '드레스', tags: 'gold dress' }
            ],
            forms: [
                {
                    form: 'night',
                    formName: '밤',
                    prompt: 'violet hair',
                    outfit: 'a',
                    outfits: [{ id: 'a', name: '망토', tags: 'black cloak' }]
                }
            ]
        }
    ])[0]
const card = (): ScopedCard => ({ ...row(), scope: 'global' })
const body = '서윤은 지도를 비췄다.\n\n“내일 만나.”\n\n창문에 별이 비쳤다.\n\n<dm-memo>not-public</dm-memo>\n\n*fx*'
const make = (raw = body) =>
    ({
        id: 'b',
        message: [
            { chatId: 'prev', role: 'user', data: '우산을 폈다.' },
            { chatId: 'now', role: 'char', data: raw },
            { chatId: 'next', role: 'user', data: 'unread message' }
        ]
    }) as Chat
const options = artOptions({ creation: 'series', moments: 2 })
const poses = () => [{ actor: 1, form: 2, outfit: 1, action: 'turning and smiling', x: 0.221, y: 0.601 }]
const proposal = (paragraph = 1) => ({
    paragraph,
    scene: 'a folded map',
    shape: 'portrait',
    shot: 'profile',
    light: 'sunset',
    people: poses()
})
const guide = (chat: Chat, intent: Parameters<typeof planArtScenes>[6], cards = [card()]) =>
    planArtScenes(chat, 1, options, look, cards, model, intent)
const run = (items: unknown[]) => JSON.stringify({ scenes: items })

describe('separate forms, clothes and references', () => {
    it('normalizes the selected form without losing the original outfit and ignores stale choices', () => {
        const original = card()
        const current = wear(original, 'night')
        expect(formOptions(current).map((p) => p.form)).toEqual(['base', 'night'])
        expect(current.prompt).toBe('violet hair')
        expect(wear(current, 'base', 'b').outfit).toBe('b')
        expect(wear(current, 'unknown', 'b')).toBe(current)
        expect(wear(current, 'night', 'b').outfit).toBe('')
        const cloned = newForm(current, 'winter', 'Snow', true)
        expect(cloned.outfits[0]).not.toBe(current.outfits[0])
        expect(dropForm(cloned)).toMatchObject({ form: 'base', outfit: 'a' })
        expect(dropForm(original)).toBe(original)
        expect(original.form).toBe('base')
        expect(newForm(original, 'night', 'duplicate', false)).toBe(original)
        let expanded = original
        for (let i = 1; i <= 10; i++) {
            expanded = newForm(expanded, 'extra-' + i, 'Form ' + i, false)
        }
        expect(formOptions(expanded)).toHaveLength(12)
        const manyOutfits = Array.from({ length: 15 }, (_, i) => ({
            id: 'suit-' + i,
            name: 'Suit ' + i,
            tags: 'coat-' + i
        }))
        const hydrated = castCards([{ ...expanded, outfits: manyOutfits }])[0]
        expect(hydrated.outfits).toHaveLength(15)
        expect(formOptions(hydrated)).toHaveLength(12)
    })
    it('uses scoped pins in one chat and leaves other actors and the global default intact', () => {
        const c = card()
        const pins = pinWardrobe([], wear(c, 'night'), true)
        expect(pinnedWardrobe(c, pins).prompt).toBe('violet hair')
        expect(pinnedWardrobe({ ...c, scope: 'chat' }, pins).form).toBe('base')
        expect(pinnedWardrobe(c, [{ ...pins[0], outfit: 'gone' }])).toBe(c)
        expect(pinWardrobe(pins, c, false)).toEqual([])
        expect(c.prompt).toBe('silver hair')
    })
    it('uses a form-specific reference only when both the registered and requested outfit exist', () => {
        const c = card(),
            chat = make()
        const ref: StoredReference = {
            owner: referenceOwner(c, characterId, chat),
            ref: ref1,
            title: 'coat',
            type: 'costume',
            enabled: true,
            strength: 1,
            fidelity: 1,
            sameOutfit: false,
            form: 'night',
            outfit: 'a'
        }
        const db = { illustrationReferences: [ref] } as Database
        const get = (person: ScopedCard, base = c) =>
            cardReferences(db, characterId, chat, [base], new Set([c.id]), model, [person])
        const choice = wear(c, 'night')
        expect(get(c)).toEqual([])
        expect(get(choice)).toEqual([ref])
        expect(get(choice, { ...c, forms: [] })).toEqual([])
        expect(get(wear(c, 'night', ''))).toEqual([])
        expect(referenceStamp([ref])).not.toBe(referenceStamp([{ ...ref, strength: 0.2 }]))
        expect(referenceStamp([ref])).not.toBe(referenceStamp([{ ...ref, form: 'base' }]))
    })
    it('preserves valid precise positions without leaking alternative appearances', () => {
        expect(safeCenter({ x: -1, y: 0 })).toBeUndefined()
        expect(safeCenter({ x: 0, y: 1 })).toEqual({ x: 0.02, y: 0.98 })
        const [beat] = guide(make(), { count: 1 }).parse(run([proposal()]))
        const display = lookForBeat(look, beat, [card()])
        const raw = artRequest(beat.scene, display, 'novelai', model)
        expect(raw.portraits[0]).toMatchObject({
            prompt: 'violet hair, black cloak, turning and smiling',
            position: 'left',
            center: { x: 0.22, y: 0.6 }
        })
        expect(JSON.stringify(portraitCaptions(raw.portraits))).toContain('"x":0.22')
        expect(JSON.stringify(display)).not.toContain('silver hair')
        const simple = artRequest(beat.scene, display, 'webui')
        expect(simple.prompt).toContain('on the left')
        expect(simple.prompt).toContain('black cloak')
        expect(simple.portraits).toBeUndefined()
        expect(lookForBeat(look, beat, []).characters).toEqual([])
    })
})
describe('moment selection and planning', () => {
    it('uses a visible, cleaned excerpt and does not reveal later paragraphs, raw tags, aliases or private data', () => {
        const chat = make()
        const one = guide(chat, { paragraph: 1, count: 6 })
        expect(one.max).toBe(1)
        expect(one.input.paragraphs).toEqual([{ paragraph: 1, text: '서윤은 지도를 비췄다.' }])
        expect(one.input.cast.map((p) => p.name)).toEqual(['서윤'])
        expect(JSON.stringify(one.input)).not.toMatch(
            /umbrella|우산|내일|창문|not-public|\*fx\*|unread|silver hair|navy coat|하나|Yun/
        )
        const history = planArtScenes(chat, 1, { ...options, context: 4 }, look, [card()], model, { count: 2 })
        expect(history.input.earlier).toEqual([{ role: 'user', text: '우산을 폈다.' }])
        expect(history.input.paragraphs.length).toBe(3)
        expect(history.input.paragraphs.some((p) => p.text.includes('not-public'))).toBe(false)
        expect(guide(chat, { paragraph: 4, count: 1 })).toBeUndefined()
    })
    it('selects distinct valid moments, salvages partial responses, and rejects generated attachments or labels', () => {
        const g = guide(make(), { count: 0 })
        expect(g.max).toBe(3)
        const valid = { ...proposal(3), people: [...poses(), ...poses(), { actor: 43 }] }
        const rows = g.parse(
            run([proposal(4), { paragraph: 2, scene: '{{inlay::malicious}}' }, valid, valid, proposal()])
        )
        expect(rows.map((row) => row.paragraph)).toEqual([1, 3])
        expect(rows[1].people).toHaveLength(1)
        expect(g.parse('{"scenes":[' + JSON.stringify(proposal()) + ',{"parag')).toHaveLength(1)
        for (const scene of [
            '<dm-notes>draft</dm-notes>',
            '{{inlay::x}}',
            'https://invalid.test',
            '*fx* boom',
            'tool: role',
            null
        ]) {
            expect(visualText(scene)).toBe('')
            expect(() => g.parse(run([{ paragraph: 1, scene }]))).toThrow()
        }
    })
    it('honors explicit paragraph numbers, cast locks, random seed and manual camera choices', () => {
        const chat = make()
        const picked = localBeats(sceneParagraphs(chat, 1), look, [card()], 2)
        picked[0].shot = 'low'
        picked[0].light = 'night'
        picked[0].seed = '42'
        picked[0].people[0].center = { x: 0.6, y: 0.52 }
        const g = guide(chat, { picked, count: 0, keep: true })
        expect(g.input.paragraphs.map((row) => row.paragraph)).toEqual([1, 3])
        expect(JSON.stringify(g.input)).not.toContain('내일')
        expect(g.requested).toBe(2)
        const rows = g.parse(run([proposal(2), proposal(1)]))
        expect(rows).toHaveLength(1)
        expect(rows[0]).toMatchObject({ shot: 'low', light: 'night', seed: '42' })
        expect(rows[0].people[0]).toMatchObject({
            form: 'base',
            outfit: 'a',
            center: { x: 0.6, y: 0.52 },
            action: 'turning and smiling'
        })
    })
    it('never sends an automatic roster but can match aliases locally after planning', () => {
        const g = guide(make('하나는 거울을 보았다.'), { count: 0, includePeople: false })
        expect(g.input.cast).toEqual([])
        const [beat] = g.parse(run([proposal()]))
        expect(beat.people).toEqual([{ id: 'actor1', form: 'base', outfit: 'a', center: undefined, action: '' }])
    })
    it('does not silently use a lower-priority scope or change a chat-pinned wardrobe', () => {
        const c = card()
        expect(eligiblePeople([{ ...c, scope: 'chat', enabled: false }, c])).toEqual([])
        const chat = make()
        chat.postArt = { items: [], castPins: pinWardrobe([], c, true) }
        const g = guide(chat, { count: 1 })
        expect(g.input.cast[0]).toMatchObject({ locked: true })
        expect(g.input.cast[0]).not.toHaveProperty('forms')
        expect(g.parse(run([proposal()]))[0].people[0]).toMatchObject({ form: 'base', outfit: 'a' })
    })
    it('budgets long replies across their entire span, including names near the end', () => {
        const chat = make(
            [...Array.from({ length: 300 }, (_, i) => 'line ' + i + ' x'.repeat(165)), '서윤은 등대를 보았다.'].join(
                '\n\n'
            )
        )
        const g = guide(chat, { count: 6 })
        expect(g.input.paragraphs.length).toBe(96)
        expect(g.input.paragraphs.at(-1).paragraph).toBe(301)
        expect(g.omitted).toBe(205)
        expect(g.input.cast[0]?.name).toBe('서윤')
    })
})
describe('in-chat drafts and revisions', () => {
    it('uses a bidirectional correspondence when plugins add extra DOM or duplicate paragraphs', () => {
        const a = ['rain', 'rain', 'sun']
        expect(locateArtParagraph(a.join('\n\n'), a, 1)).toBe(2)
        expect(renderedArtParagraph(a, a, 2)).toBe(1)
        expect(locateArtParagraph(a.join('\n\n'), [...a, 'x'], 1)).toBeUndefined()
        expect(renderedArtParagraph(a, [...a, 'x'], 2)).toBe(-1)
        expect(renderedArtParagraph(a, ['banner', ...a, 'x'], 3)).toBe(3)
        expect(locateArtParagraph('rain\n\nsun', ['rain', 'rain', 'sun'], 0)).toBeUndefined()
    })
    it('restores the plan but not provider information, credentials, missing gallery references or changed sources', () => {
        const chat = make(),
            lines = sceneParagraphs(chat, 1)
        chat.postArt = { items: [], options }
        const source = lines[0].source
        const { beats } = initialStudy(lines, look, [card()], options, 6)
        const tags = { extra: 'ink', negative: 'none', secret: 'do not store', url: 'do not store' }
        beats[0].result = artId(ref1)
        expect(saveStudy(chat, 1, source, beats, tags)).toBe(true)
        expect(illustrationAction(chat, 1, source.id, 'novelai', true).remaining).toBe(1)
        const restored = getStudy(chat, 1)
        expect(restored.tags.extra).toBe('ink')
        expect(restored.beats[0].result).toBeUndefined()
        expect(JSON.stringify(chat.postArt.studies)).not.toMatch(/do not store|silver hair|navy coat/)
        expect(saveStudy(chat, 1, source, [beats[0], beats[0]])).toBe(false)
        chat.message[1].data = 'changed'
        expect(getStudy(chat, 1)).toBeUndefined()
        expect(saveStudy(chat, 1, source, beats)).toBe(false)
        expect(illustrationAction(chat, 1, source.id, 'novelai', true).remaining).toBe(0)
    })
    it('keeps valid plans on a copied chat and removes them after a branch cut', () => {
        const chat = make(),
            lines = sceneParagraphs(chat, 1),
            later = sceneParagraphs(chat, 2)
        saveStudy(chat, 1, lines[0].source, localBeats(lines, look, [card()], 1))
        saveStudy(chat, 2, later[0].source, localBeats(later, look, [card()], 1))
        const ids = chat.message.map((m) => m.chatId)
        chat.message.pop()
        reissueMessageIds(chat, ids)
        expect(chat.postArt.studies.length).toBe(1)
        expect(chat.postArt.studies[0].source.id).toBe(chat.message[1].chatId)
        expect(getStudy(chat, 1).beats).toHaveLength(1)
    })
    it('excludes invalid IDs and unknown fields when loading a study', () => {
        const beat = readBeat(
            {
                paragraph: 1,
                scene: 'hi',
                seed: '-1',
                shot: 'not-a-shot',
                people: [{ id: '<button>' }, { id: 'ok', action: 'x'.repeat(600), center: { x: 2, y: 3 } }]
            },
            1
        )
        expect(beat.people).toHaveLength(1)
        expect(beat.people[0].action.length).toBe(320)
        expect(beat.people[0].center).toBeUndefined()
        expect(beat.shot).toBe('auto')
        expect(beat.seed).toBe('')
        expect(readBeat({ paragraph: 3, scene: 'x' }, 2)).toBeUndefined()
    })
    it('waits for a choice instead of dropping a manually selected seventh moment', () => {
        const chat = make('one\ntwo\nthree\nfour\nfive\nsix\nseven')
        const lines = sceneParagraphs(chat, 1)
        const beats = localBeats(lines.slice(0, 6), look, [], 6)
        const next = initialStudy(lines, look, [], options, 6, { source: sourceOf(chat.message[1]), beats }, 7)
        expect(next.waiting).toBe(7)
        expect(next.beats).toEqual(beats)
    })
    it('retains the original in the gallery and switches attachments without an image request or message edit', () => {
        const chat = make()
        const image: Illustration = {
            ...look,
            scene: 'harbor',
            seed: 0,
            source: sourceOf(chat.message[1]),
            paragraph: 1,
            attached: true,
            at: 1,
            width: 16,
            height: 20,
            provider: 'novelai',
            ref: ref1
        }
        const newImage = { ...image, ref: ref2, parentImage: artId(ref1), at: 2 }
        expect(saveIllustration(chat, image)).toBe(true)
        expect(saveIllustration(chat, newImage)).toBe(true)
        expect(illustrationVersions(chat, image).map((row) => row.attached)).toEqual([false, true])
        expect(inlineIllustrations(chat, chat.message[1])).toEqual([newImage])
        expect(fromIllustration(image, 3)).toMatchObject({ seed: '0', place: 'paragraph', paragraph: 1 })
        expect(saveIllustration(chat, image)).toBe(true)
        expect(inlineIllustrations(chat, chat.message[1])).toEqual([image])
        expect(chat.message[1].data).toBe(body)
        chat.message[1].data = 'changed'
        expect(saveIllustration(chat, image)).toBe(false)
    })
})
describe('planning model registration', () => {
    const choices = [
        { kind: 'plugin', name: 'PM test model', id: 'vendor/model' },
        { kind: 'preset', name: 'Model route', id: 'primary' }
    ] as const
    it('resolves only registered models and supported local slots', () => {
        expect(resolveArtRoute('memory', choices)).toBe('memory')
        expect(resolveArtRoute('preset/primary', choices)).toEqual({ staticModelPresetId: 'primary' })
        expect(resolveArtRoute('plugin/vendor/model', choices)).toEqual({ staticModel: 'vendor/model' })
        expect(resolveArtRoute('plugin/vendor/model', [])).toBeUndefined()
        expect(resolveArtRoute('constructor', choices)).toBeUndefined()
        expect(resolveArtRoute('https://unknown.invalid', choices)).toBeUndefined()
        expect(searchArtRoutes(choices, 'pm vendor', '').length).toBe(1)
        expect(searchArtRoutes(choices, 'pm vendor', 'preset/primary').length).toBe(2)
    })
})

describe('one-click single-call auto illustration range and batch frames', () => {
    it('normalizes min-max image ranges, migrates legacy moments, and clamps to short replies', () => {
        expect(artOptions().sceneCount).toEqual({ min: 1, max: 3 })
        expect(normalizeSceneCount('auto')).toBe('auto')
        expect(normalizeSceneCount({ min: 2, max: 4 })).toEqual({ min: 2, max: 4 })
        expect(normalizeSceneCount({ min: 5, max: 2 })).toEqual({ min: 1, max: 3 })
        expect(normalizeSceneCount(undefined, 4, 'series')).toEqual({ min: 4, max: 4 })
        expect(normalizeSceneCount(undefined, 0, 'series')).toBe('auto')
        expect(sceneCountRange({ min: 2, max: 5 }, 2)).toEqual({ min: 2, max: 2 })
        expect(sceneCountRange({ min: 3, max: 5 }, 1)).toEqual({ min: 1, max: 1 })
        expect(sceneCountRange('auto', 4)).toEqual({ min: 1, max: 4 })
        expect(sceneCountLabel({ min: 2, max: 4 })).toBe('2–4')
        expect(sceneCountLabel({ min: 3, max: 3 })).toBe('3')
    })

    it('plans multi-paragraph illustrations within a count range in one call and matches cast across context', () => {
        const chat = make('그녀는 창밖을 바라보았다.\n\n비가 유리창을 두드렸다.\n\n조용히 커피를 내려놓았다.\n\n문 너머에서 발소리가 들렸다.')
        chat.message[0].data = '서윤은 잠시 숨을 골랐다.'
        const rangeOpts = artOptions({ creation: 'instant', context: 2, sceneCount: { min: 2, max: 3 } })
        const g = planArtScenes(chat, 1, rangeOpts, look, [card()], model, {
            count: 0,
            range: { min: 2, max: 3 },
            includePeople: true
        })
        expect(g.min).toBe(2)
        expect(g.max).toBe(3)
        expect(g.requested).toBe(0)
        expect(g.input.image_count).toEqual({ min: 2, max: 3 })
        expect(g.system).toContain('between 2 and 3')
        // Cast matched from prior context turn when current turn only uses pronouns
        expect(g.input.cast.map((p) => p.name)).toEqual(['서윤'])
        const beats = g.parse(
            run([
                {
                    slot_number: 1,
                    scene: 'window overlooking rain-streaked city',
                    shot: 'wide',
                    light: 'night',
                    shape: 'landscape',
                    people: [{ actor: 1, form: 1, outfit: 2, action: 'gazing through glass', x: 0.3, y: 0.5 }]
                },
                {
                    paragraph: 3,
                    scene: 'steaming porcelain cup on oak table',
                    shot: 'insert',
                    light: 'sunset',
                    shape: 'square',
                    people: []
                },
                {
                    paragraph: 4,
                    scene: 'dim hallway doorway slightly ajar',
                    shot: 'low',
                    light: 'night',
                    shape: 'portrait',
                    people: [{ actor: 1, form: 2, outfit: 1, action: 'turning toward the door', x: 0.68, y: 0.45 }]
                },
                {
                    paragraph: 2,
                    scene: 'overflow fourth scene must be capped at max',
                    shot: 'face',
                    light: 'day',
                    shape: 'portrait',
                    people: []
                }
            ])
        )
        expect(beats).toHaveLength(3)
        expect(beats.map((b) => [b.paragraph, b.shot, b.shape, b.people.length])).toEqual([
            [1, 'wide', 'landscape', 1],
            [3, 'insert', 'square', 0],
            [4, 'low', 'portrait', 1]
        ])

        // Convert planned beats to executable multi-frame batch and verify per-frame look & resume
        const frames = framesFromBeats(beats, rangeOpts, true, () => 100)
        expect(frames.map((f) => [f.paragraph, f.shape, f.place])).toEqual([
            [1, 'landscape', 'paragraph'],
            [3, 'square', 'paragraph'],
            [4, 'portrait', 'paragraph']
        ])
        const firstLook = lookForFrame(look, frames[0], [card()])
        expect(firstLook.orientation).toBe('landscape')
        expect(firstLook.shot).toBe('wide')
        expect(firstLook.light).toBe('night')
        expect(firstLook.characters[0]).toMatchObject({ outfit: 'b', position: 'left', action: 'gazing through glass' })

        const secondLook = lookForFrame(look, frames[1], [card()])
        expect(secondLook.orientation).toBe('square')
        expect(secondLook.characters).toEqual([])

        const thirdLook = lookForFrame(look, frames[2], [card()])
        expect(thirdLook.orientation).toBe('portrait')
        expect(thirdLook.characters[0]).toMatchObject({ form: 'night', outfit: 'a', position: 'right' })

        // Verify pendingRun checkpoint/resume preserves multi-beat metadata and validates bounds
        chat.postArt = {
            items: [],
            options: rangeOpts,
            pending: {
                source: sourceOf(chat.message[1]),
                provider: 'novelai',
                model,
                options: rangeOpts,
                look,
                frames,
                usedReference: false,
                awaiting: true,
                mode: 'beats'
            }
        }
        const resumed = pendingRun(chat, 1)
        expect(resumed?.mode).toBe('beats')
        expect(resumed?.frames).toHaveLength(3)
        expect(resumed?.frames[0]).toMatchObject({ paragraph: 1, shape: 'landscape', light: 'night', place: 'paragraph' })
        expect(resumed?.frames[2].people[0]).toMatchObject({ id: 'actor1', form: 'night', outfit: 'a' })
        expect(illustrationAction(chat, 1, 'now', 'novelai', true).label).toBe('준비한 삽화 그리기')

        // Idle button tooltip shows configured range in instant mode
        delete chat.postArt.pending
        expect(illustrationAction(chat, 1, 'now', 'novelai', true).title).toContain('2–3장')
    })

    it('supports generated_actors, dynamic outfit_tags, actor counts, and directed/mutual interactions across NAI and non-NAI engines', () => {
        const chat = make(
            '은발의 낯선 기사가 빗속에서 검을 뽑았다.\n\n두 사람이 서로를 마주 보며 검을 맞댔다.\n\n서윤이 숨을 들이쉬며 뒤로 물러섰다.'
        )
        // Add a prior generated illustration so cross-turn visual continuity is injected
        chat.postArt = {
            items: [
                {
                    ...look,
                    scene: 'rain-drenched stone courtyard under lantern light',
                    seed: 1,
                    source: sourceOf(chat.message[0]),
                    paragraph: 1,
                    attached: true,
                    at: 1,
                    width: 832,
                    height: 1216,
                    provider: 'novelai',
                    ref: ref1
                }
            ]
        }
        const opts = artOptions({ creation: 'instant', context: 2, sceneCount: { min: 1, max: 3 } })
        const g = planArtScenes(chat, 1, opts, look, [card()], model, {
            count: 0,
            range: { min: 1, max: 3 },
            includePeople: true,
            provider: 'novelai'
        })
        // Tag-native engine receives hybrid tag guidance, inline slot markers, and prior turn continuity
        expect(g.system).toContain('generated_actors')
        expect(g.system).toContain('interactions')
        expect(g.input.scene_slots).toContain('<slot_number: 1>')
        expect(g.input.scene_slots).toContain('<slot_number: 2>')
        expect(g.input.previous?.scene).toContain('rain-drenched stone courtyard')

        // LLM returns an unregistered guest actor + registered actor with dynamic outfit_tags + directed & mutual interactions
        const response = JSON.stringify({
            generated_actors: [
                {
                    id: 'free_1',
                    name: '은발 기사',
                    sex: 'male',
                    tags: 'short white hair, sharp amber eyes, scar on cheek'
                }
            ],
            scenes: [
                {
                    slot_number: 2,
                    scene: 'rain-soaked stone courtyard, glowing iron streetlamps, flying rain sparks, dynamic sword clash',
                    shot: 'wide',
                    light: 'night',
                    shape: 'landscape',
                    people: [
                        {
                            actor: 1,
                            sex: 'female',
                            outfit_tags: 'rain-soaked black trench coat, loosened necktie',
                            facing: 'looking at another',
                            x: 0.28,
                            y: 0.56,
                            action: 'raising silver dagger defensively, tense expression'
                        },
                        {
                            guest: 'free_1',
                            outfit_tags: 'wet dark iron breastplate, tattered crimson cape',
                            facing: 'from side',
                            x: 0.72,
                            y: 0.54,
                            action: 'lunging forward with longsword, fierce glare'
                        }
                    ],
                    interactions: [
                        { mode: 'directed', from: 1, to: 0, tag: 'sword strike' },
                        { mode: 'mutual', from: 0, to: 1, tag: 'eye contact' }
                    ]
                }
            ]
        })

        const beats = g.parse(response)
        expect(beats).toHaveLength(1)
        expect(beats[0].people).toHaveLength(2)
        expect(beats[0].people[0]).toMatchObject({
            id: 'actor1',
            sex: 'female',
            outfitTags: 'rain-soaked black trench coat, loosened necktie',
            facing: 'looking at another'
        })
        expect(beats[0].people[1]).toMatchObject({
            id: 'free_1',
            sex: 'male',
            outfitTags: 'wet dark iron breastplate, tattered crimson cape',
            facing: 'from side',
            guest: {
                name: '은발 기사',
                tags: 'short white hair, sharp amber eyes, scar on cheek'
            }
        })

        const sceneLook = lookForBeat(look, beats[0], [card()])
        expect(sceneLook.characters).toHaveLength(2)

        // NAI V4/V4.5/V5: emits 1girl, 1boy count tags in base prompt AND per-character char_captions with source#/target#/mutual#
        const naiReq = artRequest(beats[0].scene, sceneLook, 'novelai', 'nai-diffusion-4-5-full')
        expect(naiReq.prompt).toMatch(/^1girl, 1boy, /)
        expect(naiReq.portraits).toHaveLength(2)
        expect(naiReq.portraits?.[0].prompt).toContain('girl')
        expect(naiReq.portraits?.[0].prompt).toContain('rain-soaked black trench coat')
        expect(naiReq.portraits?.[0].prompt).toContain('target#sword strike')
        expect(naiReq.portraits?.[0].prompt).toContain('mutual#eye contact')
        expect(naiReq.portraits?.[0].prompt).toContain('looking at another')
        expect(naiReq.portraits?.[1].prompt).toContain('boy')
        expect(naiReq.portraits?.[1].prompt).toContain('short white hair')
        expect(naiReq.portraits?.[1].prompt).toContain('wet dark iron breastplate')
        expect(naiReq.portraits?.[1].prompt).toContain('source#sword strike')
        expect(naiReq.portraits?.[1].prompt).toContain('mutual#eye contact')
        expect(naiReq.portraits?.[1].center).toEqual({ x: 0.72, y: 0.54 })

        // Non-NAI engine (e.g. WebUI / Gemini / OpenAI): no NAI-only source#/target#/mutual# syntax leaks
        const webuiReq = artRequest(beats[0].scene, sceneLook, 'webui')
        expect(webuiReq.portraits).toBeUndefined()
        expect(webuiReq.prompt).not.toContain('source#')
        expect(webuiReq.prompt).not.toContain('target#')
        expect(webuiReq.prompt).not.toContain('mutual#')
        expect(webuiReq.prompt).toContain('rain-soaked black trench coat')
        expect(webuiReq.prompt).toContain('short white hair')
    })

    it('preserves registered cast sex, prevents contradictory lighting/glasses/rating tags, spreads crowded coords, and flags broken NAI CFG scale', () => {
        const persona: ScopedCard = {
            ...castCards([
                {
                    id: 'persona1',
                    name: '김연우',
                    persona: true,
                    sex: 'male',
                    enabled: true,
                    prompt: 'gold-framed glasses, black hair, 0.6::androgynous::, nsfw',
                    description: 'black hair, pale skin'
                }
            ])[0],
            scope: 'chat'
        }
        const chat = make('김연우가 안경을 벗고 따뜻한 침대 스탠드 불빛 아래 서 있었다.')
        const opts = artOptions({ creation: 'instant', sceneCount: { min: 1, max: 1 } })
        expect(opts.coords).toBe('auto')
        const g = planArtScenes(chat, 1, opts, look, [persona], model, {
            count: 1,
            includePeople: true,
            provider: 'novelai'
        })
        expect(g.input.cast[0]).toMatchObject({ name: '김연우', sex: 'male' })
        // Even if the LLM misgenders an androgynous persona as female, the registered card sex wins.
        const [beat] = g.parse(
            run([
                {
                    paragraph: 1,
                    scene: 'dimly lit bedroom, warm bedside lamp, wooden nightstand',
                    shot: 'wide',
                    light: 'night',
                    shape: 'landscape',
                    people: [{ actor: 1, sex: 'female', outfit_tags: 'casual sleepwear, no glasses', action: 'relaxed smile' }]
                }
            ])
        )
        expect(beat.people[0].sex).toBe('male')
        const customLook = normalizeLook({
            ...look,
            extra: '0.95::artist:sho (sho lwlw) ::, [1boy, solo, nsfw], 0.85::warm lighting::'
        })
        const sceneLook = lookForBeat(customLook, beat, [persona])
        const nai = artRequest(beat.scene, sceneLook, 'novelai', 'nai-diffusion-5-full')
        // Bracketed [1boy, solo] in extra does not block real scene count tags, and warm bedside lamp suppresses conflicting cool moonlight
        expect(nai.prompt).toContain('1boy, solo')
        expect(nai.prompt).not.toContain('cool moonlight')
        expect(nai.portraits?.[0].prompt).toContain('boy')
        expect(nai.portraits?.[0].prompt).not.toContain('girl')
        expect(nai.portraits?.[0].prompt).not.toContain('gold-framed glasses')
        expect(nai.portraits?.[0].prompt).toContain('no glasses')
        expect(nai.portraits?.[0].prompt).not.toMatch(/\bnsfw\b/i)
        // Duplicate `black hair` between prompt & description is deduplicated
        expect(nai.portraits?.[0].prompt.match(/black hair/g)).toHaveLength(1)

        // Crowded 4-character fixed coords get spread apart; forceAutoCoords yields AI's Choice (0,0)
        const crowded = [
            { prompt: 'a', negative: '', position: 'auto' as const, center: { x: 0.22, y: 0.5 } },
            { prompt: 'b', negative: '', position: 'auto' as const, center: { x: 0.3, y: 0.52 } },
            { prompt: 'c', negative: '', position: 'auto' as const, center: { x: 0.4, y: 0.54 } },
            { prompt: 'd', negative: '', position: 'auto' as const, center: { x: 0.76, y: 0.55 } }
        ]
        const spread = portraitCaptions(crowded, 6)
        expect(spread.coords).toBe(true)
        const xs = spread.positive.map((p) => p.centers[0].x)
        expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(0.18)
        expect(xs[2] - xs[1]).toBeGreaterThanOrEqual(0.18)
        const autoChoice = portraitCaptions(crowded, 6, { forceAutoCoords: true })
        expect(autoChoice.coords).toBe(false)
        expect(autoChoice.positive.every((p) => p.centers[0].x === 0 && p.centers[0].y === 0)).toBe(true)

        // Sampling inspection detects broken scale 0.58 and supports V5 Medium Effort
        expect(isNaiV5('nai-diffusion-5-full-medium')).toBe(true)
        expect(isNaiV5Medium('nai-diffusion-5-full-medium')).toBe(true)
        expect(inspectNaiSampling('nai-diffusion-5-full', { steps: 23, scale: 0.58, cfg_rescale: 0.58 })).toEqual([
            { kind: 'low_scale', severe: true, value: 0.58 }
        ])
        expect(recommendedNaiSampling('nai-diffusion-5-full').scale).toBe(5.5)
        expect(recommendedNaiSampling('nai-diffusion-5-full-medium').steps).toBe(14)

        // fromIllustration preserves sex/outfitTags/facing/interactions for ArtDesk redraws
        const saved: Illustration = {
            ...sceneLook,
            scene: beat.scene,
            source: sourceOf(chat.message[1]),
            paragraph: 1,
            attached: true,
            at: 1,
            width: 1216,
            height: 832,
            provider: 'novelai',
            ref: ref1
        }
        const restored = fromIllustration(saved, 1)
        expect(restored.people[0]).toMatchObject({ sex: 'male', outfitTags: 'casual sleepwear, no glasses' })
    })
})
