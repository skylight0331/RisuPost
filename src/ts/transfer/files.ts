import { isStreamEntryName, parseHaejeokInlayId, STREAM_MANIFEST_NAME } from '../backup/haejeokStream'

// No path from an imported JSON document ever goes to the native filesystem.
export interface SourceFile {
    size: number
    modified?: number
    /** True for in-memory or browser File/Blob sources that support single-shot reads. */
    directRead?: boolean
    read(start: number, length: number): Promise<Uint8Array>
}
export interface Archive {
    files: Map<string, SourceFile>
    name: string
    verify?(): Promise<void>
    close?(): Promise<void>
    // RisuAI account reads use the same logical keys, with the account rate limit.
    fetchKey?(key: string): Promise<Uint8Array | undefined>
}

export const MAX_DATA = 512 * 1024 ** 2
export const MAX_MEDIA = 64 * 1024 ** 2
export const DATABASE = 'database/database.bin'
export const SQL_FILES = [
    'risuai.db',
    'risu.db',
    'persistent/persistent.sqlite',
    'persistent.sqlite',
    'risuai-local.sqlite3',
    'database/risuai-local.sqlite3'
]

export function validKey(key: string) {
    return (
        typeof key === 'string' &&
        key.length < 1200 &&
        !/[\0-\x1f\\:]/.test(key) &&
        key.split('/').every((p) => p.length > 0 && p !== '..' && p !== '.')
    )
}

export function memoryFile(data: Uint8Array): SourceFile {
    return { size: data.length, directRead: true, read: async (from, len) => data.subarray(from, from + len) }
}
export function blobFile(blob: Blob, modified?: number): SourceFile {
    return {
        size: blob.size,
        modified,
        directRead: true,
        read: async (start, len) => {
            const part = start === 0 && len === blob.size ? blob : blob.slice(start, start + len)
            return new Uint8Array(await part.arrayBuffer())
        }
    }
}

// Limit both open handles and memory. Drain a window on error so a closed
// archive never races a still-running reader. Preserve source order.
export async function mapFiles<T, R>(
    items: T[],
    read: (item: T) => Promise<R>,
    size: (item: T) => number = () => 0,
    limit = 24,
    byteLimit = 8 * 1024 ** 2
) {
    const values: R[] = []
    for (let i = 0; i < items.length;) {
        let end = i,
            bytes = 0
        do {
            bytes += size(items[end++])
        } while (end < items.length && end - i < limit && bytes + size(items[end]) <= byteLimit)
        const window = await Promise.allSettled(items.slice(i, end).map(read))
        for (const result of window) {
            if (result.status === 'rejected') throw result.reason
            values.push(result.value)
        }
        i = end
    }
    return values
}

export async function bytes(file: SourceFile, max = MAX_DATA) {
    if (!file) throw new Error('missing')
    if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > max) throw new Error('limit')
    const chunk = 4 * 1024 ** 2
    if (file.directRead || file.size <= chunk) {
        const data = await file.read(0, file.size)
        if (data?.byteLength !== file.size) throw new Error('changed')
        return data
    }
    const out = new Uint8Array(file.size)
    for (let i = 0; i < file.size; i += chunk) {
        const size = Math.min(chunk, file.size - i)
        const part = await file.read(i, size)
        if (part?.byteLength !== size) throw new Error('changed')
        out.set(part, i)
    }
    return out
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true })
const utf8Encoder = new TextEncoder()
export const decodeText = (b: Uint8Array) => utf8Decoder.decode(b)
export const encodedKey = (s: string) =>
    Array.from(utf8Encoder.encode(s), (x) => x.toString(16).padStart(2, '0')).join('')
export function entry(arc: Archive, name: string) {
    if (!validKey(name)) return undefined
    return arc.files.get(name) || arc.files.get(encodedKey(name))
}

export function checkBundle(arc: Archive) {
    if (arc.files.has('store2-commit')) throw new Error('tanium')
    for (const k of SQL_FILES) {
        if (arc.files.get(k + '-wal')?.size > 0 || arc.files.get(k + '-journal')?.size > 0) throw new Error('busy')
    }
    for (const key of arc.files.keys()) if (key.startsWith('.journal/')) throw new Error('busy')
    const sql = SQL_FILES.filter((key) => arc.files.has(key))
    if (sql.length > 1) throw new Error('ambiguous')
    return sql[0]
}

// A backup is a stream of length-prefixed files, potentially several GiB.
// Index offsets first and never unpack unused media or write to disk.
export async function openBackup(file: File): Promise<Archive> {
    const files = new Map<string, SourceFile>()
    const arc: Archive = { files, name: file.name }
    const prefix = new Uint8Array(await file.slice(0, 16).arrayBuffer())
    // An isolated SQLite file may omit committed changes still in a WAL.
    // Read it only through a folder, where its companion files can be checked.
    if (decodeAscii(prefix).startsWith('SQLite format 3')) throw new Error('folder')
    const first = prefix.length >= 4 ? new DataView(prefix.buffer).getUint32(0, true) : 0
    if (first < 1 || first > 1024 || !prefix[4] || prefix[4] < 32 || /\.json$/i.test(file.name)) {
        files.set(DATABASE, blobFile(file, file.lastModified))
        return arc
    }
    let base = -1,
        offset = 0,
        window: Uint8Array
    async function take(len: number) {
        if (len > file.size - offset) throw new Error('damaged')
        if (!window || offset + len > base + window.length) {
            base = offset
            window = new Uint8Array(await file.slice(base, base + 65536).arrayBuffer())
        }
        offset += len
        return window.subarray(offset - base - len, offset - base)
    }
    async function size() {
        const data = await take(4)
        return new DataView(data.buffer, data.byteOffset, 4).getUint32(0, true)
    }
    while (offset < file.size) {
        const n = await size()
        if (n < 1 || n > 1024 || files.size >= 300000) throw new Error('damaged')
        const name = decodeText(await take(n))
        const len = await size()
        if (!validKey(name) || offset + len > file.size) throw new Error('damaged')
        const haejeokInlayId = parseHaejeokInlayId(name)
        const key =
            name === 'database.risudat' || name === 'database.bin'
                ? DATABASE
                : isStreamEntryName(name)
                  ? name
                  : haejeokInlayId
                    ? `inlay/${haejeokInlayId}.risuinlay`
                    : name.includes('/')
                      ? name
                      : 'assets/' + name
        if (files.has(key)) throw new Error('ambiguous')
        files.set(key, blobFile(file.slice(offset, offset + len)))
        offset += len
    }
    const hasStream =
        files.has(STREAM_MANIFEST_NAME) ||
        [...files.keys()].some((k) => k.startsWith('database.stream/'))
    if (!files.has(DATABASE) && !hasStream) throw new Error('format')
    return arc
}

function decodeAscii(b: Uint8Array) {
    return String.fromCharCode(...b)
}

export function selectedFolder(input: File[]): Archive {
    const files = new Map<string, SourceFile>()
    const touched = new Set<File>()
    if (!input.length) throw new Error('empty')
    let name = input[0].webkitRelativePath.split('/')[0]
    // Bard and Vault portable installs use <installation>/save by default.
    const markers = [
        DATABASE,
        encodedKey(DATABASE),
        'database.bin',
        'index/sidebar.json',
        'index/character-directories.json',
        ...SQL_FILES
    ]
    const direct = new Set(markers.map((k) => name + '/' + k))
    if (!input.some((f) => direct.has(f.webkitRelativePath))) {
        const nested = new Set(markers.map((k) => name + '/save/' + k))
        if (input.some((f) => nested.has(f.webkitRelativePath))) name += '/save'
    }
    for (const f of input) {
        const key = f.webkitRelativePath.slice(name.length + 1)
        if (!validKey(key) || !f.webkitRelativePath.startsWith(name + '/')) continue
        if (files.has(key)) throw new Error('ambiguous')
        files.set(key, {
            directRead: true,
            // File metadata may require a blocking browser-to-OS stat per
            // entry. Never stat unreferenced backups, media or user data.
            get size() {
                return f.size
            },
            get modified() {
                return f.lastModified
            },
            async read(start, len) {
                touched.add(f)
                try {
                    const part = start === 0 && len === f.size ? f : f.slice(start, start + len)
                    return new Uint8Array(await part.arrayBuffer())
                } catch (error) {
                    if (error?.name === 'NotReadableError' || error?.name === 'NotFoundError')
                        throw new Error('changed')
                    throw error
                }
            }
        })
    }
    return {
        files,
        name,
        async verify() {
            // Recheck every snapshot independently. Combining files in a Blob
            // serializes reads in Chromium and can stall the smallest imports.
            await mapFiles(
                [...touched],
                async (file) => {
                    try {
                        const part = file.size <= 4096 ? file : file.slice(0, 1)
                        if ((await part.arrayBuffer()).byteLength !== part.size) throw new Error('changed')
                    } catch {
                        throw new Error('changed')
                    }
                },
                undefined,
                48
            )
        }
    }
}
