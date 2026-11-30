// G3 presets: .risup (v2, rpack) / old .risupreset (v0) / .json import ->
// preset snapshot; export as .risup and .json (downloadPreset) -> decode ->
// import again -> diff. (test/compat/preset-v4-roundtrip covers the v4 model
// presets inside a backup .bin, not these files, so nothing overlaps.)
import zlib from 'node:zlib'
import { Packr } from 'msgpackr'
import crypto from 'node:crypto'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildFixtures, rpackDecode } from './fixtures/gen.mjs'
import { openApp, pretty, snapPath } from './harness/app.mjs'
import { diffPaths, normalize } from './harness/normalize.mjs'

const fixtures = buildFixtures().filter((f) => f.group === 'G3')
const unpack = new Packr({ useRecords: false })
let app: any

beforeAll(async () => { app = await openApp('g3-presets') })
afterAll(async () => { await app?.close() })

/** Independent decoder (not the app's): rpack -> inflate -> msgpack -> AES-GCM(zero iv) -> msgpack. */
function decodeRisup(buf: Buffer, rpack: boolean) {
    const packed = rpack ? rpackDecode(buf) : buf
    let raw: Buffer; try { raw = zlib.unzipSync(packed) } catch { raw = zlib.inflateRawSync(packed) } // fflate.compressSync = gzip
    const outer: any = unpack.decode(raw)
    const enc = Buffer.from(outer.preset ?? outer.pres)
    const key = crypto.createHash('sha256').update('risupreset', 'utf-8').digest()
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.alloc(12))
    d.setAuthTag(enc.subarray(enc.length - 16))
    const inner = Buffer.concat([d.update(enc.subarray(0, enc.length - 16)), d.final()])
    return { presetVersion: outer.presetVersion, type: outer.type, preset: unpack.decode(inner) }
}

describe('G3 presets', () => {
    for (const f of fixtures) {
        test(f.name, async () => {
            const imp = await app.G((G: any, a: any) => G.importPresetFile(a.name, a.b64), { name: f.name, b64: f.bytes.toString('base64') })
            const first = normalize(imp.preset)
            const snap: any = { fixture: { name: f.name, sha: f.sha256.slice(0, 16), size: f.size }, import: { error: imp.error, added: imp.added, alerts: imp.alerts }, preset: first, exports: {} }
            if (imp.preset) {
                for (const type of ['risupreset', 'json']) {
                    const ex = await app.G((G: any, a: any) => G.exportPresetFile(a.i, a.t), { i: imp.index, t: type })
                    const entry: any = { error: ex.error, alerts: ex.alerts, files: ex.files.map((x: any) => x.name) }
                    const file = ex.files[0]
                    if (file) {
                        const buf = Buffer.from(file.b64, 'base64')
                        entry.decoded = type === 'json' ? 'json' : (() => { const d = decodeRisup(buf, file.name.endsWith('.risup')); return { presetVersion: d.presetVersion, type: d.type, diffFromImported: diffPaths(first, normalize(d.preset)) } })()
                        const again = await app.G((G: any, a: any) => G.importPresetFile(a.name, a.b64), { name: file.name, b64: file.b64 })
                        entry.reimport = { error: again.error, added: again.added, alerts: again.alerts }
                        entry.diffFromFirstImport = again.preset ? diffPaths(first, normalize(again.preset)) : 'not imported'
                    }
                    snap.exports[type] = entry
                }
            }
            await expect(pretty(snap)).toMatchFileSnapshot(snapPath('G3', f.name))
        })
    }
})
