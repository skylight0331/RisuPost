import { describe, expect, it } from 'vitest'
import { compressSync, gzipSync } from 'fflate'
import { Packr } from 'msgpackr/index-no-eval'
import { BackupDetailError, importBin, unpackLegacyDatabase } from './legacy'
import type { Entry, Vault } from './vault'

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

function makeBin(items: Array<[string, Uint8Array]>): Blob {
    const parts: BlobPart[] = []
    for (const [name, data] of items) {
        const nameBytes = enc.encode(name)
        const h1 = new Uint8Array(4)
        new DataView(h1.buffer).setUint32(0, nameBytes.length, true)
        const h2 = new Uint8Array(4)
        new DataView(h2.buffer).setUint32(0, data.length, true)
        parts.push(h1, nameBytes, h2, new Uint8Array(data))
    }
    return new Blob(parts)
}

function encodeLegacy07(db: unknown): Uint8Array<ArrayBuffer> {
    const packed = new Packr({ useRecords: false }).pack(db)
    const magic = enc.encode('\0RISUSAVE\0')
    const out = new Uint8Array(magic.length + 1 + packed.length)
    out.set(magic, 0)
    out[magic.length] = 7
    out.set(packed, magic.length + 1)
    return out
}

function makeV2Block(ty: number, compressed: boolean, name: string, payloadObj: unknown): Uint8Array<ArrayBuffer> {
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

function makeMockVault() {
    const rows = new Map<string, Uint8Array>()
    const store = {
        library: 'active',
        async stage(_id: string, entries: Entry[]) {
            for (const e of entries) rows.set(e.key, e.value)
            return { library: 'active', revision: 1, owner: 'w', at: Date.now(), staging: _id }
        },
        async read(keys: string[]) {
            return keys.map(k => rows.get(k))
        },
        async readPrefix(prefix: string) {
            return [...rows.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value }))
        },
    } as unknown as Vault
    return { store, rows }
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
        const b1 = makeV2Block(1, false, 'root', { customCSS: 'x', didFirstSetup: false })
        const b2 = makeV2Block(2, true, 'char-1', sampleDb().characters[0])
        const b3 = makeV2Block(9, false, 'plugins', [{ name: 'p', enabled: true }])

        const db = await unpackLegacyDatabase(new Blob([magic, b1, b2, b3]))
        expect(db.characters).toHaveLength(1)
        expect(db.characters[0].name).toBe('Alice')
        expect(db.plugins?.[0]?.enabled).toBe(false)
        expect(db.customCSS).toBe('')
        expect(Array.isArray(db.botPresets)).toBe(true)
    })

    it('rejects v2 blocks that are truncated, lack root, or contain unresolved REMOTE/CHAT blocks', async () => {
        const magic = enc.encode('RISUSAVE\0')
        const b1 = makeV2Block(1, false, 'root', { customCSS: '' })
        const bRemote = makeV2Block(6, false, 'remote-1', { v: 1, type: 2, name: 'r' })
        const bChat = makeV2Block(3, false, 'chat-1', { id: 'c1', message: [] })
        const bOnlyChar = makeV2Block(2, false, 'char-1', sampleDb().characters[0])

        await expect(unpackLegacyDatabase(new Blob([magic, b1, bRemote]))).rejects.toMatchObject({ code: 'remote_missing' })
        await expect(unpackLegacyDatabase(new Blob([magic, b1, bChat]))).rejects.toMatchObject({ code: 'database_decode' })
        await expect(unpackLegacyDatabase(new Blob([magic, bOnlyChar]))).rejects.toMatchObject({ code: 'database_decode' })
        await expect(unpackLegacyDatabase(new Blob([magic, b1.slice(0, b1.length - 3)]))).rejects.toThrow(BackupDetailError)
    })

    it('deduplicates duplicate character and chat IDs and normalizes non-string message data', async () => {
        const dbRaw = {
            characters: [
                null,
                {
                    name: 'Bot A',
                    chaId: 'dup-char',
                    chats: [
                        { id: 'dup-chat', name: 'C1', message: [{ role: 'user', data: 'hi' }, { role: 'char', data: null as any }] },
                        { id: 'dup-chat', name: 'C2', message: [{ role: 'user', data: 42 as any }] },
                    ],
                },
                {
                    name: 'Bot B',
                    chaId: 'dup-char',
                    chats: [{ id: 'c3', name: 'C3', message: [] }],
                },
            ],
        }
        const db = await unpackLegacyDatabase(new Blob([encodeLegacy07(dbRaw)]))
        expect(db.characters).toHaveLength(2)
        expect(db.characters[0].chaId).not.toBe(db.characters[1].chaId)
        expect(db.characters[0].chats[0].id).not.toBe(db.characters[0].chats[1].id)
        expect(db.characters[0].chats[0].message[1].data).toBe('')
        expect(db.characters[0].chats[1].message[0].data).toBe('42')
    })

    it('throws specific BackupDetailError codes for group chats and archived stubs', async () => {
        const groupDb = { characters: [{ type: 'group', name: 'G', chaId: 'g1', chats: [] }] }
        await expect(unpackLegacyDatabase(new Blob([encodeLegacy07(groupDb)]))).rejects.toMatchObject({ code: 'group_unsupported' })

        const archDb = { characters: [], nodeOnlyArchivedCharacters: [{ chaId: 'a1', chatIds: [] }] }
        await expect(unpackLegacyDatabase(new Blob([encodeLegacy07(archDb)]))).rejects.toMatchObject({ code: 'archived_unsupported' })
    })
})

describe('importBin (PocketRisu / RisuAI .bin archives)', () => {
    it('restores PocketRisu cold storage characters, cold storage chats, and ignores drafts/', async () => {
        const charColdId = '12345678-1234-1234-1234-123456789abc'
        const chatColdId = 'abcdefab-1234-5678-90ab-abcdefabcdef'
        const dbRaw = {
            characters: [
                {
                    name: 'Stub Char',
                    chaId: 'c-cold',
                    coldstorage: charColdId,
                    chats: [],
                },
                {
                    name: 'Normal Char',
                    chaId: 'c-normal',
                    coldStoragedChats: ['chat-cold'],
                    chats: [{
                        id: 'chat-cold',
                        name: 'Old Chat',
                        message: [{ role: 'char', data: '\uEF01COLDSTORAGE\uEF01' + chatColdId }],
                    }],
                },
            ],
            plugins: [],
            modules: [],
        }

        const coldCharPayload = enc.encode(JSON.stringify({
            character: {
                name: 'Restored Cold Char',
                chaId: 'c-cold',
                chats: [{ id: 'ch-1', name: 'Chat', message: [{ role: 'char', data: 'Back from cold!' }] }],
            },
        }))
        const coldChatPayload = gzipSync(enc.encode(JSON.stringify({
            message: [{ role: 'user', data: 'Restored cold message' }],
            localLore: [{ key: 'k', content: 'v' }],
        })))

        const bin = makeBin([
            [`coldstorage_${charColdId}.json`, coldCharPayload],
            [`coldstorage/${chatColdId}.json`, coldChatPayload],
            ['drafts/c-normal.json', enc.encode('{"draft":"ignored"}')],
            ['avatar.png', new Uint8Array([1, 2, 3])],
            ['database.risudat', encodeLegacy07(dbRaw)],
        ])

        const { store, rows } = makeMockVault()
        await importBin(store, 'staging-1', bin, '')

        expect(rows.has('file/assets/avatar.png')).toBe(true)
        expect(rows.has('doc/c/c-cold')).toBe(true)
        expect(rows.has('doc/c/c-normal')).toBe(true)
        const restoredChatPart = JSON.parse(new TextDecoder().decode(rows.get('chat/c-normal/chat-cold/part-00000000')!))
        expect(restoredChatPart[0].data).toBe('Restored cold message')
    })

    it('resolves RisuSave v2 REMOTE blocks from remotes/<name>.local.bin', async () => {
        const magic = enc.encode('RISUSAVE\0')
        const b1 = makeV2Block(1, false, 'root', { customCSS: '' })
        const bRemote = makeV2Block(6, false, 'char-remote', { v: 1, type: 2, name: 'remote-char-1' })
        const v2Db = new Uint8Array(magic.length + b1.length + bRemote.length)
        v2Db.set(magic, 0)
        v2Db.set(b1, magic.length)
        v2Db.set(bRemote, magic.length + b1.length)

        const remotePayload = enc.encode(JSON.stringify(sampleDb().characters[0]))
        const bin = makeBin([
            ['remotes/remote-char-1.local.bin', remotePayload],
            ['database.risudat', v2Db],
        ])

        const { store, rows } = makeMockVault()
        await importBin(store, 'staging-2', bin, '')
        expect(rows.has('doc/c/char-1')).toBe(true)
    })

    it('reports specific BackupDetailError when an unsupported entry path is present', async () => {
        const bin = makeBin([
            ['weird/nested/file.dat', new Uint8Array([1])],
            ['database.risudat', encodeLegacy07(sampleDb())],
        ])
        const { store } = makeMockVault()
        await expect(importBin(store, 'staging-3', bin, '')).rejects.toMatchObject({
            code: 'unsupported_entry',
            detail: 'weird/nested/file.dat',
        })
    })

    it('imports HaejeokRisuai v1.1 streaming .bin backup with branches, inlays, nested assets, and persona mirror', async () => {
        const encode08 = (value: unknown) => {
            const packed = new Packr({ useRecords: false }).pack(value)
            const compressed = compressSync(new Uint8Array(packed))
            const magic = enc.encode('\0RISUSAVE\0')
            const out = new Uint8Array(magic.length + 1 + compressed.length)
            out.set(magic, 0)
            out[magic.length] = 8
            out.set(compressed, magic.length + 1)
            return out
        }

        const inlayUuid = '11111111-2222-3333-4444-555555555555'
        const inlayMeta = enc.encode(JSON.stringify({
            name: 'scene.png',
            ext: 'png',
            type: 'image',
            dataType: 'blob',
            mime: 'image/png',
            width: 100,
            height: 80,
        }))
        const inlayBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
        const haejeokInlay = new Uint8Array(4 + inlayMeta.length + inlayBytes.length)
        new DataView(haejeokInlay.buffer).setUint32(0, inlayMeta.length, true)
        haejeokInlay.set(inlayMeta, 4)
        haejeokInlay.set(inlayBytes, 4 + inlayMeta.length)

        const records1 = [
            { type: 'meta', formatVersion: 1, revision: 7 },
            {
                type: 'setting',
                key: 'personas',
                value: [{ name: '유저A', icon: 'assets/user.png', personaPrompt: '용사', note: '메모' }],
            },
            { type: 'setting', key: 'selectedPersona', value: 0 },
            { type: 'setting', key: 'activeBotPresetId', value: 'preset-2' },
            { type: 'preset', position: 0, id: 'preset-1', data: { name: 'P1' } },
            { type: 'preset', position: 1, id: 'preset-2', data: { name: 'P2' } },
            { type: 'plugin', position: 0, id: 'plug-1', data: { name: 'Plug', enabled: true }, script: 'console.log(1)' },
            { type: 'plugin-storage', key: 'myKey', value: { ok: true } },
            { type: 'character', position: 0, id: 'char-hj', data: { name: '해적봇', chatPage: 0 } },
        ]
        const records2 = [
            { type: 'chat', characterId: 'char-hj', position: 0, id: 'chat-hj', data: { name: '모험', bookmarks: ['m2'] } },
            { type: 'branch', chatId: 'chat-hj', data: { id: 'b-root', chatId: 'chat-hj', reason: 'root', createdAt: 1, headMessageId: 'm2' } },
            { type: 'branch', chatId: 'chat-hj', data: { id: 'b-reroll', chatId: 'chat-hj', parentBranchId: 'b-root', forkMessageId: 'm1', headMessageId: 'm3', reason: 'reroll', createdAt: 2 } },
            { type: 'active-branch', chatId: 'chat-hj', branchId: 'b-reroll' },
            { type: 'message', chatId: 'chat-hj', id: 'm1', position: 0, originBranchId: 'b-root', data: { role: 'user', data: '안녕' } },
            { type: 'message', chatId: 'chat-hj', id: 'm2', position: 1, parentMessageId: 'm1', originBranchId: 'b-root', data: { role: 'char', data: '원본 응답' } },
            { type: 'message', chatId: 'chat-hj', id: 'm3', position: 2, parentMessageId: 'm1', originBranchId: 'b-reroll', data: { role: 'char', data: '리롤 응답' } },
        ]
        const manifest = {
            format: 'haejeok-stream-manifest',
            version: '1.1',
            revision: 7,
            totalFragments: 2,
            totalRecords: records1.length + records2.length,
            counts: { meta: 1, setting: 3, preset: 2, plugin: 1, 'plugin-storage': 1, character: 1, chat: 1, branch: 2, 'active-branch': 1, message: 3 },
        }

        const bin = makeBin([
            ['database.stream/000000000001.risudat', encode08({ format: 'haejeok-stream-fragment', index: 1, records: records1 })],
            ['database.stream/000000000002.risudat', encode08({ format: 'haejeok-stream-fragment', index: 2, records: records2 })],
            ['assets/sub/portrait.png', new Uint8Array([9, 8, 7])],
            [`inlay_${inlayUuid}.risuinlay`, haejeokInlay],
            ['database.stream/manifest.risudat', encode08(manifest)],
        ])

        const { store, rows } = makeMockVault()
        await importBin(store, 'staging-hj', bin, '')

        // Root settings & persona mirror restored
        const root = JSON.parse(new TextDecoder().decode(rows.get('doc/root')!))
        expect(root.settings.username).toBe('유저A')
        expect(root.settings.userIcon).toBe('assets/user.png')
        expect(root.settings.personaPrompt).toBe('용사')
        expect(root.settings.botPresetsId).toBe(1)

        // Plugins start disabled
        const plugins = JSON.parse(new TextDecoder().decode(rows.get('doc/plugins')!))
        expect(plugins[0].enabled).toBe(false)
        expect(plugins[0].script).toBe('console.log(1)')

        // Multi-branch chat expanded with active chatPage pointing to reroll branch
        const charDoc = JSON.parse(new TextDecoder().decode(rows.get('doc/c/char-hj')!))
        expect(charDoc.chats).toHaveLength(2)
        expect(charDoc.chats[0].name).toBe('모험')
        expect(charDoc.chats[1].name).toBe('모험 (Reroll 1)')
        expect(charDoc.chatPage).toBe(1)

        const rootMsgs = JSON.parse(new TextDecoder().decode(rows.get(`chat/char-hj/${charDoc.chats[0].id}/part-00000000`)!))
        expect(rootMsgs.map((m: any) => m.data)).toEqual(['안녕', '원본 응답'])
        const rerollMsgs = JSON.parse(new TextDecoder().decode(rows.get(`chat/char-hj/${charDoc.chats[1].id}/part-00000000`)!))
        expect(rerollMsgs.map((m: any) => m.data)).toEqual(['안녕', '리롤 응답'])

        // Nested assets and .risuinlay restored
        expect(rows.has('file/assets/sub/portrait.png')).toBe(true)
        const inlayDoc = JSON.parse(new TextDecoder().decode(rows.get(`file/inlay/${inlayUuid}`)!))
        expect(inlayDoc.type).toBe('image')
        expect(inlayDoc.data).toMatch(/^data:image\/png;base64,/)
    })

    it('rejects RISUDBE1 encrypted HaejeokRisuai stream backups with EncryptedBackupError', async () => {
        const encrypted = new Uint8Array([...enc.encode('RISUDBE1'), 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99])
        const bin = makeBin([
            ['database.stream/000000000001.risudat', encrypted],
            ['database.stream/manifest.risudat', encrypted],
        ])
        const { store } = makeMockVault()
        await expect(importBin(store, 'staging-enc', bin, '')).rejects.toMatchObject({ code: 'encrypted' })
    })
})
