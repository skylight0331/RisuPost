// G7 backup: a .bin the 0.7.4 server exported (fixtures/backup/golden-0.7.4.bin,
// made by fixtures/make-backup.mjs through the real app) is imported into the
// server under test, exported again, and compared frame by frame.
//
// What already exists and is NOT repeated here:
//   test/compat/backup-roundtrip etc.  seed -> import -> export -> import on the Node server
//   server/rust/conformance 50-backup  live Node <-> Rust cross import, same build
//   server/rust/conformance 50-sync, sync-e2e.mjs, test/compat/chat-delta-sync  device sync
// The gap this fills: a *frozen* backup made by an older server, read by a newer one.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Unpackr } from 'msgpackr'
import * as fflate from 'fflate'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { pretty, snapPath } from './harness/app.mjs'
import { startServerOnly } from './harness/session.mjs'
import { diffPaths, normalize } from './harness/normalize.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FROZEN = path.join(HERE, 'fixtures/backup/golden-0.7.4.bin')
const unpackr = new Unpackr({ int64AsType: 'number', useRecords: false })
const sha16 = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16)

function frames(buf: Buffer) {
    const out: { name: string, data: Buffer }[] = []
    let o = 0
    while (o < buf.length) {
        const nl = buf.readUInt32LE(o); o += 4
        const name = buf.toString('utf-8', o, o + nl); o += nl
        const dl = buf.readUInt32LE(o); o += 4
        out.push({ name, data: buf.subarray(o, o + dl) }); o += dl
    }
    return out
}
const MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0])
function decodeDb(b: Buffer) {
    if (b.subarray(0, 10).equals(MAGIC)) {
        const kind = b[10]
        const body = b.subarray(11)
        return { header: kind, db: unpackr.decode(kind === 8 ? Buffer.from(fflate.decompressSync(body)) : body) }
    }
    return { header: 'none', db: unpackr.decode(b) }
}

let srv: any
beforeAll(async () => { srv = await startServerOnly({ name: 'g7-backup' }) })
afterAll(async () => { await srv?.close() })

describe('G7 backup', () => {
    test('frozen 0.7.4 backup: import -> export keeps every frame', async () => {
        const frozen = fs.readFileSync(FROZEN)
        const prep = await srv.fetch('/api/backup/import/prepare', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ size: frozen.length }) })
        expect(prep.ok).toBe(true)
        const imp = await srv.fetch('/api/backup/import', { method: 'POST', headers: { 'content-type': 'application/x-risu-backup' }, body: new Uint8Array(frozen) })
        const impText = await imp.text()
        let impJson: any; try { impJson = JSON.parse(impText) } catch { impJson = impText.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return l } }).pop() }
        const exp = await srv.fetch('/api/backup/export')
        expect(exp.ok).toBe(true)
        const again = Buffer.from(await exp.arrayBuffer())

        const a = frames(frozen), b = frames(again)
        const assetsA = Object.fromEntries(a.filter((f) => f.name !== 'database.risudat').map((f) => [f.name, sha16(f.data)]))
        const assetsB = Object.fromEntries(b.filter((f) => f.name !== 'database.risudat').map((f) => [f.name, sha16(f.data)]))
        const dbA = decodeDb(a.find((f) => f.name === 'database.risudat')!.data)
        const dbB = decodeDb(b.find((f) => f.name === 'database.risudat')!.data)
        const snap = {
            frozen: { sha: sha16(frozen), size: frozen.length, frames: a.length },
            importResponse: normalize(impJson),
            frameNames: { onlyInFrozen: Object.keys(assetsA).filter((n) => !(n in assetsB)), onlyInReexport: Object.keys(assetsB).filter((n) => !(n in assetsA)), order: b.map((f) => f.name) },
            assetsChanged: Object.keys(assetsA).filter((n) => n in assetsB && assetsA[n] !== assetsB[n]),
            database: {
                header: [dbA.header, dbB.header],
                characters: (dbB.db as any).characters?.map((c: any) => ({ name: c.name, chats: c.chats?.length, messages: c.chats?.map((ch: any) => ch.message?.length) })),
                modules: (dbB.db as any).modules?.map((m: any) => m.name),
                botPresets: (dbB.db as any).botPresets?.map((p: any) => p.name),
                plugins: (dbB.db as any).plugins?.map((p: any) => p.name),
                diffFromFrozen: diffPaths(normalize(dbA.db), normalize(dbB.db)),
            },
        }
        await expect(pretty(snap)).toMatchFileSnapshot(snapPath('G7', 'frozen-0.7.4-roundtrip'))
    })
})
