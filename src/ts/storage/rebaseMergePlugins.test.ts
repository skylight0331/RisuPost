import { describe, expect, test } from 'vitest'
import { mergeServerDbWithTrackedLocalChanges } from './rebaseMerge'

// Rebase (save conflict) and the plugin list. Kept apart from
// rebaseMerge.test.ts so this change can be committed on its own.
const clone = <T,>(value: T): T => structuredClone(value)
const passChats = (chats: any[]) => chats
const toSave = (over: Record<string, any> = {}) => ({
    character: [], chat: [], root: false, botPreset: false, modules: false, plugins: false, pluginCustomStorage: false, ...over,
}) as any
const plugin = (name: string, realArg: Record<string, any> = {}, extra: Record<string, any> = {}) => ({ name, script: `// ${name}`, version: '3.0', enabled: true, arguments: {}, realArg, ...extra })
const merge = (server: any, local: any, baseline: any, over: Record<string, any> = {}) =>
    mergeServerDbWithTrackedLocalChanges({ characters: [], ...server }, { characters: [], ...local }, toSave(over), clone, passChats, new Set(), baseline ? { characters: [], ...baseline } : null).mergedDb as any

describe('rebase keeps this client\'s plugin changes', () => {
    test('a plugin argument set here survives the conflict', () => {
        const baseline = { plugins: [plugin('a', { n: 1 })] }
        const server = { plugins: [plugin('a', { n: 1 })] }
        const local = { plugins: [plugin('a', { n: 2 })] }
        expect(merge(server, local, baseline).plugins).toEqual([plugin('a', { n: 2 })])
    })

    test('another device\'s plugin changes stay: an install, a removal, an edit to a plugin not changed here', () => {
        const baseline = { plugins: [plugin('a', { n: 1 }), plugin('b'), plugin('c', { v: 'old' })] }
        // other device: removed b, installed d, changed c
        const server = { plugins: [plugin('a', { n: 1 }), plugin('c', { v: 'theirs' }), plugin('d')] }
        // here: changed a
        const local = { plugins: [plugin('a', { n: 2 }), plugin('b'), plugin('c', { v: 'old' })] }
        expect(merge(server, local, baseline).plugins).toEqual([plugin('a', { n: 2 }), plugin('c', { v: 'theirs' }), plugin('d')])
    })

    test('an install and a removal made here are kept', () => {
        const baseline = { plugins: [plugin('a'), plugin('b')] }
        const server = { plugins: [plugin('a'), plugin('b')] }
        const local = { plugins: [plugin('a'), plugin('n', { x: 1 })] }
        expect(merge(server, local, baseline).plugins).toEqual([plugin('a'), plugin('n', { x: 1 })])
    })

    test('changed here and on the other device: this client\'s copy wins (like a root key)', () => {
        const baseline = { plugins: [plugin('a', { n: 1 })] }
        const server = { plugins: [plugin('a', { n: 5 })] }
        const local = { plugins: [plugin('a', { n: 2 })] }
        expect(merge(server, local, baseline).plugins).toEqual([plugin('a', { n: 2 })])
    })

    test('changed here, removed on the other device: the removal stands', () => {
        const baseline = { plugins: [plugin('a', { n: 1 }), plugin('b')] }
        const server = { plugins: [plugin('b')] }
        const local = { plugins: [plugin('a', { n: 2 }), plugin('b')] }
        expect(merge(server, local, baseline).plugins).toEqual([plugin('b')])
    })

    test('a plugin that differs here only in key order is not "changed here": the other device\'s edit stays', () => {
        const baseline = { plugins: [plugin('a', { n: 1, m: 2 })] }
        const server = { plugins: [plugin('a', { n: 5, m: 2 })] }
        const reordered = { realArg: { m: 2, n: 1 }, arguments: {}, enabled: true, version: '3.0', script: '// a', name: 'a' }
        expect(merge(server, { plugins: [reordered] }, baseline).plugins).toEqual([plugin('a', { n: 5, m: 2 })])
    })

    test('nothing changed here: the server list as it is', () => {
        const baseline = { plugins: [plugin('a')] }
        const server = { plugins: [plugin('z'), plugin('a', { n: 9 })] }
        const local = { plugins: [plugin('a')] }
        expect(merge(server, local, baseline).plugins).toEqual([plugin('z'), plugin('a', { n: 9 })])
    })

    test('duplicate plugin names: the server list as before (no safe per-name merge)', () => {
        const baseline = { plugins: [plugin('a'), plugin('a')] }
        const server = { plugins: [plugin('a'), plugin('a')] }
        const local = { plugins: [plugin('a', { n: 2 }), plugin('a')] }
        expect(merge(server, local, baseline).plugins).toEqual(server.plugins)
    })

    test('without a baseline (full-write mode) the server list stays, as before', () => {
        const server = { plugins: [plugin('a', { n: 1 })] }
        const local = { plugins: [plugin('a', { n: 2 })] }
        expect(merge(server, local, null, { plugins: true }).plugins).toEqual([plugin('a', { n: 1 })])
    })
})
