import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('svelte-sonner', () => ({
    toast: Object.assign(vi.fn(), {
        dismiss: vi.fn(),
        success: vi.fn(),
    }),
}))

const mockDb = {
    language: 'ko',
    characters: [] as any[],
}

vi.mock('src/ts/stores.svelte', () => ({
    DBState: { get db() { return mockDb } },
}))

import {
    canUndoChat,
    clearUndoStack,
    getUndoStackSize,
    pushChatUndo,
    undoLastChatAction,
} from './undoStack.svelte'

describe('undoStack', () => {
    beforeEach(() => {
        clearUndoStack()
        mockDb.characters = [
            {
                chaId: 'char-1',
                reloadKeys: 0,
                chats: [
                    {
                        id: 'chat-1',
                        message: [
                            { role: 'user', data: 'hello', chatId: 'm1' },
                            { role: 'char', data: 'world', chatId: 'm2' },
                        ],
                    },
                ],
            },
        ]
    })

    it('restores deleted messages and increments reloadKeys', () => {
        const chat = mockDb.characters[0].chats[0]
        pushChatUndo('char-1', 'chat-1', chat.message, '메시지 삭제', { showToast: false })
        chat.message = [chat.message[0]]
        expect(chat.message).toHaveLength(1)
        expect(canUndoChat('char-1', 'chat-1')).toBe(true)

        const res = undoLastChatAction('char-1', 'chat-1')
        expect(res.ok).toBe(true)
        expect(chat.message).toHaveLength(2)
        expect(chat.message[1].data).toBe('world')
        expect(mockDb.characters[0].reloadKeys).toBe(1)
    })

    it('caps history at 10 snapshots', () => {
        const chat = mockDb.characters[0].chats[0]
        for (let i = 0; i < 15; i++) {
            pushChatUndo('char-1', 'chat-1', [{ role: 'user', data: `v${i}` }], `edit ${i}`, { showToast: false })
        }
        expect(getUndoStackSize()).toBe(10)
        const res = undoLastChatAction('char-1', 'chat-1')
        expect(res.ok).toBe(true)
        expect(chat.message[0].data).toBe('v14')
    })
})
