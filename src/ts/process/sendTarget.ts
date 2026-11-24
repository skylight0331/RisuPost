// Where a running send writes its reply. sendChat addresses the chat by array
// position (characters[i].chats[j]); creating, deleting, sorting or syncing
// chats while a reply streams moves that position, and the reply would land
// in another chat (or crash on a missing one). The send remembers the ids it
// started with and re-finds them before writing. Pure, so it is tested alone.

export interface SendTargetRef {
    chaId?: string
    /** Legacy chats may lack an id; their position is then kept as is. */
    chatId?: string
}

export interface SendTargetIndex {
    charIndex: number
    chatIndex: number
}

type CharLike = { chaId?: string, chats?: ({ id?: string } | null | undefined)[] } | null | undefined

/** Whether the chat on screen (character index + its chatPage) is the send's chat. */
export function isTargetShown(characters: readonly (CharLike & { chatPage?: number })[], shownCharIndex: number, ref: SendTargetRef): boolean {
    if (!ref.chaId) return true
    const shown = characters[shownCharIndex]
    if (shown?.chaId !== ref.chaId) return false
    return !ref.chatId || shown.chats?.[shown.chatPage ?? -1]?.id === ref.chatId
}

/**
 * The current position of the send's chat, or null when its character or
 * chat no longer exists. Cheap when nothing moved (checks the last position first).
 */
export function locateSendTarget(characters: readonly CharLike[], ref: SendTargetRef, last: SendTargetIndex): SendTargetIndex | null {
    // Nothing to track by: keep the old behavior.
    if (!ref.chaId) return last
    let charIndex = last.charIndex
    if (characters[charIndex]?.chaId !== ref.chaId) {
        charIndex = characters.findIndex(c => c?.chaId === ref.chaId)
        if (charIndex === -1) return null
    }
    const chats = characters[charIndex]?.chats ?? []
    if (!ref.chatId) {
        return last.chatIndex >= 0 && last.chatIndex < chats.length ? { charIndex, chatIndex: last.chatIndex } : null
    }
    let chatIndex = last.chatIndex
    if (chats[chatIndex]?.id !== ref.chatId) {
        chatIndex = chats.findIndex(c => c?.id === ref.chatId)
        if (chatIndex === -1) return null
    }
    return { charIndex, chatIndex }
}
