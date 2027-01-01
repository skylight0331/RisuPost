// Import the single-file `.bin` export of RisuPost / PocketRisu / upstream
// RisuAI locally in the standalone web edition. Uses a sequential buffered
// offset scanner (avoiding 3xN micro-slicing), supports zlib/gzip/deflate
// decompression, RisuSave v2 (`RISUSAVE\0`) block databases including REMOTE
// blocks (`remotes/*.local.bin`), PocketRisu/RisuAI cold storage restoration
// (`coldstorage/*` & `coldstorage_<uuid>.json`), duplicate character/chat ID
// deduplication, batched IndexedDB staging writes, browser storage quota
// pre-checks, and structured diagnostic errors.
import { decompressSync, gunzipSync } from 'fflate'
import { Unpackr } from 'msgpackr/index-no-eval'
import {
    decodeHaejeokInlay,
    decodeStreamEntry,
    HaejeokStreamCollector,
    isEncryptedStreamEntry,
    isStreamEntryName,
    normalizeHaejeokDatabase,
    parseHaejeokInlayId,
    parseStreamFragment,
    parseStreamFragmentIndex,
    parseStreamManifest,
    STREAM_MANIFEST_NAME,
} from '../backup/haejeokStream'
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
const COLD_STORAGE_HEADER = '\uEF01COLDSTORAGE\uEF01'
const json = (data: unknown) => encodeText(JSON.stringify(data))
const forbiddenRootKeys = new Set(['__proto__', 'constructor', 'prototype'])

export type BackupErrorCode =
    | 'encrypted'
    | 'memory_limit'
    | 'entry_too_large'
    | 'inlay_too_large'
    | 'invalid_header'
    | 'duplicate_entry'
    | 'missing_database'
    | 'database_decode'
    | 'group_unsupported'
    | 'archived_unsupported'
    | 'cold_storage_missing'
    | 'remote_missing'
    | 'chat_stub'
    | 'unsupported_entry'

export class BackupDetailError extends BadBackup {
    readonly code: BackupErrorCode
    readonly detail?: string
    constructor(code: BackupErrorCode, message: string, detail?: string) {
        super()
        this.name = 'BackupDetailError'
        this.code = code
        this.message = message
        this.detail = detail
    }
}

export class EncryptedBackupError extends BackupDetailError {
    constructor() {
        super('encrypted', 'Encrypted RisuAI web backup (encryption.risudat) cannot be imported directly.')
        this.name = 'EncryptedBackupError'
    }
}

type EntrySpan = { offset: number, size: number }

export interface UnpackOptions {
    resolveRemote?: (name: string, ty: number) => Promise<Uint8Array | null>
    readCold?: (key: string) => Promise<any | null>
}

function isGzip(bytes: Uint8Array): boolean {
    return bytes.length >= 3 && bytes[0] === 0x1f && bytes[1] === 0x8b && bytes[2] === 0x08
}

function coldFlatUuid(name: string): string | null {
    const match = /^(?:coldstorage_)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.json)?$/i.exec(name)
    if (!match) return null
    // Match bare `<uuid>.json` only when `.json` is explicitly present, or any `coldstorage_<uuid>[.json]`.
    if (!name.startsWith('coldstorage_') && !name.toLowerCase().endsWith('.json')) return null
    return match[1]
}

function canonicalColdKey(name: string): string | null {
    let key: string
    if (name.startsWith('coldstorage/')) {
        key = name.slice('coldstorage/'.length)
    } else {
        const flat = coldFlatUuid(name)
        if (!flat) return null
        key = flat
    }
    if (key.endsWith('.json')) key = key.slice(0, -5)
    if (!key || key.includes('/') || key.includes('\\') || key.includes('\0') || key === '.' || key === '..') return null
    return 'coldstorage/' + key
}

function normalizeColdLookupKey(ref: string): string | null {
    const trimmed = ref.trim()
    if (!trimmed) return null
    const direct = canonicalColdKey(trimmed)
    if (direct) return direct
    let key = trimmed
    if (key.endsWith('.json')) key = key.slice(0, -5)
    if (!key || key.includes('/') || key.includes('\\') || key.includes('\0') || key === '.' || key === '..') return null
    return 'coldstorage/' + key
}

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
                    throw new BackupDetailError('entry_too_large', 'Decompressed database exceeds 1 GiB browser limit')
                }
                parts.push(value)
            }
            return new Uint8Array(await new Blob(parts).arrayBuffer())
        } catch (err) {
            if (err instanceof BadBackup) throw err
            // Fall through to fflate (handles raw deflate / gzip / non-standard zlib headers)
        }
    }
    const raw = new Uint8Array(await blob.arrayBuffer())
    return decompressSync(raw)
}

async function decodeV2Blocks(bytes: Uint8Array, resolveRemote?: UnpackOptions['resolveRemote']): Promise<Database> {
    const db: Record<string, any> = {}
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const pendingRemotes: Array<{ name: string, ty: number }> = []
    const visitedRemotes = new Set<string>()
    let off = v2Header.length
    let sawRoot = false

    const applyBlock = (ty: number, payload: Uint8Array) => {
        if (!payload.length && ty === 11) return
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
            case 6: {
                const rname = typeof parsed?.name === 'string' ? parsed.name : ''
                const rty = typeof parsed?.type === 'number' ? parsed.type : -1
                if (!resolveRemote) {
                    throw new BackupDetailError('remote_missing', `Remote block '${rname || 'unknown'}' cannot be resolved without archive entries`, rname || undefined)
                }
                const key = `${rty}:${rname}`
                if (rname && !visitedRemotes.has(key)) {
                    visitedRemotes.add(key)
                    pendingRemotes.push({ name: rname, ty: rty })
                }
                break
            }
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

    while (off < bytes.length) {
        if (off + 7 > bytes.length) {
            throw new BackupDetailError('database_decode', 'Truncated RisuSave v2 block header')
        }
        const ty = bytes[off]
        const compressed = bytes[off + 1] === 1
        const nl = bytes[off + 2]
        const nameEnd = off + 3 + nl
        if (nameEnd + 4 > bytes.length) {
            throw new BackupDetailError('database_decode', 'Truncated RisuSave v2 block name')
        }
        const len = view.getUint32(nameEnd, true)
        const start = nameEnd + 4
        if (start + len > bytes.length) {
            throw new BackupDetailError('database_decode', 'Truncated RisuSave v2 block payload')
        }
        off = start + len
        if (ty === 3) {
            throw new BackupDetailError('database_decode', 'Standalone CHAT block (type 3) is unsupported in browser import')
        }
        if (ty === 12) continue // upstream SaveKV metadata
        if (ty !== 1 && ty !== 2 && ty !== 4 && ty !== 5 && ty !== 6 && ty !== 7 && ty !== 8 && ty !== 9 && ty !== 10 && ty !== 11) {
            continue
        }
        let payload = bytes.subarray(start, start + len)
        if (compressed) {
            try { payload = gunzipSync(payload) } catch { payload = decompressSync(payload) }
        }
        applyBlock(ty, payload)
    }

    if (resolveRemote) {
        while (pendingRemotes.length > 0) {
            const next = pendingRemotes.shift()!
            const raw = await resolveRemote(next.name, next.ty)
            if (!raw) {
                throw new BackupDetailError('remote_missing', `Missing remote block file remotes/${next.name}.local.bin`, next.name)
            }
            const payload = isGzip(raw) ? gunzipSync(raw) : raw
            applyBlock(next.ty, payload)
        }
    }

    if (!sawRoot) {
        throw new BackupDetailError('database_decode', 'Missing root block in RisuSave v2 database')
    }
    if (!Array.isArray(db.characters)) db.characters = []
    if (!Array.isArray(db.botPresets)) db.botPresets = []
    return db as Database
}

function decodeRawFallback(raw: Uint8Array): Database | null {
    const unpackr = new Unpackr({ int64AsType: 'number', useRecords: false })
    try {
        const v = unpackr.decode(raw)
        if (v && typeof v === 'object' && Array.isArray((v as any).characters)) return v as Database
    } catch { /* try next fallback */ }
    if (raw.length > 6) {
        try {
            const v = unpackr.decode(raw.subarray(6))
            if (v && typeof v === 'object' && Array.isArray((v as any).characters)) return v as Database
        } catch { /* try next fallback */ }
    }
    try {
        const inflated = decompressSync(raw)
        try {
            const v = JSON.parse(decodeText(inflated))
            if (v && typeof v === 'object' && Array.isArray(v.characters)) return v as Database
        } catch {
            const v = unpackr.decode(inflated)
            if (v && typeof v === 'object' && Array.isArray((v as any).characters)) return v as Database
        }
    } catch { /* no fallback matched */ }
    return null
}

export async function unpackLegacyDatabase(source: Blob, options: UnpackOptions = {}): Promise<Database> {
    const headLen = Math.min(11, source.size)
    const prefix = new Uint8Array(await source.slice(0, headLen).arrayBuffer())
    let db: Database
    if (prefix.length >= v2Header.length && v2Header.every((b, i) => prefix[i] === b)) {
        db = await decodeV2Blocks(new Uint8Array(await source.arrayBuffer()), options.resolveRemote)
    } else if (prefix.length >= 11 && legacyHeader.every((b, i) => prefix[i] === b) && [7, 8, 9].includes(prefix[10])) {
        const payload = source.slice(11)
        let body: Uint8Array
        if (prefix[10] === 7) {
            body = new Uint8Array(await payload.arrayBuffer())
        } else if (prefix[10] === 8) {
            // 0x08 can be RFC 1950 zlib (`fflate.compressSync`) or gzip in some exporters.
            body = await inflateStream(payload, 'deflate')
        } else {
            body = await inflateStream(payload, 'gzip')
        }
        db = new Unpackr({ int64AsType: 'number', useRecords: false }).decode(body)
    } else {
        const fallback = decodeRawFallback(new Uint8Array(await source.arrayBuffer()))
        if (!fallback) {
            throw new BackupDetailError('database_decode', 'Unrecognized database.risudat header')
        }
        db = fallback
    }

    if (!db || typeof db !== 'object' || !Array.isArray(db.characters)) {
        throw new BackupDetailError('database_decode', 'database.risudat does not contain a characters list')
    }
    return finalizeImportedDatabase(db, options)
}

async function finalizeImportedDatabase(db: Database, options: UnpackOptions = {}): Promise<Database> {
    normalizeHaejeokDatabase(db as unknown as Record<string, unknown>, uid)
    if (!db || typeof db !== 'object' || !Array.isArray(db.characters)) {
        throw new BackupDetailError('database_decode', 'database.risudat does not contain a characters list')
    }
    if (db.nodeOnlyArchivedCharacters?.length) {
        throw new BackupDetailError('archived_unsupported', 'Backup contains non-inlined archived characters')
    }
    if ((db.plugins != null && !Array.isArray(db.plugins)) || (db.modules != null && !Array.isArray(db.modules))) {
        throw new BackupDetailError('database_decode', 'Invalid plugins or modules array in database.risudat')
    }

    // Filter out null/empty slots sometimes left by older exporters.
    db.characters = db.characters.filter((c): c is NonNullable<typeof c> => !!c && typeof c === 'object')

    const seenCharIds = new Set<string>()
    for (const c of db.characters) {
        if ((c as any).type === 'group') {
            throw new BackupDetailError('group_unsupported', 'Group chats are not supported in standalone web import')
        }
        // Restore PocketRisu / RisuAI cold-stored character bodies when present in archive.
        if (c.coldstorage) {
            const coldKey = String(c.coldstorage)
            const cold = options.readCold ? await options.readCold(coldKey) : null
            if (!cold || typeof cold !== 'object' || !cold.character || typeof cold.character !== 'object') {
                throw new BackupDetailError('cold_storage_missing', `Missing cold storage character data for key ${coldKey}`, coldKey)
            }
            Object.assign(c, cold.character)
            delete c.coldstorage
            delete c.coldStoragedChats
        }
        if (c.chats == null) c.chats = []
        if (!Array.isArray(c.chats)) {
            throw new BackupDetailError('database_decode', `Character '${c.name || c.chaId || 'unknown'}' has invalid chats field`)
        }
        if (typeof c.chaId !== 'string' || !c.chaId || seenCharIds.has(c.chaId)) {
            c.chaId = uid()
        }
        seenCharIds.add(c.chaId)

        c.chats = c.chats.filter((chat): chat is NonNullable<typeof chat> => !!chat && typeof chat === 'object')
        const seenChatIds = new Set<string>()
        for (const chat of c.chats) {
            if (chat._placeholder || (chat as any)._stub) {
                throw new BackupDetailError('chat_stub', 'Backup contains partial/placeholder chats without message bodies')
            }
            if (chat.message == null) chat.message = []
            if (!Array.isArray(chat.message)) {
                throw new BackupDetailError('database_decode', `Chat '${chat.name || chat.id || 'unknown'}' has invalid message list`)
            }
            // Restore PocketRisu / RisuAI cold-stored chat payloads inline.
            const firstData = chat.message[0]?.data
            if (typeof firstData === 'string' && firstData.startsWith(COLD_STORAGE_HEADER)) {
                const coldKey = firstData.slice(COLD_STORAGE_HEADER.length)
                const cold = options.readCold ? await options.readCold(coldKey) : null
                if (!cold) {
                    throw new BackupDetailError('cold_storage_missing', `Missing cold storage chat data for key ${coldKey}`, coldKey)
                }
                if (Array.isArray(cold)) {
                    chat.message = cold
                } else if (Array.isArray(cold.message)) {
                    chat.message = cold.message
                    for (const k of ['hypaV3Data', 'scriptstate', 'localLore'] as const) {
                        if (cold[k]) (chat as any)[k] = cold[k]
                    }
                } else {
                    throw new BackupDetailError('cold_storage_missing', `Invalid cold storage chat payload for key ${coldKey}`, coldKey)
                }
            }
            // Ensure every message object has a string `data` field for LocalLibrary.assembleChat().
            chat.message = chat.message
                .filter((m): m is NonNullable<typeof m> => !!m && typeof m === 'object')
                .map(m => typeof m.data === 'string' ? m : { ...m, data: m.data == null ? '' : String(m.data) })

            if (typeof chat.id !== 'string' || !chat.id || seenChatIds.has(chat.id)) {
                chat.id = uid()
            }
            seenChatIds.add(chat.id)
        }
        // Once all cold-stored chats are restored inline, clear the tracking list.
        if (c.coldStoragedChats?.length) {
            delete c.coldStoragedChats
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
        if (filePos + need > file.size) {
            throw new BackupDetailError('invalid_header', 'Unexpected end of .bin archive')
        }
        if (filePos >= winStart && filePos + need <= winStart + win.length) return
        const end = Math.min(file.size, filePos + Math.max(scanWindow, need))
        win = new Uint8Array(await file.slice(filePos, end).arrayBuffer())
        winStart = filePos
        if (win.length < need) {
            throw new BackupDetailError('invalid_header', 'Short read while scanning .bin archive')
        }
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
        if (nameLen === 0 || nameLen > 4096) {
            throw new BackupDetailError('invalid_header', `Invalid entry name length (${nameLen}) at offset ${filePos - 4}`)
        }
        await ensure(nameLen)
        const rel = filePos - winStart
        let name: string
        try {
            name = decodeText(win.subarray(rel, rel + nameLen))
        } catch {
            throw new BackupDetailError('invalid_header', `Non-UTF-8 entry name at offset ${filePos}`)
        }
        filePos += nameLen
        if (name === 'encryption.risudat') throw new EncryptedBackupError()
        if (!name || /[\0\\]/.test(name) || name.split('/').some(s => !s || s === '.' || s === '..')) {
            throw new BackupDetailError('invalid_header', `Invalid entry path '${name.slice(0, 64)}'`, name.slice(0, 64))
        }
        if (entries.has(name)) {
            throw new BackupDetailError('duplicate_entry', `Duplicate entry '${name}'`, name)
        }
        const dataLen = await readU32()
        if (dataLen > maxSingleEntry) {
            throw new BackupDetailError('entry_too_large', `Entry '${name}' (${dataLen} bytes) exceeds 1 GiB limit`, name)
        }
        if (filePos + dataLen > file.size) {
            throw new BackupDetailError('invalid_header', `Entry '${name}' extends past end of file`, name)
        }
        entries.set(name, { offset: filePos, size: dataLen })
        filePos += dataLen
    }
    const hasStream = entries.has(STREAM_MANIFEST_NAME) || [...entries.keys()].some(k => parseStreamFragmentIndex(k) !== null)
    if (!entries.has('database.risudat') && !entries.has('database.bin') && !hasStream) {
        throw new BackupDetailError('missing_database', 'Archive does not contain database.risudat')
    }
    return entries
}

function isRawStandaloneDatabase(head: Uint8Array): boolean {
    if (head.byteLength >= legacyHeader.length && legacyHeader.every((b, i) => head[i] === b) && [7, 8, 9].includes(head[10])) {
        return true
    }
    if (head.byteLength >= v2Header.length && v2Header.every((b, i) => head[i] === b)) {
        return true
    }
    return false
}

async function unpackStreamDatabase(
    file: Blob,
    entries: Map<string, EntrySpan>,
    options: UnpackOptions,
    onProgress?: (bytesRead: number) => void,
): Promise<Database> {
    const collector = new HaejeokStreamCollector()
    let manifest: ReturnType<typeof parseStreamManifest> = null

    const fragmentEntries: Array<{ index: number, name: string, span: EntrySpan }> = []
    for (const [name, span] of entries) {
        const idx = parseStreamFragmentIndex(name)
        if (idx !== null) fragmentEntries.push({ index: idx, name, span })
    }
    fragmentEntries.sort((a, b) => a.index - b.index)

    for (const frag of fragmentEntries) {
        const raw = new Uint8Array(await sliceSpan(file, frag.span).arrayBuffer())
        if (isEncryptedStreamEntry(raw)) throw new EncryptedBackupError()
        let decoded: unknown
        try {
            decoded = decodeStreamEntry(raw)
        } catch (err) {
            throw new BackupDetailError('database_decode', `Failed to decode ${frag.name}: ${err instanceof Error ? err.message : String(err)}`, frag.name)
        }
        const parsed = parseStreamFragment(decoded, frag.index)
        if (!parsed) {
            throw new BackupDetailError('database_decode', `Invalid streaming database fragment '${frag.name}'`, frag.name)
        }
        collector.addFragment(parsed)
        onProgress?.(frag.span.size)
    }

    const manifestSpan = entries.get(STREAM_MANIFEST_NAME)
    if (manifestSpan) {
        const raw = new Uint8Array(await sliceSpan(file, manifestSpan).arrayBuffer())
        if (isEncryptedStreamEntry(raw)) throw new EncryptedBackupError()
        let decoded: unknown
        try {
            decoded = decodeStreamEntry(raw)
        } catch (err) {
            throw new BackupDetailError('database_decode', `Failed to decode ${STREAM_MANIFEST_NAME}: ${err instanceof Error ? err.message : String(err)}`, STREAM_MANIFEST_NAME)
        }
        manifest = parseStreamManifest(decoded)
        if (!manifest) {
            throw new BackupDetailError('database_decode', `Unsupported streaming database manifest '${STREAM_MANIFEST_NAME}'`, STREAM_MANIFEST_NAME)
        }
        onProgress?.(manifestSpan.size)
    }

    let assembled: Record<string, unknown>
    try {
        assembled = collector.finish(manifest, uid)
    } catch (err) {
        throw new BackupDetailError('database_decode', err instanceof Error ? err.message : String(err))
    }
    return finalizeImportedDatabase(assembled as unknown as Database, options)
}

function sliceSpan(file: Blob, span: EntrySpan): Blob {
    return file.slice(span.offset, span.offset + span.size)
}

function parseInlayName(name: string): { id: string, ext?: string } | null {
    if (!name.startsWith('inlay/')) return null
    const rest = name.slice('inlay/'.length)
    if (!rest || rest.includes('/') || rest.includes('\\') || rest.includes('\0') || rest === '.' || rest === '..') return null
    const dot = rest.lastIndexOf('.')
    if (dot > 0 && dot < rest.length - 1) {
        const id = rest.slice(0, dot)
        const ext = rest.slice(dot + 1)
        if (!id || id === '.' || id === '..') return null
        return { id, ext }
    }
    return { id: rest }
}

async function inlay(name: string, file: Blob, span: EntrySpan, entries: Map<string, EntrySpan>) {
    const parsedName = parseInlayName(name)
    if (!parsedName) {
        throw new BackupDetailError('unsupported_entry', `Invalid inlay entry name '${name}'`, name)
    }
    const { id, ext } = parsedName
    const sidecarSpan = entries.get('inlay_sidecar/' + id) ?? entries.get('inlay_info/' + id)
    if (sidecarSpan && sidecarSpan.size > 2_000_000) {
        throw new BackupDetailError('inlay_too_large', `Inlay metadata '${id}' exceeds 2 MB limit`, id)
    }
    const info = sidecarSpan ? JSON.parse(await sliceSpan(file, sidecarSpan).text()) : {}
    const entryBlob = sliceSpan(file, span)
    let data: string
    if (!ext) {
        const firstByte = span.size > 0 ? new Uint8Array(await entryBlob.slice(0, 1).arrayBuffer())[0] : 0
        if (firstByte === 0x7b) { // '{' legacy JSON inlay
            const legacy = JSON.parse(await entryBlob.text())
            if (!legacy || typeof legacy.data !== 'string') {
                throw new BackupDetailError('database_decode', `Invalid legacy JSON inlay '${name}'`, name)
            }
            info.name ??= legacy.name
            info.type ??= legacy.type
            info.ext ??= legacy.ext
            info.height ??= legacy.height
            info.width ??= legacy.width
            data = legacy.data
        } else {
            // Raw binary inlay without extension (matching Rust server importer fallback)
            if (span.size > maxBase64InlayBytes) {
                throw new BackupDetailError('inlay_too_large', `Inlay '${name}' exceeds 128 MiB limit`, name)
            }
            const type = info.type ?? 'image'
            info.type = type
            info.ext = info.ext ?? 'bin'
            data = 'data:' + type + '/' + (info.ext === 'jpg' ? 'jpeg' : info.ext) + ';base64,' + Buffer.from(await entryBlob.arrayBuffer()).toString('base64')
        }
    } else {
        const normExt = ext.toLowerCase()
        const type = info.type ?? (/^(mp4|webm|mov)$/i.test(normExt) ? 'video' : /^(mp3|wav|ogg|flac|m4a)$/i.test(normExt) ? 'audio' : 'image')
        const suffix = normExt === 'jpg' ? 'jpeg' : normExt === 'mp3' ? 'mpeg' : normExt
        if (!['signature', 'video', 'image', 'audio'].includes(type)) {
            throw new BackupDetailError('unsupported_entry', `Unsupported inlay type '${type}'`, name)
        }
        info.type = type
        info.ext = normExt
        if (type !== 'signature' && span.size > maxBase64InlayBytes) {
            throw new BackupDetailError('inlay_too_large', `Inlay '${name}' exceeds 128 MiB limit`, name)
        }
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
        const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
        let entries: Map<string, EntrySpan>
        let db: Database
        let done = 0

        if (isRawStandaloneDatabase(head)) {
            entries = new Map()
            db = await unpackLegacyDatabase(file)
            done = file.size
            progress?.(done, file.size)
        } else {
            entries = await scanTable(file)
            const coldIndex = new Map<string, EntrySpan>()
            for (const [name, span] of entries) {
                const canonical = canonicalColdKey(name)
                if (canonical && !coldIndex.has(canonical)) {
                    coldIndex.set(canonical, span)
                }
            }

            const readCold = async (ref: string): Promise<any | null> => {
                const key = normalizeColdLookupKey(ref)
                if (!key) return null
                const span = coldIndex.get(key)
                if (!span) return null
                const raw = new Uint8Array(await sliceSpan(file, span).arrayBuffer())
                const textBytes = isGzip(raw) ? gunzipSync(raw) : raw
                return JSON.parse(decodeText(textBytes))
            }

            const resolveRemote = async (name: string): Promise<Uint8Array | null> => {
                const span = entries.get(`remotes/${name}.local.bin`) ?? entries.get(`remotes/${name}`)
                if (!span) return null
                return new Uint8Array(await sliceSpan(file, span).arrayBuffer())
            }

            const dbSpan = entries.get('database.risudat') ?? entries.get('database.bin')
            if (dbSpan) {
                db = await unpackLegacyDatabase(sliceSpan(file, dbSpan), { resolveRemote, readCold })
            } else {
                db = await unpackStreamDatabase(file, entries, { resolveRemote, readCold }, (bytesRead) => {
                    done += bytesRead
                    progress?.(done, file.size)
                })
            }
        }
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
                if (!row.value || row.value.length > maxSingleEntry) {
                    throw new BackupDetailError('entry_too_large', `Entry '${row.key}' exceeds 1 GiB limit`, row.key)
                }
                if (cached.has(row.key)) {
                    throw new BackupDetailError('duplicate_entry', `Duplicate staged key '${row.key}'`, row.key)
                }
                cached.add(row.key)
                pendingRows.push(row)
                pendingBytes += row.value.length
            }
            if (pendingRows.length >= stageBatchRows || pendingBytes >= stageBatchBytes) {
                await flushStage()
            }
        }

        for (const [name, span] of entries) {
            const haejeokInlayId = parseHaejeokInlayId(name)
            if (name.startsWith('inlay/')) {
                await enqueue(await inlay(name, file, span, entries))
            } else if (haejeokInlayId) {
                const raw = new Uint8Array(await sliceSpan(file, span).arrayBuffer())
                let decoded: ReturnType<typeof decodeHaejeokInlay>
                try {
                    decoded = decodeHaejeokInlay(raw, haejeokInlayId, maxBase64InlayBytes)
                } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err)
                    throw new BackupDetailError(
                        msg.includes('size limit') ? 'inlay_too_large' : 'database_decode',
                        msg,
                        name,
                    )
                }
                await enqueue([
                    { key: 'file/inlay/' + decoded.id, value: json({ ...decoded.meta, data: decoded.data }) },
                    { key: 'file/inlay_info/' + decoded.id, value: json(decoded.meta) },
                ])
            } else if (
                name === 'database.risudat' ||
                name === 'database.bin' ||
                isStreamEntryName(name) ||
                /^(inlay_sidecar|inlay_info|inlay_thumb|remotes|drafts)\//.test(name) ||
                canonicalColdKey(name) !== null
            ) {
                // Already processed (database/stream/remotes/coldstorage) or non-essential metadata.
            } else {
                const key = !name.includes('/') ? 'assets/' + name : name
                if (!/^(?:inlay_meta\/[^/]+|assets\/.+)$/.test(key)) {
                    throw new BackupDetailError('unsupported_entry', `Unsupported archive entry '${name}'`, name)
                }
                await enqueue([{ key: 'file/' + key, value: new Uint8Array(await sliceSpan(file, span).arrayBuffer()) }])
            }
            if (!isStreamEntryName(name)) {
                done += span.size
                progress?.(done, file.size)
            }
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
        console.warn('[WebBackup] importBin failed:', e)
        if ((e as Error)?.name === 'QuotaExceededError' || e instanceof StaleLibrary || e instanceof BadBackup) throw e
        if (e instanceof RangeError) {
            throw new BackupDetailError('memory_limit', e.message)
        }
        throw new BackupDetailError('database_decode', e instanceof Error ? e.message : String(e))
    }
}
