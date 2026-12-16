// Real browser IDB, isolated origin. No user data, server, model or internet.
import { build } from 'vite'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const { chromium, webkit } = createRequire(import.meta.url)(process.env.RP_PW ?? 'playwright')
const bundle = await build({ configFile: false, publicDir: false, logLevel: 'error',
    plugins: [{ name: 'fixture', transform(code, id) {
        if (id.endsWith('/web/library.ts')) return code + '\nexport * from "./vault"\nexport * from "./backup"\nexport * from "./query"'
    } }],
    build: { write: false, minify: false, lib: { entry: 'src/ts/web/library.ts', formats: ['es'], fileName: 'test' } },
})
const js = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(c => c.type === 'chunk').code
const origin = 'https://risupost.invalid'
for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(engine === chromium && process.platform === 'win32' ? { channel: 'chrome' } : {})
    try {
        const page = await browser.newPage()
        await page.route('**/*', route => route.request().url() === origin + '/' ?
            route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>IDB</title>' }) :
            route.fulfill({ contentType: 'text/javascript', body: js }))
        await page.goto(origin)
        const result = await page.evaluate(async () => {
            const { Vault, LocalLibrary, StaleLibrary, blockSize, chatPrefix, uid, exportLibrary, prepareRestore, localSearch, localStats } = await import('/test.js')
            const ensure = (expr, message) => { if (!expr) throw Error(message) }
            const store = new Vault()
            const writer = new LocalLibrary(store)
            ensure(await store.claim(), 'first writer')
            const tab = new Vault()
            ensure(!await tab.claim(), 'parallel writer')
            const make = (id, n) => ({ id, message: Array.from({ length: n }, (_, i) => ({
                data: '대화'.repeat(180) + i, role: i % 2 ? 'char' : 'user', chatId: String(i),
            })), name: id, note: 'state' })
            const a = make('a/대화|💮', 10000)
            const b = make('b', 1)
            const db = { characters: [{ chaId: 'C', name: 'Test', chats: [a,b] }], modules: [{ name: 'rules' }],
                botPresets: [], plugins: [], pluginCustomStorage: {}, language: 'ko' }
            const originalWrite = store.write.bind(store)
            let persistence = 0
            store.write = async (...args) => {
                const start = performance.now()
                const value = await originalWrite(...args)
                persistence += Math.round(performance.now() - start)
                return value
            }
            const start = performance.now()
            await writer.save(db)
            const initial = Math.round(performance.now() - start)
            const firstWrite = persistence
            const save = store.write.bind(store)
            let blocks = 0
            store.write = async (rows, drop) => {
                blocks = rows.filter(row => row.key.includes('/part-')).length
                return save(rows, drop)
            }
            a.message[330].data = 'middle edit'
            a.message.push({ role: 'char', data: 'tail' })
            const deltaStart = performance.now()
            await writer.save(db, { chat: [['C', a.id]], character: ['C'] })
            const delta = Math.round(performance.now() - deltaStart)
            ensure(blocks === 2, 'only the edited blocks change')
            const body = await writer.readChat('C', a.id)
            ensure(body.message[330].data === 'middle edit' && body.message.at(-1).data === 'tail', 'edits')
            const stubs = await writer.readDatabase()
            ensure(!stubs.characters[0].chats[0].message && stubs.modules[0].name === 'rules', 'boot projection')
            const stats = await localStats('C', store)
            ensure(stats[0].messages === 10001 && stats[0].userMessages === 5000, 'unopened stats')
            const found = await localSearch(stubs, '"middle edit"', { limit: 1 }, store)
            ensure(found.results[0].messageIndex === 330 && !found.nextCursor, 'lazy search')
            const firstPage = await localSearch(stubs, '대화', { limit: 4 }, store)
            const more = await localSearch(stubs, '대화', { limit: 4, cursor: firstPage.nextCursor }, store)
            ensure(firstPage.results[0].messageIndex === 9999 && more.results[0].messageIndex === 9995, 'search pagination')
            const held = db.characters.shift()
            db.nodeOnlyArchivedCharacters = [{ chaId: 'C', chatIds: [a.id, b.id], trashedAt: 999 }]
            await writer.save(db)
            const clean = await writer.readDatabase()
            ensure(!clean.characters.length, 'archive omitted from startup data')
            ensure(!(await localSearch(clean,'middle',{},store)).results.length, 'exclude trash')
            ensure((await localSearch(clean,'middle',{trash:true},store)).results[0].messageIndex === 330, 'search trash')
            db.characters.push(held)
            db.nodeOnlyArchivedCharacters = []
            await writer.save(db)
            ensure((await writer.readChat('C', a.id)).message.length === 10001, 'archive preserves body')
            const prefix = chatPrefix('C', a.id)
            a.message.length = blockSize
            await writer.save(db, { chat: [['C', a.id]], character: [] })
            ensure((await store.entries(prefix)).length === 2, 'truncate deletes extra blocks')
            const result = await writer.readChat('C', a.id)
            ensure(result.message.length === blockSize, 'truncated count')
            const saved = await store.meta()
            db.characters[0].chats.push(a)
            let refused = false
            try { await writer.save(db) } catch { refused = true }
            ensure(refused && (await store.meta()).revision === saved.revision, 'duplicate ids cannot overwrite')
            db.characters[0].chats.pop()
            db.characters[0].chats.shift()
            await writer.save(db)
            ensure(!(await writer.readChat('C',a.id)), 'delete removes old chat')
            ensure((await writer.readChat('C',b.id)).message.length === 1, 'reorder preserves unrelated chat')
            let aborted = false
            try { await store.write([{ key:'file/first',value:Uint8Array.of(2) },{key: undefined,value:Uint8Array.of(3)}]) }
            catch { aborted = true }
            ensure(aborted && !(await store.readOne('file/first')), 'transaction is atomic')
            const asset = Uint8Array.of(11,22,33,44)
            await store.write([{ key: 'file/a', value: asset.subarray(1,3) }])
            const stored = await store.readOne('file/a')
            ensure(stored[0] === 22 && stored[1] === 33 && stored.buffer.byteLength === 2, 'asset view')
            const id = uid()
            const rev = (await store.meta()).revision
            await store.stage(id, [{ key: 'file/test', value: Uint8Array.of(2) }])
            ensure(!await store.readOne('file/test'), 'uncommitted restore stays hidden')
            await store.write([{ key: 'file/b', value: Uint8Array.of(1) }])
            try { await store.switchTo(id, rev) } catch (e) { ensure(e instanceof StaleLibrary, 'unexpected stage error') }
            ensure(store.owns(await store.meta()), 'concurrent edits win')
            await store.discard(id)
            const password = '테스트 전용 비밀번호 8'
            await store.write([{ key: 'file/plugin-storage/abc', value: new Uint8Array(2_200_000).fill(35) }])
            const file = await exportLibrary(store, password)
            const bytes = new Uint8Array(await file.arrayBuffer())
            ensure(!new TextDecoder().decode(bytes).includes('file/plugin-storage/abc'), 'private metadata')
            bytes[bytes.length - 1] ^= 7
            for (const [input, key] of [[file, 'wrong password'], [file.slice(0,-20), password], [new Blob([bytes]), password], [new Blob([file, 'junk']), password]]) {
                let rejected = false
                try { await prepareRestore(store, input, key) } catch { rejected = true }
                const meta = await store.meta()
                ensure(rejected && !meta.staging && store.owns(meta), 'tamper / password / truncation')
            }
            await store.write([{ key: 'file/b', value: Uint8Array.of(9) }])
            const plan = await prepareRestore(store, file, password)
            ensure(plan.messages === 1 && plan.chats === 1 && plan.characters === 1, 'restore preview')
            await store.switchTo(plan.id, plan.revision)
            ensure(!store.owns(await store.meta()), 'restore invalidates old writer')
            await tab.claim(true)
            ensure((await tab.readOne('file/b'))[0] === 1, 'restore previous snapshot')
            ensure((await tab.readOne('file/plugin-storage/abc')).length === 2_200_000, 'multiframe asset')
            const meta = await tab.meta()
            await tab.switchTo(meta.previous, meta.revision)
            await tab.claim(true)
            ensure((await tab.readOne('file/b'))[0] === 9, 'rollback')
            await tab.write([{ key: 'file/b', value: Uint8Array.of(1) }])
            const orphan = uid()
            await tab.stage(orphan,[{ key: 'file/uncommitted', value: asset }])
            await tab.claim(true)
            ensure(!(await tab.entries('', orphan)).length && !(await tab.meta()).staging, 'interrupted restore cleanup')
            try { await store.write([{ key: 'file/late', value: Uint8Array.of(1) }]) } catch (e) { ensure(e instanceof StaleLibrary, 'writer') }
            ensure(!await tab.readOne('file/late'), 'superseded writer must fail')
            await tab.close()
            await store.close()
            return { initial, firstWrite, delta, blocks: 2, id: b.id }
        })
        assert.equal(result.id, 'b')
        await page.reload()
        const reloaded = await page.evaluate(async () => {
            const { vault, webLibrary } = await import('/test.js')
            await vault.claim(true)
            const db = await webLibrary.readDatabase()
            const b = await webLibrary.readChat('C','b')
            return [db.characters[0].chats[0].id, b.id, b.message.length, (await vault.readOne('file/b'))[0]]
        })
        assert.deepEqual(reloaded, ['b', 'b', 1, 1])
        console.log(engine.name(), result, '10k IDB, encrypted backup, tamper checks, rollback, reload, stale tab OK')
    } finally { await browser.close() }
}
