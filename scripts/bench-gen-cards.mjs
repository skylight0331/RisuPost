#!/usr/bin/env node
// Deterministic synthetic character cards and modules for the import/export
// benchmark (scripts/bench-import.mjs). Nothing here comes from a real card.
//
//   node scripts/bench-gen-cards.mjs [--out <dir>] [--sizes 10,100,300] [--risum-mb 50]
//
// Writes:
//   bench-<N>mb.charx   CCv3 zip (stored, like RisuAI's own export): card.json,
//                       a real 64×64 icon PNG and emotion/other assets of
//                       pseudo-random bytes (incompressible, like real images)
//                       totalling about N MB. No asset is over 50 MB.
//   bench-<M>mb.risum   module: magic 111, v0, rpack(JSON) + rpack(asset)…
// Same seed ⇒ same bytes every run (AES-256-CTR keystream of a fixed key).

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'
import { args, REPO, W1 } from './bench-lib.mjs'

const { opt } = args()
const OUT = path.resolve(opt('out', path.join(W1, 'cards')))
const SIZES = opt('sizes', '10,100,300').split(',').map(Number)
const RISUM_MB = Number(opt('risum-mb', '50'))
const require = createRequire(path.join(REPO, 'package.json'))
const fflate = require('fflate')

function stream(seed, n) {
    const key = crypto.createHash('sha256').update(`risupost-bench-${seed}`).digest()
    const c = crypto.createCipheriv('aes-256-ctr', key, Buffer.alloc(16))
    return c.update(Buffer.alloc(n))
}

function crc32(buf) {
    let c, crc = 0xffffffff
    for (let n = 0; n < buf.length; n++) {
        c = (crc ^ buf[n]) & 0xff
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        crc = (crc >>> 8) ^ c
    }
    return (crc ^ 0xffffffff) >>> 0
}
function pngChunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
    return Buffer.concat([len, td, crc])
}
/** A valid w×h RGB PNG with a deterministic gradient. */
export function makePng(w, h, seed = 0) {
    const raw = Buffer.alloc((w * 3 + 1) * h)
    for (let y = 0; y < h; y++) {
        raw[y * (w * 3 + 1)] = 0
        for (let x = 0; x < w; x++) {
            const o = y * (w * 3 + 1) + 1 + x * 3
            raw[o] = (x * 4 + seed) & 255; raw[o + 1] = (y * 4) & 255; raw[o + 2] = (x + y + seed * 7) & 255
        }
    }
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))])
}

const filler = (n, seed) => {
    const words = ['그녀는', '창밖을', '바라보았다', 'the', 'quiet', 'evening', 'light', '바람이', '불었다', 'and', 'nothing', 'moved']
    const r = stream(`text-${seed}`, n)
    return Array.from(r, (b) => words[b % words.length]).join(' ')
}

/** Asset plan for a total size: count × size, each ≤ 8 MB, at least 20 assets. */
function plan(totalMb) {
    const total = totalMb * 1048576
    const count = Math.max(20, Math.ceil(total / (8 * 1048576)))
    return { count, size: Math.floor(total / count) }
}

function cardJson(name, assets) {
    return {
        spec: 'chara_card_v3', spec_version: '3.0',
        data: {
            name, description: filler(400, name + 'd'), personality: filler(80, name + 'p'), scenario: filler(80, name + 's'),
            first_mes: filler(120, name + 'f'), mes_example: '', creator_notes: 'synthetic benchmark card', system_prompt: '', post_history_instructions: '',
            alternate_greetings: [filler(60, name + 'a')], tags: ['bench'], creator: 'bench', character_version: '1', group_only_greetings: [],
            extensions: { risuai: {} },
            character_book: { name: 'bench lore', entries: Array.from({ length: 30 }, (_, i) => ({ keys: [`key${i}`], content: filler(60, `${name}l${i}`), extensions: {}, enabled: true, insertion_order: 100, constant: false, selective: false, secondary_keys: [], name: `entry ${i}`, comment: `entry ${i}`, priority: 0, id: i, case_sensitive: false, use_regex: false })) },
            assets,
        },
    }
}

function writeCharx(totalMb) {
    const { count, size } = plan(totalMb)
    const name = `Bench ${totalMb}MB`
    const files = {}
    const assets = [{ type: 'icon', uri: 'embeded://assets/icon/images/main.png', name: 'main', ext: 'png' }]
    files['assets/icon/images/main.png'] = [makePng(64, 64, totalMb), { level: 0 }]
    for (let i = 0; i < count; i++) {
        const type = i % 2 ? 'x-risu-asset' : 'emotion'
        const dir = type === 'emotion' ? 'emotion' : 'other'
        const p = `assets/${dir}/image/a${String(i).padStart(3, '0')}.png`
        files[p] = [stream(`charx-${totalMb}-${i}`, size), { level: 0 }]
        assets.push({ type, uri: `embeded://${p}`, name: `a${i}`, ext: 'png' })
    }
    files['card.json'] = [Buffer.from(JSON.stringify(cardJson(name, assets))), { level: 6 }]
    const zipped = fflate.zipSync(Object.fromEntries(Object.entries(files).map(([k, [v, o]]) => [k, [new Uint8Array(v.buffer, v.byteOffset, v.byteLength), { ...o, mtime: new Date(Date.UTC(2026, 0, 1)) }]])))
    const out = path.join(OUT, `bench-${totalMb}mb.charx`)
    fs.writeFileSync(out, zipped)
    return { out, bytes: zipped.length, assets: count + 1, assetSize: size }
}

function writeRisum(totalMb) {
    const map = fs.readFileSync(path.join(REPO, 'src/ts/rpack/rpack_map.bin'))
    const enc = (buf) => { const o = Buffer.alloc(buf.length); for (let i = 0; i < buf.length; i++) o[i] = map[buf[i]]; return o }
    const { count, size } = plan(totalMb)
    const module = {
        name: `Bench module ${totalMb}MB`, description: 'synthetic benchmark module', id: `bench-module-${totalMb}`,
        lorebook: Array.from({ length: 50 }, (_, i) => ({ key: `mk${i}`, secondkey: '', insertorder: 100, comment: `m ${i}`, content: filler(50, `m${i}`), mode: 'normal', alwaysActive: false, selective: false })),
        regex: [], trigger: [],
        assets: Array.from({ length: count }, (_, i) => [`ma${i}`, '', 'png']),
    }
    const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
    const main = enc(Buffer.from(JSON.stringify({ module, type: 'risuModule' }, null, 2)))
    const parts = [Buffer.from([111, 0]), u32(main.length), main]
    for (let i = 0; i < count; i++) {
        const a = enc(stream(`risum-${totalMb}-${i}`, size))
        parts.push(Buffer.from([1]), u32(a.length), a)
    }
    parts.push(Buffer.from([0]))
    const out = path.join(OUT, `bench-${totalMb}mb.risum`)
    const buf = Buffer.concat(parts)
    fs.writeFileSync(out, buf)
    return { out, bytes: buf.length, assets: count }
}

fs.mkdirSync(OUT, { recursive: true })
const made = []
for (const s of SIZES) made.push(writeCharx(s))
if (RISUM_MB > 0) made.push(writeRisum(RISUM_MB))
for (const m of made) console.log(`${path.basename(m.out)}: ${(m.bytes / 1048576).toFixed(1)} MB, ${m.assets} assets${m.assetSize ? ` × ${(m.assetSize / 1048576).toFixed(2)} MB` : ''}, sha256 ${crypto.createHash('sha256').update(fs.readFileSync(m.out)).digest('hex').slice(0, 16)}`)
