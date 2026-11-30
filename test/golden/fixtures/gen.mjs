#!/usr/bin/env node
// Golden fixtures (G1 cards, G2 modules, G3 presets), built from code only:
// every picture is a solid colour or a simple shape drawn here, every text is
// made up here. No third-party card, picture, plugin or personal data.
// Deterministic: a fixed-seed PRNG, a hand-written ZIP writer with zero
// timestamps, and no clock reads. Running it twice gives the same bytes
// (fixtures.golden.ts checks the sha-256 list).
//
//   node test/golden/fixtures/gen.mjs [--out <dir>]   writes the files (for a look)
//   import { buildFixtures } from './gen.mjs'          what the tests use
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { Packr } from 'msgpackr'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')

// ---------- deterministic helpers ----------
export function prng(seed) { // mulberry32
    let a = seed >>> 0
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const rnd = prng(0x601de)
const bytesFrom = (n, r = rnd) => Buffer.from(Array.from({ length: n }, () => Math.floor(r() * 256)))
const crc32 = (b) => zlib.crc32(b) >>> 0
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')

// ---------- PNG ----------
function pngChunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
    return Buffer.concat([len, td, crc])
}
/** RGBA PNG; `draw(x, y)` returns [r,g,b,a]. `text` = [[keyword, value], ...] tEXt chunks before IDAT. */
export function makePng(w, h, draw, text = []) {
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
    const raw = Buffer.alloc((w * 4 + 1) * h)
    for (let y = 0; y < h; y++) {
        raw[y * (w * 4 + 1)] = 0
        for (let x = 0; x < w; x++) { const p = draw(x, y); raw.set(p, y * (w * 4 + 1) + 1 + x * 4) }
    }
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr),
        ...text.map(([k, v]) => pngChunk('tEXt', Buffer.concat([Buffer.from(k, 'latin1'), Buffer.from([0]), Buffer.from(v, 'latin1')]))),
        pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))])
}
const solid = (c) => () => c
const circle = (w, h, fg, bg) => (x, y) => ((x - w / 2) ** 2 + (y - h / 2) ** 2 < (Math.min(w, h) / 3) ** 2 ? fg : bg)
const stripes = (a, b, n = 4) => (x) => (Math.floor(x / n) % 2 ? a : b)

// ---------- WebP (lossless VP8L, one colour: every prefix code has one symbol, so pixels take 0 bits) ----------
export function makeWebpSolid(w, h, [r, g, b, a]) {
    const bits = []
    const put = (v, n) => { for (let i = 0; i < n; i++) bits.push((v >> i) & 1) }
    put(w - 1, 14); put(h - 1, 14); put(a !== 255 ? 1 : 0, 1); put(0, 3)
    put(0, 1) // no transform
    put(0, 1) // no colour cache
    put(0, 1) // no meta prefix codes
    for (const sym of [g, r, b, a, 0]) { put(1, 1); put(0, 1); if (sym > 1) { put(1, 1); put(sym, 8) } else { put(0, 1); put(sym, 1) } }
    const body = Buffer.alloc(Math.ceil(bits.length / 8))
    bits.forEach((bit, i) => { if (bit) body[i >> 3] |= 1 << (i & 7) })
    let vp8l = Buffer.concat([Buffer.from([0x2f]), body])
    const chunkLen = vp8l.length
    if (vp8l.length % 2) vp8l = Buffer.concat([vp8l, Buffer.from([0])])
    const head = Buffer.alloc(8); head.write('VP8L', 0, 'latin1'); head.writeUInt32LE(chunkLen, 4)
    const riffBody = Buffer.concat([Buffer.from('WEBP', 'latin1'), head, vp8l])
    const riff = Buffer.alloc(8); riff.write('RIFF', 0, 'latin1'); riff.writeUInt32LE(riffBody.length, 4)
    return Buffer.concat([riff, riffBody])
}

// ---------- ZIP (deterministic: zero DOS time, fixed order) ----------
export function makeZip(entries) { // [{ name, data, deflate? }]
    const locals = [], centrals = []
    let offset = 0
    for (const e of entries) {
        const name = Buffer.from(e.name, 'utf-8')
        const data = Buffer.from(e.data)
        const comp = e.deflate ? zlib.deflateRawSync(data, { level: 6 }) : data
        const crc = crc32(data)
        const lh = Buffer.alloc(30)
        lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(e.deflate ? 8 : 0, 8)
        lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12) // 1980-01-01 00:00
        lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28)
        locals.push(lh, name, comp)
        const ch = Buffer.alloc(46)
        ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(e.deflate ? 8 : 0, 10)
        ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24)
        ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42)
        centrals.push(ch, name)
        offset += 30 + name.length + comp.length
    }
    const cd = Buffer.concat(centrals)
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10)
    eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16)
    return Buffer.concat([...locals, cd, eocd])
}

// ---------- RPack / .risum / .risup ----------
const rmap = fs.readFileSync(path.join(REPO, 'src/ts/rpack/rpack_map.bin'))
export const rpackEncode = (b) => Buffer.from(Buffer.from(b).map((x) => rmap[x]))
export const rpackDecode = (b) => Buffer.from(Buffer.from(b).map((x) => rmap[256 + x]))
/** .risum v0: 111, 0, u32 len, rpack(JSON {module, type}), then (1, u32 len, rpack(asset))*, 0. */
export function makeRisum(module, assetBytes = []) {
    const main = rpackEncode(Buffer.from(JSON.stringify({ module, type: 'risuModule' }, null, 2), 'utf-8'))
    const parts = [Buffer.from([111, 0]), u32(main.length), main]
    for (const a of assetBytes) { const enc = rpackEncode(a); parts.push(Buffer.from([1]), u32(enc.length), enc) }
    parts.push(Buffer.from([0]))
    return Buffer.concat(parts)
}
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const packr = new Packr({ useRecords: false })
function aesGcmZeroIv(data, password) {
    const key = crypto.createHash('sha256').update(password, 'utf-8').digest()
    const c = crypto.createCipheriv('aes-256-gcm', key, Buffer.alloc(12))
    return Buffer.concat([c.update(data), c.final(), c.getAuthTag()]) // WebCrypto layout: ciphertext || tag
}
/** .risup (presetVersion 2, rpack) or the older .risupreset (presetVersion 0, field `pres`, no rpack). */
export function makePresetFile(preset, kind) {
    const enc = aesGcmZeroIv(packr.encode(preset), 'risupreset')
    if (kind === 'risupreset') return Buffer.from(zlib.deflateSync(packr.encode({ presetVersion: 0, type: 'preset', pres: enc })))
    return rpackEncode(zlib.deflateSync(packr.encode({ presetVersion: 2, type: 'preset', preset: enc })))
}

// ---------- content ----------
const LONG = '아주아주긴이름의캐릭터_' + 'ㄱㄴㄷㄹ가나다라마바사'.repeat(12) // > 100 characters (export truncates asset names at 100)
export const IMAGES = {
    icon: makePng(32, 32, circle(32, 32, [220, 40, 60, 255], [250, 240, 200, 255])),
    happy: makePng(16, 16, solid([255, 200, 0, 255])),
    sad: makeWebpSolid(16, 16, [40, 80, 200, 255]),
    bg: makePng(48, 24, stripes([10, 120, 60, 255], [200, 230, 210, 255])),
    meta: makePng(8, 8, solid([90, 90, 90, 255]), [['golden', 'meta chunk kept in x_meta'], ['Software', 'golden-gen']]),
    alpha: makePng(8, 8, (x, y) => [0, 0, 0, (x + y) * 16]),
    webpAlpha: makeWebpSolid(4, 4, [0, 200, 100, 128]),
    small1: makePng(2, 2, solid([1, 2, 3, 255])),
    small2: makePng(2, 2, solid([4, 5, 6, 255])),
}
export const BLOBS = {
    audio: Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([3, 0, 0, 0, 0, 0, 0]), bytesFrom(200)]), // not a real song: random bytes after an ID3 header
    font: Buffer.concat([Buffer.from([0, 1, 0, 0]), bytesFrom(60)]),
    text: Buffer.from('-- golden lua asset\nreturn 42\n', 'utf-8'),
}

const regexAll = [
    { comment: '입력: 사과→APPLE', in: '사과', out: 'APPLE', type: 'editinput', flag: 'g' },
    { comment: '출력: 별표 강조', in: '\\*\\*(.+?)\\*\\*', out: '<b>$1</b>', type: 'editoutput', flag: 'g', ableFlag: true },
    { comment: '요청: [OOC] 지우기', in: '\\[OOC\\][^\\n]*', out: '', type: 'editprocess', flag: 'g' },
    { comment: '표시: 고양이 → 🐱', in: '고양이', out: '🐱{{char}}의 고양이', type: 'editdisplay', flag: 'g' },
    { comment: '번역 단계', in: 'x', out: 'y', type: 'edittrans' },
]
const luaTrigger = {
    comment: 'Lua 트리거',
    type: 'manual',
    conditions: [],
    effect: [{ type: 'triggerlua', code: [
        'function onInput(id)', '  setChatVar(id, "lua_input_seen", "yes")', 'end',
        'function onOutput(id)', '  setChatVar(id, "lua_output_seen", "yes")', 'end',
        'listenEdit("editRequest", function(id, value)', '  return value', 'end)',
        'listenEdit("editDisplay", function(id, value)', '  return value .. " [lua-display]"', 'end)',
    ].join('\n') }],
    lowLevelAccess: false,
}
const vTrigger = { comment: '시작 트리거(변수)', type: 'start', conditions: [], effect: [{ type: 'setvar', operator: '=', var: 'turns', value: '1' }] }

function charBook(prefix) {
    return {
        name: prefix + ' book', recursive_scanning: true, scan_depth: 6, token_budget: 900,
        extensions: { risu_fullWordMatching: false },
        entries: [
            { keys: ['사과', 'apple'], content: prefix + ': 사과 설명', extensions: {}, enabled: true, insertion_order: 10, constant: false, selective: false, name: '사과', comment: '사과', case_sensitive: false, use_regex: false },
            { keys: ['상시'], content: prefix + ': 항상 들어감', extensions: {}, enabled: true, insertion_order: 5, constant: true, name: '상시' },
            { keys: ['/정규(식|표현)/'], content: prefix + ': 정규식 키', extensions: {}, enabled: true, insertion_order: 7, use_regex: true, name: 'regex' },
            { keys: ['확률'], content: prefix + ': 확률 50', extensions: { useProbability: true, probability: 50 }, enabled: true, insertion_order: 3, name: 'prob' },
            { keys: ['깊이'], content: prefix + ': depth 4 user', extensions: { position: 4, depth: 4, role: 1 }, enabled: true, insertion_order: 2, name: 'depth' },
            { keys: ['둘'], secondary_keys: ['셋', '넷'], content: prefix + ': 선택 키 논리 2', extensions: { selectiveLogic: 2 }, enabled: true, insertion_order: 1, selective: true, name: 'sel' },
            { keys: ['늦게'], content: prefix + ': delay 3, 전체 단어', extensions: { delay: 3, match_whole_words: true }, enabled: true, insertion_order: 1, name: 'delay' },
            { keys: ['폴더'], content: '', extensions: {}, enabled: true, insertion_order: 0, mode: 'folder', name: '폴더 🗂️' },
        ],
    }
}

const risuExt = (extra = {}) => ({
    bias: [['안녕', 5], ['😀', -3]], viewScreen: 'emotion', utilityBot: false,
    customScripts: regexAll, triggerscript: [vTrigger, luaTrigger],
    backgroundHTML: '<div class="golden-bg">{{char}} 배경</div>', license: 'CC0-golden', private: false,
    additionalText: '추가 텍스트', largePortrait: true, inlayViewScreen: false,
    defaultVariables: 'mood=calm\ncount=0', prebuiltAssetCommand: '', prebuiltAssetExclude: [], prebuiltAssetStyle: '',
    toggles: '', moduleNamespace: 'golden-ns', hideChatIcon: false,
    source: ['golden-generator'], ...extra,
})

const v3Base = (name, assets, ext) => ({
    spec: 'chara_card_v3', spec_version: '3.0',
    data: {
        name, nickname: name + ' 별명', description: `{{char}}는 시험용 캐릭터입니다. 😀 이모지와 한글.\n두 번째 줄 {{user}}`,
        personality: '침착함', scenario: '시험실', first_mes: '안녕하세요, {{user}}! 저는 {{char}}입니다.',
        mes_example: '<START>\n{{user}}: 예시\n{{char}}: 예시 답변', creator_notes: '만든이 메모', system_prompt: '시스템 프롬프트 {{char}}',
        post_history_instructions: '대화 뒤 지시', alternate_greetings: ['두 번째 인사', '세 번째 인사 🎉'],
        group_only_greetings: ['그룹 인사'], tags: ['시험', 'golden', '한글'], creator: 'golden-gen', character_version: '1.2.3',
        source: ['golden-source'], creation_date: 1700000000, modification_date: 1700000500,
        character_book: charBook(name), assets, extensions: ext,
    },
})

function cards() {
    const out = []
    // G1-a: minimal .charx (card.json only)
    out.push({ group: 'G1', name: 'min.charx', bytes: makeZip([{ name: 'card.json', data: Buffer.from(JSON.stringify({
        spec: 'chara_card_v3', spec_version: '3.0', data: { name: '최소', description: '', personality: '', scenario: '', first_mes: '', mes_example: '',
            creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: [], creator: '', character_version: '',
            extensions: {}, group_only_greetings: [] } }), 'utf-8') }]) })

    // G1-b: maximal .charx: assets of each kind, embedded module (lorebook/regex/trigger), x_meta, other json, upper-case extensions, duplicate names
    const maxAssets = [
        { type: 'icon', uri: 'embeded://assets/icon/image/main.png', name: 'main', ext: 'png' },
        { type: 'emotion', uri: 'embeded://assets/emotion/image/기쁨.png', name: '기쁨', ext: 'png' },
        { type: 'emotion', uri: 'embeded://assets/emotion/image/슬픔.webp', name: '슬픔', ext: 'webp' },
        { type: 'x-risu-asset', uri: 'embeded://assets/other/image/Background.PNG', name: 'Background', ext: 'PNG' },
        { type: 'x-risu-asset', uri: 'embeded://assets/other/image/dup.png', name: 'dup', ext: 'png' },
        { type: 'x-risu-asset', uri: 'embeded://assets/other/image/dup_2.png', name: 'dup', ext: 'png' },
        { type: 'x-risu-asset', uri: 'embeded://assets/other/audio/소리 🎵.mp3', name: '소리 🎵', ext: 'mp3' },
        { type: 'x-risu-asset', uri: 'embeded://assets/other/image/' + LONG + '.png', name: LONG, ext: 'png' },
        { type: 'x-risu-asset', uri: 'embeded://assets/other/image/meta.png', name: 'meta', ext: 'png' },
        { type: 'background', uri: 'embeded://assets/background/image/bg.png', name: 'bg', ext: 'png' },
        { type: 'user_icon', uri: 'embeded://assets/user_icon/image/me.webp', name: 'me', ext: 'webp' },
        { type: 'other', uri: 'embeded://assets/other/fonts/font.ttf', name: 'font', ext: 'ttf' },
        { type: 'x-risu-asset', uri: 'embeded://assets/other/unknown/what.bin', name: 'what', ext: 'unknown' },
        { type: 'x-risu-asset', uri: 'ccdefault:', name: 'ccdefault-ref', ext: 'png' },
        { type: 'x-risu-asset', uri: 'https://example.invalid/skip.png', name: 'remote-skipped', ext: 'png' },
    ]
    const module = {
        name: '내장 모듈', description: 'charx 안 module.risum', id: '00000000-0000-4000-8000-00000000c0de',
        lorebook: [
            { key: '모듈키', secondkey: '', insertorder: 4, comment: '모듈 로어', content: '모듈 로어 내용 {{char}}', mode: 'normal', alwaysActive: false, selective: false, extentions: { risu_case_sensitive: false }, useRegex: false, bookVersion: 2 },
            { key: '', secondkey: '', insertorder: 1, comment: '모듈 상시', content: '모듈 상시 내용', mode: 'constant', alwaysActive: true, selective: false },
        ],
        regex: [{ comment: '모듈 정규식', in: '모듈', out: 'MODULE', type: 'editoutput', flag: 'g' }],
        trigger: [luaTrigger], assets: [],
    }
    const maxCard = v3Base('최대 🎭 카드', maxAssets, { risuai: risuExt({ customScripts: [], triggerscript: [] }), depth_prompt: { depth: 4, prompt: 'x' }, other_tool: { keep: true, n: 1 } })
    out.push({ group: 'G1', name: 'max.charx', bytes: makeZip([
        { name: 'card.json', data: Buffer.from(JSON.stringify(maxCard, null, 2), 'utf-8'), deflate: true },
        { name: 'module.risum', data: makeRisum(module) },
        { name: 'assets/icon/image/main.png', data: IMAGES.icon },
        { name: 'assets/emotion/image/기쁨.png', data: IMAGES.happy },
        { name: 'assets/emotion/image/슬픔.webp', data: IMAGES.sad },
        { name: 'assets/other/image/Background.PNG', data: IMAGES.bg },
        { name: 'assets/other/image/dup.png', data: IMAGES.small1 },
        { name: 'assets/other/image/dup_2.png', data: IMAGES.small2 },
        { name: 'assets/other/audio/소리 🎵.mp3', data: BLOBS.audio, deflate: true },
        { name: 'assets/other/image/' + LONG + '.png', data: IMAGES.alpha },
        { name: 'assets/other/image/meta.png', data: IMAGES.meta },
        { name: 'assets/background/image/bg.png', data: IMAGES.bg },
        { name: 'assets/user_icon/image/me.webp', data: IMAGES.webpAlpha },
        { name: 'assets/other/fonts/font.ttf', data: BLOBS.font },
        { name: 'assets/other/unknown/what.bin', data: BLOBS.text },
        { name: 'x_meta/meta.json', data: Buffer.from(JSON.stringify({ type: 'PNG' })) },
        { name: 'extra/notes.json', data: Buffer.from('{"ignored":true}') },
    ]) })
    // same .charx bytes under an upper-case name
    out.push({ group: 'G1', name: 'MAX-UPPER.CHARX', bytes: out[out.length - 1].bytes })

    // G1-c: PNG V2 (`chara`): risuai emotions + additionalAssets through chara-ext-asset_ chunks
    const v2 = {
        spec: 'chara_card_v2', spec_version: '2.0',
        data: {
            name: 'PNG 브이투', description: 'V2 PNG 카드 {{char}}', personality: '활발', scenario: '공원', first_mes: '반가워요!', mes_example: '',
            creator_notes: 'v2 메모', system_prompt: '', post_history_instructions: 'v2 PHI', alternate_greetings: ['v2 인사2'], tags: ['v2'], creator: 'golden-gen',
            character_version: 7, // number on purpose: the importer turns it into a string
            character_book: charBook('v2'),
            extensions: { risuai: risuExt({ emotions: [['웃음', '__asset:1'], ['울음', '__asset:2']], additionalAssets: [['bgm', '__asset:3', 'mp3'], ['배경', '__asset:4', 'png']], sdData: undefined }), world: 'kept-ext' },
        },
    }
    out.push({ group: 'G1', name: 'v2-card.png', bytes: makePng(24, 24, circle(24, 24, [0, 0, 0, 255], [255, 255, 255, 255]), [
        ['chara', Buffer.from(JSON.stringify(v2), 'utf-8').toString('base64')],
        ['chara-ext-asset_:1', IMAGES.happy.toString('base64')],
        ['chara-ext-asset_:2', IMAGES.sad.toString('base64')],
        ['chara-ext-asset_:3', BLOBS.audio.toString('base64')],
        ['chara-ext-asset_:4', IMAGES.bg.toString('base64')],
    ]) })

    // G1-d: PNG V3 (`ccv3` wins over `chara`): __asset refs + ccdefault icon
    const v3png = v3Base('PNG 브이쓰리', [
        { type: 'icon', uri: 'ccdefault:', name: 'main', ext: 'png' },
        { type: 'emotion', uri: '__asset:1', name: '기쁨', ext: 'png' },
        { type: 'x-risu-asset', uri: '__asset:2', name: '파랑', ext: 'webp' },
        { type: 'x-risu-asset', uri: '__asset:3', name: '같은이름', ext: 'png' },
        { type: 'x-risu-asset', uri: '__asset:4', name: '같은이름', ext: 'png' },
    ], { risuai: risuExt() })
    out.push({ group: 'G1', name: 'v3-card.PNG', bytes: makePng(20, 30, stripes([30, 30, 200, 255], [240, 240, 255, 255], 5), [
        ['chara', Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: 'ccv3가 이겨야 함', extensions: {} } }), 'utf-8').toString('base64')],
        ['ccv3', Buffer.from(JSON.stringify(v3png), 'utf-8').toString('base64')],
        ['chara-ext-asset_:1', IMAGES.happy.toString('base64')],
        ['chara-ext-asset_:2', IMAGES.sad.toString('base64')],
        ['chara-ext-asset_:3', IMAGES.small1.toString('base64')],
        ['chara-ext-asset_:4', IMAGES.small2.toString('base64')],
    ]) })

    // G1-e: JSON V1 (old Tavern), V2 (no risuai), V3 (data: URI asset)
    out.push({ group: 'G1', name: 'v1.json', bytes: Buffer.from(JSON.stringify({ char_name: '옛날 카드', char_persona: '옛 형식 성격', char_greeting: '옛 인사', world_scenario: '옛 배경', example_dialogue: '<START>\n옛 예시' }), 'utf-8') })
    out.push({ group: 'G1', name: 'v2.json', bytes: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: {
        name: 'JSON 브이투', description: '설명', personality: '', scenario: '', first_mes: '첫 마디', mes_example: '', creator_notes: '', system_prompt: '',
        post_history_instructions: '', alternate_greetings: [], tags: [], creator: '', character_version: '', extensions: { other: 1 } } }), 'utf-8') })
    out.push({ group: 'G1', name: 'v3.json', bytes: Buffer.from(JSON.stringify(v3Base('JSON 브이쓰리', [
        { type: 'emotion', uri: 'data:image/png;base64,' + IMAGES.happy.toString('base64'), name: '데이터URI', ext: 'png' },
    ], { risuai: risuExt() })), 'utf-8') })
    out.push({ group: 'G1', name: 'v2-no-extensions.json', bytes: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: {
        name: '확장 없음', description: 'extensions 필드가 없는 V2', first_mes: '안녕' } }), 'utf-8') })
    return out
}

function modules() {
    const base = {
        name: '골든 모듈 📦', description: '가져오기/내보내기 시험용', id: '11111111-1111-4111-8111-111111111111',
        lorebook: [
            { key: '모듈, module', secondkey: '', insertorder: 3, comment: '모듈 로어', content: '모듈이 넣는 내용', mode: 'normal', alwaysActive: false, selective: false, extentions: { risu_case_sensitive: false }, useRegex: false, bookVersion: 2, id: 'lore-1' },
            { key: '', secondkey: '', insertorder: 1, comment: '폴더', content: '', mode: 'folder', alwaysActive: false, selective: false, id: 'folder-1' },
            { key: '폴더안', secondkey: '', insertorder: 2, comment: '폴더 안 로어', content: '폴더 안 내용', mode: 'normal', alwaysActive: false, selective: false, folder: 'folder-1' },
        ],
        regex: [{ comment: '모듈 출력', in: 'foo', out: 'bar', type: 'editoutput', flag: 'g' }, { comment: '모듈 입력', in: 'hi', out: 'HI', type: 'editinput' }],
        trigger: [vTrigger, luaTrigger], namespace: 'golden-module-ns', lowLevelAccess: false, hideIcon: true,
        customModuleToggle: '=모듈 토글=\ngoldenToggle=켜기', backgroundEmbedding: '<style>.golden{color:red}</style>',
        mcp: { url: 'http://127.0.0.1:1/never' }, // readModule drops it
    }
    const withAssets = { ...base, name: '에셋 모듈 🖼️', id: '22222222-2222-4222-8222-222222222222', assets: [['에셋1', '', 'png'], ['에셋2', '', 'webp'], ['소리', '', 'mp3']] }
    return [
        { group: 'G2', name: 'no-assets.risum', bytes: makeRisum({ ...base, assets: [] }) },
        { group: 'G2', name: 'with-assets.risum', bytes: makeRisum(withAssets, [IMAGES.happy, IMAGES.sad, BLOBS.audio]) },
    ]
}

export const PRESET = {
    name: '골든 프리셋 ⚙️', apiType: 'gpt35', openAIKey: '', mainPrompt: '메인 프롬프트 {{char}}', jailbreak: '탈옥 프롬프트', globalNote: '글로벌 노트',
    temperature: 70, maxContext: 8000, maxResponse: 300, frequencyPenalty: 10, PresensePenalty: 20,
    formatingOrder: ['main', 'description', 'personaPrompt', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote'],
    aiModel: 'reverse_proxy', subModel: 'reverse_proxy', promptPreprocess: false, bias: [['토큰', 3]],
    // export must blank these (downloadPreset): placeholders, not real keys or hosts
    proxyRequestModel: 'custom', customProxyRequestModel: 'golden-model', forceReplaceUrl: 'http://127.0.0.1:1/golden-placeholder', proxyKey: 'golden-placeholder-not-a-key',
    promptTemplate: [
        { type: 'plain', type2: 'main', text: '[메인] {{char}}와 {{user}}의 대화. 변수 mood={{getvar::mood}}', role: 'system' },
        { type: 'description', innerFormat: '[설명]\n{{slot}}' },
        { type: 'persona', innerFormat: '[페르소나]\n{{slot}}' },
        { type: 'lorebook' },
        { type: 'chat', rangeStart: 0, rangeEnd: 'end' },
        { type: 'authornote', innerFormat: '[작가 노트] {{slot}}', defaultText: '기본 작가 노트' },
        { type: 'plain', type2: 'globalNote', text: '[글로벌] {{original}}', role: 'system' },
        { type: 'jailbreak', type2: 'normal', text: '[탈옥] 계산 {{calc::1+2*3}}', role: 'system' },
        { type: 'postEverything' },
    ],
    promptSettings: { assistantPrefill: '', postEndInnerFormat: '', sendChatAsSystem: false, sendName: false, utilOverride: false, customChainOfThought: false, maxThoughtTagDepth: -1 },
    top_p: 0.9, top_k: 40, repetition_penalty: 1.1, min_p: 0.05, top_a: 0, useInstructPrompt: false,
    templateDefaultVariables: 'presetVar=프리셋값', customPromptTemplateToggle: '', reasonEffort: 0, thinkingTokens: 0,
    regex: [{ comment: '프리셋 정규식(요청)', in: '\\[프리셋지움\\]', out: '', type: 'editprocess', flag: 'g' }],
    localStopStrings: ['\n사용자:'], seperateParametersEnabled: false,
}
function presets() {
    return [
        { group: 'G3', name: 'golden.risup', bytes: makePresetFile(PRESET, 'risup') },
        { group: 'G3', name: 'golden-old.risupreset', bytes: makePresetFile({ ...PRESET, name: '옛 형식 프리셋' }, 'risupreset') },
        { group: 'G3', name: 'golden.json', bytes: Buffer.from(JSON.stringify({ ...PRESET, name: 'JSON 프리셋' }, null, 2), 'utf-8') },
    ]
}

// G4/G5: one card built to exercise prompt assembly and display.
const assemblyLua = [
    'function onStart(id)', '  setChatVar(id, "lua_start", (getChatVar(id, "lua_start") or "") .. "S")', 'end',
    'function onInput(id)', '  setChatVar(id, "lua_input", "들어옴")', 'end',
    'function onOutput(id)', '  setChatVar(id, "lua_output", "나감")', 'end',
    'listenEdit("editRequest", function(id, value, meta)',
    '  value[#value + 1] = { role = "system", content = "[Lua editRequest] 메시지 " .. #value .. "개" }',
    '  return value', 'end)',
    'listenEdit("editDisplay", function(id, value, meta)', '  return value .. " ⟨lua 표시⟩"', 'end)',
].join('\n')
export function assemblyCard() {
    const lore = (keys, content, extra = {}) => ({ keys, content, extensions: {}, enabled: true, insertion_order: 10, constant: false, selective: false, use_regex: false, name: content.slice(0, 20), ...extra })
    const card = {
        spec: 'chara_card_v3', spec_version: '3.0',
        data: {
            name: '조립이', nickname: '', description: '{{char}}의 설명. 사용자는 {{user}}. 기분={{getvar::mood}}. 계산={{calc::10/4}}',
            personality: '꼼꼼함', scenario: '시험 무대', first_mes: '첫 인사입니다, {{user}}.', mes_example: '<START>\n{{user}}: 예시 질문\n{{char}}: 예시 대답',
            creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [], group_only_greetings: [], tags: [], creator: 'golden-gen',
            character_version: '1', source: [], creation_date: 1700000000, modification_date: 1700000000, assets: [],
            character_book: {
                name: 'assembly', recursive_scanning: true, scan_depth: 10, token_budget: 4000, extensions: {},
                entries: [
                    lore(['사과'], '[로어:사과] 사과는 빨갛다. 바나나도 함께 있다.', { insertion_order: 50 }),
                    lore(['바나나'], '[로어:바나나] 재귀 검색으로 켜짐', { insertion_order: 49 }),
                    lore(['포도'], '@@probability 0\n[로어:확률0] 나오면 안 됨', { insertion_order: 48 }),
                    lore(['포도'], '@@probability 100\n[로어:확률100] 항상 나옴', { insertion_order: 47 }),
                    lore([], '[로어:상시] 상시 항목 {{char}}', { constant: true, insertion_order: 1 }),
                    lore(['사과'], '@@depth 1\n[로어:깊이1] 대화 깊이 1에 들어감', { insertion_order: 46 }),
                    lore(['사과'], '@@depth 0\n@@role user\n[로어:깊이0 user]', { insertion_order: 45 }),
                    lore(['사과'], '@@position after_desc\n[로어:설명 뒤]', { insertion_order: 44 }),
                    lore(['사과'], '@@position before_desc\n[로어:설명 앞]', { insertion_order: 43 }),
                    lore(['없는키워드'], '[로어:안 켜짐] 나오면 안 됨', { insertion_order: 42 }),
                    lore(['/고양[이]/'], '[로어:정규식 키] 고양이 언급', { use_regex: true, insertion_order: 41 }),
                    lore(['두번째'], '[로어:선택 키] 둘 다 있어야 켜짐', { selective: true, secondary_keys: ['셋째'], insertion_order: 40 }),
                ],
            },
            extensions: { risuai: {
                bias: [], viewScreen: 'none', utilityBot: false, largePortrait: false, lowLevelAccess: false,
                defaultVariables: 'mood=차분\nturn=0',
                customScripts: [
                    { comment: '입력: 귤→오렌지', in: '귤', out: '오렌지', type: 'editinput', flag: 'g' },
                    { comment: '출력: **강조**→<b>', in: '\\*\\*(.+?)\\*\\*', out: '<b>$1</b>', type: 'editoutput', flag: 'g' },
                    { comment: '요청: [OOC] 줄 지우기', in: '\\[OOC\\][^\\n]*', out: '', type: 'editprocess', flag: 'g' },
                    { comment: '표시: 고양이→🐱', in: '고양이', out: '🐱', type: 'editdisplay', flag: 'g' },
                    { comment: '표시: CBS 치환', in: '@@이름@@', out: '{{char}}', type: 'editdisplay', flag: 'g' },
                ],
                triggerscript: [
                    { comment: 'Lua', type: 'manual', conditions: [], effect: [{ type: 'triggerlua', code: assemblyLua }], lowLevelAccess: false },
                ],
            } },
        },
    }
    return Buffer.from(JSON.stringify(card), 'utf-8')
}

export function buildFixtures() {
    const all = [...cards(), ...modules(), ...presets(), { group: 'G4', name: 'assembly.json', bytes: assemblyCard() }]
    return all.map((f) => ({ ...f, sha256: sha(f.bytes), size: f.bytes.length }))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const i = process.argv.indexOf('--out')
    const out = path.resolve(i > 0 ? process.argv[i + 1] : path.join(HERE, 'out'))
    fs.mkdirSync(out, { recursive: true })
    for (const f of buildFixtures()) { fs.writeFileSync(path.join(out, f.name), f.bytes); console.log(f.sha256.slice(0, 16), String(f.size).padStart(7), f.name) }
}
