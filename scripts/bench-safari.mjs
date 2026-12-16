// iPhone simulator (or a disposable Playwright browser for local checks).
// Read from the test build only. An in-memory test page records outcomes
// on loopback. Neither this probe nor a test hook enters the public build.
// Only --meaning (or RISUPOST_TEST_MEANING=true) downloads the fixed q8
// model, about 135 MB. No chat contents or keys go to an AI provider.
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import path from 'node:path'
import assert from 'node:assert/strict'

const execute = promisify(execFile)

async function probe(meaningWorker) {
    const send = window.fetch.bind(window)
    const mark = text => send('/signal', { method: 'POST', body: text }).then(r => { if (!r.ok) throw Error('Signal rejected') })
    const wait = async (predicate, stage, ms = 90000) => {
        const until = Date.now() + ms
        while (!predicate()) {
            if (Date.now() >= until) throw Error('Timed out at ' + stage + ' ' + document.body?.innerText.slice(0, 100))
            await new Promise(r => setTimeout(r, 125))
        }
    }
    const find = s => document.querySelector(s)
    async function meaning(offline) {
        if (!meaningWorker) return
        // Match the cold-start window in scheduleMeaning. Don't race the
        // new page's model allocation with the previous document's teardown.
        await wait(() => performance.now() >= 4000, 'initial model delay')
        await mark(offline ? 'model reopen' : 'model install')
        const worker = new Worker(new URL(meaningWorker, location.href), { type: 'module' })
        let seq = 0
        const run = job => new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('Model timeout ' + job.type)), 180000)
            worker.onerror = () => { clearTimeout(timer); reject(Error('Model worker did not load')) }
            worker.onmessage = ({ data }) => {
                if (data.seq !== seq || 'progress' in data) return
                clearTimeout(timer)
                if (data.error) reject(Error('Model ' + job.type + ' ' + data.error))
                else resolve(data.reply)
            }
            worker.postMessage({ seq: ++seq, job })
        })
        try {
            const opened = await run({ type: 'open', room: 'safari-fixture', install: !offline })
            const texts = ['새벽에 기차로 도착했다.', '바다에는 섬이 있었다.', '돌아온 시각은 아침 여덟 시였다.',
                '선물 받은 보석은 어머니의 서랍에 보관했어.', '사과를 나눠 먹었다.', '우산이 파랗게 빛났다.']
            const key = i => 't' + String(i).padStart(16, '0')
            if (opened.count !== (offline ? texts.length : 0)) throw Error('Unexpected index size')
            if (!offline) await run({ type: 'add', batch: texts.map((text, i) =>
                ({ text, key: key(i), stamp: String(i).padStart(16, '1') })) })
            const result = await run({ type: 'query', text: '선물로 받은 보석은 어디에 보관했지?' })
            if (result.count !== texts.length || result.hits[0]?.key !== key(3)) throw Error('Incorrect top match')
            await mark(offline ? 'model recovered' : 'model ready')
        } finally {
            worker.terminate()
        }
    }
    try {
        const offline = location.search === '?offline'
        await mark((offline ? 'reopen' : 'start') + ' ' + navigator.userAgent)
        if (!isSecureContext || !navigator.serviceWorker) throw Error('Secure context and service worker required')
        await wait(() => window.__risupostTest && find('[data-testid="web-start"],.nu-continue,.default-chat-screen'), 'initial render')
        const test = window.__risupostTest
        const { characters, globalApi } = await test.golden()
        const db = test.DBState.db
        const label = 'Safari test 620'
        if (!offline) {
            await wait(() => !!find('[data-testid="web-start"]'), 'first run')
            await mark('welcome')
            find('[data-testid="web-start"]').click()
            await wait(() => navigator.serviceWorker.controller && find('[data-testid="web-status"][data-state=ready]'), 'worker', 110000)
            const char = characters.createBlankChar()
            char.name = 'RisuPost Safari'
            char.firstMessage = 'Hello'
            char.lastInteraction = Date.now()
            char.chats[0].lastDate = Date.now()
            char.chats[0].message = Array.from({ length: 620 }, (_, i) => ({
                chatId: 'm' + i, role: i % 2 ? 'char' : 'user', data: 'Safari test ' + (i + 1), time: Date.now() + i
            }))
            db.characters.push(char)
            globalApi.checkCharOrder()
            if (!await globalApi.flushSaves()) throw Error('Initial save failed')
            await mark('saved')
        }
        if (db.characters.length !== 1 || db.characters[0].name !== 'RisuPost Safari') throw Error('Character index missing')
        if (!find('.default-chat-screen')) {
            await wait(() => !!find('.nu-continue button'), 'home')
            find('.nu-continue button').click()
        }
        await wait(() => !!find('textarea.text-input-area') && document.body.innerText.includes(label), 'chat hydration')
        const messages = db.characters[0].chats[0].message
        if (messages.length !== 620 || messages[619].data !== label) throw Error('Chat count or tail changed')
        await meaning(offline)
        if (offline) {
            if (!navigator.serviceWorker.controller || messages[222].data !== 'edited on iPhone') throw Error('Missing worker or middle edit')
            const input = find('textarea.text-input-area').getBoundingClientRect()
            if (input.top < 0 || input.bottom > innerHeight + 2) throw Error('Composer outside viewport')
            await mark('passed')
        } else {
            messages[222].data = 'edited on iPhone'
            if (!await globalApi.flushSaves()) throw Error('Edit failed')
            await mark('disconnect')
            location.assign('?offline')
        }
    } catch (e) { await mark('error ' + String(e).slice(0, 260)) }
}

const base = '/RisuPost/app/'
const out = path.resolve('dist-web-test')
const data = await readFile(path.join(out, 'index.html'), 'utf8')
const sha = text => createHash('sha256').update(text).digest('hex')
const originalWorker = await readFile(path.join(out, 'app-worker.js'), 'utf8')
const includeModel = process.env.RISUPOST_TEST_MEANING === 'true' || process.argv.includes('--meaning')
const meaningWorker = includeModel ? originalWorker.match(/assets\/worker-[\w-]+\.js/)?.[0] : null
if (includeModel) {
    assert.ok(meaningWorker)
    assert.match(await readFile(path.join(out, meaningWorker), 'utf8'), /Xenova\/multilingual-e5-small/)
}
const html = data.replace('<head>', () => '<head><script>(' + probe.toString() + ')(' + JSON.stringify(meaningWorker) + ')</script>')
const worker = originalWorker.replace(sha(data), sha(html))
assert.notEqual(worker, originalWorker)
const list = JSON.parse(/files = (\{.*?\}), core = /.exec(worker)[1])
const files = new Map(Object.keys(list).map(k => [new URL(k, 'http://127.0.0.1' + base).pathname, k]))
const types = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', webp:'image/webp',
    png:'image/png', svg:'image/svg+xml', woff2:'font/woff2', avif:'image/avif', wasm:'application/wasm' }
const signals = []
let disconnected = false, requests = 0, blocked = 0, browser
const simulator = process.argv[2]
const local = simulator === '--webkit' || simulator === '--chrome'
if (!local) assert.match(simulator ?? '', /^[a-f0-9-]{36}$/i)
const capture = async name => {
    if (local) return
    // The simulator can take tens of seconds to encode a screenshot on
    // a cold CI host. Keep serving the app and don't reject a valid signal
    // when capturing the optional diagnostic image takes too long.
    try {
        await mkdir('ios/out/safari', { recursive: true })
        await execute('xcrun', ['simctl','io', simulator,'screenshot','ios/out/safari/' + name + '.png'], { timeout: 45000 })
    } catch (error) {
        console.warn('Could not capture ' + name, error.message)
    }
}
let finish
const result = new Promise(resolve => { finish = resolve })
const server = createServer(async (req, res) => {
    try {
        if (req.method === 'POST' && req.url === '/signal') {
            let value = ''
            for await (const bytes of req) value += bytes
            if (value.length > 640) throw Error()
            signals.push(value)
            console.log('Safari', value, { requests, blocked })
            if (value === 'welcome' || value === 'passed' || value === 'disconnect') await capture(value)
            if (value === 'disconnect') disconnected = true
            res.writeHead(204).end()
            if (value.startsWith('error') || value === 'passed') finish(value)
            return
        }
        if (disconnected) {
            blocked++
            console.log('Not served after disconnect', req.url.slice(0, 120))
            return req.socket.destroy()
        }
        const resource = new URL(req.url, 'http://127.0.0.1').pathname
        const name = resource === base ? 'index.html' : resource === base + 'app-worker.js' ? 'app-worker.js' : files.get(resource)
        if (!name || req.method !== 'GET') return res.writeHead(404).end()
        const buf = name === 'index.html' ? html : name === 'app-worker.js' ? worker : await readFile(path.join(out, name))
        requests++
        res.writeHead(200, { 'content-type': (types[name.split('.').at(-1)] ?? 'application/octet-stream') + (name.endsWith('.html') ? '; charset=UTF-8' : ''),
            'cache-control': 'no-store' }).end(buf)
    } catch (e) { console.log(String(e)); res.writeHead(500).end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const url = 'http://127.0.0.1:' + server.address().port + base
const timeout = setTimeout(() => finish('timeout'), local ? 220000 : 480000)
try {
    if (!local) {
        await execute('xcrun', ['simctl','openurl',simulator,url], { timeout:90000 })
    } else {
        const { webkit, chromium } = createRequire(import.meta.url)(process.env.RP_PW ?? 'playwright')
        browser = simulator === '--webkit' ? await webkit.launch() : await chromium.launch({ channel:'chrome' })
        const page = await browser.newPage({ isMobile:true, viewport:{width:390,height:844} })
        page.on('pageerror', e => console.error(e.message))
        page.on('crash', () => finish('browser crashed'))
        page.on('dialog', d => d.accept())
        await page.goto(url, { waitUntil:'commit' })
    }
    const last = await result
    if (last !== 'passed') await capture('failure')
    assert.equal(last, 'passed')
    assert.ok(disconnected && signals.includes('saved') && signals.some(s => s.startsWith('reopen ')))
    if (includeModel) assert.ok(signals.includes('model ready') && signals.includes('model recovered'))
    console.log('Offline navigation, 620 messages, middle edit and composer passed')
} finally {
    clearTimeout(timeout)
    await browser?.close()
    server.closeAllConnections()
    server.close()
}
