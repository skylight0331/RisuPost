import { describe, expect, it } from 'vitest'
import crc32 from 'crc/crc32'
import { Buffer } from 'buffer'
import { gzipSync, zlibSync } from 'fflate'
import { pngCopy } from './artPng'
import {
    eraseAlphaNotes,
    alphaNotes,
    noteTags,
    pngTextNotes,
    promptNotes,
    selectedStyleIds,
    styleCandidate
} from './artMetadata'
import { readTagFile, styleImage, tagFile, tagPresets } from './artTags'

const enc = (s: string) => new TextEncoder().encode(s)
function bytes(...rows: Uint8Array[]) {
    const result = new Uint8Array(rows.reduce((n, row) => n + row.length, 0))
    let start = 0
    for (const row of rows) {
        result.set(row, start)
        start += row.length
    }
    return result
}
function size(n: number) {
    const result = new Uint8Array(4)
    new DataView(result.buffer).setUint32(0, n)
    return result
}
// A text-only fixture. Decoding and image validation have a separate path.
const chunk = (name: string, body: Uint8Array) => bytes(size(body.length), enc(name), body, size(0))
const png = (...fields: Uint8Array[]) =>
    bytes(
        Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', new Uint8Array(13)),
        ...fields,
        chunk('IEND', new Uint8Array(0))
    )
const meta = {
    Comment: JSON.stringify({
        prompt: 'legacy',
        uc: 'legacy excluded',
        seed: 0,
        v4_prompt: {
            caption: {
                base_caption: 'watercolor, harbor',
                char_captions: [{ char_caption: 'red hair' }, { char_caption: 'dark hair' }]
            }
        },
        v4_negative_prompt: {
            caption: { base_caption: 'logo', char_captions: [{ char_caption: 'pigtails' }, { char_caption: 'scar' }] }
        },
        url: 'https://invalid.local',
        secret: 'DO NOT READ'
    }),
    Source: 'not a provider',
    Software: 'NovelAI',
    Description: 'old'
}
const result = {
    prompt: 'watercolor, harbor',
    negative: 'logo',
    seed: 0,
    people: [
        { prompt: 'red hair', negative: 'pigtails' },
        { prompt: 'dark hair', negative: 'scar' }
    ]
}
function rgba(body: Uint8Array) {
    const pixels = new Uint8ClampedArray(73 * 89 * 4).fill(254)
    for (let i = 0; i < body.length * 8; i++) {
        const offset = (i % 89) * 73 + Math.floor(i / 89)
        pixels[offset * 4 + 3] += (body[Math.floor(i / 8)] >> (7 - (i % 8))) & 1
    }
    return pixels
}
describe('gallery PNG copies', () => {
    const original = png(
        chunk('tEXt', enc('Description\0private original prompt')),
        chunk('iTXt', enc('AssetMaid\0\0\0\0\0private record')),
        chunk('iTXt', enc('Comment\0\0\0\0\0' + meta.Comment)),
        chunk('eXIf', enc('private EXIF')),
        chunk('IDAT', new Uint8Array([1, 2, 3]))
    )
    new DataView(original.buffer).setUint32(16, 600)
    new DataView(original.buffer).setUint32(20, 800)
    it('keeps original bytes intact and omits text, camera info and trailing content by default', async () => {
        const unchanged = original.slice()
        const copy = pngCopy(bytes(original, enc('private trailer')))
        expect(copy.type).toBe('image/png')
        const buffer = new Uint8Array(await copy.arrayBuffer())
        expect(pngTextNotes(buffer)).toBeUndefined()
        expect(new TextDecoder().decode(buffer)).not.toMatch(/private|DO NOT READ|Software|AssetMaid|Comment/)
        expect(original).toEqual(unchanged)
    })
    it('returns exactly selected tags and renumbered positions without source records or hidden properties', async () => {
        const notes = {
            prompt: '종이 질감, 유화',
            negative: 'logo',
            seed: 0,
            people: [{ prompt: 'blue jacket', negative: 'yellow', name: 'private' }],
            positions: [{ number: 1, center: { x: 0.45, y: 0.63, secret: 'private' } }],
            referenceLog: ['private']
        }
        const file = pngCopy(original, notes)
        const buffer = new Uint8Array(await file.arrayBuffer())
        expect(pngTextNotes(buffer)).toEqual({
            prompt: notes.prompt,
            negative: 'logo',
            seed: 0,
            frame: 'portrait',
            people: [{ prompt: 'blue jacket', negative: 'yellow' }],
            positions: [{ number: 1, center: { x: 0.45, y: 0.63 } }]
        })
        const text = new TextDecoder().decode(buffer)
        expect(text).toContain('Software\0RisuPost')
        expect(text).not.toMatch(/private|DO NOT READ|referenceLog|AssetMaid/)
        expect(
            pngTextNotes(
                new Uint8Array(await pngCopy(original, { prompt: 'paper', negative: '', people: [] }).arrayBuffer())
            )
        ).toEqual({
            prompt: 'paper',
            negative: '',
            people: [],
            frame: 'portrait'
        })
    })
    it('clears both alpha formats even for broken payload sizes and leaves ordinary transparency alone', () => {
        const ordinary = rgba(enc('no notes'))
        const unchanged = ordinary.slice()
        expect(eraseAlphaNotes(ordinary, 73, 89)).toBe(false)
        expect(ordinary).toEqual(unchanged)
        for (const type of ['stealth_pnginfo', 'stealth_pngcomp']) {
            const raw = enc(JSON.stringify(meta))
            const payload = type === 'stealth_pngcomp' ? gzipSync(raw) : raw
            for (const bits of [payload.length * 8, 0xffffffff]) {
                const pixels = rgba(bytes(enc(type), size(bits), payload))
                pixels[pixels.length - 1] = 0
                if (bits !== 0xffffffff) expect(alphaNotes(pixels, 73, 89)).toEqual(result)
                expect(eraseAlphaNotes(pixels, 73, 89)).toBe(true)
                expect(alphaNotes(pixels, 73, 89)).toBeUndefined()
                expect(
                    pixels.every((n, i) => (i === pixels.length - 1 ? n === 0 : i % 4 === 3 ? n === 255 : n === 254))
                ).toBe(true)
            }
        }
    })
    it('rejects empty selections, oversized comments and truncated or forged PNG chunks', () => {
        expect(() => pngCopy(original, { prompt: ' ', negative: '', people: [] })).toThrow('empty')
        expect(() => pngCopy(original, { prompt: '빨간색'.repeat(24000), negative: '', people: [] })).toThrow('limit')
        for (const file of [
            new Uint8Array(),
            png(),
            original.slice(0, -1),
            bytes(original.subarray(0, 33), size(0xffffffff), enc('tEXt'), size(0))
        ])
            expect(() => pngCopy(file)).toThrow('png')
    })
})

describe('image prompt import', () => {
    it('reads only prompt fields from old and caption-based PNG metadata', () => {
        expect(promptNotes(meta)).toEqual(result)
        expect(promptNotes({ userComment: { prompt: 'rain', negative_prompt: 'snow', seed: -1 } })).toEqual({
            prompt: 'rain',
            negative: 'snow',
            people: []
        })
        expect(promptNotes({ comment: 'broken', Description: 'ok' })).toEqual({
            prompt: 'ok',
            negative: '',
            people: []
        })
        expect(promptNotes({ secret: 'do not expose', comment: 'not a note' })).toBeUndefined()
        expect(
            promptNotes({ comment: { v4_prompt: { caption: { char_captions: [null, { char_caption: 'scarf' }] } } } })
                ?.people
        ).toEqual([{ prompt: 'scarf', negative: '' }])
    })
    it('reads the Asset Maid generation envelope without merging other providers or hidden snapshot fields', () => {
        const record = {
            snapshot: { url: 'private', actors: [{ name: 'private actor' }], secret: 'NEVER' },
            request: {
                provider: 'novelai',
                positive: 'ink, fog',
                negative: 'neon',
                seed: '0',
                requestedSize: { width: 1248, height: 832 },
                characters: [
                    {
                        actorSlot: 'slot_a',
                        prompt: 'dark hair',
                        negativePrompt: 'scarf',
                        centerX: 0.275,
                        centerY: 0.45
                    },
                    { actorId: 'actor_2', prompt: 'hat', negativePrompt: '', centerX: 0, centerY: 0 },
                    { centerX: Infinity, centerY: -1 }
                ]
            }
        }
        const v1 = { schema: 'asset-maid.generation', version: 1, record }
        const expected = {
            assetMaid: true,
            prompt: 'ink, fog',
            negative: 'neon',
            seed: 0,
            frame: 'landscape',
            people: [
                { prompt: 'dark hair', negative: 'scarf' },
                { prompt: 'hat', negative: '' }
            ],
            positions: [{ number: 1, center: { x: 0.28, y: 0.45 } }]
        }
        expect(promptNotes({ AssetMaid: v1, ...meta })).toEqual(expected)
        expect(promptNotes({ assetmaid: { ...v1, version: 2 }, ...meta })).toEqual(result)
        expect(promptNotes({ assetmaid: { ...v1, schema: 'asset-maid.portable' } })).toBeUndefined()
        expect(promptNotes({ assetmaid: { ...v1, record: { request: { positive: 'bad' } } } })).toBeUndefined()
        for (const kind of ['iTXt', 'zTXt', 'tEXt']) {
            const data = enc(JSON.stringify(v1))
            const body = bytes(
                enc('AssetMaid\0'),
                kind === 'iTXt'
                    ? bytes(enc('\0\0\0\0'), data)
                    : kind === 'zTXt'
                      ? bytes(enc('\0'), zlibSync(data))
                      : data
            )
            const payload = bytes(enc(kind), body)
            const row = bytes(size(body.length), payload, size(crc32(Buffer.from(payload))))
            expect(pngTextNotes(png(row))).toEqual(expected)
            row[row.length - 1] ^= 0xff
            expect(pngTextNotes(png(row))).toBeUndefined()
        }
    })
    it('only suggests explicit positions and valid seeds from a NovelAI prompt', () => {
        const captions = [
            { centers: [{ x: 0, y: 0 }] },
            { centers: [{ x: 0.25, y: 0.61 }] },
            { center_x: '1', center_y: 0 }
        ]
        const input = (enabled: boolean) =>
            promptNotes({
                Comment: {
                    prompt: 'room',
                    width: 832,
                    height: 1248,
                    seed: '99999999999',
                    v4_prompt: { use_coords: enabled, caption: { char_captions: captions } }
                }
            })
        expect(input(true)).toEqual({
            prompt: 'room',
            negative: '',
            people: [],
            frame: 'portrait',
            positions: [{ number: 2, center: { x: 0.25, y: 0.61 } }]
        })
        expect(input(false)?.positions).toBeUndefined()
    })
    it('handles standard, international and compressed text chunks without re-decoding pixels', () => {
        for (const row of [
            chunk('tEXt', bytes(enc('Comment\0'), enc(meta.Comment))),
            chunk('zTXt', bytes(enc('Comment\0\0'), zlibSync(enc(meta.Comment)))),
            chunk('iTXt', bytes(enc('Comment\0\0\0ko\0설명\0'), enc(meta.Comment))),
            chunk('iTXt', bytes(enc('Comment\0\x01\0\0\0'), zlibSync(enc(meta.Comment))))
        ]) {
            const data = png(chunk('tEXt', enc('Description\0old')), row)
            expect(pngTextNotes(bytes(size(0), data).subarray(4))).toEqual(result)
        }
    })
    it('bounds invalid lengths and rejects compressed or malformed surplus', () => {
        for (const invalid of [
            new Uint8Array(3),
            png(),
            png(chunk('iTXt', enc('Prompt\0\xff\x01'))),
            png(chunk('zTXt', bytes(enc('Prompt\0\0'), zlibSync(new Uint8Array(300000).fill(65))))),
            png(chunk('tEXt', enc('Description\0a'))).slice(0, -19)
        ]) {
            expect(pngTextNotes(invalid)).toBeUndefined()
        }
        const bad = png(chunk('zTXt', enc('Comment\0\0bad')), chunk('tEXt', enc('Prompt\0good')))
        expect(pngTextNotes(bad)?.prompt).toBe('good')
    })
    it('reads the public column-major alpha format, with and without gzip', () => {
        const raw = enc(JSON.stringify(meta))
        for (const compressed of [true, false]) {
            const content = compressed ? gzipSync(raw) : raw
            const head = enc(compressed ? 'stealth_pngcomp' : 'stealth_pnginfo')
            expect(alphaNotes(rgba(bytes(head, size(content.length * 8), content)), 73, 89)).toEqual(result)
            expect(alphaNotes(rgba(bytes(head, size(0xfffffff8), content)), 73, 89)).toBeUndefined()
            expect(alphaNotes(rgba(bytes(head, size(11), content)), 73, 89)).toBeUndefined()
        }
        expect(alphaNotes(rgba(enc('no notes')), 73, 89)).toBeUndefined()
        expect(alphaNotes(rgba(enc('no notes')), 89, 70)).toBeUndefined()
    })
    it('suggests style groups without separating weighted terms and ignores model-created tags', () => {
        const tags = noteTags(
            '1.4::artist:abc, ink drawing::, (small, round), evening, watercolor, {{inlay::NA}}, {{user}}, https://example.org, <dm-memo>, {sails}'
        )
        expect(tags).toEqual(['1.4::artist:abc, ink drawing::', '(small, round)', 'evening', 'watercolor', '{sails}'])
        expect(tags.filter(styleCandidate)).toEqual([tags[0], 'watercolor'])
        expect(styleCandidate('artist:ya')).toBe(true)
        expect(styleCandidate('by someone')).toBe(true)
        expect(styleCandidate('sketchbook')).toBe(false)
        expect(selectedStyleIds('{"ids":[3,8,3,1.2,-1,0,1,"2",true],"newTags":"ignore"}', 4)).toEqual([2, 0])
        expect(selectedStyleIds('malformed', 4)).toEqual([])
    })
    it('keeps covers in the library and out of shared files and unrequested image calls', () => {
        const cover = '{{inlay::4062ec92-bbef-43dd-975f-8a77694b2d4c}}'
        const row = { name: 'Water', tags: 'watercolor', cover }
        const req = { name: row.name, ref: cover, strength: 0.9 }
        expect(tagPresets([row])).toEqual([row])
        expect(tagFile([row])).not.toContain(cover)
        expect(
            readTagFile(JSON.stringify({ format: 'risupost-art-tags', version: 1, presets: [row] }))[0]
        ).not.toHaveProperty('cover')
        expect(styleImage([row], row.tags)).toBeUndefined()
        expect(styleImage([row], row.tags, req)).toMatchObject({ ref: cover, strength: 0.9, type: 'style' })
        expect(styleImage([row], 'pencil', req)).toBeUndefined()
        expect(styleImage([{ ...row, cover: undefined }], row.tags, req)).toBeUndefined()
        expect(styleImage([row], row.tags, { ...req, strength: 9 })).toBeUndefined()
    })
})
