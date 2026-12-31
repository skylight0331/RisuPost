import type { Chat, Message } from '../storage/databaseTypes'
import { hash64 } from '../storage/chatFingerprint'
import { narrativeText } from '../story/narrative'
import { hiddenTurns } from './hiddenTurns'

export type Source = { id: string, hash: string }

// Match common markdown emphasis and the typographic punctuation applied
// by the chat renderer without relying on DOM positions or raw HTML.
export function sceneWords(s: string) {
    return s.replace(/[*_\x60~]/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
        .replace(/…/g, '...').replace(/\s+/g, ' ').trim()
}
export function withoutHiddenBlocks(text: string) {
    return text.replace(/<(think|thinking|thoughts?|analysis|script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
}

export function cleanSceneText(text: string) {
    return narrativeText(text).replace(/\s+/g, ' ').trim()
}

// Match existing saved illustrations. A swipe or edit may leave both
// message identity and chatId unchanged.
const sourceHashes = new WeakMap<Message, { role: string, data: string, hash: string }>()
export function sourceOf(msg: Message): Source {
    const { role, data, chatId } = msg
    const cached = sourceHashes.get(msg)
    if (cached && cached.role === role && cached.data === data) return { id: chatId, hash: cached.hash }
    const hash = hash64(role + '\n' + data)
    sourceHashes.set(msg, { role, data, hash })
    return { id: chatId, hash }
}

export type Moment = { at: number, role: Message['role'], text: string, source?: Source, paragraph?: number }
export const maxParagraphs = 2048
export function allowsScene(chat: Chat, at: number) {
    const m = chat.message[at]
    if (!Number.isInteger(at) || !m?.chatId || m.disabled || m.isComment ||
        (m.role !== 'char' && m.role !== 'user') || hiddenTurns(chat).has(m.chatId)) return false
    for (let i = chat.message.length - 1; i > at; i--) {
        if (chat.message[i].disabled === 'allBefore') return false
    }
    return true
}

/** Strip private blocks across lines before splitting. If an answer is
 * written with no blank lines, allow each line as a separate moment. */
export function paragraphText(data: string) {
    if (typeof data !== 'string') return []
    const text = narrativeText(data.slice(0, 128000).replace(/\r\n?/g, '\n')
        .replace(/<\/p\s*>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n')).trim()
    return text.split(/\n\s*\n/.test(text) ? /\n\s*\n/ : /\n/)
        .map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, maxParagraphs)
}

export function sceneParagraphs(chat: Chat, at: number): Moment[] {
    if (!allowsScene(chat, at)) return []
    const row = chat.message[at]
    const source = sourceOf(row)
    return paragraphText(row.data).map((part, i) => ({
        at, source, paragraph: i + 1, role: row.role, text: part.slice(0, 1600),
    }))
}

export function recentScenes(chat: Chat, end = chat.message.length - 1, limit = 12, maxChars = 8000) {
    const lines: Moment[] = []
    const hidden = hiddenTurns(chat)
    for (let i = chat.message.length - 1; i > end; i--) {
        if (chat.message[i].disabled === 'allBefore') return lines
    }
    let left = maxChars
    for (let i = Math.min(end, chat.message.length - 1); i >= 0 && left > 0 && lines.length < limit; i--) {
        const m = chat.message[i]
        if (m.disabled === 'allBefore') break
        if (m.disabled || m.isComment || hidden.has(m.chatId) || (m.role !== 'char' && m.role !== 'user')) continue
        const text = cleanSceneText(m.data).slice(-Math.min(left, 3000))
        if (!text) continue
        left -= text.length
        lines.push({ at: i, role: m.role, text, source: m.chatId ? sourceOf(m) : undefined })
    }
    return lines.reverse()
}
