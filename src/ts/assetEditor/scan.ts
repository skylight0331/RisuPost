// Where asset names can be referenced: the text slots of a character card, a
// chat and a module. Pure (works on plain objects or Svelte proxies alike).

import { countAssetRefs, replaceAssetRefs, type RefContext } from './refs'

export interface TextSlot {
    /** Stable address inside the owner, e.g. `desc`, `globalLore.3.content`, `message.12.swipes.1`. */
    path: string
    get(): string
    set(value: string): void
}

type Obj = Record<string, any>

function field(slots: TextSlot[], obj: Obj | undefined | null, key: string, path: string) {
    if (!obj || typeof obj[key] !== 'string') return
    slots.push({ path, get: () => obj[key], set: (v) => { obj[key] = v } })
}

function stringArray(slots: TextSlot[], arr: unknown, path: string) {
    if (!Array.isArray(arr)) return
    arr.forEach((v, i) => {
        if (typeof v === 'string') slots.push({ path: `${path}.${i}`, get: () => arr[i], set: (next) => { arr[i] = next } })
    })
}

function listField(slots: TextSlot[], arr: unknown, key: string, path: string) {
    if (!Array.isArray(arr)) return
    arr.forEach((item, i) => field(slots, item, key, `${path}.${i}.${key}`))
}

// Trigger scripts nest effects and Lua code at varying depths; every string
// leaf is a candidate. Depth-capped against cycles.
function deepStrings(slots: TextSlot[], value: unknown, path: string, depth = 0) {
    if (depth > 12 || value === null || typeof value !== 'object') return
    if (Array.isArray(value)) {
        value.forEach((v, i) => {
            if (typeof v === 'string') slots.push({ path: `${path}.${i}`, get: () => value[i], set: (next) => { value[i] = next } })
            else deepStrings(slots, v, `${path}.${i}`, depth + 1)
        })
        return
    }
    for (const key of Object.keys(value as Obj)) {
        const v = (value as Obj)[key]
        if (typeof v === 'string') slots.push({ path: `${path}.${key}`, get: () => (value as Obj)[key], set: (next) => { (value as Obj)[key] = next } })
        else deepStrings(slots, v, `${path}.${key}`, depth + 1)
    }
}

export const CARD_TEXT_FIELDS = [
    'desc', 'firstMessage', 'systemPrompt', 'postHistoryInstructions', 'personality', 'scenario',
    'exampleMessage', 'creatorNotes', 'additionalText', 'replaceGlobalNote', 'backgroundHTML',
    'backgroundCSS', 'virtualscript', 'notes',
] as const

/** Card fields (not chats) of a character. */
export function cardSlots(char: Obj): TextSlot[] {
    const slots: TextSlot[] = []
    for (const key of CARD_TEXT_FIELDS) field(slots, char, key, key)
    stringArray(slots, char.alternateGreetings, 'alternateGreetings')
    stringArray(slots, char.group_only_greetings, 'group_only_greetings')
    field(slots, char.depth_prompt, 'prompt', 'depth_prompt.prompt')
    listField(slots, char.globalLore, 'content', 'globalLore')
    listField(slots, char.customscript, 'out', 'customscript')
    deepStrings(slots, char.triggerscript, 'triggerscript')
    return slots
}

/** Message texts (and swipes), the chat note and the chat's own lorebook. */
export function chatSlots(chat: Obj): TextSlot[] {
    const slots: TextSlot[] = []
    if (Array.isArray(chat.message)) {
        chat.message.forEach((m: Obj, i: number) => {
            field(slots, m, 'data', `message.${i}.data`)
            stringArray(slots, m?.swipes, `message.${i}.swipes`)
        })
    }
    field(slots, chat, 'note', 'note')
    listField(slots, chat.localLore, 'content', 'localLore')
    return slots
}

/** A module's lorebook, regex outputs, triggers and background embedding. */
export function moduleSlots(mod: Obj): TextSlot[] {
    const slots: TextSlot[] = []
    listField(slots, mod.lorebook, 'content', 'lorebook')
    listField(slots, mod.regex, 'out', 'regex')
    deepStrings(slots, mod.trigger, 'trigger')
    field(slots, mod, 'backgroundEmbedding', 'backgroundEmbedding')
    return slots
}

export interface SlotChange {
    path: string
    before: string
    after: string
}

/** Message index of a chat slot path, or -1 for chat-level slots (note, lorebook). */
export function messageIndexOfPath(path: string): number {
    const m = /^message\.(\d+)\./.exec(path)
    return m ? Number(m[1]) : -1
}

/** Rewrites references in every slot. Returns the changes (in slot order) and the reference count. */
export function rewriteSlots(slots: readonly TextSlot[], map: ReadonlyMap<string, string>, ctx: RefContext = {}, dryRun = false): { changes: SlotChange[]; refs: number } {
    const changes: SlotChange[] = []
    let refs = 0
    if (map.size === 0) return { changes, refs }
    for (const slot of slots) {
        const before = slot.get()
        const { text, count } = replaceAssetRefs(before, map, ctx)
        if (count === 0 || text === before) continue
        refs += count
        changes.push({ path: slot.path, before, after: text })
        if (!dryRun) slot.set(text)
    }
    return { changes, refs }
}

/** References per (lowercased) name across the slots. */
export function countSlots(slots: readonly TextSlot[], names: ReadonlySet<string>, ctx: RefContext = {}, into: Map<string, number> = new Map()): Map<string, number> {
    for (const slot of slots) countAssetRefs(slot.get(), names, ctx, into)
    return into
}

/**
 * Puts `before` back for each change whose slot still holds `after` (a slot
 * edited since is left alone). Returns how many were restored and skipped.
 */
export function revertSlots(slots: readonly TextSlot[], changes: readonly SlotChange[]): { restored: number; skipped: number } {
    const byPath = new Map(slots.map((s) => [s.path, s]))
    let restored = 0
    let skipped = 0
    for (const c of changes) {
        const slot = byPath.get(c.path)
        if (slot && slot.get() === c.after) {
            slot.set(c.before)
            restored++
        } else skipped++
    }
    return { restored, skipped }
}

/** Number of distinct messages touched by chat changes (chat-level slots count as one "message" each). */
export function changedMessageCount(changes: readonly SlotChange[]): number {
    const seen = new Set<string>()
    for (const c of changes) {
        const i = messageIndexOfPath(c.path)
        seen.add(i >= 0 ? `m${i}` : c.path)
    }
    return seen.size
}
