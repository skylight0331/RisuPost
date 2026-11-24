import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createBlobStore, syncBlobs, batches } = require('./blobs.cjs')

const dirs: string[] = []
afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A device's files: assets in a map standing in for the kv table, inlays on disk. */
function device(assets: Record<string, string> = {}, inlays: Record<string, string> = {}) {
    const inlayDir = mkdtempSync(path.join(tmpdir(), 'risupost-blobs-'))
    dirs.push(inlayDir)
    for (const [name, content] of Object.entries(inlays)) writeFileSync(path.join(inlayDir, name), content)
    const kv = new Map(Object.entries(assets).map(([key, value]) => [key, Buffer.from(value)]))
    const store = createBlobStore({
        inlayDir,
        kvGet: (key: string) => kv.get(key) ?? null,
        kvSet: (key: string, value: Buffer) => void kv.set(key, value),
        kvListWithSizes: (prefix: string) => [...kv].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, size: value.length })),
    })
    return { store, kv, inlayDir }
}

describe('file sync', () => {
    it('gives each device the files only the other has', async () => {
        const a = device({ 'assets/one.png': 'one' }, { 'pic1.webp': 'inlay one', 'pic1.meta.json': '{}' })
        const b = device({ 'assets/two.png': 'two' }, { 'pic2.webp': 'inlay two' })

        expect(await syncBlobs(a.store, b.store)).toEqual({ pulled: 2, pushed: 3 })
        expect(a.kv.get('assets/two.png')!.toString()).toBe('two')
        expect(b.kv.get('assets/one.png')!.toString()).toBe('one')
        expect(readFileSync(path.join(a.inlayDir, 'pic2.webp'), 'utf-8')).toBe('inlay two')
        expect(readFileSync(path.join(b.inlayDir, 'pic1.meta.json'), 'utf-8')).toBe('{}')
        expect(await syncBlobs(a.store, b.store)).toEqual({ pulled: 0, pushed: 0 })
    })

    it('never replaces a file a device already has', async () => {
        const a = device({ 'assets/same.png': 'mine' }, { 'pic.webp': 'mine' })
        await a.store.write({ assets: { 'assets/same.png': Buffer.from('theirs') }, inlays: { 'pic.webp': Buffer.from('theirs') } })
        expect(a.kv.get('assets/same.png')!.toString()).toBe('mine')
        expect(readFileSync(path.join(a.inlayDir, 'pic.webp'), 'utf-8')).toBe('mine')
    })

    it('ignores names that could reach outside its own storage', async () => {
        const a = device()
        mkdirSync(path.join(a.inlayDir, '.thumbs'))
        const written = await a.store.write({
            assets: { 'database/database.bin': Buffer.from('x') },
            inlays: { '../escape.txt': Buffer.from('x'), '.thumbs/t.webp': Buffer.from('x'), 'sub/dir.webp': Buffer.from('x') },
        })
        expect(written).toBe(0)
        expect(a.kv.size).toBe(0)
        expect(existsSync(path.join(a.inlayDir, '..', 'escape.txt'))).toBe(false)
        expect((await a.store.read({ inlays: ['../escape.txt'] })).inlays).toEqual({})
    })

    it('reports progress by bytes and continues where a cut-off pass stopped', async () => {
        const a = device({ 'assets/a.png': 'aaaa', 'assets/b.png': 'bb' }, { 'pic.webp': '123456' })
        const b = device()
        const realRead = a.store.read
        let reads = 0
        // The connection drops after the first batch arrived.
        a.store.read = async (names: any) => {
            if (reads++ === 1) throw new TypeError('fetch failed')
            return realRead(names)
        }
        await expect(syncBlobs(b.store, a.store)).rejects.toThrow('fetch failed')
        expect(b.kv.size).toBe(2)

        a.store.read = realRead
        const seen: any[] = []
        expect(await syncBlobs(b.store, a.store, (p: any) => seen.push(p))).toEqual({ pulled: 1, pushed: 0 })
        // Only the inlay was still missing.
        expect(seen[0]).toEqual({ bytes: 0, totalBytes: 6, files: 0, totalFiles: 1 })
        expect(seen.at(-1)).toEqual({ bytes: 6, totalBytes: 6, files: 1, totalFiles: 1 })
        expect(readFileSync(path.join(b.inlayDir, 'pic.webp'), 'utf-8')).toBe('123456')
    })

    it('leaves no partial inlay file behind', async () => {
        const a = device()
        await a.store.write({ inlays: { 'pic.webp': Buffer.from('data') } })
        expect((await a.store.list()).inlays).toEqual([['pic.webp', 4]])
    })

    it('keeps each request within the size and count limits', () => {
        const big = 20 * 1024 * 1024
        expect(batches([['a', big], ['b', big], ['c', 1]])).toEqual([['a'], ['b', 'c']])
        expect(batches(Array.from({ length: 130 }, (_, i) => [`n${i}`, 1])).map((b: string[]) => b.length)).toEqual([64, 64, 2])
    })
})
