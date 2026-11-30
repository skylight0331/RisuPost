// G1 cards: import each fixture -> character snapshot; export it as charx /
// PNG v3 / PNG v2 / JSON v3 / JSON v2 -> describe the container -> import the
// export again -> list what differs from the first import.
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildFixtures } from './fixtures/gen.mjs'
import { openApp, pretty, snapPath } from './harness/app.mjs'
import { describePng, describeZip, diffPaths, normalize, sha16 } from './harness/normalize.mjs'

const fixtures = buildFixtures().filter((f) => f.group === 'G1')
let app: any

beforeAll(async () => { app = await openApp('g1-cards') })
afterAll(async () => { await app?.close() })

async function importAndNormalize(name: string, bytes: Buffer) {
    const imp = await app.G((G: any, a: any) => G.importCard(a.name, a.b64), { name, b64: bytes.toString('base64') })
    let character = null
    if (imp.character) {
        const assets = await app.G((G: any, c: any) => G.resolveAssets(c), imp.character)
        character = normalize(imp.character, assets)
    }
    return { result: { returned: imp.returned, added: imp.added, error: imp.error, alerts: imp.alerts }, index: imp.index, character }
}

function describeContainer(type: string, buf: Buffer) {
    if (type === 'charx') return normalize(describeZip(buf))
    if (type === 'png') return normalize(describePng(buf))
    return normalize(JSON.parse(buf.toString('utf-8')))
}

const EXPORTS: [string, 'v2' | 'v3', string][] = [
    ['charx', 'v3', 'export.charx'],
    ['png', 'v3', 'export-v3.png'],
    ['png', 'v2', 'export-v2.png'],
    ['json', 'v3', 'export-v3.json'],
    ['json', 'v2', 'export-v2.json'],
]

describe('G1 cards', () => {
    for (const f of fixtures) {
        test(f.name, async () => {
            const first = await importAndNormalize(f.name, f.bytes)
            const snap: any = { fixture: { name: f.name, sha: f.sha256.slice(0, 16), size: f.size }, import: first.result, character: first.character, exports: {} }
            if (first.character) {
                for (const [type, spec, outName] of EXPORTS) {
                    const ex = await app.G((G: any, a: any) => G.exportCard(a.index, a.type, a.spec), { index: first.index, type, spec })
                    const entry: any = { error: ex.error, alerts: ex.alerts, fileName: ex.fileName }
                    if (ex.b64) {
                        const buf = Buffer.from(ex.b64, 'base64')
                        entry.container = describeContainer(type, buf)
                        const again = await importAndNormalize(outName, buf)
                        entry.reimport = again.result
                        entry.diffFromFirstImport = again.character ? diffPaths(first.character, again.character) : 'not imported'
                    }
                    snap.exports[`${type}-${spec}`] = entry
                }
            }
            await expect(pretty(snap)).toMatchFileSnapshot(snapPath('G1', f.name))
        })
    }

    // The other entry point (drag-and-drop / "open with"): importFileByName.
    test('importFileByName entry point', async () => {
        const all = buildFixtures()
        const pick = ['MAX-UPPER.CHARX', 'v3-card.PNG', 'max.charx', 'v2-card.png', 'v2.json', 'no-assets.risum']
        const out: any = {}
        for (const n of pick) {
            const f = all.find((x) => x.name === n)!
            out[n] = await app.G((G: any, a: any) => G.importByName(a.name, a.b64), { name: n, b64: f.bytes.toString('base64') })
        }
        await expect(pretty(out)).toMatchFileSnapshot(snapPath('G1', '_importFileByName'))
    })
})

// keep sha16 referenced for type-checkers that flag unused imports
void sha16
