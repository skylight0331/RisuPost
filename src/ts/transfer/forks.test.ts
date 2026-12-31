import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { sqliteFixture } from '../../../test/helpers/transferSqlite'
import { catalog, selectedRooms, type Catalog } from './catalog'
import { memoryFile, selectedFolder } from './files'
import { openArchive, readTables } from './open'
import { openDatabase } from './sqlite'
import { projectExtra } from './project'
import { seaTree } from './seaCollections'

const wasm = readFileSync('node_modules/@journeyapps/wa-sqlite/dist/wa-sqlite-async.wasm')
const json = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))
function archive(files: Record<string, Uint8Array>) {
    return { name: 'test', files: new Map(Object.entries(files).map(([name, bytes]) => [name, memoryFile(bytes)])) }
}
async function sqlite(sql: string, seed?: (db: DatabaseSync) => void) {
    return openArchive(archive({ 'risuai.db': sqliteFixture(sql, seed) }), wasm)
}
const nest = `
    CREATE TABLE meta(key,value);
    INSERT INTO meta VALUES ('activeGeneration','"active"');
    CREATE TABLE characters(generation,character_id,name,configured_index,compact_detail);
    CREATE TABLE conversations(generation,character_id,conversation_id,name,configured_index,message_count,compact_detail);
    CREATE TABLE messages(generation,character_id,conversation_id,message_index,message_id,value);
    CREATE TABLE library_roots(generation,raw_value);
    INSERT INTO library_roots VALUES('active',NULL);
    CREATE TABLE root_fields(generation,field,kind,value);
    CREATE TABLE root_members(generation,field,member,value);
    CREATE TABLE bot_presets(generation,configured_index,preset_id,name,image,compact_value);
`
const base = (v: number) =>
    v === 4
        ? `CREATE TABLE system__storage_meta(schema_version,initialized); INSERT INTO system__storage_meta VALUES(4,1);
        CREATE TABLE character__characters(id,name,kind,position);
        CREATE TABLE chat__chats(id,character_id,name,position,bound_persona_id);`
        : `CREATE TABLE ${v === 3 ? 'system_storage_meta' : 'storage_meta'}(schema_version,initialized);
        INSERT INTO ${v === 3 ? 'system_storage_meta' : 'storage_meta'} VALUES(${v},1);
        CREATE TABLE characters(id,name,kind,position);
        CREATE TABLE chats(id,character_id,name,position);`

function names(book: Catalog) {
    return book.extras.map((e) => e.name)
}

describe('one-click fork collections', () => {
    it('resolves active Nest kind-2 members in stored order and isolates malformed, missing and deleted members', async () => {
        const book = await sqlite(nest, (db) => {
            const field = db.prepare('INSERT INTO root_fields VALUES(?,?,?,?)')
            const member = db.prepare('INSERT INTO root_members VALUES(?,?,?,?)')
            field.run('active', 'personas', 2, json(['b', 'a', 'wrong', 'missing', 'bad']))
            field.run('active', 'modules', 2, json(['m']))
            field.run('active', 'appearancePresets', 2, json(['theme']))
            field.run('active', 'loreBook', 0, json([{ id: 'l', name: '자료' }]))
            field.run('active', 'plugins', 2, Buffer.from('invalid'))
            member.run('old', 'personas', 'b', json({ id: 'b', name: '이전 세대' }))
            member.run('active', 'personas', 'a', json({ id: 'a', name: '둘' }))
            member.run('active', 'personas', 'b', json({ id: 'b', name: '하나', personaPrompt: '발표자' }))
            member.run('active', 'personas', 'deleted', json({ id: 'deleted', name: '제외' }))
            member.run('active', 'personas', 'bad', Buffer.from('broken'))
            member.run('active', 'personas', 'wrong', json({ id: 'a', name: '잘못된 ID' }))
            member.run('active', 'modules', 'm', json({ id: 'm', name: '도구', lorebook: [{ key: '항구' }] }))
            member.run('active', 'appearancePresets', 'theme', json({ id: 'theme', name: '새벽' }))
            db.prepare('INSERT INTO bot_presets VALUES(?,?,?,?,?,?)').run(
                'active',
                0,
                'p',
                '설정',
                '',
                JSON.stringify({})
            )
        })
        try {
            expect(names(book)).toEqual(['하나', '둘', '자료', '도구', '설정', '새벽'])
            expect(book.extras[0].raw.personaPrompt).toBe('발표자')
            expect(book.extras[3].raw.lorebook[0].key).toBe('항구')
            expect(book.missing).toBe(3)
        } finally {
            await book.close()
        }
    })

    it('selects exact owner/chat pairs in Nest, including split fields and page indexes', async () => {
        const book = await sqlite(
            nest +
                `
            ALTER TABLE conversations ADD COLUMN external_fields;
            CREATE TABLE record_fields(generation,family,key1,key2,field,field_id,kind,payload);
            CREATE TABLE message_page_indexes(generation,character_id,conversation_id,page_start,message_count);
        `,
            (db) => {
                for (const owner of ['A', 'B']) {
                    db.prepare('INSERT INTO characters VALUES(?,?,?,?,?)').run('active', owner, owner, 0, '{}')
                    for (const id of ['same', 'two']) {
                        const label = owner + id
                        db.prepare('INSERT INTO conversations VALUES(?,?,?,?,?,?,?,?)').run(
                            'active',
                            owner,
                            id,
                            id,
                            0,
                            1,
                            '{}',
                            '["note"]'
                        )
                        db.prepare('INSERT INTO record_fields VALUES(?,?,?,?,?,?,?,?)').run(
                            'active',
                            'conversation',
                            owner,
                            id,
                            'note',
                            1,
                            0,
                            json(label)
                        )
                        db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?)').run(
                            'active',
                            owner,
                            id,
                            0,
                            'm',
                            json({ role: 'char', data: label })
                        )
                        db.prepare('INSERT INTO message_page_indexes VALUES(?,?,?,?,?)').run(
                            'active',
                            owner,
                            id,
                            0,
                            label === 'Btwo' ? 2 : 1
                        )
                    }
                }
            }
        )
        try {
            const rooms = book.cards.flatMap((c) => c.rooms)
            const load = selectedRooms(book, new Set(rooms.map((r) => r.key)))
            for (const room of rooms) {
                const owner = book.cards.find((c) => c.rooms.includes(room)).id
                const label = owner + room.id
                if (label === 'Btwo') await expect(load(room)).rejects.toThrow('missing')
                else expect(await load(room)).toMatchObject({ note: label, message: [{ data: label, chatId: 'm' }] })
            }
        } finally {
            await book.close()
        }
    })

    it('uses Bard/Vault direct canonical files when the sidebar is stale without scanning private or hidden files', async () => {
        const source = archive({
            'index/sidebar.json': json({ characters: [], collections: { personas: ['b', 'a', 'old'], modules: [] } }),
            'personas/a.json': json({ id: 'a', name: '둘' }),
            'personas/b.json': json({ name: '하나' }),
            'personas/c.json': json({ id: 'c', name: '셋' }),
            'personas/broken.json': Buffer.from('{'),
            'personas/wrong.json': json({ id: 'a' }),
            'modules/m.json': json({ id: 'm', name: '모듈' }),
            'modules/trash/prior.json': json({ name: '제외' }),
            'personas/.old.json': json({ name: '제외' }),
            'secrets/credentials.json': Buffer.from('invalid'),
            'settings/plugin-storage.json': Buffer.from('invalid')
        })
        const book = await openArchive(source)
        expect(names(book)).toEqual(['하나', '둘', '셋', '모듈'])
        expect(book.extras[0].id).toBe('b')
        expect(book.missing).toBe(3)
    })

    it('recognizes the save subfolder of a selected portable install', async () => {
        const file = (name: string, data: object) =>
            Object.assign(new Blob([json(data)]), {
                webkitRelativePath: 'install/save/' + name,
                lastModified: 1
            }) as File
        const folder = selectedFolder([
            file('index/sidebar.json', { characters: [] }),
            file('modules/one.json', { name: '설정집' })
        ])
        expect(names(await openArchive(folder))).toEqual(['설정집'])
    })

    it('retains JSON collections and standalone modules and presets from legacy Haejeok', async () => {
        const book = await sqlite(
            base(1) +
                `
            CREATE TABLE settings(key, value_json);
            INSERT INTO settings VALUES ('personas','[{"id":"p","name":"유저","personaPrompt":"화자"}]'), ('secret','bad');
            CREATE TABLE modules(position,module_id,name,data_json);
            INSERT INTO modules VALUES(0,'m','배경','{"description":"무대"}');
            CREATE TABLE bot_presets(position,preset_id,name,data_json);
            INSERT INTO bot_presets VALUES(0,'b','프롬프트','{}');`
        )
        try {
            expect(names(book)).toEqual(['유저', '배경', '프롬프트'])
            expect(book.missing).toBe(0)
        } finally {
            await book.close()
        }
    })

    it.each([3, 4])(
        'reassembles Haejeok v%i trees, prefers full module records and keeps executable fields disabled',
        async (v) => {
            const cur = v === 4,
                prefix = cur ? 'system__' : ''
            const columns = cur ? 'position,member_key' : 'node_order,object_key'
            const fields =
                'node_id,parent_node_id,' + columns + ',value_type,text_value,encoded_text_value,boolean_value'
            const values = cur ? 'system__setting_values' : 'setting_extension_nodes'
            const bodies = cur ? 'system__module_values' : 'module_extension_nodes'
            const type = cur ? 'text' : 'string'
            const sql =
                base(v) +
                `
            CREATE TABLE ${values}(setting_key,${fields});
            CREATE TABLE ${bodies}(module_id,${fields});
            CREATE TABLE ${prefix}module_records(module_id,position);
            INSERT INTO ${prefix}module_records VALUES('real',0),('missing',1);
            CREATE TABLE ${prefix}bot_presets(preset_id,position,name,data);
            INSERT INTO ${prefix}bot_presets VALUES('preset',0,'설정','{}');
            CREATE TABLE system__modules(module_id,position,name,description);
            INSERT INTO system__modules VALUES('real',0,'과거 이름','사본');
            CREATE TABLE system__personas(persona_id,position,name);
            INSERT INTO system__personas VALUES('persona',0,'사본');`
            const book = await sqlite(sql, (db) => {
                const setting = db.prepare('INSERT INTO ' + values + ' VALUES(?,?,?,?,?,?,?,?,?)')
                const mod = db.prepare('INSERT INTO ' + bodies + ' VALUES(?,?,?,?,?,?,?,?,?)')
                setting.run('personas', 0, null, 0, null, 'array', null, null, null)
                setting.run('personas', 1, 0, 0, null, 'object', null, null, null)
                setting.run('personas', 2, 1, 0, 'id', type, 'persona', null, null)
                setting.run('personas', 3, 1, 1, 'name', type, '홍길동', null, null)
                setting.run(
                    'personas',
                    4,
                    1,
                    2,
                    'personaPrompt',
                    cur ? 'encoded-text' : 'string',
                    null,
                    Buffer.from('말투 🏝', 'utf16le').toString('base64'),
                    null
                )
                setting.run('personas', 5, 1, 3, 'largePortrait', 'boolean', null, null, 1)
                mod.run('real', 0, null, 0, null, 'object', null, null, null)
                mod.run('real', 1, 0, 0, 'name', type, '섬', null, null)
                mod.run('real', 2, 0, 1, 'lorebook', 'array', null, null, null)
                mod.run('real', 3, 2, 0, null, 'object', null, null, null)
                mod.run('real', 4, 3, 0, 'key', type, '파도', null, null)
                mod.run('real', 5, 3, 1, 'content', type, '섬의 풍경', null, null)
                mod.run('real', 6, 0, 2, 'lowLevelAccess', 'boolean', null, null, 1)
                mod.run('real', 7, 0, 3, 'cjs', type, 'never-run', null, null)
            })
            try {
                expect(names(book)).toEqual(['홍길동', '섬', '설정'])
                expect(book.extras[0].raw).toMatchObject({ largePortrait: true, personaPrompt: '말투 🏝' })
                const mod = projectExtra(book.extras[1], 'new', () => {
                    throw Error()
                })
                expect(mod).toMatchObject({
                    name: '섬',
                    lorebook: [{ key: '파도', content: '섬의 풍경' }],
                    lowLevelAccess: false,
                    trigger: []
                })
                expect(mod).not.toHaveProperty('cjs')
                expect(book.missing).toBe(1)
            } finally {
                await book.close()
            }
        }
    )

    it('bounds array allocation and rejects cyclic or disconnected trees', () => {
        const root = { node_id: 0, value_type: 'array' }
        expect(() => seaTree([root, { node_id: 1, parent_node_id: 0, position: 1e8, value_type: 'null' }])).toThrow(
            'damaged'
        )
        expect(() => seaTree([root, { node_id: 1, parent_node_id: 1, position: 0, value_type: 'array' }])).toThrow(
            'damaged'
        )
    })

    it('scans each character table once and loads only selected conversations with one bound query per window', async () => {
        const data = sqliteFixture(
            base(4) +
                `
            CREATE TABLE character__emotions(character_id,position,asset,emotion);
            CREATE TABLE character__assets(character_id,position,name,uri,extension,asset_source);
            CREATE TABLE character__lore_entries(character_id,position,primary_key,content);
            CREATE TABLE chat__messages(chat_id,id,position,role,content_text,content_binary);
            CREATE TABLE chat__bookmarks(chat_id,position,message_id,name);`,
            (db) => {
                for (let i = 0; i < 40; i++) {
                    db.prepare('INSERT INTO character__characters VALUES(?,?,?,?)').run(
                        'c' + i,
                        'name' + i,
                        'character',
                        i
                    )
                    db.prepare('INSERT INTO chat__chats VALUES(?,?,?,?,?)').run('r' + i, 'c' + i, '대화', 0, 'persona')
                    db.prepare('INSERT INTO chat__messages VALUES(?,?,?,?,?,?)').run(
                        'r' + i,
                        'm' + i,
                        0,
                        'char',
                        null,
                        Buffer.from('말' + i, 'utf16le')
                    )
                    db.prepare('INSERT INTO chat__bookmarks VALUES(?,?,?,?)').run('r' + i, 0, 'm' + i, '첫 장')
                }
            }
        )
        const source = archive({ 'risuai.db': data })
        const db = await openDatabase(source.files.get('risuai.db'), wasm)
        const original = db.rows.bind(db)
        const queries: string[] = []
        db.rows = (sql, ...args) => {
            queries.push(sql)
            if (sql.includes('chat__messages')) expect(args).not.toContain('r2')
            return original(sql, ...args)
        }
        try {
            const book = await readTables(catalog(source, 'test'), db)
            expect(queries.filter((q) => q.includes('character__assets'))).toHaveLength(1)
            expect(queries.filter((q) => q.includes('chat__messages'))).toHaveLength(0)
            const rooms = book.cards.map((c) => c.rooms[0]).filter((r) => r.id !== 'r2')
            const load = selectedRooms(book, new Set(rooms.map((r) => r.key)))
            for (const room of rooms) {
                const n = room.id.slice(1)
                expect(await load(room)).toMatchObject({
                    id: room.id,
                    bindedPersona: 'persona',
                    message: [{ data: '말' + n }],
                    bookmarks: ['m' + n]
                })
            }
            expect(queries.filter((q) => q.includes('chat__messages'))).toHaveLength(1)
            expect(queries.filter((q) => q.includes('chat__bookmarks'))).toHaveLength(1)
        } finally {
            await db.close()
        }
    })
})
