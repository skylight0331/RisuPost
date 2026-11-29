import { beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    chats: new Map<string, any>(),
    notified: [] as string[],
}))

vi.mock('src/lang', () => ({ language: { interruptedSendNotice: 'cut: {chars}' } }))
vi.mock('../notifications/center.svelte', () => ({ notify: (n: any) => { mocks.notified.push(n.body) } }))
vi.mock('./request/jobRecovery', () => ({
    recoverModelJobs: async () => {},
    locateChat: async (id: string) => mocks.chats.get(id) ?? null,
}))
vi.mock('./request/pendingSends', async () => {
    const { writable } = await import('svelte/store')
    return { resumableSends: writable(new Map()) }
})

import { LIVE_SEND_ORPHAN_MS, interruptedChats, splitLiveSends } from './interruptedSends'
import { endGeneration, startGeneration } from './generationState'
import { resumableSends } from './request/pendingSends'

const chat = (name: string, roles: string[]) => ({ char: { name, chaId: 'c-' + name }, chat: { name: 'Chat 1', message: roles.map((role) => ({ role, data: 'x' })) } })

beforeEach(() => {
    mocks.chats.clear()
    mocks.notified.length = 0
    resumableSends.set(new Map())
})

describe('interruptedSends', () => {
    test('checks this tab and stale records, keeps another live tab', () => {
        const now = 1_000_000
        const { check, keep } = splitLiveSends([
            { chatId: 'a', tab: 'me', beat: now - 1000 },
            { chatId: 'b', tab: 'other', beat: now - 1000 },
            { chatId: 'c', tab: 'gone', beat: now - LIVE_SEND_ORPHAN_MS - 1 },
        ], 'me', now)
        expect(check.map((r) => r.chatId)).toEqual(['a', 'c'])
        expect(keep.map((r) => r.chatId)).toEqual(['b'])
    })

    test('only chats still ending with the user message and not recovering are reported', async () => {
        mocks.chats.set('lost', chat('Alice', ['char', 'user']))
        mocks.chats.set('answered', chat('Bob', ['user', 'char']))
        mocks.chats.set('resuming', chat('Carol', ['user']))
        mocks.chats.set('attached', chat('Dave', ['user']))
        resumableSends.set(new Map([['resuming', {}]]))
        startGeneration('attached', 'g1', 'background')
        try {
            const found = await interruptedChats([
                { chatId: 'lost', tab: 't', beat: 0 },
                { chatId: 'lost', tab: 't2', beat: 0 },
                { chatId: 'answered', tab: 't', beat: 0 },
                { chatId: 'resuming', tab: 't', beat: 0 },
                { chatId: 'attached', tab: 't', beat: 0 },
                { chatId: 'deleted', tab: 't', beat: 0 },
            ])
            expect(found).toEqual([{ chatId: 'lost', chaId: 'c-Alice', name: 'Alice' }])
        } finally {
            endGeneration('attached')
        }
    })
})
