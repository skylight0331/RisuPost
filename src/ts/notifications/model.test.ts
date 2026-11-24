import { describe, expect, it } from 'vitest'
import {
    addNotification, capNotifications, countUnread, defaultNotificationSettings, filterNotifications, groupByDay,
    removeAll, removeNotification, removeRead, sanitizeNotificationSettings, sanitizeNotifications, setRead,
    updateNotification, type AppNotification, type NotificationInput,
} from './model'

let seq = 0
const id = () => `id-${++seq}`
const input = (over: Partial<NotificationInput> = {}): NotificationInput => ({ kind: 'system', event: 'x', title: 't', ...over })

function make(n: number, over: (i: number) => Partial<AppNotification> = () => ({})): AppNotification[] {
    return Array.from({ length: n }, (_, i) => ({
        id: `n${i}`, kind: 'system', event: 'x', level: 'info', title: `t${i}`, body: '', at: 1000 - i, read: false, count: 1, ...over(i),
    }))
}

describe('addNotification', () => {
    it('adds newest first, unread, count 1', () => {
        const a = addNotification([], input({ title: 'a' }), 100, id).list
        const b = addNotification(a, input({ title: 'b' }), 200, id).list
        expect(b.map(n => n.title)).toEqual(['b', 'a'])
        expect(b[0]).toMatchObject({ read: false, count: 1, level: 'info', body: '' })
    })

    it('merges the same key within the window into one row', () => {
        let list: AppNotification[] = []
        for (const at of [0, 20_000, 50_000]) {
            list = addNotification(list, input({ mergeKey: 'sync.applied:p1', body: `at ${at}`, meta: { items: 2 }, sumMeta: ['items'] }), at, id).list
        }
        expect(list).toHaveLength(1)
        expect(list[0]).toMatchObject({ count: 3, body: 'at 50000', at: 50_000 })
        expect(list[0].meta?.items).toBe(6)
        const merged = addNotification(list, input({ mergeKey: 'sync.applied:p1', body: 'one', meta: { items: 1 }, sumMeta: ['items'], mergeBody: m => `${m.items} items` }), 55_000, id).list
        expect(merged[0].body).toBe('7 items')
    })

    it('does not merge outside the window, and a merge marks the row unread again', () => {
        let list = addNotification([], input({ mergeKey: 'k' }), 0, id).list
        list = setRead(list, 'all', true)
        const merged = addNotification(list, input({ mergeKey: 'k' }), 30_000, id)
        expect(merged.merged).toBe(true)
        expect(merged.list[0].read).toBe(false)
        const apart = addNotification(merged.list, input({ mergeKey: 'k' }), 30_000 + 61_000, id)
        expect(apart.merged).toBe(false)
        expect(apart.list).toHaveLength(2)
    })

    it('an explicit id replaces that row', () => {
        let list = addNotification([], input({ id: 'gen-1', title: 'first' }), 0, id).list
        list = addNotification(list, input({ title: 'other' }), 1, id).list
        list = addNotification(list, input({ id: 'gen-1', title: 'second' }), 2, id).list
        expect(list.map(n => n.title)).toEqual(['second', 'other'])
    })

    it('clips long text', () => {
        const n = addNotification([], input({ title: 'x'.repeat(500), body: 'y'.repeat(5000) }), 0, id).notification
        expect(n.title.length).toBe(200)
        expect(n.body.length).toBe(1000)
    })
})

describe('capNotifications', () => {
    it('drops the oldest read rows first, then the oldest unread', () => {
        // n0 newest ... n4 oldest; n1 and n3 read
        const list = make(5, i => ({ read: i === 1 || i === 3 }))
        expect(capNotifications(list, 4).map(n => n.id)).toEqual(['n0', 'n1', 'n2', 'n4'])
        expect(capNotifications(list, 3).map(n => n.id)).toEqual(['n0', 'n2', 'n4'])
        expect(capNotifications(list, 2).map(n => n.id)).toEqual(['n0', 'n2'])
    })

    it('keeps 300 by default when adding', () => {
        let list = make(300, () => ({ read: true }))
        list = addNotification(list, input(), 5000, id).list
        expect(list).toHaveLength(300)
        expect(list[0].read).toBe(false)
        expect(list.some(n => n.id === 'n299')).toBe(false)
    })
})

describe('read state, removal and filters', () => {
    const list = make(4, i => ({ kind: i % 2 === 0 ? 'generation' : 'sync', read: i === 3 }))

    it('counts unread per filter', () => {
        expect(countUnread(list)).toBe(3)
        expect(countUnread(list, 'generation')).toBe(2)
        expect(countUnread(list, 'sync')).toBe(1)
        expect(countUnread(list, 'system')).toBe(0)
    })

    it('marks all read only within the filter', () => {
        const next = setRead(list, 'all', true, 'generation')
        expect(countUnread(next, 'generation')).toBe(0)
        expect(countUnread(next, 'sync')).toBe(1)
    })

    it('marks one unread and back', () => {
        const unread = setRead(list, ['n3'], false)
        expect(unread.find(n => n.id === 'n3')?.read).toBe(false)
        expect(setRead(unread, ['n3'], true).find(n => n.id === 'n3')?.read).toBe(true)
        expect(setRead(list, ['n3'], true)).toBe(list) // no change, same array
    })

    it('clears read, clears all, removes one', () => {
        expect(removeRead(list).map(n => n.id)).toEqual(['n0', 'n1', 'n2'])
        expect(removeRead(list, 'generation')).toBe(list) // the read row is a sync row
        expect(removeAll(list)).toEqual([])
        expect(removeAll(list, 'sync').map(n => n.id)).toEqual(['n0', 'n2'])
        expect(removeNotification(list, 'n1').map(n => n.id)).toEqual(['n0', 'n2', 'n3'])
    })

    it('filters by kind', () => {
        expect(filterNotifications(list, 'all')).toBe(list)
        expect(filterNotifications(list, 'sync').map(n => n.id)).toEqual(['n1', 'n3'])
    })

    it('updates a row in place', () => {
        const next = updateNotification(list, 'n2', { body: 'new' })
        expect(next[2].body).toBe('new')
        expect(updateNotification(list, 'missing', { body: 'x' })).toBe(list)
    })
})

describe('groupByDay', () => {
    it('groups today, yesterday and earlier days', () => {
        const now = new Date(2026, 10, 22, 15, 0).getTime()
        const at = (d: number, h: number) => new Date(2026, 10, d, h, 0).getTime()
        const list = make(4).map((n, i) => ({ ...n, at: [at(22, 14), at(22, 1), at(21, 23), at(19, 9)][i] }))
        const groups = groupByDay(list, now)
        expect(groups.map(g => [g.key, g.items.length])).toEqual([['today', 2], ['yesterday', 1], ['earlier', 1]])
    })
})

describe('sanitize', () => {
    it('keeps only well-formed rows, newest first, without duplicates', () => {
        const raw = [
            { id: 'a', kind: 'sync', at: 1, title: 'A', read: true, target: { type: 'settings', page: 30 } },
            { id: 'b', kind: 'bogus', at: 2 },
            { id: 'a', kind: 'sync', at: 3 },
            { id: 'c', kind: 'generation', at: 5, title: 'C', target: { type: 'chat', chaId: 'x', chatId: 'y' }, meta: { n: 1, bad: { deep: 1 } } },
            null, 'x',
        ]
        const list = sanitizeNotifications(raw)
        expect(list.map(n => n.id)).toEqual(['c', 'a'])
        expect(list[0].target).toEqual({ type: 'chat', chaId: 'x', chatId: 'y' })
        expect(list[0].meta).toEqual({ n: 1 })
        expect(list[1]).toMatchObject({ read: true, count: 1, level: 'info', target: { type: 'settings', page: 30 } })
        expect(sanitizeNotifications('nope')).toEqual([])
    })

    it('settings fall back to defaults and clamp the toast time', () => {
        expect(sanitizeNotificationSettings(null)).toEqual(defaultNotificationSettings())
        const s = sanitizeNotificationSettings({ toastSeconds: 999, kinds: { sync: { toast: false } }, generationDetail: 'detailed', generationCard: false })
        expect(s.toastSeconds).toBe(30)
        expect(s.kinds.sync).toEqual({ record: true, toast: false })
        expect(s.kinds.generation).toEqual({ record: true, toast: true })
        expect(s.generationDetail).toBe('detailed')
        expect(s.generationCard).toBe(false)
        expect(sanitizeNotificationSettings({ toastSeconds: 0 }).toastSeconds).toBe(2)
    })
})
