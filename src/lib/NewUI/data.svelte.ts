// Read-only views over the shared database for New RisuPost UI, plus thin
// wrappers around the existing actions. No state is copied here.

import { get } from 'svelte/store'
import { v4 } from 'uuid'
import { DBState, ReloadGUIPointer, selectedCharID } from 'src/ts/stores.svelte'
import { newChatModelDefaults, type folder } from 'src/ts/storage/database.svelte'
import { changeChatTo, requestImmediateSave } from 'src/ts/globalApi.svelte'
import { getCharacterIndexObject } from 'src/ts/util'

export type CharEntry = {
    type: 'char'
    index: number
    chaId: string
    name: string
    image: string
    last: number
}
export type ArchivedEntry = {
    type: 'archived'
    chaId: string
    name: string
    image: string
}
export type FolderEntry = {
    type: 'folder'
    id: string
    name: string
    color: string
    items: (CharEntry | ArchivedEntry)[]
}
export type ListEntry = CharEntry | ArchivedEntry | FolderEntry

/** Characters in the user's own order (characterOrder), folders included. */
export function buildCharacterTree(): ListEntry[] {
    const db = DBState.db
    const idObject = getCharacterIndexObject()
    const hidden = new Set(db.nodeOnlyHiddenCharacterIds ?? [])
    const archivedById = new Map<string, ArchivedEntry>()
    if (!db.nodeOnlyHideArchivedCharacters) {
        for (const stub of db.nodeOnlyArchivedCharacters ?? []) {
            if (stub?.chaId && !stub.trashedAt) {
                archivedById.set(stub.chaId, { type: 'archived', chaId: stub.chaId, name: stub.name ?? '', image: stub.image ?? '' })
            }
        }
    }
    const resolve = (id: string): CharEntry | ArchivedEntry | null => {
        if (hidden.has(id)) return null
        const index = idObject[id] ?? -1
        if (index !== -1) {
            const c = db.characters[index]
            if (!c || c.trashTime) return null
            return { type: 'char', index, chaId: c.chaId, name: c.name, image: c.image ?? '', last: c.lastInteraction ?? 0 }
        }
        return archivedById.get(id) ?? null
    }
    const out: ListEntry[] = []
    for (const item of db.characterOrder ?? []) {
        if (typeof item === 'string') {
            const e = resolve(item)
            if (e) out.push(e)
        } else if (item) {
            const f = item as folder
            const items = (f.data ?? []).map(resolve).filter(Boolean) as (CharEntry | ArchivedEntry)[]
            out.push({ type: 'folder', id: f.id, name: f.name, color: f.color ?? '', items })
        }
    }
    return out
}

/** Characters the user talked to, most recent first. */
export function recentCharacters(limit = 8): CharEntry[] {
    return DBState.db.characters
        .map((c, index) => ({ type: 'char' as const, index, chaId: c.chaId, name: c.name, image: c.image ?? '', last: c.lastInteraction ?? 0, trash: c.trashTime }))
        .filter(c => c.last > 0 && !c.trash && c.chaId !== '§playground')
        .sort((a, b) => b.last - a.last)
        .slice(0, limit)
        .map(({ trash, ...rest }) => rest)
}

export function currentCharacter() {
    const id = get(selectedCharID)
    return id >= 0 ? DBState.db.characters[id] : undefined
}

/** Same steps as the Classic chat list's "New chat" button. */
export function createNewChat() {
    const chara = currentCharacter()
    if (!chara) return
    const len = chara.chats.length
    const chats = chara.chats
    chats.unshift({
        message: [] as any[], note: '', name: `New Chat ${len + 1}`, localLore: [] as any[], fmIndex: -1, id: v4(),
        ...newChatModelDefaults(),
    })
    chara.chats = chats
    changeChatTo(0)
    void requestImmediateSave()
    ReloadGUIPointer.update(n => n + 1)
}

/** Name of the prompt preset this chat uses (bound or global). */
export function chatPromptName(): string {
    const chara = currentCharacter()
    const chat = chara?.chats?.[chara.chatPage]
    const db = DBState.db
    const boundId = (chat as any)?.bindedBotPreset
    const bound = boundId ? db.botPresets.find(p => (p as any).id === boundId) : undefined
    return (bound ?? db.botPresets[db.botPresetsId])?.name ?? ''
}

/** Name of the persona this chat speaks as (bound or global). */
export function chatPersonaName(): string {
    const chara = currentCharacter()
    const chat = chara?.chats?.[chara.chatPage]
    const db = DBState.db
    const bound = chat?.bindedPersona ? db.personas.find(p => p.id === chat.bindedPersona) : undefined
    return (bound ?? db.personas[db.selectedPersona])?.name ?? db.username ?? ''
}

/** Lower-cased, space-insensitive match used by every New UI search box. */
export function matches(text: string, query: string): boolean {
    if (!query) return true
    const norm = (s: string) => s.toLocaleLowerCase().replace(/\s+/g, '')
    return norm(text ?? '').includes(norm(query))
}
