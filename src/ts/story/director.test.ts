import { describe, it, expect } from 'vitest'
import { maxSourceChars } from './directorBudget'
import { displaySpeaker, splitBeats, spoken } from './novel'
import { storyLines } from './passages'
import { library, assetCues, castAt, resolveName, costume } from './vnCast'
import { productionDefaults as config } from './stageSettings'
import {
    acceptDirection,
    partialDirection,
    directionRequest,
    missingRows,
    rowSelection,
    prepareDirection,
    decodeDirection,
    directionGroups,
    existingTakes,
    overlay,
    composedStage,
    keepTake,
    applyEvent,
    useCredit,
    selectedLore
} from './director'
import type { Chat, loreBook } from '../storage/databaseTypes'
const room = (...rows: string[]) =>
    ({ message: rows.map((data, i) => ({ data, chatId: 'story-' + i, role: 'char' })) }) as Chat
const read = (...rows: string[]) => splitBeats(storyLines(room(...rows), { char: '나래', user: '주아' }))
const lib = library(
    [
        {
            name: '나래',
            image: 'n/Profile.png',
            emotionImages: [
                ['기본', 'n/1.png'],
                ['웃음', 'n/2.png']
            ]
        },
        { name: '윤', image: 'y/Profile.png', emotionImages: [['기본', 'y/1.png']] },
        { name: '주아', user: true }
    ],
    {
        name: 'room',
        additionalAssets: [
            ['bg_pier', 'b/0.png', 'png'],
            ['윤_걱정', 'y/3.png', 'png'],
            ['web', 'https://example.invalid/away', 'png']
        ]
    },
    { artists: { 윤: { alias: '윤희,윤이' } } }
)
const rows = read(
    '윤: “선장님이 오셨어.”',
    '나래: “설마 이 배를 타고?”\n\n따스한 바람이 불어왔다.\n\n<dm-memo>secret</dm-memo>'
)
const block = directionGroups(rows, 1)[0]
const plan = prepareDirection(block, { config: { ...config, touch: true }, lib, ko: true })
const appearance = (who: string) => plan.images.findIndex((c) => c.owner === who) + 1
const valid = {
    scenes: [
        {
            id: 1,
            speaker: '도둑',
            subject: '나래',
            face: appearance('나래'),
            pos: 'right',
            camera: 'near',
            listeners: [{ name: '윤', pos: 'left', face: appearance('나래') }, { name: '윤' }],
            events: [
                { when: '배를', target: '윤', motion: 'nod' },
                { when: 'unrelated', motion: 'jump' }
            ],
            touch: { head: { first: '모자가 날아가면 안 돼.', again: '꽉 잡고 있어.' } }
        },
        {
            id: 2,
            subject: '윤',
            speaker: '윤',
            camera: 'not-a-camera',
            scene: 'harbor/clear/golden',
            background: 'https://bad',
            choices: ['밧줄을 묶는다.', '/run command', '<tool>go</tool>']
        }
    ]
}
describe('VN stage', () => {
    it('keeps a rack focus untargeted unless the director explicitly names someone', () => {
        const {
            scenes: [a, b]
        } = valid
        const key = block.beats[0].token
        const cue = decodeDirection(
            {
                scenes: [
                    {
                        ...a,
                        events: [
                            { when: '설마', camera: 'rack' },
                            { when: '배를', target: '도둑', motion: 'cry' },
                            { when: '타고', target: '나래', camera: 'rack' }
                        ]
                    },
                    b
                ]
            },
            plan
        ).cues[key]
        expect(cue.events).toHaveLength(2)
        expect(applyEvent(cue, '나래', cue.events[0].at).focus).toBeUndefined()
        expect(applyEvent(cue, '나래', Infinity).focus).toBe('나래')
    })
    it('mixes independent word cues from the chat with LLM direction, but honors deleting them by hand', () => {
        const authored = {
            one: {
                events: [
                    { at: 8, target: '윤', motion: 'nod' as const, sound: 'glass' as const },
                    { at: 14, delivery: 'wave' as const }
                ]
            }
        }
        const model = {
            one: {
                events: [
                    { at: 4, light: 'dusk' as const },
                    { at: 8, target: '윤', motion: 'jump' as const },
                    { at: 8, camera: 'rack' as const }
                ]
            }
        }
        const merged = composedStage(authored, model)
        expect(merged.one.events).toEqual([
            { at: 4, light: 'dusk' },
            { at: 8, target: '윤', motion: 'jump', sound: 'glass' },
            { at: 8, camera: 'rack' },
            { at: 14, delivery: 'wave' }
        ])
        expect(authored.one.events[0].motion).toBe('nod')
        expect(overlay(merged, { one: { events: [] } }).one.events).toEqual([])
        expect(applyEvent(merged.one, '나래', 8, false)).toMatchObject({ sound: 'glass', camera: 'rack' })
        expect(applyEvent(merged.one, '나래', 8, false).listeners).toBeUndefined()
        expect(applyEvent(merged.one, '나래', 8).listeners).toEqual([{ name: '윤', motion: 'jump' }])
    })
    it('leaves prose labels empty in scripts, plain prose, overridden labels and soft line breaks', () => {
        const beats = read(
            '나래: 반가워.\n윤: “안녕.”\n\n[서술] 문이 열렸다.\n\n지문: 파도가 높았다.',
            '{"Response":[{"source":"내레이터","text":"부두에 도착."},{"source":"윤","text":"“누가 왔네.”"}]}'
        )
        expect(beats.map((x) => x.actor)).toEqual(['나래', '윤', '', '', '', '윤'])
        expect(beats.map((b) => spoken(b).trim())).toEqual([
            '반가워.',
            '“안녕.”',
            '문이 열렸다.',
            '파도가 높았다.',
            '부두에 도착.',
            '“누가 왔네.”'
        ])
        expect(beats[0].text + beats[1].text).toBe(beats[0].line.text)
        for (const name of ['Narrator', '서술', '[지문]', '나레이터']) expect(displaySpeaker(name)).toBe('')
        const [sms] = read('[문자] 윤: 여긴 부두야.')
        expect([sms.actor, sms.phone, spoken(sms)]).toEqual(['윤', true, '여긴 부두야.'])
        expect(read('{"Response":[{"source":"공감","text":"두렵구나."}]}')[0].spell).toBe('psyche')
    })
    it('offers asset IDs and relevant lines only, never raw file paths', () => {
        expect(resolveName('윤희', lib)).toBe('윤')
        expect(costume(lib, '나래', {}, '미소를 지었다.').asset).toBe('n/2.png')
        const text = JSON.stringify(plan.input.payload)
        expect(text).not.toMatch(/secret|dm-memo|Profile.png|https|n\/1|y\/3/)
        expect(text).toContain('따스한 바람')
        expect(plan.input.payload).toMatchObject({
            lines: [
                { kind: 'dialogue', speakerHint: '나래' },
                { kind: 'narration', speakerHint: '' }
            ]
        })
        const string = '<dm-memo>{{img::bg_pier}}</dm-memo>\n{{emotion::웃음}}나래: “할 수 있어.”'
        const [beat] = read(string)
        expect(assetCues([beat], room(string).message, lib)[beat.token]).toEqual({
            subject: '나래',
            face: lib.expressions.get('나래')[1].key
        })
        const lore = [
            { key: '윤', content: 'No' },
            { key: '모자,부두', content: '노란 모자' },
            { key: '모자', disabled: true, content: 'secret' }
        ] as loreBook[]
        expect(selectedLore(lore, '모자')).toEqual(['노란 모자'])
    })
    it('keeps only grounded blocking and character-specific faces; never shows narration labels for actors', () => {
        const take = decodeDirection(valid, plan)
        const [a, b] = Object.values(take.cues)
        expect(a.name).toBe('나래')
        expect(a.listeners).toEqual([{ name: '윤', pos: 'left' }])
        expect(a.touchAgain.head).toBe('꽉 잡고 있어.')
        expect(b.name).toBe('')
        expect(b.subject).toBe('윤')
        expect(b.camera).toBeUndefined()
        expect(b.scenery).toBe('harbor/clear/golden')
        expect(b.choices).toEqual(['밧줄을 묶는다.'])
        expect(applyEvent(a, a.name, 0).listeners[0].motion).toBeUndefined()
        expect(applyEvent(a, a.name, 999).listeners[0].motion).toBe('nod')
        const people = castAt([{ beat: rows[1], cue: a }], lib, config)
        expect(people.map((p) => p.side).sort()).toEqual([-1, 1])
        expect(people.find((p) => p.active).name).toBe('나래')
        expect(() => decodeDirection({ scenes: [valid.scenes[0], valid.scenes[0]] }, plan)).toThrow('format')
    })
    it('retains per-field user edits and invalidates a changed reply', () => {
        const take = decodeDirection(valid, plan)
        const stored = keepTake({}, block, take)
        const cues = existingTakes(stored, rows)
        const k = rows[1].token
        expect(overlay(cues, { [k]: { pos: 'left' } })[k]).toMatchObject({ pos: 'left', camera: 'near' })
        expect(
            existingTakes(stored, read('윤: “선장님이 오셨어.”', '나래: “설마 이 배를 타고?”\n\n눈이 왔다.'))
        ).toEqual({})
    })
    it('carries the final acting cues between groups without leaking object keys or an unshown reaction', () => {
        const long = read(Array.from({ length: 18 }, (_, i) => '나래: “윤, ' + i + '번 열차야.”').join('\n\n'))
        const [a, b] = directionGroups(long, 0)
        const last = a.beats.at(-1),
            smile = lib.expressions.get('나래')[1]
        const previous = {
            ...valid.scenes[0],
            name: '나래',
            subject: '나래',
            pos: 'right' as const,
            frame: 'pair' as const,
            face: undefined,
            depth: 'back' as const,
            facing: 'left' as const,
            events: [{ at: 2, target: '나래', face: smile.key }],
            listeners: [{ name: '윤', pos: 'left' as const, depth: 'front' as const, facing: 'right' as const }],
            touch: { hands: '이것은 보내지 않음' },
            camera: 'near' as const
        }
        const input = prepareDirection(b, { config, lib, ko: true, alternatives: { [last.token]: previous } })
        const lastStage = (input.input.payload as any).previous.at(-1)
        expect(lastStage.face).toBe(input.images.findIndex((c) => c.key === smile.key) + 1)
        expect(JSON.stringify(lastStage)).not.toMatch(/n\/2|이것은 보내지/)
        expect(lastStage).toMatchObject({ position: 'right', listeners: [{ name: '윤', pos: 'left' }] })
        const [x, y] = Object.values(
            decodeDirection(
                {
                    scenes: [
                        { id: 1, frame: 'pair', subject: '윤', listeners: [{ name: '나래' }] },
                        { id: 2, frame: 'setting', cut: true }
                    ]
                },
                input
            ).cues
        )
        expect(x).toMatchObject({
            pos: 'left',
            depth: 'front',
            facing: 'right',
            listeners: [{ depth: 'back', pos: 'right' }]
        })
        expect(castAt([{ beat: b.beats[0], cue: x }], lib, config)).toHaveLength(2)
        expect(castAt([{ beat: b.beats[1], cue: y }], lib, config)).toHaveLength(0)
        const cleared = decodeDirection(
            { scenes: [{ id: 1, subject: '윤', frame: 'solo', cut: true }, { id: 2 }] },
            input
        )
        expect(cleared.cues[b.beats[0].token].pos).toBeUndefined()
    })
    it('makes resumable groups and a shared daily request budget', () => {
        const long = read(Array.from({ length: 42 }, (_, i) => '나래: ' + i + '번').join('\n\n'))
        const from = directionGroups(long, 21)
        expect(from.map((p) => p.beats.length)).toEqual([16, 16, 10])
        expect(directionGroups(long, 0).map((p) => p.key)).toEqual(from.map((p) => p.key))
        const now = new Date(2025, 1, 15)
        const a = useCredit(undefined, 2, 'test', now)
        expect(() => useCredit(a, 2, 'test', now)).toThrow('duplicate')
        const b = useCredit(a, 2, 'later', now)
        expect(() => useCredit(b, 2, 'limit', now)).toThrow('limit')
        expect(useCredit(b, 2, 'test', new Date(2025, 1, 16)).count).toBe(1)
    })
})

describe('scene recovery and retakes', () => {
    const guide = { ko: true, lib, config: { ...config, touch: true } }
    it('reads only complete rows at a JSON cutoff, respects quoted brackets and rejects private or invented wrappers', () => {
        const truncated =
            '{"scenes":[' + JSON.stringify({ ...valid.scenes[0], caption: 'a } brace \\" "' }) + ',{"id":2,"camera":'
        const parsed = partialDirection(truncated)
        expect(parsed.scenes).toHaveLength(1)
        expect(() => partialDirection('<think>' + truncated)).toThrow('format')
        expect(() => partialDirection('{"notScenes":' + truncated)).toThrow('format')
        const take = acceptDirection(parsed, plan, [1, 2])
        expect(missingRows(plan, take)).toEqual([2])
        expect(take.cues[rows[1].token].name).toBe('나래')
    })
    it('salvages valid rows and repairs ambiguous IDs without overwriting a neighbour', () => {
        const one = acceptDirection(
            { scenes: [{ ...valid.scenes[0], id: '1' }, valid.scenes[1], { id: 2, camera: 'far' }, { id: 44 }] },
            plan,
            [1, 2]
        )
        expect(missingRows(plan, one)).toEqual([2])
        expect(rowSelection(plan, one, 'new')).toEqual([2])
        const previous = structuredClone(one)
        const request = directionRequest(plan, [2], { ...guide, alternatives: one.cues }, undefined, true)
        const json = JSON.stringify(request.payload)
        expect(json).not.toMatch(/설마 이 배|모자가 날아가면|꽉 잡고|secret|n\/1|y\/3/)
        expect(json).toContain('따스한 바람')
        const complete = acceptDirection([{ id: 1, frame: 'setting' }, valid.scenes[1]], plan, [2], one)
        expect(missingRows(plan, complete)).toEqual([])
        expect(complete.cues[rows[1].token]).toEqual(previous.cues[rows[1].token])
        expect(one).toEqual(previous)
        expect(complete.cues[rows[2].token].name).toBe('')
    })
    it('retakes exactly one line and rejects output containing no usable blocking', () => {
        const original = acceptDirection(valid, plan, [1, 2])
        const focus = rows[1].token
        const ids = rowSelection(plan, original, 'line', focus)
        expect(ids).toEqual([1])
        const data = directionRequest(
            plan,
            ids,
            { ...guide, alternatives: original.cues },
            '저 멀리. <dm-memo>private</dm-memo>'
        )
        expect(data.payload).toMatchObject({ stagingPreference: '저 멀리.', requestedIds: [1] })
        expect(JSON.stringify(data.payload)).not.toMatch(/따스한 바람|private/)
        expect(() => acceptDirection([{ id: 1, camera: 'bad' }], plan, ids, original)).toThrow('format')
        const changed = acceptDirection(
            [
                { id: 1, frame: 'solo', camera: 'far' },
                { id: 2, camera: 'near' }
            ],
            plan,
            ids,
            original
        )
        expect(changed.cues[rows[2].token]).toEqual(original.cues[rows[2].token])
        expect(changed.cues[focus].camera).toBe('far')
        expect(original.cues[focus].camera).toBe('near')
    })
    it('reuses a performance across an injected CG and invalidates a changed line or speaker', () => {
        const [scene] = directionGroups(rows, 1)
        const take = decodeDirection(valid, plan)
        const db = keepTake({}, scene, take)
        const modified = read(
            '윤: “선장님이 오셨어.”',
            '나래: “설마 이 배를 타고?”\n\n<div class="s2di-illust" data-s2di-asset="test"><img/></div>\n\n따스한 바람이 불어왔다.'
        )
        expect(existingTakes(db, modified)).toEqual(take.cues)
        expect(prepareDirection(directionGroups(modified, 1)[0], guide).stamp).toBe(plan.stamp)
        const other = read('윤: “선장님이 오셨어.”', '윤: “설마 이 배를 타고?”\n\n따스한 바람이 불어왔다.')
        expect(existingTakes(db, other)).toEqual({})
    })
})

it('keeps a 16-beat direction plan and retake inside the request limit with full lore, preferences and many expressions', () => {
    const cast = Array.from({ length: 32 }, (_, i) => ({
        name: '연극부 ' + i + '야'.repeat(34),
        emotionImages: Array.from(
            { length: 10 },
            (_, k) => ['표정 ' + k + '조금 더 밝은 기쁨'.repeat(8), 'tile.png'] as [string, string]
        )
    }))
    const sample = read(Array.from({ length: 18 }, (_, i) => '파도' + i + '가'.repeat(211) + '!').join('\n\n'))
    const group = directionGroups(sample, 0)[0]
    const guide = {
        config: { ...config, directorLore: true, touch: true },
        lib: library(cast, undefined, {}),
        ko: true,
        notes: '가'.repeat(1200),
        touchNotes: '마'.repeat(520),
        lore: Array.from({ length: 6 }, () => ({ key: '파도', content: '아'.repeat(360) })) as loreBook[]
    }
    const plan = prepareDirection(group, guide)
    const ids = group.beats.map((_, i) => i + 1)
    const inputs = [plan.input, directionRequest(plan, ids, guide, '감정 위주로', true)]
    for (const req of inputs) {
        expect(JSON.stringify(req.payload).length).toBeLessThanOrEqual(maxSourceChars)
        expect((req.payload as { lines: { words: string }[] }).lines.map((l) => l.words)).toEqual(
            group.beats.map((b) => spoken(b).trim())
        )
    }
})
