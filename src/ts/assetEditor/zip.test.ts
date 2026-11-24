import { describe, expect, it } from 'vitest'
import { Blob as NodeBlob } from 'node:buffer'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { buildAssetZip, importAssetZip, ZIP_MANIFEST } from './zip'
import type { Tuple } from './listOps'

function bytes(n: number, seed: number) {
    const b = new Uint8Array(n)
    for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 255
    return b
}

async function blobBytes(b: Blob) {
    return new Uint8Array(await b.arrayBuffer())
}

describe('asset zip', () => {
    const files = new Map<string, Uint8Array>([
        ['assets/a.png', bytes(1000, 1)],
        ['assets/b.webp', bytes(20000, 2)],
        ['assets/c.mp3', bytes(10, 3)],
    ])
    const items: Tuple[] = [
        ['웃음 1', 'assets/a.png', 'png'],
        ['smile.png', 'assets/a.png', 'png'],
        ['smile', 'assets/b.webp', 'webp'],
        ['Smile', 'assets/c.mp3', 'mp3'],
        ['gone', 'assets/missing.png', 'png'],
    ]

    it('exports entries with unique file names, the manifest first, and reports unreadable files', async () => {
        const { blob, failed } = await buildAssetZip(items, async (p) => files.get(p) ?? null)
        expect(failed).toEqual(['gone'])
        const out = unzipSync(await blobBytes(blob))
        const names = Object.keys(out)
        expect(names[0]).toBe(ZIP_MANIFEST)
        expect(names.slice(1)).toEqual(['웃음 1.png', 'smile.png', 'smile.webp', 'Smile.mp3'])
        expect(out['smile.webp']).toEqual(files.get('assets/b.webp'))
    })

    it('round-trips names and bytes through import', async () => {
        const { blob } = await buildAssetZip(items.slice(0, 4), async (p) => files.get(p) ?? null)
        const store = new Map<string, Uint8Array>()
        let n = 0
        const res = await importAssetZip(new NodeBlob([await blobBytes(blob)]) as unknown as Blob, async (data, ext) => {
            const key = `assets/new${n++}.${ext}`
            store.set(key, data)
            return key
        })
        expect(res.skipped).toEqual([])
        expect(res.entries.map((e) => [e.name, e.ext])).toEqual([['웃음 1', 'png'], ['smile.png', 'png'], ['smile', 'webp'], ['Smile', 'mp3']])
        for (const [i, e] of res.entries.entries()) {
            expect(store.get(e.path)).toEqual(files.get(items[i][1]))
        }
    })

    it('imports a foreign zip by file name, skipping folders, hidden files and unknown types', async () => {
        const zip = zipSync({
            'pics/happy face.png': bytes(50, 9),
            'pics/': new Uint8Array(0),
            '__MACOSX/pics/._happy face.png': bytes(5, 1),
            '.DS_Store': bytes(5, 1),
            'readme.txt': strToU8('hi'),
            'snd.MP3': bytes(7, 4),
        }, { level: 6 })
        const res = await importAssetZip(new NodeBlob([zip]) as unknown as Blob, async (_d, ext) => `k.${ext}`)
        expect(res.entries.map((e) => e.name)).toEqual(['happy face', 'snd'])
        expect(res.entries[1].ext).toBe('mp3')
        expect(res.skipped).toEqual([{ file: 'readme.txt', reason: 'type' }])
    })
})
