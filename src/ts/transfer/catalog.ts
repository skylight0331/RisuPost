import { bytes, entry, MAX_MEDIA, validKey, type Archive } from './files'

// Source records stay here until the allowlist in prepare.ts constructs new
// RisuPost values. Never run source migrations or call setDatabase on them.
export type Raw = Record<string, any>
export const isObject = (v: any): v is Raw =>
    !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array)
export const str = (v: any) => (typeof v === 'string' ? v : '')
export const array = (v: any): any[] => (Array.isArray(v) ? v : [])
export const extraKinds = ['personas', 'loreBook', 'modules', 'botPresets', 'themePresets'] as const
export type ExtraKind = (typeof extraKinds)[number]
export type ItemKind = ExtraKind | 'characters' | 'chats'
export interface Item {
    key: string
    id: string
    name: string
    kind: ItemKind
    raw: Raw
}
export interface Room extends Item {
    kind: 'chats'
    count?: number
    bytes?: number
    blocked?: string
    load: () => Promise<Raw>
}
export interface Card extends Item {
    kind: 'characters'
    rooms: Room[]
    archived: boolean
}
export interface Extra extends Item {
    kind: ExtraKind
}
type ReadRoom = (room: Room) => Promise<Raw>
export interface Catalog {
    batch?: (rooms: Room[]) => Promise<ReadRoom>
    format: string
    archive: Archive
    cards: Card[]
    extras: Extra[]
    excluded: number
    missing: number
    media: (key: string) => Promise<Uint8Array | undefined>
    close: () => Promise<void>
}

export function catalog(archive: Archive, format: string): Catalog {
    return {
        format,
        archive,
        cards: [],
        extras: [],
        excluded: 0,
        missing: 0,
        media: async (key) => {
            if (!validKey(key) || !/^(assets|inlay|inlays)\//.test(key)) return
            const file = entry(archive, key)
            return file ? bytes(file, MAX_MEDIA) : archive.fetchKey?.(key)
        },
        close: async () => {
            await archive.close?.()
        }
    }
}
export function addCard(book: Catalog, raw: Raw) {
    if (!isObject(raw) || raw.type === 'group' || Array.isArray(raw.characters)) {
        book.excluded++
        return
    }
    const id = str(raw.chaId) || str(raw.id) || '#' + book.cards.length
    const card: Card = {
        kind: 'characters',
        key: 'c' + book.cards.length,
        id,
        name: str(raw.name) || id,
        raw,
        rooms: [],
        archived: !!(raw.trashTime || raw.trashed || raw.archived)
    }
    book.cards.push(card)
    return card
}
export function addRoom(card: Card, raw: Raw, load?: () => Promise<Raw>, count?: number) {
    const id = str(raw.id) || '#' + card.rooms.length
    const room: Room = {
        kind: 'chats',
        key: card.key + '-' + card.rooms.length,
        id,
        name: str(raw.name) || id,
        raw,
        count: count ?? (!load && Array.isArray(raw.message) ? raw.message.length : undefined),
        load: async () => checkedRoom(room, load ? await load() : raw)
    }
    if (!load && (raw._stub || !Array.isArray(raw.message))) room.blocked = 'missing'
    card.rooms.push(room)
    return room
}
function checkedRoom(room: Room, r: Raw) {
    if (
        !isObject(r) ||
        !Array.isArray(r.message) ||
        r._stub ||
        (r.id && r.id !== room.id) ||
        (room.count != null && room.count !== r.message.length) ||
        r.message.some((m: any) => !isObject(m) || typeof m.data !== 'string' || !['char', 'user'].includes(m.role)) ||
        (r.message.length === 1 && /^\[Chat data could not be loaded\. Chat ID:/.test(r.message[0].data))
    )
        throw new Error('missing')
    return r
}

// Both the preview of one room and the selected-only batch go through
// checkedRoom, including message counts, stub and corruption checks.
export function batchRooms<T>(book: Catalog, read: (keys: T[]) => Promise<(key: T) => Raw | Promise<Raw>>) {
    const byRoom = new WeakMap<Room, T>()
    book.batch = async (rooms) => {
        const load = await read(rooms.map((room) => byRoom.get(room)))
        return async (room) => checkedRoom(room, await load(byRoom.get(room)))
    }
    return (card: Card, raw: Raw, key: T, count?: number) => {
        const room = addRoom(card, raw, async () => (await read([key]))(key), count)
        byRoom.set(room, key)
        return room
    }
}

export function selectedRooms(book: Catalog, keys: Set<string>): ReadRoom {
    const single: ReadRoom = (room) => room.load()
    if (!book.batch) return single
    const queue = book.cards.flatMap((c) => c.rooms.filter((room) => !room.blocked && keys.has(room.key)))
    let cursor = 0,
        end = 0
    let read = single
    return async (room) => {
        if (queue[cursor] !== room) return single(room)
        if (cursor === end) {
            let count = 0,
                bytes = 0
            do {
                bytes += queue[end].bytes ?? 0
                count += queue[end++].count ?? 0
            } while (
                end < queue.length &&
                end - cursor < 48 &&
                count + (queue[end].count ?? 0) <= 8192 &&
                bytes + (queue[end].bytes ?? 0) <= 8 * 1024 ** 2
            )
            read = single // Release the previous window before decoding the next.
            if (end > cursor + 1) {
                try {
                    read = await book.batch(queue.slice(cursor, end))
                } catch (error) {
                    // A broken or unusually large group must not hide healthy siblings.
                    if (!['limit', 'missing', 'damaged'].includes(error?.message)) throw error
                }
            }
        }
        cursor++
        return read(room)
    }
}

export function addExtras(book: Catalog, root: Raw) {
    for (const kind of extraKinds) {
        for (const raw of array(root[kind])) {
            if (!isObject(raw)) continue
            const id = str(raw.id) || str(raw.uuid) || '#' + book.extras.length
            book.extras.push({
                kind,
                key: 'x' + book.extras.length,
                id,
                name: str(raw.name) || str(raw.title) || id,
                raw
            })
        }
    }
}
export function requireCatalog(book: Catalog) {
    if (!book.cards.length && !book.extras.length && !book.excluded && !book.missing) throw new Error('empty')
    return book
}
