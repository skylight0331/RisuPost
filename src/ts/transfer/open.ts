import { catalog, requireCatalog, type Catalog } from './catalog'
import { bytes, checkBundle, DATABASE, entry, type Archive } from './files'
import { readDirectory } from './directory'
import { readNest } from './nest'
import { readPocket } from './pocket'
import { populateRisuCatalog, readRisu } from './risu'
import { readFastify, readSea } from './relational'
import {
    decodeStreamEntry,
    HaejeokStreamCollector,
    isEncryptedStreamEntry,
    parseStreamFragment,
    parseStreamFragmentIndex,
    parseStreamManifest,
    STREAM_MANIFEST_NAME,
} from '../backup/haejeokStream'
import type { ReadDatabase } from './sqlite'

export async function readTables(book: Catalog, db: ReadDatabase) {
    const has = (...keys: string[]) => keys.every((key) => db.tables.has(key))
    const sea = ['system__storage_meta', 'system_storage_meta', 'storage_meta'].filter((k) => has(k))
    const nest = has('meta', 'characters', 'conversations', 'messages')
    const kei = has('data_state') || has('app_data_state') || has('app_chats')
    const fast = has('settings', 'characters', 'chats') && !kei && !sea.length
    if (sea.length + Number(nest) + Number(fast) + Number(kei) > 1) throw new Error('ambiguous')
    if (nest) return readNest(book, db)
    if (sea.length) return readSea(book, db, sea[0])
    if (kei) return readPocket(book, db)
    if (fast) return readFastify(book, db)
    if (has('kv')) return readPocket(book, db)
    throw new Error('format')
}

export async function openArchive(archive: Archive, wasmBinary?: Uint8Array): Promise<Catalog> {
    const book = catalog(archive, 'RisuAI · RisuSave')
    try {
        const key = checkBundle(archive)
        if (
            archive.files.has('index/sidebar.json') ||
            (!key && archive.files.has('index/character-directories.json'))
        ) {
            await readDirectory(book)
        } else if (key) {
            const { openDatabase } = await import('./sqlite')
            const db = await openDatabase(archive.files.get(key), wasmBinary)
            book.close = async () => {
                try {
                    await db.close()
                } finally {
                    await archive.close?.()
                }
            }
            await readTables(book, db)
        } else if (
            archive.files.has(STREAM_MANIFEST_NAME) ||
            [...archive.files.keys()].some((k) => parseStreamFragmentIndex(k) !== null)
        ) {
            book.format = 'HaejeokRisuai · Stream Backup'
            const collector = new HaejeokStreamCollector()
            const fragments: Array<{ index: number, key: string }> = []
            for (const key of archive.files.keys()) {
                const idx = parseStreamFragmentIndex(key)
                if (idx !== null) fragments.push({ index: idx, key })
            }
            fragments.sort((a, b) => a.index - b.index)
            for (const frag of fragments) {
                const raw = await bytes(archive.files.get(frag.key)!)
                if (isEncryptedStreamEntry(raw)) throw new Error('encrypted')
                const parsed = parseStreamFragment(decodeStreamEntry(raw), frag.index)
                if (!parsed) throw new Error('damaged')
                collector.addFragment(parsed)
            }
            let manifest: ReturnType<typeof parseStreamManifest> = null
            const manifestFile = archive.files.get(STREAM_MANIFEST_NAME)
            if (manifestFile) {
                const raw = await bytes(manifestFile)
                if (isEncryptedStreamEntry(raw)) throw new Error('encrypted')
                manifest = parseStreamManifest(decodeStreamEntry(raw))
                if (!manifest) throw new Error('format')
            }
            const idFactory = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
            const root = collector.finish(manifest, idFactory)
            populateRisuCatalog(book, root)
        } else {
            const file = entry(archive, DATABASE) || archive.files.get('database.bin')
            const input = file ? await bytes(file) : await archive.fetchKey?.(DATABASE)
            if (!input) throw new Error('format')
            await readRisu(book, input)
        }
        await archive.verify?.()
        return requireCatalog(book)
    } catch (error) {
        await book.close().catch(() => {})
        throw error
    }
}
