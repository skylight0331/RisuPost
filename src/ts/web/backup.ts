import { LocalLibrary } from './library'
import { uid, decodeText, encodeText, StaleLibrary, type Entry, type Vault } from './vault'

// A browser backup includes provider credentials. Never download an
// unencrypted dump. Version 1 uses a fresh 128-bit salt per backup, a
// 96-bit IV encoding the frame number, and an authenticated empty last frame.
// All numeric fields in .risuweb are uint32 big endian. Each data frame
// holds complete length-prefixed UTF-8 names and raw values.
const magic = encodeText('RisuPost-Web-1\n')
const headerSize = magic.length + 16
const tag = 16
const batch = 2 * 1024 * 1024
const largest = 256 * 1024 * 1024
const maxKey = 64 * 1024
export type Progress = (done: number, total: number) => void
export class BadBackup extends Error {
    constructor() { super('Invalid or unsupported backup, or incorrect password') }
}
const check = (ok: unknown) => { if (!ok) throw new BadBackup() }
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const rand = () => crypto.getRandomValues(new Uint8Array(16))
const bytes = (size: number) => new Uint8Array(size)
async function derive(password: string, header: Uint8Array) {
    const input = await crypto.subtle.importKey('raw', encodeText(password), 'PBKDF2', false, ['deriveKey'])
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: header.slice(magic.length), iterations: 600_000 },
        input, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
function cipher(header: Uint8Array, index: number) {
    check(index <= 0xffff_ffff)
    const iv = bytes(12)
    view(iv).setUint32(8, index)
    return { name: 'AES-GCM', iv, additionalData: new Uint8Array(header), tagLength: 128 }
}

export async function exportLibrary(store: Vault, password: string, progress?: Progress) {
    if (password.length < 8) throw Error('Password too short')
    const before = await store.meta()
    if (!store.owns(before)) throw new StaleLibrary()
    const rows = await store.entries()
    check(rows.some(r => r.key === 'doc/root'))
    const total = rows.reduce((n, row) => n + row.size, 0)
    const header = new Uint8Array([...magic, ...rand()])
    const key = await derive(password, header)
    const parts: Blob[] = [new Blob([header])]
    let done = 0, frame = 0
    const seal = async (data: Uint8Array<ArrayBuffer>) => {
        const secret = await crypto.subtle.encrypt(cipher(header, frame++), key, data)
        const length = bytes(4)
        view(length).setUint32(0, secret.byteLength)
        parts.push(new Blob([length, secret]))
    }
    for (let i = 0; i < rows.length;) {
        const names: Uint8Array[] = [], keys: string[] = []
        let size = 0
        const start = i
        while (i < rows.length && keys.length < 128) {
            const row = rows[i]
            const name = encodeText(row.key)
            check(name.length > 0 && name.length <= maxKey && row.size <= largest)
            const next = size + name.length + 8 + row.size
            if (size > 0 && next > batch) break
            names.push(name)
            keys.push(row.key)
            size = next
            i++
        }
        const values = await store.read(keys)
        const data = bytes(size)
        let p = 0
        for (let j = 0; j < keys.length; j++) {
            if (!values[j] || rows[start + j].size !== values[j].length) throw new StaleLibrary()
            for (const value of [names[j], values[j]]) {
                view(data).setUint32(p, value.length)
                data.set(value, p + 4)
                p += 4 + value.length
            }
            done += values[j].length
        }
        await seal(data)
        progress?.(done, total)
    }
    const after = await store.meta()
    if (!store.owns(after) || after.revision !== before.revision) throw new StaleLibrary()
    await seal(bytes(0))
    return new Blob(parts, { type: 'application/octet-stream' })
}

async function decrypt(store: Vault, id: string, file: Blob, password: string, progress?: Progress) {
    let offset = 0
    const take = async (size: number) => {
        check(offset + size <= file.size)
        const value = new Uint8Array(await file.slice(offset, offset + size).arrayBuffer())
        check(value.length === size)
        offset += size
        return value
    }
    const header = await take(headerSize)
    check(magic.every((b, i) => header[i] === b))
    const key = await derive(password, header)
    const seen = new Set<string>()
    let frame = 0
    while (true) {
        const length = view(await take(4)).getUint32(0)
        check(length >= tag && length <= largest + maxKey + 8 + tag)
        const secret = await take(length)
        let data: Uint8Array
        try {
            data = new Uint8Array(await crypto.subtle.decrypt(cipher(header, frame++), key, secret))
        } catch { throw new BadBackup() }
        if (!data.length) {
            check(offset === file.size && seen.has('doc/root'))
            break
        }
        const entries: Entry[] = []
        let p = 0
        const field = (limit: number) => {
            check(p + 4 <= data.length)
            const count = view(data).getUint32(p)
            p += 4
            check(count <= limit && p + count <= data.length)
            const value = data.subarray(p, p + count)
            p += count
            return value
        }
        while (p < data.length) {
            const name = decodeText(field(maxKey))
            check(entries.length < 128 && /^(?:doc|file|chat)\//.test(name) && !seen.has(name))
            seen.add(name)
            entries.push({ key: name, value: field(largest) })
        }
        await store.stage(id, entries)
        progress?.(offset, file.size)
    }
}

type Loader = (store: Vault, id: string, file: Blob, password: string, progress?: Progress) => Promise<void>
export type RestorePlan = { id: string, revision: number, characters: number, chats: number, messages: number }

/** Read every referenced body before changing the active library. A wrong
 * password, truncated file, quota error or concurrent edit cannot replace it. */
export async function prepareRestore(store: Vault, file: Blob, password: string, progress?: Progress, loader: Loader = decrypt) {
    const before = await store.meta()
    if (!store.owns(before) || before.staging) throw new StaleLibrary()
    const id = uid()
    try {
        await loader(store, id, file, password, progress)
        const lib = new LocalLibrary(store)
        const db = await lib.readDatabase(id)
        if (!db) throw new BadBackup()
        let chats = 0, messages = 0
        for (const stub of db.nodeOnlyArchivedCharacters ?? []) {
            const archived = await lib.readCharacter(stub.chaId, id)
            if (!archived || archived.chats.length !== stub.chatIds.length ||
                archived.chats.some((chat, i) => chat.id !== stub.chatIds[i])) throw new BadBackup()
            db.characters.push(archived)
        }
        for (const char of db.characters) {
            for (const ref of char.chats) {
                const chat = await lib.readChat(char.chaId, ref.id, id)
                if (!chat) throw new BadBackup()
                messages += chat.message.length
                chats++
            }
        }
        const after = await store.meta()
        if (!store.owns(after) || before.revision !== after.revision || after.staging !== id) throw new StaleLibrary()
        return { id, revision: before.revision, characters: db.characters.length, chats, messages } satisfies RestorePlan
    } catch (error) {
        await store.discard(id).catch(() => {})
        throw error
    }
}
