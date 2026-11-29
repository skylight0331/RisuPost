import { get } from "svelte/store"
import { DBState, selectedCharID } from "../stores.svelte"
import { isInAwaitedPluginHook } from "./generationState"

// Which chat "the current chat" means while a reply is being generated (0.7.2).
//
// The send pipeline (sendChat and everything it calls: triggers, Lua API,
// lorebook, modules, memory, the request builder, chat variables, the parser)
// was written for a screen that cannot move while it runs, and reads "the
// current character / chat" (getCurrentCharacter, getCurrentChat,
// selectedCharID + chatPage) again and again. Since the user may now go home,
// open another character or another chat mid-reply, those reads resolve to
// the chat the send started in for as long as it runs: sendChat pins its
// target here and releases it when it ends.
//
// Screen code that must act on what is shown (the chat list, lorebook editor,
// toggles, persona/prompt binding...) reads the screen selection instead
// (getShownCharacter / getShownChat in storage/database.svelte.ts).
//
// Pins nest (auto-continue / resend re-enter sendChat): the newest one wins
// and each release removes only its own pin.

export interface GenerationPinRef {
    chaId?: string
    chatId?: string
}

interface Pin extends GenerationPinRef {
    token: symbol
    /** Position when pinned; kept for legacy characters/chats without ids. */
    charIndex: number
    chatIndex: number
    /** Prompt toggle values (globalChatVariables toggle_*) when the send started. */
    toggles?: Record<string, string>
}

const pins: Pin[] = []

// Synchronous scopes that read another character/chat than the pin (the
// parser rendering a character that is not generating, or anything drawn for
// the screen). Only ever pushed and popped around synchronous code, so it
// cannot leak across awaits. chatIndex undefined: that character's open chat.
interface SyncScope { charIndex: number, chatIndex?: number }
const syncScopes: SyncScope[] = []

export function pinGenerationTarget(ref: GenerationPinRef, at: { charIndex: number, chatIndex: number }, toggles?: Record<string, string>): symbol {
    const token = Symbol('generation-pin')
    // A follow-up send (auto-continue, resend) keeps the toggles of the send it continues.
    pins.push({ ...ref, token, charIndex: at.charIndex, chatIndex: at.chatIndex, toggles: toggles ?? pins[pins.length - 1]?.toggles })
    return token
}

/**
 * Opening another chat applies that chat's saved prompt toggles to the global
 * toggle values. A send still running reads the values it started with.
 * undefined: not pinned (or rendering another character) — read the live value.
 */
export function pinnedToggleValue(key: string): string | undefined | null {
    if (syncScopes.length > 0) return undefined
    const pin = pins[pins.length - 1]
    if (!pin?.toggles || !key.startsWith('toggle_')) return undefined
    return pin.toggles[key] ?? null
}

export function releaseGenerationPin(token: symbol): void {
    const i = pins.findIndex((p) => p.token === token)
    if (i !== -1) pins.splice(i, 1)
}

export function hasGenerationPin(): boolean {
    return pins.length > 0
}

export function pinnedGenerationRef(): GenerationPinRef | null {
    const pin = pins[pins.length - 1]
    return pin ? { chaId: pin.chaId, chatId: pin.chatId } : null
}

function locatePinnedChar(pin: Pin): number {
    const chars = DBState.db?.characters ?? []
    if (!pin.chaId) return pin.charIndex
    if (chars[pin.charIndex]?.chaId === pin.chaId) return pin.charIndex
    const found = chars.findIndex((c) => c?.chaId === pin.chaId)
    if (found !== -1) pin.charIndex = found
    return found
}

/**
 * Index of the character "the current character" means: the generating one
 * while a send runs, otherwise the one on screen.
 */
export function activeCharIndex(): number {
    if (syncScopes.length > 0) return syncScopes[syncScopes.length - 1].charIndex
    const pin = pins[pins.length - 1]
    if (!pin) return get(selectedCharID)
    const idx = locatePinnedChar(pin)
    // The pinned character is gone (deleted elsewhere): the send stops on its
    // own (relocateSendTarget); until then point at nothing rather than at
    // whatever is on screen.
    return idx
}

/**
 * Chat index within `char` that "the current chat" means: the generating
 * chat when `char` is the pinned character, otherwise its open chat.
 */
export function activeChatIndexOf(char: { chaId?: string, chatPage?: number, chats?: ({ id?: string } | null | undefined)[] } | null | undefined): number {
    if (!char) return -1
    if (syncScopes.length > 0) {
        const scope = syncScopes[syncScopes.length - 1]
        if (scope.chatIndex !== undefined && DBState.db?.characters?.[scope.charIndex] === char) return scope.chatIndex
        return char.chatPage ?? 0
    }
    const pin = pins[pins.length - 1]
    if (!pin || !pin.chaId || char.chaId !== pin.chaId) return char.chatPage ?? 0
    const chats = char.chats ?? []
    if (!pin.chatId) return pin.chatIndex
    if (chats[pin.chatIndex]?.id === pin.chatId) return pin.chatIndex
    const found = chats.findIndex((c) => c?.id === pin.chatId)
    if (found !== -1) {
        pin.chatIndex = found
        return found
    }
    // The pinned chat is gone (deleted or replaced elsewhere): point at
    // nothing rather than at the chat the character has open, so a running
    // send's variables and triggers never land in another chat.
    return -1
}

/** The character "the current character" means (see activeCharIndex). */
export function activeCharacter<T = any>(): T | undefined {
    const idx = activeCharIndex()
    return idx >= 0 ? DBState.db?.characters?.[idx] as T : undefined
}

/** The chat "the current chat" means (see activeChatIndexOf). */
export function activeChat<T = any>(): T | undefined {
    const char = activeCharacter<any>()
    if (!char) return undefined
    return char.chats?.[activeChatIndexOf(char)] as T
}

/**
 * Runs synchronous `fn` with "current" meaning the given character (its open
 * chat). For the parser rendering a character other than the generating one:
 * its variables and macros must read that character, not the pinned one.
 * Must not be used around async work.
 */
export function withCharacterScope<T>(charIndex: number, fn: () => T, chatIndex?: number): T {
    syncScopes.push({ charIndex, chatIndex })
    try {
        return fn()
    } finally {
        syncScopes.pop()
    }
}

/** Whether a synchronous scope (withCharacterScope / withShownScope) is active. */
export function inCharacterScope(): boolean {
    return syncScopes.length > 0
}

/**
 * Runs synchronous `fn` with "current" meaning what the screen shows (the
 * selected character and its open chat), as before 0.7.2. For code that
 * draws the screen or acts on it (display scripts, the module assets and
 * toggles of the open chat, the user name shown on it) while a reply
 * generates elsewhere. Without a pin it changes nothing. Must not be used
 * around async work.
 */
export function withShownScope<T>(fn: () => T): T {
    if (pins.length === 0 && syncScopes.length === 0) return fn()
    return withCharacterScope(get(selectedCharID), fn)
}

/**
 * Another live send's pin for a different chat, if any. "Current" can mean
 * only one chat at a time (the newest pin), so a second, unrelated send
 * would make the first one read and write the second one's chat. Follow-up
 * sends (auto-continue, resend, a trigger's /send) are for the same chat and
 * do not conflict. `isLive` tells whether that pin's generation still runs:
 * a send already force-released by Stop does not block new sends forever.
 */
export function conflictingGenerationPin(ref: GenerationPinRef, isLive: (other: GenerationPinRef) => boolean): GenerationPinRef | null {
    for (const pin of pins) {
        if (pin.chaId === ref.chaId && pin.chatId === ref.chatId) continue
        const other = { chaId: pin.chaId, chatId: pin.chatId }
        if (isLive(other)) return other
    }
    return null
}

/**
 * "Current character" for plugin API calls: inside plugin code the send is
 * awaiting (a request hook, provider, script handler) it is the generating
 * character; any other plugin call (a panel, a button) acts on the screen.
 */
export function pluginCharIndex(): number {
    return isInAwaitedPluginHook() ? activeCharIndex() : get(selectedCharID)
}

/**
 * Where a plugin's setChar/setCharacter writes: the character the plugin
 * hands back, found by its chaId, when that is not the one pluginCharIndex
 * points at. A plugin may read a character, then write it after the screen
 * moved, or while a hook the send awaits runs (pluginCharIndex is then the
 * generating character): writing by position alone would put one
 * character's data over another's.
 */
export function pluginWriteCharIndex(incomingChaId: unknown): number {
    const idx = pluginCharIndex()
    if (typeof incomingChaId !== 'string' || !incomingChaId) return idx
    const chars = DBState.db?.characters ?? []
    if (chars[idx]?.chaId === incomingChaId) return idx
    const found = chars.findIndex((c) => c?.chaId === incomingChaId)
    return found !== -1 ? found : idx
}

/** Chat index of `char` for plugin API calls (see pluginCharIndex). */
export function pluginChatIndexOf(char: { chaId?: string, chatPage?: number, chats?: ({ id?: string } | null | undefined)[] } | null | undefined): number | undefined {
    if (!char) return undefined
    return isInAwaitedPluginHook() ? activeChatIndexOf(char) : char.chatPage
}

/** Test hook. */
export function resetGenerationPins(): void {
    pins.length = 0
    syncScopes.length = 0
}
