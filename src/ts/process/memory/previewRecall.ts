import { yieldTask } from '../../gui/yieldTask'
import type { Chat } from '../../storage/databaseTypes'
import type { OpenAIChat } from '../index.svelte'
import { arcEvidence } from './storyArc'
import { additionalEvidence, combineEvidence, lookupMeaning } from './recallFusion'
import { turnStamp, type SemanticResult, type SemanticSearch } from './semantic/documents'
import { locateSources, type Source, type MemoryBook } from './memoryBook'
import { maskedSources, recallIntent } from './memoryStory'
import { prepareRecall, evidenceCurrent, searchCards, rankEvidence, type Evidence } from './recall'

// A displayed row is a snapshot. Never target a message by a recycled
// position after a branch switch, import, swipe or in-place plugin edit.
export type PreviewRow = Evidence & { original?: Source }
type PreviewSource = Pick<PreviewRow, 'at' | 'original'>
export type UndoExclusion = { row: PreviewSource, book: MemoryBook, excluded: string[] }
export function currentPreviewRow(chat: Chat, row: PreviewSource, restoring = false) {
    const ref = row.original
    if (!ref || chat.isStreaming || chat.message[row.at]?.chatId !== ref.id) return false
    const blocked = maskedSources(restoring ? { ...chat.postMemory, excluded: [] } : chat.postMemory)
    if (blocked.has(ref.id)) return false
    const pos = locateSources(chat.message, [{ sources: [ref] }]).get(ref.id)
    return pos?.at === row.at && pos.hash === ref.hash
}

export function excludePreviewRow(chat: Chat, row: PreviewSource): UndoExclusion | undefined {
    if (!currentPreviewRow(chat, row)) return
    const book = chat.postMemory ?? { cards: [] }
    const excluded = [...(book.excluded ?? []), row.original.id]
    chat.postMemory = { ...book, excluded }
    return { row, book: chat.postMemory, excluded: [...excluded] }
}

export function undoExclusion(chat: Chat, undo: UndoExclusion) {
    if (!undo || chat.postMemory !== undo.book || undo.excluded.length !== undo.book.excluded?.length ||
        undo.excluded.some((id, i) => id !== undo.book.excluded[i]) || !currentPreviewRow(chat, undo.row, true)) return false
    chat.postMemory = { ...undo.book, excluded: undo.excluded.slice(0, -1) }
    return true
}

/** Local search only. No template processing, scripts, model, tokenizer
 * or send. Treat a hypothetical question as the only live prompt. */
export async function previewRecall(chat: Chat, question: string, alive: () => boolean, semantic?: SemanticSearch,
    report?: (state?: SemanticResult['state']) => void): Promise<PreviewRow[]> {
    const query = question.trim().slice(0, 1500)
    if (!query || !alive()) return []
    const history: OpenAIChat[] = []
    const offsets: number[] = []
    const seen = new Set<string>(), ambiguous = new Set<string>()
    let until = performance.now() + 8
    for (let i = chat.message.length - 1; i >= 0; i--) {
        if ((i & 63) === 0 && performance.now() >= until) {
            await yieldTask()
            if (!alive()) return []
            until = performance.now() + 8
        }
        const m = chat.message[i]
        if (m.disabled === 'allBefore') break
        if (m.chatId) {
            if (seen.has(m.chatId)) ambiguous.add(m.chatId)
            else seen.add(m.chatId)
        }
        if (!m.chatId || !m.data || m.isComment || m.disabled || (m.role !== 'user' && m.role !== 'char')) continue
        history.push({ role: m.role === 'user' ? 'user' : 'assistant', memo: m.chatId, content: m.data })
        offsets.push(i)
    }
    history.reverse()
    offsets.reverse()
    history.push({ role: 'user', memo: 'post-memory-preview', content: query })
    const notes = await prepareRecall(chat, alive)
    if (!notes || !alive()) return []
    for (const id of ambiguous) notes.muted.add(id)
    const pending = lookupMeaning(query, semantic)
    const cards = await searchCards(history.slice(-1), chat, '', notes, alive)
    const quotes = await rankEvidence(history, offsets.length, chat, 8, alive, '', notes, offsets)
    if (!alive()) return []
    const intent = recallIntent(query)
    const meaning = await pending
    if (!alive()) return []
    report?.(meaning?.state)
    const { retrieved, linked } = await additionalEvidence(history, offsets.length, notes, cards, intent, meaning, alive)
    const arc = await arcEvidence(history, offsets.length, notes, query, alive, '', chat)
    const rows = combineEvidence(cards, quotes, retrieved, linked, intent, 18, arc)
    if (!alive() || !evidenceCurrent(chat, notes, rows)) return []
    return rows.map(r => {
        if (r.cardId) return r
        const m = history[r.at]
        const original = { id: m.memo, hash: turnStamp(m.role, m.content) }
        return { ...r, original, at: offsets[r.at] }
    })
}
