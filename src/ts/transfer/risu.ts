import { Unpackr } from 'msgpackr/index-no-eval'
import { Decompress } from 'fflate'
import { bytes, decodeText, entry, MAX_DATA, validKey } from './files'
import { addCard, addExtras, addRoom, array, extraKinds, isObject, str, type Catalog, type Raw } from './catalog'

function inflate(src: Uint8Array, limit = MAX_DATA) {
    let length = 0
    const chunks: Uint8Array[] = []
    const stream = new Decompress((chunk) => {
        length += chunk.length
        if (length > limit) throw new Error('limit')
        chunks.push(chunk)
    })
    for (let pos = 0; pos < src.length; pos += 32768)
        stream.push(src.subarray(pos, pos + 32768), pos + 32768 >= src.length)
    const result = new Uint8Array(length)
    let offset = 0
    for (const chunk of chunks) {
        result.set(chunk, offset)
        offset += chunk.length
    }
    return result
}

const ascii = (data: Uint8Array, n: number) => String.fromCharCode(...data.subarray(0, n))
function legacy(data: Uint8Array): Raw {
    if (ascii(data, 10) === '\0RISUSAVE\0') {
        const kind = data[10]
        if (![7, 8, 9].includes(kind)) throw new Error('format')
        data = kind === 7 ? data.subarray(11) : inflate(data.subarray(11))
    } else if (ascii(data, 6) === '\0\0RISU') data = data.subarray(6)
    else if ((data[0] === 31 && data[1] === 139) || data[0] === 120) data = inflate(data)
    if (data[0] === 123 || data[0] === 239 || [32, 10, 13, 9].includes(data[0])) return JSON.parse(decodeText(data))
    return new Unpackr({ int64AsType: 'number', useRecords: false }).decode(data)
}

interface RecordBlock {
    type: number
    name: string
    value: Raw
}
async function blocks(book: Catalog, data: Uint8Array, get?: (key: string) => Promise<Uint8Array | undefined>) {
    const root: Raw = Object.create(null)
    const records: RecordBlock[] = []
    let i = 9,
        remaining = MAX_DATA
    const loaded = new Set<string>()
    while (i < data.length) {
        if (i + 7 > data.length) throw new Error('damaged')
        let type = data[i++]
        const compressed = data[i++]
        const n = data[i++]
        if (i + n + 4 > data.length || compressed > 1) throw new Error('damaged')
        const name = decodeText(data.subarray(i, i + n))
        i += n
        const size = new DataView(data.buffer, data.byteOffset + i, 4).getUint32(0, true)
        i += 4
        if (size > data.length - i) throw new Error('damaged')
        let part = data.subarray(i, i + size)
        i += size
        loaded.add(name)
        if (type === 0 || type > 8) continue
        if (compressed) part = inflate(part, remaining)
        if (type === 6) {
            const info = JSON.parse(decodeText(part))
            if (info.v !== 1 || info.name !== name || !validKey(name) || name.includes('/')) throw new Error('damaged')
            type = info.type
            if (![1, 2, 3, 4, 5, 7, 8].includes(type)) continue
            const key = 'remotes/' + name + '.local.bin'
            const remote = entry(book.archive, key)
            const content = remote ? await bytes(remote, remaining) : await get?.(key)
            if (!content) {
                if (type !== 3) book.missing++
                continue
            }
            part = content
        }
        remaining -= part.length
        if (remaining < 0) throw new Error('limit')
        let value: Raw
        try {
            value = JSON.parse(decodeText(part))
        } catch {
            if (type === 3) continue
            throw new Error('damaged')
        }
        if (type === 1) {
            for (const k of ['__directory', 'characters', 'nodeOnlyArchivedCharacters', ...extraKinds]) {
                if (value[k] != null) root[k] ??= value[k]
            }
        } else if (type === 4) root.botPresets = value
        else if (type === 5) root.modules = value
        else if (type === 8 && extraKinds.includes(value.key)) root[value.key] = value.data
        else if ([2, 3, 7].includes(type)) records.push({ type, name, value })
    }
    const chars = records.filter((r) => r.type !== 3)
    if (chars.length) root.characters = chars.map((r) => r.value)
    for (const k of array(root.__directory))
        if (typeof k === 'string' && !loaded.has(k) && !k.startsWith('chat-')) book.missing++
    return { root, payloads: records.filter((r) => r.type === 3).map((r) => r.value) }
}

export function populateRisuCatalog(book: Catalog, root: Raw, payloads: Raw[] = []) {
    if (!isObject(root)) throw new Error('format')
    const split = new Map<string, Map<string, Raw | null>>()
    for (const p of payloads) {
        if (!str(p?.chaId) || !str(p?.chatId) || !isObject(p.chat)) continue
        const list = split.get(p.chaId) || new Map<string, Raw | null>()
        list.set(
            p.chatId,
            list.has(p.chatId) || (p.chat.id && p.chat.id !== p.chatId) ? null : { ...p.chat, id: p.chatId }
        )
        split.set(p.chaId, list)
    }
    const owners = new Set<string>()
    for (const raw of array(root.characters)) {
        const card = addCard(book, raw)
        if (!card) continue
        if (owners.has(card.id) && split.has(card.id)) throw new Error('ambiguous')
        owners.add(card.id)
        const marker = raw.chats
        if (Array.isArray(marker)) {
            for (const room of marker) addRoom(card, isObject(room) ? room : {})
        } else if (marker?.__risuSplitChats === 1 && Array.isArray(marker.ids)) {
            const ids = new Set<string>()
            for (const id of marker.ids) {
                if (!str(id) || ids.has(id)) {
                    book.missing++
                    continue
                }
                ids.add(id)
                addRoom(card, split.get(card.id)?.get(id) || { id })
            }
            for (const id of split.get(card.id)?.keys() || []) if (!ids.has(id)) book.missing++
        } else if (marker != null || raw._stub) book.missing++
    }
    for (const [id, rows] of split) if (!owners.has(id)) book.missing += rows.size
    book.excluded += array(root.nodeOnlyArchivedCharacters).length
    addExtras(book, root)
    return book
}

export async function readRisu(book: Catalog, input: Uint8Array, get = book.archive.fetchKey) {
    const { root, payloads } =
        ascii(input, 9) === 'RISUSAVE\0'
            ? await blocks(book, input, get)
            : { root: legacy(input), payloads: [] as Raw[] }
    return populateRisuCatalog(book, root, payloads)
}
