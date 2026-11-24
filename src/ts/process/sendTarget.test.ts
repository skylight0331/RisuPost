import { describe, expect, it } from 'vitest'
import { isTargetShown, locateSendTarget } from './sendTarget'

describe('isTargetShown', () => {
    const list = [
        { chaId: 'a', chatPage: 1, chats: [{ id: 'a1' }, { id: 'a2' }] },
        { chaId: 'b', chatPage: 0, chats: [{ id: 'b1' }] },
    ]
    it('true only while the send chat is on screen', () => {
        expect(isTargetShown(list, 0, { chaId: 'a', chatId: 'a2' })).toBe(true)
        expect(isTargetShown(list, 0, { chaId: 'a', chatId: 'a1' })).toBe(false) // moved to another chat
        expect(isTargetShown(list, 1, { chaId: 'a', chatId: 'a2' })).toBe(false) // another character
        expect(isTargetShown(list, -1, { chaId: 'a', chatId: 'a2' })).toBe(false) // home screen
        expect(isTargetShown([{ chaId: 'a', chatPage: 0, chats: [{ id: 'x' }] }], 0, { chaId: 'a', chatId: 'a2' })).toBe(false) // chat gone
        expect(isTargetShown(list, 1, {})).toBe(true) // nothing to compare: old behavior
    })
})

const chars = () => [
    { chaId: 'a', chats: [{ id: 'a1' }, { id: 'a2' }] },
    { chaId: 'b', chats: [{ id: 'b1' }, { id: 'b2' }, { id: 'b3' }] },
]

describe('locateSendTarget', () => {
    it('keeps the position when nothing moved', () => {
        expect(locateSendTarget(chars(), { chaId: 'b', chatId: 'b2' }, { charIndex: 1, chatIndex: 1 })).toEqual({ charIndex: 1, chatIndex: 1 })
    })

    it('follows the chat when a new chat is added in front', () => {
        const c = chars()
        c[1].chats.unshift({ id: 'new' })
        expect(locateSendTarget(c, { chaId: 'b', chatId: 'b2' }, { charIndex: 1, chatIndex: 1 })).toEqual({ charIndex: 1, chatIndex: 2 })
    })

    it('follows the chat when another chat is deleted or the list is sorted', () => {
        const c = chars()
        c[1].chats.splice(0, 1)
        expect(locateSendTarget(c, { chaId: 'b', chatId: 'b3' }, { charIndex: 1, chatIndex: 2 })).toEqual({ charIndex: 1, chatIndex: 1 })
        c[1].chats.reverse()
        expect(locateSendTarget(c, { chaId: 'b', chatId: 'b3' }, { charIndex: 1, chatIndex: 1 })).toEqual({ charIndex: 1, chatIndex: 0 })
    })

    it('follows the character when characters move', () => {
        const c = chars().reverse()
        expect(locateSendTarget(c, { chaId: 'b', chatId: 'b1' }, { charIndex: 1, chatIndex: 0 })).toEqual({ charIndex: 0, chatIndex: 0 })
    })

    it('reports a deleted chat or character', () => {
        const c = chars()
        c[1].chats.splice(1, 1)
        expect(locateSendTarget(c, { chaId: 'b', chatId: 'b2' }, { charIndex: 1, chatIndex: 1 })).toBeNull()
        expect(locateSendTarget(c.slice(0, 1), { chaId: 'b', chatId: 'b1' }, { charIndex: 1, chatIndex: 0 })).toBeNull()
    })

    it('legacy chats without an id keep their position while it exists', () => {
        expect(locateSendTarget(chars(), { chaId: 'a' }, { charIndex: 0, chatIndex: 1 })).toEqual({ charIndex: 0, chatIndex: 1 })
        expect(locateSendTarget(chars(), { chaId: 'a' }, { charIndex: 0, chatIndex: 5 })).toBeNull()
        expect(locateSendTarget(chars(), {}, { charIndex: 3, chatIndex: 9 })).toEqual({ charIndex: 3, chatIndex: 9 })
    })
})
