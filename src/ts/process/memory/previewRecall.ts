import { yieldTask } from '../../gui/yieldTask'
import type { Chat } from '../../storage/databaseTypes'
import type { OpenAIChat } from '../index.svelte'
import { prepareRecall, searchCards, rankEvidence } from './recall'

/** Local search only. No template processing, scripts, model, tokenizer
 * or send. Treat a hypothetical question as the only live prompt. */
export async function previewRecall(chat: Chat, question: string, alive: () => boolean) {
    const query = question.trim().slice(0, 1500)
    if (!query || !alive()) return []
    const history: OpenAIChat[] = []
    const offsets: number[] = []
    let until = performance.now() + 8
    for (let i = chat.message.length - 1; i >= 0; i--) {
        if ((i & 63) === 0 && performance.now() >= until) {
            await yieldTask()
            if (!alive()) return []
            until = performance.now() + 8
        }
        const m = chat.message[i]
        if (m.disabled === 'allBefore') break
        if (!m.chatId || !m.data || m.isComment || m.disabled || (m.role !== 'user' && m.role !== 'char')) continue
        history.push({ role: m.role === 'user' ? 'user' : 'assistant', memo: m.chatId, content: m.data })
        offsets.push(i)
    }
    history.reverse()
    offsets.reverse()
    history.push({ role: 'user', memo: 'post-memory-preview', content: query })
    const notes = await prepareRecall(chat, alive)
    if (!notes) return []
    const cards = await searchCards(history.slice(-1), chat, '', notes, alive)
    const quotes = await rankEvidence(history, offsets.length, chat, 8, alive, '', notes)
    return alive() ? [...cards.slice(0, 12), ...quotes.map(r => ({ ...r, at: offsets[r.at] }))] : []
}
