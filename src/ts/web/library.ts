import type { Database, Chat, character } from '../storage/databaseTypes'
import { infoFromMessages } from '../chatManage/chatManage'
import type { ChatStub } from '../storage/chatStub'
import type { toSaveType } from '../storage/risuSave'
import { chatToStub } from '../storage/chatStub'
import { createLocalMessageVersions } from '../storage/chatFingerprint'
import { decodeText, encodeText, vault, type Vault, type Change, type Entry } from './vault'

/** Keep chat payloads out of the boot document. Only changed blocks are
 * written. Documents, message blocks and deletes commit atomically. */
export const blockSize = 512
const rootKey = 'doc/root'
const groups = ['botPresets', 'modules', 'plugins', 'pluginCustomStorage'] as const
export const charKey = (id: string) => 'doc/c/' + encodeURIComponent(id)
export const roomsPrefix = (id: string) => 'chat/' + encodeURIComponent(id) + '/'
export const chatPrefix = (chaId: string, id: string) => roomsPrefix(chaId) + encodeURIComponent(id) + '/'
export const blockKey = (prefix: string, index: number) => prefix + 'part-' + String(index).padStart(8, '0')
const plain = (value: unknown) => encodeText(JSON.stringify(value))
const parse = <T>(bytes: Uint8Array): T => JSON.parse(decodeText(bytes))
type Root = { version: 1, ids: string[], settings: Partial<Database> }
type Body = { count: number, chat: Omit<Chat, 'message'> }
type Versions = Map<string, number[]>
type LibraryStore = Pick<Vault, 'read' | 'readPrefix' | 'library' | 'write'>

export function assembleChat(rows: Entry[], chaId: string, id: string): Chat | null {
    if (!rows.length) return null
    const prefix = chatPrefix(chaId, id)
    const parts = new Map(rows.map(e => [e.key, e.value]))
    const header = parts.get(prefix + 'head')
    if (!header) throw Error('Missing chat header')
    const { chat, count } = parse<Body>(header)
    if (!chat || chat.id !== id || chat._placeholder || !Number.isSafeInteger(count) || count < 0 ||
        parts.size !== Math.ceil(count / blockSize) + 1) throw Error('Invalid chat header')
    const message: Chat['message'] = []
    for (let start = 0; start < count; start += blockSize) {
        const value = parts.get(blockKey(prefix, start / blockSize))
        if (!value) throw Error('Missing message block')
        const block = parse<Chat['message']>(value)
        if (!Array.isArray(block) || block.length !== Math.min(count - start, blockSize) ||
            block.some(m => !m || typeof m.data !== 'string')) throw Error('Invalid message block')
        message.push(...block)
    }
    return { ...chat, message }
}

function remember(target: Versions, key: string, rows: number[]) {
    target.delete(key)
    target.set(key, rows)
    let total = 0
    for (const list of target.values()) total += list.length
    while (target.size > 1 && (target.size > 16 || total > 60_000)) {
        const first = target.keys().next().value!
        total -= target.get(first)!.length
        target.delete(first)
    }
}

function planChat(chaId: string, chat: Chat, previous: Versions, versionOf: ReturnType<typeof createLocalMessageVersions>) {
    const { message, ...meta } = chat
    if (!chaId || !chat.id || !Array.isArray(message) || chat._placeholder || (chat as any)._stub) throw Error('Cannot save a partial chat')
    const prefix = chatPrefix(chaId, chat.id)
    const before = previous.get(prefix)
    const current = versionOf(message)
    const { userMessages, firstMessageAt, lastMessageAt } = infoFromMessages(message)
    const stats = { userMessages, firstMessageAt, lastMessageAt, chars: message.reduce((n, m) => n + (m?.data?.length ?? 0), 0) }
    const rows: Change[] = [{ key: prefix + 'head', value: plain({ count: message.length, chat: meta, stats }) }]
    for (let start = 0; start < message.length; start += blockSize) {
        const end = Math.min(start + blockSize, message.length)
        if (before && end === Math.min(start + blockSize, before.length)) {
            let at = start
            while (at < end && before[at] === current[at]) at++
            if (at === end) continue
        }
        rows.push({ key: blockKey(prefix, start / blockSize), value: plain(message.slice(start, end)) })
    }
    for (let i = Math.ceil(message.length / blockSize); i < Math.ceil((before?.length ?? 0) / blockSize); i++) {
        rows.push({ key: blockKey(prefix, i) })
    }
    // When no matching in-memory baseline exists replace the entire prefix.
    return { rows, clear: !before, prefix, current }
}

function requiredId(value: unknown, seen: Set<string>) {
    if (typeof value !== 'string' || !value || seen.has(value)) throw Error('Invalid or duplicate library id')
    seen.add(value)
    return value
}

function readDocuments(entries: Entry[]) {
    const docs = new Map(entries.map(e => [e.key, e.value]))
    if (!docs.size) return null
    const root = docs.get(rootKey)
    if (!root) throw Error('Library settings are missing')
    const { version, ids, settings } = parse<Root>(root)
    if (version !== 1 || !Array.isArray(ids) || !settings || typeof settings !== 'object') throw Error('Unsupported library format')
    const characters = ids.map(id => {
        const bytes = docs.get(charKey(id))
        if (!bytes) throw Error('Missing character record')
        const item = parse<Database['characters'][number]>(bytes)
        if (item.chaId !== id || !Array.isArray(item.chats)) throw Error('Invalid character record')
        return item
    })
    const db = { ...settings, characters } as Database
    for (const key of groups) {
        const bytes = docs.get('doc/' + key)
        if (bytes) db[key] = parse<any>(bytes)
    }
    return db
}

export class LocalLibrary {
    private readonly versionOf = createLocalMessageVersions()
    private readonly versions: Versions = new Map()
    private known = new Map<string, Set<string>>()
    private tail: Promise<void> = Promise.resolve()

    constructor(private readonly store: LibraryStore) {}

    async readDatabase(library = this.store.library) {
        // Archived/trash character bodies stay out of memory on boot.
        const [root] = await this.store.read([rootKey], library)
        if (!root) {
            if ((await this.store.readPrefix('doc/', library)).length) throw Error('Library settings are missing')
            return null
        }
        const parsed = parse<Root>(root)
        if (parsed.version !== 1 || !Array.isArray(parsed.ids)) throw Error('Unsupported library')
        const keys = [...groups.map(k => 'doc/' + k), ...parsed.ids.map(charKey)]
        const records = await this.store.read(keys, library)
        const db = readDocuments([{ key: rootKey, value: root },
            ...records.flatMap((value, i) => value ? [{ key: keys[i], value }] : [])])!
        const known = new Map<string, Set<string>>()
        const ids = new Set<string>()
        for (const char of db.characters) {
            requiredId(char.chaId, ids)
            const chats = new Set<string>()
            for (const chat of char.chats) {
                requiredId(chat.id, chats)
                if ((chat as unknown as ChatStub)._stub !== true) throw Error('Invalid chat reference')
            }
            known.set(char.chaId, chats)
        }
        for (const archived of db.nodeOnlyArchivedCharacters ?? []) {
            requiredId(archived.chaId, ids)
            const chats = new Set<string>()
            for (const id of archived.chatIds) requiredId(id, chats)
            known.set(archived.chaId, chats)
        }
        if (library === this.store.library) this.known = known
        return db
    }

    async readCharacter(id: string, library = this.store.library) {
        const [data] = await this.store.read([charKey(id)], library)
        if (!data) return null
        const char = parse<character>(data)
        if (char.chaId !== id || !Array.isArray(char.chats) || char.chats.some(c => !(c as any)?._stub)) throw Error('Invalid character')
        return char
    }

    async readChat(chaId: string, id: string, library = this.store.library) {
        const key = chatPrefix(chaId, id)
        const chat = assembleChat(await this.store.readPrefix(key, library), chaId, id)
        if (chat && library === this.store.library) remember(this.versions, key, this.versionOf(chat.message))
        return chat
    }

    private queue(save: () => Promise<void>) {
        const op = this.tail.then(save)
        this.tail = op.catch(() => {})
        return op
    }

    saveChat(chaId: string, id: string, chat: Chat) {
        return this.queue(async () => {
            if (chat.id !== id) throw Error('Chat id changed')
            const plan = planChat(chaId, chat, this.versions, this.versionOf)
            await this.store.write(plan.rows, plan.clear ? [plan.prefix] : [])
            remember(this.versions, plan.prefix, plan.current)
        })
    }

    save(db: Database, changed?: toSaveType) {
        return this.queue(async () => {
            const { characters = [], botPresets, modules, plugins, pluginCustomStorage, ...settings } = db
            const dirty = new Set(changed?.character)
            const edited = new Set((changed?.chat ?? []).map(([c, id]) => chatPrefix(c, id)))
            for (const [c] of changed?.chat ?? []) dirty.add(c)
            const rows: Change[] = []
            const drop: string[] = []
            const ids = new Set<string>()
            const next = new Map<string, Set<string>>()
            const updated = new Map<string, number[]>()
            for (const char of characters) {
                const chaId = requiredId(char.chaId, ids)
                const known = this.known.get(chaId)
                const chats = new Set<string>()
                next.set(chaId, chats)
                let write = !changed || !known || dirty.has(chaId) || char.chats.length !== known.size
                for (const chat of char.chats) {
                    const id = requiredId(chat.id, chats)
                    const key = chatPrefix(chaId, id)
                    if (!known?.has(id)) write = true
                    if (chat._placeholder || (chat as any)._stub) {
                        if (!known?.has(id)) throw Error('Cannot save unknown chat reference')
                        continue
                    }
                    if (changed && known?.has(id) && !edited.has(key)) continue
                    const plan = planChat(chaId, chat, this.versions, this.versionOf)
                    for (const row of plan.rows) rows.push(row)
                    if (plan.clear) drop.push(key)
                    updated.set(key, plan.current)
                }
                if (write) rows.push({ key: charKey(chaId), value: plain({ ...char, chats: char.chats.map(chatToStub) }) })
            }
            // Deactivate, restore and permanently delete by editing the
            // same root pointer as the active list. Bodies survive moves
            // and are only removed when absent from BOTH lists.
            for (const stub of db.nodeOnlyArchivedCharacters ?? []) {
                const retained = this.known.get(stub.chaId)
                if (!retained || next.has(stub.chaId) || !Array.isArray(stub.chatIds) ||
                    stub.chatIds.length !== retained.size || stub.chatIds.some(id => !retained.has(id)))
                    throw Error('Invalid archived character')
                next.set(stub.chaId, retained)
            }
            for (const [chaId, chats] of this.known) {
                const live = next.get(chaId)
                if (!live) rows.push({ key: charKey(chaId) })
                for (const id of chats) if (!live?.has(id)) drop.push(chatPrefix(chaId, id))
            }
            rows.push({ key: rootKey, value: plain({ version: 1, settings, ids: [...ids] }) })
            const collection = { botPresets, modules, plugins, pluginCustomStorage }
            for (const key of groups) {
                if (changed && !changed[key === 'botPresets' ? 'botPreset' : key]) continue
                const value = collection[key]
                rows.push({ key: 'doc/' + key, value: value == null ? undefined : plain(value) })
            }
            await this.store.write(rows, drop)
            for (const key of drop) this.versions.delete(key)
            for (const [key, current] of updated) remember(this.versions, key, current)
            this.known = next
        })
    }
}

export const webLibrary = new LocalLibrary(vault)
