import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { decompose } = require('./entities.cjs')
const { SyncStore, createMemoryHost } = require('./store.cjs')
const { syncOnce } = require('./session.cjs')

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

function device(deviceId: string, db: unknown, clock: { now: number }) {
    const host = createMemoryHost({ deviceId, db: clone(db), now: () => clock.now })
    return { host, store: new SyncStore(host) }
}

const bundle = (id: string, name: string) => ({ id, name, areas: { model: true, prompt: true, persona: true, module: true, plugin: true }, modules: [], plugins: [] })

describe('setup bundles sync', () => {
    it('splits bundles into one entity each', () => {
        const entities = decompose({ setupBundles: [bundle('b1', 'A'), bundle('b2', 'B')], setupBundleActiveId: 'b1' })
        expect(entities.has('item:setupBundles:b1')).toBe(true)
        expect(entities.has('item:setupBundles:b2')).toBe(true)
        expect(entities.get('root:setupBundleActiveId')).toBe('b1')
    })

    it('keeps bundles added on two devices while apart', async () => {
        const clock = { now: 1000 }
        const a = device('A', { temperature: 1, setupBundles: [bundle('b0', 'Base')] }, clock)
        const b = device('B', {}, clock)
        await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' })

        clock.now = 2000
        a.host.db.setupBundles = [...a.host.db.setupBundles, bundle('ba', 'From A')]
        b.host.db.setupBundles = [...b.host.db.setupBundles, bundle('bb', 'From B')]
        await syncOnce(a.store, b.store)

        const ids = (db: any) => db.setupBundles.map((x: any) => x.id).sort()
        expect(ids(a.host.db)).toEqual(['b0', 'ba', 'bb'])
        expect(ids(b.host.db)).toEqual(['b0', 'ba', 'bb'])
    })
})
