import { describe, it, expect } from 'vitest'
import { canIllustrate, compactBoard, completeScene, sceneTarget, suggestScenes } from './storyboard'
import { recentScenes } from '../process/memory/memoryBook'
import { normalizeLook } from './illustrations'
import type { Chat } from '../storage/databaseTypes'

function setup() {
    const chat = {
        message: ['a','b','c','d','e'].map((data, i) => ({
            role: 'char', data, chatId: data, isComment: i === 1
        })),
        postMemory: { cards: [], excluded: ['c'] },
    } as Chat
    const lines = recentScenes(chat)
    let n = 0
    const scenes = suggestScenes([
        { turn: 4, scene: ' dusk ' }, { turn: 2, scene: 'skip' },
        { turn: 3, scene: 'muted' }, { turn: 4, scene: 'repeat' },
        { turn: 1, scene: 'morning' }, { turn: 6, scene: 'wrong' },
    ], lines, 3, () => 's' + n++)
    chat.postArt = { items: [], board: { scenes, look: normalizeLook(), seed: '0' } }
    return { chat, scenes }
}

describe('illustration storyboard', () => {
    it('accepts only distinct, displayed source ids in chronological order', () => {
        const { chat, scenes } = setup()
        expect(scenes.map(i => i.scene)).toEqual(['morning', 'dusk'])
        expect(canIllustrate(chat, scenes)).toBe(true)
        expect(canIllustrate(chat, [...scenes, scenes[0]])).toBe(false)
        expect(canIllustrate(chat, [{ ...scenes[0], scene: ' ' }])).toBe(false)
        expect(canIllustrate(chat, [])).toBe(false)
        expect(canIllustrate(chat, Array(7).fill({ ...scenes[0], attached: false }))).toBe(false)
    })
    it('checks a stored target after a move or edit and allows explicit unlinking', () => {
        const { chat, scenes } = setup()
        chat.message.reverse()
        expect(sceneTarget(chat, scenes[0])).toBe(4)
        chat.message[4].data = 'a different swipe'
        expect(sceneTarget(chat, scenes[0])).toBe(-1)
        expect(canIllustrate(chat, scenes)).toBe(false)
        scenes[0].attached = false
        expect(canIllustrate(chat, scenes)).toBe(true)
    })
    it('commits only completed drafts, without touching input, images or future work', () => {
        const { chat, scenes } = setup()
        const items = chat.postArt.items
        const raw = compactBoard(chat.postArt.board)
        raw.scenes[0].scene = 'edited'
        expect(chat.postArt.board.scenes[0].scene).toBe('morning')
        expect(raw.seed).toBe('0')
        completeScene(chat, 'unknown')
        expect(chat.postArt.board.scenes).toHaveLength(2)
        completeScene(chat, scenes[0].id)
        expect(chat.postArt.board.scenes).toEqual([scenes[1]])
        completeScene(chat, scenes[1].id)
        expect(chat.postArt.board).toBeUndefined()
        expect(chat.postArt.items).toBe(items)
        expect(scenes).toHaveLength(2)
    })
    it('sanitizes malformed saved data', () => {
        const { scenes } = setup()
        const board = compactBoard({ look: null, seed: '-42', scenes: [null, scenes[0], scenes[0], { ...scenes[1], scene: '   ' }] })
        expect(board.seed).toBe('')
        expect(board.scenes).toHaveLength(1)
        expect(board.look.style).toBe('free')
    })
})
