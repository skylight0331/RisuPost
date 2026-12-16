// Optional local IndexedDB regression test. --compare replays the previous
// single-document layout, which can take several minutes on WebKit.
// Uses a disposable profile, generated vectors and an intercepted origin.
// No model, user files, remote provider or network connection required.
import { build } from 'vite'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const { chromium, webkit } = createRequire(import.meta.url)(process.env.RP_PW ?? 'playwright')
const bundle = await build({
    configFile: false, publicDir: false, logLevel: 'error',
    plugins: [{ name: 'postmemory-index-fixture', transform(code, id) {
        if (id.endsWith('/semantic/vectorRows.ts')) {
            return code + '\nexport * from "./storage"\nexport { dimensions, maxDocumentsPerBatch } from "./documents"'
        }
    } }],
    build: {
        write: false,
        lib: { entry: 'src/ts/process/memory/semantic/vectorRows.ts', formats: ['es'], fileName: 'test' },
    },
})
const js = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(c => c.type === 'chunk').code
const origin = 'https://risupost.invalid'

for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(engine === chromium && process.platform === 'win32' ? { channel: 'chrome' } : {})
    try {
        const page = await browser.newPage()
        await page.route('**/*', route => route.request().url() === origin + '/' ?
            route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>PostMemory index</title>' }) :
            route.fulfill({ contentType: 'text/javascript', body: js }))
        await page.goto(origin)
        const results = await page.evaluate(async compare => {
            const { clearIndex, readIndex, updateIndex, dimensions, maxDocumentsPerBatch: size, VectorRows } = await import('/test.js')
            const ensure = (condition, message) => { if (!condition) throw Error(message) }
            const docs = Array.from({ length: 10_000 }, (_, i) => {
                const stamp = i.toString(16).padStart(16, '0')
                return { key: 't' + stamp, stamp, parts: [{ start: 0, end: 3, v: new Int8Array(dimensions).fill(i % 120 + 1) }] }
            })
            const results = []
            for (const packed of compare ? [false, true] : [true]) {
                const room = packed ? 'new' : 'old'
                const active = new VectorRows(room, [], updateIndex)
                const started = performance.now()
                for (let i = 0; i < docs.length; i += size) {
                    const rows = docs.slice(i, i + size)
                    if (packed) await active.add(rows)
                    else await updateIndex(room, rows.map(doc => [doc]), [])
                }
                const saved = performance.now()
                const rows = await readIndex(room)
                const restored = new VectorRows(room, rows, updateIndex)
                results.push({ room, keys: rows.length, saveMs: Math.round(saved - started), readMs: Math.round(performance.now() - saved) })
                ensure(rows.length === (packed ? Math.ceil(docs.length / size) : docs.length), 'storage layout')
                ensure(restored.docs.size === docs.length, 'missing vector')
                for (const doc of docs) {
                    const value = restored.docs.get(doc.key)
                    ensure(value.stamp === doc.stamp && value.parts[0].v[0] === doc.parts[0].v[0], 'vector mismatch')
                }

                // A synchronous structured-clone error after queuing a delete
                // must abort the entire transaction.
                let failed = false
                try {
                    await updateIndex(room, [[{ ...docs[0], invalid: () => {} }]], [docs[0].key])
                } catch { failed = true }
                ensure(failed && (await readIndex(room)).length === rows.length, 'lost a row during rollback')
                const dropped = [0, 4, size - 1, size, 9_999]
                ensure(await restored.remove(dropped.map(i => docs[i].key)) === dropped.length, 'removed passages')
                await restored.add([{ ...docs[0], stamp: 'ffffffffffffffff' }])
                const next = new VectorRows(room, await readIndex(room), updateIndex)
                ensure(next.docs.size === docs.length - dropped.length + 1 && next.docs.get(docs[0].key)?.stamp === 'ffffffffffffffff', 'edit')
                ensure(next.docs.has(docs[1].key) && !next.docs.has(docs[4].key), 'partial deletion')
            }
            await updateIndex('other', [[docs[0]]], [])
            await clearIndex('new')
            ensure(!(await readIndex('new')).length && (await readIndex('other')).length === 1, 'room isolation')
            await clearIndex()
            ensure(!(await readIndex('other')).length, 'full index removal')
            return results
        }, process.argv.includes('--compare'))
        assert.ok(results.length)
        console.log(engine.name(), results)
    } finally {
        await browser.close()
    }
}
