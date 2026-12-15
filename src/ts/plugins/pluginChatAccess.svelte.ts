// App side of pluginChatHydration.ts: where plugin copies get their chats
// filled, and where plugin write-backs land in DBState and the save tracker.
import { get } from "svelte/store"
import { safeSubscriber } from 'src/ts/safeSubscriber'
import isEqual from "lodash/isEqual"
import { isMobile } from "../platform"
import { DBState, selectedCharID } from "../stores.svelte"
import { normalizeChat, type Chat } from "../storage/database.svelte"
import { fetchChatFromServer, saveChatToServer } from "../storage/chatStorage"
import { requestImmediateSave, trackCharacterForSave, trackChatForSave } from "../globalApi.svelte"
import { chatGenKey, generationStates, isChatGenerating, isInAwaitedPluginHook, isReplyStreaming } from "../process/generationState"
import { assertPluginWriteAllowed } from "../process/generationPin"
import {
    applyStubFields,
    createPluginChatHydrator,
    isPlaceholderChat,
    isUntouchedPlaceholderBody,
    mergePluginChat,
    mergePluginChats,
    protectGeneratedMessages,
    type ChatMergeContext,
    type ChatMergeEntry,
    type FillResult,
    type PluginChat,
} from "./pluginChatHydration"

export const pluginChatHydrator = createPluginChatHydrator(
    (chaId, chatIndex, chatId) => fetchChatFromServer(chaId, chatIndex, chatId) as Promise<PluginChat | null>,
    { cacheLimitBytes: (isMobile ? 32 : 96) * 1024 * 1024 },
)

if (typeof window !== 'undefined') {
    // Another device changed data: cached bodies may be stale.
    window.addEventListener('risu-sync-data-arrived', () => pluginChatHydrator.invalidate())
}

/**
 * getDatabase(): bytes of chat bodies loaded from the server per call.
 * Cached bodies (any earlier plugin read) are always filled; past the budget
 * the rest stay placeholders (`_placeholder: true`). See migrationGuide.md.
 */
export const DATABASE_CHAT_LOAD_BUDGET_BYTES = 48 * 1024 * 1024

/** getCharacter*(): fill every unopened chat of that character in the detached copy. */
export async function fillPluginCharacterChats<T extends { chaId?: string; chats?: any[] } | null | undefined>(snapshot: T): Promise<T> {
    if (!snapshot?.chaId || !Array.isArray(snapshot.chats)) return snapshot
    await pluginChatHydrator.fillChats(snapshot.chats, snapshot.chaId, { concurrency: isMobile ? 2 : 6 })
    return snapshot
}

/** getDatabase(): fill unopened chats of every character, within the load budget. */
export async function fillPluginDatabaseChats(subset: { characters?: any[] }): Promise<FillResult> {
    const total: FillResult = { filled: 0, left: 0, loadedBytes: 0 }
    if (!Array.isArray(subset.characters)) return total
    // The selected character first and in full (as getCharacter would): it
    // is what a plugin usually works on; the budget applies to the rest.
    const selectedChaId = DBState.db.characters?.[get(selectedCharID)]?.chaId
    const ordered = [...subset.characters].sort((a, b) => Number(b?.chaId === selectedChaId) - Number(a?.chaId === selectedChaId))
    for (const character of ordered) {
        if (!character?.chaId || !Array.isArray(character.chats)) continue
        const isSelected = !!selectedChaId && character.chaId === selectedChaId
        const result = await pluginChatHydrator.fillChats(character.chats, character.chaId, {
            concurrency: isMobile ? 2 : 6,
            loadBudgetBytes: isSelected ? undefined : Math.max(0, DATABASE_CHAT_LOAD_BUDGET_BYTES - total.loadedBytes),
        })
        total.filled += result.filled
        total.left += result.left
        total.loadedBytes += result.loadedBytes
    }
    if (total.left > 0) {
        console.warn(`[plugin] getDatabase(): ${total.left} chat(s) were not loaded (over the ${DATABASE_CHAT_LOAD_BUDGET_BYTES / 1024 / 1024}MB read budget) and keep _placeholder: true — read them with getChatFromIndex`)
    }
    return total
}

/** getChatFromIndex() on an unopened chat: the server's copy (not loaded into the app). */
export async function loadPluginChat(chaId: string, chatIndex: number, slot: PluginChat): Promise<PluginChat | null> {
    return pluginChatHydrator.loadChat(chaId, chatIndex, slot)
}

function mergeContext(chaId: string): ChatMergeContext {
    return {
        chaId,
        hydrator: pluginChatHydrator,
        isGenerating: (chatId) => isChatGenerating(chatGenKey(chatId)),
        equal: (a, b) => isEqual(a, b),
    }
}

function isOpenChat(charIndex: number, chatId: string | undefined): boolean {
    if (charIndex !== get(selectedCharID)) return false
    const char = DBState.db.characters?.[charIndex]
    return !!chatId && char?.chats?.[char.chatPage]?.id === chatId
}

function charIndexOf(chaId: string): number {
    return (DBState.db.characters ?? []).findIndex((c) => c?.chaId === chaId)
}

/** Queue saves for the chats a merge changed and the character itself. */
function trackMergedWrites(chaId: string, entries: ChatMergeEntry[], options: { trackCharacter: boolean }) {
    for (const entry of entries) {
        if (!entry.chatId) continue
        if (entry.outcome === 'changed' || entry.outcome === 'new') {
            pluginChatHydrator.invalidate(chaId, entry.chatId)
            trackChatForSave(chaId, entry.chatId)
        } else if (entry.outcome === 'deferred') {
            void applyChatAfterGeneration(chaId, entry.chatId, entry.incoming).catch((error) => {
                console.warn('[plugin] a chat write held during generation was not applied', error)
            })
        }
    }
    // A character other than the selected one is not followed by the save
    // effect; without this, nothing is saved until some unrelated edit.
    if (options.trackCharacter) trackCharacterForSave(chaId)
    void requestImmediateSave()
}

/**
 * Merges the chats of a plugin's character write-back against the stored
 * character (by chaId) in place: placeholders and unedited filled copies keep
 * the stored chat, a generating chat keeps its reply. Call before assigning
 * the character into DBState, then trackPluginCharacterWrite after.
 */
export function mergePluginCharacterChats(incoming: any, stored: any): ChatMergeEntry[] {
    if (!incoming || typeof incoming !== 'object' || !Array.isArray(incoming.chats) || !stored?.chaId) return []
    if (incoming.chaId !== undefined && incoming.chaId !== stored.chaId) return []
    const { chats, entries } = mergePluginChats(incoming.chats, stored.chats, mergeContext(stored.chaId))
    incoming.chats = chats.map((chat) => (chat && typeof chat === 'object' && !isPlaceholderChat(chat) ? normalizeChat(chat as Partial<Chat>) : chat))
    return entries
}

/** After a character write-back is in DBState: queue what the save effect will not see. */
export function trackPluginCharacterWrite(chaId: string, entries: ChatMergeEntry[]) {
    if (!chaId) return
    const index = charIndexOf(chaId)
    trackMergedWrites(chaId, entries, { trackCharacter: index !== -1 && index !== get(selectedCharID) })
}

/** Character write-back at an index (setCharacter / setCharacterToIndex). */
export function applyPluginCharacterWrite(index: number, incoming: any) {
    const stored = DBState.db.characters?.[index]
    if (!stored) return
    const entries = mergePluginCharacterChats(incoming, stored)
    DBState.db.characters[index] = incoming
    trackPluginCharacterWrite(DBState.db.characters[index]?.chaId ?? stored.chaId, entries)
}

/**
 * setDatabase*({characters}): merges each incoming character's chats against
 * the stored character with the same chaId, in place. Returns a function to
 * call once the array is in DBState.
 */
export function mergePluginCharactersArray(incoming: any[]): () => void {
    if (!Array.isArray(incoming)) return () => {}
    const storedById = new Map<string, any>()
    for (const character of DBState.db.characters ?? []) {
        if (character?.chaId && !storedById.has(character.chaId)) storedById.set(character.chaId, character)
    }
    const pending: { chaId: string; entries: ChatMergeEntry[] }[] = []
    for (const character of incoming) {
        const stored = character?.chaId ? storedById.get(character.chaId) : undefined
        if (!stored || character === stored) continue
        pending.push({ chaId: stored.chaId, entries: mergePluginCharacterChats(character, stored) })
    }
    return () => {
        for (const { chaId, entries } of pending) trackPluginCharacterWrite(chaId, entries)
    }
}

const GENERATION_WAIT_LIMIT_MS = 15 * 60 * 1000

function waitForGenerationEnd(key: string): Promise<boolean> {
    return new Promise((resolve) => {
        let unsubscribe: (() => void) | undefined
        let done = false
        const finish = (ended: boolean) => {
            if (done) return
            done = true
            clearTimeout(timer)
            queueMicrotask(() => unsubscribe?.())
            resolve(ended)
        }
        const timer = setTimeout(() => finish(false), GENERATION_WAIT_LIMIT_MS)
        unsubscribe = generationStates.subscribe(safeSubscriber('plugin-chat-wait-generation', (states) => {
            if (!states.has(key)) finish(true)
        }))
    })
}

/**
 * A plugin wrote a chat while it was generating. Wait until the reply is
 * done, then apply the write with the messages of that generation kept
 * (protectGeneratedMessages). Streaming writes by position, so applying
 * earlier could also put the reply into another message.
 */
export async function applyChatAfterGeneration(chaId: string, chatId: string, incoming: PluginChat): Promise<void> {
    const key = chatGenKey(chatId)
    const since = get(generationStates).get(key)?.startedAt ?? Date.now()
    // Made from plugin code the send pipeline is awaiting (a replacer, a
    // script handler, a chat output listener): the reply cannot end before
    // that code returns, so waiting here would hold the send (and the chat's
    // "generating" state) until the wait limit. Outside the stream the
    // pipeline re-reads the chat after the hook, so the write lands now; while
    // the reply streams by position it is queued behind the reply instead,
    // without making the hook wait.
    if (isChatGenerating(key) && isInAwaitedPluginHook()) {
        // This chat's own send awaits the hook: outside the stream it re-reads
        // the chat after the hook, so the write lands now.
        if (isInAwaitedPluginHook(key) && !isReplyStreaming(key)) {
            applyHeldChatWrite(chaId, chatId, incoming, since)
            return
        }
        // Streaming by position, or another chat's send awaits the hook
        // (0.8.5): that send holds the send lock while the hook runs, so this
        // chat's reply cannot end before the hook returns. Queued behind the
        // reply, without making the hook wait.
        void waitThenApplyChatWrite(chaId, chatId, incoming, key, since).catch((error) => {
            console.warn('[plugin] a chat write held during generation was not applied', error)
        })
        return
    }
    await waitThenApplyChatWrite(chaId, chatId, incoming, key, since)
}

async function waitThenApplyChatWrite(chaId: string, chatId: string, incoming: PluginChat, key: string, since: number): Promise<void> {
    // Auto-continue and resend end and restart under the same key.
    for (let round = 0; round < 8; round++) {
        if (!isChatGenerating(key)) break
        const ended = await waitForGenerationEnd(key)
        if (!ended) throw new Error('chat is still generating; the plugin write was dropped')
        await Promise.resolve()
    }
    applyHeldChatWrite(chaId, chatId, incoming, since)
}

/** Applies a write held for a generating chat, keeping that generation's messages. */
function applyHeldChatWrite(chaId: string, chatId: string, incoming: PluginChat, since: number): void {
    const charIndex = charIndexOf(chaId)
    if (charIndex === -1) return
    const char = DBState.db.characters[charIndex]
    const chatIndex = (char.chats ?? []).findIndex((chat) => chat?.id === chatId)
    if (chatIndex === -1) return
    const stored = char.chats[chatIndex] as PluginChat
    const merged: PluginChat = { ...incoming, id: chatId }
    if (!isPlaceholderChat(stored)) {
        merged.message = protectGeneratedMessages(
            Array.isArray(incoming.message) ? incoming.message : [],
            $state.snapshot(stored.message ?? []) as any[],
            since,
        )
    }
    const { chat, outcome } = mergePluginChat(merged, stored, { ...mergeContext(chaId), isGenerating: () => false })
    if (outcome === 'changed' || outcome === 'new') {
        char.chats[chatIndex] = normalizeChat(chat as Partial<Chat>)
    }
    trackMergedWrites(chaId, [{ chatId, outcome, incoming: merged }], { trackCharacter: charIndex !== get(selectedCharID) })
}

/**
 * setChatToIndex(): one chat. Throws for a write that cannot be applied
 * without losing content (same message as before 0.5.0).
 */
export async function applyPluginChatWrite(charIndex: number, chatIndex: number, chat: any): Promise<void> {
    // A handler of a send Stop force-released, waking up: refused (generationPin).
    assertPluginWriteAllowed()
    const char = DBState.db.characters?.[charIndex]
    const slot = char?.chats?.[chatIndex] as PluginChat | undefined
    if (!char || !slot) return
    if (!chat || typeof chat !== 'object') return
    // A chat built from scratch keeps the slot's id: the server stores chat
    // bodies by id.
    if (!chat.id && slot.id) chat.id = slot.id
    const chaId = char.chaId
    const sameChat = chat.id === slot.id
    if (isPlaceholderChat(chat)) {
        // Only stub fields (name, folder, …) can be applied from a
        // placeholder; a changed body would be dropped, so say so.
        if (!sameChat || !isUntouchedPlaceholderBody(chat)) {
            throw new Error('setChatToIndex: this chat is not loaded; read it with getChatFromIndex first')
        }
        applyStubFields(slot, chat)
        trackMergedWrites(chaId, [], { trackCharacter: charIndex !== get(selectedCharID) })
        return
    }
    const { chat: out, outcome } = mergePluginChat(chat, sameChat ? slot : undefined, mergeContext(chaId))
    if (outcome === 'refused') {
        throw new Error('setChatToIndex: this chat is not loaded; read it with getChatFromIndex first')
    }
    if (outcome === 'deferred') {
        await applyChatAfterGeneration(chaId, slot.id!, chat)
        return
    }
    if (outcome === 'unchanged') {
        trackMergedWrites(chaId, [], { trackCharacter: charIndex !== get(selectedCharID) })
        return
    }
    char.chats[chatIndex] = normalizeChat(out as Partial<Chat>)
    const saved = char.chats[chatIndex]
    if (!sameChat && slot.id) pluginChatHydrator.invalidate(chaId, slot.id)
    if (saved.id) pluginChatHydrator.invalidate(chaId, saved.id)
    // Only the open chat is saved by change tracking; save any other chat
    // directly or the write is lost on reload.
    if (!isOpenChat(charIndex, saved.id) && saved.id) {
        await saveChatToServer(chaId, chatIndex, saved.id, $state.snapshot(saved) as any)
    }
    trackMergedWrites(chaId, [], { trackCharacter: charIndex !== get(selectedCharID) })
}
