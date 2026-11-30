// G2 modules: .risum import (with/without assets) -> module snapshot; export
// as .risum (exportModuleLegacy) and as module .charx (exportModule) ->
// describe -> import again -> diff. Module <-> character conversion.
// A character .charx imported as a module (importModuleFiles' .charx branch).
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildFixtures } from './fixtures/gen.mjs'
import { openApp, pretty, snapPath } from './harness/app.mjs'
import { describeRisum, describeZip, diffPaths, normalize } from './harness/normalize.mjs'

const all = buildFixtures()
const fixtures = all.filter((f) => f.group === 'G2')
let app: any

beforeAll(async () => { app = await openApp('g2-modules') })
afterAll(async () => { await app?.close() })

async function importModule(name: string, bytes: Buffer) {
    const r = await app.G((G: any, a: any) => G.importModuleFile(a.name, a.b64), { name, b64: bytes.toString('base64') })
    let module = null
    if (r.module) module = normalize(r.module, await app.G((G: any, m: any) => G.resolveAssets(m), r.module))
    return { result: { error: r.error, added: r.added, alerts: r.alerts }, raw: r.module, module }
}

describe('G2 modules', () => {
    for (const f of fixtures) {
        test(f.name, async () => {
            const first = await importModule(f.name, f.bytes)
            const snap: any = { fixture: { name: f.name, sha: f.sha256.slice(0, 16), size: f.size }, import: first.result, module: first.module, exports: {} }
            if (first.raw) {
                for (const kind of ['risum', 'charx']) {
                    const ex = await app.G((G: any, a: any) => G.exportModuleFile(a.m, a.kind), { m: first.raw, kind })
                    const entry: any = { error: ex.error, alerts: ex.alerts, files: ex.files.map((x: any) => ({ name: x.name })) }
                    const file = ex.files[0]
                    if (file) {
                        const buf = Buffer.from(file.b64, 'base64')
                        entry.container = normalize(kind === 'risum' ? describeRisum(buf) : describeZip(buf))
                        const again = await importModule(kind === 'risum' ? 'again.risum' : 'again.charx', buf)
                        entry.reimport = again.result
                        entry.diffFromFirstImport = again.module ? diffPaths(first.module, again.module) : 'not imported'
                    }
                    snap.exports[kind] = entry
                }
                // module -> character -> module (interchangeability.ts)
                const asChar = await app.G((G: any, m: any) => G.convert('m2c', m), first.raw)
                const back = await app.G((G: any, m: any) => G.convert('m2c2m', m), first.raw)
                snap.toCharacter = normalize(asChar)
                snap.toCharacterAndBackDiff = diffPaths(first.module, normalize(back, await app.G((G: any, m: any) => G.resolveAssets(m), back)))
            }
            await expect(pretty(snap)).toMatchFileSnapshot(snapPath('G2', f.name))
        })
    }

    test('character .charx imported as a module', async () => {
        const f = all.find((x) => x.name === 'max.charx')!
        const r = await importModule('max.charx', f.bytes)
        await expect(pretty({ import: r.result, module: r.module })).toMatchFileSnapshot(snapPath('G2', '_charx-as-module'))
    })

    test('character -> module conversion of an imported card', async () => {
        const f = all.find((x) => x.name === 'max.charx')!
        const imp = await app.G((G: any, a: any) => G.importCard(a.name, a.b64), { name: f.name, b64: f.bytes.toString('base64') })
        const m = await app.G((G: any, c: any) => G.convert('c2m', c), imp.character)
        const assets = await app.G((G: any, v: any) => G.resolveAssets(v), m)
        await expect(pretty(normalize(m, assets))).toMatchFileSnapshot(snapPath('G2', '_character-to-module'))
    })
})
