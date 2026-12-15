import { maskedSources } from './memoryStory'
import type { Chat } from '../../storage/databaseTypes'
import { cleanMemory, sourceOf, type Source, type recentScenes } from './memoryBook'

/** offset is an index into the cleaned message; zero means it was finished. */
export type ReviewCursor = Source & { offset: number }
export type ReviewBatch = { lines: ReturnType<typeof recentScenes>, end: ReviewCursor }

export function reviewPosition(chat: Chat) {
    const cursor = chat.postMemory?.reviewed
    const messages = chat.message
    const floor = messages.findLastIndex(m => m.disabled === 'allBefore') + 1
    if (!cursor) return { floor, start: floor, offset: 0, changed: false }
    const at = messages.findLastIndex(m => m.chatId === cursor.id)
    const msg = messages[at]
    if (at < floor || !msg?.chatId || msg.disabled || msg.isComment || sourceOf(msg).hash !== cursor.hash ||
        maskedSources(chat.postMemory).has(cursor.id) || !Number.isSafeInteger(cursor.offset) || cursor.offset < 0 ||
        (cursor.offset && cursor.offset >= cleanMemory(msg.data).length))
        return { floor, start: floor, offset: 0, changed: true }
    return { floor, start: cursor.offset ? at : at + 1, offset: cursor.offset, changed: false }
}

/** Plan strictly forward. Excluded, disabled or comment messages and reset
 * boundaries are enforced even if the user typed a much earlier number.
 * A long turn can span batches; no silent loss at either end. */
export function planReview(chat: Chat, from?: number, count = 1, maxTurns = 24, maxChars = 8000) {
    const cursor = reviewPosition(chat)
    let at = from == null ? cursor.start : Math.max(cursor.floor, from)
    if (!Number.isSafeInteger(at) || !Number.isSafeInteger(count) || !Number.isSafeInteger(maxTurns) || maxChars < 2) return []
    let offset = from == null ? cursor.offset : 0
    const muted = maskedSources(chat.postMemory)
    const batches: ReviewBatch[] = []
    while (batches.length < Math.min(count, 5) && at < chat.message.length) {
        const lines: ReviewBatch['lines'] = []
        let left = maxChars
        while (lines.length < Math.min(maxTurns, 24) && at < chat.message.length && left > 1) {
            const m = chat.message[at]
            if (!m?.chatId || m.disabled || m.isComment || muted.has(m.chatId) || (m.role !== 'user' && m.role !== 'char')) {
                at++
                offset = 0
                continue
            }
            const full = cleanMemory(m.data)
            let end = Math.min(full.length, offset + left)
            if (end < full.length && /[\uD800-\uDBFF]/.test(full[end - 1])) end--
            const text = full.slice(offset, end)
            if (text) lines.push({ at, text, source: sourceOf(m), role: m.role, offset, ...(end < full.length ? { continues: true } : {}) })
            left -= text.length
            if (end < full.length) { offset = end; break }
            at++
            offset = 0
        }
        if (!lines.length) break
        const last = lines.at(-1)!
        batches.push({ lines, end: { ...last.source!, offset } })
    }
    return batches
}

/** Compare the reviewed excerpt again before marking progress or making the
 * next paid call. A new message appended after the range does not invalidate it. */
export function reviewCurrent(chat: Chat, lines: ReviewBatch['lines']) {
    if (!lines.length) return false
    const muted = maskedSources(chat.postMemory)
    const floor = chat.message.findLastIndex(m => m.disabled === 'allBefore') + 1
    return lines.every(line => {
        const row = chat.message[line.at]
        return line.at >= floor && !!line.source?.id && row?.chatId === line.source.id && !row.disabled &&
            !row.isComment && !muted.has(row.chatId) && sourceOf(row).hash === line.source.hash
    })
}
