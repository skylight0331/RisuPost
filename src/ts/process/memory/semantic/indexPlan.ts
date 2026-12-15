import { yieldTask } from '../../../gui/yieldTask'
import type { Chat } from '../../../storage/databaseTypes'
import { cleanMemory, sourceOf } from '../memoryBook'
import { prepareRecall } from '../recall'
import { maxPassages, noteInput, splitPassages, turnKey, type SemanticInput } from './documents'
import type { Reply } from './protocol'

export type IndexPlan = {
    unchanged: number
    inputs: (SemanticInput & {parts: number})[]
    remove: string[]
    skipped: number
    sampled: number
}

/** Build only missing or changed documents, from the same checked cards and
 * eligible branch as lexical recall. Nothing from a previous chat is reused.
 * Keep notes and bookmarks first, followed by the most recent turns. */
export async function planIndex(chat: Chat, entries: Reply['entries'], alive: () => boolean, limit = maxPassages): Promise<IndexPlan | null> {
    if (!alive()) return null
    const notes = await prepareRecall(chat, alive)
    if (!notes || !alive()) return null
    const existing = new Map((entries ?? []).map(([key, stamp, n]) => [key, { stamp, n }]))
    const result: IndexPlan = { unchanged: 0, inputs: [], remove: [], skipped: 0, sampled: 0 }
    let room = Math.min(limit, maxPassages)
    let until = performance.now() + 5

    const retain = (key: string, stamp: string) => {
        const previous = existing.get(key)
        if (previous?.stamp !== stamp || previous.n > room) return false
        room -= previous.n
        existing.delete(key)
        result.unchanged++
        return true
    }
    const add = (input: SemanticInput) => {
        if (!input.text) return
        const parts = splitPassages(input.text)
        if (parts.length > room) { result.skipped++; return }
        if (parts.some((p,i) => i && p.start > parts[i-1].end)) result.sampled++
        room -= parts.length
        result.inputs.push({ ...input, parts: parts.length })
    }
    for (let i = 0; i < notes.cards.length; i++) {
        if (i % 32 === 0 && performance.now() >= until) {
            await yieldTask()
            if (!alive()) return null
            until = performance.now() + 5
        }
        if (room <= 0) { result.skipped++; continue }
        const item = noteInput(notes.cards[i])
        if (!retain(item.key, item.stamp)) add(item)
    }

    const pinned = new Set(chat.bookmarks ?? [])
    const seen = new Set<string>(), duplicates = new Set<string>()
    const marked: number[] = [], normal: number[] = []
    for (let i = chat.message.length - 1; i >= 0; i--) {
        if (i % 128 === 0 && performance.now() >= until) {
            await yieldTask()
            if (!alive()) return null
            until = performance.now() + 5
        }
        const row = chat.message[i]
        if (row.disabled === 'allBefore') break
        const id = row.chatId
        if (!id || notes.muted.has(id)) continue
        if (seen.has(id)) { duplicates.add(id); continue }
        seen.add(id)
        if (row.disabled || row.isComment || (row.role !== 'user' && row.role !== 'char') || !row.data) continue
        if (pinned.has(id)) marked.push(i)
        else normal.push(i)
    }
    let index = 0
    for (const at of [...marked, ...normal]) {
        if (++index % 16 === 0 && performance.now() >= until) {
            await yieldTask()
            if (!alive()) return null
            until = performance.now() + 5
        }
        const m = chat.message[at]
        if (!m || duplicates.has(m.chatId)) continue
        if (room <= 0) { result.skipped++; continue }
        const key = turnKey(m.chatId)
        const stamp = sourceOf(m).hash
        if (retain(key, stamp)) continue
        // An arbitrary pasted payload must not cause a giant worker transfer.
        // The ordinary lexical path remains available for these outliers.
        if (m.data.length > 256_000) { result.skipped++; continue }
        add({ key, stamp, text: cleanMemory(m.data) })
    }
    result.remove = [...existing.keys()]
    return alive() ? result : null
}
