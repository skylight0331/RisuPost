// Import the single-file `.bin` export of RisuPost / upstream RisuAI locally
// in the standalone web edition. Uses a sequential buffered offset scanner
// (avoiding 3xN micro-slicing), fixes zlib (0x08) decompression, supports
// RisuSave v2 (`RISUSAVE\0`) block databases, batches IndexedDB staging writes,
// and checks browser storage quota up front.
import { decompressSync, gunzipSync } from 'fflate'
import { Unpackr } from 'msgpackr/index-no-eval'
import { encodeStorageKeyComponent } from '../storage/persistentKv'
import type { Database } from '../storage/databaseTypes'
import { BadBackup, type Progress } from './backup'
import { LocalLibrary } from './library'
import { decodeText, encodeText, StaleLibrary, uid, type Entry, type Vault } from './vault'

const maxSingleEntry = 1024 * 1024 * 1024 // 1 GiB per single entry in browser RAM
const maxBase64InlayBytes = 128 * 1024 * 1024 // 128 MiB cap for base64-inlined inlays
const scanWindow = 4 * 1024 * 1024 // 4 MiB sequential header scanner window
const stageBatchRows = 32
const stageBatchBytes = 8 * 1024 * 1024
const legacyHeader = encodeText('\0RISUSAVE\0')
const v2Header = encodeText('RISUSAVE\0')
const json = (data: unknown) => encodeText(JSON.stringify(data))
const forbiddenRootKeys = new Set(['__proto__', 'constructor', 'prototype'])

export class EncryptedBackupError extends BadBackup {
    constructor() {
        super()
        this.message = 'Encrypted RisuAI web backup (encryption.risudat) cannot be imported directly.'
        this.name = 'EncryptedBackupError'
    }
}

type EntrySpan = { offset: number, size: number }

async function inflateStream(blob: Blob, format: 'gzip' | 'deflate'): Promise<Uint8Array> {
    if (typeof DecompressionStream !== 'undefined') {
        try {
            const stream = blob.stream().pipeThrough(new DecompressionStream(format))
            const reader = stream.getReader()
            const parts: Uint8Array<ArrayBuffer>[] = []
            let length = 0
            while (true) {
                const { done, value } = await reader.read()
                if (done) break
                length += value.length
                if (length > maxSingleEntry) {
                    await reader.cancel()
                    throw new BadBackup()
                }
                parts.push(value)
            }
            return new Uint8Array(await new Blob(parts).arrayBuffer())
        } catch (err) {
            if (err instanceof BadBackup) throw err
            // Fall through to fflate (handles raw deflate / non-standard zlib headers)
        }
    }
    const raw = new Uint8Array(await blob.arrayBuffer())
    return decompressSync(raw)
}

function decodeV2Blocks(bytes: Uint8Array): Database {
    const db: Record<string, any> = {}
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let off = v2Header.length
    let sawRoot = false
    while (off < bytes.length) {
        if (off + 7 > bytes.length) throw new BadBackup()
        const ty = bytes[off]
        const compressed = bytes[off + 1] === 1
        const nl = bytes[off + 2]
        const nameEnd = off + 3 + nl
        if (nameEnd + 4 > bytes.length) throw new BadBackup()
        const len = view.getUint32(nameEnd, true)
        const start = nameEnd + 4
        if (start + len > bytes.length) throw new BadBackup()
        off = start + len
        if (ty === 6 || ty === 3) {
            // REMOTE (6) and standalone CHAT (3) blocks require external files
            // or merging that standalone browser import cannot safely drop.
            throw new BadBackup()
        }
        if (ty === 12) continue // upstream SaveKV metadata
        if (ty !== 1 && ty !== 2 && ty !== 4 && ty !== 5 && ty !== 7 && ty !== 8 && ty !== 9 && ty !== 10 && ty !== 11) {
            continue
        }
        let payload = bytes.subarray(start, start + len)
        if (compressed) {
            try { payload = gunzipSync(payload) } catch { payload = decompressSync(payload) }
        }
        if (!payload.length && ty === 11) continue
        const parsed = JSON.parse(decodeText(payload))
        switch (ty) {
            case 1:
                sawRoot = true
                if (parsed && typeof parsed === 'object') {
                    for (const [k, v] of Object.entries(parsed)) {
                        if (!db[k] && !k.startsWith('__') && !forbiddenRootKeys.has(k)) db[k] = v
                    }
                }
                break
            case 2:
            case 7:
                if (!Array.isArray(db.characters)) db.characters = []
                db.characters.push(parsed)
                break
            case 4: db.botPresets = parsed; break
            case 5: db.modules = parsed; break
            case 8: {
                const key = typeof parsed?.key === 'string' ? parsed.key : ''
                if (!key || key.startsWith('__') || forbiddenRootKeys.has(key)) break
                db[key] = parsed.data
                break
            }
            case 9: db.plugins = parsed; break
            case 10: db.loadouts = parsed; break
            case 11: db.pluginCustomStorage = parsed; break
        }
    }
    if (!sawRoot) throw new BadBackup()
    if (!Array.isArray(db.characters)) db.characters = []
    if (!Array.isArray(db.botPresets)) db.botPresets = []
    return db as Database
}

export async function unpackLegacyDatabase(source: Blob): Promise<Database> {
    const headLen = Math.min(11, source.size)
    const prefix = new Uint8Array(await source.slice(0, headLen).arrayBuffer())
    let db: Database
    if (prefix.length >= v2Header.length && v2Header.every((b, i) => prefix[i] === b)) {
        db = decodeV2Blocks(new Uint8Array(await source.arrayBuffer()))
    } else if (prefix.length >= 11 && legacyHeader.every((b, i) => prefix[i] === b) && [7, 8, 9].includes(prefix[10])) {
        const payload = source.slice(11)
        let body: Uint8Array
        if (prefix[10] === 7) {
            body = new Uint8Array(await payload.arrayBuffer())
        } else if (prefix[10] === 8) {
            // 0x08 is RFC 1950 zlib (`fflate.compressSync`), NOT gzip.
            body = await inflateStream(payload, 'deflate')
        } else {
            body = await inflateStream(payload, 'gzip')
        }
        db = new Unpackr({ int64AsType: 'number', useRecords: false }).decode(body)
    } else {
        throw new BadBackup()
    }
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

/**
 * Scans the `.bin` archive sequentially using a 4 MiB sliding window buffer
 * (instead of 3xN tiny `file.slice()` calls) and records lightweight byte
 * spans `{ offset, size }` without pinning hundreds of thousands of Blobs.
 */
async function scanTable(file: Blob): Promise<Map<string, EntrySpan>> {
    const entries = new Map<string, EntrySpan>()
    let filePos = 0
    let winStart = 0
    let win = new Uint8Array(0)

    const ensure = async (need: number) => {
        if (filePos + need > file.size) throw new BadBackup()
        if (filePos >= winStart && filePos + need <= winStart + win.length) return
        const end = Math.min(file.size, filePos + Math.max(scanWindow, need))
        win = new Uint8Array(await file.slice(filePos, end).arrayBuffer())
        winStart = filePos
        if (win.length < need) throw new BadBackup()
    }

    const readU32 = async (): Promise<number> => {
        await ensure(4)
        const rel = filePos - winStart
        const v = new DataView(win.buffer, win.byteOffset + rel, 4).getUint32(0, true)
        filePos += 4
        return v
    }

    while (filePos < file.size) {
        const nameLen = await readU32()
        if (nameLen === 0 || nameLen > 4096) throw new BadBackup()
        await ensure(nameLen)
        const rel = filePos - winStart
        const name = decodeText(win.subarray(rel, rel + nameLen))
        filePos += nameLen
        if (name === 'encryption.risudat') throw new EncryptedBackupError()
        if (!name || /[\0\\]/.test(name) || entries.has(name) ||
            name.split('/').some(s => !s || s === '.' || s === '..')) throw new BadBackup()
        const dataLen = await readU32()
        if (dataLen > maxSingleEntry || filePos + dataLen > file.size) throw new BadBackup()
        entries.set(name, { offset: filePos, size: dataLen })
        filePos += dataLen
    }
    if (!entries.has('database.risudat')) throw new BadBackup()
    return entries
}

function sliceSpan(file: Blob, span: EntrySpan): Blob {
    return file.slice(span.offset, span.offset + span.size)
}

async function inlay(name: string, file: Blob, span: EntrySpan, entries: Map<string, EntrySpan>) {
    const match = /^inlay\/([\w-]+)(?:\.([\w]+))?$/.exec(name)
    if (!match) throw new BadBackup()
    const [, id, ext] = match
    const sidecarSpan = entries.get('inlay_sidecar/' + id) ?? entries.get('inlay_info/' + id)
    if (sidecarSpan && sidecarSpan.size > 2_000_000) throw new BadBackup()
    const info = sidecarSpan ? JSON.parse(await sliceSpan(file, sidecarSpan).text()) : {}
    const entryBlob = sliceSpan(file, span)
    let data: string
    if (!ext) {
        const legacy = JSON.parse(await entryBlob.text())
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
        if (!['signature', 'video', 'image', 'audio'].includes(type)) throw new BadBackup()
        info.type = type
        info.ext = ext
        if (type !== 'signature' && span.size > maxBase64InlayBytes) throw new BadBackup()
        data = type === 'signature' ? await entryBlob.text()
            : 'data:' + type + '/' + suffix + ';base64,' + Buffer.from(await entryBlob.arrayBuffer()).toString('base64')
    }
    const meta = { name: info.name ?? id, ext: info.ext, width: info.width, height: info.height, type: info.type ?? 'image' }
    return [{ key: 'file/inlay/' + id, value: json({ ...meta, data }) }, { key: 'file/inlay_info/' + id, value: json(meta) }]
}

export async function importBin(store: Vault, id: string, file: Blob, _password: string, progress?: Progress) {
    // Pre-check browser IndexedDB storage quota before doing minutes of work
    // on a multi-GB `.bin` that cannot physically fit inside browser storage.
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
        try {
            const est = await navigator.storage.estimate()
            if (typeof est.quota === 'number' && typeof est.usage === 'number') {
                const free = Math.max(0, est.quota - est.usage)
                if (file.size > free) {
                    const err = new DOMException(
                        `Browser storage quota (${Math.round(free / 1024 / 1024)} MB free) is too small for this ${(file.size / 1024 / 1024 / 1024).toFixed(2)} GB backup. Use the Desktop app, Mobile app, or Personal Web Server for multi-GB backups.`,
                        'QuotaExceededError',
                    )
                    throw err
                }
            }
        } catch (err) {
            if ((err as Error)?.name === 'QuotaExceededError') throw err
        }
    }

    try {
        const entries = await scanTable(file)
        const dbSpan = entries.get('database.risudat')!
        const db = await unpackLegacyDatabase(sliceSpan(file, dbSpan))
        let done = 0
        const cached = new Set<string>()
        let pendingRows: Entry[] = []
        let pendingBytes = 0

        const flushStage = async () => {
            if (!pendingRows.length) return
            const batch = pendingRows
            pendingRows = []
            pendingBytes = 0
            await store.stage(id, batch)
        }

        const enqueue = async (rows: Entry[]) => {
            for (const row of rows) {
                if (!row.value || row.value.length > maxSingleEntry || cached.has(row.key)) throw new BadBackup()
                cached.add(row.key)
                pendingRows.push(row)
                pendingBytes += row.value.length
            }
            if (pendingRows.length >= stageBatchRows || pendingBytes >= stageBatchBytes) {
                await flushStage()
            }
        }

        for (const [name, span] of entries) {
            if (name.startsWith('inlay/')) {
                await enqueue(await inlay(name, file, span, entries))
            } else if (name !== 'database.risudat' && !/^(inlay_sidecar|inlay_info|inlay_thumb)\//.test(name)) {
                const key = !name.includes('/') ? 'assets/' + name : name
                if (!/^(?:inlay_meta|assets)\/[^/]+$/.test(key)) throw new BadBackup()
                await enqueue([{ key: 'file/' + key, value: new Uint8Array(await sliceSpan(file, span).arrayBuffer()) }])
            }
            done += span.size
            progress?.(done, file.size)
        }
        for (const [k, value] of Object.entries(db.pluginCustomStorage ?? {})) {
            await enqueue([{ key: 'file/plugin-storage/' + encodeStorageKeyComponent(k), value: json(value) }])
        }
        await flushStage()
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
        if ((e as Error)?.name === 'QuotaExceededError' || e instanceof StaleLibrary || e instanceof BadBackup) throw e
        throw new BadBackup()
    }
}
