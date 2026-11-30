// rpack TS <-> Rust byte comparison: the web UI's own rpack_js.js runs over the
// vectors in server/rust/crates/server/tests/fixtures/rpack-vectors.json; the
// Rust port (server/rust/crates/server/src/rpack.rs) checks the same file.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const REPO = path.resolve(__dirname, '../../..')
const fixture = JSON.parse(fs.readFileSync(path.join(REPO, 'server/rust/crates/server/tests/fixtures/rpack-vectors.json'), 'utf-8'))
const mapBytes = fs.readFileSync(path.join(REPO, 'src/ts/rpack/rpack_map.bin'))

function input(spec: string): Uint8Array {
    if (spec === 'all-bytes') return Uint8Array.from({ length: 256 }, (_, i) => i)
    if (spec.startsWith('zeros:')) return new Uint8Array(Number(spec.slice(6)))
    if (spec.startsWith('lcg:')) {
        const [, seed, n] = spec.split(':')
        let x = BigInt(seed)
        const out = new Uint8Array(Number(n))
        for (let i = 0; i < out.length; i++) { x = (x * 1103515245n + 12345n) % (1n << 31n); out[i] = Number((x >> 16n) & 255n) }
        return out
    }
    if (spec.startsWith('utf8:')) return new TextEncoder().encode(spec.slice(5))
    throw new Error('unknown vector ' + spec)
}
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex')
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')

describe('rpack parity (rpack_js.js vs Rust fixture)', () => {
    beforeAll(() => {
        // rpack_js.js fetches its table through a Vite `?url` import.
        vi.stubGlobal('fetch', async () => new Response(mapBytes))
    })
    afterAll(() => { vi.unstubAllGlobals() })

    for (const c of fixture.cases) {
        test(c.input.slice(0, 40), async () => {
            const { encodeRPack, decodeRPack } = await import('../rpack/rpack_js')
            const data = input(c.input)
            const enc: Uint8Array = await encodeRPack(data)
            const dec: Uint8Array = await decodeRPack(data)
            expect(sha(enc)).toBe(c.encodeSha256)
            expect(sha(dec)).toBe(c.decodeSha256)
            if (c.encodeHex) expect(hex(enc)).toBe(c.encodeHex)
            if (c.decodeHex) expect(hex(dec)).toBe(c.decodeHex)
            expect(await decodeRPack(enc)).toEqual(data)
        })
    }
})
