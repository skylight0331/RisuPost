// Applies the chat-management plans of chatManage.ts to a character in the
// live database. Every step re-finds chats by id, so a list that changed
// between preview and apply never redirects a change to another chat.
import { v4 } from 'uuid'
import type { Chat, ChatFolder, character } from 'src/ts/storage/database.svelte'
import { isChatIdGenerating } from 'src/ts/process/generationState'
import { downloadFile, requestImmediateSave } from 'src/ts/globalApi.svelte'
import { fetchChatFromServer } from 'src/ts/storage/chatStorage'
import { setPinned, type MonthPlan, type RenameStep } from './chatManage'

function save() {
    void requestImmediateSave()
}

/** Replace the chat array, keeping the open chat open (by identity). */
function replaceChats(chara: character, next: Chat[]) {
    const current = chara.chats[chara.chatPage]
    chara.chats = next
    const idx = next.indexOf(current)
    chara.chatPage = idx === -1 ? 0 : idx
}

export function togglePin(chara: character, chatId: string | undefined, pinned?: boolean) {
    if (!chatId) return
    const now = (chara.pinnedChats ?? []).includes(chatId)
    chara.pinnedChats = setPinned(chara.pinnedChats, chatId, pinned ?? !now, chara.chats)
    save()
}

export function applyRenumber(chara: character, steps: readonly RenameStep[]): number {
    let done = 0
    for (const s of steps) {
        const chat = chara.chats[s.index]?.id === s.id ? chara.chats[s.index] : chara.chats.find((c) => c?.id && c.id === s.id)
        if (!chat || (chat.name ?? '') !== s.from) continue
        chat.name = s.to
        done++
    }
    if (done) save()
    return done
}

/** Put chats into month folders; missing folders are created (folded), newest first at the top. */
export function applyMonthFolders(chara: character, plan: MonthPlan, chatIds: readonly (string | undefined)[]): number {
    const folders: ChatFolder[] = [...(chara.chatFolders ?? [])]
    const created: ChatFolder[] = []
    let moved = 0
    for (const m of plan.months) {
        let folderId = m.folderId && folders.some((f) => f.id === m.folderId) ? m.folderId : null
        if (!folderId) {
            const existing = folders.find((f) => f.name === m.key)
            folderId = existing?.id ?? null
        }
        if (!folderId) {
            const f: ChatFolder = { id: v4(), name: m.key, folded: true }
            created.push(f)
            folderId = f.id
        }
        for (const i of m.indices) {
            const id = chatIds[i]
            const chat = chara.chats[i]?.id === id ? chara.chats[i] : chara.chats.find((c) => c?.id && c.id === id)
            if (!chat || chat.folderId === folderId) continue
            chat.folderId = folderId
            moved++
        }
    }
    chara.chatFolders = [...created, ...folders]
    if (moved || created.length) save()
    return moved
}

/** Remove chats by id. Never removes the open chat, a generating chat or the last chat. */
export function deleteChats(chara: character, ids: ReadonlySet<string>): number {
    const current = chara.chats[chara.chatPage]
    // A chat generating a reply is kept too (its reply would be dropped).
    const next = chara.chats.filter((c) => !(c?.id && ids.has(c.id) && c !== current && !isChatIdGenerating(c.id)))
    if (next.length === 0) return 0
    const removed = chara.chats.length - next.length
    if (!removed) return 0
    replaceChats(chara, next)
    if (chara.pinnedChats?.length) chara.pinnedChats = chara.pinnedChats.filter((p) => next.some((c) => c?.id === p))
    save()
    return removed
}

/**
 * Download the given chats as one "risuAllChats" file (the format the chat
 * list's import button reads back). Bodies come from memory when open, from
 * the server otherwise, without opening them. Throws when any body is missing.
 */
export async function exportChatsBackup(chara: character, ids: readonly string[]): Promise<void> {
    const out: Chat[] = []
    for (const id of ids) {
        const index = chara.chats.findIndex((c) => c?.id === id)
        const chat = chara.chats[index]
        if (!chat) continue
        if (!chat._placeholder) {
            out.push($state.snapshot(chat) as Chat)
            continue
        }
        const full = await fetchChatFromServer(chara.chaId, index, id)
        if (!full) throw new Error(`chat not found on server: ${chat.name}`)
        out.push(full)
    }
    const folderIds = new Set(out.map((c) => c.folderId).filter(Boolean))
    const date = new Date().toISOString().replace(/[:.]/g, '-')
    const body = JSON.stringify({ type: 'risuAllChats', ver: 2, data: out, folders: (chara.chatFolders ?? []).filter((f) => folderIds.has(f.id)) })
    await downloadFile(`${chara.name}_removed_chats_${date}`.replace(/[<>:"/\\|?*.,]/g, '') + '.json', body)
}
