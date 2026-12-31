// Exercises RisuPost story tools in a disposable profile, with no model keys.
// Build with VITE_RISUPOST_TEST_HOOKS=1. For static mode use scripts/web/build.mjs --test.
// Use --settings [--classic] for the two settings layouts and persistence.
// --chat-pixels, --chat-find and --chat-actions exercise the reading surface in a temporary profile.
// Use --nai --wardrobe --portable-cast [--named-cast] [--cast-list] to check local wardrobe import.
// RP_PW=... RISUPOST_BENCH_SERVER=... node scripts/bench-story.mjs [--phone|--narrow] [--webkit] [--web]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { args, packr, RISUSAVE_MAGIC, shellInjection, shellLogin, startServer, writeDb } from './bench-lib.mjs'

const { flag, opt } = args()
const { chromium, webkit } = createRequire(import.meta.url)(process.env.RP_PW || 'playwright')
const web = flag('web'),
    narrow = flag('narrow'),
    phone = flag('phone') || narrow,
    wk = flag('webkit')
const port = Number(opt('port', 17779)),
    origin = 'http://127.0.0.1:' + port
const base = web ? '/RisuPost/app/' : '/'
const label =
    (flag('classic') ? 'classic-' : '') +
    (flag('sqlite') ? 'sql-' : '') +
    (web ? 'web' : 'desktop') +
    '-' +
    (wk ? 'webkit' : 'chrome') +
    (narrow ? '-narrow' : phone ? '-phone' : '')
const prefix = path.join(os.tmpdir(), 'rp-story-')
const data = await mkdtemp(prefix)
const name = '한서윤'
const keep = '등대문에 남은 메모를 접어 주머니에 넣었다.'
const tail = '마지막 배는 오늘 밤 아홉 시에 부두를 떠난다.'
const para = (i) => '기록 ' + i + '. ' + '항구를 가득 채운 안개 사이로 등대의 불빛이 길게 사라졌다. '.repeat(5).trim()
const paragraphs = Array.from({ length: 185 }, (_, i) => para(i))
paragraphs.splice(120, 0, keep, keep)
paragraphs.push(tail)
const long = paragraphs.join('\n\n')
assert.ok(long.split(/\s+/).length > 8000)
const messages = [
    '모래사장에서 녹슨 열쇠를 주웠다.',
    '“서윤아, 저 탑에 가 봤어?”',
    '“나는 선착장에서 그를 만나기로 했어.”\n\n서윤은 회중시계를 열었다.',
    '약속을 잊지 마.',
    '“반드시 돌아올게.”',
    '지도에 그려진 바람길을 따라가자.',
    long,
    '그 메모에는 누가 서명했어?',
    '서윤은 종이를 뒤집어 보았다.\n\n“선장님이 남긴 거야.”\n\n창밖에 빗방울이 맺혔다.'
]
if (flag('artdesk'))
    messages[8] +=
        '\n\n<dm-memo>NEVER-SEND</dm-memo>\n\n<unknown-drawer-413>{"command":"NEVER-COMMAND","private":true}</unknown-drawer-413>\n\n*fx*'
if (flag('auto')) {
    messages[6] = '주머니에서 부스럭 소리가 났다.'
    messages.push('그 다음에는?', '문밖은 조용했다.')
}
if (flag('stage')) {
    messages[0] =
        '불이 꺼진 도서관에서 나왔을 때, 마지막 전차가 모퉁이를 돌아오고 있었다.\n\n<bg>tram-tracks/rain/blue</bg>'
    messages[1] = '“저기, 저 차를 타면 항구까지 갈 수 있나요?”'
    messages[2] =
        '한서윤: “오늘은 부두까지만 가요. 저도 같이 갈게요.”\n\n<bg>harbor/clear/golden</bg>\n\n서윤이 멈춰 선 곳은 선착장 끝이었다.\n\n<dm-memo>DO NOT SHOW</dm-memo>'
    messages[4] = '[문자] 한서윤: 그쪽에서 잠깐만 기다려 줘.'
    if (flag('playback')) {
        if (flag('conversation')) {
            messages[2] += '\n\n[문자] 한서윤: 부두에 도착했어?'
            messages[3] = '[문자] 나: 응. 시계탑 아래에 있어.'
        } else messages[3] = '“그럼, 시계탑 아래에서 만나요.”'
        messages[5] = '“시곗바늘이 거꾸로 돌아가고 있어!”'
        messages[6] = '한서윤: “자정이여, 다시 한 번 내게 길을 열어 줘.”'
    }
    if (!flag('playback')) messages[6] = '공연장 안에 마지막 불이 들어왔다.\n\n<bg>theater/dust/blue</bg>'
}
const duet = [
    '한서윤: “저기, 차장님.”',
    '차장: “무슨 일이세요?”',
    '한서윤: “시곗바늘이 멈췄어요.”',
    '차장: “잠깐만요!”',
    '한서윤: “역시 보이시죠?”',
    '차장: “열차가 옵니다.”'
]
if (flag('duet')) {
    messages[8] =
        '정류장에 빗방울이 떨어졌다. ' +
        duet.join(' ') +
        ' *fx-fg-rain*\n\n<dm-memo>hidden guest</dm-memo>\n\n<unknown-future-plugin>insert English camera order</unknown-future-plugin>'
}
if (flag('summary')) {
    messages[2] =
        '한서윤: “오늘은 부두까지만 가요. 저도 같이 갈게요.” *fx-nod*\n\n<dm-memo>DO NOT SHOW</dm-memo>\n\n범인은 선장이었다.\n\n<unknown-scene-control move="SPOILER"/>'
}
if (flag('discover')) {
    messages[8] =
        '해무항 등대에서 검은 머리의 서윤은 짙은 남색 코트 소매를 걷고 종이를 뒤집어 보았다.\n\n“선장님이 남긴 거야.”\n\n창밖에 빗방울이 맺혔다.\n<dm-memo>NEW PRIVATE</dm-memo>'
    messages.push('종이의 나머지 한쪽도 살펴보자.', '등대의 불빛이 부두를 따라 움직였다.')
}
if (flag('retake')) {
    messages[0] =
        '한서윤: “차장님, 이 열차는 바다를 지나가나요?”\n\n차장은 대답 대신 고개를 끄덕였다.\n\n한서윤: “그럼 여기가 마지막 역이네요.”\n\n<bg>tram-tracks/rain/blue</bg>\n\n<dm-memo>DO NOT SHOW</dm-memo>'
}
if (flag('vitals')) {
    messages[0] += '\n\n<status>체력: 92 / 100 | 침착함: 66% | 목적지: 전차 정류장 | 지갑: 8,000원</status>'
    messages[2] +=
        '\n\n<status>체력: 80 / 100 | 침착함: 88% | 목적지: 해무항 | 지갑: 6,500원<dm-memo>NOT THIS</dm-memo></status>\n\n<inventory>가방: 회중시계, 승선권</inventory>\n\n<pier-board>출항까지: 18분</pier-board>'
}
if (flag('album')) {
    messages[0] =
        '<div class="am-illustration-projection" data-am-asset="등대역"><img src="{{raw::등대역}}"></div>\n\n' +
        messages[0]
    messages[2] =
        '<div data-s2di-para="0" class="s2di-illust" data-s2di-asset="시계"><img src="{{raw::시계}}"></div>\n\n' +
        '{"Response":[{"source":"한서윤","text":"“시간은 충분해요. 저도 같이 갈게요.”"},' +
        '<div class="x-risu-am-illustration-projection" data-am-asset="항구"><div>DO NOT SHOW</div></div>' +
        '{"source":"지문","text":"서윤이 멈춰 선 곳은 선착장 끝이었다."}]}'
    messages[4] += '\n\n<div class="s2di-illust" data-s2di-asset="마지막"><img src="{{raw::마지막}}"></div>'
}
if (flag('still')) {
    messages[0] =
        '한서윤: “아버지의 회중시계야.” *fx-blink*\n\n<bg>seoul/clear/blue</bg>\n\n<mystery-widget>camera order</mystery-widget>\n\n그 편지 안에는 보물 지도가 들어 있었다.'
}
if (flag('inset')) {
    messages[0] =
        '<bg>cyber/rain/night</bg>\n\n한서윤: “여보세요, 내 목소리 들려?” *fx-comm*\n\n한서윤: “시계 뒤를 잘 봐.” *fx-nod*\n\n한서윤: “찾았다.” *fx-reset* *fx-cutin*\n\n한서윤: “끝났다.”'
}
if (flag('film')) {
    messages[0] = '한서윤: “차장님, 얼마 전부터 이 정류장에 전차가 안 온다면서요?”\n\n<bg>tram-tracks/clear/blue</bg>'
    messages[1] = '전차가 끊겼다는 건 소문이야.'
    messages[2] =
        '한서윤: “차장님, 저기 시계가 보이세요? *fx-react|target=차장|fx=nod* 바늘이 거꾸로 가는데요. *fx-react|target=차장|fx=nod* *fx-rack-focus* *fx-emote-question|target=차장* 이제 보이시죠?”\n\n<bg>festival/clear/blue</bg>\n\n차장: “저런, 마지막 열차가 벌써 와 버렸군요.” *fx-fg-petal* *fx-noir* *fx-trans-iris* *fx-wave-text*\n\n차장은 표를 두 장 내밀었다. *fx-spotlight* *fx-letterbox*\n\n<dm-memo>*fx-emote-heart* DO NOT SHOW</dm-memo>'
}
if (flag('markup')) {
    messages[0] =
        '한서윤: “잠깐, [[gold,glow:저 빛]] 보여? [[cyan:시계탑]]이야.” *sfx-bell* *fx-nod*\n\n<bg>harbor/clear/night</bg>\n\n<dm-memo>*fx-shake* [[red:스포일러]]</dm-memo>'
    messages[1] = '유리 너머로 불빛이 비쳤다.'
    messages[2] = '푸른 물결이 벽을 스치고 돌아갔다.'
}
if (flag('contacts')) {
    messages[0] =
        '한서윤: “바늘이 두 개 다 멈췄어. 한번 봐 줄래?”\n\n<bg>seoul/clear/blue</bg>\n\n<!--s2d-vn:touch {"touch":[{"name":"한서윤","hands":{"first":"조심해. 아주 오래된 시계거든.","again":"이젠 시간이 흐르는 것 같아."}}]}-->'
}
if (flag('exchange')) {
    messages[0] =
        '골목 끝에서 홀로그램 물고기가 꼬리를 흔들었다. 한서윤: “차장님, 저 간판 보여요?” 차장이 우산 끝으로 입구를 가리켰다. 차장: 「저기서 우회전입니다.」 “저 길이 역으로 이어져요?” 서윤은 젖은 시계를 닦았다.\n\n<bg>cyber/rain/night</bg>\n\n<dm-memo>DO NOT SHOW</dm-memo>'
}
if (flag('blocking')) {
    messages[0] =
        [
            '해 질 녘, 부두에는 바람 한 점 없었다.',
            '한서윤: “차장님, 이 시계 좀 봐 주세요.”',
            '차장: “멈춘 지 오래됐는데요.”',
            '한서윤: “방금까지는 움직였어요.”',
            ...Array.from({ length: 14 }, (_, i) => '한서윤: “차장님, ' + (i + 1) + '번 바늘이에요.”')
        ].join('\n\n') + '\n\n<bg>harbor/clear/golden</bg>'
}
if (flag('matrix')) messages[0] = name + ': ' + messages[0]
if (flag('chat-pixels') || flag('chat-actions') || flag('chat-find')) {
    const { storySample } = await import('./bench-chat-surface.mjs')
    messages.splice(0, messages.length, ...storySample)
}
const char = {
    chaId: 'seoyun',
    name,
    type: 'character',
    image: flag('cast') ? 'assets/qa-cast.png' : '',
    firstMessage: '바닷가의 기차역에는 아무도 없었다.',
    desc: '섬의 등대지기',
    personality: '침착함',
    scenario: '',
    alternateGreetings: [],
    tags: [],
    chatPage: 0,
    chatFolders: [],
    emotionImages: [],
    additionalAssets: flag('album')
        ? [
              ['등대역', 'assets/qa-0.png', 'png'],
              ['항구', 'assets/qa-1.png', 'png'],
              ['마지막', 'assets/qa-2.png', 'png'],
              ['시계', 'assets/qa-cast.png', 'png']
          ]
        : [],
    globalLore: [],
    customscript: flag('vitals')
        ? [{ comment: '부두 시간표', in: '<pier-board>(.+)<\\/pier-board>', out: '$1', type: 'editdisplay' }]
        : [],
    triggerscript: [],
    lastInteraction: 1800000000000,
    chats: [
        {
            id: 'pier',
            name: '해무역의 마지막 열차',
            note: '',
            localLore: [],
            lastDate: 1800000000000,
            fmIndex: -1,
            message: messages.map((body, i) => ({
                chatId: 'turn-' + i,
                role: i % 2 ? 'user' : 'char',
                time: 1700000000000 + i,
                data: body
            }))
        }
    ]
}
const db = {
    characters: [char],
    botPresets: [],
    botPresetsId: 0,
    modules: [],
    enabledModules: [],
    username: '지우',
    language: 'ko',
    didFirstSetup: true,
    aiModel: 'echo_model',
    subModel: 'echo_model',
    echoMessage: '작은 등대',
    echoDelay: 0,
    plugins: [],
    pluginCustomStorage: {},
    personas: [],
    zoomsize: 100,
    fixedChatTextarea: true
}
const errors = [],
    providerCalls = [],
    artCalls = []
// Only the disposable loopback server can receive desktop image requests.
const artPath = '/qa/v5/generate-image'
const artUrl = (web ? 'https://fixture.invalid' : 'http://127.0.0.1:' + (port + 2)) + artPath
const mockedModel =
    flag('nai') ||
    flag('wardrobe') ||
    flag('artdesk') ||
    flag('still') ||
    flag('responses') ||
    flag('auto') ||
    flag('director') ||
    flag('storyboard') ||
    flag('summary') ||
    flag('blocking') ||
    flag('long-summary')
// Hold each short-lived mock response while checking its own stop control.
// Otherwise a slow screenshot can measure the next request's entry animation.
const activityGates = new Map()
function activityGate(kind) {
    if (!activityGates.has(kind)) activityGates.set(kind, Promise.withResolvers())
    return activityGates.get(kind)
}
async function respondAfterCheck(kind, delay) {
    if (!flag('activity')) return new Promise((resolve) => setTimeout(resolve, delay))
    let timer
    try {
        await Promise.race([
            activityGate(kind).promise,
            new Promise((resolve) => {
                timer = setTimeout(resolve, 12000)
            })
        ])
    } finally {
        clearTimeout(timer)
    }
}
async function mockImage(body, auth) {
    artCalls.push({ body, auth })
    if ((flag('queue') && flag('halt') && artCalls.length === 2) || (flag('artinterrupt') && artCalls.length === 1)) {
        await new Promise((r) => setTimeout(r, 1800))
        return null
    }
    const { zipSync } = await import('fflate')
    const fixture =
        flag('versions') && artCalls.length === 2 && process.env.RP_STORY_ALT
            ? process.env.RP_STORY_ALT
            : process.env.RP_STORY_PAGE
    return Buffer.from(
        zipSync({ 'image_0.png': fixture ? await readFile(fixture) : Buffer.from(await sampleArt(), 'base64') })
    )
}

const modelServer = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    if (req.method === 'OPTIONS') {
        res.writeHead(204).end()
        return
    }
    if (!web && flag('nai') && req.method === 'POST' && req.url === artPath) {
        if (req.headers.authorization !== 'Bearer fixture-only') return res.writeHead(401).end()
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const data = await mockImage(JSON.parse(Buffer.concat(chunks).toString()), req.headers.authorization)
        if (!data) return res.destroy()
        res.setHeader('Content-Type', 'application/zip')
        return res.end(data)
    }
    if (req.method !== 'POST' || req.url !== '/v1/completions') {
        res.writeHead(400).end()
        return
    }
    let body = ''
    for await (const chunk of req) body += chunk.toString()
    const input = JSON.parse(body)
    providerCalls.push(input)
    if (flag('wardrobe') || flag('artdesk')) {
        const { simulateArtPlan } = await import('./bench-illustration.mjs')
        const sample = simulateArtPlan(input.prompt)
        if (flag('artinterrupt') && providerCalls.length === 3)
            await new Promise((resolve) => setTimeout(resolve, 1800))
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ choices: [{ text: JSON.stringify(sample) }] }))
    }
    if (flag('still')) {
        res.setHeader('content-type', 'application/json')
        const scene = 'A watchmaker holding an antique pocket watch by the bridge at blue hour.'
        return res.end(JSON.stringify({ choices: [{ text: JSON.stringify({ scene }) }] }))
    }
    if (flag('responses')) {
        const answer = {
            replies: [
                { zone: 'hands', first: '잠깐, 태엽을 감아 볼게.', again: '들려? 이제 째깍거리잖아.' },
                { zone: 'head', first: '선택하지 않은 부위' }
            ],
            scenes: [{ id: 1, subject: '차장', camera: 'near' }]
        }
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ choices: [{ text: JSON.stringify(answer) }] }))
    }
    if (flag('long-summary')) {
        const prompt = input.prompt.slice(input.prompt.indexOf('{"source":['))
        const { source } = JSON.parse(prompt.slice(0, prompt.lastIndexOf('}') + 1))
        const last = source.at(-1)
        const answer =
            providerCalls.length === 5
                ? { error: 'interrupted' }
                : input.prompt.includes('independent continuity editor')
                  ? { issues: [] }
                  : {
                        items: [
                            {
                                id: last.id,
                                kind: 'event',
                                summary: '기록을 대조했다. ' + last.turn + '번 ' + last.paragraph + '문단',
                                quote: last.text.slice(-32)
                            }
                        ]
                    }
        await new Promise((r) => setTimeout(r, 95))
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ choices: [{ text: JSON.stringify(answer) }] }))
    }
    if (flag('summary')) {
        const draft = input.prompt.includes('Draft a catch-up')
        const audit = input.prompt.includes('independent continuity editor')
        const answer = audit
            ? { issues: [{ id: 3, code: 'attribution', note: '아직 도착하지 않았다. 동행 제안으로 고친다.' }] }
            : {
                  items: [
                      {
                          id: 3,
                          kind: 'statement',
                          quote: '오늘은 부두까지만 가요.',
                          summary: draft
                              ? '두 사람은 이미 부두에 도착했다.'
                              : '한서윤은 차가 부두까지만 간다며 함께 가겠다고 했다.'
                      }
                  ]
              }
        await respondAfterCheck(draft ? 'recap' : audit ? 'critique' : 'rewrite', 190)
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ choices: [{ text: JSON.stringify(answer) }] }))
    }
    if (flag('duet')) {
        const beats = [
            { sources: [1], purpose: 'converse', action: 'One passenger points at the clock in her hand.', quotes: [1] }
        ]
        const pages = [
            {
                intent: '시계를 본 뒤 차장의 반응이 드러난다.',
                focus: 3,
                frames: [
                    {
                        id: 1,
                        row: 1,
                        shot: 'pair',
                        view: 'eye',
                        anchor: 'center',
                        gaze: 'right',
                        space: 'left',
                        ratio: 1
                    },
                    {
                        id: 2,
                        row: 2,
                        shot: 'detail',
                        view: 'overhead',
                        anchor: 'center',
                        gaze: 'none',
                        space: 'right',
                        ratio: 0.85
                    },
                    {
                        id: 3,
                        row: 3,
                        shot: 'reaction',
                        view: 'side',
                        anchor: 'left',
                        gaze: 'right',
                        space: 'right',
                        ratio: 1.3
                    }
                ]
            }
        ]
        const panels = [
            'A conductor faces a woman at the tram stop.',
            'Her open palm holds a still pocket watch.',
            'The conductor glances at the headlight.'
        ].map((visual, i) => ({ visual, beat: i + 1, shot: pages[0].frames[i].shot, space: 'right', actors: [] }))
        const answer = input.prompt.includes('Adapt fiction')
            ? { beats }
            : input.prompt.includes('Create the page breakdown')
              ? { pages }
              : { panels }
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ choices: [{ text: JSON.stringify(answer) }] }))
    }
    if (flag('storyboard')) {
        const beats = [
            { sources: [1], purpose: 'open', action: 'Wind sweeps over the harbor roof.', quotes: [] },
            { sources: [1], purpose: 'lead', action: 'A thumb curls around the edge of a weathered note.', quotes: [] },
            {
                sources: [2],
                purpose: 'reveal',
                action: 'A young lighthouse keeper looks up over her shoulder.',
                quotes: [1]
            },
            { sources: [3], purpose: 'response', action: 'Her eyes shift toward the window.', quotes: [] },
            {
                sources: [3],
                purpose: 'rest',
                action: 'Rain beads on the cabin window over a distant beacon.',
                quotes: []
            }
        ]
        const shots = ['wide', 'detail', 'shoulder', 'extreme', 'empty']
        const pages = [
            {
                intent: '발신인을 알게 된 순간, 빗소리만 남는다.',
                focus: 3,
                frames: beats.map((b, i) => ({
                    id: i + 1,
                    row: [1, 1, 2, 3, 3][i],
                    scale: [1.35, 0.9, 1.55, 1.25, 0.8][i],
                    shot: shots[i],
                    view: ['above', 'overhead', 'behind', 'side', 'eye'][i],
                    anchor: ['empty', 'empty', 'left', 'right', 'empty'][i],
                    gaze: i === 2 ? 'right' : 'none',
                    space: 'right',
                    gap: [0, 28, 225, 40, 170][i],
                    align: [50, 78, 50, 19, 50][i],
                    width: [100, 63, 100, 75, 100][i],
                    ratio: [0.55, 0.75, 1.15, 0.52, 0.85][i]
                }))
            }
        ]
        const panels = beats.map((b, i) => ({
            beat: i + 1,
            visual: b.action,
            actors: [],
            space: 'right',
            shot: shots[i]
        }))
        if (flag('acting')) {
            for (const [i, pose] of [
                [2, 'One hand holds the note at her chest.'],
                [3, 'Her eyes widen as she turns toward the light.']
            ]) {
                panels[i].actors = [1]
                panels[i].acting = [
                    {
                        actor: 1,
                        position: i === 2 ? 'left' : 'right',
                        gaze: i === 2 ? 'right' : 'left',
                        pose,
                        outfit: 1
                    }
                ]
            }
        }
        const answer = input.prompt.includes('Adapt fiction')
            ? { beats }
            : input.prompt.includes('Create the page breakdown')
              ? { pages }
              : { panels }
        if (flag('bridge') && input.prompt.includes('Insert silent bridging frames')) {
            delete answer.panels
            answer.pages = [
                {
                    intent: '편지 끝의 물기에서 눈을 떼지 못한다.',
                    focus: 2,
                    frames: [
                        {
                            id: 1,
                            source: 'before',
                            purpose: 'lead',
                            row: 1,
                            scale: 1,
                            shot: 'detail',
                            view: 'above',
                            anchor: 'empty',
                            gaze: 'none',
                            actors: [],
                            visual: 'A raindrop hangs from a folded corner of the weathered paper.',
                            width: 64,
                            ratio: 0.66,
                            align: 70,
                            gap: 40
                        },
                        {
                            id: 2,
                            source: 'before',
                            purpose: 'response',
                            row: 2,
                            scale: 1.3,
                            shot: 'profile',
                            view: 'side',
                            anchor: 'left',
                            gaze: 'down',
                            actors: [1],
                            visual: 'The keeper lowers her gaze with pursed lips.',
                            width: 90,
                            ratio: 0.8,
                            align: 18,
                            gap: 64,
                            acting: [
                                {
                                    actor: 1,
                                    position: 'left',
                                    gaze: 'down',
                                    outfit: 1,
                                    pose: 'Her eyes lower to the paper.'
                                }
                            ]
                        },
                        {
                            id: 3,
                            source: 'before',
                            purpose: 'rest',
                            row: 2,
                            scale: 1,
                            shot: 'empty',
                            view: 'eye',
                            anchor: 'empty',
                            gaze: 'none',
                            actors: [],
                            visual: 'Wet glass catches the distant glow of the lighthouse.',
                            width: 100,
                            ratio: 0.56,
                            align: 50,
                            gap: 126
                        }
                    ]
                }
            ]
        } else if (flag('reboard') && input.prompt.includes('Restage selected panels')) {
            answer.panels = [
                {
                    number: 1,
                    shot: 'low',
                    view: 'below',
                    anchor: 'right',
                    gaze: 'down',
                    actors: [1],
                    space: 'left',
                    intention: '편지 끝에서 멈춘 손끝과 내려다보는 눈을 함께 잡는다.',
                    visual: 'A low view past the fluttering page to the keeper narrowing her eyes against the rain.',
                    acting: [
                        {
                            actor: 1,
                            position: 'right',
                            gaze: 'down',
                            pose: 'She pinches the torn edge with the tip of her thumb.',
                            outfit: 1
                        }
                    ]
                }
            ]
        } else if (flag('patchPanels') && answer.panels) {
            answer.panels =
                providerCalls.length === 3 ? panels.filter((p) => p.beat !== 3) : panels.filter((p) => p.beat === 3)
        }
        if (flag('discover') && answer.beats) {
            for (const b of beats) b.place = '해무항 등대'
            answer.characters = [
                {
                    name: '서윤',
                    source: 1,
                    appearance: 'long black hair, chestnut eyes',
                    outfits: [{ name: '등대지기 근무복', tags: 'navy coat, rolled sleeves' }]
                }
            ]
            answer.places = [
                {
                    name: '해무항 등대',
                    source: 1,
                    description: 'A round white stone lighthouse at the end of the pier.'
                }
            ]
        }
        await respondAfterCheck(answer.beats ? 'beats' : answer.pages ? 'board' : 'artPlan', 300)
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ choices: [{ text: JSON.stringify(answer) }] }))
    }
    if (input.prompt.includes('You direct a visual novel')) {
        const chunk = input.prompt.slice(input.prompt.lastIndexOf('{"orientation":'))
        const lines = JSON.parse(chunk.slice(0, chunk.lastIndexOf('}') + 1)).lines
        const scenes = flag('exchange')
            ? lines.map(({ id }) => {
                  const scene = 'cyber/rain/night'
                  if (id === 1) return { id, scene, frame: 'setting', speaker: '지문' }
                  if (id === 3 || id === 4)
                      return {
                          id,
                          scene,
                          subject: '차장',
                          speaker: id === 3 ? '차장' : '한서윤',
                          frame: 'pair',
                          pos: 'left',
                          depth: 'middle',
                          facing: 'right',
                          listeners: [{ name: '한서윤', pos: 'right', facing: 'left', depth: 'back' }]
                      }
                  if (id === 6)
                      return {
                          id,
                          scene,
                          frame: 'solo',
                          subject: '한서윤',
                          speaker: '서술',
                          camera: 'near',
                          pos: 'middle',
                          motion: 'droop'
                      }
                  return {
                      id,
                      scene,
                      frame: 'solo',
                      subject: '한서윤',
                      speaker: '한서윤',
                      pos: 'right',
                      camera: id === 5 ? 'near' : 'far',
                      motion: 'lean'
                  }
              })
            : flag('blocking')
              ? lines.map(({ id }) => {
                    const second = lines.length === 2
                    if (!second && id === 1)
                        return { id, frame: 'setting', subject: '', speaker: '', scene: 'harbor/clear/golden' }
                    if (!second && id === 3)
                        return {
                            id,
                            frame: 'pair',
                            subject: '차장',
                            speaker: '차장',
                            camera: 'far',
                            listeners: [{ name: '한서윤' }]
                        }
                    if (!second && id === 4)
                        return {
                            id,
                            frame: 'solo',
                            subject: '한서윤',
                            camera: 'near',
                            depth: 'front',
                            pos: 'middle',
                            facing: 'left',
                            motion: 'lean'
                        }
                    return {
                        id,
                        frame: 'pair',
                        speaker: '한서윤',
                        subject: '한서윤',
                        ...(second ? {} : { depth: 'middle', facing: 'left', pos: 'right' }),
                        listeners: [
                            {
                                name: '차장',
                                ...(second ? {} : { pos: 'left', depth: 'back', facing: 'right', bubble: '…' })
                            }
                        ]
                    }
                })
              : lines.map(({ id, words }) => ({
                    id,
                    speaker: '한서윤',
                    subject: '한서윤',
                    motion: id === 1 ? 'lean' : 'nod',
                    light: 'dusk',
                    pos: 'right',
                    camera: 'near',
                    scene: words.includes('전차') ? 'tram-tracks/rain/blue' : undefined,
                    listeners: words.includes('부두')
                        ? [{ name: '차장', motion: 'nod', pos: 'left', bubble: '?!' }]
                        : [],
                    events: [{ when: '부두', target: '차장', bubble: '…', motion: 'nod' }],
                    choices: ['승차권을 건넨다.', '부두행 막차 시간을 묻는다.']
                }))
        if (flag('retake')) {
            await new Promise((r) => setTimeout(r, 300))
            res.setHeader('content-type', 'application/json')
            const first = {
                id: 1,
                subject: '한서윤',
                speaker: '한서윤',
                frame: 'pair',
                pos: 'right',
                facing: 'left',
                depth: 'front',
                camera: 'near',
                listeners: [{ name: '차장', pos: 'left', depth: 'back', facing: 'right' }]
            }
            const third = { id: 3, subject: '한서윤', speaker: '한서윤', frame: 'solo', pos: 'right', camera: 'near' }
            const result =
                providerCalls.length === 1
                    ? '{"scenes":[' + JSON.stringify(first) + ',' + JSON.stringify(third) + ',{"id":2,"cam'
                    : JSON.stringify({
                          scenes: lines.map(({ id }) =>
                              id === 2
                                  ? {
                                        id: 2,
                                        speaker: '지문',
                                        subject: '차장',
                                        frame: 'solo',
                                        pos: 'left',
                                        motion: 'nod'
                                    }
                                  : {
                                        id: 1,
                                        subject: '한서윤',
                                        frame: 'solo',
                                        pos: 'middle',
                                        camera: 'far',
                                        depth: 'back'
                                    }
                          )
                      })
            return res.end(JSON.stringify({ choices: [{ text: result }] }))
        }
        await new Promise((r) => setTimeout(r, flag('activity') ? 1800 : 450))
        res.setHeader('content-type', 'application/json')
        return res.end(JSON.stringify({ choices: [{ text: JSON.stringify({ scenes }) }] }))
    }
    const answer = input.prompt.includes('Proofread a roleplay')
        ? {
              changes: [
                  { type: 'name', paragraph: 1, before: '한서연', after: '한서윤', reason: '등록된 표기와 달라요.' }
              ]
          }
        : {
              facts: [
                  {
                      id: 1,
                      quote: '저 탑에',
                      kind: 'place',
                      title: '바닷가의 탑',
                      summary: '탑에 가 보았는지 물었다.',
                      status: 'question'
                  }
              ]
          }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ choices: [{ text: JSON.stringify(answer) }] }))
})
let context, server, browser, page
const shot = async (key) => {
    if (process.env.RP_SHOTS)
        await page.screenshot({
            path: path.join(process.env.RP_SHOTS, (flag('light') ? 'light-' : '') + label + '-' + key + '.png'),
            animations: key === 'spell' || flag('film') || flag('inset') ? 'allow' : 'disabled'
        })
}
async function boot() {
    if (mockedModel) {
        modelServer.listen(port + 2, '127.0.0.1')
        await once(modelServer, 'listening')
    }
    if (!web) {
        server = await startServer({ port, data, appRoot: path.resolve(opt('app', '.')) })
        const jwt = await shellLogin(port, server.shellToken)
        await writeDb(port, jwt, Buffer.concat([RISUSAVE_MAGIC, packr().pack(db)]))
    }
    browser = wk ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
    context = await browser.newContext({
        viewport: narrow ? { width: 320, height: 568 } : phone ? { width: 390, height: 844 } : { width: 1416, height: 800 },
        locale: 'ko-KR',
        deviceScaleFactor: flag('stage') && phone ? 3 : 1,
        reducedMotion: 'reduce',
        hasTouch: phone,
        isMobile: phone,
        serviceWorkers: 'block'
    })
    await context.addInitScript({
        content:
            (web ? '' : shellInjection(server.shellToken)) +
            ';localStorage.setItem("risupost-ui-mode","' +
            (flag('classic') ? 'classic' : 'new') +
            '")'
    })
    page = await context.newPage()
    const mime = {
        js: 'text/javascript',
        mjs: 'text/javascript',
        json: 'application/json',
        html: 'text/html',
        css: 'text/css',
        svg: 'image/svg+xml',
        wasm: 'application/wasm',
        woff2: 'font/woff2',
        png: 'image/png'
    }
    const root = path.resolve(opt('web-dist', 'dist-web-test'))
    await page.route('**/*', async (route) => {
        if (flag('album')) {
            const id = [0, 1, 2].find((n) =>
                route
                    .request()
                    .url()
                    .includes('/api/asset/' + Buffer.from('assets/qa-' + n + '.png').toString('hex'))
            )
            if (id != null) {
                const file = process.env.STORY_ALBUM?.split('|')[id]
                return route.fulfill({
                    status: 200,
                    body: file ? await readFile(file) : Buffer.from(await sampleArt(), 'base64'),
                    contentType: 'image/png'
                })
            }
        }
        if (
            flag('cast') &&
            route
                .request()
                .url()
                .includes('/api/asset/' + Buffer.from('assets/qa-cast.png').toString('hex'))
        ) {
            const image = process.env.STORY_VN_ART
                ? await readFile(process.env.STORY_VN_ART)
                : Buffer.from(await sampleArt(), 'base64')
            return route.fulfill({ status: 200, body: image, contentType: 'image/png' })
        }
        const u = new URL(route.request().url())
        if (mockedModel && web && u.href === 'https://text.fixture.invalid/v1/completions') {
            const req = route.request()
            const response = await fetch('http://127.0.0.1:' + (port + 2) + '/v1/completions', {
                method: req.method(),
                body: req.postDataBuffer(),
                headers: { 'content-type': 'application/json' }
            })
            return route.fulfill({
                status: response.status,
                headers: {
                    'Access-Control-Allow-Origin': origin,
                    'Access-Control-Allow-Headers': 'Content-Type',
                    'Access-Control-Allow-Methods': 'POST, OPTIONS'
                },
                contentType: 'application/json',
                body: await response.text()
            })
        }
        if (mockedModel && u.origin === 'http://127.0.0.1:' + (port + 2)) return route.continue()
        if (flag('nai') && u.href === artUrl) {
            const req = route.request()
            const headers = {
                'Access-Control-Allow-Origin': origin,
                'Access-Control-Allow-Headers': 'Content-Type, Authorization',
                'Access-Control-Allow-Methods': 'POST, OPTIONS'
            }
            if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
            const body = await mockImage(req.postDataJSON(), req.headers().authorization)
            if (!body) {
                if (!page.isClosed()) await route.abort('aborted').catch(() => {})
                return
            }
            return route.fulfill({ status: 200, headers, contentType: 'application/zip', body })
        }
        if (u.origin !== origin) return route.abort()
        // WebKit intercepts object URLs as well as network requests. Keep the
        // page's own image buffers out of the static-file fixture.
        if (!web || u.protocol === 'blob:') return route.continue()
        const f = path.resolve(root, decodeURIComponent(u.pathname.slice(base.length)) || 'index.html')
        if (!u.pathname.startsWith(base) || !f.startsWith(root + path.sep)) return route.abort()
        try {
            return await route.fulfill({
                body: await readFile(f),
                contentType: mime[path.extname(f).slice(1)] || 'application/octet-stream'
            })
        } catch {
            return route.fulfill({ status: 404 })
        }
    })
    page.on('pageerror', (e) => {
        errors.push(e.message)
        console.log('renderer', String(e.stack || e).slice(0, 700))
    })
    page.on('console', (m) => {
        if (m.type() === 'error' && !/Failed to load resource/i.test(m.text()))
            console.log('console', m.text().slice(0, 210))
    })
    page.setDefaultTimeout(15000)
    await page.goto(origin + base, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__risupostTest?.DBState?.db?.language)
    if (flag('settings') && !web) return
    if (web) {
        await page.getByTestId('web-start').waitFor()
        await page.evaluate(() => {
            window.__risupostTest.DBState.db.language = 'ko'
        })
        await page.getByText('리스에서 대화 골라 가져오기', { exact: true }).click()
        await transfer(db)
    } else {
        if (flag('undo')) {
            await openMove()
            await transfer(db)
            return
        }
        if (phone) await page.getByRole('button', { name: '이어서 대화' }).click()
        else await page.getByText(name, { exact: true }).filter({ visible: true }).first().click()
    }
    await page.locator('[data-composer] textarea.text-input-area:visible').first().waitFor()
    await page
        .getByText(flag('duet') ? '정류장에 빗방울이 떨어졌다.' : '창밖에 빗방울이 맺혔다.', { exact: false })
        .last()
        .waitFor()
    await page.evaluate(() => {
        const db = window.__risupostTest.DBState.db
        db.aiModel = db.subModel = 'echo_model'
        db.echoDelay = 0
    })
    if (flag('light')) {
        const count = await page.evaluate(async () => {
            const api = window.__risupostTest
            const db = api.DBState.db
            db.colorSchemeName = 'light'
            db.colorScheme = {
                bgcolor: '#ffffff', darkbg: '#f0f0f0', borderc: '#0f172a', selected: '#e0e0e0', draculared: '#ff5555',
                textcolor: '#0f172a', textcolor2: '#64748b', darkBorderc: '#d1d5db', darkbutton: '#e5e7eb', primary: '#2563eb', type:'light'
            }
            if (!await api.flushSaves()) throw Error('Cannot persist disposable light theme')
            return db.characters.length
        })
        await page.reload({waitUntil:'domcontentloaded'})
        await page.waitForFunction(count => window.__risupostTest?.DBState?.db?.characters?.length === count, count)
        await page.evaluate(() => window.__risupostTest.DBState.db.language = 'ko')
        await page.waitForFunction(()=>document.documentElement.style.colorScheme === 'light')
        const composer = page.locator('[data-composer] textarea.text-input-area:visible').first()
        if (!await composer.isVisible()) {
            if (phone) {
                const pick = page.getByRole('button', {name:'캐릭터 고르기'})
                const resume = page.getByRole('button', {name:'이어서 대화'})
                await pick.or(resume).first().waitFor()
                if (await resume.isVisible()) await resume.click()
                else {
                    await pick.click()
                    await page.getByText(name,{exact:true}).filter({visible:true}).first().click()
                }
            } else await page.getByText(name, { exact: true }).filter({ visible: true }).first().click()
        }
        await composer.waitFor()
    }
    await shot('chat')
}
async function sampleArt() {
    return await page.evaluate(() => {
        const image = document.createElement('canvas')
        image.width = 480
        image.height = 720
        const p = image.getContext('2d')
        const fill = p.createLinearGradient(0, 0, 320, 720)
        fill.addColorStop(0, '#344d68')
        fill.addColorStop(1, '#efbda7')
        p.fillStyle = fill
        p.fillRect(0, 0, 480, 720)
        p.fillStyle = 'white'
        p.beginPath()
        p.arc(242, 247, 70, 0, 2 * Math.PI)
        p.fill()
        return image.toDataURL().split(',')[1]
    })
}
async function setupDrawing() {
    await page.evaluate((NAIImgUrl) => {
        const db = window.__risupostTest.DBState.db
        Object.assign(db, {
            sdProvider: 'novelai',
            NAIApiKey: 'fixture-only',
            NAIImgUrl,
            NAIImgModel: 'nai-diffusion-5-full',
            NAII2I: true,
            NAIImgConfig: {
                ...db.NAIImgConfig,
                width: 832,
                height: 1216,
                sampler: 'k_euler_ancestral',
                steps: 24,
                scale: 5
            }
        })
    }, artUrl)
}
async function checkDraw(studio, whole) {
    await setupDrawing()
    const before = artCalls.length
    await studio.getByRole('button', { name: 'V5 그리기' }).click()
    const modal = page.locator('.source')
    if (whole) await modal.getByRole('button', { name: /한 쪽 통째로/ }).click()
    const fields = modal.getByLabel('그림 지시문')
    await visible(fields.first())
    const shots = [
        'A lighthouse keeper at the pier, holding a folded letter.',
        'Wind blows over the station clock.',
        'Rain falling on a train window.'
    ]
    if (whole) assert.equal(await fields.count(), flag('storyboard') ? 5 : 3)
    if (!flag('storyboard')) for (let i = 0; i < (await fields.count()); i++) await fields.nth(i).fill(shots[i])
    await shot(whole ? 'v5-page' : 'v5-panel')
    assert.equal(artCalls.length, before)
    await modal.getByRole('button', { name: whole ? /쪽 그리기 · 1장/ : /번 컷 그리기 · 1장/ }).click()
    const use = modal.getByRole('button', { name: whole ? '쪽 배치에 맞춰 자르기' : '이 컷에 사용' })
    await visible(use)
    assert.equal(artCalls.length, before + 1)
    const { body, auth } = artCalls.at(-1)
    assert.equal(auth, 'Bearer fixture-only')
    assert.equal(body.model, 'nai-diffusion-5-full')
    assert.equal(body.parameters.n_samples, 1)
    assert.equal(body.action, 'generate')
    assert.equal(body.parameters.image, undefined)
    assert.equal(body.parameters.params_version, 4)
    assert.ok(!JSON.stringify(body).includes('서윤은 종이를') && !JSON.stringify(body).includes('선장님이 남긴'))
    assert.match(body.input, /Japanese manga/)
    if (flag('storyboard')) {
        assert.match(body.input, /Wind sweeps over the harbor roof/)
        assert.match(body.input, /Panel 5/)
        if (flag('acting')) {
            assert.ok(JSON.stringify(body).includes('blue pea coat'))
            assert.ok(JSON.stringify(body).includes('One hand holds the note at her chest'))
        }
    } else assert.ok(body.input.includes(shots[0]))
    if (whole) {
        assert.match(body.input, /Panel 3/)
        assert.match(body.input, /right to left/)
        if (!flag('storyboard')) assert.ok(body.input.includes(shots[2]))
    }
    await use.click()
    await visible(studio.getByRole('button', { name: '이 컷에서 그림 빼기' }))
    console.log(whole ? 'V5 page composition and consent verified' : 'V5 panel prompt and consent verified')
}
async function transfer(input) {
    if (flag('partial')) {
        input = structuredClone(input)
        const sibling = structuredClone(input.characters[0].chats[0])
        sibling.id = 'different-chat'
        sibling.name = '나중에 지울 대화'
        sibling.message = [{ chatId: 'different-msg', role: 'char', data: '이 대화는 그대로 둡니다.' }]
        input.characters[0].chats.push(sibling)
    }
    const area = page.getByTestId('transfer-page')
    await area.waitFor()
    if (flag('sqlite')) {
        const { DatabaseSync } = await import('node:sqlite')
        const folder = path.join(data, 'pocket-source')
        await mkdir(folder, { recursive: true })
        const file = path.join(folder, 'risuai.db')
        const sql = new DatabaseSync(file)
        try {
            sql.exec('PRAGMA journal_mode=WAL; CREATE TABLE kv(key TEXT PRIMARY KEY, value BLOB)')
            const save = sql.prepare('INSERT INTO kv VALUES(?,?)')
            const asset = 'assets/profile.png'
            const png = await sampleArt()
            const data = structuredClone(input)
            data.characters[0].image = asset
            save.run('database/database.bin', Buffer.concat([RISUSAVE_MAGIC, packr().pack(data)]))
            save.run(asset, Buffer.from(png, 'base64'))
            save.run('assets/unused.png', Buffer.alloc(1024 * 1024))
        } finally {
            sql.close()
        }
        const original = await readFile(file)
        await area.locator('..').locator('input[webkitdirectory]').first().setInputFiles(folder)
        await area
            .getByText(/PocketRisu/)
            .first()
            .waitFor()
        assert.deepEqual(await readFile(file), original)
    } else
        await area
            .locator('..')
            .locator('input[type=file]:not([webkitdirectory])')
            .first()
            .setInputFiles({
                name: 'source.json',
                mimeType: 'application/json',
                buffer: Buffer.from(JSON.stringify(input))
            })
    await area.getByRole('button', { name: '전체 선택', exact: true }).click()
    await shot('scope')
    await area.getByRole('button', { name: '선택 확인' }).click()
    await area.getByRole('button', { name: '선택한 항목 가져오기' }).click()
    await area.getByRole('button', { name: '마지막 대화 열기' }).waitFor()
    await shot('imported')
    if (flag('sqlite')) {
        const path = await page.evaluate(() => window.__risupostTest.DBState.db.characters.at(-1).image)
        assert.match(path, /^assets\/[a-f0-9]{64}\.png$/)
        console.log('Read-only SQLite and profile image verified')
    }
    await area.getByRole('button', { name: '마지막 대화 열기' }).click()
}
async function verifySettings() {
    const ui = page.locator('.rs-setting-cont[data-settings-layout]')
    const change = ui.locator('[data-settings-layout-switch]')
    const previous = ui.locator('.previous-directory')
    const more = previous.locator('button[aria-expanded]')
    const story = ui.locator('.story-ui.options')
    const key = 'risupost.settings.layout'
    const layout = () => page.evaluate((k) => localStorage.getItem(k), key)
    const open = async (index = -1) => {
        await page.evaluate(async (i) => {
            const { stores } = await window.__risupostTest.golden()
            stores.SettingsMenuIndex.set(i)
            stores.settingsOpen.set(true)
        }, index)
    }
    const testButton = async (label) => {
        await visible(change)
        assert.equal((await change.innerText()).replace(/\s+/g, ' ').trim(), label)
        assert.ok(await change.evaluate((b) => b.clientWidth >= b.scrollWidth && b.clientHeight >= b.scrollHeight))
    }
    const fromNew = '예전 레이아웃으로 돌아가기'
    const fromOld = '새 설정 레이아웃으로 전환'
    await open()
    await visible(ui.locator('.directory'))
    await testButton(fromNew)
    if (!phone) await visible(ui.locator('.overview'))
    await shot('directory')
    await change.click()
    await visible(previous)
    await testButton(fromOld)
    assert.equal(await layout(), 'previous')
    if (!phone) await visible(previous.locator('button[aria-current=page]'))
    assert.equal(await more.getAttribute('aria-expanded'), 'false')
    await shot('previous')
    await more.click()
    assert.equal(await more.getAttribute('aria-expanded'), 'true')
    await previous.getByText('읽기와 이야기 도구', { exact: true }).click()
    await visible(story)
    if (!phone) {
        const stage = story.locator('select').first()
        await stage.selectOption('4')
        const original = await stage.elementHandle()
        await change.click()
        await visible(ui.locator('.crumb'))
        assert.equal(await stage.inputValue(), '4')
        assert.ok(await original.evaluate((e) => e.isConnected))
        await ui.locator('.crumb .pin').click()
        await change.click()
        assert.ok(await original.evaluate((e) => e.isConnected))
        await visible(previous)
    } else {
        await open()
        await visible(previous)
    }
    await previous.getByText('원클릭 이사', { exact: true }).click()
    await visible(page.getByTestId('transfer-page'))
    if (phone) await open()
    await previous.locator('button').first().click()
    const search = page.locator('input[placeholder*="설정 검색"]:visible').last()
    await search.fill('문단')
    await page.keyboard.press('Escape')
    await search.waitFor({ state: 'hidden' })
    await page.evaluate(() => window.__risupostTest.flushSaves())
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__risupostTest?.DBState?.db?.language === 'ko')
    await open()
    await visible(previous)
    await testButton(fromOld)
    assert.equal(await more.getAttribute('aria-expanded'), 'true')
    await more.click()
    assert.equal(await more.getAttribute('aria-expanded'), 'false')
    await open(6)
    if (phone) await open()
    else await visible(previous.locator('button[aria-current=page]'))
    if (!phone) assert.equal(await more.getAttribute('aria-expanded'), 'true')
    await change.click()
    await visible(ui.locator('.directory'))
    await testButton(fromNew)
    assert.equal(await layout(), 'organized')
    assert.equal(
        await page.evaluate(() => localStorage.getItem('risupost-ui-mode')),
        flag('classic') ? 'classic' : 'new'
    )
    if (!phone) {
        await open(28)
        await visible(story)
        assert.equal(await ui.locator('.crumb .pin').getAttribute('aria-pressed'), 'true')
        assert.equal(await story.locator('select').first().inputValue(), '4')
    }
    console.log(
        'Verified settings switch, search, transfer, mode persistence, and active page',
        flag('classic') ? 'classic' : 'new'
    )
}
async function openMove() {
    await page.locator('button[aria-label="설정"]:visible').first().click()
    await page.locator('.directory').getByText('원클릭 이사', { exact: true }).last().click()
    await visible(page.getByTestId('transfer-page'))
}
async function checkUndo() {
    const count = web ? 1 : 2,
        partial = flag('partial'),
        remaining = partial ? count : count - 1
    await page.waitForFunction((count) => window.__risupostTest.DBState.db.characters.length === count, count)
    const original = await page.evaluate(() =>
        JSON.parse(JSON.stringify(window.__risupostTest.DBState.db.characters.at(-1)))
    )
    if (partial) {
        assert.equal(original.chats.length, 2)
        await paragraph()
        await visible(page.getByText('문단을 수정했어요.', { exact: true }))
    }
    assert.ok(await page.evaluate(() => window.__risupostTest.flushSaves()), 'save before reopening')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction((count) => window.__risupostTest?.DBState?.db?.characters?.length === count, count)
    await page.evaluate(() => (window.__risupostTest.DBState.db.language = 'ko'))
    await openMove()
    const area = page.getByTestId('transfer-page')
    await area.locator('details summary').first().click()
    await area.getByText('이번 이사 되돌리기').first().click()
    if (partial) await visible(page.getByText(/유지할 항목/))
    await shot('undo-preview')
    await page
        .getByRole('button', { name: /^(예|네|확인|Yes)$/ })
        .last()
        .click()
    try {
        await visible(
            area.getByText(
                partial ? '수정한 내용과 연결된 항목은 남기고 되돌렸어요.' : '이번에 추가한 항목을 되돌렸어요.'
            )
        )
    } catch (e) {
        const now = await page.evaluate(() =>
            JSON.parse(JSON.stringify(window.__risupostTest.DBState.db.characters.at(-1)))
        )
        if (now?.chaId === original.chaId) {
            const diff = (a, b) =>
                [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
                    (k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])
                )
            console.log('Changed fields', diff(original, now), diff(original.chats[0], now.chats[0]))
        }
        throw e
    }
    assert.equal(await page.evaluate(() => window.__risupostTest.DBState.db.characters.length), remaining)
    assert.ok(await page.evaluate(() => window.__risupostTest.flushSaves()), 'save before reopening')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__risupostTest?.DBState?.db?.language)
    await page.waitForFunction((count) => window.__risupostTest.DBState.db.characters.length === count, remaining)
    if (!web) assert.equal(await page.evaluate(() => window.__risupostTest.DBState.db.characters[0].chaId), 'seoyun')
    if (partial) {
        // At startup a saved chat can be a lazy placeholder. Open it through
        // the character list, just as a user would, before inspecting the text.
        if (!(await page.locator('[data-composer] textarea.text-input-area:visible').count())) {
            await page
                .locator('[data-cha-id="' + original.chaId + '"]:visible')
                .first()
                .click()
        }
        await visible(page.getByText('창밖에 빗방울이 맺혔다.', { exact: false }).last())
        const data = await page.evaluate(() =>
            window.__risupostTest.DBState.db.characters.at(-1).chats.map((c) => [c.name, c.message[6]?.data])
        )
        assert.deepEqual(
            data.map((c) => c[0]),
            [original.chats[0].name]
        )
        assert.ok(
            data[0][1] === long.replace(para(89), '교체한 문단 하나.'),
            'the edited paragraph must survive rollback and restart'
        )
    }
    console.log(partial ? 'Partial rollback keeps edited room and its owner' : 'Verified durable selective rollback')
}
const hub = async (mode) => {
    const button = page.locator('[title="읽기와 이야기 도구"]:visible').first()
    if (await button.count()) await button.click()
    else {
        await page.locator('[data-composer-menu]:visible').first().click()
        await page.locator('[data-menu-item=story]').click()
    }
    await page.locator('[data-story=reader]').waitFor()
    if (mode) await page.locator('[data-story=' + mode + ']').click()
}
const close = async () => {
    await page.keyboard.press('Escape')
    await page.locator('.story-frame').waitFor({ state: 'detached' })
}
const visible = async (locator) => locator.first().waitFor({ state: 'visible' })
async function beginParagraph() {
    const line = page.getByText(para(89), { exact: true }).first()
    await line.scrollIntoViewIfNeeded()
    await line.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
    if (phone) await line.tap()
    else await line.hover()
    await page.locator('.rp-pencil').click()
    const area = page.locator('.rp-line-edit textarea')
    assert.equal(await area.inputValue(), para(89))
    return area
}
async function paragraph() {
    const area = await beginParagraph()
    await area.fill('교체한 문단 하나.')
    await shot('paragraph')
    await page.locator('.rp-line-edit .st-primary').click()
    await page.getByText('교체한 문단 하나.', { exact: true }).first().waitFor()
    const changed = await page.evaluate(
        () => window.__risupostTest.DBState.db.characters.at(-1).chats[0].message[6].data
    )
    assert.equal(changed, long.replace(para(89), '교체한 문단 하나.'))
    console.log('8k words, exact range verified')
}
async function reopenLatest() {
    await page.waitForFunction(() => window.__risupostTest?.DBState.db.characters.length > 0)
    const open = page.getByRole('button', { name: '이어서 대화' })
    await visible(open.or(page.locator('[data-composer]')))
    if (await open.isVisible()) await open.click()
    return beginParagraph()
}
async function verifyRecovery() {
    assert.ok(!web, 'simulate an interrupted server write in the disposable local server')
    const match = '**/api/chat-content/**'
    assert.ok(await page.evaluate(() => window.__risupostTest.flushSaves()))
    const initial = await beginParagraph()
    await initial.fill('저장 전에 새로고침')
    await page.reload({ waitUntil: 'domcontentloaded' })
    let area = await reopenLatest()
    await visible(page.getByText('아직 저장 안 됨', { exact: true }))
    assert.equal(
        await page.evaluate(() => window.__risupostTest.DBState.db.characters[0].chats[0].message[6].data),
        long
    )
    await area.fill('다른 문장')
    await page.locator('.rp-line-edit .st-primary').click()
    await visible(page.getByRole('button', { name: '임시본 교체하고 저장' }))
    await page.keyboard.press('Escape')
    await area.fill(para(89))
    await page.getByRole('button', { name: '임시본 이어 쓰기' }).click()
    assert.equal(await area.inputValue(), '저장 전에 새로고침')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '버리기', exact: true }).click()
    await page.waitForFunction(() => !sessionStorage.getItem('risupost.paragraph-drafts.2'))
    await page.locator('.rp-line-edit').waitFor({ state: 'detached' })
    console.log('Unsaved paragraph reload, replacement prompt, restore and discard verified')
    let release
    const blocked = new Promise((resolve) => {
        release = resolve
    })
    const pending = page.waitForRequest((req) => req.url().includes('/api/chat-content/') && req.method() !== 'GET')
    // Delay the upload past navigation. The server never receives the edit.
    await page.route(match, async (route) => {
        if (route.request().method() === 'GET') return route.continue()
        await blocked
        await route.abort().catch(() => {})
    })
    try {
        await Promise.all([pending, paragraph()])
        await page.reload({ waitUntil: 'commit' })
    } finally {
        release()
        await page.unroute(match)
    }
    await reopenLatest()
    await visible(page.getByText('저장 미확인', { exact: true }))
    await page.getByRole('button', { name: '임시본 이어 쓰기' }).click()
    assert.equal(await page.locator('.rp-line-edit textarea').inputValue(), '교체한 문단 하나.')
    await page.locator('.rp-line-edit .st-primary').click()
    await visible(page.getByText('교체한 문단 하나.', { exact: true }))
    assert.ok(await page.evaluate(() => window.__risupostTest.flushSaves()))
    await page.waitForFunction(() => !sessionStorage.getItem('risupost.paragraph-drafts.2'))
    assert.equal(
        await page.evaluate(() => window.__risupostTest.DBState.db.characters[0].chats[0].message[6].data),
        long.replace(para(89), '교체한 문단 하나.')
    )
    console.log('Interrupted write, recovered paragraph, durable save and cleanup verified')
}

async function example(output) {
    await page.evaluate((data) => (window.__risupostTest.DBState.db.echoMessage = JSON.stringify(data)), output)
}
async function records() {
    const frame = page.locator('.story-frame')
    await frame.getByText('직접 등록', { exact: true }).click()
    const form = frame.locator('form')
    await form.getByLabel('문서 이름').fill('선장의 편지')
    await form.getByLabel('분류').selectOption('event')
    await form.getByLabel('요점').fill('서윤이 메모를 확인했다.')
    await form.getByLabel('누가', { exact: true }).fill(name)
    await form.getByLabel('무엇을').fill('편지를 받음')
    await form.getByLabel('누구에게').fill('선장')
    await form.locator('input[type=search]').fill('선장님이')
    await form.getByText('이 기록 저장').click()
    await visible(frame.locator('.doc'))
    await frame.getByText('관계도', { exact: true }).click()
    await frame.locator('.node').nth(1).waitFor()
    await shot('graph')
    await frame.getByText('사건 연표', { exact: true }).click()
    await visible(frame.locator('.event'))
    await shot('timeline')
    await frame.getByLabel('기준 시점').selectOption('5')
    assert.equal(await frame.locator('.event').count(), 0)
    assert.ok(!(await frame.innerText()).includes('선장의 편지'))
    await frame.getByLabel('기준 시점').selectOption('8')
    await visible(frame.locator('.event'))
}
async function automatic() {
    const original = '한서연은 쪽지를 내려놓았다.',
        fixed = '한서윤은 쪽지를 내려놓았다.'
    await page.evaluate(
        ({ original, port }) =>
            Object.assign(window.__risupostTest.DBState.db, {
                echoMessage: original,
                subModel: 'ooba',
                textgenWebUIBlockingURL: 'http://127.0.0.1:' + (port + 2),
                instructChatTemplate: 'jinja',
                JinjaTemplate: '{% for message in messages %}{{ message.content }}{% endfor %}',
                reverseProxyOobaArgs: {},
                playMessage: false
            }) && true,
        { original, port }
    )
    const frame = page.locator('.story-frame')
    const button = (name, l = frame) => l.getByRole('button', { name, exact: true })
    await hub('repair')
    await button('자동 검사와 기준').click()
    await frame.getByLabel('자동 검사는 오류 후보가 있는 문단만').check()
    await button('표기 추가').click()
    await frame.getByLabel('틀린 표기').fill('한서연')
    await frame.getByLabel('사용할 표기').fill('한서윤')
    await frame.getByLabel('자동 허용', { exact: true }).check()
    const auto = frame.locator('.auto')
    await button('설정', auto).click()
    await button('자동 교정', auto).click()
    await auto.getByLabel('위키와 교정 합계 한도').selectOption('2')
    await button('이 기기에서 이 채팅만 허용', auto).click()
    await visible(auto.getByText('자동 교정', { exact: true }))
    await shot('authorized')
    await close()
    assert.equal(providerCalls.length, 0)
    await hub('brief')
    await frame.locator('input[type=number]').fill('1')
    await button('여기까지 읽음').click()
    await close()
    await hub('wiki')
    await button('정리').click()
    await button('설정', auto).click()
    await button('이 기기에서 이 채팅만 허용', auto).click()
    await visible(auto.getByText('켜짐', { exact: true }))
    await close()
    assert.equal(providerCalls.length, 0)
    await hub('vn')
    await page.locator('.novel .vn-scene').waitFor()
    // Resume starts on the user's question, which should never trigger a direction call.
    await page.locator('.vn-tools [aria-label="더 보기"]').click()
    await button('처음부터').click()
    await button('요청 없이 읽기').click()
    for (let i = 0; i < 25; i++) {
        if ((await frame.locator('.vn-next').innerText()) === '답장') break
        await frame.locator('.vn-next').click()
    }
    await frame.locator('.vn-next').click()
    const deadline = Date.now() + 4500
    while (!providerCalls.length && Date.now() < deadline) await page.waitForTimeout(50)
    assert.equal(providerCalls.length, 1)
    const wiki = providerCalls[0].prompt
    assert.ok(
        wiki.includes('Create a factual story index') && wiki.includes('저 탑에') && wiki.includes('빗방울이 맺혔다.')
    )
    assert.ok(!wiki.includes('모래사장') && !wiki.includes('그 다음에는') && !wiki.includes('문밖은'))
    console.log('Only 8 new confirmed turns sent to the wiki')
    await frame.getByLabel('답장', { exact: true }).fill('서윤은 어디에 있지?')
    await shot('reply')
    await button('보내기').click()
    await page.waitForFunction(() => window.__risupostTest.DBState.db.characters[0].chats[0].message.length === 13)
    await visible(frame.locator('.vn-speech p').getByText(fixed, { exact: false }))
    assert.equal(providerCalls.filter((c) => c.prompt.includes('Proofread a roleplay')).length, 1)
    const sent = providerCalls.find((c) => c.prompt.includes('Proofread a roleplay')).prompt
    assert.ok(sent.includes(original) && !sent.includes('모래사장') && !sent.includes('서윤은 어디에 있지'))
    console.log('VN sent a reply, approved name fixed once')
    await close()
    await hub('repair')
    await button('자동 교정 전으로 복원').click()
    await button('복원').click()
    const message = await page.evaluate(
        () => window.__risupostTest.DBState.db.characters[0].chats[0].message.at(-1).data
    )
    assert.equal(message, original)
    await close()
    console.log('Original restored')
    await hub('wiki')
    await visible(frame.getByText('바닷가의 탑', { exact: true }).first())
    assert.equal(providerCalls.length, 2)
    await close()
    const clean = '저녁 햇빛이 모래 위에 떨어졌다.'
    await page.evaluate((text) => {
        window.__risupostTest.DBState.db.echoMessage = text
    }, clean)
    await hub('vn')
    for (let i = 0; i < 24; i++) {
        if ((await frame.locator('.vn-next').innerText()) === '답장') break
        await frame.locator('.vn-next').click()
    }
    await frame.locator('.vn-next').click()
    await frame.getByLabel('답장', { exact: true }).fill('그 다음은?')
    await button('보내기').click()
    await visible(frame.locator('.vn-speech p').getByText(clean, { exact: false }))
    await close()
    await visible(page.getByText(/기기에서만 확인했어요/))
    assert.equal(providerCalls.length, 2)
    console.log('No candidates, zero submodel requests')
    const usage = await page.evaluate(() =>
        JSON.parse(JSON.stringify(window.__risupostTest.DBState.db.characters[0].chats[0].storyUsage))
    )
    assert.equal(usage.seen.length, 2)
    assert.ok(usage.seen.every((k) => /^(wiki|repair)\/[a-f0-9]{16}$/.test(k)))
    await page.evaluate((s) => {
        window.__risupostTest.DBState.db.echoMessage = s
    }, original)
    await hub('vn')
    for (let i = 0; i < 24; i++) {
        if ((await frame.locator('.vn-next').innerText()) === '답장') break
        await frame.locator('.vn-next').click()
    }
    await frame.locator('.vn-next').click()
    await frame.getByLabel('답장', { exact: true }).fill('계속하자.')
    await button('보내기').click()
    await visible(frame.locator('.vn-speech p').getByText(original, { exact: false }))
    await close()
    await visible(page.getByText(/오늘의 자동 요청 한도/))
    assert.equal(providerCalls.length, 2)
    console.log('Combined cap and synced event identifiers verified')
}
async function matrix() {
    const frame = page.locator('.story-frame')
    const btn = (name) => frame.getByRole('button', { name, exact: true })
    await hub('reader')
    await visible(page.locator('.reader .page [data-passage]'))
    await btn('읽기 모양').click()
    await frame.locator('.pick').nth(1).click()
    await btn('글자 크기 +').click()
    await frame.getByLabel('모양 이름').fill('퇴근길')
    await btn('새 모양으로 저장').click()
    await btn('모양 관리 퇴근길').click()
    await btn('복제').click()
    await btn('모양 관리 퇴근길 2').click()
    await frame.getByLabel('새 이름').fill('잠들기 전')
    await btn('이름 변경').click()
    await btn('잠들기 전').click()
    await frame.getByText('글과 삽화', { exact: true }).click()
    await frame.getByLabel('세로쓰기').check()
    await frame.getByLabel('첫 줄 들여쓰기').selectOption('0.5')
    await btn('모양 관리 잠들기 전').click()
    await btn('지금 모양으로 변경').click()
    await page.keyboard.press('Escape')
    await visible(frame.locator('.vertical .page .prose-line'))
    await page.waitForTimeout(120)
    await frame.locator('.surface[aria-busy=false]').waitFor()
    assert.equal(
        await frame
            .locator('.page .prose-line')
            .first()
            .evaluate((e) => getComputedStyle(e).writingMode),
        'vertical-rl'
    )
    assert.equal(
        await frame
            .locator('.page .prose-line')
            .first()
            .evaluate((e) => getComputedStyle(e).textIndent),
        '11px'
    )
    await shot('vertical')
    await btn('다음').click()
    await btn('이전 쪽').click()
    await btn('읽기 모양').click()
    await frame.locator('.pick').first().click()
    await page.keyboard.press('Escape')
    await visible(frame.locator('.reader:not(.vertical) .page'))
    await close()
    await hub('reader')
    await btn('읽기 모양').click()
    await btn('잠들기 전').click()
    await page.keyboard.press('Escape')
    await visible(frame.locator('.vertical .page'))
    console.log('book custom presets and vertical pages')
    await close()
    await hub('vn')
    await frame.locator('.vn-tools [aria-label="더 보기"]').click()
    await btn('처음부터').click()
    const errors = []
    for (const [width, height] of [
        [1280, 720],
        [320, 568],
        [844, 390],
        [390, 844]
    ]) {
        await page.setViewportSize({ width, height })
        for (let i = 0; i < 10; i++) {
            await frame.locator('.vn-nav [aria-label="모양"]').click()
            await frame.locator('.vn-presets button').nth(i).click()
            await btn('이 채팅에 적용').click()
            await visible(frame.locator('.novel[data-stage="' + (i + 1) + '"] .vn-speech p'))
            await page.waitForTimeout(60)
            const invalid = await frame.locator('.novel').evaluate((node) => {
                const viewport = node.getBoundingClientRect()
                const speech = node.querySelector('.vn-speech p')
                const checks = []
                if (!speech.innerText.includes('모래사장') || speech.innerText.includes('한서윤:'))
                    checks.push('dialogue')
                for (const e of [speech, ...node.querySelectorAll('.vn-nav button,.vn-tools button,.vn-next')]) {
                    const r = e.getBoundingClientRect()
                    if (e !== speech && (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden')) continue
                    if (
                        !r.width ||
                        !r.height ||
                        r.left < viewport.left - 2 ||
                        r.top < viewport.top - 2 ||
                        r.bottom > viewport.bottom + 2 ||
                        r.right > viewport.right + 2
                    )
                        checks.push([
                            e.getAttribute('aria-label') || e.className,
                            [r.x, r.y, r.width, r.height].map(Math.round)
                        ])
                }
                return checks
            })
            if (width === 390 || width === 1280 || invalid.length) await shot('stage-' + width + '-' + (i + 1))
            if (invalid.length) errors.push([width, i + 1, ...invalid])
        }
        console.log(width + ' x ' + height + ' all 10 stages')
    }
    await close()
    assert.deepEqual(errors, [])
}
async function verifyReturn() {
    // Save a real read marker and simulate a week away inside the disposable profile.
    const frame = page.locator('.story-frame')
    await hub('brief')
    await frame.getByRole('button', { name: /마지막 글까지 읽음/ }).click()
    await visible(frame.getByRole('group', { name: '읽은 범위 확인' }))
    await frame.getByRole('button', { name: '취소', exact: true }).first().click()
    await frame.locator('input[type=number]').fill('6')
    await frame.getByRole('button', { name: '여기까지 읽음', exact: true }).click()
    await visible(frame.locator('.excerpts'))
    assert.ok(!(await frame.innerText()).includes('선장님이 남긴'))
    await close()
    await page.evaluate(async () => {
        const character = window.__risupostTest.DBState.db.characters.at(-1)
        const key = 'shelf/' + JSON.stringify([character.chaId, character.chats[0].id])
        await new Promise((resolve, reject) => {
            const open = indexedDB.open('risupost-stories')
            open.onerror = () => reject(open.error)
            open.onsuccess = () => {
                const db = open.result
                const tx = db.transaction('rooms', 'readwrite')
                const store = tx.objectStore('rooms')
                const request = store.get(key)
                request.onsuccess = () => {
                    const record = JSON.parse(request.result)
                    if (!record.mark?.through) {
                        tx.abort()
                        return
                    }
                    record.visitedAt = Date.now() - 8 * 86400000
                    record.dismissed = 0
                    store.put(JSON.stringify(record), key)
                }
                tx.oncomplete = () => {
                    db.close()
                    resolve()
                }
                tx.onabort = () => reject(new Error('Read mark was not saved'))
            }
        })
    })
    await page.addInitScript(() => {
        window.flashes = []
        const check = () => {
            if (window.revealed) return
            const row = document.querySelector('[data-chat-index="8"]')
            const box = row?.closest('.default-chat-screen')
            const preview = document.querySelector('.nu-continue-snippet')
            if (preview?.textContent.includes('선장님이 남긴')) window.flashes.push('home')
            if (
                box &&
                !box.inert &&
                getComputedStyle(box).opacity !== '0' &&
                row.getBoundingClientRect().height > 0 &&
                row.getBoundingClientRect().top < innerHeight &&
                row.getBoundingClientRect().bottom > 0
            )
                window.flashes.push('chat')
            requestAnimationFrame(check)
        }
        requestAnimationFrame(check)
    })
    assert.ok(await page.evaluate(() => window.__risupostTest.flushSaves()), 'save before reopening')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__risupostTest?.DBState.db.characters.length > 0)
    await page.evaluate(() => (window.__risupostTest.DBState.db.language = 'ko'))
    const resume = page.getByRole('button', { name: '이어서 대화' })
    const banner = page.getByRole('button', { name: /8일 만에 돌아왔어요/ })
    await visible(resume.or(banner))
    if (await resume.isVisible()) await resume.click()
    await visible(banner)
    await visible(page.getByText('이어서 채팅 보기', { exact: true }))
    await shot('return')
    await banner.click()
    await visible(frame.locator('.excerpts'))
    assert.ok(!(await frame.innerText()).includes('선장님이 남긴'))
    await close()
    await visible(page.locator('.rp-read-limit'))
    assert.deepEqual(await page.evaluate(() => window.flashes), [])
    await page.evaluate(() => (window.revealed = true))
    await page.locator('.rp-read-limit').click()
    await page.locator('[data-chat-index="6"]').first().waitFor()
    await page.getByText('창밖에 빗방울이 맺혔다.', { exact: false }).last().waitFor()
    assert.equal(await banner.count(), 0)
    assert.equal(providerCalls.length, 0)
    console.log('8-day absence: protected home, first paint, recap and explicit continuation')
}

async function useStoryModel() {
    await page.evaluate(
        (endpoint) => {
            Object.assign(window.__risupostTest.DBState.db, {
                subModel: 'ooba',
                textgenWebUIBlockingURL: endpoint,
                instructChatTemplate: 'jinja',
                JinjaTemplate: '{% for message in messages %}{{ message.content }}{% endfor %}',
                reverseProxyOobaArgs: {},
                playMessage: false
            })
        },
        web ? 'https://text.fixture.invalid' : 'http://127.0.0.1:' + (port + 2)
    )
}
async function blockingFixture() {
    await useStoryModel()
    await hub('vn')
    const vn = page.locator('.novel')
    await vn.getByRole('button', { name: 'AI 연출로 재생' }).click()
    await visible(vn.locator('.vn-direct.ready'))
    await page.waitForTimeout(2550)
    assert.equal(providerCalls.length, 2)
    assert.ok(providerCalls[1].prompt.includes('"depth":"back"') && providerCalls[1].prompt.includes('"name":"차장"'))
    const row = vn.locator('.stand')
    const next = vn.locator('.vn-next')
    assert.equal(await row.count(), 0)
    assert.equal(await vn.locator('.vn-name').count(), 0)
    await shot('blocking-place')
    if (!flag('keep-bg')) {
        const button = (name) => vn.getByRole('button', { name, exact: true })
        await button('재생 설정').click()
        await button('등장인물').click()
        await button('배경 제거').click()
        await vn.getByLabel('단색 배경 자동 제거').check()
        await page.keyboard.press('Escape')
    }
    for (const [code, n] of [
        ['pair', 2],
        ['retort', 2],
        ['solo', 1]
    ]) {
        await next.click()
        await page.waitForTimeout(760)
        assert.equal(await row.count(), n)
        if (n === 2) {
            const back = vn.locator('.stand[data-name="차장"][data-depth="back"]')
            const actor = vn.locator('.stand[data-name="한서윤"][data-depth="middle"]')
            await visible(back)
            await visible(actor)
            assert.ok((await back.boundingBox()).x < (await actor.boundingBox()).x)
        }
        await shot('blocking-' + code)
    }
    for (let i = 4; i <= 16; i++) await next.click()
    await page.waitForTimeout(300)
    assert.equal(await vn.locator('.stand[data-name="차장"][data-depth="back"]').count(), 1)
    await close()
    await hub('vn')
    await visible(vn.locator('.vn-direct.ready'))
    await page.waitForTimeout(650)
    assert.equal(providerCalls.length, 2)
    console.log(
        'Two parts, cast distance, reverse speaker positions, empty setting, one-shot and persisted continuity verified'
    )
}
async function longReviewFixture() {
    await useStoryModel()
    await hub('brief')
    const frame = page.locator('.story-frame')
    await frame.getByRole('button', { name: /마지막 글까지 읽음/ }).click()
    await frame.getByRole('button', { name: '끝까지 읽었어요', exact: true }).click()
    await frame.getByRole('button', { name: '지난 이야기 요약하기' }).click()
    const first = frame.getByRole('button', { name: /요약 요청/ })
    const total = Number((await first.innerText()).match(/(\d+)회/)[1])
    assert.ok(total >= 12)
    await first.click()
    const resume = frame.getByRole('button', { name: /이어서 요약/ })
    await visible(resume)
    assert.equal(providerCalls.length, 5)
    assert.ok((await resume.innerText()).includes(total - 4 + '회'))
    await resume.scrollIntoViewIfNeeded()
    await shot('review-resume')
    await resume.click()
    await visible(frame.getByText('원문 대조 완료', { exact: true }))
    assert.equal(providerCalls.length, total + 1)
    assert.equal(providerCalls[4].prompt, providerCalls[5].prompt)
    assert.ok(providerCalls.at(-1).prompt.includes('빗방울이 맺혔다.'))
    await close()
    console.log('Resumed after 4 checked stages across ' + total / 3 + ' groups without duplicated successful calls.')
}
async function summaryFixture() {
    await hub('vn')
    const vn = page.locator('.novel')
    await visible(vn.locator('.vn-next'))
    for (let i = 0; i < 3; i++) await vn.locator('.vn-next').click()
    await visible(vn.locator('.vn-speech p').filter({ hasText: '범인은' }))
    await close()
    await useStoryModel()
    await hub('brief')
    const pane = page.locator('.catchup')
    await visible(pane.locator('.excerpts'))
    assert.ok((await pane.innerText()).includes('부두까지만'))
    assert.ok(!(await pane.innerText()).includes('범인은'))
    assert.equal(providerCalls.length, 0)
    await pane.getByRole('button', { name: '지난 이야기 요약하기' }).click()
    const send = pane.getByRole('button', { name: /요약 요청.*3회/ })
    await send.scrollIntoViewIfNeeded()
    await shot('review-proposal')
    await send.click()
    if (flag('activity')) {
        for (const [key, word] of [
            ['recap', '지난 이야기'],
            ['critique', '지난 이야기 검토'],
            ['rewrite', '지난 이야기 다듬기']
        ])
            await checkActivity(key, word)
    }
    await visible(pane.getByText('원문 대조 완료', { exact: true }))
    assert.equal(providerCalls.length, 3)
    for (const { prompt } of providerCalls) {
        assert.ok(prompt.includes('부두까지만'))
        assert.ok(!/범인은|fx-nod|unknown-scene-control|DO NOT SHOW|<bg>|선장님이 남긴/.test(prompt))
    }
    assert.ok(providerCalls[1].prompt.includes('이미 부두에 도착했다.'))
    assert.ok(providerCalls[2].prompt.includes('동행 제안으로 고친다.'))
    await page.waitForTimeout(2550)
    assert.ok((await pane.innerText()).includes('함께 가겠다고 했다.'))
    assert.ok(!(await pane.innerText()).includes('이미 부두에 도착했다.'))
    await pane.locator('.events summary').first().click()
    await pane.locator('.events').scrollIntoViewIfNeeded()
    await shot('review-final')
    await close()
    await hub('brief')
    await visible(pane.getByText('원문 대조 완료', { exact: true }))
    assert.equal(providerCalls.length, 3)
    console.log('Read prefix, no spoilers or metadata in all three passes, revision and evidence reuse verified')
}
async function checkActivity(kind, caption) {
    const card = page.locator('[data-activity="' + kind + '"]')
    await visible(card)
    await page.waitForTimeout(245)
    assert.equal(await page.locator('[data-activity]').count(), 1)
    assert.equal(await page.locator('[data-toast=generation]').count(), 1)
    assert.ok((await card.innerText()).includes(caption), await card.innerText())
    const stop = card.locator('[data-gen-stop]')
    await visible(stop)
    assert.ok(
        await stop.evaluate((button) => {
            const r = button.getBoundingClientRect()
            const p = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            return r.y >= 0 && r.y < 64 && button.contains(p)
        }),
        'The activity controls must be above the editor'
    )
    await shot('live-' + kind)
    if (flag('activity')) activityGate(kind).resolve()
    return card
}
async function pluginCardFixture() {
    // Use the same host fetch entry points that plugins receive. Local, held
    // responses keep the cancellation and top-layer checks deterministic.
    await hub('')
    const active = page.locator('[data-activity=plugin]')
    const baseURL = 'https://cards.fixture.invalid/'
    const calls = []
    let release
    await page.route(baseURL + '**', async (route) => {
        const request = route.request()
        const headers = {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
        }
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        if (request.method() === 'POST') {
            calls.push(request.url())
            const gate = Promise.withResolvers()
            release = gate.resolve
            const timer = setTimeout(release, 9000)
            await gate.promise
            clearTimeout(timer)
        }
        await route
            .fulfill({ status: 200, headers, json: { data: ['sample'], choices: [{ text: 'result' }] } })
            .catch(() => {})
    })
    const present = await page.evaluate(() => !!window.__pluginApis__?.nativeFetch)
    assert.ok(present, 'Plugin methods unavailable')
    await page.evaluate(async (prefix) => {
        window.__risupostTest.DBState.db.usePlainFetch = true
        const result = await window.__pluginApis__.nativeFetch(prefix + 'v1/models', { method: 'GET' })
        await result.text()
    }, baseURL)
    assert.equal(await active.count(), 0)
    try {
        for (const native of [true, false]) {
            await page.evaluate(
                ({ prefix, native }) => {
                    const payload = { model: 'test', messages: [{ role: 'user', content: 'HIDDEN_PROMPT' }] }
                    const opts = { method: 'POST', headers: { 'Content-Type': 'application/json' } }
                    const url = prefix + 'v1/chat/completions'
                    const req = native
                        ? window.__pluginApis__
                              .nativeFetch(url, { ...opts, body: JSON.stringify(payload) })
                              .then((r) => r.text())
                        : window.__pluginApis__.risuFetch(url, { ...opts, body: payload })
                    window.testPluginResult = req.then(
                        (value) => JSON.stringify(value),
                        () => 'cancelled'
                    )
                },
                { prefix: baseURL, native }
            )
            const card = await checkActivity('plugin', '플러그인')
            assert.doesNotMatch(await card.innerText(), /fixture.invalid|HIDDEN_PROMPT/)
            assert.equal(calls.length, native ? 1 : 2)
            if (native) {
                await page.evaluate(() => {
                    const el = document.createElement('dialog')
                    el.id = 'control-test'
                    el.textContent = '인물 설정'
                    document.body.append(el)
                    el.showModal()
                })
                const stop = page.locator('dialog#control-test [data-activity=plugin] [data-gen-stop]')
                await stop.click({ timeout: 3000 })
                await visible(card.locator('..').locator('[data-generation-phase=aborted]'))
                await page.evaluate(() => document.getElementById('control-test').close())
                release()
                assert.doesNotMatch(await page.evaluate(() => window.testPluginResult), /choices/)
                await page.mouse.move(50, 400)
                await active.waitFor({ state: 'detached' })
            } else {
                release()
                assert.match(await page.evaluate(() => window.testPluginResult), /result/)
                await visible(page.locator('[data-activity=plugin][data-generation-phase=done]'))
            }
        }
    } finally {
        release?.()
    }
    console.log('Plugin model calls, modal stop, legacy response, no duplicate card or non-model activity verified.')
}
async function historyFixture() {
    const button = (name) => page.locator('.comic').getByRole('button', { name, exact: true })
    const panel = page.locator('.comic .studio .panel-props')
    const canvas = page.locator('.studio .artboard canvas').first()
    const digest = () =>
        canvas.evaluate((c) => {
            const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
            let h = 23
            for (let i = 0; i < data.length; i += 7) h = (Math.imul(h, 31) + data[i]) | 0
            return h
        })
    const old = await digest()
    await button('V5 그리기').click()
    const source = page.locator('.comic .source')
    await source.getByRole('button', { name: /번 컷 그리기 · 1장/ }).click()
    await button('이 컷에 사용').click()
    const open = () => button('이전 그림 비교 · 1').click()
    await visible(button('이전 그림 비교 · 1'))
    await page.waitForTimeout(800)
    assert.notEqual(await digest(), old)
    await button('내 회차').click()
    await button('편집').click()
    await visible(canvas)
    for (let n = 0; n < 4 && !(await button('이전 그림 비교 · 1').count()); n++) {
        if (phone && (await button('속성').getAttribute('aria-pressed')) !== 'true') await button('속성').click()
        if (!(await button('이전 그림 비교 · 1').count())) await button('다음 컷').click()
    }
    await visible(panel)
    await open()
    const pair = page.locator('.comic .versions')
    await visible(pair.locator('canvas').last())
    await page.waitForTimeout(420)
    assert.equal(await pair.locator('canvas').count(), 2)
    assert.doesNotMatch(await pair.innerText(), /찾을 수 없/)
    await shot('proof')
    await pair.getByRole('checkbox', { name: '말풍선' }).uncheck()
    await button('이전 크게').click()
    await page.waitForTimeout(400)
    assert.equal(await pair.locator('canvas').count(), 1)
    await shot('proof-large')
    await button('이 그림으로 복원').click()
    await visible(canvas)
    await page.waitForTimeout(760)
    assert.equal(await digest(), old)
    assert.equal(artCalls.length, 2)
    assert.equal(providerCalls.length, 3)
    await visible(button('이전 그림 비교 · 1'))
    console.log('Drawing history and exact lettering, layout and crop recovery after reopening verified')
}
async function queueFixture() {
    await setupDrawing()
    const scroll = flag('scroll')
    const button = (name) => page.locator('.comic').getByRole('button', { name, exact: true })
    const queue = page.locator('.comic .queue')
    const inputs = queue.locator('.item input[type=checkbox]')
    const enter = () => button('빈칸 이어 그리기').click()
    const name = scroll ? 'queue' : 'queue-page'
    await enter()
    await visible(inputs.first())
    assert.equal(await inputs.count(), 5)
    if (!scroll) {
        await button('한 쪽에 한 장').click()
        await button('빈칸 모두 선택 · 1').click()
        assert.equal(await inputs.count(), 1)
    } else {
        for (const i of [0, 2, 3]) await inputs.nth(i).check()
    }
    const amount = scroll ? 3 : 1
    const start = (n) => button('선택한 ' + n + '장 그리기')
    await start(amount).scrollIntoViewIfNeeded()
    await page.waitForTimeout(220)
    await shot(name)
    assert.equal(artCalls.length, 0)
    await start(amount).click()
    let halted = 0
    if (scroll && flag('halt')) {
        for (let n = 0; n < 100 && artCalls.length < 2; n++) await page.waitForTimeout(60)
        assert.equal(artCalls.length, 2)
        await button('중지').click()
        await visible(queue.locator('[role=alert]'))
        assert.match(await queue.innerText(), /1\s*\/\s*3/)
        assert.equal(await inputs.count(), 4)
        await visible(start(2))
        await page.waitForTimeout(150)
        await shot('queue-resume')
        await start(2).click()
        halted = 1
    }
    await visible(queue.getByText(new RegExp('이번에 저장한 그림.*' + (amount - halted) + ' / ' + (amount - halted))))
    await page.waitForTimeout(300)
    assert.equal(artCalls.length, amount + halted)
    assert.equal(await inputs.count(), scroll ? 2 : 0)
    for (const { body } of artCalls) {
        assert.equal(body.model, 'nai-diffusion-5-full')
        assert.equal(body.parameters.n_samples, 1)
        assert.doesNotMatch(JSON.stringify(body), /선장님이 남긴|dm-memo|NEW PRIVATE/)
        if (!scroll) assert.match(body.input, /Panel 5/)
    }
    if (halted) {
        assert.equal(artCalls[1].body.input, artCalls[2].body.input)
        assert.notEqual(artCalls[0].body.input, artCalls[2].body.input)
    }
    await shot(name + '-result')
    await button('편집으로').click()
    await button('내 회차').click()
    await button('편집').click()
    await visible(page.locator('.studio'))
    if (scroll) {
        await enter()
        await visible(inputs.first())
        assert.equal(await inputs.count(), 2)
        assert.deepEqual(await queue.locator('.item label strong').allInnerTexts(), ['2번 컷', '5번 컷'])
    } else assert.equal(await button('빈칸 이어 그리기').count(), 0)
    assert.equal(artCalls.length, amount + halted)
    console.log('Batch drawing, charged requests and saved slots verified', amount, halted)
}
async function storyboardFixture() {
    await useStoryModel()
    if (flag('acting') && !flag('discover'))
        await page.evaluate(() => {
            window.__risupostTest.DBState.db.illustrationCast = [
                {
                    id: 'keeper',
                    name: '한서윤',
                    enabled: true,
                    description: 'a young lighthouse keeper, dark braided hair',
                    prompt: 'amber eyes',
                    outfits: [{ id: 'coat', name: '근무복', tags: 'blue pea coat, burnt orange scarf' }]
                }
            ]
        })
    if (flag('routes'))
        await page.evaluate(() =>
            Object.assign(window.__risupostTest.DBState.db, {
                subModel: 'echo_model',
                seperateModelsForAxModels: true,
                seperateModels: { emotion: 'ooba' }
            })
        )
    await hub('comic')
    if (flag('routes')) {
        const routes = page.locator('.comic .route select')
        await visible(routes)
        assert.equal(await routes.locator('option').count(), 5)
        await routes.selectOption('emotion')
    }
    await page.locator('.comic input[type=number]').first().fill('9')
    if (flag('discover')) await page.locator('.comic input[type=number]').nth(1).fill('9')
    if (!flag('scroll')) await page.getByText('일본식 망가', { exact: true }).click()
    if (flag('duet')) await page.getByLabel('원문 대사 빠짐없이 넣기').check()
    const start = page.getByRole('button', { name: 'AI로 콘티 만들기', exact: true })
    await visible(start)
    await start.scrollIntoViewIfNeeded()
    await page.waitForTimeout(320)
    await shot('board-new')
    if (flag('routes')) {
        await page.locator('.comic .route select').evaluate((node) => node.scrollIntoView({ block: 'center' }))
        await shot('comic-route')
    }
    await start.click()
    if (flag('activity')) {
        await checkActivity('beats', '만화 각색')
        await checkActivity('board', '만화 콘티')
        await checkActivity('artPlan', '만화 작화 지시')
    }
    if (flag('patchPanels')) {
        const resume = page.getByRole('button', { name: '이어서 콘티 만들기' })
        await visible(page.getByText('3번 컷만 다시 요청해요.', { exact: true }))
        assert.equal(providerCalls.length, 3)
        await resume.scrollIntoViewIfNeeded()
        await page.waitForTimeout(450)
        await shot('queue-patch')
        await resume.click()
    }
    await visible(page.locator('.studio'))
    await page.waitForTimeout(560)
    assert.equal(providerCalls.length, flag('patchPanels') ? 4 : 3)
    if (flag('patchPanels')) {
        const message = providerCalls[3].prompt
        assert.match(message, /Only return the missing beat IDs/)
        assert.match(message, /young lighthouse keeper/)
        assert.doesNotMatch(message, /Wind sweeps over the harbor roof|Rain beads on the cabin window/)
    }
    if (flag('duet')) {
        assert.doesNotMatch(providerCalls[0].prompt, /hidden guest|future-plugin|insert English|fx-fg-rain/)
        for (const req of providerCalls.slice(1)) {
            assert.match(req.prompt, /한서윤/)
            assert.match(req.prompt, /차장/)
            assert.doesNotMatch(req.prompt, /시곗바늘이 멈췄어요|무슨 일이세요/)
        }
        await shot('comic-duet')
        await page.locator('.comic .compare').click()
        await visible(page.locator('.script .st-quote'))
        const words = await page.locator('.script .st-quote').allInnerTexts()
        assert.deepEqual(
            words,
            duet.map((d) => d.split('“')[1].replace('”', ''))
        )
        await shot('comic-proof')
        console.log('Recovered 5 missing lines across three panels, in order, and checked privacy boundaries.')
        return
    }
    assert.ok(providerCalls[0].prompt.includes('종이를 뒤집어'))
    assert.ok(providerCalls[1].prompt.includes('page breakdown'))
    assert.ok(providerCalls[2].prompt.includes('발신인을 알게'))
    assert.ok(!providerCalls[2].prompt.includes('선장님이 남긴'))
    const canvas = page.locator('.studio .artboard canvas').first()
    await visible(canvas)
    const ext = flag('scroll') ? 'scroll' : 'print'
    await shot('board-' + ext)
    if (flag('queue')) return queueFixture()
    const store = async (key) => {
        if (process.env.RP_SHOTS)
            await import('node:fs/promises').then((fs) =>
                canvas
                    .evaluate((c) => c.toDataURL().split(',')[1])
                    .then((value) =>
                        fs.writeFile(
                            path.join(process.env.RP_SHOTS, label + '-' + key + '.png'),
                            Buffer.from(value, 'base64')
                        )
                    )
            )
    }
    await store('layout-' + ext)
    const forward = page.getByRole('button', { name: '다음 컷' })
    await forward.click()
    await forward.click()
    await page.waitForTimeout(270)
    if (
        phone &&
        (await page.getByRole('button', { name: '속성', exact: true }).getAttribute('aria-pressed')) !== 'true'
    )
        await page.getByRole('button', { name: '속성', exact: true }).click()
    await visible(page.getByText('강조 컷', { exact: true }))
    await shot('board-frame-' + ext)
    if (flag('bridge')) {
        const root = page.locator('.comic')
        const button = (name) => root.getByRole('button', { name, exact: true })
        const entry = button(flag('scroll') ? '사이 장면 추가' : '쪽 추가')
        const cue = '젖은 종이를 바라보는 얼굴이 보이게'
        await entry.click()
        await root.getByLabel('연출 메모').fill(cue)
        const primary = button('사이 장면 연출하기 · 1회')
        await visible(primary)
        await shot('bridge-note')
        await primary.click()
        await visible(button('콘티에 넣기'))
        await page.waitForTimeout(230)
        const lastCall = providerCalls.at(-1).prompt
        assert.equal(providerCalls.length, 4)
        assert.ok(lastCall.includes(cue))
        assert.doesNotMatch(lastCall, /amber eyes|burnt orange scarf|dm-memo|fx-fg-rain/)
        assert.equal(await root.locator('.proposal summary').count(), 3)
        await shot('bridge-proof')
        await button('넣고 그림 요청 확인').click()
        await visible(button('추가한 장면만'))
        const chosen = root.locator('.queue .item input:checked')
        assert.equal(await chosen.count(), 3)
        if (!flag('scroll')) {
            await button('한 쪽에 한 장').click()
            assert.equal(await chosen.count(), 1)
            assert.match(await root.locator('.queue .item.picked').first().innerText(), /2쪽/)
        }
        await shot('bridge-check')
        await button('편집으로').click()
        const stamp = root.locator('.switch small')
        await visible(stamp)
        assert.match(await stamp.innerText(), /\/ 8컷/)
        if (!flag('scroll')) {
            await entry.click()
            await button('현재 쪽 빼기').click()
            await button('이 쪽 삭제 확인').click()
            await visible(stamp)
            assert.match(await stamp.innerText(), /\/ 5컷/)
            await button('되돌리기').click()
            assert.match(await stamp.innerText(), /\/ 8컷/)
        }
        await button('되돌리기').click()
        assert.match(await stamp.innerText(), /\/ 5컷/)
        assert.equal(artCalls.length, 0)
        assert.equal(providerCalls.length, 4)
        console.log('Inserted silent panels with safe context, queued only new art, verified delete/undo and billing.')
        return
    }
    if (flag('reboard')) {
        const button = (name) => page.locator('.comic').getByRole('button', { name, exact: true })
        if (phone) await button('콘티').click()
        await button('다듬기').click()
        const pane = page.locator('.comic .source')
        await button('이 컷만').click()
        const note = '손끝과 시선을 낮은 각도에서 함께 잡아 줘'
        await pane.getByLabel('다시 연출할 방향').fill(note)
        if (flag('routes')) assert.equal(await pane.locator('.route select').inputValue(), 'emotion')
        const before = providerCalls.length
        await button('연출 모델 요청 1회').click()
        await visible(button('선택한 연출 반영'))
        assert.equal(providerCalls.length, before + 1)
        const prompt = providerCalls.at(-1).prompt
        assert.ok(prompt.includes(note) && prompt.includes('weathered note') && prompt.includes('window.'))
        assert.doesNotMatch(prompt, /blue pea coat|burnt orange scarf|amber eyes|One hand holds the note at her chest/)
        assert.match(await pane.innerText(), /손끝과 내려다보는 눈/)
        await page.waitForTimeout(300)
        await shot('reboard')
        await button('선택한 연출 반영').click()
        if (phone) await button('속성').click()
        await visible(page.locator('.acting'))
        const acting = page.locator('.acting').first()
        await acting.locator('summary').click()
        assert.equal(await acting.locator('select').first().inputValue(), 'right')
        assert.equal(await acting.locator('select').nth(1).inputValue(), 'down')
        assert.match(await acting.locator('textarea').inputValue(), /pinches the torn edge/)
        assert.match(await page.locator('.panel-props').innerText(), /손끝과 내려다보는 눈/)
        assert.equal(artCalls.length, 0)
        console.log('Single panel retake, staging, continuity, no image request and resume checked')
        return
    }
    if (flag('acting')) {
        const details = page.locator('.acting').first()
        await visible(details)
        await details.locator('summary').click()
        await details.scrollIntoViewIfNeeded()
        const pose = details.locator('textarea')
        assert.equal(await pose.inputValue(), 'One hand holds the note at her chest.')
        assert.equal(await details.locator('select').first().inputValue(), 'left')
        if (flag('discover')) {
            assert.match(await details.locator('select').nth(2).inputValue(), /^costume-/)
            assert.match(providerCalls[2].prompt, /navy|long black hair/)
            assert.match(providerCalls[2].prompt, /A round white stone lighthouse/)
            assert.ok(providerCalls.every((r) => !r.prompt.includes('NEW PRIVATE')))
            await page.locator('.panel-props').getByRole('button', { name: '설정', exact: true }).click()
            const modal = page.locator('.comic .source')
            await modal.locator('summary').filter({ hasText: '해무항 등대' }).first().click()
            const entry = modal.locator('summary').filter({ hasText: '이 회차에서 발견' }).first()
            await entry.click()
            await entry.evaluate((el) => el.closest('details').scrollIntoView({ block: 'center' }))
            await page.waitForTimeout(420)
            await shot('discovered')
            await modal.getByRole('button', { name: '돌아가기', exact: true }).click()
            await page.locator('.comic').getByRole('button', { name: '내 회차' }).click()
            await page.getByRole('button', { name: '다음 회차', exact: true }).click()
            await visible(page.getByText('인물·의상·장소와 화풍', { exact: false }))
            const rows = page.locator('.comic .range')
            assert.doesNotMatch(await rows.innerText(), /종이를 뒤집어|선장님이 남긴/)
            assert.match(await rows.innerText(), /나머지 한쪽/)
            await shot('continue')
            await page.keyboard.press('Escape')
            await visible(page.getByRole('button', { name: '다음 회차', exact: true }))
            await close()
            console.log('Episode discovery, local costume, shared setting and continuation verified')
            return
        }
        assert.equal(await details.locator('select').nth(2).inputValue(), 'coat')
        await shot('board-cast-' + ext)
        if (flag('nai') && !flag('scroll')) {
            await checkDraw(page.locator('.studio'), true)
            await page.waitForTimeout(540)
            await shot('edited-page')
            if (flag('versions')) return historyFixture()
            await page.getByRole('button', { name: '읽기 · 저장' }).click()
            await visible(page.locator('.reading canvas'))
            await page.locator('.controls .st-primary').click()
            await page.getByRole('button', { name: '검수하고 완성본 저장' }).click()
            await visible(page.getByText('완성본을 이 기기에 저장했어요.'))
            if (web && !wk) {
                const [download] = await Promise.all([
                    page.waitForEvent('download'),
                    page.getByRole('button', { name: /한 화 전체/ }).click()
                ])
                const { unzipSync } = await import('fflate')
                const files = Object.values(unzipSync(await readFile(await download.path())))
                assert.equal(files.length, 1)
                const image = Buffer.from(files[0])
                assert.equal(image.readUInt32BE(16), 1440)
                assert.equal(image.readUInt32BE(20), 2048)
                if (process.env.RP_SHOTS)
                    await import('node:fs/promises').then((fs) =>
                        fs.writeFile(path.join(process.env.RP_SHOTS, label + '-final-page.png'), image)
                    )
                console.log('Five panel manga page exported with lettering.')
            }
            return
        }
        await pose.fill('She holds the letter in her left hand.')
        await forward.click()
        await page.locator('.acting').first().getByRole('button', { name: '직전 컷 연기 가져오기' }).click()
        assert.equal(
            await page.locator('.acting textarea').first().inputValue(),
            'She holds the letter in her left hand.'
        )
    }
    console.log('Page breakdown, camera plan, V5 descriptions, and editable key panel verified.')
}
async function retakeFixture() {
    await useStoryModel()
    await hub('vn')
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    const auto = flag('retry')
    await visible(button('AI 연출로 재생'))
    if (auto) await vn.locator('.vn-retry input').check()
    await button('AI 연출로 재생').click()
    if (!auto) {
        await visible(vn.getByText('빠진 문장만', { exact: false }))
        assert.equal(providerCalls.length, 1)
        await vn.locator('.vn-note').click()
        await visible(vn.locator('.board'))
        assert.equal(await vn.locator('.board .complete').count(), 2)
        await shot('repair-scene')
        await vn.getByRole('button', { name: /남은 구간만 연출/ }).click()
    }
    await visible(vn.locator('.vn-direct.ready'))
    await vn.locator('.vn-first').waitFor({ state: 'hidden' })
    assert.equal(providerCalls.length, 2)
    assert.match(providerCalls[1].prompt, /대답 대신/)
    assert.doesNotMatch(providerCalls[1].prompt, /DO NOT SHOW|열차는 바다|마지막 역이네요/)
    if (flag('cast')) {
        await button('재생 설정').click()
        await button('이번만').click()
        await button('등장인물').click()
        await button('배경 제거').click()
        await vn.getByLabel('단색 배경 자동 제거').check()
        await page.keyboard.press('Escape')
    }
    assert.equal(await vn.getAttribute('data-camera'), 'near')
    await vn.locator('.vn-direct').click()
    const panel = vn.locator('.vn-drawer')
    await visible(button('이 문장만 다시 연출 · 1회'))
    await panel.getByRole('textbox').first().fill('차장은 프레임 밖으로 빼고, 서윤을 정중앙에 멀리 잡아 줘.')
    await page.waitForTimeout(700)
    await shot('retake')
    await button('이 문장만 다시 연출 · 1회').click()
    await visible(button('이전 연출 복원'))
    await page.waitForTimeout(440)
    assert.equal(providerCalls.length, 3)
    assert.match(providerCalls[2].prompt, /프레임 밖으로/)
    assert.doesNotMatch(providerCalls[2].prompt, /마지막 역이네요|대답 대신|DO NOT SHOW/)
    assert.equal(await vn.getAttribute('data-camera'), 'far')
    await shot('retake-after')
    await button('이전 연출 복원').click()
    assert.equal(await vn.getAttribute('data-camera'), 'near')
    await page.keyboard.press('Escape')
    await vn.locator('.vn-next').click()
    await visible(vn.getByText('대답 대신', { exact: false }))
    assert.equal(await vn.locator('.vn-name').count(), 0)
    await vn.locator('.vn-next').click()
    assert.equal(await vn.getAttribute('data-camera'), 'near')
    await close()
    await hub('vn')
    await visible(vn.locator('.vn-direct.ready'))
    await page.waitForTimeout(550)
    assert.equal(providerCalls.length, 3)
    await close()
    console.log(
        'Truncated scene repair (' +
            (auto ? 'opt-in automatic' : 'manual') +
            '), one-line retake, undo, narration and cache verified'
    )
}
async function exchangeFixture() {
    await useStoryModel()
    await hub('vn')
    const vn = page.locator('.novel')
    await vn.getByRole('button', { name: 'AI 연출로 재생' }).click()
    await visible(vn.locator('.vn-direct.ready'))
    assert.equal(providerCalls.length, 1)
    const prompt = providerCalls[0].prompt
    const chunk = prompt.slice(prompt.lastIndexOf('{"orientation":'))
    const lines = JSON.parse(chunk.slice(0, chunk.lastIndexOf('}') + 1)).lines
    assert.equal(lines.length, 6)
    assert.doesNotMatch(prompt, /DO NOT SHOW|dm-memo|<bg>|저도 같이 갈게요/)
    const expected = ['', '한서윤', '', '차장', '한서윤', '']
    for (let i = 0; i < lines.length; i++) {
        const row = lines[i]
        if (i) await vn.locator('.vn-next').click()
        await page.waitForTimeout(i ? 540 : 1390)
        assert.equal((await vn.locator('.vn-speech p').innerText()).replace(/▾\s*$/, '').trim(), row.words)
        const labels = await vn.locator('.vn-name').allInnerTexts()
        assert.deepEqual(labels, expected[i] ? [expected[i]] : [])
        if (i === 1 && flag('cast')) {
            await vn.getByRole('button', { name: '재생 설정', exact: true }).click()
            await vn.getByRole('button', { name: '등장인물', exact: true }).click()
            await vn.getByRole('button', { name: '배경 제거', exact: true }).click()
            await vn.getByLabel('단색 배경 자동 제거').check()
            await page.keyboard.press('Escape')
            await page.waitForTimeout(600)
        }
        await shot('exchange-' + i)
        if (i === 3 && flag('costumes')) {
            const button = (name) => vn.getByRole('button', { name, exact: true })
            await button('재생 설정').click()
            await button('등장인물').click()
            await button('단역').click()
            const menu = vn.getByLabel('단역 복장')
            await visible(menu)
            assert.equal(await vn.getByLabel('단역 설정', { exact: false }).inputValue(), '차장')
            assert.equal(await menu.locator('option').first().innerText(), '자동 · 제복')
            await menu.scrollIntoViewIfNeeded()
            await shot('extras')
            await menu.selectOption('cloak')
            await page.keyboard.press('Escape')
            await page.waitForTimeout(320)
            await shot('extras-cloak')
            await button('재생 설정').click()
            await button('등장인물').click()
            await button('단역').click()
            assert.equal(await menu.inputValue(), 'cloak')
            await menu.selectOption('')
            await page.keyboard.press('Escape')
        }
    }
    await close()
    await hub('vn')
    await visible(vn.locator('.vn-direct.ready'))
    assert.equal(providerCalls.length, 1)
    console.log('Six speaking and narrative beats from a single paragraph directed in order with one request')
}
async function directorFixture() {
    await useStoryModel()
    await hub('vn')
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    await visible(button('AI 연출로 재생'))
    assert.equal(providerCalls.length, 0)
    await page.waitForTimeout(420)
    await shot('director')
    if (flag('routes')) {
        await button('보낼 내용과 설정').click()
        const routes = vn.locator('.route select')
        assert.equal(await routes.locator('option').count(), 5)
        await routes.selectOption('otherAx')
        await vn.getByLabel('인물을 누르면 부위별 반응 보기').check()
        await vn.getByLabel(/터치 반응 메모/).fill('시계를 물어보면 조용히 시간을 알려 줘.')
        await routes.evaluate((node) => node.scrollIntoView({ block: 'center' }))
        await shot('vn-route')
        await button('열 때 자동 연출').click()
        if (await vn.locator('.route').isVisible()) await page.keyboard.press('Escape')
    } else await button('AI 연출로 재생').click()
    await visible(button('멈추고 바로 읽기'))
    if (flag('activity')) {
        const card = await checkActivity('vn', '비주얼노벨 연출')
        await card.locator('[data-gen-collapse]').click()
        await visible(card.locator('[data-gen-pill]'))
        await card.locator('[data-gen-pill]').click()
        await visible(card.locator('[data-gen-stop]'))
        if (flag('stop')) {
            await page.evaluate(() => {
                const modal = document.createElement('dialog')
                modal.innerHTML = '<button>test</button>'
                document.body.appendChild(modal)
                modal.showModal()
            })
            await visible(page.locator('dialog [data-activity=vn]'))
            await card.locator('[data-gen-stop]').click({ timeout: 1250 })
            await page.evaluate(() => document.querySelector('dialog:modal').close())
            await page.mouse.move(50, 420)
            await visible(page.locator('[data-activity=vn][data-generation-phase=aborted]'))
            await page.waitForTimeout(2300)
            assert.equal(await vn.locator('.vn-direct.ready').count(), 0)
            assert.equal(await card.count(), 0)
            assert.ok(await vn.isVisible())
            assert.ok(providerCalls.length <= 1)
            console.log('Activity popup cancellation inside native modal verified')
            return
        }
    }
    await shot('directing')
    await visible(vn.locator('.vn-direct.ready'))
    assert.equal(providerCalls.length, 1)
    assert.equal(await vn.locator('.vn-name').count(), 0)
    if (flag('routes')) assert.match(providerCalls[0].prompt, /시계를 물어보면/)
    assert.ok(providerCalls[0].prompt.includes('전차') && !providerCalls[0].prompt.includes('부두까지만'))
    await vn.locator('.vn-next').click()
    await vn.locator('.vn-next').click()
    await visible(vn.locator('.vn-direct.ready'))
    assert.equal(providerCalls.length, 2)
    assert.ok(providerCalls[1].prompt.includes('부두까지만') && !providerCalls[1].prompt.includes('DO NOT SHOW'))
    assert.ok(providerCalls[1].prompt.includes('멈춰 선 곳'))
    await page.waitForTimeout(500)
    await shot('directed')
    await vn.locator('.vn-next').click()
    await page.waitForTimeout(200)
    assert.equal(await vn.locator('.vn-name').count(), 0)
    assert.equal(providerCalls.length, 2)
    await vn.locator('.vn-direct').click()
    await visible(vn.getByText('1 / 1 구간 저장됨', { exact: false }))
    await shot('direction-settings')
    await page.keyboard.press('Escape')
    await close()
    await hub('vn')
    await visible(vn.locator('.vn-direct.ready'))
    await page.waitForTimeout(600)
    assert.equal(providerCalls.length, 2)
    await close()
    console.log('AI direction on open, two-paragraph request, private tags, empty nameplates and cache verified')
}
async function vitalsFixture() {
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    const panel = vn.locator('.vn-drawer')
    await hub('vn')
    await visible(vn.locator('.vn-speech p'))
    await button('더 보기').click()
    await button('상태창').click()
    await visible(button('체력 고정'))
    await button('체력 고정').click()
    await button('침착함 고정').click()
    await page.keyboard.press('Escape')
    const pin = button('고정한 상태')
    await visible(pin)
    assert.match(await pin.textContent(), /92 \/ 100/)
    await vn.locator('.vn-next').click()
    await vn.locator('.vn-next').click()
    assert.match(await pin.textContent(), /92 \/ 100/)
    await vn.locator('.vn-next').click()
    assert.match(await pin.textContent(), /80 \/ 100/)
    await page.waitForTimeout(300)
    await shot('hud')
    await pin.click()
    await visible(panel.locator('.stat').first())
    assert.match(await panel.textContent(), /-12/)
    assert.match(await panel.textContent(), /\+22/)
    assert.doesNotMatch(await panel.textContent(), /NOT THIS|DO NOT SHOW|18분/)
    await panel.locator('summary').click()
    await panel.locator('.candidate').filter({ hasText: '부두 시간표' }).click()
    await visible(button('출항까지 고정'))
    await panel.locator('summary').click()
    await shot('status')
    await page.keyboard.press('Escape')
    await button('이전').click()
    assert.match(await pin.textContent(), /92 \/ 100/)
    await page.keyboard.press('i')
    assert.doesNotMatch(await panel.textContent(), /18분|해무항|승선권/)
    await page.keyboard.press('Escape')
    await close()
    console.log('Local status fields, selected character tag, numeric comparison and spoiler-free rewind verified')
}
async function albumFixture() {
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    const panel = vn.locator('.vn-album')
    await hub('vn')
    await visible(vn.locator('.vn-speech p'))
    await button('더 보기').click()
    await button('장면 앨범').click()
    await visible(panel.locator('.hero img'))
    assert.match(await panel.textContent(), /1 \/ 1/)
    await page.keyboard.press('Escape')
    for (let i = 0; i < 3; i++) await vn.locator('.vn-next').click()
    await visible(vn.getByText('서윤이 멈춰', { exact: false }))
    await page.keyboard.press('g')
    await visible(panel.locator('.hero img'))
    assert.equal(await panel.locator('.film').count(), 3)
    assert.match(await panel.textContent(), /Asset Maid/)
    assert.doesNotMatch(await panel.locator('.album').textContent(), /DO NOT SHOW|지문|서술|잠깐만 기다려|마지막/)
    await page.keyboard.press('ArrowRight')
    await visible(panel.locator('.hero img'))
    assert.match(await panel.textContent(), /S2D.Illust/)
    await page.waitForTimeout(350)
    await shot('album')
    await button('크게 보기').click()
    await visible(button('작게 보기'))
    await page.keyboard.press('Escape')
    await visible(button('크게 보기'))
    await button('이 장면으로').click()
    await visible(vn.getByText('시간은 충분', { exact: false }))
    await page.waitForTimeout(260)
    await shot('album-stage')
    await button('읽던 곳').click()
    await visible(vn.getByText('서윤이 멈춰', { exact: false }))
    await close()
    console.log('Gallery, transcript slots, spoiler-safe counts, enlarged view and return to source verified')
}
async function insetFixture() {
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    await hub('vn')
    await button('재생 설정').click()
    await button('이번만').click()
    await button('등장인물').click()
    await button('배경 제거').click()
    await vn.getByLabel('단색 배경 자동 제거').check()
    await page.keyboard.press('Escape')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await visible(vn.locator('.stand.active [data-pose=comm] canvas'))
    assert.equal(await vn.locator('.vn-sms').count(), 0)
    await page.waitForTimeout(1020)
    await shot('signal')
    await vn.locator('.vn-next').click()
    await visible(vn.locator('[data-pose=comm] [data-motion=nod]'))
    await vn.locator('.vn-next').click()
    await visible(vn.locator('.eye-cut[data-actor="한서윤"] canvas'))
    assert.equal(await vn.locator('[data-pose=comm]').count(), 0)
    await page.waitForTimeout(515)
    await shot('iris')
    const crop = await vn
        .locator('.eye-cut canvas')
        .evaluate((c) => [
            c.width,
            c.height,
            c.getContext('2d').getImageData(~~(c.width * 0.5), ~~(c.height * 0.5), 1, 1).data[3]
        ])
    assert.ok(crop[0] > 250 && crop[1] > 90 && crop[2] > 100, JSON.stringify(crop))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await vn.locator('.eye-cut').waitFor({ state: 'hidden' })
    await button('이전').click()
    await visible(vn.locator('.stand.active [data-pose=comm] canvas'))
    await close()
    console.log(
        'Hologram with held pose across gestures and targeted face crop, reduced motion and back verified',
        crop
    )
}
async function filmFixture() {
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    await hub('vn')
    await button('재생 설정').click()
    await button('이번만').click()
    if (!flag('immediate')) {
        await button('대사').click()
        await vn.getByLabel('타이핑 효과', { exact: true }).check()
        await vn.locator('label').filter({ hasText: '한 글자당 시간' }).locator('input[type=range]').fill('65')
    }
    await button('등장인물').click()
    await button('배경 제거').click()
    await vn.getByLabel('단색 배경 자동 제거').check()
    await page.keyboard.press('Escape')
    await vn.locator('.vn-next').click()
    await visible(vn.getByText('전차가 끊겼다는 건 소문이야.', { exact: false }))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => {
        const animate = Element.prototype.animate
        window.acted = []
        Element.prototype.animate = function (frames, options) {
            if (this.matches('.gesture'))
                window.acted.push([
                    this.closest('.stand').dataset.name,
                    options.duration,
                    document.querySelector('.vn-speech p')?.textContent
                ])
            return animate.call(this, frames, options)
        }
    })
    await page.waitForTimeout(125)
    await visible(vn.locator('.vn-cue'))
    await vn.locator('.vn-next').click()
    await page.waitForFunction(() => document.querySelector('.vn-speech p')?.textContent.includes('차장님'))
    assert.equal(await vn.locator('.stand[data-name="차장"]').count(), 0)
    await shot('film-before')
    await page.waitForFunction(() => window.acted.some((a) => a[0] === '차장'))
    await visible(vn.locator('.stand[data-name="차장"] [data-motion=nod]'))
    await shot('film-first')
    await page.waitForFunction(() => window.acted.filter((a) => a[0] === '차장').length >= 2)
    await page.waitForTimeout(325)
    await shot('film-react')
    assert.equal(await vn.getAttribute('data-camera'), 'rack')
    assert.equal(await vn.locator('.stand[data-name="차장"]').evaluate((n) => n.classList.contains('muted')), false)
    assert.equal(await vn.locator('.stand.active').getAttribute('data-name'), '한서윤')
    const row = await page.evaluate(() => window.acted.filter((a) => a[0] === '차장'))
    assert.equal(row.length, 2)
    assert.equal(row[0][1], 430)
    assert.equal(row[1][1], 430)
    if (!flag('immediate')) {
        assert.doesNotMatch(row[0][2], /거꾸로/)
        assert.match(row[1][2], /거꾸로/)
    }
    await visible(vn.locator('.vn-cue'))
    await vn.locator('.vn-next').click()
    await visible(vn.locator('[data-transition=iris]'))
    await visible(vn.locator('[data-foreground=petals]'))
    await visible(vn.locator('[data-light=noir]'))
    await visible(vn.locator('.vn-styled[data-marks=wave]'))
    await visible(vn.locator('.vn-cue'))
    await shot('film-iris')
    await vn.locator('.vn-next').click()
    await visible(vn.locator('[data-light=spot]'))
    assert.equal(await vn.locator('.vn-name').count(), 0)
    assert.ok(await vn.evaluate((n) => n.classList.contains('letterboxed')))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await visible(page.locator('.novel.still'))
    await page.keyboard.press('ArrowLeft')
    await visible(vn.locator('[data-light=noir]'))
    assert.equal(await vn.locator('.film').count(), 0)
    if (flag('editCue')) {
        await page.keyboard.press('ArrowLeft')
        await visible(vn.locator('[data-motion=nod]'))
        await button('장면 조정').click()
        const editor = vn.locator('.word-cues')
        await editor.locator('summary').click()
        await editor.getByRole('button', { name: '거꾸로', exact: true }).click()
        await shot('cue-list')
        const previous = await editor.locator('.brief').count()
        await editor.getByRole('button', { name: '이 위치에 반응 추가' }).click()
        assert.equal(await editor.locator('.brief').count(), previous + 1)
        const pick = (name, value) => editor.getByRole('combobox', { name, exact: true }).selectOption(value)
        await pick('반응할 인물', '차장')
        await pick('몸짓', 'tilt')
        await pick('효과음', 'clock')
        await pick('전경', 'petals')
        await pick('글자 연출', 'wave')
        await editor
            .getByRole('combobox', { name: '효과음', exact: true })
            .evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await shot('cue-picker')
        await button('적용 후 다시 재생').click()
        await visible(vn.locator('.vn-speech p'))
        await button('장면 조정').click()
        await editor.locator('summary').click()
        const choice = editor.locator('.brief').filter({ hasText: '갸웃' })
        assert.equal(await choice.count(), 1)
        assert.match(await choice.innerText(), /거꾸로.*차장.*갸웃.*초침/s)
        await choice.click()
        await editor.getByRole('button', { name: '보이세요?', exact: true }).click()
        await pick('몸짓', 'shiver')
        await page.keyboard.press('Escape')
        await button('장면 조정').click()
        await editor.locator('summary').click()
        assert.match(await choice.innerText(), /거꾸로.*차장.*갸웃/s)
        await choice.locator('..').locator('.remove').click()
        assert.equal(await editor.locator('.brief').count(), previous)
        await button('적용').click()
        await button('장면 조정').click()
        await editor.locator('summary').click()
        assert.equal(await choice.count(), 0)
        await page.keyboard.press('Escape')
        console.log('Word positions, cast targeting, save, replay, cancel, delete and reopen verified')
    }
    console.log(
        'Word-boundary reactions, repeated gestures, rack focus, overlay, unlabelled prose and reduced motion',
        row
    )
    await close()
}
async function markupFixture() {
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    await hub('vn')
    await visible(vn.locator('.vn-styled'))
    assert.equal((await vn.locator('.vn-styled').allTextContents()).join(''), '저 빛시계탑')
    assert.equal(
        (await vn.locator('.vn-speech p').textContent()).replace('▾', '').trim(),
        '“잠깐, 저 빛 보여? 시계탑이야.”'
    )
    await button('재생 설정').click()
    await button('이번만').click()
    await button('등장인물').click()
    await button('배경 제거').click()
    await vn.getByLabel('단색 배경 자동 제거').check()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(580)
    await shot('markup')
    await vn.locator('.vn-next').click()
    await vn.locator('.vn-next').click()
    await button('기록').click()
    await shot('vn-log')
    await vn.locator('input[type=search]').fill('시계탑')
    assert.equal(await vn.locator('.vn-line').count(), 1)
    await vn.locator('.vn-line').first().click()
    await visible(vn.locator('.vn-styled'))
    await button('읽던 곳').click()
    await visible(vn.getByText('푸른 물결', { exact: false }))
    await close()
    console.log('Markup, inline colours, temporary overrides, searchable log and replay verified')
}
async function vnShortcuts() {
    const at = (i) => page.locator('[data-chat-index="' + i + '"]').first()
    const vn = page.locator('.novel')
    const text = vn.locator('.vn-speech p')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    await visible(at(2).locator('.vn-shortcuts'))
    await visible(at(2).locator('.chattext').getByText('부두까지만', { exact: false }))
    assert.doesNotMatch(await at(2).locator('.chattext').innerText(), /harbor|DO NOT SHOW/)
    assert.equal(await at(1).locator('.vn-shortcuts').count(), 0)
    await at(2).locator('.vn-shortcuts button').first().click()
    await visible(text.getByText('부두까지만', { exact: false }))
    await vn.locator('.vn-next').click()
    await visible(text.getByText('선착장 끝', { exact: false }))
    await close()
    const resume = at(2).getByRole('button', { name: '비주얼노벨 보던 곳부터' }).first()
    await visible(resume)
    await at(2).scrollIntoViewIfNeeded()
    await page.waitForTimeout(450)
    await shot('vn-return')
    await resume.click()
    await visible(text.getByText('선착장 끝', { exact: false }))
    await button('재생 설정').click()
    await button('채팅').click()
    await vn.getByLabel('답변이 오면 비주얼노벨 열기').check()
    await vn.getByLabel('지난 답변의 연출 태그 빼고 보내기').check()
    await vn.getByLabel('채팅에 연출 그림 표시').uncheck()
    await shot('vn-chat')
    await page.keyboard.press('Escape')
    await close()
    assert.ok(!(await at(2).locator('.chattext').innerText()).includes('harbor/clear/golden'))
    const item = () => page.evaluate(() => window.__risupostTest.DBState.db.characters[0].chats[0].message[2].data)
    assert.equal(await item(), messages[2])
    await page.locator('.text-input-area:visible').first().fill('부두에서 내려 등대를 바라봤다.')
    await page.locator('.button-icon-send:visible').first().click()
    await visible(text.getByText('작은 등대', { exact: false }))
    await shot('vn-arrival')
    assert.equal(await item(), messages[2])
    await close()
    console.log('VN chat shortcuts, precise resume, arrival and unchanged original reply verified')
}
async function voiceFixture() {
    assert.ok(web)
    const inputs = []
    await page.route('https://voice.fixture.invalid/v1/audio/speech', async (route) => {
        const req = route.request()
        const headers = {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
            'Access-Control-Allow-Methods': 'POST, OPTIONS'
        }
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
        inputs.push(req.postDataJSON().input)
        // PCM silence, enough time to verify the live stop button.
        await new Promise((resolve) => setTimeout(resolve, 1100))
        const data = Buffer.alloc(44 + 16000)
        data.write('RIFF')
        data.writeUInt32LE(data.length - 8, 4)
        data.write('WAVEfmt ', 8)
        data.writeUInt32LE(16, 16)
        data.writeUInt16LE(1, 20)
        data.writeUInt16LE(1, 22)
        data.writeUInt32LE(16000, 24)
        data.writeUInt32LE(32000, 28)
        data.writeUInt16LE(2, 32)
        data.writeUInt16LE(16, 34)
        data.write('data', 36)
        data.writeUInt32LE(data.length - 44, 40)
        await route.fulfill({ status: 200, headers, contentType: 'audio/wav', body: data }).catch(() => {})
    })
    await page.evaluate(() => {
        const ch = window.__risupostTest.DBState.db.characters.at(-1)
        Object.assign(ch, {
            ttsMode: 'openai',
            oaiTTSConfig: {
                enabled: true,
                baseURL: 'https://voice.fixture.invalid/v1',
                model: 'voice-test',
                voice: 'test',
                format: 'wav'
            }
        })
        const start = AudioBufferSourceNode.prototype.start
        window.voiceStarts = 0
        AudioBufferSourceNode.prototype.start = function (...args) {
            window.voiceStarts++
            this.disconnect()
            return start.apply(this, args)
        }
        window.speechSynthesis.getVoices = () => []
    })
    await hub('vn')
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    await button('재생 설정').click()
    await button('소리와 음성').click()
    await vn.getByLabel('대사와 지문 읽기 · 자동 넘김과 연동').check()
    assert.equal(inputs.length, 0)
    await button('대사와 지문').click()
    await button('대사와 지문').scrollIntoViewIfNeeded()
    await shot('voice-config')
    await page.keyboard.press('Escape')
    const card = await checkActivity('tts', '음성 읽기')
    await page.waitForFunction(() => window.voiceStarts === 1)
    assert.equal(inputs.length, 1)
    assert.match(inputs[0], /마지막 전차/)
    const next = vn.locator('.vn-next')
    await next.click()
    await visible(vn.locator('.vn-speech p').filter({ hasText: '저 차를' }))
    await page.waitForTimeout(410)
    assert.equal(inputs.length, 1)
    await next.click()
    await visible(vn.locator('.vn-speech p').filter({ hasText: '부두까지만' }))
    await page.waitForFunction(() => window.voiceStarts === 2)
    assert.equal(inputs.length, 2)
    assert.ok(inputs[1].includes('부두까지만'))
    assert.ok(!inputs.some((s) => /bg>|DO NOT|dm-memo|저 차를/.test(s)))
    await button('이전').click()
    await button('이전').click()
    await page.waitForFunction(() => window.voiceStarts === 3)
    await next.click()
    await next.click()
    await page.waitForFunction(() => window.voiceStarts === 4)
    assert.equal(inputs.length, 2)
    await next.click()
    await visible(card.locator('[data-gen-stop]'))
    await card.locator('[data-gen-stop]').click()
    await visible(vn.getByRole('button', { name: /캐릭터 음성이 멈췄어요/ }))
    await page.waitForTimeout(1400)
    assert.equal(await page.evaluate(() => window.voiceStarts), 4)
    console.log('Character TTS consent, message filtering, audio replay, cancellation and card verified')
}
async function playbackFixture() {
    await page.evaluate(() => {
        const starts = (window.qaStarts = [])
        // Inspect real Web Audio nodes, with no sound sent to the device.
        for (const cls of [OscillatorNode, AudioBufferSourceNode]) {
            const start = cls.prototype.start
            cls.prototype.start = function (...args) {
                starts.push(this instanceof OscillatorNode ? 'wave' : this.loop ? 'loop' : 'clip')
                this.disconnect()
                return start.apply(this, args)
            }
        }
    })
    await hub('vn')
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    const controls = () => button('재생 설정').click()
    const forward = async () => vn.locator('.vn-next').click()
    const starts = () => page.evaluate(() => window.qaStarts)
    assert.deepEqual(await starts(), [])
    await controls()
    await button('화면').click()
    await vn.getByRole('combobox', { name: '첫 화면', exact: true }).selectOption('book')
    await button('첫 화면 미리 보기').click()
    await visible(vn.locator('.curtain[data-look="book"]'))
    await page.waitForTimeout(450)
    await shot('opening')
    await page.keyboard.press('Space')
    await controls()
    await button('소리와 음성').click()
    await visible(button('타이핑 미리 듣기'))
    await button('타이핑 미리 듣기').click()
    await page.waitForFunction(() => window.qaStarts.length >= 4)
    await button('미리 듣기 중지').click()
    const sliders = vn.locator('.mix input[type="range"]')
    assert.equal(await sliders.count(), 5)
    for (let i = 0; i < 5; i++) await sliders.nth(i).fill('20')
    await shot('mixer')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => window.qaStarts.includes('loop'))
    if (flag('cast')) {
        await controls()
        await button('등장인물').click()
        await button('배경 제거').click()
        await vn.getByLabel('단색 배경 자동 제거').check()
        await page.keyboard.press('Escape')
    }
    if (flag('conversation')) await forward()
    for (let i = 0; i < 5; i++) await forward()
    await visible(vn.locator('.vn-sms'))
    const line = await vn.locator('.vn-sms .vn-speech').innerText()
    assert.ok(!line.includes('[문자]') && line.includes('기다려 줘'), line)
    await page.waitForTimeout(420)
    if (flag('conversation')) assert.equal(await vn.locator('.vn-thread article').count(), 2)
    await shot(flag('conversation') ? 'sms-chain' : 'sms')
    await forward()
    await forward()
    await visible(vn.getByText('자정이여', { exact: false }))
    await button('장면 조정').click()
    await vn.locator('.stage-detail summary').first().click()
    await vn.getByRole('combobox', { name: '화면', exact: true }).selectOption('spell')
    await vn.getByRole('combobox', { name: '스킬 종류', exact: true }).selectOption('light')
    await vn.getByRole('combobox', { name: '조명', exact: true }).selectOption('dream')
    await button('적용').click()
    await visible(vn.locator('.vn-speech.skill'))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await visible(vn.locator('.spell'))
    await page.waitForTimeout(460)
    console.log(
        'lighting and effect',
        await vn.locator('.lighting,.spell,.spell i').evaluateAll((nodes) =>
            nodes.slice(0, 3).map((n) => {
                const style = getComputedStyle(n)
                return [
                    n.className,
                    n.dataset.look || n.dataset.light,
                    style.animationDuration,
                    style.opacity,
                    style.background,
                    style.border,
                    style.zIndex
                ]
            })
        )
    )
    await shot('spell')
    await page.keyboard.press('ArrowLeft')
    await page.waitForTimeout(350)
    const before = (await starts()).length
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(650)
    assert.ok((await starts()).length > before)
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(200)
    console.log('VN opening, SMS chip, stage FX and muted test nodes', JSON.stringify(await starts()))
    await close()
}
async function printFixture() {
    await setupDrawing()
    await useStoryModel()
    const stories = () =>
        page.evaluate(
            () =>
                window.__risupostTest.DBState.db.characters.find((c) => c.name === '한서윤')?.chats?.[0]?.message?.[0]
                    ?.data
        )
    const original = await stories()
    assert.ok(original?.includes('아버지의 회중시계'))
    await hub('vn')
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    await button('요청 없이 읽기').click()
    await visible(vn.locator('.vn-speech'))
    await button('더 보기').click()
    await button('이 문장의 삽화').click()
    const panel = vn.locator('.shot-print')
    await panel.getByLabel('그림 연출 메모 · 선택').fill('시계와 표정을 함께 보여 줘.')
    await button('AI로 이 문장 묘사하기 · 1회').click()
    const draw = button('이 문장에 한 장 그리기')
    await page.waitForFunction(() => document.querySelector('.shot-print .st-primary')?.disabled === false)
    assert.equal(providerCalls.length, 1)
    assert.equal(artCalls.length, 0)
    const prompt = providerCalls[0].prompt
    assert.match(prompt, /아버지의 회중시계/)
    assert.match(prompt, /시계와 표정/)
    assert.doesNotMatch(prompt, /보물|mystery-widget|fx-blink|camera order/)
    const line = panel.getByLabel('그림 묘사', { exact: true })
    const text = await line.inputValue()
    assert.match(text, /antique pocket watch/)
    await line.fill(text + ' The case is made of brass.')
    await draw.scrollIntoViewIfNeeded()
    await shot('still-prompt')
    await draw.click()
    await visible(button('묘사 재사용'))
    await visible(panel.locator('.rail img').first())
    assert.equal(artCalls.length, 1)
    assert.equal(artCalls[0].body.model, 'nai-diffusion-5-full')
    assert.match(artCalls[0].body.input, /brass/)
    assert.equal(artCalls[0].body.action, 'generate')
    assert.equal(artCalls[0].body.parameters.image, undefined)
    assert.equal(artCalls[0].body.parameters.n_samples, 1)
    const size = panel.getByLabel('이 문장의 화면 맞춤')
    const crop = () =>
        vn
            .locator('.vn-art img:not(.soften)')
            .first()
            .evaluate((el) => getComputedStyle(el).objectFit)
    await visible(vn.locator('.vn-art img:not(.soften)').first())
    assert.equal(await crop(), phone ? 'cover' : 'contain')
    await size.selectOption('cover')
    assert.equal(await crop(), 'cover')
    await size.selectOption('fit')
    assert.equal(await crop(), 'contain')
    await size.selectOption('')
    await shot('still-picker')
    await page.keyboard.press('Escape')
    const picture = vn.locator('.vn-art img').first()
    await visible(picture)
    await page.waitForTimeout(330)
    await shot('still')
    await vn.locator('.vn-next').click()
    await visible(vn.locator('.vn-speech').getByText(/보물 지도/))
    assert.equal(await vn.locator('.vn-art .frame').count(), 0)
    await page.keyboard.press('g')
    await visible(vn.locator('.album .hero img').first())
    await visible(vn.locator('.album').getByText(/아버지의 회중시계/))
    await shot('still-album')
    await page.keyboard.press('Escape')
    await button('이전').click()
    await visible(picture)
    await close()
    await hub('vn')
    await visible(picture)
    assert.equal(providerCalls.length, 1)
    assert.equal(artCalls.length, 1)
    assert.equal(await stories(), original)
    await close()
    console.log('Line-specific prompt, single image, exact VN position, album and reopening verified')
}
async function contactsFixture() {
    if (flag('responses')) await useStoryModel()
    await hub('vn')
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    async function edit() {
        await button('재생 설정').click()
        await button('등장인물').click()
    }
    if (flag('responses')) await button('요청 없이 읽기').click()
    await visible(vn.locator('.stand.active canvas'))
    await edit()
    await button('배경 제거').click()
    await vn.getByLabel('단색 배경 자동 제거').check()
    await button('터치 위치').click()
    await vn.getByLabel('부위별 터치 반응').check()
    await vn.getByLabel('무대에서 터치 위치 표시').check()
    const surface = vn.locator('.touch-editor .surface')
    const hands = surface.locator('[data-zone=hands]')
    await visible(hands.first())
    await surface.scrollIntoViewIfNeeded()
    await page.waitForTimeout(290)
    const num = await hands.count()
    assert.ok(num >= 1)
    const state = () => hands.first().getAttribute('style')
    const prev = await state()
    const person = await surface.boundingBox()
    const origin = await hands.first().boundingBox()
    await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2)
    await page.mouse.down()
    await page.mouse.move(person.x + person.width * 0.352, person.y + person.height * 0.44, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(220)
    assert.notEqual(await state(), prev)
    const handle = surface.locator('.handle')
    await handle.press('ArrowLeft')
    const next = await state()
    await shot('touch-adjust')
    const dismiss = () => page.keyboard.press('Escape')
    await dismiss()
    const onstage = vn.locator('.stand.active [data-touch=hands]').first()
    await visible(onstage)
    await page.waitForTimeout(260)
    await shot('touch-found')
    await onstage.click({ timeout: 3300 })
    await visible(vn.getByText('조심해. 아주 오래된 시계거든.', { exact: true }))
    await onstage.click({ timeout: 3300 })
    await visible(vn.getByText('이젠 시간이 흐르는 것 같아.', { exact: true }))
    await shot('touch-react')
    await close()
    await hub('vn')
    await visible(onstage)
    await edit()
    await vn.getByLabel('좌우 반전').check()
    await button('터치 위치').click()
    await visible(hands.first())
    await page.waitForTimeout(180)
    assert.equal(await state(), next)
    await vn.getByLabel('무대에서 터치 위치 표시').uncheck()
    await dismiss()
    await page.waitForTimeout(280)
    const newX = await onstage.boundingBox()
    const image = await vn.locator('.stand.active canvas').boundingBox()
    const x = (newX.x + newX.width * 0.5 - image.x) / image.width
    assert.ok(Math.abs(x - 0.648) < 0.035, 'mirrored target must follow the portrait at the same local point')
    await onstage.click({ timeout: 3300 })
    await visible(vn.getByText('조심해. 아주 오래된 시계거든.', { exact: true }))
    await shot('touch-mirror')
    if (flag('responses')) {
        await edit()
        await button('반응 대사').click()
        await vn.locator('button.part').filter({ hasText: '손' }).click()
        const first = vn.locator('.reactions').getByLabel('처음 눌렀을 때')
        assert.match(await first.inputValue(), /아주 오래된 시계/)
        await button('이 위치만 다시 쓰기').click()
        await visible(button('반응 적용 · 1'))
        assert.equal(await first.inputValue(), '잠깐, 태엽을 감아 볼게.')
        await vn.locator('.reactions').getByLabel('다시 눌렀을 때').fill('이제 째깍거려. 들리지?')
        await first.scrollIntoViewIfNeeded()
        await shot('reactions')
        await button('반응 적용 · 1').click()
        await visible(vn.getByText('이 문장에 적용했어요.'))
        await dismiss()
        await close()
        await hub('vn')
        await visible(onstage)
        await page.waitForTimeout(310)
        await onstage.click({ timeout: 3500 })
        await visible(vn.getByText('잠깐, 태엽을 감아 볼게.', { exact: true }))
        await onstage.click({ timeout: 3500 })
        await visible(vn.getByText('이제 째깍거려. 들리지?', { exact: true }))
        await shot('tap-lines')
        await edit()
        await button('반응 대사').click()
        assert.equal(await first.inputValue(), '')
        await vn.locator('button.part').filter({ hasText: '손' }).click()
        await button('이 위치만 원래 반응으로').click()
        assert.match(await first.inputValue(), /아주 오래된 시계/)
        await dismiss()
        assert.equal(providerCalls.length, 1)
        const prompt = providerCalls[0].prompt
        assert.match(prompt, /"parts":\["hands"\]/)
        assert.doesNotMatch(prompt, /s2d-vn:|seoul\/clear|아주 오래된 시계|에셋 경로|dm-memo/)
        assert.match(prompt, /바늘이 두 개/)
        console.log('Restaged only the selected reaction, edited, reopened and restored the original in one call')
    }
    await close()
    console.log('Saved per-image touch regions, dragging, keyboard resize, repeated responses and mirroring verified')
}
async function actorFixture() {
    await hub('vn')
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    const cast = vn.locator('.stand.active canvas').first()
    const controls = () => button('재생 설정').click()
    const edit = async () => {
        await controls()
        await button('등장인물').click()
    }
    const dismiss = () => page.keyboard.press('Escape')
    const forward = async () => vn.locator('.vn-next').click()
    const alpha = () => cast.evaluate((c) => c.getContext('2d').getImageData(0, 0, 1, 1).data[3])
    await forward()
    await forward()
    await visible(cast)
    await page.waitForTimeout(520)
    await shot('portrait-before')
    assert.ok((await alpha()) > 230)
    await edit()
    await button('배경 제거').click()
    await vn.getByLabel('단색 배경 자동 제거').check()
    await dismiss()
    await page.waitForTimeout(580)
    await shot('portrait')
    if (process.env.STORY_VN_ART) {
        assert.equal(await alpha(), 0)
        const [hair, coat] = await cast.evaluate((c) =>
            [0.08, 0.62].map((f) => c.getContext('2d').getImageData(c.width * 0.54, c.height * f, 1, 1).data[3])
        )
        assert.ok(hair > 220 && coat > 220, 'the opaque hair and coat must survive background removal')
    }
    await edit()
    await button('지우고 복원하기').click()
    const stage = vn.locator('.paper').last()
    await stage.scrollIntoViewIfNeeded()
    await page.waitForTimeout(340)
    await shot('retouch')
    const bounds = await stage.boundingBox()
    await page.mouse.move(bounds.x + bounds.width * 0.35, bounds.y + bounds.height * 0.46)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width * 0.58, bounds.y + bounds.height * 0.51, { steps: 9 })
    await page.mouse.up()
    await visible(vn.getByText('이 그림의 붓질 지우기 · 1/180', { exact: false }))
    await button('브러시 되돌리기').click()
    await visible(vn.getByText('이 그림의 붓질 지우기 · 0/180', { exact: false }))
    await button('브러시 다시 실행').click()
    await visible(vn.getByText('이 그림의 붓질 지우기 · 1/180', { exact: false }))
    await dismiss()
    await close()
    await hub('vn')
    await visible(vn.locator('.stand.active canvas'))
    await edit()
    await button('지우고 복원하기').click()
    await vn.getByText('이 그림의 붓질 지우기 · 1/180', { exact: false }).click()
    await dismiss()
    await forward()
    await page.waitForTimeout(610)
    await shot('portrait-silent')
    assert.equal(await vn.locator('.vn-name').count(), 0)
    await close()
    console.log('Portrait alpha, gesture brush, undo and redo, reopening with the same artwork verified')
}
async function stageFixture() {
    await hub('vn')
    const vn = page.locator('.novel')
    const button = (name) => vn.getByRole('button', { name, exact: true })
    const ready = async () => {
        await page.waitForFunction(() => {
            const canvas = document.querySelector('.novel .vn-scene canvas:last-child')
            return canvas && canvas.style.opacity === '1' && canvas.width > 500 && canvas.height > 200
        })
        await page.waitForTimeout(365)
        return vn
            .locator('.vn-scene canvas')
            .last()
            .evaluate((c) => [c.width, c.height])
    }
    const size = await ready()
    console.log('stage output', size)
    if (phone) assert.ok(size[1] >= 1800 && size[0] >= 1000)
    else assert.ok(size[0] >= 1240)
    assert.ok((await vn.locator('.vn-speech p').innerText()).includes('전차'))
    assert.ok(!(await vn.locator('.vn-speech p').innerText()).includes('<bg>'))
    assert.equal(await vn.locator('.vn-name').count(), 0)
    assert.ok(!/지문|서술|화자 미정/.test(await vn.locator('.vn-speech').innerText()))
    await shot('tram')
    await vn.locator('.vn-next').click()
    await vn.locator('.vn-next').click()
    await visible(vn.locator('.vn-speech p').getByText('부두까지만', { exact: false }))
    assert.equal(await vn.locator('.vn-name').innerText(), name)
    await shot('talk')
    await vn.locator('.vn-next').click()
    await ready()
    await shot('harbor')
    await vn.locator('.vn-location').click()
    await button('고정').click()
    await vn.getByLabel('장소 검색').fill('전망대')
    await button('전망대').click()
    await ready()
    await shot('backdrop')
    await page.keyboard.press('Escape')
    await ready()
    await shot('telescope')
    await page.setViewportSize({ width: 844, height: 390 })
    await page.waitForFunction(() => {
        const c = document.querySelector('.vn-scene canvas:last-child')
        return c && c.width > c.height * 2 && c.style.opacity === '1'
    })
    await shot('landscape')
    await close()
    await hub('vn')
    await ready()
    assert.ok((await vn.locator('.vn-location').textContent()).includes('전망대'))
    await close()
    console.log('Stage cues, HD rotation and saved location verified')
}

async function scenes() {
    await hub('')
    await shot('hub')
    await page.locator('[data-story=reader]').click()
    await visible(page.locator('.reader .page [data-passage]'))
    await shot('reader')
    await page.locator('.reader [aria-label="읽기 모양"]').click()
    await visible(page.locator('.reader .pick'))
    await page.locator('.reader .pick').nth(1).click()
    await shot('looks')
    await page.keyboard.press('Escape')
    await visible(page.locator('.reader .page [data-passage]'))
    await close()
    console.log('reader')
    await hub('vn')
    await visible(page.locator('.novel .vn-scene'))
    await shot('vn')
    await page.locator('.vn-nav [aria-label="모양"]').click()
    await shot('design')
    await page.keyboard.press('Escape')
    await close()
    console.log('visual novel')
    for (const mode of ['brief', 'wiki', 'repair', 'comic']) {
        await hub(mode)
        await visible(page.locator('.story-frame.is-desk .st-scroll'))
        await page.waitForTimeout(220)
        await shot(mode)
        if (mode === 'brief') {
            await page.getByRole('button', { name: /마지막 글까지 읽음/ }).click()
            await page.getByRole('button', { name: '끝까지 읽었어요', exact: true }).click()
            await visible(page.locator('.excerpts'))
            await page.getByRole('button', { name: '지난 이야기 요약하기' }).click()
            await visible(page.getByRole('button', { name: /요약 요청/ }))
            await page.getByLabel('최근 본문 최대').selectOption('1')
            await shot('recap')
            await example({
                issues: [],
                items: [
                    {
                        id: 2,
                        kind: 'statement',
                        summary: '메모를 남긴 사람은 선장이라고 서윤이 말했다.',
                        quote: '선장님이 남긴 거야.'
                    }
                ]
            })
            await page.getByRole('button', { name: /요약 요청/ }).click()
            await visible(page.getByText('원문 대조 완료', { exact: true }))
            await shot('summary')
        }
        if (mode === 'wiki') await records()
        if (mode === 'repair') {
            const changes = [
                { type: 'language', paragraph: 3, before: '빗방울', after: '물방울', reason: '연습용 제안' }
            ]
            if (flag('pick'))
                changes.push(
                    { type: 'language', paragraph: 1, before: '종이를', after: '낡은 종이를', reason: '테스트 제안' },
                    { type: 'language', paragraph: 2, before: '선장님이', after: '선장이', reason: '그대로 둘 제안' }
                )
            await example({ changes })
            await page.getByRole('button', { name: /이번만 검사/ }).click()
            await visible(page.locator('.change .diff'))
            await shot('proposal')
            if (flag('pick')) {
                await page.locator('.change').filter({ hasText: '그대로 둘 제안' }).getByText('그대로 두기').click()
                await page.locator('.change').filter({ hasText: '그대로 둘 제안' }).waitFor({ state: 'detached' })
                await close()
                await hub('repair')
                await visible(page.getByText('제안 다시 보기'))
                await page.getByLabel('선택 빗방울').check()
                await page.getByLabel('선택 종이를').check()
                await page.getByText('선택한 2곳 적용').click()
                await page.waitForFunction(() =>
                    window.__risupostTest.DBState.db.characters[0].chats[0].message[8].data.includes('낡은 종이를')
                )
                assert.ok(
                    await page.evaluate(() =>
                        window.__risupostTest.DBState.db.characters[0].chats[0].message[8].data.includes('선장님이')
                    )
                )
            } else await page.getByText('이 구절만 적용').click()
            await visible(page.getByText('교정안을 적용했어요.'))
            if (flag('pick')) {
                const undo = page.getByRole('button', { name: '방금 수정 되돌리기' })
                await undo.click()
                await page.waitForFunction(() =>
                    window.__risupostTest.DBState.db.characters[0].chats[0].message[8].data.endsWith(
                        '창밖에 빗방울이 맺혔다.'
                    )
                )
                await visible(page.getByText('이 구절만 적용').last())
                await page.getByText('이 구절만 적용').last().click()
            }
            await page.waitForFunction(() =>
                window.__risupostTest.DBState.db.characters[0].chats[0].message[8].data.endsWith(
                    '창밖에 물방울이 맺혔다.'
                )
            )
        }
        if (mode === 'comic') {
            await page.locator('.comic input[type=number]').first().fill('9')
            await page.getByText('일본식 망가', { exact: true }).click()
            await page.getByText('기기에서 콘티 만들기', { exact: true }).click()
            await visible(page.locator('.story-frame canvas,.story-frame .cut-select'))
            await shot('editor')
            const studio = page.locator('.studio')
            await visible(studio)
            if (flag('nai')) {
                await checkDraw(studio, false)
                await checkDraw(studio, true)
            } else if (flag('art')) {
                const png = Buffer.from(await sampleArt(), 'base64')
                await studio.getByRole('button', { name: '보관함', exact: true }).click()
                await page
                    .locator('.story-frame input[type=file]')
                    .first()
                    .setInputFiles({ name: 'moon.png', mimeType: 'image/png', buffer: png })
                await visible(studio.getByRole('button', { name: '이 컷에서 그림 빼기' }))
                await studio.getByRole('button', { name: '다음 컷' }).click()
            }
            let leftBlank = -1
            for (let i = flag('nai') ? 3 : flag('art') ? 1 : 0; i < 3; i++) {
                await studio.getByLabel('글 컷으로 확정').check()
                const field = studio.getByLabel('글 컷 문구', { exact: true })
                if (!(await field.inputValue()).trim()) {
                    if (leftBlank === -1) leftBlank = i
                    else await field.fill('동이 트기 전.')
                }
                if (i !== 2) await studio.getByRole('button', { name: '다음 컷' }).click()
            }
            await page.getByRole('button', { name: '읽기 · 저장' }).click()
            await visible(page.locator('.reading canvas'))
            await page.locator('.controls .st-primary').click()
            if (leftBlank !== -1) {
                assert.equal(await page.getByRole('button', { name: '검수하고 완성본 저장' }).isDisabled(), true)
                const locate = page.getByRole('button', { name: leftBlank + 1 + '번 컷 채우기' })
                await visible(locate)
                await shot('fill-gap')
                await locate.click()
                const field = studio.getByLabel('글 컷 문구', { exact: true })
                assert.equal(await field.inputValue(), '')
                await field.fill('다시 항구로.')
                await shot('fill-text')
                await page.getByRole('button', { name: '읽기 · 저장' }).click()
                await visible(page.locator('.reading canvas'))
                await page.locator('.controls .st-primary').click()
                console.log('Text panel check, recovery and inline editing verified')
            }
            await page.getByRole('button', { name: '검수하고 완성본 저장' }).click()
            await visible(page.getByText('완성본을 이 기기에 저장했어요.'))
            await page.locator('.reading').getByText('조판 중…').first().waitFor({ state: 'hidden' })
            await shot('print')
            if (web && !wk) {
                const [download] = await Promise.all([
                    page.waitForEvent('download'),
                    page.getByRole('button', { name: /한 화 전체/ }).click()
                ])
                assert.match(download.suggestedFilename(), /\.zip$/i)
                const bytes = await readFile(await download.path())
                assert.equal(bytes.subarray(0, 2).toString(), 'PK')
                assert.ok(bytes.length > 2000)
                const { unzipSync } = await import('fflate')
                const archive = Object.entries(unzipSync(bytes))
                assert.equal(archive.length, 1)
                const [file, raw] = archive[0]
                assert.match(file, /_001\.png$/)
                const png = Buffer.from(raw)
                assert.equal(png.subarray(1, 4).toString(), 'PNG')
                assert.equal(png.readUInt32BE(16), 1440)
                assert.equal(png.readUInt32BE(20), 2048)
                assert.ok(!png.includes('서윤은 종이를') && !png.includes('risupost.'))
                console.log('Manga ZIP contents verified')
            }
            await page.locator('.controls').getByRole('button', { name: '편집' }).click()
            await visible(studio)
            await page.keyboard.press('Escape')
            await visible(page.locator('.library-card'))
            await page.locator('.library-card').getByText('웹툰 사본').click()
            await visible(studio)
            await page.getByRole('button', { name: '읽기 · 저장' }).click()
            await visible(page.locator('.reading canvas'))
            await shot('strip')
            await page.keyboard.press('Escape')
            await visible(studio)
            await page.keyboard.press('Escape')
            await page.locator('.library-card').nth(1).waitFor()
        }
        await close()
        console.log(mode)
    }
    await hub('')
    await page.locator('[aria-label="이야기 설정"]').click()
    await visible(page.locator('.story-ui.options'))
    await shot('settings')
    await page.locator('.crumb .pin').click()
    await page.locator('.crumb button').first().click()
    await visible(page.locator('.directory'))
    if (!phone) await visible(page.locator('.overview .quick'))
    await shot('directory')
    await page.locator(phone ? '.directory button.lookup' : '.overview button.lookup').click()
    await page.locator('input[placeholder*="설정 검색"]:visible').last().fill('문단')
    await page.waitForTimeout(180)
    await shot('search')
}
try {
    await boot()
    if (flag('chat-find')) {
        const { chatFind } = await import('./bench-chat-find.mjs')
        await chatFind({ page, shot, flag, phone, narrow })
        assert.equal(providerCalls.length + artCalls.length, 0)
    } else if (flag('chat-pixels') || flag('chat-actions')) {
        const test = await import('./bench-chat-surface.mjs')
        await (flag('chat-pixels') ? test.chatPixels : test.chatActions)({ page, shot, hub, close, flag, phone, narrow, web })
        assert.equal(providerCalls.length + artCalls.length, 0)
    } else if (flag('wardrobe') || flag('artdesk')) {
        const fixture = await import('./bench-illustration.mjs')
        await (flag('wardrobe') ? fixture.wardrobeFixture : fixture.deskFixture)({
            page,
            shot,
            providerCalls,
            artCalls,
            setupDrawing,
            useStoryModel,
            phone,
            flag,
            sampleArt
        })
    } else if (flag('plugin-activity')) await pluginCardFixture()
    else if (flag('long-summary')) await longReviewFixture()
    else if (flag('blocking')) await blockingFixture()
    else if (flag('summary')) await summaryFixture()
    else if (flag('storyboard')) await storyboardFixture()
    else if (flag('retake')) await retakeFixture()
    else if (flag('still')) await printFixture()
    else if (flag('contacts')) await contactsFixture()
    else if (flag('exchange')) await exchangeFixture()
    else if (flag('director')) await directorFixture()
    else if (flag('vitals')) await vitalsFixture()
    else if (flag('album')) await albumFixture()
    else if (flag('inset')) await insetFixture()
    else if (flag('film')) await filmFixture()
    else if (flag('markup')) await markupFixture()
    else if (flag('jump')) await vnShortcuts()
    else if (flag('voice')) await voiceFixture()
    else if (flag('playback')) await playbackFixture()
    else if (flag('cast')) await actorFixture()
    else if (flag('stage')) await stageFixture()
    else if (flag('settings')) await verifySettings()
    else if (flag('recovery')) await verifyRecovery()
    else if (flag('return')) await verifyReturn()
    else if (flag('matrix')) await matrix()
    else if (flag('auto')) await automatic()
    else if (flag('undo')) await checkUndo()
    else {
        if (!flag('skip-edit')) await paragraph()
        await scenes()
    }
    assert.deepEqual(errors, [])
    console.log(label, 'passed')
} catch (e) {
    if (page && !page.isClosed()) {
        await shot('error').catch(() => {})
        const text = await page
            .locator('body')
            .innerText()
            .catch(() => '')
        console.log('Visible text', text.slice(0, 160), text.slice(-520))
    }
    throw e
} finally {
    if (mockedModel) {
        console.log(
            'Calls',
            providerCalls.length,
            providerCalls.map((c) => c.prompt.slice(180, 224))
        )
        modelServer.closeAllConnections()
        modelServer.close()
    }
    await context?.close()
    await browser?.close()
    await server?.stop()
    if (data.startsWith(prefix)) await rm(data, { recursive: true, force: true, maxRetries: 3 })
}
