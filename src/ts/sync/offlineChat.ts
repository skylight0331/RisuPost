import { v4 } from 'uuid'
import { yieldTask } from '../gui/yieldTask'
import { readBook } from '../process/memory/memoryBook'
import { remapChatReferences } from '../chatClone'
import type { Chat, Message } from '../storage/databaseTypes'

/**
 * Offline handoff is an explicit copy, never a replacement or a peer snapshot.
 * Each file gets a random, single-use key. The header is authenticated and
 * contains no account, chat, bot, timestamp or key. No password is derived.
 * Format: magic | IV | AES-GCM(metadata JSON, LF-prefixed message JSON lines).
 */
const magic = new TextEncoder().encode('RisuPostChat/1\n')
const ivBytes = 12
const keyBytes = 16
const prefixLength = magic.length + ivBytes
const limit = 48 * 1024 * 1024
const turns = 200_000
export const maxChatFileBytes = limit + prefixLength + 16
type Bot = { chaId: string, name: string }
type Draft = { m: string, t: string }
export type ChatCopy = { bot: Bot, created: number, chat: Chat, draft?: Draft }

function check(ok: unknown): asserts ok {
    if (!ok) throw Error('Invalid chat copy')
}

function text(value: unknown, max = limit) {
    check(typeof value === 'string' && value.length <= max)
    return value
}

function botRef(bot: Bot): Bot {
    check(bot?.chaId)
    return { chaId: text(bot.chaId, 512), name: text(bot.name, 4096) }
}

function pickDraft(value?: Draft): Draft | undefined {
    if (value == null) return
    const m = text(value.m)
    const t = text(value.t)
    if (m || t) return { m, t }
}

// No request logs, API keys, prompt snapshots, JS state, disabled plugins,
// module activation or generation settings, even if present in an input file.
// Export keeps the ids and checks uniqueness in a set. Import assigns
// fresh ids as we parse, including legacy messages without a source id.
function pickTurn(row: Message, ids: Set<string> | Map<string, string>): Message {
    check(row && (row.role === 'char' || row.role === 'user'))
    const clean: Message = { role: row.role, data: text(row.data) }
    const source = row.chatId ? text(row.chatId, 512) : undefined
    if (source) check(!ids.has(source))
    if (ids instanceof Map) {
        clean.chatId = v4()
        if (source) ids.set(source, clean.chatId)
    } else if (source) {
        ids.add(source)
        clean.chatId = source
    }
    if (Number.isFinite(row.time)) clean.time = row.time
    if (row.name) clean.name = text(row.name, 4096)
    if (row.saying) clean.saying = text(row.saying, 512)
    if (row.otherUser === true) clean.otherUser = true
    if (row.disabled === true || row.disabled === 'allBefore') clean.disabled = row.disabled
    if (row.isComment === true) clean.isComment = true
    if (Array.isArray(row.swipes)) {
        clean.swipes = row.swipes.map(s => text(s))
        if (Number.isSafeInteger(row.swipeId) && row.swipeId >= 0 && row.swipeId < clean.swipes.length) clean.swipeId = row.swipeId
    }
    return clean
}

function pickChat(input: Chat): Chat {
    check(input && !input._placeholder && !input.isStreaming)
    const chat: Chat = {
        name: text(input.name ?? '', 4096),
        note: text(input.note ?? ''),
        message: [],
        localLore: [],
        fmIndex: Number.isSafeInteger(input.fmIndex) ? input.fmIndex : -1,
    }
    if (input.firstMessageDisabled === true) chat.firstMessageDisabled = true
    if (typeof input.supaMemory === 'boolean') chat.supaMemory = input.supaMemory
    if (input.memoryPresetId) chat.memoryPresetId = text(input.memoryPresetId, 512)
    if (input.postMemory) chat.postMemory = readBook(input.postMemory)
    if (Array.isArray(input.bookmarks)) chat.bookmarks = input.bookmarks.map(id => text(id, 512))
    if (input.bookmarkNames && typeof input.bookmarkNames === 'object') {
        chat.bookmarkNames = Object.fromEntries(Object.entries(input.bookmarkNames)
            .map(([id, name]) => [text(id, 512), text(name, 4096)]))
    }
    return chat
}

function cryptoKey(raw: Uint8Array<ArrayBuffer>, use: 'encrypt' | 'decrypt') {
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use])
}

export async function packChatCopy(bot: Bot, chat: Chat, draft?: Draft, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const meta = { bot: botRef(bot), created: Date.now(), chat: pickChat(chat), draft: pickDraft(draft) }
    const rows = chat.message
    const count = rows.length
    if (count > turns) throw new RangeError('Chat too long')
    // Keep the live source stable while yielding on long histories. Validate
    // each captured row again before offering the file for download.
    const ids = new Set<string>()
    const snapshots: Message[] = []
    const blocks: Blob[] = []
    let bytes = 0
    let chunk = JSON.stringify(meta)
    function emit() {
        const block = new Blob([chunk])
        chunk = ''
        bytes += block.size
        if (bytes > limit) throw new RangeError('Chat too large')
        blocks.push(block)
    }
    let start = performance.now()
    for (let i = 0; i < count; i++) {
        const copy = pickTurn(rows[i], ids)
        snapshots.push(copy)
        chunk += '\n' + JSON.stringify(copy)
        if (chunk.length >= 256 * 1024) emit()
        if (!(i % 32) && performance.now() - start > 6) {
            await yieldTask()
            signal?.throwIfAborted()
            start = performance.now()
        }
    }
    if (chunk) emit()
    const raw = crypto.getRandomValues(new Uint8Array(keyBytes))
    const iv = crypto.getRandomValues(new Uint8Array(ivBytes))
    const key = await cryptoKey(raw, 'encrypt')
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: magic },
        key, await new Blob(blocks).arrayBuffer())
    signal?.throwIfAborted()
    if (rows !== chat.message || chat.isStreaming || count !== rows.length ||
        snapshots.some((s, i) => s.data !== rows[i]?.data || s.role !== rows[i]?.role || s.chatId !== (rows[i]?.chatId || undefined))) {
        throw Error('Chat changed')
    }
    return {
        file: new Blob([magic, iv, encrypted], { type: 'application/octet-stream' }),
        code: Array.from(raw, b => b.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{4}/g)!.join('-'),
    }
}

export async function openChatCopy(bytes: ArrayBuffer, code: string, signal?: AbortSignal): Promise<ChatCopy> {
    signal?.throwIfAborted()
    check(bytes.byteLength > prefixLength + 16 && bytes.byteLength <= maxChatFileBytes)
    const header = new Uint8Array(bytes, 0, magic.length)
    check(magic.every((byte, i) => byte === header[i]))
    const token = code.replace(/[-\s]/g, '')
    check(/^[a-f0-9]{32}$/i.test(token))
    const raw = Uint8Array.from(token.match(/../g)!, part => parseInt(part, 16))
    const iv = new Uint8Array(bytes, magic.length, ivBytes)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: magic },
        await cryptoKey(raw, 'decrypt'), new Uint8Array(bytes, prefixLength))
    signal?.throwIfAborted()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const data = new Uint8Array(plain)
    const ids = new Map<string, string>()
    let result: ChatCopy | undefined
    let start = performance.now()
    for (let pos = 0; pos < data.length;) {
        const lf = data.indexOf(10, pos)
        const value = JSON.parse(decoder.decode(data.subarray(pos, lf < 0 ? data.length : lf)))
        if (!pos) {
            check(value && Number.isSafeInteger(value.created) && Math.abs(value.created) <= 8.64e15)
            result = { bot: botRef(value.bot), chat: pickChat(value.chat), created: value.created, draft: pickDraft(value.draft) }
        } else {
            check(result && result.chat.message.length < turns)
            result.chat.message.push(pickTurn(value, ids))
        }
        if (lf < 0) break
        pos = lf + 1
        if (!(result.chat.message.length % 32) && performance.now() - start > 6) {
            await yieldTask()
            signal?.throwIfAborted()
            start = performance.now()
        }
    }
    check(result)
    result.chat.id = v4()
    result.chat.lastDate = Date.now()
    remapChatReferences(result.chat, ids)
    return result
}
