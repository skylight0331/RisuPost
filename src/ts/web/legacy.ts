// Import the single-file export of the RisuPost server, locally. Parse
// entry locations first so sidecars can precede OR follow their images.
// Refuse partial or unsupported archives instead of dropping content.
import { Unpackr } from 'msgpackr/index-no-eval'
import { encodeStorageKeyComponent } from '../storage/persistentKv'
import type { Database } from '../storage/databaseTypes'
import { BadBackup, type Progress } from './backup'
import { LocalLibrary } from './library'
import { decodeText, encodeText, uid, type Entry, type Vault } from './vault'

const limit = 256 * 1024 * 1024
const header = encodeText('\0RISUSAVE\0')
const json = (data: unknown) => encodeText(JSON.stringify(data))

async function unpack(source: Blob) {
    const prefix = new Uint8Array(await source.slice(0, 11).arrayBuffer())
    if (!header.every((b,i) => prefix[i] === b) || ![7,8,9].includes(prefix[10])) throw new BadBackup()
    const payload = source.slice(11)
    let body: Uint8Array
    if (prefix[10] === 7) body = new Uint8Array(await payload.arrayBuffer())
    else {
        const stream = payload.stream().pipeThrough(new DecompressionStream('gzip'))
        const reader = stream.getReader()
        const parts: Uint8Array<ArrayBuffer>[] = []
        let length = 0
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            length += value.length
            if (length > limit) { await reader.cancel(); throw new BadBackup() }
            parts.push(value)
        }
        body = new Uint8Array(await new Blob(parts).arrayBuffer())
    }
    const db: Database = new Unpackr({ int64AsType: 'number', useRecords: false }).decode(body)
    if (!db || !Array.isArray(db.characters) || db.nodeOnlyArchivedCharacters?.length ||
        (db.plugins != null && !Array.isArray(db.plugins)) || (db.modules != null && !Array.isArray(db.modules))) throw new BadBackup()
    for (const c of db.characters) {
        if (!c || (c as any).type === 'group' || c.coldstorage || c.coldStoragedChats?.length || !Array.isArray(c.chats)) throw new BadBackup()
        if (!c.chaId) c.chaId = uid()
        for (const chat of c.chats) {
            if (!chat || !Array.isArray(chat.message) || chat._placeholder || (chat as any)._stub) throw new BadBackup()
            if (!chat.id) chat.id = uid()
        }
    }
    // Imported scripts must not run automatically on first launch.
    for (const plugin of db.plugins ?? []) {
        plugin.enabled = false
        plugin.nodeOnlyFullStorageAccess = false
    }
    db.customCSS = ''
    db.didFirstSetup = true
    db.nodeOnlyServerSideRequests = false
    return db
}

async function table(file: Blob) {
    const entries = new Map<string, Blob>()
    let offset = 0
    const take = async (max: number) => {
        if (offset + 4 > file.size) throw new BadBackup()
        const n = new DataView(await file.slice(offset, offset + 4).arrayBuffer()).getUint32(0, true)
        offset += 4
        if (n > max || offset + n > file.size) throw new BadBackup()
        const part = file.slice(offset, offset + n)
        offset += n
        return part
    }
    while (offset < file.size) {
        const name = decodeText(new Uint8Array(await (await take(4096)).arrayBuffer()))
        if (!name || /[\0\\]/.test(name) || name === 'encryption.risudat' || entries.has(name) ||
            name.split('/').some(s => !s || s === '.' || s === '..') || entries.size >= 200_000) throw new BadBackup()
        entries.set(name, await take(limit))
    }
    if (!entries.has('database.risudat')) throw new BadBackup()
    return entries
}

async function inlay(name: string, file: Blob, entries: Map<string, Blob>) {
    const match = /^inlay\/([\w-]+)(?:\.([\w]+))?$/.exec(name)
    if (!match) throw new BadBackup()
    const [, id, ext] = match
    const sidecar = entries.get('inlay_sidecar/' + id) ?? entries.get('inlay_info/' + id)
    if (sidecar && sidecar.size > 2_000_000) throw new BadBackup()
    const info = sidecar ? JSON.parse(await sidecar.text()) : {}
    let data: string
    if (!ext) {
        const legacy = JSON.parse(await file.text())
        if (!legacy || typeof legacy.data !== 'string') throw new BadBackup()
        info.name ??= legacy.name
        info.type ??= legacy.type
        info.ext ??= legacy.ext
        info.height ??= legacy.height
        info.width ??= legacy.width
        data = legacy.data
    } else {
        const type = info.type ?? (/^(mp4|webm|mov)$/i.test(ext) ? 'video' : /^(mp3|wav|ogg|flac|m4a)$/i.test(ext) ? 'audio' : 'image')
        const suffix = ext === 'jpg' ? 'jpeg' : ext === 'mp3' ? 'mpeg' : ext
        if (!['signature','video','image','audio'].includes(type)) throw new BadBackup()
        info.type = type
        info.ext = ext
        data = type === 'signature' ? await file.text()
            : 'data:' + type + '/' + suffix + ';base64,' + Buffer.from(await file.arrayBuffer()).toString('base64')
    }
    const meta = { name: info.name ?? id, ext: info.ext, width: info.width, height: info.height, type: info.type ?? 'image' }
    return [{ key: 'file/inlay/' + id, value: json({ ...meta, data }) }, { key: 'file/inlay_info/' + id, value: json(meta) }]
}

export async function importBin(store: Vault, id: string, file: Blob, _password: string, progress?: Progress) {
    try {
        const entries = await table(file)
        const source = entries.get('database.risudat')!
        const db = await unpack(source)
        let done = 0
        const cached = new Set<string>()
        const save = async (rows: Entry[]) => {
            for (const row of rows) {
                if (!row.value || row.value.length > limit || cached.has(row.key)) throw new BadBackup()
                cached.add(row.key)
            }
            await store.stage(id, rows)
        }
        for (const [name, blob] of entries) {
            if (name.startsWith('inlay/')) await save(await inlay(name, blob, entries))
            else if (name !== 'database.risudat' && !/^(inlay_sidecar|inlay_info|inlay_thumb)\//.test(name)) {
                const key = !name.includes('/') ? 'assets/' + name : name
                if (!/^(?:inlay_meta|assets)\/[^/]+$/.test(key)) throw new BadBackup()
                await save([{ key: 'file/' + key, value: new Uint8Array(await blob.arrayBuffer()) }])
            }
            done += blob.size
            progress?.(done, file.size)
        }
        for (const [k, value] of Object.entries(db.pluginCustomStorage ?? {})) {
            await save([{ key: 'file/plugin-storage/' + encodeStorageKeyComponent(k), value: json(value) }])
        }
        db.pluginCustomStorage = {}
        const lib = new LocalLibrary({ library: id, read: store.read.bind(store), readPrefix: store.readPrefix.bind(store),
            write: async items => {
                let result: Awaited<ReturnType<Vault['stage']>>
                for (let n = 0; n < items.length; n += 32) {
                    const rows = items.slice(n, n + 32) as Entry[]
                    result = await store.stage(id, rows.filter(x => x.value != null))
                }
                return result
            }
        })
        await lib.save(db)
    } catch (e) {
        if ((e as Error)?.name === 'QuotaExceededError') throw e
        throw new BadBackup()
    }
}
