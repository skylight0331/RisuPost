// Exercise the built Pages subdirectory with clean, disposable profiles.
// node scripts/web/build.mjs --test && node scripts/bench-standalone-web.mjs
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createServer as secure } from 'node:https'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
const { chromium, webkit } = createRequire(import.meta.url)(process.env.RP_PW ?? 'playwright')
const flag = s => process.argv.includes('--' + s)
const live = flag('live')
const prod = live || flag('production')
const fixture = !flag('full') ? null : process.env.RP_WEB_FIXTURE ? await readFile(process.env.RP_WEB_FIXTURE)
    : await (await import('./bench-web-fixture.mjs')).nativeBackup()
const dir = path.resolve(prod ? 'dist-web' : 'dist-web-test')
const base = '/RisuPost/app/'
const mime = { js: 'text/javascript', html: 'text/html', css: 'text/css', wasm: 'application/wasm',
    png: 'image/png', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', woff2: 'font/woff2',
    woff: 'font/woff', json: 'application/json', jpg: 'image/jpeg', gif: 'image/gif', mjs: 'text/javascript' }
const bad = []
let disconnected = false
let revision = 0
let damaged = 0
const server = createServer(async (req, res) => {
    if (disconnected) { req.socket.destroy(); return }
    const url = new URL(req.url, 'http://127.0.0.1')
    const file = path.resolve(dir, decodeURIComponent(url.pathname.slice(base.length)) || 'index.html')
    try {
        if (!url.pathname.startsWith(base) || !file.startsWith(dir + path.sep) || !['GET','HEAD'].includes(req.method) ||
            req.headers.authorization || req.headers['x-api-key'] || url.search.includes('private-probe')) throw Error()
        let content = await readFile(file)
        if (revision && url.pathname === base + 'app-worker.js') {
            content = Buffer.from(content.toString().replace('const version = "', 'const version = "upgrade-'))
        }
        if (flag('broken-pack') && url.pathname.startsWith(base + 'offline-')) {
            content[0] ^= 1
            damaged++
        }
        res.writeHead(200, { 'content-type': mime[path.extname(file).slice(1)] ?? 'application/octet-stream',
            'content-length': content.length, 'cache-control': 'no-cache' })
        res.end(content)
    } catch {
        bad.push(req.method + ' ' + url.pathname)
        res.writeHead(404).end()
    }
})
if (!live) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const site = live ? 'https://skylight0331.github.io' : 'http://127.0.0.1:' + server.address().port
const url = site + base
const completions = []
let model, demo
if (fixture && flag('models') && !prod) {
    // Ephemeral in-memory certificate, accepted only in the isolated test context.
    const gitSsl = 'C:/Program Files/Git/usr/bin/openssl.exe'
    const openssl = process.env.RP_OPENSSL || (existsSync(gitSsl) ? gitSsl : 'openssl')
    const bundle = execFileSync(openssl, ['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
        '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout','-','-out','-'],
        { windowsHide: true, stdio: ['ignore','pipe','pipe'] })
    model = secure({ cert: bundle, key: bundle }, async (req, res) => {
        if (req.headers.origin !== site || req.url !== '/v1/chat/completions') return res.writeHead(403).end()
        res.setHeader('access-control-allow-origin', site)
        res.setHeader('access-control-allow-headers', req.headers['access-control-request-headers'] || 'Content-Type, Authorization')
        res.setHeader('access-control-allow-methods', 'OPTIONS, POST')
        if (req.method === 'OPTIONS') return res.writeHead(204).end()
        let data = ''
        req.setEncoding('utf8')
        for await (const chunk of req) data += chunk
        const payload = JSON.parse(data)
        completions.push([!!payload.stream, req.headers.authorization === 'Bearer fake-web-credential', demo + req.url])
        const reply = payload.stream ? 'Mock streaming reply 82' : 'Mock direct reply 81'
        const chunk = (delta, finish_reason = null) => 'data: ' + JSON.stringify({ choices:[{ index:0, delta, finish_reason }] }) + '\n\n'
        res.setHeader('content-type', payload.stream ? 'text/event-stream' : 'application/json')
        if (payload.stream) {
            res.write(chunk({ role:'assistant', content:reply }))
            setTimeout(() => res.end(chunk({}, 'stop') + 'data: [DONE]\n\n'), 120)
        } else res.end(JSON.stringify({ choices:[{ index:0, message: { role:'assistant', content:reply }, finish_reason:'stop' }] }))
    })
    await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
    demo = 'https://127.0.0.1:' + model.address().port
}
try {
    for (const [engine, instance] of Object.entries({ chromium, webkit })) {
        if ((flag('chrome') && engine === 'webkit') || (flag('webkit') && engine === 'chromium')) continue
        const browser = await instance.launch(engine === 'chromium' ? { channel: 'chrome' } : {})
        completions.length = 0
        revision = damaged = 0
        const mobile = engine === 'webkit' || flag('iphone')
        const ctx = await browser.newContext({
            ...(mobile ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' } : {}),
            ignoreHTTPSErrors: !!model, locale: 'ko-KR', viewport: flag('small') ? { width: 320, height: 568 } : { width: 390, height: 844 },
            hasTouch: true, isMobile: true, serviceWorkers: 'allow' })
        const errors = []
        const test = name => page.getByTestId('web-' + name)
        const openChat = async () => {
            await page.locator('.nu-continue button,textarea.text-input-area').first().waitFor({ timeout: 35000 })
            if (await page.locator('.nu-continue button').count()) await page.locator('.nu-continue button').first().click()
            await page.getByText('Web message main 1049', { exact: false }).first().waitFor({ timeout: 24000 })
            await page.locator('.risu-chat[data-chat-index="1049"]').first().scrollIntoViewIfNeeded()
            await page.locator('.risu-chat img[src^="blob:"]').first().waitFor({ timeout: 12000 })
        }
        const page = await ctx.newPage()
        page.setDefaultTimeout(16000)
        const shot = name => process.env.RP_SHOTS ? page.screenshot({ path: path.join(process.env.RP_SHOTS, engine + '-' + name + '.png') }) : Promise.resolve()
        ctx.on('request', r => {
            const u = new URL(r.url())
            if (u.origin === demo && !prod && fixture) return
            if (/^https?:/.test(u.protocol) && (u.origin !== site || !u.pathname.startsWith(base) || r.method() !== 'GET')) errors.push(r.method() + ' ' + u.origin + u.pathname)
        })
        page.on('pageerror', e => errors.push(e.stack ?? e.message))
        page.on('console', m => { if (flag('debug') && m.type() !== 'debug') console.log(m.type(),m.text().slice(0,200)) })
        page.on('dialog', d => d.accept())
        try {
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
            await page.waitForSelector('[data-testid="first-run-choices"], [data-testid="web-start"]', { timeout: 40000 })
            assert.equal(await page.evaluate(() => !!window.__risupostTest || false), !prod)
            if (mobile) assert.ok((await page.locator('body').innerText()).includes('홈 화면에 추가'))
            await page.waitForTimeout(240)
            if (mobile) {
                const y = await page.locator('[role=dialog]').first().evaluate(el => el.scrollTop)
                assert.equal(y, 0, 'Welcome scrolled past the title')
            }
            await shot('welcome')
            console.log(engine, 'first run', (await page.locator('body').innerText()).slice(0,430))
            await page.locator('[data-testid="first-run-choices"] button, [data-testid="web-start"]').first().click()
            await page.waitForTimeout(950)
            await shot('home')
            console.log(engine,'home',(await page.locator('body').innerText()).slice(0,480))
            await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 120000 })
            const count = await page.evaluate(async () => {
                const names = await caches.keys()
                return Promise.all(names.map(async n => [n,(await (await caches.open(n)).keys()).length]))
            })
            console.log(engine,'cached',count)
            await page.locator('[data-testid=web-status][data-state=ready]').first().waitFor({ state:'attached', timeout:20000 })
            if (!live && flag('broken-pack')) assert.ok(damaged > 0, 'Damaged pack was never exercised')
            if (!live && flag('update')) {
                await test('storage-open').click()
                await test('storage').waitFor()
                // Preserve an unchanged optional module, refuse tampered
                // bytes, and never preload a large unused runtime on update.
                const service = await readFile(path.join(dir, 'app-worker.js'), 'utf8')
                const optional = [/assets\/ort-wasm-simd-threaded-[\w-]+\.mjs/, /assets\/worker-[\w-]+\.js/,
                    /assets\/ort-wasm-simd-threaded-[\w-]+\.wasm/].map(pattern => service.match(pattern)?.[0])
                assert.ok(optional.every(Boolean))
                await page.evaluate(async ([module, altered]) => {
                    const cache = await caches.open((await caches.keys())[0])
                    if (await cache.match(module) || await cache.match(altered)) throw Error('Optional asset in shell')
                    const response = await fetch(module)
                    if (!response.ok || !await cache.match(module)) throw Error('Module was not cached')
                    await cache.put(altered, new Response('corrupted'))
                }, optional)
                revision++
                await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update())
                await test('update').waitFor({ timeout: 60000 })
                await Promise.all([page.waitForEvent('domcontentloaded'), test('update').click()])
                await test('storage-open').waitFor({ timeout: 40000 })
                const keys = await page.evaluate(async () => caches.keys())
                assert.equal(keys.length, 1)
                assert.ok(keys[0].includes(':upgrade-'))
                assert.equal(await test('start').count(), 0)
                const retained = await page.evaluate(async paths => {
                    const cache = await caches.open((await caches.keys())[0])
                    return Promise.all(paths.map(async p => !!(await cache.match(p))))
                }, optional)
                assert.deepEqual(retained, [true, false, false])
                console.log(engine, 'update retained first-run state and only verified, previously used extras')
            }
            if (!prod && !fixture && flag('onboarding')) {
                await page.evaluate(async () => {
                    const db = window.__risupostTest.DBState.db
                    db.modelPresets = ['one', 'two'].map(id => ({
                        id, name: 'Setup ' + id, profileSnapshot: { adapterKind: 'openai-compatible', capabilities: [] }
                    }))
                    db.defaultModelBinding = { main: '', sub: 'missing', aux: {}, separateAux: false }
                })
                await test('preset').waitFor({ state: 'detached' })
                await page.evaluate(() => { window.__risupostTest.DBState.db.defaultModelBinding = undefined })
                await test('preset').waitFor()
                assert.ok(await test('use-preset').isDisabled())
                await test('preset').selectOption('two')
                await shot('choose-preset')
                await test('use-preset').click()
                await test('default').waitFor()
                assert.match(await test('default').innerText(), /Setup two/)
                await shot('confirmed')
                assert.equal(await page.evaluate(async () => (await window.__risupostTest.golden()).globalApi.flushSaves()), true)
                const defaults = async () => page.evaluate(async () => {
                    const { characters } = await window.__risupostTest.golden()
                    const chat = characters.createBlankChar().chats[0]
                    return [chat.useModelPreset, chat.modelBinding?.main, chat.modelBinding?.sub]
                })
                assert.deepEqual(await defaults(), [true, 'two', 'two'])
                await page.reload({ waitUntil: 'domcontentloaded' })
                await test('default').waitFor()
                assert.deepEqual(await defaults(), [true, 'two', 'two'])
                await test('change-default').click()
                assert.equal(await test('preset').inputValue(), 'two')
                await test('preset').selectOption('one')
                await test('use-preset').click()
                assert.deepEqual(await defaults(), [true, 'one', 'one'])
                console.log(engine, 'new chat defaults survive reload and respect custom slots')
            }
            if (fixture) {
                await test('storage-open').click()
                await test('storage').waitFor()
                await page.waitForTimeout(350)
                await shot('settings')
                await test('restore').click()
                await test('file').setInputFiles({ name: 'web-test.bin', mimeType: 'application/octet-stream', buffer: fixture })
                await test('inspect').click()
                await test('preview').waitFor()
                await shot('preview')
                assert.match(await test('preview').innerText(), /1052/)
                await Promise.all([page.waitForEvent('domcontentloaded'), test('apply').click()])
                await openChat()
                await shot('room')
                if (!prod) {
                    const data = await page.evaluate(async () => {
                        const h = window.__risupostTest
                        const db = h.DBState.db
                        const { globalApi } = await h.golden()
                        const room = db.characters[0].chats[0]
                        const value = await h.pluginStorageStore.getItem('web-test/데이터')
                        const unknown = db.characters[0].chats[1]._placeholder
                        const image = await globalApi.getFileSrc(db.characters[0].image)
                        room.message[555].data = 'edited web 555'
                        room.message.push({ role: 'user', data: 'private-probe 765', chatId: 'new-web' })
                        return [room.message.length, !!unknown, value?.value, image.startsWith('blob:'), await globalApi.flushSaves()]
                    })
                    console.log(engine, 'legacy import, edit, flush', data)
                    assert.deepEqual(data, [1051, true, 8, true, true])
                }
            }
            if (fixture && flag('models') && !prod) {
                // Use the real composer, request adapters and save loop. No
                // external provider receives a request. The HTTPS endpoint uses loopback.
                for (const streaming of [false, true]) {
                    await page.evaluate(({streaming, demo}) => {
                        const db = window.__risupostTest.DBState.db
                        Object.assign(db, { aiModel:'reverse_proxy', forceReplaceUrl:demo + '/v1/chat/completions',
                            proxyRequestModel:'custom', customProxyRequestModel:'gpt-4o-mini', proxyKey:'fake-web-credential',
                            usePlainFetch:false, useStreaming:streaming, autofillRequestUrl:false, requestRetrys:0 })
                    }, { streaming, demo })
                    await page.locator('textarea.text-input-area').first().fill(streaming ? 'Stream question 82' : 'Direct question 81')
                    await page.locator('.button-icon-send').first().click()
                    await page.getByText(streaming ? 'Mock streaming reply 82' : 'Mock direct reply 81', { exact: false }).first().waitFor({timeout:25000})
                    await page.waitForFunction(() => !window.__risupostTest.generating().length)
                    assert.equal(await page.evaluate(async () => (await window.__risupostTest.golden()).globalApi.flushSaves()), true)
                }
                assert.deepEqual(completions, [false, true].map(stream => [stream, true, demo + '/v1/chat/completions']))
                console.log(engine, 'direct + streaming model OK')
                const input = page.locator('textarea.text-input-area').first()
                await input.fill('Draft before offline 913')
                await input.blur()
                await page.waitForTimeout(450)
            }
            if (fixture && flag('restore') && !prod) {
                const settings = () => page.evaluate(async () => {
                    const { stores } = await window.__risupostTest.golden()
                    stores.SettingsMenuIndex.set(30)
                    stores.settingsOpen.set(true)
                })
                const password = 'private-fixture-21'
                await settings()
                await test('password').fill(password)
                await test('repeat').fill(password)
                await test('encrypt').click()
                await test('download').waitFor()
                const exported = await test('download').evaluate(async el => {
                    const bytes = new Uint8Array(await (await fetch(el.href)).arrayBuffer())
                    return Array.from(bytes)
                })
                const bytes = Buffer.from(exported)
                assert.ok(bytes.length > 1000 && !bytes.includes('private-probe') && !bytes.includes('fake-web-credential'))
                await test('restore').click()
                await test('file').setInputFiles({ name:'library.risuweb', mimeType:'application/octet-stream', buffer:bytes })
                await test('password').fill('not-correct')
                await test('inspect').click()
                await test('storage').locator('[role=alert]').first().waitFor()
                await test('password').fill(password)
                await test('inspect').click()
                await test('preview').waitFor()
                await shot('encrypted-preview')
                await Promise.all([page.waitForEvent('domcontentloaded'), test('apply').click()])
                await openChat()
                await settings()
                await test('revert').waitFor()
                await Promise.all([page.waitForEvent('domcontentloaded'), test('revert').click()])
                await openChat()
                console.log(engine, 'encrypted backup UI, wrong password, restore, rollback OK')
            }
            if (!live && flag('tabs')) {
                const waiting = await ctx.newPage()
                await waiting.goto(url, { waitUntil: 'domcontentloaded' })
                await waiting.waitForFunction(() => document.getElementById('startup-progress')?.innerText.includes('다른 탭'), undefined, {timeout:7000})
                assert.equal(await waiting.locator('[data-testid=web-start],.default-chat-screen').count(), 0)
                await waiting.close()
                console.log(engine, 'second tab blocked OK')
            }
            // Playwright WinWebKit's offline emulation blocks even a navigation
            // intercepted by a worker. Cut off the local origin at the socket.
            if (engine === 'webkit') {
                // The live origin cannot be disconnected here. The local
                // smoke test exercises a real socket outage for this engine.
                if (!live) disconnected = true
            } else await ctx.setOffline(true)
            const nav = await page.reload({ waitUntil: 'domcontentloaded' })
            if (engine === 'chromium') assert.equal(nav.fromServiceWorker(), true)
            await page.waitForFunction(() => !document.getElementById('preloading') && document.body.innerText.trim().length > 5)
            await page.waitForTimeout(1200)
            if (fixture) {
                await openChat()
                if (!prod && flag('models')) {
                    await page.getByText('Mock streaming reply 82', { exact:false }).first().waitFor()
                    await page.waitForFunction(() => document.querySelector('textarea.text-input-area')?.value === 'Draft before offline 913')
                }
                else if (!prod) assert.deepEqual(await page.evaluate(() => {
                    const room = window.__risupostTest.DBState.db.characters[0].chats[0]
                    return [room.message[555].data, room.message.length, room.message.at(-1).data]
                }), ['edited web 555',1051,'private-probe 765'])
            }
            if (!fixture) {
                await page.locator('[data-testid=web-status][data-state=ready]').first().waitFor({ state:'attached', timeout: 15000 })
            }
            const cached = await page.evaluate(async () => {
                const names = await caches.keys()
                const requests = await Promise.all(names.map(async n => (await caches.open(n)).keys()))
                return requests.flat().map(r => r.url)
            })
            assert.ok(cached.length >= count[0][1])
            assert.ok(cached.every(address => address.startsWith(url) && !/[?#]|private-probe|fake-web-credential|\/api\//.test(address)))
            await shot('offline')
            console.log(engine, live && engine === 'webkit' ? 'reload' : 'offline',(await page.locator('body').innerText()).slice(0,380))
            assert.equal(await page.locator('[data-testid="first-run-choices"],[data-testid="web-start"]').count(),0)
            assert.deepEqual(errors,[])
            assert.deepEqual(bad,[])
        } catch (error) {
            console.log(engine, await page.locator('.risu-chat[data-chat-index="1049"]').first().evaluate(e => e.querySelector('[data-inlay-id],img[src^="blob:"],.risu-inlay-missing')?.outerHTML?.slice(0,300), null, { timeout:1000 }).catch(() => null))
            console.log(engine,completions,errors.slice(0,15),bad.slice(0,15),(await page.locator('body').innerText({ timeout: 2500 }).catch(() => '')).slice(0,430))
            await shot('error').catch(() => {})
            throw error
        } finally {
            disconnected = false
            await ctx.close()
            await browser.close()
        }
    }
} finally {
    if (model) { model.closeAllConnections(); model.close() }
    if (!live) { server.closeAllConnections(); server.close() }
}
