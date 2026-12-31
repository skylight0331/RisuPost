import { describe, expect, it, vi } from 'vitest'
import { Unpackr } from 'msgpackr/index-no-eval'
import { saveImportedChats, verifyImportedChats, type ImportedChat } from './transferChats'

function rows(count: number): ImportedChat[] {
    return Array.from({ length: count }, (_, index) => {
        const id = 'room-' + index
        return {
            owner: 'cast-' + Math.floor(index / 7),
            id,
            index,
            chat: { id, message: [{ data: '본문 ' + index + ' 🌊', role: 'char' }] } as ImportedChat['chat']
        }
    })
}
const unpacker = new Unpackr({ useRecords: false })
const unpack = (body: BodyInit) => unpacker.decode(body as Uint8Array) as [string, ImportedChat['chat']][]
const fail = (status: number) => new Response(null, { status })

describe('bulk transfer chat transport', () => {
    it('preserves order and record boundaries across 128-row batches', async () => {
        const input = rows(257)
        const saved: string[] = []
        const batches: number[] = []
        await saveImportedChats(
            input,
            async (url, init) => {
                expect(url).toBe('/api/chat-content/import')
                const parts = unpack(init.body)
                batches.push(parts.length)
                for (const [owner, chat] of parts) {
                    const item = input[saved.length]
                    expect([owner, chat]).toEqual([item.owner, item.chat])
                    saved.push(chat.id)
                }
                return Response.json({ imported: parts.length })
            },
            async (row) => {
                saved.push(row.id)
            }
        )
        expect(batches).toEqual([128, 128])
        expect(saved).toEqual(input.map((row) => row.id))
    })
    it('uses the normal compressed writer for a single oversized chat and continues batching', async () => {
        const input = rows(5)
        input[2].chat.message[0].data = '큰'.repeat(3 * 1024 ** 2)
        const batches: number[][] = []
        await saveImportedChats(
            input,
            async (_, init) => {
                expect((init.body as Uint8Array).byteLength).toBeLessThanOrEqual(8 * 1024 ** 2)
                const parts = unpack(init.body)
                batches.push(parts.map(([, c]) => +c.id.split('-')[1]))
                return Response.json({ imported: parts.length })
            },
            async (row) => {
                batches.push([row.index])
            }
        )
        expect(batches).toEqual([[0, 1], [2], [3, 4]])
    })
    it.each([404, 405, 413])('uses the old server path when bulk save or verify is unavailable (%i)', async (code) => {
        const input = rows(135)
        const request = vi.fn(async () => fail(code))
        const old = vi.fn(async (_row: ImportedChat) => {})
        await saveImportedChats(input, request, old)
        expect(old.mock.calls.map(([row]) => row)).toEqual(input)
        old.mockClear()
        await verifyImportedChats(input, request, (row) => row.id, old)
        expect(old.mock.calls.map(([row]) => row)).toEqual(input)
        expect(request).toHaveBeenCalledTimes(2)
    })
    it('always re-reads a missing or different fingerprint and leaves matching chats alone', async () => {
        const input = rows(260)
        const checked: number[] = []
        const sizes: number[] = []
        await verifyImportedChats(
            input,
            async (url, init) => {
                expect(url).toBe('/api/chat-content/verify')
                const pairs = JSON.parse(String(init.body))
                sizes.push(pairs.length)
                const snapshots = pairs.map(([_, id]) => (id === 'room-128' ? null : id === 'room-257' ? 'stale' : id))
                return Response.json({ snapshots })
            },
            (r) => r.id,
            async (row) => {
                checked.push(row.index)
            }
        )
        expect(sizes).toEqual([128, 128, 4])
        expect(checked).toEqual([128, 257])
    })
    it('never accepts partial success or falls back on a conflict', async () => {
        const old = vi.fn()
        const input = rows(4)
        for (const reply of [fail(409), fail(500), Response.json({ imported: 3 })]) {
            await expect(saveImportedChats(input, async () => reply, old)).rejects.toThrow()
        }
        for (const reply of [fail(401), fail(500), Response.json({ snapshots: ['room-0'] })]) {
            await expect(
                verifyImportedChats(
                    input,
                    async () => reply,
                    (r) => r.id,
                    old
                )
            ).rejects.toThrow()
        }
        expect(old).not.toHaveBeenCalled()
    })
})
