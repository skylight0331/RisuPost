import { describe, test, expect } from 'vitest'
import {
    buildDeviceStorageFile, decodeTransferValue, encodeTransferValue, parseDeviceStorageFile,
    planDeviceStorageImport, selectImportEntries,
} from './deviceStorageTransfer'

describe('device storage transfer format', () => {
    test('round trips values JSON cannot hold', () => {
        const value = { bytes: new Uint8Array([1, 2, 3]), u: undefined, n: NaN, $type: 'own', list: [1, undefined] }
        const back = decodeTransferValue(JSON.parse(JSON.stringify(encodeTransferValue(value)))) as any
        expect(back.bytes).toBeInstanceOf(Uint8Array)
        expect([...back.bytes]).toEqual([1, 2, 3])
        expect('u' in back && back.u === undefined).toBe(true)
        expect(Number.isNaN(back.n)).toBe(true)
        expect(back.$type).toBe('own')
        expect(back.list).toEqual([1, undefined])
    })

    test('reads a file written in the tools format', () => {
        const text = JSON.stringify({
            format: 'risupost-device-plugin-storage', version: 1, createdBy: { app: 'RisuNest', createdAt: '' },
            plugins: { p: { local: { k: { $type: 'Uint8Array', base64: 'AQI=' } }, string: { s: 'x' } } },
        })
        const file = parseDeviceStorageFile(text)
        expect([...(decodeTransferValue(file.plugins.p.local!.k) as Uint8Array)]).toEqual([1, 2])
        expect(() => parseDeviceStorageFile('{"format":"other"}')).toThrow()
        expect(() => parseDeviceStorageFile(JSON.stringify({ ...JSON.parse(text), version: 9 }))).toThrow()
    })

    test('builds buckets per plugin and unassigned', () => {
        const file = buildDeviceStorageFile([
            { plugin: 'a', space: 'local', key: 'k', value: 1 },
            { plugin: null, space: 'string', key: 's', value: 'v' },
        ], 'T')
        expect(file.plugins.a.local).toEqual({ k: 1 })
        expect(file.unassigned?.string).toEqual({ s: 'v' })
        expect(() => buildDeviceStorageFile([{ plugin: 'a', space: 'string', key: 'k', value: 1 }])).toThrow()
    })
})

describe('import plan', () => {
    const file = buildDeviceStorageFile([
        { plugin: 'a', space: 'local', key: 'k1', value: 1 },
        { plugin: 'a', space: 'local', key: 'shared', value: 2 },
        { plugin: 'b', space: 'local', key: 'shared', value: 3 },
        { plugin: 'gone', space: 'string', key: 's', value: 'x' },
        { plugin: null, space: 'local', key: 'orphan', value: 4 },
    ])
    const plan = planDeviceStorageImport(file, new Set(['a', 'b']), { local: new Set(['k1']), string: new Set() })

    test('flags conflicts, duplicates and missing plugins', () => {
        expect(plan.conflicts).toBe(1)
        expect(plan.notInstalled).toEqual(['gone', null])
        expect(plan.entries.filter((e) => e.duplicate).map((e) => e.plugin)).toEqual(['b'])
    })

    test('skip existing, drop not installed', () => {
        const s = selectImportEntries(plan, { overwrite: false, keepNotInstalled: false })
        expect(s.write.map((e) => e.key)).toEqual(['shared'])
        expect(s.skippedExisting).toBe(1)
        expect(s.skippedNotInstalled).toBe(2)
        expect(s.skippedDuplicate).toBe(1)
    })

    test('overwrite and keep everything', () => {
        const s = selectImportEntries(plan, { overwrite: true, keepNotInstalled: true })
        expect(s.write.map((e) => e.key)).toEqual(['k1', 'shared', 's', 'orphan'])
    })
})
