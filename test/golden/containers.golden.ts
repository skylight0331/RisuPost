// 0.8.0 W4/W5: card / module containers unpacked and packed by the server.
// Not a snapshot file: it checks which path ran (GOLDEN_CONTAINERS) and, on the
// server path, that the server path and the page's own path (forced in the same
// session with globalThis.__risupostContainersLegacy) give the same results —
// import results, exported containers, and files made by one path read by the
// other. G1/G2 snapshots stay the reference for the results themselves (in a
// server-path run cards/modules.golden.ts import into a fresh data folder on the
// server path only, so their asset sha-256s check the rows the server wrote).
// Here each comparison runs the server path first for the same reason.
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildFixtures } from './fixtures/gen.mjs'
import { openApp } from './harness/app.mjs'
import { containerMode } from './harness/session.mjs'
import { describePng, describeRisum, describeZip, normalize } from './harness/normalize.mjs'

const mode = containerMode()
const all = buildFixtures()
let app: any

beforeAll(async () => { app = await openApp('containers') })
afterAll(async () => { await app?.close() })

const stats = () => app.G(() => ({ ...(globalThis as any).__risupostContainers }))
const setLegacy = (on: boolean) => app.G((_G: any, v: boolean) => { (globalThis as any).__risupostContainersLegacy = v; return true }, on)

async function importCard(name: string, bytes: Buffer) {
    const imp = await app.G((G: any, a: any) => G.importCard(a.name, a.b64), { name, b64: bytes.toString('base64') })
    let character = null
    if (imp.character) character = normalize(imp.character, await app.G((G: any, c: any) => G.resolveAssets(c), imp.character))
    return { result: { returned: imp.returned, added: imp.added, error: imp.error, alerts: imp.alerts }, index: imp.index, character }
}
async function importModule(name: string, bytes: Buffer) {
    const r = await app.G((G: any, a: any) => G.importModuleFile(a.name, a.b64), { name, b64: bytes.toString('base64') })
    const module = r.module ? normalize(r.module, await app.G((G: any, m: any) => G.resolveAssets(m), r.module)) : null
    return { result: { error: r.error, added: r.added, alerts: r.alerts }, raw: r.module, module }
}
async function exportCard(index: number, type: string, spec: string) {
    const ex = await app.G((G: any, a: any) => G.exportCard(a.index, a.type, a.spec), { index, type, spec })
    return { error: ex.error, alerts: ex.alerts, bytes: ex.b64 ? Buffer.from(ex.b64, 'base64') : null }
}
function describe2(type: string, buf: Buffer) {
    if (type === 'charx') return normalize(describeZip(buf))
    if (type === 'png') return normalize(describePng(buf))
    return null
}

describe('containers', () => {
    // Only meaningful with the server path available.
    const cards = all.filter((f) => f.group === 'G1' && /\.(charx|png)$/i.test(f.name))
    for (const f of cards) {
        test.skipIf(!!mode)(`server path = page path: ${f.name}`, async () => {
            // the server path first: an asset row it fails to write is not hidden by the page path writing the same key
            await setLegacy(false)
            const server = await importCard(f.name, f.bytes)
            expect(JSON.stringify(server.character ?? null), 'server wrote every asset').not.toContain('<asset missing')
            await setLegacy(true)
            const legacy = await importCard(f.name, f.bytes)
            await setLegacy(false)
            expect(server.result).toEqual(legacy.result)
            expect(server.character).toEqual(legacy.character)
            if (!server.character) return
            for (const [type, spec, again] of [['charx', 'v3', 'x.charx'], ['png', 'v3', 'x.png'], ['png', 'v2', 'x.png'], ['charxJpeg', 'v3', 'x.jpeg']]) {
                await setLegacy(true)
                const le = await exportCard(server.index, type, spec)
                await setLegacy(false)
                const se = await exportCard(server.index, type, spec)
                expect(se.error, `${type}-${spec}`).toEqual(le.error)
                expect(!!se.bytes, `${type}-${spec}`).toBe(!!le.bytes)
                if (!se.bytes || !le.bytes) continue
                if (type !== 'charxJpeg') expect(describe2(type, se.bytes), `${type}-${spec} container`).toEqual(describe2(type, le.bytes))
                // each path reads the other's file
                await setLegacy(true)
                const crossA = await importCard(again, se.bytes)
                await setLegacy(false)
                const crossB = await importCard(again, le.bytes)
                const sameA = await importCard(again, se.bytes)
                expect(crossA.character, `${type}-${spec}: server file, page import`).toEqual(sameA.character)
                expect(crossB.character, `${type}-${spec}: page file, server import`).toEqual(sameA.character)
            }
        })
    }

    for (const f of all.filter((x) => x.group === 'G2')) {
        test.skipIf(!!mode)(`server path = page path: ${f.name}`, async () => {
            await setLegacy(false)
            const server = await importModule(f.name, f.bytes)
            expect(JSON.stringify(server.module ?? null), 'server wrote every asset').not.toContain('<asset missing')
            await setLegacy(true)
            const legacy = await importModule(f.name, f.bytes)
            await setLegacy(false)
            expect(server.result).toEqual(legacy.result)
            expect(server.module).toEqual(legacy.module)
            if (!server.raw) return
            for (const kind of ['risum', 'charx']) {
                await setLegacy(true)
                const le = await app.G((G: any, a: any) => G.exportModuleFile(a.m, a.kind), { m: server.raw, kind })
                await setLegacy(false)
                const se = await app.G((G: any, a: any) => G.exportModuleFile(a.m, a.kind), { m: server.raw, kind })
                expect(se.files.map((x: any) => x.name), kind).toEqual(le.files.map((x: any) => x.name))
                const sb = Buffer.from(se.files[0].b64, 'base64'), lb = Buffer.from(le.files[0].b64, 'base64')
                const desc = (b: Buffer) => normalize(kind === 'risum' ? describeRisum(b) : describeZip(b))
                expect(desc(sb), kind).toEqual(desc(lb))
                if (kind === 'risum') expect(sb.equals(lb), 'risum bytes (rpack TS = Rust)').toBe(true)
            }
        })
    }
    test(`path taken (GOLDEN_CONTAINERS=${mode || '(server)'})`, async () => {
        const before = await stats()
        const charx = all.find((f) => f.name === 'max.charx')!
        const png = all.find((f) => f.name === 'v3-card.PNG')!
        const risum = all.find((f) => f.name === 'with-assets.risum')!
        const a = await importCard(charx.name, charx.bytes)
        await importCard(png.name, png.bytes)
        const m = await importModule(risum.name, risum.bytes)
        expect(a.character).toBeTruthy()
        expect(m.module).toBeTruthy()
        for (const t of ['charx', 'png']) expect((await exportCard(a.index, t, 'v3')).bytes).toBeTruthy()
        const ex = await app.G((G: any, a: any) => G.exportModuleFile(a.m, 'risum'), { m: m.raw })
        expect(ex.files.length).toBe(1)
        const after = await stats()
        const d = { imports: after.imports - before.imports, exports: after.exports - before.exports, fallbacks: after.fallbacks - before.fallbacks }
        if (!mode) {
            // charx + png + risum (+ the module.risum inside max.charx goes with the charx)
            expect(d.imports).toBeGreaterThanOrEqual(3)
            expect(d.exports).toBe(3)
            expect(d.fallbacks, after.lastFallback).toBe(0)
        } else {
            expect(d).toEqual({ imports: 0, exports: 0, fallbacks: 0 })
        }
    })

})
