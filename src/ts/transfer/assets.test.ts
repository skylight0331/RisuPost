import { describe, expect, it, vi } from 'vitest'
import { Unpackr } from 'msgpackr/index-no-eval'
import { AssetTransfer, indexedLookup } from './assets'
import type { Attachment } from './media'
import { digest } from './pocket'
const decoder = new Unpackr({ useRecords: false })
const noop = () => {}
const data = (value: string) => new TextEncoder().encode(value)
const asset = (value: string): Attachment => {
    const buffer = data(value),
        checksum = digest(buffer)
    return {
        id: 'assets/' + checksum + '.webp',
        size: buffer.byteLength,
        inlay: false,
        reuse: false,
        type: 'image',
        ext: 'webp',
        checksum,
        read: vi.fn(async () => buffer)
    }
}
type Entry = { key: string; value: Uint8Array }
function setup(native = true) {
    const saved = new Map<string, Uint8Array>()
    const authFetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 404 }))
    const getItems = vi.fn(async (ids: string[]) => ids.map((key) => ({ key, value: saved.get(key) })).reverse())
    const setItems = vi.fn(async (rows: Entry[]) => {
        for (const row of rows) saved.set(row.key, row.value)
    })
    const service = new AssetTransfer(
        { authFetch, getItems, setItems } as unknown as ConstructorParameters<typeof AssetTransfer>[0],
        native
    )
    return { service, saved, getItems, setItems, authFetch }
}
describe('bulk attachments', () => {
    it('checks by name, skips known images and verifies the bytes in groups', async () => {
        const { service, saved, getItems, setItems, authFetch } = setup()
        const items = Array.from({ length: 130 }, (_, i) => asset('그림 ' + i))
        items[0].reuse = true
        saved.set(items[0].id, data('그림 0'))
        const sizes: number[] = []
        authFetch.mockImplementation(async (path, init) => {
            expect(path).toBe('/api/db/transfer-assets')
            const rows = decoder.decode(init.body as Uint8Array) as [string, Uint8Array | null][]
            sizes.push(rows.length)
            const hashes = rows.map(([id, bytes]) => {
                if (bytes) saved.set(id, bytes)
                const stored = saved.get(id)
                return stored ? digest(stored) : null
            })
            return Response.json({ hashes })
        })
        const ids = await service.inspect(items, new AbortController().signal)
        expect(ids).toEqual(new Map([[items[0].id, items[0].checksum]]))
        const done: number[] = []
        await service.write(items, noop, (n) => done.push(n))
        expect(sizes).toEqual([128, 2, 128, 2])
        expect(done).toEqual([128, 2])
        expect(saved.size).toBe(130)
        expect(items[0].read).not.toHaveBeenCalled()
        expect(getItems).not.toHaveBeenCalled()
        expect(setItems).not.toHaveBeenCalled()
    })
    it.each([404, 405, 413])('verifies writes through the compatibility path (%i)', async (status) => {
        const { service, authFetch, saved } = setup()
        authFetch.mockResolvedValue(new Response(null, { status }))
        const items = [asset('밤'), asset('아침')]
        await service.write(items, noop, noop)
        expect(saved.get(items[0].id)).toEqual(data('밤'))
        expect(saved.get(items[1].id)).toEqual(data('아침'))
        const ids = await service.inspect(items, new AbortController().signal)
        expect(ids.get(items[1].id)).toBe(items[1].checksum)
        expect(authFetch).toHaveBeenCalledTimes(status === 413 ? 2 : 1)
    })
    it('reports a collision or partial write without replacing data', async () => {
        const { service, saved, setItems } = setup(false)
        const items = [asset('밤'), asset('낮')]
        saved.set(items[1].id, data('other'))
        await expect(service.write(items, noop, noop)).rejects.toThrow('target')
        expect(setItems).not.toHaveBeenCalled()
        saved.clear()
        setItems.mockImplementation(async () => {})
        await expect(service.write(items, noop, noop)).rejects.toThrow('copy')
    })
    it('never turns a malformed result, conflict or permission error into a retry', async () => {
        const { service, authFetch, getItems } = setup()
        for (const reply of [
            new Response(null, { status: 401 }),
            new Response(null, { status: 409 }),
            ...[[], ['abc'], [null], [digest(data('different'))]].map((hashes) => Response.json({ hashes }))
        ]) {
            authFetch.mockResolvedValue(reply)
            await expect(service.write([asset('one')], noop, noop)).rejects.toThrow()
        }
        expect(getItems).not.toHaveBeenCalled()
    })
    it('cancels between fetching and storing', async () => {
        const { service, authFetch } = setup()
        const ctrl = new AbortController()
        const file = asset('밤')
        file.read = async () => {
            ctrl.abort()
            return data('밤')
        }
        await expect(service.write([file], () => ctrl.signal.throwIfAborted(), noop)).rejects.toThrow()
        expect(authFetch).not.toHaveBeenCalled()
    })
})

const inlay = (index: number, reuse = false): Attachment => ({
    ...asset('image' + index),
    id: 'a99f6102-ca53-48cc-93ab-' + String(index).padStart(12, '0'),
    inlay: true,
    reuse,
    owner: { charId: 'card', chatId: 'chat' }
})

describe('inline media batches', () => {
    it('fetches the library index lazily once per preview and reads only possible matches', async () => {
        const check = vi.fn(async () => data('match'))
        const list = vi.fn(async () => ['inlay/known'])
        const lookup = indexedLookup(check, list)
        expect(await lookup('assets/test', false)).toEqual(data('match'))
        expect(list).not.toHaveBeenCalled()
        await expect(Promise.all(['missing', 'known', 'another'].map((id) => lookup(id, true)))).resolves.toEqual([
            undefined,
            data('match'),
            undefined
        ])
        expect(list).toHaveBeenCalledTimes(1)
        expect(check).toHaveBeenCalledTimes(2)
        expect(
            await indexedLookup(check, async () => {
                throw new Error('legacy host')
            })('known', true)
        ).toEqual(data('match'))
    })

    it('sends ordered new files as binary with their owner, preserving the reuse check', async () => {
        const { service, authFetch } = setup()
        const rows = Array.from({ length: 129 }, (_, i) => inlay(i))
        const keep = inlay(131, true)
        const received: unknown[][] = []
        authFetch.mockImplementation(async (url, init) => {
            expect(url).toBe('/api/db/transfer-inlays')
            const payload: unknown[][] = decoder.decode(init.body as Uint8Array)
            received.push(...payload)
            return Response.json({ hashes: payload.map((r) => r[4]) })
        })
        const fallback = vi.fn(async (_item: Attachment) => {})
        let n = 0
        await service.writeInlays([...rows, keep], noop, (count) => (n += count), fallback)
        expect(n).toBe(130)
        expect(authFetch).toHaveBeenCalledTimes(2)
        expect(received.map((r) => r[0])).toEqual(rows.map((r) => r.id))
        expect(received[3].slice(0, 5)).toEqual([rows[3].id, 'webp', 'card', 'chat', rows[3].checksum])
        expect(new Uint8Array(received[3][5] as Uint8Array)).toEqual(data('image3'))
        expect(keep.read).not.toHaveBeenCalled()
        expect(fallback).toHaveBeenCalledTimes(1)
        expect(fallback.mock.calls[0][0]).toBe(keep)
    })

    it('bounds both old-server and single large-file writes and never probes a missing endpoint twice', async () => {
        const { service, authFetch } = setup()
        const rows = Array.from({ length: 16 }, (_, i) => inlay(i))
        rows[7].size = 9 * 1024 ** 2
        let active = 0,
            peak = 0,
            total = 0
        const single = async (item: Attachment) => {
            active++
            peak = Math.max(peak, active)
            await Promise.resolve()
            if (item === rows[7]) expect(active).toBe(1)
            active--
        }
        await service.writeInlays(rows, noop, (n) => (total += n), single)
        expect(peak).toBe(6)
        expect(total).toBe(16)
        expect(rows[7].read).not.toHaveBeenCalled()
        expect(authFetch).toHaveBeenCalledTimes(1)
    })

    it('waits for the active window on failure without starting a later window or reporting completion', async () => {
        const { service } = setup(false)
        const rows = Array.from({ length: 12 }, (_, i) => inlay(i))
        const started: string[] = []
        const progress = vi.fn()
        let active = 0
        const run = service.writeInlays(rows, noop, progress, async (item, guard) => {
            started.push(item.id)
            if (item === rows[1]) throw new Error('changed')
            active++
            await new Promise((r) => setTimeout(r, 10))
            active--
            guard()
        })
        await expect(run).rejects.toThrow('changed')
        expect(active).toBe(0)
        expect(started).toEqual(rows.slice(0, 6).map((r) => r.id))
        expect(progress).not.toHaveBeenCalled()
    })

    it('checks again after reading and before starting a write, including duplicate destinations', async () => {
        const { service, authFetch } = setup()
        const row = inlay(0)
        const single = vi.fn(async () => {})
        let cancelled = false
        const guard = () => {
            if (cancelled) throw new Error('stop')
        }
        row.read = async () => {
            cancelled = true
            return data('image0')
        }
        await expect(service.writeInlays([row, row], guard, noop, single)).rejects.toThrow('target')
        await expect(service.writeInlays([row], guard, noop, single)).rejects.toThrow('stop')
        expect(authFetch).not.toHaveBeenCalled()
        expect(single).not.toHaveBeenCalled()
    })

    it('stops on corrupt results, non-permissioned servers or target conflicts, without a blind fallback', async () => {
        const { service, authFetch } = setup()
        const single = vi.fn(async () => {})
        for (const response of [
            Response.json({ hashes: ['bad'] }),
            new Response(null, { status: 401 }),
            new Response(null, { status: 409 })
        ]) {
            authFetch.mockResolvedValueOnce(response)
            await expect(service.writeInlays([inlay(1)], noop, noop, single)).rejects.toThrow(
                response.status === 409 ? 'target' : 'copy'
            )
        }
        expect(single).not.toHaveBeenCalled()
    })
})
