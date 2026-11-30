// G8 boot save: changes made while the app is still starting - before the save
// loop (saveDb) has taken its starting point - must reach the server like any
// other change, and a start with nothing changed must write nothing.
//
// The window is made wide on purpose: the page's /api/backup/boot-reminder
// request (loadData awaits it after loadPlugins and checkNewFormat, before the
// save loop starts) is held for a few seconds, the way a slow disk or network
// would. A plugin's setArgument at its start and a `#import=` card import both
// land inside it. Then the page is reloaded and the server's copy is checked.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildFixtures } from './fixtures/gen.mjs'
import { openApp, sleep } from './harness/app.mjs'
import { clickText, txt } from './harness/session.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PAGE_LIB = fs.readFileSync(path.join(HERE, 'harness/page-lib.js'), 'utf-8')
const pluginSrc = fs.readFileSync(path.join(HERE, 'fixtures/plugins/golden-v3-boot.js'), 'utf-8')
const card = buildFixtures().find((f) => f.name === 'v2-card.png')!
const HOLD_MS = 3000
let app: any
let allow: any
// DB writes the page sends: full write, patch, chat bodies.
const writes: string[] = []

const isWrite = (method: string, p: string) =>
    (method === 'POST' && (p === '/api/write' || p === '/api/patch')) ||
    (method !== 'GET' && p.startsWith('/api/chat-content/'))

async function holdBootReminder(on: boolean) {
    const glob = '**/api/backup/boot-reminder'
    await app.page.unroute(glob).catch(() => {})
    if (on) await app.page.route(glob, async (route: any) => { await sleep(HOLD_MS); await route.continue() })
}

/** Navigates away and back (optionally with a hash), waits until the boot finished and re-installs page-lib. */
async function reload(hash = '') {
    const { page, PORT } = app
    await page.goto('about:blank')
    await page.goto(`http://127.0.0.1:${PORT}/${hash}`)
    const booted = () => page.evaluate(() => !!(globalThis as any).__risupostTest?.bootTimings?.().marks.some((m: any) => m.name === 'rp:boot:post-boot-sync')).catch(() => false)
    for (let i = 0; i < 240 && !(await booted()); i++) {
        const t = await txt(page)
        if (/Password|비밀번호/i.test(t) && await page.locator('input[type=password]').count()) {
            await page.locator('input[type=password]').first().fill(app.password)
            await clickText(page, '^(Confirm|확인|Login|로그인)$')
        }
        await sleep(250)
    }
    expect(await booted()).toBe(true)
    await page.evaluate(PAGE_LIB)
    await page.waitForFunction(() => !!(globalThis as any).__G, null, { timeout: 30000 })
}

const bootArgs = () => app.G((G: any) => {
    const p = G.db().plugins.find((x: any) => x.name === 'golden-v3-boot')
    return p ? { count: Number(p.realArg?.golden_boot_count) || 0, at: Number(p.realArg?.golden_boot_at) || 0 } : null
})
/** Waits for the plugin's run in this page life (it stamps golden_boot_at after counting). */
async function waitPluginRun(since: number) {
    for (let i = 0; i < 120; i++) {
        const a = await bootArgs()
        if (a && a.at > 0 && a.at >= since) return a
        await sleep(250)
    }
    return bootArgs()
}
const characterNames = () => app.G((G: any) => G.db().characters.map((c: any) => c.name))

beforeAll(async () => {
    app = await openApp('g8-bootsave')
    allow = setInterval(() => { app.page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^모두 허용$/.test((b as HTMLElement).innerText.trim()) && (b as HTMLElement).offsetParent) (b as HTMLElement).click() }).catch(() => {}) }, 300)
    app.page.on('request', (req: any) => {
        try {
            const u = new URL(req.url())
            if (u.port === String(app.PORT) && isWrite(req.method(), u.pathname)) writes.push(`${req.method()} ${u.pathname}`)
        } catch { /* not a URL */ }
    })
    // the #import= link points here; answered by the test, never the network
    await app.page.route('**/__golden_boot/**', (route: any) => route.fulfill({ status: 200, contentType: 'image/png', body: card.bytes }))
})
afterAll(async () => { clearInterval(allow); await app?.close() })

describe('G8 changes made before the save loop starts', () => {
    test('a start with nothing changed writes nothing', async () => {
        // something real to load: a character imported the normal way (after boot)
        const imp = await app.G((G: any, a: any) => G.importCard(a.name, a.b64), { name: card.name, b64: card.bytes.toString('base64') })
        expect(imp.added).toBe(1)
        await sleep(3000)
        for (const hold of [false, true]) {
            await holdBootReminder(hold)
            await reload()
            writes.length = 0
            await sleep(5000)
            expect({ hold, writes: [...writes] }).toEqual({ hold, writes: [] })
            expect(await characterNames()).toHaveLength(1)
        }
        await holdBootReminder(false)
    })

    test('a stored settings object in another key order is not a change on every start', async () => {
        // setDatabase rebuilds colorScheme (theme "default") in the default
        // key order on every start. Store it in another order (a full write
        // keeps the order it is given), then start twice: the patch save's
        // compare() sees no difference, and neither may the boot check.
        const order = await app.G(async (G: any) => {
            const db = G.db()
            if (db.colorSchemeName !== 'default') return 'colorSchemeName ' + db.colorSchemeName
            db.colorScheme = Object.fromEntries(Object.entries(G.plain(db.colorScheme)).reverse())
            await G.g.globalApi.requestImmediateSave({ forceFullWrite: true })
            return Object.keys(db.colorScheme).join(',')
        })
        expect(order).not.toMatch(/^colorSchemeName/)
        await sleep(3000)
        for (const hold of [false, true]) {
            await holdBootReminder(hold)
            await reload()
            writes.length = 0
            await sleep(5000)
            expect({ hold, writes: [...writes] }).toEqual({ hold, writes: [] })
        }
        await holdBootReminder(false)
    })

    test('a save that failed once (patch refused, then the full write failed) still reaches the server', async () => {
        // The patcher moves its baseline forward when it builds a patch, before
        // the request. After a failed attempt the retry's patch is therefore
        // empty; it must still go out (its hash no longer matches the server:
        // 409, then a full write), not be taken as "nothing to save".
        // Runs before the boot-counting plugin is installed: that plugin's
        // own save at the next start would carry the lost value along.
        const failed: string[] = []
        const failOnce = (p: string) => async (route: any) => {
            if (!failed.includes(p)) { failed.push(p); await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"golden: failed once"}' }) }
            else await route.continue()
        }
        await app.page.route('**/api/patch', failOnce('/api/patch'))
        await app.page.route('**/api/write', failOnce('/api/write'))
        const value = `g8-retry-${Date.now()}`
        await app.G((G: any, v: string) => { G.db().username = v }, value)
        for (let i = 0; i < 60 && failed.length < 2; i++) await sleep(250)
        await sleep(6000) // the retry backs off 500 ms
        await app.page.unroute('**/api/patch')
        await app.page.unroute('**/api/write')
        await reload()
        expect({ failed, username: await app.G((G: any) => G.db().username) }).toEqual({ failed: ['/api/patch', '/api/write'], username: value })
    })

    test('plugin setArgument and #import= during the start survive a reload', async () => {
        const r = await app.page.evaluate((c: string) => (globalThis as any).__risupostTest.importPlugin(c).then(String).catch((e: any) => 'err ' + e), pluginSrc)
        expect(r).not.toMatch(/^err/)
        const first = await waitPluginRun(0)
        expect(first?.count).toBe(1) // installed after the boot: the normal save path stores it
        await sleep(3000)
        const before = (await characterNames()).length

        // Start 1: held boot. The plugin counts 1 -> 2 and the card is imported, both before saveDb.
        await holdBootReminder(true)
        const t1 = Date.now()
        // characterURLImport takes the rest of the hash as the URL as it is (no decoding)
        await reload(`#import=http://127.0.0.1:${app.PORT}/__golden_boot/v2-card.png`)
        const run1 = await waitPluginRun(t1)
        expect(run1?.count).toBe(2)
        for (let i = 0; i < 40 && (await characterNames()).length === before; i++) await sleep(250)
        expect((await characterNames()).length).toBe(before + 1)
        await sleep(5000) // well past the debounce (500 ms) and the loop tick

        // Start 2: what did the server keep? The plugin reads the stored count and adds one.
        await holdBootReminder(false)
        const t2 = Date.now()
        await reload()
        const run2 = await waitPluginRun(t2)
        expect({ count: run2?.count, characters: (await characterNames()).length })
            .toEqual({ count: 3, characters: before + 1 })
    })

    test('flushSaves() called as the save loop starts includes the plugin change of the start', async () => {
        // A caller that trusts flushSaves (an update install, an account
        // import) right after the home screen shows. The call is made in the
        // boot task itself - when bootstrap marks post-boot-sync, just after
        // it called saveDb() - so it lands before the loop runs and before
        // the boot root check's idle moment. The plugin's count (its only
        // change) must be written before flushSaves answers.
        await app.page.addInitScript(() => {
            if (sessionStorage.getItem('g8-flush-early') !== '1') return
            sessionStorage.removeItem('g8-flush-early')
            const w = globalThis as any
            let globalApi: any = null
            const mark = performance.mark.bind(performance)
            ;(performance as any).mark = (name: string, ...rest: any[]) => {
                const r = mark(name, ...rest)
                // test hooks may not exist yet at the first marks: try at each one until loaded
                if (!globalApi && name !== 'rp:boot:post-boot-sync') void w.__risupostTest?.golden().then((g: any) => { globalApi ??= g.globalApi })
                if (name === 'rp:boot:post-boot-sync') {
                    if (!globalApi) { w.__g8Flush = { error: 'globalApi not ready' }; return r }
                    globalApi.flushSaves().then((ok: boolean) => {
                        const saves = performance.getEntriesByType('resource').filter((e) => /\/api\/(patch|write)$/.test(new URL(e.name).pathname)).length
                        w.__g8Flush = { ok, saves }
                    })
                }
                return r
            }
        })
        await holdBootReminder(true)
        const t = Date.now()
        await app.page.evaluate(() => sessionStorage.setItem('g8-flush-early', '1'))
        await reload()
        const run = await waitPluginRun(t)
        expect(run?.count).toBe(4) // 3 stored by the test before, +1 in this start
        await app.page.waitForFunction(() => !!(globalThis as any).__g8Flush, null, { timeout: 30000 })
        const flushed = await app.page.evaluate(() => (globalThis as any).__g8Flush)
        expect(flushed.ok).toBe(true)
        expect(flushed.saves).toBeGreaterThan(0)
        await holdBootReminder(false)
    })
})
