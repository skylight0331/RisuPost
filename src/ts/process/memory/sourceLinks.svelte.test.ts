import { expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { chatTouch } from '../../gui/deepTouch.svelte'
import { sourceLinks } from './sourceLinks.svelte'
import { sourceOf, sourcesCurrent, type MemoryCard } from './memoryBook'

test('reacts to edits, exclusions and cutoffs using the shared message revision', () => {
    const rows = $state([{ chatId: 'a', data: 'one', role: 'user' as const }])
    const row = rows[0]
    const card = { sources: [sourceOf(row)] } as MemoryCard
    const input = $state({ visible: true, excluded: [] as string[] })
    let links: ReturnType<typeof sourceLinks>
    const stop = $effect.root(() => {
        const touch = chatTouch(() => ({ message: rows }))
        const revision = $state({ value: Symbol() })
        $effect(() => { revision.value = touch() })
        links = sourceLinks(() => input.visible
            ? { rows, cards: [card], excluded: input.excluded, revision: revision.value } : undefined)
    })
    try {
        flushSync()
        expect(sourcesCurrent(card, links())).toBe(true)
        row.data = 'edited'
        flushSync()
        expect(sourcesCurrent(card, links())).toBe(false)
        row.data = 'one'
        input.excluded = ['a']
        flushSync()
        expect(links().has('a')).toBe(false)
        input.excluded = []
        rows.push({ ...row, chatId: 'b', ...{ disabled: 'allBefore' } })
        flushSync()
        expect(links().has('a')).toBe(false)
        rows.pop()
        flushSync()
        expect(sourcesCurrent(card, links())).toBe(true)
        input.visible = false
        flushSync()
        expect(links()).toBeUndefined()
    } finally { stop() }
})

test('an older scan cannot publish results after a chat switch', async () => {
    const row = { role: 'user' as const, chatId: 'old', data: 'a' }
    const old = Array.from({length: 260}, (_, i) => ({...row, chatId:'row' + i}))
    const card = { sources: [sourceOf(old[0])] } as MemoryCard
    const replacement = { ...row, chatId: 'new' }
    let current = $state(false)
    let links: ReturnType<typeof sourceLinks>
    let resume: () => void
    const waiting = new Promise<void>(r => {resume = r})
    vi.stubGlobal('scheduler', { yield: () => waiting })
    let time = 0
    const mock = vi.spyOn(performance, 'now').mockImplementation(() => (time += 10))
    const stop = $effect.root(() => {
        links = sourceLinks(() => current
            ? {rows: [replacement], cards: [{ sources: [sourceOf(replacement)] } as MemoryCard], revision: Symbol()}
            : {rows: old, cards: [card], revision: Symbol()})
    })
    try {
        flushSync()
        expect(links()).toBeUndefined()
        mock.mockRestore()
        current = true
        flushSync()
        expect(links().has('new')).toBe(true)
        resume()
        await waiting
        flushSync()
        expect(links().has('old')).toBe(false)
        expect(links().has('row0')).toBe(false)
        expect(links().has('new')).toBe(true)
    } finally {
        resume()
        stop()
        mock.mockRestore()
        vi.unstubAllGlobals()
    }
})
