// Node-side helpers: make snapshots stable and describe exported containers.
// Every rule here is a known source of run-to-run change; nothing else is
// hidden (see test/golden/README.md, "정규화 규칙").
import crypto from 'node:crypto'
import { unzipSync } from 'fflate'
import { rpackDecode } from '../fixtures/gen.mjs'

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const UUID_NODASH = /^[0-9a-f]{32}$/i
// keys holding clock values (ms) written at import time
const TIME_KEYS = new Set(['lastInteraction', 'lastDate', 'createdAt', 'updatedAt', 'date', 'time', 'lastUpdated', 'importedAt', 'lastUsed', 'lastModified'])
export const sha16 = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16)
const NOW_S = Date.now() / 1000
const nearNow = (n) => Math.abs(n - NOW_S) < 30 * 86400 || Math.abs(n / 1000 - NOW_S) < 30 * 86400

/**
 * Lossy WebP is what the app's own export makes of PNG/JPEG assets (imageCompression,
 * on by default: canvas.toDataURL('image/webp', 0.75)). Its bytes depend on the
 * browser's encoder build, so it is described by format and size in pixels only.
 * Everything else (pass-through bytes) is identified by its sha-256.
 */
export function webpInfo(b) {
    b = Buffer.from(b)
    if (b.length < 20 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null
    let o = 12, lossy = false, w = 0, h = 0
    while (o + 8 <= b.length) {
        const cc = b.toString('latin1', o, o + 4), len = b.readUInt32LE(o + 4), d = o + 8
        if (cc === 'VP8X' && d + 10 <= b.length) { w = 1 + b.readUIntLE(d + 4, 3); h = 1 + b.readUIntLE(d + 7, 3) }
        if (cc === 'VP8 ') { lossy = true; if (!w && d + 10 <= b.length) { w = b.readUInt16LE(d + 6) & 0x3fff; h = b.readUInt16LE(d + 8) & 0x3fff } }
        o = d + len + (len & 1)
    }
    return { lossy, w, h }
}
export function fmtBytes(data) {
    const wi = webpInfo(data)
    return wi?.lossy ? `webp-lossy ${wi.w}x${wi.h}` : `sha:${sha16(data)} ${data.length}b`
}

/**
 * - uuid v4 strings -> <uuid:N> numbered by first appearance (keeps "same id in two places")
 * - 'assets/<name>.<ext>' with a resolved entry -> <asset sha:<16 hex> <size>b .<ext>> (content, not name)
 * - clock fields (TIME_KEYS, ms since 2001) -> <time>
 */
export function normalize(value, assetMap = {}) {
    const ids = new Map()
    const idOf = (u) => { const k = u.toLowerCase(); if (!ids.has(k)) ids.set(k, ids.size + 1); return `<uuid:${ids.get(k)}>` }
    const walk = (v, key) => {
        if (typeof v === 'string') {
            if (assetMap[v]) {
                const a = assetMap[v]; const ext = v.split('.').pop()
                if (a.missing) return `<asset missing .${ext}>`
                return a.webp?.lossy ? `<asset webp-lossy ${a.webp.w}x${a.webp.h} .${ext}>` : `<asset sha:${a.sha256.slice(0, 16)} ${a.size}b .${ext}>`
            }
            if (v.startsWith('data:') && v.length > 120) { const b = v.slice(v.indexOf(',') + 1); const d = Buffer.from(b, 'base64'); return `<${v.slice(0, v.indexOf(','))} ${fmtBytes(d)}>` }
            if (UUID_NODASH.test(v) && /id$/i.test(key || '')) return idOf(v)
            return v.replace(UUID, (m) => idOf(m))
        }
        if (typeof v === 'number' && TIME_KEYS.has(key) && v > 978307200000) return '<time>'
        // export stamps modification_date (seconds) with the clock; fixture values are in 2023
        if (typeof v === 'number' && (key === 'modification_date' || key === 'creation_date') && nearNow(v)) return '<now>'
        if (Array.isArray(v)) return v.map((x) => walk(x, key))
        if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k], k); return o }
        return v
    }
    return walk(value, '')
}

/** Paths where a and b differ (a = first import, b = after a round trip). */
export function diffPaths(a, b, base = '', out = []) {
    const short = (v) => { const s = JSON.stringify(v); return s === undefined ? 'undefined' : s.length > 160 ? s.slice(0, 157) + '...' : s }
    if (a === b) return out
    const ta = Array.isArray(a) ? 'array' : a === null ? 'null' : typeof a
    const tb = Array.isArray(b) ? 'array' : b === null ? 'null' : typeof b
    if (ta !== tb || (ta !== 'object' && ta !== 'array')) { out.push(`${base || '<root>'}: ${short(a)} -> ${short(b)}`); return out }
    const keys = ta === 'array' ? [...Array(Math.max(a.length, b.length)).keys()] : [...new Set([...Object.keys(a), ...Object.keys(b)])]
    for (const k of keys) diffPaths(a[k], b[k], ta === 'array' ? `${base}[${k}]` : base ? `${base}.${k}` : String(k), out)
    return out
}

function decodeRisumMain(buf) {
    if (buf[0] !== 111 || buf[1] !== 0) return { error: 'bad magic/version', magic: buf[0], version: buf[1] }
    const len = buf.readUInt32LE(2)
    const main = JSON.parse(rpackDecode(buf.subarray(6, 6 + len)).toString('utf-8'))
    let pos = 6 + len; const assets = []
    while (pos < buf.length) {
        const mark = buf[pos++]; if (mark === 0) break
        const l = buf.readUInt32LE(pos); pos += 4
        const data = rpackDecode(buf.subarray(pos, pos + l)); pos += l
        assets.push(fmtBytes(data))
    }
    return { type: main.type, module: main.module, assets, trailingBytes: buf.length - pos }
}
export function describeRisum(buf) { return decodeRisumMain(Buffer.from(buf)) }

export function describeZip(buf) {
    const files = unzipSync(new Uint8Array(buf))
    // card.json / module.risum / x_meta carry fresh ids and the export clock: decoded and normalized below instead of hashed
    const decoded = (n) => n === 'card.json' || n === 'module.risum' || n.startsWith('x_meta/')
    const entries = Object.keys(files).map((name) => ({ name, bytes: decoded(name) ? 'decoded below' : fmtBytes(Buffer.from(files[name])) }))
    const out = { entries }
    if (files['card.json']) out.card = JSON.parse(Buffer.from(files['card.json']).toString('utf-8'))
    if (files['module.risum']) out.module = decodeRisumMain(Buffer.from(files['module.risum']))
    for (const n of Object.keys(files)) if (n.startsWith('x_meta/')) { out.x_meta ??= {}; out.x_meta[n] = JSON.parse(Buffer.from(files[n]).toString('utf-8')) }
    return out
}

export function readPngChunks(buf) {
    buf = Buffer.from(buf)
    const chunks = []; let pos = 8
    while (pos < buf.length) {
        const len = buf.readUInt32BE(pos); const type = buf.toString('latin1', pos + 4, pos + 8)
        const data = buf.subarray(pos + 8, pos + 8 + len)
        chunks.push({ type, data }); pos += 12 + len
        if (type === 'IEND') break
    }
    return chunks
}
export function describePng(buf) {
    const chunks = readPngChunks(buf)
    const ihdr = chunks.find((c) => c.type === 'IHDR')
    const out = { width: ihdr.data.readUInt32BE(0), height: ihdr.data.readUInt32BE(4), chunkTypes: chunks.map((c) => c.type), text: {} }
    for (const c of chunks.filter((x) => x.type === 'tEXt')) {
        const i = c.data.indexOf(0); const key = c.data.toString('latin1', 0, i); const val = c.data.toString('latin1', i + 1)
        if (key === 'chara' || key === 'ccv3') out.text[key] = JSON.parse(Buffer.from(val, 'base64').toString('utf-8'))
        else if (key.startsWith('chara-ext-asset_')) { const d = Buffer.from(val, 'base64'); out.text[key] = fmtBytes(d) }
        else out.text[key] = val.length > 200 ? val.slice(0, 200) + '...' : val
    }
    return out
}

/**
 * Object keys sorted (arrays keep their order). Used for request bodies only: a Lua
 * editRequest listener round-trips the messages through json.encode, which walks
 * Lua tables with pairs() — key order then changes from run to run. JSON key order
 * carries no meaning for the upstream API.
 */
export function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys)
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]))
    return v
}
