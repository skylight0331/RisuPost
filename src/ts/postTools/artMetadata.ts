import { Gunzip, Unzlib } from 'fflate'
import crc32 from 'crc/crc32'
import { Buffer } from 'buffer'
import { safeCenter, type ArtCenter } from './artForms'

/** Read only text chosen by the user. A file never contributes a URL, a
 * reference asset, a model name, a generation job or automatic settings.
 * Format reference: https://github.com/NovelAI/novelai-image-metadata */
export type ArtNotes = {
    prompt: string
    negative: string
    people: { prompt: string; negative: string }[]
    seed?: number
    assetMaid?: true
    positions?: { number: number; center: ArtCenter }[]
    frame?: 'portrait' | 'landscape' | 'square'
}
const maxText = 256 * 1024
const maxFile = 32 * 1024 * 1024
const text = new TextDecoder()
const decoder = (bytes: Uint8Array) => text.decode(bytes)
const signature = [137, 80, 78, 71, 13, 10, 26, 10]
const keys = new Set(['description', 'comment', 'usercomment', 'prompt', 'assetmaid'])
const field = (input: unknown) => (typeof input === 'string' ? input.trim().slice(0, 32000) : '')
const plain = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const documentFor = (v: unknown) => {
    if (typeof v !== 'string') return plain(v)
    if (v.length > maxText) return {}
    try {
        return plain(JSON.parse(v))
    } catch {
        return {}
    }
}
// RisuPost edition of Asset Maid 0.9.94.1: read only its published PNG
// envelope and request fields. Ignore snapshots, connection info and paths.
function readLayout(notes: ArtNotes, rows: unknown[], seed: unknown, size: Record<string, unknown>) {
    const value = typeof seed === 'string' && /^\d{1,10}$/.test(seed) ? Number(seed) : seed
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff)
        notes.seed = value
    const w = size.width,
        h = size.height
    if (
        typeof w === 'number' &&
        typeof h === 'number' &&
        [w, h].every((n) => Number.isSafeInteger(n) && n >= 1 && n <= 65536)
    )
        notes.frame = w === h ? 'square' : w > h ? 'landscape' : 'portrait'
    for (const [i, raw] of rows.slice(0, 22).entries()) {
        const data = plain(raw)
        const at = plain(Array.isArray(data.centers) ? data.centers[0] : undefined)
        const x = at.x ?? data.centerX ?? data.center_x
        const y = at.y ?? data.centerY ?? data.center_y
        if (x === 0 && y === 0) continue
        const center = safeCenter({ x, y })
        if (center) (notes.positions ??= []).push({ number: i + 1, center })
    }
    return notes.prompt || notes.negative || notes.people.length || notes.positions?.length ? notes : undefined
}
function maidNotes(data: unknown): ArtNotes | undefined {
    const file = documentFor(data)
    if (file.schema !== 'asset-maid.generation' || file.version !== 1) return
    const req = plain(plain(file.record).request)
    if (typeof req.positive !== 'string' || !Array.isArray(req.characters)) return
    const people = req.characters
        .slice(0, 22)
        .map((raw) => ({
            prompt: field(plain(raw).prompt),
            negative: field(plain(raw).negativePrompt)
        }))
        .filter((p) => p.prompt || p.negative)
    const notes: ArtNotes = { assetMaid: true, prompt: field(req.positive), negative: field(req.negative), people }
    return readLayout(notes, req.characters, req.seed, plain(req.requestedSize))
}
export function promptNotes(fields: unknown): ArtNotes | undefined {
    const data = new Map(Object.entries(plain(fields)).map(([key, value]) => [key.toLowerCase(), value]))
    const fromFile = maidNotes(data.get('assetmaid'))
    if (fromFile) return fromFile
    const comment = documentFor(data.get('comment') ?? data.get('usercomment'))
    const prompt = plain(plain(comment.v4_prompt).caption)
    const negative = plain(plain(comment.v4_negative_prompt).caption)
    const chars = (c: Record<string, unknown>) =>
        Array.isArray(c.char_captions) ? c.char_captions.slice(0, 22).map((row) => field(plain(row).char_caption)) : []
    const exclude = chars(negative)
    const notes: ArtNotes = {
        prompt:
            field(prompt.base_caption) ||
            field(comment.prompt) ||
            field(data.get('description')) ||
            field(data.get('prompt')),
        negative: field(negative.base_caption) || field(comment.uc) || field(comment.negative_prompt),
        people: chars(prompt)
            .map((s, i) => ({ prompt: s, negative: exclude[i] ?? '' }))
            .filter((p) => p.prompt || p.negative)
    }
    const coords = plain(comment.v4_prompt).use_coords
    const rows =
        (coords === true || coords === 1 || coords === 'true') && Array.isArray(prompt.char_captions)
            ? prompt.char_captions
            : []
    return readLayout(notes, rows, comment.seed, comment)
}

function expand(compressed: Uint8Array, gzip = false) {
    if (!compressed.length || compressed.length > maxText) throw Error('Invalid metadata length')
    const result = new Uint8Array(maxText)
    let total = 0
    const Stream = gzip ? Gunzip : Unzlib
    const stream = new Stream((block) => {
        if (total + block.length > result.length) throw Error('Metadata too large')
        result.set(block, total)
        total += block.length
    })
    for (let i = 0; i < compressed.length; i += 512)
        stream.push(compressed.subarray(i, i + 512), i + 512 >= compressed.length)
    return result.subarray(0, total)
}
function afterZero(data: Uint8Array, pos: number) {
    const end = data.indexOf(0, pos)
    if (end < pos) throw Error('Truncated text header')
    return end + 1
}
function pngView(bytes: Uint8Array) {
    if (
        bytes.length < 33 ||
        bytes.length > maxFile ||
        !signature.every((n, i) => n === bytes[i]) ||
        decoder(bytes.subarray(12, 16)) !== 'IHDR'
    )
        return
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
export function pngTextNotes(bytes: Uint8Array) {
    const view = pngView(bytes)
    if (!view) return
    const data: Record<string, string> = Object.create(null)
    let left = maxText,
        attempts = 0,
        offset = 8
    for (let chunks = 0; chunks < 8192 && offset + 12 <= bytes.length; chunks++) {
        const size = view.getUint32(offset)
        const kind = decoder(bytes.subarray(offset + 4, offset + 8))
        const start = offset + 8
        offset += 12 + size
        if (offset > bytes.length || kind === 'IEND') break
        if (!['tEXt', 'zTXt', 'iTXt'].includes(kind) || !size || size > maxText) continue
        const chunk = bytes.subarray(start, start + size)
        const end = chunk.subarray(0, 80).indexOf(0)
        if (end < 1) continue
        const key = decoder(chunk.subarray(0, end)).toLowerCase()
        if (!keys.has(key) || data[key]) continue
        if (++attempts > 12) break
        if (
            key === 'assetmaid' &&
            crc32(Buffer.from(bytes.buffer, bytes.byteOffset + start - 4, size + 4)) !== view.getUint32(start + size)
        )
            continue
        try {
            let p = end + 1,
                compressed = false
            if (kind === 'zTXt') {
                if (chunk[p++] !== 0) continue
                compressed = true
            } else if (kind === 'iTXt') {
                const flag = chunk[p++]
                if (flag > 1 || chunk[p++] !== 0) continue
                compressed = flag === 1
                p = afterZero(chunk, afterZero(chunk, p))
            }
            const part = compressed ? expand(chunk.subarray(p)) : chunk.subarray(p)
            if (part.length > left || (key === 'assetmaid' && part.length > 128 * 1024)) continue
            left -= part.length
            data[key] = decoder(part)
        } catch {
            /* Other text chunks can still be useful. */
        }
    }
    return promptNotes(data)
}

/** The first 19 bytes are a fixed header. Stop scanning as soon as the
 * signature differs and never allocate using an untrusted payload size. */
function alphaReader(rgba: Uint8ClampedArray, width: number, height: number) {
    const capacity = Math.floor((width * height) / 8)
    if (
        !Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        width < 1 ||
        height < 1 ||
        capacity < 19 ||
        width * height * 4 !== rgba.length
    )
        return
    let cursor = 0
    function next() {
        let n = 0
        for (let i = 0; i < 8; i++, cursor++) {
            const pixel = (cursor % height) * width + Math.floor(cursor / height)
            n = n * 2 + (rgba[pixel * 4 + 3] & 1)
        }
        return n
    }
    const name = decoder(Uint8Array.from({ length: 15 }, next))
    if (name !== 'stealth_pngcomp' && name !== 'stealth_pnginfo') return
    return { next, name, capacity }
}

/** Only clear the carrier bit when the image has the exact known header.
 * Clearing the entire carrier also covers truncated or malformed payloads.
 * Preserve fully transparent pixels and restore near-opaque ink to 255. */
export function eraseAlphaNotes(rgba: Uint8ClampedArray, width: number, height: number) {
    if (!alphaReader(rgba, width, height)) return false
    for (let i = 3; i < rgba.length; i += 4) {
        rgba[i] = rgba[i] < 2 ? 0 : rgba[i] | 1
    }
    return true
}

export function alphaNotes(rgba: Uint8ClampedArray, width: number, height: number) {
    const reader = alphaReader(rgba, width, height)
    if (!reader) return
    const { next, name, capacity } = reader
    const bits = ((next() * 256 + next()) * 256 + next()) * 256 + next()
    const size = bits / 8
    if (size < 1 || size > maxText || !Number.isInteger(size) || size + 19 > capacity) return
    const body = Uint8Array.from({ length: size }, next)
    try {
        return promptNotes(documentFor(decoder(name === 'stealth_pngcomp' ? expand(body, true) : body)))
    } catch {
        return
    }
}
export async function readArtNotes(file: Blob, signal: AbortSignal) {
    if (!file.size || file.size > maxFile) return
    const bytes = new Uint8Array(await file.arrayBuffer())
    signal.throwIfAborted()
    const view = pngView(bytes)
    if (!view) return
    const regular = pngTextNotes(bytes)
    if (regular) return regular
    const w = view.getUint32(16),
        h = view.getUint32(20)
    if (!w || !h || w * h > 16000000 || Math.max(w, h) > 16384 || ![3, 4, 6].includes(bytes[25])) return
    const source = await createImageBitmap(file)
    try {
        signal.throwIfAborted()
        if (source.width !== w || source.height !== h) return
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        try {
            const ctx = canvas.getContext('2d', { willReadFrequently: true })
            if (!ctx) return
            ctx.drawImage(source, 0, 0)
            return alphaNotes(ctx.getImageData(0, 0, w, h).data, w, h)
        } finally {
            canvas.width = canvas.height = 0
        }
    } finally {
        source.close()
    }
}

/** Preserve nested tag groups and numeric weights. Never let a metadata
 * string expand a Risu variable, special model token or embedded command. */
export function noteTags(note: string) {
    const list: string[] = []
    let start = 0,
        depth = 0,
        weighted = false
    const s = field(note)
    for (let i = 0; i <= s.length && list.length < 512; i++) {
        if (s[i] === '\\') {
            i++
            continue
        }
        if (s[i] === ':' && s[i + 1] === ':') {
            if (weighted || /-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s.slice(Math.max(start, i - 10), i))) weighted = !weighted
            i++
            continue
        }
        if ('([{'.includes(s[i])) depth++
        else if (')]}'.includes(s[i])) depth = Math.max(0, depth - 1)
        if (i === s.length || s[i] === '\n' || (s[i] === ',' && !depth && !weighted)) {
            const tag = s.slice(start, i).trim()
            if (
                tag &&
                tag.length <= 1600 &&
                !/(?:\{\{(?:[^{}]*?::|user\b|char\b|persona\b|bot\b|#)|<\||\|>|<\/?[a-z]|https?:\/\/|data:image|^\s*(system|assistant|tool)\s*:)/i.test(
                    tag
                )
            )
                list.push(tag)
            start = i + 1
            depth = 0
            weighted = false
        }
    }
    return list
}
export function styleCandidate(tag: string) {
    return /(?:^|[^\p{L}])(?:artist\s*:|by\s+(?=\p{L})|(?:(?:art|drawing|painting)[_ ]style|watercolou?r|oil painting|illustration|graphite|pastel|gouache|pencil|lineart|linework|cel shading|flat colo[u]?rs?|ink drawing|pixel art|monochrome|traditional media|sketch|수채화|유화|펜화|그림체|화풍)(?=$|[^\p{L}]))/iu.test(
        tag
    )
}
export function selectedStyleIds(output: string, total: number) {
    const payload = documentFor(
        output
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```\s*$/, '')
    )
    if (!Array.isArray(payload.ids)) return []
    return [...new Set(payload.ids.filter((n) => Number.isInteger(n) && n > 0 && n <= total).map((n) => n - 1))]
}
