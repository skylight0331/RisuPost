// 0.9.0 R3: the one way a send reaches the chat it writes. The stages never
// index DBState.db.characters themselves (send/structure.test.ts checks it):
// they ask for the target here.
//
//   ownTarget()    finds the send's chat again by id (the chat list can move
//                  while the reply streams). null when the chat is gone (the
//                  send is then stopped — this is the old relocateSendTarget())
//                  or when Stop force-released this send. The guard form.
//   target()       the slot at the indices last found, for the writes that
//                  follow a guard in the same synchronous run (as before 0.9.0,
//                  no new lookup). Throws LaneReleasedError when the send was
//                  force-released: a released send's late code ends there
//                  instead of writing into whichever chat holds those indices.
//   peekTarget()   target() that gives null instead of throwing (the
//                  streaming writes, which skip when there is nothing to
//                  write to).
//   settleTarget() ownTarget() without the release check, for the writes
//                  that ran after a force release before 0.9.0 and are kept:
//                  the streaming flag reset when the reply ends
//                  (receiveStreaming), the summary HypaV3 already paid for
//                  (sendMemory) and the error card (throwError). They write
//                  the send's own chat, found by id — but not once a NEW
//                  send of the same chat has started after the release
//                  (superseded(): that chat is the new send's now).
import { DBState } from "../../stores.svelte";
import type { character, Chat } from "../../storage/database.svelte";
import { LaneReleasedError, pinnedTargetOf, activeCharIndex, activeChatIndexOf } from "../generationPin";
import { abortGeneration, generationStates } from "../generationState";
import { get } from "svelte/store";
import { locateSendTarget } from "../sendTarget";
import type { SendContext } from "./context";

export interface SendTargetSlot {
    readonly char: character
    readonly charIndex: number
    readonly chatIndex: number
    /** The chat itself; assigning replaces it in the character's chat list. */
    chat: Chat
}

function slotAt(charIndex: number, chatIndex: number): SendTargetSlot {
    const char = DBState.db.characters[charIndex]
    return {
        char,
        charIndex,
        chatIndex,
        get chat() { return char?.chats?.[chatIndex] },
        set chat(value: Chat) { char.chats[chatIndex] = value },
    }
}

/**
 * Where a send starts writing: its own pin (generationPin.pinnedTargetOf),
 * the same chat "the current chat" means while the send holds the lock.
 * The fallback to that "current" reading is only for a send that does not
 * hold the lock when it asks (not expected: sendChat runs the stages inside
 * runPinned) — kept so such a case reads exactly as before 0.9.0.
 */
export function sendStartTarget(ctx: SendContext): { charIndex: number, chatIndex: number } {
    const pinned = pinnedTargetOf(ctx.hold)
    if (pinned) return pinned
    const charIndex = activeCharIndex()
    return { charIndex, chatIndex: activeChatIndexOf(DBState.db.characters[charIndex]) }
}

/** The character at an index of the live database (resolving the target). */
export function characterAt(charIndex: number): character {
    return DBState.db.characters[charIndex]
}

export function attachChatWriters(ctx: SendContext): void {
    // The chat this send writes to, by id: the chat list can change while the
    // reply streams (new chat, delete, sort, sync), which moves selectedChar /
    // selectedChat. relocateSendTarget() re-finds it before each write; when the
    // chat is gone the send is stopped instead of writing into another chat.
    ctx.relocateSendTarget = function relocateSendTarget(): boolean {
        const found = locateSendTarget(DBState.db.characters ?? [], ctx.sendTarget, { charIndex: ctx.selectedChar, chatIndex: ctx.selectedChat })
        if (found) {
            ctx.selectedChar = found.charIndex
            ctx.selectedChat = found.chatIndex
            return true
        }
        try { abortGeneration(ctx.genKey) } catch { /* stopping is best effort; the caller returns anyway */ }
        return false
    }
    ctx.ownTarget = () => {
        if (ctx.hold.lane.dead) return null
        if (!ctx.relocateSendTarget()) return null
        return slotAt(ctx.selectedChar, ctx.selectedChat)
    }
    ctx.peekTarget = () => {
        if (ctx.hold.lane.dead) return null
        return slotAt(ctx.selectedChar, ctx.selectedChat)
    }
    ctx.target = () => {
        if (ctx.hold.lane.dead) throw new LaneReleasedError()
        return slotAt(ctx.selectedChar, ctx.selectedChat)
    }
    ctx.superseded = () => {
        if (!ctx.hold.lane.dead) return false
        const entry = get(generationStates).get(ctx.genKey)
        return !!entry && entry.generationId !== ctx.generationId
    }
    ctx.settleTarget = (opts) => {
        if (ctx.superseded()) return null
        if (opts?.noAbort) {
            // Look only (the error card: it never stopped the send before 0.9.0).
            const found = locateSendTarget(DBState.db.characters ?? [], ctx.sendTarget, { charIndex: ctx.selectedChar, chatIndex: ctx.selectedChat })
            if (!found) return null
            ctx.selectedChar = found.charIndex
            ctx.selectedChat = found.chatIndex
        }
        else if (!ctx.relocateSendTarget()) return null
        return slotAt(ctx.selectedChar, ctx.selectedChat)
    }
}

/**
 * A save-conflict rebase replaced the database (characters may be reordered):
 * find the send's character and chat again by id.
 */
export function retargetAfterRebase(ctx: SendContext, sendChaId: string, sendChatId: string | undefined): void {
    const chars = DBState.db.characters ?? []
    const charIdx = chars.findIndex((c) => c?.chaId === sendChaId)
    if (charIdx === -1) {
        // Deactivated on another device mid-generation. The rebase
        // aborts such generations and waits for them to end BEFORE
        // swapping the database (globalApi), so this branch is only
        // reached if that wait timed out; abort again as a last
        // resort and leave the indices (the old target object is
        // gone either way).
        abortGeneration(ctx.genKey)
        return
    }
    ctx.selectedChar = charIdx
    const chatIdx = sendChatId ? (chars[charIdx].chats ?? []).findIndex((c) => c?.id === sendChatId) : -1
    if (chatIdx !== -1) ctx.selectedChat = chatIdx
}
