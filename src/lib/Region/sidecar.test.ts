import { expect, it, vi } from 'vitest'
import { defaultSidecar, fetchBatchMeta, resolveSidecar, voteRecommend, voteTag, importVotes, pendingVotes, localMetaKey } from './sidecar'

it('imports only personal votes and resumes after a failed request without replaying a later undo', async () => {
    localStorage.clear()
    const id = crypto.randomUUID()
    localStorage.setItem(localMetaKey, JSON.stringify({ [id]: {
        myRecommend: true, recommends: 52, myFlags: ['broken_link'],
        tags: [{ tag: 'mine', mine: 1 }, { tag: 'other', up: 6 }],
        compat: [{ model: 'gpt', mine: 'ok' }], note: 'private',
    } }))
    const requests = vi.spyOn(globalThis, 'fetch')
        .mockImplementation(async () => Response.json({}))
        .mockResolvedValueOnce(Response.json({ recommends: 1, myRecommend: true }))
        .mockRejectedValueOnce(Error('offline'))
    const run = () => importVotes(new AbortController().signal, () => {})
    try {
        expect(pendingVotes()).toHaveLength(4)
        expect(requests).not.toHaveBeenCalled()
        expect(await run()).toBe(3)
        await voteTag(defaultSidecar, id, 'mine', 0)
        expect(await run()).toBe(0)
        expect(await run()).toBe(0)
        expect(requests).toHaveBeenCalledTimes(5)
        expect(JSON.stringify(requests.mock.calls)).not.toMatch(/private|other/)
        expect(localStorage.getItem(localMetaKey)).toContain('private')
    } finally { requests.mockRestore(); localStorage.clear() }
})

it('respects saved disconnect and custom server choices', () => {
    expect(resolveSidecar(null)).toBe(defaultSidecar)
    expect(resolveSidecar('')).toBe('')
    expect(resolveSidecar('https://example.org/')).toBe('https://example.org')
})

it('loads all 60 metadata entries and uses the same voter for recommendations and tags', async () => {
    const ids = Array.from({ length: 60 }, () => crypto.randomUUID())
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
        const body = JSON.parse(String(init?.body))
        const items = Object.fromEntries((body.ids ?? []).map((id: string) => [id, { recommends: 1 }]))
        return Response.json({ items, tags: [], recommends: 1, myRecommend: true })
    })
    try {
        const meta = await fetchBatchMeta(defaultSidecar, ids)
        expect(Object.keys(meta)).toEqual(ids)
        expect(requests.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).ids.length)).toEqual([50, 10])
        await voteRecommend(defaultSidecar, ids[0], true)
        await voteTag(defaultSidecar, ids[0], 'test', 1)
        expect(requests.mock.calls.slice(2).map(([url]) => url)).toEqual([
            defaultSidecar + '/api/recommend-vote', defaultSidecar + '/api/tags/vote',
        ])
        const tokens = requests.mock.calls.map(([, init]) => new Headers(init?.headers).get('X-Voter-Token'))
        expect(tokens[0]).toBeTruthy()
        expect(new Set(tokens).size).toBe(1)
    } finally { requests.mockRestore() }
})
