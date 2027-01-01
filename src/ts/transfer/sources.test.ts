import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { sqliteFixture } from '../../../test/helpers/transferSqlite'
import { Packr } from 'msgpackr/index-no-eval'
import { gzipSync, zlibSync } from 'fflate'
import { digest } from './pocket'
import { openArchive } from './open'
import { checkBundle, DATABASE, encodedKey, memoryFile, openBackup, type Archive } from './files'

const wasm = readFileSync('node_modules/@journeyapps/wa-sqlite/dist/wa-sqlite-async.wasm')
const text = (s: string) => new TextEncoder().encode(s)
const json = (value: unknown) => text(JSON.stringify(value))
const pack = (v: unknown) => new Packr({ useRecords: false }).encode(v)
const concat = (...list: Uint8Array[]) => new Uint8Array(Buffer.concat(list))
const byte = (...n: number[]) => new Uint8Array(n)
const u32 = (n: number) => new Uint8Array(new Uint32Array([n]).buffer)
const archive = (files: Record<string, Uint8Array>): Archive => ({
    files: new Map(Object.entries(files).map(([k, v]) => [k, memoryFile(v)])),
    name: 'test'
})
const msg = { role: 'char', data: '대목 하나', chatId: 'first' }
const chat = { id: 'room', name: '첫눈', message: [msg] }
const card = { chaId: 'jieun', name: '지은', chats: [chat] }
const block = (name: string, kind: number, payload: unknown, zip = false) => {
    const body = zip ? gzipSync(json(payload)) : json(payload)
    return concat(byte(kind, Number(zip), text(name).length), text(name), u32(body.length), body)
}

describe('file imports', () => {
    it.each([7, 8, 9])('recognizes legacy RisuSave %i and reads Node hex keys', async (kind) => {
        const source = pack({ characters: [card] })
        const data = concat(
            text('\0RISUSAVE\0'),
            byte(kind),
            kind === 7 ? source : kind === 8 ? zlibSync(source) : gzipSync(source)
        )
        const book = await openArchive(archive({ [encodedKey(DATABASE)]: data }))
        expect((await book.cards[0].rooms[0].load()).message).toEqual([msg])
    })
    it('matches owners after split records appear out of order, preserves order and isolates invalid remotes', async () => {
        const split = { ...card, chats: { __risuSplitChats: 1, ids: ['wrong', 'room', 'empty'] } }
        const data = concat(
            text('RISUSAVE\0'),
            block('a', 3, { chaId: 'someoneElse', chatId: 'wrong', chat }),
            block('b', 3, { chaId: 'jieun', chatId: 'room', chat }, true),
            block('owner', 6, { v: 1, name: 'owner', type: 7 }),
            block('d', 3, { chaId: 'jieun', chatId: 'empty', chat: { ...chat, id: 'oops' } }),
            block('unused', 9, { plugins: ['never'] }),
            block('f', 8, { key: 'personas', data: [{ name: '봄' }] })
        )
        const book = await openArchive(archive({ [DATABASE]: data, 'remotes/owner.local.bin': json(split) }))
        const rooms = book.cards[0].rooms
        expect(rooms.map((r) => r.id)).toEqual(['wrong', 'room', 'empty'])
        await expect(rooms[0].load()).rejects.toThrow('missing')
        expect((await rooms[1].load()).message).toEqual([msg])
        expect(rooms[2].blocked).toBe('missing')
        expect(book.extras.map((e) => e.name)).toEqual(['봄'])
        expect(book.missing).toBe(1)
    })
    it('reads a Risu backup stream and refuses truncated frames', async () => {
        const frame = (n: string, b: Uint8Array) => concat(u32(n.length), text(n), u32(b.length), b)
        const data = concat(frame('pic.png', byte(1, 2)), frame('database.risudat', json({ characters: [card] })))
        const { File } = await import('node:buffer')
        const asFile = (v: Uint8Array) => new File([v], 'file.bin') as unknown as globalThis.File
        const book = await openArchive(await openBackup(asFile(data)))
        expect(await book.media('assets/pic.png')).toEqual(byte(1, 2))
        await expect(openBackup(asFile(text('SQLite format 3\0')))).rejects.toThrow('folder')
        await expect(openBackup(asFile(data.slice(0, -1)))).rejects.toThrow('damaged')
    })
    it('reads a HaejeokRisuai streaming .bin backup via One-Click Migration', async () => {
        const frame = (n: string, b: Uint8Array) => concat(u32(n.length), text(n), u32(b.length), b)
        const encode08 = (v: unknown) => concat(text('\0RISUSAVE\0'), byte(8), zlibSync(pack(v)))
        const frag = {
            format: 'haejeok-stream-fragment',
            index: 1,
            records: [
                { type: 'meta', formatVersion: 1, revision: 1 },
                { type: 'character', position: 0, id: 'jieun', data: { name: '지은' } },
                { type: 'chat', characterId: 'jieun', position: 0, id: 'room', data: { name: '첫눈' } },
                { type: 'branch', chatId: 'room', data: { id: 'root', chatId: 'room', reason: 'root', headMessageId: 'first' } },
                { type: 'active-branch', chatId: 'room', branchId: 'root' },
                { type: 'message', chatId: 'room', id: 'first', position: 0, originBranchId: 'root', data: { role: 'char', data: '대목 하나' } },
            ],
        }
        const manifest = {
            format: 'haejeok-stream-manifest',
            version: '1.1',
            revision: 1,
            totalFragments: 1,
            totalRecords: frag.records.length,
            counts: { meta: 1, character: 1, chat: 1, branch: 1, 'active-branch': 1, message: 1 },
        }
        const data = concat(
            frame('database.stream/000000000001.risudat', encode08(frag)),
            frame('pic.png', byte(1, 2)),
            frame('database.stream/manifest.risudat', encode08(manifest))
        )
        const { File } = await import('node:buffer')
        const asFile = (v: Uint8Array) => new File([v], 'haejeok.bin') as unknown as globalThis.File
        const book = await openArchive(await openBackup(asFile(data)))
        expect(book.format).toBe('HaejeokRisuai · Stream Backup')
        expect(book.cards[0].name).toBe('지은')
        expect((await book.cards[0].rooms[0].load()).message).toEqual([msg])
        expect(await book.media('assets/pic.png')).toEqual(byte(1, 2))
    })
    it('follows only sidebar, directory mapping and committed JSONL for Bard / Vault', async () => {
        const root = 'characters/지은 (1)/'
        const contents = archive({
            'index/sidebar.json': json({
                collections: { modules: ['m'] },
                characters: [{ id: 'jieun', chats: [{ id: 'a', name: '원문' }, { id: 'b' }] }]
            }),
            'index/character-directories.json': json({
                characters: [{ id: 'jieun', directory: '지은 (1)', chats: [{ id: 'a', directory: '눈' }] }]
            }),
            [root + 'metadata.json']: json({ name: '지은', chaId: 'jieun' }),
            [root + 'chats/눈/metadata.json']: json({ id: 'a', name: '원문' }),
            [root + 'chats/눈/messages.jsonl']: text(JSON.stringify(msg) + '\n'),
            [root + 'chats/휴지통/messages.jsonl']: json(msg),
            'modules/m.json': json({ id: 'm', name: '설정집' }),
            'secrets/credentials.json': text('invalid')
        })
        const messages = contents.files.get(root + 'chats/눈/messages.jsonl')
        let reads = 0
        const read = messages.read
        messages.read = (a, b) => {
            reads++
            return read(a, b)
        }
        const book = await openArchive(contents)
        expect(reads).toBe(0)
        expect(book.cards[0].rooms).toHaveLength(2)
        expect(book.extras.map((e) => e.name)).toEqual(['설정집'])
        expect((await book.cards[0].rooms[0].load()).message).toEqual([msg])
        expect(book.cards[0].rooms[1].blocked).toBe('missing')
    })
    it('stops before reading a stale fallback, ambiguous roots and unfinished journals', () => {
        for (const file of ['risuai.db-wal', 'risuai.db-journal', '.journal/X.json', 'store2-commit'])
            expect(() => checkBundle(archive({ [file]: byte(1), [DATABASE]: json(card) }))).toThrow()
        expect(() => checkBundle(archive({ 'risu.db': byte(1), 'risuai.db': byte(1) }))).toThrow('ambiguous')
    })
})

function sqlArchive(sql: string, seed?: (db: DatabaseSync) => void) {
    return archive({ 'risuai.db': sqliteFixture(sql, seed) })
}
describe('fork adapters', () => {
    it('reconstructs a Pocket family chunk manifest, verifying sequence, hashes and marker', async () => {
        const input = json({ characters: [card] })
        const parts = [input.slice(0, 11), input.slice(11)]
        const build = (damaged = false) =>
            sqlArchive(
                'CREATE TABLE kv(key,value); CREATE TABLE chunks(hash,data); CREATE TABLE manifest_chunks(manifest_key,seq,hash);',
                (db) => {
                    db.prepare('INSERT INTO kv VALUES(?,?)').run(DATABASE, text('\0RISUCHUNKED\0'))
                    for (const i of [1, 0]) {
                        db.prepare('INSERT INTO manifest_chunks VALUES(?,?,?)').run(DATABASE, i, digest(parts[i]))
                        db.prepare('INSERT INTO chunks VALUES(?,?)').run(digest(parts[i]), damaged ? byte(5) : parts[i])
                    }
                }
            )
        const book = await openArchive(build(), wasm)
        expect(book.cards[0].id).toBe('jieun')
        await book.close()
        await expect(openArchive(build(true), wasm)).rejects.toThrow('missing')
    })
    it.each(['app_', ''])('resolves Kei tables, messages, metadata and bookmarks with prefix %s', async (p) => {
        const source = sqlArchive(
            'CREATE TABLE ' +
                p +
                'data_state(initialized); INSERT INTO ' +
                p +
                'data_state VALUES(1); CREATE TABLE ' +
                p +
                'characters(character_id,position,payload); CREATE TABLE ' +
                p +
                'chats(character_id,chat_id,position,stub_payload,content_payload); CREATE TABLE ' +
                p +
                'messages(character_id,chat_id,position,payload); CREATE TABLE bookmarks(character_id,chat_id,message_id,custom_name,sort_order);',
            (db) => {
                db.prepare('INSERT INTO ' + p + 'characters VALUES(?,?,?)').run('jieun', 0, pack({ name: card.name }))
                db.prepare('INSERT INTO ' + p + 'chats VALUES(?,?,?,?,?)').run(
                    'jieun',
                    'room',
                    0,
                    pack({ id: 'room', name: chat.name, _stub: true }),
                    pack({ note: '글' })
                )
                db.prepare('INSERT INTO ' + p + 'messages VALUES(?,?,?,?)').run('jieun', 'room', 0, pack(msg))
                db.prepare('INSERT INTO bookmarks VALUES(?,?,?,?,?)').run('jieun', 'room', 'first', '표시', 0)
            }
        )
        const book = await openArchive(source, wasm)
        try {
            expect(await book.cards[0].rooms[0].load()).toMatchObject({
                name: '첫눈',
                note: '글',
                message: [msg],
                bookmarks: ['first']
            })
        } finally {
            await book.close()
        }
    })
    it('keeps Kei and Fastify root collections when separate tables have not been populated', async () => {
        const kei = await openArchive(
            sqlArchive(
                'CREATE TABLE app_data_state(initialized); INSERT INTO app_data_state VALUES(1);' +
                    'CREATE TABLE app_characters(character_id,position,payload); CREATE TABLE app_chats(character_id,chat_id,position,stub_payload);' +
                    'CREATE TABLE app_messages(character_id,chat_id,position,payload); CREATE TABLE app_root_fields(field_key,payload);' +
                    'CREATE TABLE app_personas(position,payload); CREATE TABLE app_modules(position,payload);',
                (db) => {
                    for (const kind of ['modules', 'personas'])
                        db.prepare('INSERT INTO app_root_fields VALUES(?,?)').run(
                            kind,
                            pack([{ id: kind, name: kind }])
                        )
                }
            ),
            wasm
        )
        try {
            expect(kei.extras.map((r) => r.name)).toEqual(['personas', 'modules'])
        } finally {
            await kei.close()
        }
        const fast = await openArchive(
            sqlArchive(
                'CREATE TABLE settings(id,data_json); CREATE TABLE characters(id,position,data_json);' +
                    'CREATE TABLE chats(id,character_id,position,data_json);CREATE TABLE personas(data_json,position);' +
                    'CREATE TABLE modules(data_json,position);',
                (db) => {
                    db.prepare('INSERT INTO settings VALUES(1,?)').run(
                        JSON.stringify({
                            personas: [{ name: '화자' }],
                            modules: [{ name: '업데이트 전' }],
                            themePresets: [{ name: '밤' }]
                        })
                    )
                    db.prepare('INSERT INTO modules VALUES(?,0)').run('{"name":"업데이트 후"}')
                }
            ),
            wasm
        )
        try {
            expect(fast.extras.map((r) => r.name)).toEqual(['화자', '업데이트 후', '밤'])
        } finally {
            await fast.close()
        }
    })

    it('limits Nest to the active generation and checks contiguous page indexes', async () => {
        const source = sqlArchive(
            "CREATE TABLE meta(key,value);INSERT INTO meta VALUES('activeGeneration','\"live\"');CREATE TABLE characters(generation,configured_index,character_id,name,compact_detail,external_fields); INSERT INTO characters VALUES('live',0,'s','서윤','{}','[]'),('old',0,'s','과거','{}','[]'); CREATE TABLE conversations(generation,character_id,configured_index,conversation_id,name,message_count,detail); INSERT INTO conversations VALUES('live','s',0,'t','장면',1,'{}');CREATE TABLE messages(generation,character_id,conversation_id,message_index,message_id,value); CREATE TABLE message_page_indexes(generation,character_id,conversation_id,page_start,message_count); INSERT INTO message_page_indexes VALUES('live','s','t',0,1)",
            (db) => {
                db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?)').run(
                    'live',
                    's',
                    't',
                    0,
                    msg.chatId,
                    JSON.stringify(msg)
                )
            }
        )
        const book = await openArchive(source, wasm)
        try {
            expect(book.cards.map((c) => c.name)).toEqual(['서윤'])
            expect((await book.cards[0].rooms[0].load()).message).toEqual([msg])
        } finally {
            await book.close()
        }
    })
    it('reads active Fastify rows in sequence', async () => {
        const source = sqlArchive(
            "CREATE TABLE settings(id);CREATE TABLE characters(id,position,data_json);INSERT INTO characters VALUES('s',0,'{}');CREATE TABLE chats(id,character_id,position,data_json);INSERT INTO chats VALUES('r','s',0,'{}');CREATE TABLE messages(chat_id,alternate,seq,json);INSERT INTO messages VALUES('r',1,0,'invalid')",
            (db) => {
                db.prepare('INSERT INTO messages VALUES(?,?,?,?)').run('r', 0, 0, JSON.stringify(msg))
            }
        )
        const book = await openArchive(source, wasm)
        try {
            expect((await book.cards[0].rooms[0].load()).message).toEqual([msg])
        } finally {
            await book.close()
        }
    })
    it('keeps Haejeok branch siblings out of the active transcript', async () => {
        const source = sqlArchive(
            "CREATE TABLE system__storage_meta(initialized); INSERT INTO system__storage_meta VALUES(1); CREATE TABLE character__characters(id,name,kind,position); INSERT INTO character__characters VALUES('s','서윤','character',0); CREATE TABLE chat__chats(character_id,id,position,name); INSERT INTO chat__chats VALUES('s','r',0,'눈'); CREATE TABLE chat__messages(chat_id,id,position,role,content_text); INSERT INTO chat__messages VALUES('r','a',0,'char','하나'),('r','b',1,'char','제외'),('r','c',2,'char','둘'); CREATE TABLE chat__branches(chat_id,id,head_message_id); INSERT INTO chat__branches VALUES('r','x','c'); CREATE TABLE chat__active_branches(chat_id,branch_id); INSERT INTO chat__active_branches VALUES('r','x'); CREATE TABLE chat__message_branch_links(chat_id,message_id,parent_message_id); INSERT INTO chat__message_branch_links VALUES('r','a',null),('r','b','a'),('r','c','a')"
        )
        const book = await openArchive(source, wasm)
        try {
            expect((await book.cards[0].rooms[0].load()).message.map((m: any) => m.data)).toEqual(['하나', '둘'])
        } finally {
            await book.close()
        }
    })
})
