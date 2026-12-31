import { describe, it, expect } from 'vitest'
import { maxSourceChars } from './directorBudget'
import { displaySpeaker, splitBeats, spoken } from './novel'
import { storyLines } from './passages'
import { library, assetCues, castAt, resolveName, costume, isSimulatorCover, actorDisplayName } from './vnCast'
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
    finalizeSingleCallTake,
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
    it('carries the final acting cues across replies without leaking object keys or an unshown reaction', () => {
        const twoTurns = read(
            '나래: “윤, 1번 열차야.”',
            '윤: “알겠어.”\n\n나래: “서두르자.”'
        )
        const [a] = directionGroups(twoTurns, 0)
        const [b] = directionGroups(twoTurns, 1)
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
    it('directs an entire reply in ONE single group (1 LLM call per output) with a shared daily budget', () => {
        const long = read(Array.from({ length: 207 }, (_, i) => '나래: ' + i + '번 대사입니다.').join('\n\n'))
        const from = directionGroups(long, 100)
        expect(from).toHaveLength(1)
        expect(from[0].beats).toHaveLength(207)
        expect(directionGroups(long, 0).map((p) => p.key)).toEqual(from.map((p) => p.key))
        // Sparse single-call response completes the whole reply without triggering follow-up calls
        const sparsePlan = prepareDirection(from[0], { config, lib, ko: true })
        expect(sparsePlan.input.tokens).toBeGreaterThanOrEqual(12000)
        expect(sparsePlan.input.tokens).toBeLessThanOrEqual(16384)
        const partial = acceptDirection({ scenes: [{ id: 1, subject: '나래', camera: 'near', pos: 'left' }] }, sparsePlan, [1])
        const finalized = finalizeSingleCallTake(sparsePlan, partial)
        expect(missingRows(sparsePlan, finalized)).toEqual([])
        expect(finalized.cues[from[0].beats[206].token]?.pos).toBe('left')
        const now = new Date(2025, 1, 15)
        const a = useCredit(undefined, 2, 'test', now)
        expect(() => useCredit(a, 2, 'test', now)).toThrow('duplicate')
        const b = useCredit(a, 2, 'later', now)
        expect(() => useCredit(b, 2, 'limit', now)).toThrow('limit')
        expect(useCredit(b, 2, 'test', new Date(2025, 1, 16)).count).toBe(1)
    })
    it('never misclassifies character emotion assets as CG illustrations', () => {
        const simLib = library(
            [
                {
                    name: '학원 시뮬레이터',
                    additionalAssets: [
                        ['수아_정색.webp', 'a/sua1.webp', 'webp'],
                        ['수아_윙크.webp', 'a/sua2.webp', 'webp'],
                        ['pout.png', 'a/pout.png', 'png'],
                        ['bg_classroom.png', 'a/bg.png', 'png'],
                        ['cg_sunset_kiss.webp', 'a/cg1.webp', 'webp'],
                        ['ui_frame_gold.png', 'a/ui.png', 'png']
                    ]
                }
            ],
            undefined,
            {}
        )
        expect(simLib.byLabel.get('수아_정색')).toMatchObject({ set: 'face', owner: '수아' })
        expect(simLib.byLabel.get('수아_윙크')).toMatchObject({ set: 'face', owner: '수아' })
        expect(simLib.byLabel.get('pout')).toMatchObject({ set: 'face', owner: '학원 시뮬레이터' })
        expect(simLib.byLabel.get('bg_classroom')).toMatchObject({ set: 'backdrop' })
        expect(simLib.byLabel.get('cg_sunset_kiss')).toMatchObject({ set: 'art', owner: '' })
        expect(simLib.byLabel.get('ui_frame_gold')).toBeUndefined()

        const raw = '{{img::수아_정색}}수아: “진짜야?”\n\n{{emotion::pout}}수아: “흥!”'
        const msgBeats = read(raw)
        const cues = assetCues(msgBeats, room(raw).message, simLib)
        expect(cues[msgBeats[0].token].illustration).toBeUndefined()
        expect(cues[msgBeats[0].token].face).toBe(simLib.byLabel.get('수아_정색')?.key)
        expect(cues[msgBeats[1].token].illustration).toBeUndefined()
        expect(cues[msgBeats[1].token].face).toBe(simLib.byLabel.get('pout')?.key)
    })
    it('links double-quoted dialogue speakers reliably across empty speaker/subject, aliases, previous turns, omitted beats, and >32-scene partial recovery', () => {
        const simLib = library(
            [
                {
                    name: '김연우의 원룸',
                    additionalAssets: [
                        ['유하_기본.webp', 'a/yuha_0.webp', 'webp'],
                        ['유하_웃음.webp', 'a/yuha_1.webp', 'webp'],
                        ['루시안_기본.webp', 'a/lucian_0.webp', 'webp'],
                        ['루시안_진지.webp', 'a/lucian_1.webp', 'webp'],
                        ['벨리온_기본.webp', 'a/bellion_0.webp', 'webp']
                    ]
                },
                { name: '김연우', user: true }
            ],
            undefined,
            { artists: { 유하: { alias: '유하양' } } }
        )
        const reply1 = '벨리온이 조용히 고개를 숙였다. "대기하고 있겠습니다."'
        const reply2 = [
            '"오늘 일정은 끝났습니다."',
            '루시안이 문을 닫았다. "괜찮으세요?" 유하가 걱정스러운 얼굴로 물었다.',
            '"응, 이제 좀 살 것 같아."',
            '유하가 미소 지으며, "다행이다!"',
            '루시안이 나지막이 "천천히 쉬십시오."'
        ].join('\n\n')
        const allBeats = splitBeats(
            storyLines(room(reply1, reply2), { char: '김연우의 원룸', user: '김연우' })
        )
        const startOfReply2 = allBeats.findIndex((b) => b.line.at === 1)
        const group = directionGroups(allBeats, startOfReply2)[0]
        const simPlan = prepareDirection(group, { config, lib: simLib, ko: true })

        // All sprite owners (including 벨리온 not named in reply2 text) are exposed in cast
        expect(simPlan.names).toEqual(expect.arrayContaining(['유하', '루시안', '벨리온']))
        const yuhaSmileId = simPlan.images.findIndex((c) => c.owner === '유하' && c.name.includes('웃음')) + 1
        const lucianBaseId = simPlan.images.findIndex((c) => c.owner === '루시안' && c.name.includes('기본')) + 1

        // Simulate real-world messy LLM output:
        // - id 1: speaker from previous turn ("벨리온") with empty subject ""
        // - id 3: quoted dialogue with empty speaker "" and parenthetical subject "유하 (인간)" + face
        // - remaining lines omitted (long single-call reply) -> finalized via neighbor attribution & continuity
        const partial = acceptDirection(
            {
                scenes: [
                    { id: 1, speaker: '벨리온', subject: '', camera: 'near' },
                    { id: 3, speaker: '', subject: '유하 (인간)', face: yuhaSmileId }
                ]
            },
            simPlan,
            group.beats.map((_, i) => i + 1)
        )
        const finalTake = finalizeSingleCallTake(simPlan, partial)
        const b = group.beats
        // Beat 0: '"오늘 일정은 끝났습니다."' -> 벨리온 (from previous turn!) for BOTH name & subject
        expect(finalTake.cues[b[0].token]).toMatchObject({ name: '벨리온', subject: '벨리온' })
        // Beat 2: '"괜찮으세요?"' -> 유하 (empty speaker rescued from parenthetical subject + face preserved!)
        expect(finalTake.cues[b[2].token]).toMatchObject({
            name: '유하',
            subject: '유하',
            face: simLib.byLabel.get('유하_웃음')?.key
        })
        // Beat 4: '"응, 이제 좀 살 것 같아."' -> omitted quote inherits 유하
        expect(finalTake.cues[b[4].token]).toMatchObject({ name: '유하', subject: '유하' })
        // Beat 6: '"다행이다!"' -> omitted quote after '유하가 미소 지으며,' links to 유하
        expect(finalTake.cues[b[6].token]).toMatchObject({ name: '유하', subject: '유하' })
        // Beat 8: '"천천히 쉬십시오."' -> omitted quote after '루시안이 나지막이' links to 루시안
        expect(finalTake.cues[b[8].token]).toMatchObject({ name: '루시안', subject: '루시안' })

        // Verify post-quote attribution when beat 2 itself is omitted too
        const onlyFirst = acceptDirection(
            { scenes: [{ id: 1, speaker: '벨리온', subject: '벨리온', face: lucianBaseId }] },
            simPlan,
            group.beats.map((_, i) => i + 1)
        )
        const inferredTake = finalizeSingleCallTake(simPlan, onlyFirst)
        // Beat 2 ('"괜찮으세요?"') preceded by '루시안이 문을 닫았다.' and followed by '유하가 걱정스러운 얼굴로 물었다.' -> picks 유하!
        expect(inferredTake.cues[b[2].token]).toMatchObject({ name: '유하', subject: '유하' })

        // partialDirection recovers >32 complete rows (up to 512) without truncating long single-call replies
        const many =
            '{"scenes":[' +
            Array.from({ length: 60 }, (_, i) => JSON.stringify({ id: i + 1, speaker: '유하', subject: '유하' })).join(
                ','
            ) +
            ',{"id":61,"speaker":"루시'
        expect(partialDirection(many).scenes).toHaveLength(60)
    })
    it('excludes simulator bot cover from speaking/stage and detects quote-less Korean narration ending in a fragment', () => {
        const clubLib = library(
            [
                {
                    name: '온종이 독서모임',
                    image: 'cover/bookclub.png',
                    additionalAssets: [
                        ['서연_기본.webp', 's/seoyeon_0.webp', 'webp'],
                        ['서연_미소.webp', 's/seoyeon_1.webp', 'webp'],
                        ['민준_기본.webp', 's/minjun_0.webp', 'webp'],
                        ['민준_화남.webp', 's/minjun_1.webp', 'webp'],
                        ['하은_기본.webp', 's/haeun_0.webp', 'webp']
                    ]
                },
                { name: '나', user: true }
            ],
            undefined,
            {}
        )
        expect(clubLib.simulator).toBe(true)
        expect(isSimulatorCover(clubLib, '온종이 독서모임')).toBe(true)
        expect(isSimulatorCover(clubLib, '서연')).toBe(false)
        expect(costume(clubLib, '온종이 독서모임', {}, '안녕')).toBeUndefined()

        const sample =
            '일 년 넘게 살던 302호 원룸이 이렇게 낯설어 보인 적은 처음이었다. 완전히 이사해서 방을 빼는 건 아니었다. 당분간만 피신하는 셈이었다. 옷가지와 세면도구, B6 스케치북과 0.'
        const beats = splitBeats(storyLines(room(sample), { char: '온종이 독서모임', user: '나' }))
        expect(beats[0].narration).toBe(true)
        expect(beats[0].actor).toBe('')

        // Even if an explicit actor fell back to the simulator title, castAt and director never place the cover on stage
        const fakeRow = { beat: { ...beats[0], actor: '온종이 독서모임', narration: false }, cue: {} }
        expect(castAt([fakeRow], clubLib, config)).toEqual([])

        const group = directionGroups(beats, 0)[0]
        const simPlan = prepareDirection(group, { config, lib: clubLib, ko: true })
        expect(simPlan.names).not.toContain('온종이 독서모임')
        expect(simPlan.names).toEqual(expect.arrayContaining(['서연', '민준', '하은']))
        const decoded = decodeDirection(
            { scenes: [{ id: 1, speaker: '온종이 독서모임', subject: '온종이 독서모임' }] },
            simPlan
        )
        expect(decoded.cues[beats[0].token].name).toBe('')
        expect(decoded.cues[beats[0].token].subject).toBeUndefined()
    })

    it('supports character display-name renaming via Artist.custom while preserving sprite resolution', () => {
        const renamedLib = library(
            [
                {
                    name: '시뮬레이션',
                    additionalAssets: [
                        ['유하_기본.webp', 'a/yuha_0.webp', 'webp'],
                        ['유하_윙크.webp', 'a/yuha_wink.webp', 'webp'],
                        ['루시안_기본.webp', 'a/lucian_0.webp', 'webp']
                    ]
                }
            ],
            undefined,
            { artists: { 유하: { custom: '한유하' } } }
        )
        expect(actorDisplayName(renamedLib, '유하')).toBe('한유하')
        expect(resolveName('한유하', renamedLib)).toBe('유하')
        expect(costume(renamedLib, resolveName('한유하', renamedLib), {}, '윙크했다.')?.asset).toBe('a/yuha_wink.webp')
    })

    it('selects nuanced expressions, outfit variants, adjacent narration context, and flexible director face names', () => {
        const richLib = library(
            [
                {
                    name: '학원 일상',
                    additionalAssets: [
                        ['유하_교복_기본.webp', 'y/u_base.webp', 'webp'],
                        ['유하_교복_미소.webp', 'y/u_smile.webp', 'webp'],
                        ['유하_교복_능글.webp', 'y/u_smug.webp', 'webp'],
                        ['유하_교복_홍조.webp', 'y/u_blush.webp', 'webp'],
                        ['유하_교복_눈물.webp', 'y/u_cry.webp', 'webp'],
                        ['유하_교복_삐짐.webp', 'y/u_pout.webp', 'webp'],
                        ['유하_사복_기본.webp', 'y/c_base.webp', 'webp'],
                        ['유하_사복_미소.webp', 'y/c_smile.webp', 'webp'],
                        ['유하_사복_홍조.webp', 'y/c_blush.webp', 'webp'],
                        ['루시안_기본.webp', 'l/base.webp', 'webp']
                    ]
                }
            ],
            undefined,
            {}
        )
        // Nuanced emotion differentiation beyond coarse happy/sad
        expect(costume(richLib, '유하', {}, '후훗, 장난스럽게 능글맞게 씨익 웃었다.')?.asset).toBe('y/u_smug.webp')
        expect(costume(richLib, '유하', {}, '흥! 바보! 볼을 부풀리며 삐졌다.')?.asset).toBe('y/u_pout.webp')
        expect(costume(richLib, '유하', {}, '눈물이 글썽이며 흐느꼈다.')?.asset).toBe('y/u_cry.webp')

        // Outfit matching + continuity across subsequent beats
        const casualSmile = costume(richLib, '유하', {}, '사복 차림으로 다정하게 미소 지었다.')
        expect(casualSmile?.asset).toBe('y/c_smile.webp')
        const nextBlush = costume(richLib, '유하', {}, '얼굴이 빨개지며 수줍게 고개를 숙였다.', {
            previous: casualSmile
        })
        expect(nextBlush?.asset).toBe('y/c_blush.webp')

        // Short dialogue beat inherits expression & outfit from adjacent narration inside castAt
        const sceneBeats = splitBeats(
            storyLines(
                room('유하가 사복 차림으로 얼굴을 붉히며 부끄러워했다.\n\n유하: "응, 괜찮아."'),
                { char: '학원 일상', user: '나' }
            )
        )
        const standing = castAt(
            [
                { beat: sceneBeats[1], cue: {} },
                { beat: sceneBeats[0], cue: {} }
            ],
            richLib,
            config
        )
        expect(standing[0]?.face?.asset).toBe('y/c_blush.webp')

        // decodeDirection accepts string face names even without file extensions
        const group = directionGroups(sceneBeats, 0)[0]
        const richPlan = prepareDirection(group, { config, lib: richLib, ko: true })
        const decoded = decodeDirection(
            { scenes: [{ id: 2, speaker: '유하', subject: '유하', face: '유하_사복_미소' }] },
            richPlan
        )
        expect(decoded.cues[sceneBeats[1].token].face).toBe(richLib.byLabel.get('유하_사복_미소')?.key)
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
