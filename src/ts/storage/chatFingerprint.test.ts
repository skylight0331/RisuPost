import { describe, expect, test } from 'vitest'
import * as client from './chatFingerprint'

// What the Node server's chatFingerprint.cjs gave for `samples` (frozen when
// the Node server was removed in 0.9.0). The Rust server's own copy is checked
// against the same reference in server/rust/crates/server/src/jshash.
const server = {
    canon: [
        '{"chatId":"a1","data":"비가 내리는 역에서 그녀는 마지막 열차를 기다렸다. 🚉","role":"char","time":1700000000000}',
        '{"data":"hi","role":"user","swipeId":1,"swipes":["one","two",""]}',
        '{"data":"nested","generationInfo":{"inputTokens":12,"model":"x","stageTiming":{"stage1":1.5,"stage2":0}},"promptInfo":{"toggles":[{"key":"k","value":true}]}}',
        '{"blob":"b:0001feff","data":"bin"}',
        '{"a":null,"b":null,"c":0,"d":1e+21,"data":"odd numbers"}',
        '{"a":2,"m":{"b":false,"y":[1,null,null,"x"]},"z":1}',
    ],
    messageFingerprints: ['9d53992cd4b74b69', '6b9e88cc63bd1f71', '2d233f74ac9749d0', 'd7f3eb7ee407cfd1', '1c1b5410656636d2', 'e1268c045fe29716'],
    prefixFingerprints: ['743e952682337412', '1907016ebc2b8e7a', '6a11ac2aceafeadd', '1191d205324f9fad', '516d3e7308c3cbba', '96457fb12a683a38'],
    /** messageFingerprint({ b: Buffer.from([1, 2, 3]) }) */
    bufferMessage: 'fb5b73d4112be1f7',
}

const samples: unknown[] = [
    { role: 'char', data: '비가 내리는 역에서 그녀는 마지막 열차를 기다렸다. 🚉', chatId: 'a1', time: 1700000000000 },
    { role: 'user', data: 'hi', saying: undefined, disabled: null, swipes: ['one', 'two', ''], swipeId: 1 },
    { data: 'nested', generationInfo: { model: 'x', stageTiming: { stage1: 1.5, stage2: 0 }, inputTokens: 12 }, promptInfo: { toggles: [{ key: 'k', value: true }] } },
    { data: 'bin', blob: new Uint8Array([0, 1, 254, 255]) },
    { data: 'odd numbers', a: Number.NaN, b: Infinity, c: -0, d: 1e21 },
    { z: 1, a: 2, m: { y: [1, null, undefined, 'x'], b: false } },
]

describe('chat fingerprints', () => {
    test('fast path revalidates changes to nested facts, arrays and binary payloads', () => {
        const read = client.createMessageFingerprinter()
        const row: any = { data: '긴 문장'.repeat(5000), swipes: ['one', 'two'], generationInfo: { timing: { n: 1 } } }
        const verify = () => expect(read([row])).toEqual(client.messageFingerprints([row]))
        verify()
        verify()
        row.generationInfo.timing.n++
        verify()
        row.swipes[0] = 'edit'
        verify()
        row.swipes.length = 4
        verify()
        row.swipes = ['new']
        row.binary = new Uint8Array([1, 2, 3])
        verify()
        row.binary[0]++
        verify()
        delete row.binary
        verify()
        row.data += 'changed'
        verify()
    })
    test('client and server implementations agree', () => {
        samples.forEach((sample, i) => {
            expect(client.canon(sample)).toBe(server.canon[i])
            expect(client.messageFingerprint(sample)).toBe(server.messageFingerprints[i])
        })
        const fps = client.messageFingerprints(samples)
        expect(fps).toEqual(server.messageFingerprints)
        for (let k = 1; k <= samples.length; k++) {
            expect(client.prefixFingerprint(fps, k)).toBe(server.prefixFingerprints[k - 1])
        }
    })

    test('a Node Buffer and a Uint8Array with the same bytes fingerprint the same', () => {
        expect(client.messageFingerprint({ b: Buffer.from([1, 2, 3]) })).toBe(server.bufferMessage)
        expect(client.messageFingerprint({ b: new Uint8Array([1, 2, 3]) })).toBe(server.bufferMessage)
    })

    test('key order, undefined and null object fields do not matter; content does', () => {
        const a = { role: 'char', data: 'x', chatId: 'c' }
        expect(client.messageFingerprint({ chatId: 'c', data: 'x', role: 'char', extra: undefined, other: null })).toBe(client.messageFingerprint(a))
        expect(client.messageFingerprint({ ...a, data: 'y' })).not.toBe(client.messageFingerprint(a))
        expect(client.messageFingerprint({ ...a, swipes: ['x'] })).not.toBe(client.messageFingerprint(a))
    })

    test('prefix fingerprints include the count', () => {
        const fps = client.messageFingerprints([{ data: 'a' }, { data: 'b' }])
        expect(client.prefixFingerprint(fps, 1)).not.toBe(client.prefixFingerprint(fps, 2))
    })
})
