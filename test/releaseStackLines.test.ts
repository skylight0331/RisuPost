// @vitest-environment node
import { expect, test } from 'vitest'
import { SourceMapGenerator } from 'source-map'
import { buildLineIndex } from '../scripts/release/stack-lines.mjs'
import { lookupAppLine } from '../src/ts/sourcemap'

test('a release line index keeps only app locations and ends the run at a vendor or unmapped segment', async () => {
    const map = new SourceMapGenerator({ file: 'plugins.js' })
    const app = '../../src/ts/plugins/apiV3/factory.ts'
    const vendor = '../../node_modules/example/index.js'
    const add = (column: number, source: string, line: number) => map.addMapping({
        generated: { line: 660, column }, source, original: { line, column: 13 }, name: 'privateName',
    })
    add(0, vendor, 2)
    add(41, app, 747)
    add(45, app, 747)
    add(90, vendor, 12)
    add(2553, app, 905)
    map.addMapping({ generated: { line: 660, column: 2560 } })
    map.setSourceContent(app, 'private source body')
    const index = await buildLineIndex(JSON.parse(map.toString()))
    expect(index).toEqual({
        files: ['src/ts/plugins/apiV3/factory.ts'],
        lines: { 660: [41, 0, 747, 90, -1, 0, 2553, 0, 905, 2560, -1, 0] },
    })
    expect(lookupAppLine(index!, 660, 41)).toBeNull()
    expect(lookupAppLine(index!, 660, 42)).toBe('src/ts/plugins/apiV3/factory.ts:747')
    expect(lookupAppLine(index!, 660, 91)).toBeNull()
    expect(lookupAppLine(index!, 660, 2554)).toBe('src/ts/plugins/apiV3/factory.ts:905')
    expect(lookupAppLine(index!, 660, 2561)).toBeNull()
})

test('vendor-only bundles and absolute paths do not produce a release index', async () => {
    const map = new SourceMapGenerator({ file: 'vendor.js' })
    for (const [column, source] of ['../../node_modules/chart/index.js', '/home/dev/src/app.ts', 'C:\\private\\app.ts'].entries()) {
        map.addMapping({ generated: { line: 1, column }, source, original: { line: 7, column: 0 } })
    }
    expect(await buildLineIndex(JSON.parse(map.toString()))).toBeNull()
})
