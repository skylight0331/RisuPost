import { describe, it, expect } from 'vitest'
import pkg from './chat-stats.cjs'

const { statsOfMessages, chatStats, install } = pkg as any

describe('statsOfMessages', () => {
    it('counts messages, user messages, UTF-16 chars and time range', () => {
        const s = statsOfMessages([
            { role: 'user', data: 'ab', time: 30 },
            { role: 'char', data: '가😀', time: 10 },
            { role: 'char', data: 'x' },
            { data: 5, time: -1 },
            { role: 'user', data: '', time: Infinity },
        ])
        expect(s).toEqual({ messages: 5, userMessages: 2, chars: 6, firstMessageAt: 10, lastMessageAt: 30 })
    })

    it('empty chat is zero, unreadable body is unknown (null)', () => {
        expect(statsOfMessages([])).toEqual({ messages: 0, userMessages: 0, chars: 0, firstMessageAt: null, lastMessageAt: null })
        expect(statsOfMessages(undefined).messages).toBeNull()
        expect(statsOfMessages({ message: [] }).messages).toBeNull()
    })
})

describe('chatStats', () => {
    it('keeps stored order, nulls ids that are not strings, survives a throwing loader', () => {
        const out = chatStats({
            chats: [
                { id: 'a', getMessages: () => [{ role: 'user', data: 'x' }] },
                { id: 5, getMessages: () => [] },
                { id: 'c', getMessages: () => { throw new Error('bad gzip') } },
            ],
        })
        expect(out.map((c: any) => [c.id, c.index, c.messages])).toEqual([['a', 0, 1], [null, 1, 0], ['c', 2, null]])
    })
})

describe('install', () => {
    function fakeApp() {
        const routes: Record<string, Function> = {}
        return { routes, get: (p: string, h: Function) => { routes[p] = h } }
    }
    function call(app: any, query: any) {
        return new Promise<{ status: number, body: any }>((resolve, reject) => {
            let status = 200
            const res = { status: (s: number) => { status = s; return res }, send: (body: any) => resolve({ status, body }) }
            app.routes['/api/chat-stats']({ query }, res, reject)
        })
    }

    it('answers 400 / 404 / 200', async () => {
        const app = fakeApp()
        install({ app, loadCharacter: async (id: string) => id === 'cha' ? { chaId: id, chats: [{ id: 'x', getMessages: () => [] }] } : null })
        expect((await call(app, {})).status).toBe(400)
        expect((await call(app, { cha: ['a', 'b'] })).status).toBe(400)
        expect(await call(app, { cha: 'nope' })).toEqual({ status: 404, body: { error: 'Character not found' } })
        const ok = await call(app, { cha: 'cha' })
        expect(ok.status).toBe(200)
        expect(ok.body).toEqual({ success: true, chaId: 'cha', chats: [{ id: 'x', index: 0, messages: 0, userMessages: 0, chars: 0, firstMessageAt: null, lastMessageAt: null }] })
    })

    it('stops when auth fails', async () => {
        const app = fakeApp()
        let loaded = false
        install({ app, auth: async () => false, loadCharacter: async () => { loaded = true; return null } })
        await app.routes['/api/chat-stats']({ query: { cha: 'x' } }, {}, () => {})
        expect(loaded).toBe(false)
    })
})
