import { describe, expect, it } from 'vitest'
import { compressSync, gzipSync } from 'fflate'
import { Packr } from 'msgpackr/index-no-eval'
import { unpackLegacyDatabase } from './legacy'

const enc = new TextEncoder()

function sampleDb() {
    return {
        characters: [{
            name: 'Alice',
            chaId: 'char-1',
            chats: [{
                id: 'chat-1',
                name: 'Chat 1',
                message: [{ role: 'char', data: 'Hello!' }],
            }],
        }],
        plugins: [{ name: 'test-plugin', enabled: true }],
        modules: [],
        customCSS: 'body { color: red }',
    }
}

describe('unpackLegacyDatabase', () => {
    it('decodes 0x08 zlib-compressed RisuSave (fflate.compressSync)', async () => {
        const packed = new Packr({ useRecords: false }).pack(sampleDb())
        const compressed = compressSync(new Uint8Array(packed))
        const magic = enc.encode('\0RISUSAVE\0')
        const out = new Uint8Array(magic.length + 1 + compressed.length)
        out.set(magic, 0)
        out[magic.length] = 8
        out.set(compressed, magic.length + 1)

        const db = await unpackLegacyDatabase(new Blob([out]))
        expect(db.characters).toHaveLength(1)
        expect(db.characters[0].name).toBe('Alice')
        expect(db.plugins?.[0]?.enabled).toBe(false)
        expect(db.customCSS).toBe('')
    })

    it('decodes 0x09 gzip-compressed RisuSave', async () => {
        const packed = new Packr({ useRecords: false }).pack(sampleDb())
        const compressed = gzipSync(new Uint8Array(packed))
        const magic = enc.encode('\0RISUSAVE\0')
        const out = new Uint8Array(magic.length + 1 + compressed.length)
        out.set(magic, 0)
        out[magic.length] = 9
        out.set(compressed, magic.length + 1)

        const db = await unpackLegacyDatabase(new Blob([out]))
        expect(db.characters[0].name).toBe('Alice')
    })

    it('decodes modern RISUSAVE\\0 v2 block format', async () => {
        const magic = enc.encode('RISUSAVE\0')
        const makeBlock = (ty: number, compressed: boolean, name: string, payloadObj: unknown) => {
            const nameBytes = enc.encode(name)
            const raw = enc.encode(JSON.stringify(payloadObj))
            const data = compressed ? gzipSync(raw) : raw
            const block = new Uint8Array(3 + nameBytes.length + 4 + data.length)
            block[0] = ty
            block[1] = compressed ? 1 : 0
            block[2] = nameBytes.length
            block.set(nameBytes, 3)
            new DataView(block.buffer).setUint32(3 + nameBytes.length, data.length, true)
            block.set(data, 3 + nameBytes.length + 4)
            return block
        }
        const b1 = makeBlock(1, false, 'root', { customCSS: 'x', didFirstSetup: false })
        const b2 = makeBlock(2, true, 'char-1', sampleDb().characters[0])
        const b3 = makeBlock(9, false, 'plugins', [{ name: 'p', enabled: true }])

        const db = await unpackLegacyDatabase(new Blob([magic, b1, b2, b3]))
        expect(db.characters).toHaveLength(1)
        expect(db.characters[0].name).toBe('Alice')
        expect(db.plugins?.[0]?.enabled).toBe(false)
        expect(db.customCSS).toBe('')
        expect(Array.isArray(db.botPresets)).toBe(true)
    })

    it('rejects v2 blocks that are truncated, lack root, or contain unsupported REMOTE/CHAT blocks', async () => {
        const magic = enc.encode('RISUSAVE\0')
        const makeBlock = (ty: number, name: string, payloadObj: unknown) => {
            const nameBytes = enc.encode(name)
            const data = enc.encode(JSON.stringify(payloadObj))
            const block = new Uint8Array(3 + nameBytes.length + 4 + data.length)
            block[0] = ty
            block[1] = 0
            block[2] = nameBytes.length
            block.set(nameBytes, 3)
            new DataView(block.buffer).setUint32(3 + nameBytes.length, data.length, true)
            block.set(data, 3 + nameBytes.length + 4)
            return block
        }
        const b1 = makeBlock(1, 'root', { customCSS: '' })
        const bRemote = makeBlock(6, 'remote-1', { v: 1, type: 2, name: 'r' })
        const bChat = makeBlock(3, 'chat-1', { id: 'c1', message: [] })
        const bOnlyChar = makeBlock(2, 'char-1', sampleDb().characters[0])

        await expect(unpackLegacyDatabase(new Blob([magic, b1, bRemote]))).rejects.toThrow()
        await expect(unpackLegacyDatabase(new Blob([magic, b1, bChat]))).rejects.toThrow()
        await expect(unpackLegacyDatabase(new Blob([magic, bOnlyChar]))).rejects.toThrow()
        // Truncated payload
        await expect(unpackLegacyDatabase(new Blob([magic, b1.slice(0, b1.length - 3)]))).rejects.toThrow()
    })
})
