import { describe, it, expect } from 'vitest'
import { planReview, reviewPosition, reviewCurrent } from './memoryReview'
import { readBook } from './memoryBook'
import type { Chat } from '../../storage/databaseTypes'

function setup(): Chat {
    return { message: ['hidden', 'reset', 'secret', 'comment', 'A😊BCDEFGH', 'ok', 'last'].map((data, i) => ({
        chatId: 'm' + i, role: 'user', data, isComment: i === 3, disabled: i === 1 ? 'allBefore' : false
    })), postMemory: { excluded: ['m2'], cards: [] } } as Chat
}

describe('forward review for long chats', () => {
    it('enforces reset boundaries and filters, preserves long messages and handles a partial resume', () => {
        const chat = setup()
        const first = planReview(chat, 0, 1, 2, 2)[0]
        expect(first.lines.map(s => s.text)).toEqual(['A'])
        expect(first.end).toMatchObject({ id: 'm4', offset: 1 })
        chat.postMemory.reviewed = first.end
        chat.postMemory = readBook(chat.postMemory)
        expect(reviewPosition(chat)).toMatchObject({ start: 4, offset: 1 })
        const next = planReview(chat, undefined, 5, 2, 4)
        expect([...first.lines, ...next.flatMap(batch => batch.lines)].map(l => l.text).join('')).toBe('A😊BCDEFGHoklast')
        chat.postMemory.reviewed = next.at(-1).end
        expect(planReview(chat)).toEqual([])
        chat.message.push({ chatId: 'new', role: 'char', data: 'next' })
        expect(planReview(chat)[0].lines[0].text).toBe('next')
    })
    it('caps the number of calls and detects muted, missing and stale sources', () => {
        const chat = setup()
        const plan = planReview(chat, undefined, 200, 1, 2)
        expect(plan).toHaveLength(5)
        const { lines, end } = plan[0]
        expect(reviewCurrent(chat, lines)).toBe(true)
        chat.postMemory.reviewed = end
        chat.postMemory.excluded.push('m4')
        expect(reviewPosition(chat).changed).toBe(true)
        expect(reviewCurrent(chat, lines)).toBe(false)
        chat.postMemory.excluded.pop()
        chat.message[4].data += '!'
        expect(reviewPosition(chat).changed).toBe(true)
        expect(reviewCurrent(chat, lines)).toBe(false)
        chat.message.shift()
        expect(reviewCurrent(chat, lines)).toBe(false)
        expect(planReview(chat, 5)[0].lines[0].text).toBe('last')
    })
})
