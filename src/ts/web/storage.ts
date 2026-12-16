import { forgetMedia } from './media'
import { NodeStorage, CharacterArchiveError, type ArchiveBatchResult } from '../storage/nodeStorage'
import { webLibrary, roomsPrefix, charKey, LocalLibrary } from './library'
import { webError } from './standalone'
import { decodeText, vault, type Entry } from './vault'

const prefix = 'file/'
const pluginPrefix = 'plugin-storage/'
const fileKey = (key: string) => prefix + key
const pluginName = (key: string) => {
    const raw = key.slice(pluginPrefix.length).replaceAll('-', '+').replaceAll('_', '/')
    return Buffer.from(raw, 'base64').toString('utf-8')
}

/** The remaining server-only commands fail locally. In particular there is
 * no HTTP authentication, synchronization token or server fallback. */
export class BrowserStorage extends NodeStorage {
    constructor() { super(async () => { throw Error(webError()) }) }

    override async createAuth() { return '' }
    override getSessionId() { return vault.writer }
    override async getWriterLockState(): Promise<'active' | 'stale'> {
        return vault.owns(await vault.meta()) ? 'active' : 'stale'
    }
    override async claimWriterLock() { return vault.owns(await vault.meta()) }

    override async getItem(key: string): Promise<Buffer> {
        const value = await vault.readOne(fileKey(key))
        return value ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : null
    }
    override async keys(key = '') {
        return (await vault.entries(fileKey(key))).map(row => row.key.slice(prefix.length))
    }
    override async setItem(key: string, value: Uint8Array) { await this.setItems([{ key, value }]) }
    override async removeItem(key: string) { await vault.write([{ key: fileKey(key) }]); forgetMedia(key) }
    override async setItems(entries: Entry[]) {
        await vault.write(entries.map(row => ({ key: fileKey(row.key), value: row.value })))
        for (const row of entries) forgetMedia(row.key)
    }
    override async getItems(keys: string[]) {
        const bytes = await vault.read(keys.map(fileKey))
        return bytes.flatMap((row, i) => row ? [{ key: keys[i], value: Buffer.from(row.buffer, row.byteOffset, row.byteLength) }] : [])
    }

    override async getPluginStorageIndex() {
        const items = await vault.entries(fileKey(pluginPrefix))
        return { migrated: true, entries: items.map(r => ({ key: pluginName(r.key.slice(prefix.length)), size: r.size })) }
    }
    override async getPluginStorageAll(onEntry: (key: string, text: string) => void) {
        const names = await this.keys(pluginPrefix)
        for (let i = 0; i < names.length; i += 32) {
            for (const row of await this.getItems(names.slice(i, i + 32))) onEntry(pluginName(row.key), decodeText(row.value))
        }
    }
    override async archiveCharacter(id: string) {
        const item = await webLibrary.readCharacter(id)
        if (!item) throw new CharacterArchiveError('ARCHIVE_MISSING', 'Unknown character')
        const { chaId, name, image, nickname, tags, creation_date, lastInteraction } = item
        const chatIds = item.chats.map(c => c.id)
        const files = await vault.entries(roomsPrefix(chaId))
        const bytes = (await vault.readOne(charKey(id))).length + files.reduce((sum, r) => sum + r.size, 0)
        return { chaId, name, image, nickname, tags, creation_date, lastInteraction, archivedAt: Date.now(),
            chatIds, chatCount: chatIds.length, bytes }
    }
    override async archiveCharacters(ids: string[]): Promise<ArchiveBatchResult[]> {
        const result: ArchiveBatchResult[] = []
        for (const chaId of ids) {
            try { result.push({ chaId, ok: true, stub: await this.archiveCharacter(chaId) }) }
            catch { result.push({ chaId, ok: false, code: 'ARCHIVE_MISSING', error: 'Could not read character' }) }
        }
        return result
    }
    override async activateCharacter(id: string) {
        const item = await webLibrary.readCharacter(id)
        if (!item) throw new CharacterArchiveError('ARCHIVE_MISSING', 'Unknown character')
        return item
    }
    override async deleteArchivedCharacter(_id: string) {
        // The caller now removes the stub. LocalLibrary.save commits that
        // removal together with all owned chat bodies in a single write.
        if (!vault.owns(await vault.meta())) throw Error('Storage changed')
    }
    override async fetchArchivedCharactersInline() {
        const lib = new LocalLibrary(vault)
        const db = await lib.readDatabase()
        const result = []
        for (const stub of db?.nodeOnlyArchivedCharacters ?? []) {
            const item = await this.activateCharacter(stub.chaId)
            for (let i = 0; i < item.chats.length; i++) {
                const chat = await lib.readChat(stub.chaId, item.chats[i].id)
                if (!chat) throw Error('Missing archived chat')
                item.chats[i] = chat
            }
            if (stub.trashedAt) item.trashTime = stub.trashedAt
            result.push(item)
        }
        return result
    }

    override async fetchInlayReferences() {
        const refCounts: Record<string, number> = Object.create(null)
        let totalMessages = 0
        const before = await vault.meta()
        if (!vault.owns(before)) throw Error('Storage changed')
        // Read one block at a time, including rooms not loaded in this tab.
        // Keep the scan conservative for nested swipes, pinned art and drafts.
        for (const prefix of ['chat/', 'file/drafts/', 'doc/c/']) {
            const rows = await vault.entries(prefix)
            for (const row of rows) {
                const value = await vault.readOne(row.key)
                if (!value) throw Error('Storage changed')
                const body = decodeText(value)
                if (prefix === 'chat/' && row.key.endsWith('/head')) totalMessages += JSON.parse(body).count
                for (const hit of body.matchAll(/\{\{(?:inlay|inlayed|inlayeddata)::([^{}"]+?)\}\}/g)) {
                    refCounts[hit[1]] = (refCounts[hit[1]] ?? 0) + 1
                }
            }
        }
        const after = await vault.meta()
        if (!vault.owns(after) || before.revision !== after.revision) throw Error('Storage changed. Please retry.')
        return { refCounts, totalMessages, scannedAt: Date.now() }
    }

    override async fetchChatContent(chaId: string, _index: number, id: string) {
        return webLibrary.readChat(chaId, id)
    }
    override async saveChatContent(chaId: string, _index: number, id: string, chat: any) {
        return webLibrary.saveChat(chaId, id, chat)
    }
}
