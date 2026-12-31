import { Packr } from 'msgpackr/index-no-eval'
import type { Chat } from './databaseTypes'

// Same limits as routes/db/transfer.rs. A long single chat still goes through
// the normal full-chat transport (including its compression and retry policy).
const maxRows = 128
const maxBytes = 8 * 1024 * 1024
type Request = (path: string, init: RequestInit) => Promise<Response>
interface Key {
    owner: string
    id: string
}
export interface ImportedChat extends Key {
    index: number
    chat: Chat
}

function unsupported(res: Response) {
    return res.status === 404 || res.status === 405 || res.status === 413
}

export async function saveImportedChats(
    rows: ImportedChat[],
    request: Request,
    saveOne: (row: ImportedChat) => Promise<void>
) {
    const encoder = new Packr({ useRecords: false })
    let supported = true
    let start = 0
    while (start < rows.length) {
        if (!supported || start === rows.length - 1) {
            await saveOne(rows[start++])
            continue
        }
        // Encode each pair once, then prepend a MessagePack array16 header.
        // This keeps the byte bound even when neighboring chats are enormous.
        const parts: Uint8Array[] = []
        let size = 3
        for (let i = start; i < rows.length && parts.length < maxRows; i++) {
            const { owner, chat } = rows[i]
            const bytes = encoder.encode([owner, chat])
            if (size + bytes.length > maxBytes) break
            parts.push(bytes)
            size += bytes.length
        }
        if (parts.length < 2) {
            await saveOne(rows[start++])
            continue
        }
        const body = new Uint8Array(size)
        body.set([0xdc, 0, parts.length])
        let offset = 3
        for (const part of parts) {
            body.set(part, offset)
            offset += part.length
        }
        const res = await request('/api/chat-content/import', {
            method: 'POST',
            headers: { 'content-type': 'application/octet-stream' },
            body
        })
        if (unsupported(res)) {
            supported = false
            continue
        }
        if (!res.ok || (await res.json()).imported !== parts.length)
            throw new Error('Chat import failed (' + res.status + ')')
        start += parts.length
    }
}

// Verify against the stored version, never an echo of the uploaded bytes.
// Missing, evicted, or different snapshots require a full read and comparison.
export async function verifyImportedChats<T extends Key>(
    rows: T[],
    request: Request | undefined,
    expected: (row: T) => string,
    verifyOne: (row: T) => Promise<void>
) {
    for (let start = 0; start < rows.length; start += maxRows) {
        const batch = rows.slice(start, start + maxRows)
        let hashes: unknown
        if (request && batch.length > 1) {
            const res = await request('/api/chat-content/verify', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(batch.map(({ owner, id }) => [owner, id]))
            })
            if (unsupported(res)) request = undefined
            else {
                if (!res.ok) throw new Error('Chat verification failed (' + res.status + ')')
                hashes = (await res.json()).snapshots
                if (!Array.isArray(hashes) || hashes.length !== batch.length) throw new Error('Incomplete verification')
            }
        }
        for (const [i, row] of batch.entries()) {
            if (!Array.isArray(hashes) || !hashes[i] || hashes[i] !== expected(row)) await verifyOne(row)
        }
    }
}
