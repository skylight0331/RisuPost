import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
    collectInlayRefsDeep, planAssetCleanup, planInlayCleanup, planTrashTargets,
    buildKeepDb, addArchiveKeepRefs, findMissingAssetRefs, backupEntryBytes, wrapImportWithProgress,
    archiveInlayRefsFields, archiveInlayIds, upgradeArchiveMetas, ARCHIVE_INLAY_REFS_VERSION,
} = require('./maintenance.cjs')
const progress = require('./progress.cjs')

const DAY = 86_400_000

describe('collectInlayRefsDeep', () => {
    it('finds every inlay form in nested values', () => {
        const refs = collectInlayRefsDeep({
            chats: [{ message: [{ data: 'a {{inlay::one}} b {{inlayed::two}}' }, { data: '{{inlayeddata::three}}' }] }],
            note: ['{{inlay::four}}'],
            bin: new Uint8Array([1, 2]),
        })
        expect([...refs].sort()).toEqual(['four', 'one', 'three', 'two'])
    })
})

describe('planAssetCleanup', () => {
    const now = 100 * DAY
    const assets = [
        { key: 'assets/used.png', size: 10 },
        { key: 'assets/old.png', size: 20 },
        { key: 'assets/new.png', size: 30 },
    ]
    const updated: Record<string, number> = { 'assets/used.png': 0, 'assets/old.png': now - 30 * DAY, 'assets/new.png': now - 1000 }

    it('never deletes a referenced asset or one inside the grace period', () => {
        const plan = planAssetCleanup({ assets, keep: new Set(['used.png']), now, graceMs: 7 * DAY, getUpdatedAt: (k: string) => updated[k] })
        expect(plan.victims.map((v: any) => v.key)).toEqual(['assets/old.png'])
        expect(plan.recent.map((v: any) => v.key)).toEqual(['assets/new.png'])
        expect(plan.bytes).toBe(20)
    })

    it('limits victims to `only` and still honours keep', () => {
        const plan = planAssetCleanup({ assets, keep: new Set(['used.png']), only: new Set(['used.png', 'new.png']), now, getUpdatedAt: (k: string) => updated[k] })
        expect(plan.victims.map((v: any) => v.key)).toEqual(['assets/new.png'])
    })
})

describe('planInlayCleanup', () => {
    it('keeps referenced and recent inlays', () => {
        const now = 50 * DAY
        const files = [
            { id: 'ref', size: 1, mtimeMs: 0 },
            { id: 'old', size: 2, mtimeMs: 0 },
            { id: 'fresh', size: 3, mtimeMs: now - 10 },
        ]
        const plan = planInlayCleanup({ files, keep: new Set(['ref']), now, graceMs: DAY })
        expect(plan.victims.map((f: any) => f.id)).toEqual(['old'])
        expect(plan.recent.map((f: any) => f.id)).toEqual(['fresh'])
    })
})

describe('planTrashTargets', () => {
    const characters = [
        { chaId: 'live-active' },
        { chaId: 'live-trashed', trashTime: 5 },
    ]
    const stubs = [
        { chaId: 'arch-active', archivedAt: 1 },
        { chaId: 'arch-trashed', archivedAt: 1, trashedAt: 9 },
    ]

    it('refuses characters that are not in the trash', () => {
        const { targets, skipped } = planTrashTargets({
            chaIds: ['live-active', 'arch-active', 'live-trashed', 'arch-trashed', 'gone', 'leftover'],
            characters, stubs, hasLeftoverRows: (id: string) => id === 'leftover',
        })
        expect(targets.map((t: any) => `${t.chaId}:${t.kind}`)).toEqual(['live-trashed:live', 'arch-trashed:archived', 'leftover:leftover'])
        expect(skipped.map((s: any) => s.chaId).sort()).toEqual(['arch-active', 'gone', 'live-active'])
    })

    it('refuses a character that is both active and deactivated', () => {
        const { targets } = planTrashTargets({
            chaIds: ['x'], characters: [{ chaId: 'x', trashTime: 1 }], stubs: [{ chaId: 'x', archivedAt: 1, trashedAt: 1 }],
        })
        expect(targets).toEqual([])
    })
})

describe('trash keep set', () => {
    const metas = [
        { chaId: 'gone', archivedAt: 1, assetRefs: ['assets/shared.png', 'assets/only-gone.png'], inlayRefs: { s1: 1, g1: 2 } },
        { chaId: 'other', archivedAt: 2, assetRefs: ['assets/shared.png'], inlayRefs: { s1: 1 } },
    ]
    const stubs = [
        { chaId: 'gone', archivedAt: 1, trashedAt: 3 },
        { chaId: 'other', archivedAt: 2 },
    ]

    it('keeps an asset another character still uses', () => {
        const assets = new Set<string>()
        const inlays = new Set<string>()
        addArchiveKeepRefs({ metas, stubs, hasArchivePayload: () => true, excludeIds: new Set(['gone']), assets, inlays })
        expect(assets.has('shared.png')).toBe(true)
        expect(assets.has('only-gone.png')).toBe(false)
        expect(inlays.has('s1')).toBe(true)
        expect(inlays.has('g1')).toBe(false)

        const plan = planAssetCleanup({
            assets: [{ key: 'assets/shared.png', size: 1 }, { key: 'assets/only-gone.png', size: 2 }],
            keep: assets, only: new Set(['shared.png', 'only-gone.png']), getUpdatedAt: () => 0,
        })
        expect(plan.victims.map((v: any) => v.key)).toEqual(['assets/only-gone.png'])
    })

    it('fails closed when a kept character lost its payload or index', () => {
        expect(() => addArchiveKeepRefs({ metas, stubs, hasArchivePayload: (id: string) => id !== 'other', excludeIds: new Set(['gone']), assets: new Set() }))
            .toThrow(/payload missing/)
        expect(() => addArchiveKeepRefs({ metas: [metas[0]], stubs, hasArchivePayload: () => true, excludeIds: new Set(['gone']), assets: new Set() }))
            .toThrow(/index missing/)
        expect(() => addArchiveKeepRefs({ metas: [{ ...metas[1], inlayRefs: undefined }], stubs: [stubs[1]], hasArchivePayload: () => true, assets: new Set(), inlays: new Set() }))
            .toThrow(/inlay references/)
    })

    it('version-2 rows vouch for inlays in card fields, not only chat messages', () => {
        const card = { chaId: 'other', desc: 'x {{inlay::card1}}', alternateGreetings: ['{{inlay::greet1}}'],
            chats: [{ message: [{ data: '{{inlay::s1}}' }], scriptstate: { v: '{{inlayed::var1}}' } }] }
        const v2 = { ...metas[1], ...archiveInlayRefsFields(card) }
        expect(v2.inlayRefsVersion).toBe(ARCHIVE_INLAY_REFS_VERSION)
        const inlays = new Set<string>()
        addArchiveKeepRefs({ metas: [metas[0], v2], stubs, hasArchivePayload: () => true, excludeIds: new Set(['gone']), assets: new Set(), inlays })
        expect([...inlays].sort()).toEqual(['card1', 'greet1', 's1', 'var1'])
        // A trash target's own card inlays are candidates too.
        expect(archiveInlayIds({ inlayRefs: { a: 1 }, ...archiveInlayRefsFields({ desc: '{{inlay::b}}' }) }).sort()).toEqual(['a', 'b'])
        expect(archiveInlayIds({ assetRefs: [] })).toBeNull()
    })

    it('buildKeepDb drops only the targets and keeps indices', () => {
        const db = { characters: [{ chaId: 'a' }, { chaId: 'gone' }, { chaId: 'c' }], nodeOnlyArchivedCharacters: stubs }
        const keep = buildKeepDb(db, new Set(['gone']), stubs)
        expect(keep.characters.map((c: any) => c?.chaId ?? null)).toEqual(['a', null, 'c'])
        expect(keep.nodeOnlyArchivedCharacters.map((s: any) => s.chaId)).toEqual(['other'])
        expect(db.characters).toHaveLength(3)
    })
})

describe('upgradeArchiveMetas', () => {
    const payloads: Record<string, any> = {
        'old/1': { payload: { character: { chaId: 'old', desc: '{{inlay::d1}}', image: 'assets/new.png', chats: [] } } },
    }
    const deps = (written: any[]) => ({
        decode: async (chaId: string, at: number) => {
            if (chaId === 'broken') throw new Error('bad payload')
            return payloads[`${chaId}/${at}`] ?? null
        },
        writeMeta: (m: any) => written.push(m),
        assetRefsOf: (c: any) => new Set([String(c.image).split('/').pop()]),
    })

    it('rewrites a pre-version row from its payload once and keeps old asset refs', async () => {
        const written: any[] = []
        const old = { chaId: 'old', archivedAt: 1, assetRefs: ['kept.png'], inlayRefs: {} }
        const { metas, unreadable, upgraded } = await upgradeArchiveMetas([old], deps(written))
        expect(upgraded).toBe(1)
        expect(unreadable).toEqual([])
        expect(written).toHaveLength(1)
        expect(metas[0].inlayRefsAll).toEqual(['d1'])
        expect(metas[0].assetRefs.sort()).toEqual(['kept.png', 'new.png'])
        const again: any[] = []
        await upgradeArchiveMetas(metas, deps(again))
        expect(again).toHaveLength(0)
    })

    it('reports an undecodable row instead of guessing, and skips a row with no payload', async () => {
        const written: any[] = []
        const { unreadable, metas } = await upgradeArchiveMetas([
            { chaId: 'broken', archivedAt: 2, name: 'B', assetRefs: [], inlayRefs: {} },
            { chaId: 'nopayload', archivedAt: 3, assetRefs: [], inlayRefs: { x: 1 } },
        ], deps(written))
        expect(unreadable.map((u: any) => u.name)).toEqual(['B'])
        expect(written).toHaveLength(0)
        expect(metas[1].inlayRefsVersion).toBeUndefined()
    })
})

describe('backup self-test helpers', () => {
    it('counts only file-like asset refs as missing', () => {
        expect(findMissingAssetRefs(new Set(['a.png', 'b.png', 'bell', '']), new Set(['a.png']))).toEqual(['b.png'])
    })
    it('matches encodeBackupEntry framing', () => {
        expect(backupEntryBytes('ab', 5)).toBe(15)
    })
})

describe('import progress wrapper', () => {
    it('reports to the registry and passes progress through', async () => {
        const seen: number[] = []
        const fake = async (_src: unknown, opts: any) => { opts.onProgress(50, 100); opts.onProgress(100, 100); return { ok: true } }
        const wrapped = wrapImportWithProgress(progress, fake)
        await wrapped(null, { totalBytes: 100, onProgress: (r: number) => seen.push(r) })
        expect(seen).toEqual([50, 100])
        expect(progress.get('backup-import')).toMatchObject({ state: 'done', percent: 100 })
    })
})
