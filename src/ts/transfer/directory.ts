import { bytes, decodeText, mapFiles, MAX_MEDIA, validKey } from './files'
import { addCard, batchRooms, addExtras, array, isObject, str, type Catalog, type Raw } from './catalog'
import { fileDigest } from './pocket'

const folders = new Map([
    ['personas', 'personas'],
    ['modules', 'modules'],
    ['lorebooks', 'loreBook'],
    ['presets', 'botPresets']
])

function byId(entries: unknown) {
    const index = new Map<string, Raw>()
    for (const item of array(entries)) if (str(item?.id) && !index.has(item.id)) index.set(item.id, item)
    return index
}

function leaf(value: unknown) {
    const name = str(value)
    return validKey(name) && !name.includes('/') && !name.startsWith('.') ? name : ''
}

export async function readDirectory(book: Catalog) {
    const files = book.archive.files
    const read = async (path: string) => {
        if (!validKey(path)) throw new Error('damaged')
        return decodeText(await bytes(files.get(path)))
    }
    const json = async (path: string): Promise<Raw> => {
        const data = JSON.parse(await read(path))
        if (!isObject(data)) throw new Error('damaged')
        return data
    }
    const indexes = ['index/sidebar.json', 'index/character-directories.json']
    const [index, mapping] = await Promise.all(indexes.map((path) => (files.has(path) ? json(path) : null)))
    if (!Array.isArray(index?.characters) && !Array.isArray(mapping?.characters) && !isObject(index?.collections))
        throw new Error('format')
    book.format = 'RisuBard / RisuVault'
    const directories = byId(mapping?.characters)
    const cards = byId(index?.characters ?? mapping?.characters)
    const metadata = async (path: string) => {
        if (!files.has(path)) return
        try {
            return await json(path)
        } catch (error) {
            if (['changed', 'expired', 'access', 'busy'].includes(error?.message)) throw error
        }
    }
    const entries = [...cards.entries()].map(([id, summary]) => {
        const mapped = directories.get(id)
        const dir = leaf(mapped?.directory || id)
        return { id, summary, refs: byId(mapped?.chats), path: dir && 'characters/' + dir + '/' }
    })

    // Match Bard's orderedIds: sidebar order first, then files introduced
    // since that index was written. Never search inside backups or trash.
    const found = new Map([...folders.keys()].map((name) => [name, new Set<string>()]))
    for (const path of files.keys()) {
        const m = /^(personas|modules|presets|lorebooks)\/([^/]+)\.json$/.exec(path)
        if (m && leaf(m[2])) found.get(m[1]).add(m[2])
    }
    const collectionPlans = [...folders.entries()].map(([folder, kind]) => {
        const available = found.get(folder)
        const ids: string[] = []
        for (const id of new Set(array(index?.collections?.[kind]))) {
            if (available.delete(id)) ids.push(id)
            else book.missing++
        }
        const ordered = ids.concat([...available].sort())
        return { folder, kind, ordered, paths: ordered.map((id) => folder + '/' + id + '.json') }
    })

    // Read character metadata and all 4 collection folders in one combined pass.
    const allPaths: string[] = [
        ...entries.map(({ path }) => (path ? path + 'metadata.json' : '')),
        ...collectionPlans.flatMap((plan) => plan.paths)
    ]
    const allMeta = await mapFiles(allPaths, (p) => metadata(p), (p) => (p ? files.get(p)?.size ?? 0 : 0), 48)
    const details = allMeta.slice(0, entries.length)
    type Key = { id: string; base: string }
    const register = batchRooms<Key>(book, async (keys) => {
        const results = new Map<Key, Raw | Error>()
        await mapFiles(
            keys,
            async (key) => {
                try {
                    const [metaResult, bodyResult] = await Promise.allSettled([
                        json(key.base + 'metadata.json'),
                        read(key.base + 'messages.jsonl')
                    ])
                    if (metaResult.status === 'rejected') throw metaResult.reason
                    if (bodyResult.status === 'rejected') throw bodyResult.reason
                    const meta = metaResult.value,
                        data = bodyResult.value
                    if (meta.id && meta.id !== key.id) throw new Error('damaged')
                    const message = []
                    for (const line of data.split('\n')) if (line.trim()) message.push(JSON.parse(line))
                    results.set(key, { ...meta, id: key.id, message })
                } catch (error) {
                    results.set(key, error instanceof Error ? error : new Error('damaged'))
                }
            },
            ({ base }) =>
                (files.get(base + 'metadata.json')?.size ?? 0) + (files.get(base + 'messages.jsonl')?.size ?? 0),
            48
        )
        return (key) => {
            const result = results.get(key)
            if (result instanceof Error) throw result
            return result
        }
    })
    for (const [i, { id, summary, refs, path }] of entries.entries()) {
        const data = details[i]
        if (!data || (data.chaId && data.chaId !== id)) {
            book.missing++
            continue
        }
        const card = addCard(book, { ...data, chaId: id })
        if (!card) continue
        for (const info of array(summary.chats ?? directories.get(id)?.chats)) {
            const name = leaf(refs.get(info?.id)?.directory || info?.id)
            if (!name || !str(info?.id)) {
                book.missing++
                continue
            }
            const base = path + 'chats/' + name + '/'
            const room = register(
                card,
                info,
                { id: info.id, base },
                Number.isSafeInteger(info.messageCount) ? info.messageCount : undefined
            )
            const body = files.get(base + 'messages.jsonl')
            const meta = files.get(base + 'metadata.json')
            if (info.legacyMessagePresent === false || !meta || !body) room.blocked = 'missing'
            else Object.defineProperty(room, 'bytes', { get: () => body.size + meta.size })
        }
    }

    const collections: Raw = {}
    let metaOffset = entries.length
    for (const plan of collectionPlans) {
        const rows = allMeta.slice(metaOffset, metaOffset + plan.ordered.length)
        metaOffset += plan.ordered.length
        collections[plan.kind] = []
        for (const [i, row] of rows.entries()) {
            const id = plan.ordered[i]
            if (!row || (row.id && row.id !== id)) book.missing++
            else collections[plan.kind].push({ ...row, id })
        }
    }
    addExtras(book, collections)
    const local = book.media
    book.media = async (key) => {
        const match = /^assets\/([0-9a-f]{64})\.([a-z0-9]{1,16})$/.exec(key)
        if (match) {
            const file = files.get('asset-store/' + match[1].slice(0, 2) + '/' + key.slice(7))
            if (file) {
                const data = await bytes(file, MAX_MEDIA)
                if ((await fileDigest(data)) !== match[1]) throw new Error('changed')
                return data
            }
        }
        return local(key)
    }
    return book
}
