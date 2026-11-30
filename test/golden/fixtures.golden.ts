// The generator itself: same bytes every run (and on every machine with the same
// Node zlib). If this snapshot changes, the fixtures changed, and every other
// golden snapshot that names a fixture sha must be looked at too.
import { describe, expect, test } from 'vitest'
import { buildFixtures } from './fixtures/gen.mjs'
import { pretty, snapPath } from './harness/app.mjs'

describe('fixtures', () => {
    test('deterministic generator', async () => {
        const a = buildFixtures(), b = buildFixtures()
        expect(a.map((f) => f.sha256)).toEqual(b.map((f) => f.sha256))
        const list = a.map((f) => ({ group: f.group, name: f.name, size: f.size, sha256: f.sha256 }))
        await expect(pretty(list)).toMatchFileSnapshot(snapPath('fixtures', 'sha256'))
    })
})
