import { describe, it, expect } from 'vitest'
import {
    chatInfo, isNumberedName, matchStat, monthKey, orderWithPins, planCleanup, planMonthFolders, planRenumber,
    setPinned, lastUsedAt, chatSortKeys, type ChatStat, type ChatLike,
} from './chatManage'

const stat = (id: string | null, index: number, messages: number | null, userMessages: number | null = messages === null ? null : 0, last: number | null = null): ChatStat =>
    ({ id, index, messages, userMessages, chars: messages, firstMessageAt: last, lastMessageAt: last })
const ph = (id: string, name = id, extra: Partial<ChatLike> = {}): ChatLike => ({ id, name, message: [], _placeholder: true, ...extra })
const loaded = (id: string, message: ChatLike['message'], name = id, extra: Partial<ChatLike> = {}): ChatLike => ({ id, name, message, ...extra })

describe('matchStat / chatInfo', () => {
    it('matches by id, uses index for ties, refuses ambiguous ids', () => {
        const stats = [stat('a', 0, 3), stat('b', 1, 0), stat('b', 2, 5)]
        expect(matchStat(stats, { id: 'a' }, 5)?.messages).toBe(3)
        expect(matchStat(stats, { id: 'b' }, 2)?.messages).toBe(5)
        expect(matchStat(stats, { id: 'b' }, 7)).toBeNull()
        expect(matchStat(stats, { id: 'zz' }, 0)).toBeNull()
        expect(matchStat(null, { id: 'a' }, 0)).toBeNull()
    })
    it('placeholder takes server numbers, a loaded chat its own messages', () => {
        expect(chatInfo(ph('a'), stat('a', 0, 4)).messages).toBe(4)
        expect(chatInfo(ph('a'), null).messages).toBeNull()
        expect(chatInfo(ph('a'), stat('a', 0, null)).messages).toBeNull()
        const info = chatInfo(loaded('a', [{ role: 'user', time: 5 }, { role: 'char', time: 9 }]), stat('a', 0, 0))
        expect(info).toEqual({ messages: 2, userMessages: 1, firstMessageAt: 5, lastMessageAt: 9, loaded: true })
    })
    it('last use is the later of message time and lastDate', () => {
        const i = chatInfo(ph('a'), stat('a', 0, 2, 1, 100))
        expect(lastUsedAt({ lastDate: 50 }, i)).toBe(100)
        expect(lastUsedAt({ lastDate: 500 }, i)).toBe(500)
        expect(lastUsedAt({}, chatInfo(ph('a'), null))).toBeNull()
        expect(chatSortKeys({ name: 'x' }, chatInfo(ph('a'), null))).toEqual({ name: 'x', recent: 0, messages: -1 })
    })
})

describe('planCleanup', () => {
    // The data-loss case: unopened chats are placeholders with message: [].
    const chats = [ph('full'), ph('empty'), ph('greet'), ph('unknown'), loaded('open', []), ph('pinned')]
    const stats = [stat('full', 0, 8, 4), stat('empty', 1, 0), stat('greet', 2, 1, 0), stat('unknown', 3, null), stat('open', 4, 0), stat('pinned', 5, 0)]

    it('never picks an unopened chat that has messages, nor unknown ones', () => {
        const plan = planCleanup(chats, stats, { currentIndex: 4, pins: ['pinned'] })
        expect(plan.candidates.map((c) => c.id)).toEqual(['empty'])
        expect(plan.unknown).toBe(1)
    })
    it('greeting-only chats only when asked', () => {
        const plan = planCleanup(chats, stats, { currentIndex: 4, pins: ['pinned'], includeGreetingOnly: true })
        expect(plan.candidates.map((c) => [c.id, c.kind])).toEqual([['empty', 'empty'], ['greet', 'greeting']])
    })
    it('a greeting-only chat with a user message is not greeting-only', () => {
        expect(planCleanup([ph('x'), ph('y')], [stat('x', 0, 1, 1), stat('y', 1, 3, 1)], { includeGreetingOnly: true, currentIndex: 1 }).candidates).toEqual([])
    })
    it('without server numbers nothing is picked', () => {
        expect(planCleanup(chats, null, { currentIndex: 4 }).candidates).toEqual([])
    })
    it('a loaded chat must agree with the server', () => {
        const c = [loaded('a', [{ role: 'user' }]), ph('b')]
        expect(planCleanup(c, [stat('a', 0, 0), stat('b', 1, 2)], { currentIndex: 1 }).candidates).toEqual([])
        const g = [loaded('a', [{ role: 'user' }]), ph('b')]
        expect(planCleanup(g, [stat('a', 0, 1, 0), stat('b', 1, 2)], { currentIndex: 1, includeGreetingOnly: true }).candidates).toEqual([])
    })
    it('skips duplicate ids, missing ids and streaming chats', () => {
        const c = [ph('d'), ph('d'), { name: 'noid', message: [], _placeholder: true }, ph('s', 's', { isStreaming: true }), ph('keep')]
        const s = [stat('d', 0, 0), stat('d', 1, 0), stat(null, 2, 0), stat('s', 3, 0), stat('keep', 4, 5)]
        expect(planCleanup(c, s, { currentIndex: 4 }).candidates).toEqual([])
    })
    it('always leaves one chat', () => {
        const c = [ph('a'), ph('b')]
        const plan = planCleanup(c, [stat('a', 0, 0), stat('b', 1, 0)], {})
        expect(plan.candidates.length).toBe(1)
        expect(planCleanup([ph('a')], [stat('a', 0, 0)], {}).candidates).toEqual([])
    })
})

describe('isNumberedName / planRenumber', () => {
    it('recognises default names only', () => {
        for (const n of ['Chat 1', 'New Chat 12', 'new chat', 'NewChat#3', '새 채팅 2', '새로운 채팅', '', '  ']) expect(isNumberedName(n)).toBe(true)
        for (const n of ['My story', 'Chat with Bob', 'New Chat 2 (Copy)', '1', 'Chat 1 b']) expect(isNumberedName(n)).toBe(false)
        expect(isNumberedName('Talk 4', 'Talk')).toBe(true)
        expect(isNumberedName('Talk 4')).toBe(false)
        expect(isNumberedName('a.b 3', 'a.b')).toBe(true)
        expect(isNumberedName('axb 3', 'a.b')).toBe(false)
    })
    it('numbers bottom-up by default and leaves user names alone', () => {
        const chats = [{ id: 'a', name: 'Chat 1' }, { id: 'b', name: 'My story' }, { id: 'c', name: 'Chat 3' }, { id: 'd', name: 'New Chat 2' }]
        expect(planRenumber(chats)).toEqual([
            { index: 3, id: 'd', from: 'New Chat 2', to: 'New Chat 1' },
            { index: 2, id: 'c', from: 'Chat 3', to: 'New Chat 2' },
            { index: 0, id: 'a', from: 'Chat 1', to: 'New Chat 3' },
        ])
        expect(planRenumber(chats, { from: 'top', prefix: 'Chat' }).map((s) => [s.id, s.to])).toEqual([['c', 'Chat 2'], ['d', 'Chat 3']])
    })
    it('returns nothing when already in order', () => {
        expect(planRenumber([{ name: 'New Chat 2' }, { name: 'Mine' }, { name: 'New Chat 1' }])).toEqual([])
    })
})

describe('pins', () => {
    const chats = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    it('pins first, unpins, drops ids of deleted chats', () => {
        expect(setPinned([], 'b', true, chats)).toEqual(['b'])
        expect(setPinned(['b', 'gone'], 'c', true, chats)).toEqual(['c', 'b'])
        expect(setPinned(['b', 'c'], 'b', false, chats)).toEqual(['c'])
        expect(setPinned(undefined, 'zz', true, chats)).toEqual([])
    })
    it('orderWithPins is a stable partition', () => {
        expect(orderWithPins([1, 2, 3, 4, 5], (n) => n % 2 === 0)).toEqual([2, 4, 1, 3, 5])
        const src = [1, 2]
        expect(orderWithPins(src, () => false)).not.toBe(src)
    })
})

describe('planMonthFolders', () => {
    const t = (y: number, m: number, d = 5) => new Date(y, m - 1, d, 12).getTime()
    const chats: ChatLike[] = [{ id: 'a' }, { id: 'b', folderId: 'f-user' }, { id: 'c' }, { id: 'd' }, { id: 'e', folderId: 'gone' }]
    const times: Record<string, number | null> = { a: t(2026, 11), b: t(2026, 10), c: t(2026, 10, 30), d: null, e: t(2025, 1) }
    const timeOf = (c: ChatLike) => times[c.id!]

    it('groups by month newest first, keeps foldered chats, reuses a same-named folder', () => {
        const plan = planMonthFolders(chats, [{ id: 'f-user', name: 'Mine' }, { id: 'f-oct', name: '2026-10' }], timeOf)
        expect(plan.months).toEqual([
            { key: '2026-11', folderId: null, indices: [0] },
            { key: '2026-10', folderId: 'f-oct', indices: [2] },
            { key: '2025-01', folderId: null, indices: [4] },
        ])
        expect(plan).toMatchObject({ noDate: 1, kept: 1, moves: 3 })
    })
    it('moves foldered chats too when asked, and counts no-op moves out', () => {
        const c = chats.map((x) => x.id === 'c' ? { ...x, folderId: 'f-oct' } : x)
        const plan = planMonthFolders(c, [{ id: 'f-user', name: 'Mine' }, { id: 'f-oct', name: '2026-10' }], timeOf, { keepFoldered: false })
        expect(plan.months.find((m) => m.key === '2026-10')!.indices).toEqual([1, 2])
        expect(plan.kept).toBe(0)
        expect(plan.moves).toBe(3) // a (new), b (f-user → f-oct), e (new); c already there
    })
    it('monthKey pads', () => {
        expect(monthKey(t(2026, 3))).toBe('2026-03')
    })
})
