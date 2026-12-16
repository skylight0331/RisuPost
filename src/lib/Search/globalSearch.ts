import { standaloneWeb } from 'src/ts/web/standalone'
import { get, writable } from 'svelte/store'
import { tick } from 'svelte'
import { changeChar } from 'src/ts/characters'
import { getDatabase } from 'src/ts/storage/database.svelte'
import { MobileSideBar, ScrollToMessageStore, selectedCharID, settingsOpen } from 'src/ts/stores.svelte'

export const globalSearchOpen = writable(false)

export interface GlobalSearchResult {
    chaId: string
    characterName: string
    chatId: string
    chatIndex: number
    chatName: string
    messageIndex: number
    role: 'user' | 'char'
    time: number | null
    archived: boolean
    trashed: boolean
    snippet: {
        text: string
        highlights: { start: number, end: number }[]
        before: boolean
        after: boolean
    }
}

export interface GlobalSearchPage {
    results: GlobalSearchResult[]
    nextCursor: string | null
}

export async function searchChats(
    q: string,
    opts: { cursor?: string | null, limit?: number, archived?: boolean, trash?: boolean, signal?: AbortSignal } = {},
): Promise<GlobalSearchPage> {
    if (standaloneWeb) {
        const { localSearch } = await import('src/ts/web/query')
        return localSearch(getDatabase(), q, opts)
    }
    const params = new URLSearchParams({ q })
    if (opts.cursor) params.set('cursor', opts.cursor)
    if (opts.limit) params.set('limit', String(opts.limit))
    if (opts.archived) params.set('archived', '1')
    if (opts.trash) params.set('trash', '1')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    const res = await fetch(`/api/search/chats?${params.toString()}`, {
        headers: { 'risu-auth': await forageStorage.createAuth() },
        signal: opts.signal,
    })
    if (!res.ok) throw new Error(`${res.status}`)
    const json = await res.json()
    return { results: json.results ?? [], nextCursor: json.nextCursor ?? null }
}

/** Split a snippet into plain / highlighted segments for rendering. */
export function snippetSegments(snippet: GlobalSearchResult['snippet']): { text: string, hit: boolean }[] {
    const out: { text: string, hit: boolean }[] = []
    let pos = 0
    for (const h of snippet.highlights) {
        if (h.start > pos) out.push({ text: snippet.text.slice(pos, h.start), hit: false })
        out.push({ text: snippet.text.slice(h.start, h.end), hit: true })
        pos = h.end
    }
    if (pos < snippet.text.length) out.push({ text: snippet.text.slice(pos), hit: false })
    return out
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Open the chat a result points to, then scroll to and highlight the message.
 * Chat bodies are lazy-loaded, so the scroll request waits until the chat is
 * hydrated and its screen is mounted. Returns false when the chat is gone.
 */
export async function openSearchResult(result: GlobalSearchResult): Promise<boolean> {
    const db = getDatabase()
    const index = db.characters.findIndex((c) => c?.chaId === result.chaId)
    const character = db.characters[index]
    const chatIndex = character?.chats.findIndex((c) => c?.id === result.chatId) ?? -1
    if (index < 0 || chatIndex < 0) return false
    character.chatPage = chatIndex
    changeChar(index)
    settingsOpen.set(false)
    MobileSideBar.set(0)

    for (let i = 0; i < 150; i++) {
        await tick()
        const current = getDatabase().characters[get(selectedCharID)]
        const chat = current?.chats?.[current.chatPage]
        if (current?.chaId !== result.chaId || chat?.id !== result.chatId) return true
        if (!chat._placeholder && (chat.message?.length ?? 0) > result.messageIndex
            && document.querySelector('.default-chat-screen')) {
            ScrollToMessageStore.value = result.messageIndex
            return true
        }
        await sleep(100)
    }
    return true
}
