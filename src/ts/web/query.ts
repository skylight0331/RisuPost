import type { GlobalSearchPage, GlobalSearchResult } from 'src/lib/Search/globalSearch'
import type { ChatStat } from '../chatManage/chatManage'
import type { Chat, Database, character } from '../storage/databaseTypes'
import { chatPrefix, blockKey, blockSize, LocalLibrary } from './library'
import { decodeText, vault, type Vault } from './vault'

export async function localStats(chaId: string, store: Vault = vault): Promise<ChatStat[] | null> {
    const char = await new LocalLibrary(store).readCharacter(chaId)
    if (!char) return null
    const heads = await store.read(char.chats.map(c => chatPrefix(chaId, c.id) + 'head'))
    return heads.map((row, index) => {
        const h = row ? JSON.parse(decodeText(row)) : null
        return { id: char.chats[index].id, index, messages: h?.count ?? null, userMessages: h?.stats?.userMessages ?? null,
            firstMessageAt: h?.stats?.firstMessageAt ?? null, lastMessageAt: h?.stats?.lastMessageAt ?? null,
            chars: h?.stats?.chars ?? null }
    })
}

const abort = (signal?: AbortSignal) => {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
}

function snippet(text: string, terms: string[]): GlobalSearchResult['snippet'] | null {
    const original = text.normalize('NFC')
    const lower = original.toLowerCase()
    if (!terms.every(t => lower.includes(t))) return null
    const first = Math.min(...terms.map(t => lower.indexOf(t)))
    let from = Math.max(0, first - 60), end = Math.min(original.length, first + 120 + Math.max(...terms.map(t => t.length)))
    if (/[\uDC00-\uDFFF]/.test(original.charAt(from))) from--
    if (/[\uDC00-\uDFFF]/.test(original.charAt(end))) end++
    const slice = original.slice(from, end)
    const folded = slice.toLowerCase()
    const hits: { start: number, end: number }[] = []
    for (const t of terms) {
        let start = 0
        while ((start = folded.indexOf(t, start)) >= 0) {
            hits.push({ start, end: start + t.length })
            start += t.length
        }
    }
    const highlights: typeof hits = []
    for (const hit of hits.sort((a,b) => a.start - b.start)) {
        const prev = highlights.at(-1)
        if (prev && hit.start <= prev.end) prev.end = Math.max(prev.end, hit.end)
        else highlights.push(hit)
    }
    return { text: slice, highlights, before: from > 0, after: end < original.length }
}

type Options = { cursor?: string | null, limit?: number, archived?: boolean, trash?: boolean, signal?: AbortSignal }
export async function localSearch(db: Database, q: string, opts: Options, store: Vault = vault): Promise<GlobalSearchPage> {
    const results: GlobalSearchResult[] = []
    const query = q.normalize('NFC').slice(0,200).match(/"[^"]+"|\S+/g) ?? []
    const terms = [...new Set(query.map(s => s.replace(/^"(.+)"$/, '$1').toLowerCase().trim()).filter(Boolean))].slice(0, 8)
    const limit = Math.min(200, Math.max(1, opts.limit || 50))
    if (!terms.length) return { results, nextCursor: null }
    const refs: { char: character, archived: boolean, trashed: boolean }[] = []
    for (const char of db.characters) {
        if (!char.trashTime || opts.trash) refs.push({ char, archived: false, trashed: !!char.trashTime })
    }
    if (opts.archived || opts.trash) {
        const reader = new LocalLibrary(store)
        for (const stub of db.nodeOnlyArchivedCharacters ?? []) {
            if (stub.trashedAt ? !opts.trash : !opts.archived) continue
            abort(opts.signal)
            const char = await reader.readCharacter(stub.chaId)
            if (char) refs.push({ char, archived: true, trashed: !!stub.trashedAt })
        }
    }
    const groups = refs.map(r => ({ ...r, chats: r.char.chats.map((chat, index) => ({ chat, index }))
        .sort((a,b) => (b.chat.lastDate || 0) - (a.chat.lastDate || 0)) }))
        .sort((a,b) => (b.chats[0]?.chat.lastDate || 0) - (a.chats[0]?.chat.lastDate || 0))
    let resume: [string,string,number] | null = null
    if (opts.cursor) {
        try {
            const [chaId, id, index] = JSON.parse(opts.cursor)
            if (Number.isSafeInteger(index) && index >= 0 && groups.some(g => g.char.chaId === chaId && g.chats.some(c => c.chat.id === id)))
                resume = [chaId, id, index]
        } catch { /* invalid cursor starts a new search */ }
    }
    let lastYield = performance.now()
    for (const { char, chats, archived, trashed } of groups) {
        for (const { chat, index } of chats) {
            abort(opts.signal)
            if (resume && (char.chaId !== resume[0] || chat.id !== resume[1])) continue
            const prefix = chatPrefix(char.chaId, chat.id)
            const live = chat._placeholder || archived ? undefined : chat.message
            const header = !live && await store.readOne(prefix + 'head')
            if (!live && !header) throw Error('Missing chat body')
            const total = live ? live.length : JSON.parse(decodeText(header)).count
            let offset = Math.min(total - 1, resume?.[2] ?? Infinity)
            resume = null
            // Only the current block of an unopened chat is decoded. Stop as
            // soon as a page is full and yield during scans of loaded rooms.
            while (offset >= 0) {
                abort(opts.signal)
                const part = Math.floor(offset / blockSize)
                const start = part * blockSize
                const rows: Chat['message'] = live ?? JSON.parse(decodeText(await store.readOne(blockKey(prefix, part))))
                for (; offset >= start; offset--) {
                    if (offset % 64 === 0 && performance.now() - lastYield > 10) {
                        await new Promise(r => setTimeout(r, 0))
                        abort(opts.signal)
                        lastYield = performance.now()
                    }
                    const m = rows[live ? offset : offset - start]
                    if (!m?.data) continue
                    const match = snippet(m.data, terms)
                    if (!match) continue
                    if (results.length >= limit) return { results, nextCursor: JSON.stringify([char.chaId, chat.id, offset]) }
                    results.push({ chaId: char.chaId, characterName: char.name, chatId: chat.id, chatIndex: index,
                        chatName: chat.name, messageIndex: offset, role: m.role === 'user' ? 'user' : 'char',
                        time: Number.isFinite(m.time) ? m.time : null, archived, trashed, snippet: match })
                }
            }
        }
    }
    return { results, nextCursor: null }
}
