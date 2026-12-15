// Two isolated profiles and two real loopback servers. Requires a build
// with VITE_RISUPOST_TEST_HOOKS=1. No installed app, user data or model.
import { createHash, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { args, packr, RISUSAVE_MAGIC, startServer, shellLogin, writeDb, startBrowser, connect, shellInjection, rmrf, sleep } from './bench-lib.mjs'

const { opt } = args()
const port = Number(opt('port', 7240)), appRoot = path.resolve(opt('app', '.')), shots = opt('shots', '')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'risupost-transfer-'))
const password = randomUUID()
const devices = [], errors = []
const trace = process.argv.includes('--trace')
const begun = Date.now()
const db = 'globalThis.__risupostTest.DBState.db'
const chat = db + '.characters.find(c => c.chaId === "char-transfer").chats[0]'
const rest = 'document.querySelector("[data-testid=screen-resting]")'
const attachment = 'document.querySelector("[data-testid=draft-attachment] img")'
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const draft = 'document.querySelector(".text-input-area")'
const seed = {
    characters: [{
        chaId: 'char-transfer', name: '은서', type: 'character', image: '', firstMessage: '안녕', desc: 'gardener',
        personality: '', scenario: '', alternateGreetings: [], tags: [], chatPage: 0, chatFolders: [],
        emotionImages: [], additionalAssets: [], globalLore: [], customscript: [], triggerscript: [],
        chats: [{ id: 'room-transfer', name: '온실에서', fmIndex: -1, note: '', localLore: [],
            message: [{ role: 'user', data: '비 내리는 오후', chatId: randomUUID() }], lastDate: 1800000000000 }],
        lastInteraction: 1800000000000,
    }],
    modules: [], enabledModules: [], botPresets: [], botPresetsId: 0, personas: [], pluginCustomStorage: {},
    language: 'ko', didFirstSetup: true, usePlainFetch: true, zoomsize: 100, aiModel: 'echo_model', subModel: 'echo_model',
}

async function create(name, port) {
    const server = await startServer({ port, data: path.join(temp, name), appRoot, extraEnv: { POCKETRISU_DEVICE_NAME: name } })
    const d = { name, port, url: 'http://127.0.0.1:' + port, server }
    devices.push(d)
    d.api = async (route, body) => {
        const response = await fetch(d.url + route, { method: body ? 'POST' : 'GET',
            headers: { 'content-type': 'application/json', ...(d.jwt ? { 'risu-auth': d.jwt } : {}) }, body: JSON.stringify(body) })
        assert.equal(response.ok, true, name + ' ' + route + ' ' + response.status)
        return response.json()
    }
    await d.api('/api/set_password', { password: createHash('sha256').update(password).digest('hex') })
    d.jwt = await shellLogin(port, server.shellToken)
    d.status = () => d.api('/api/sync/status')
    return d
}

async function ready(d, expr, ms = 25_000) {
    const start = Date.now()
    do {
        if (await d.page.evaluate(expr, 4000).catch(() => false)) return
        await sleep(80)
    } while (Date.now() - start < ms)
    throw Error(d.name + ' timed out on ' + expr + '\n' + await d.page.evaluate('document.body.innerText.slice(-540)'))
}

async function boot(d, width) {
    d.browser = await startBrowser({ cdpPort: d.port + 1, profile: path.join(temp, 'profile-' + d.name) })
    const page = d.page = await connect((await d.browser.pageTarget()).webSocketDebuggerUrl)
    if (trace) {
        // Trace transitions only. Never log credentials, request bodies or chat content.
        const print = (...args) => console.log(Date.now() - begun, d.name, ...args)
        const pathOnly = url => new URL(url).pathname
        await page.send('Network.enable')
        page.on('Network.requestWillBeSent', ({ request: r }) => {
            const route = pathOnly(r.url)
            if (route === '/api/sync/presence') {
                const status = JSON.parse(r.postData ?? '{}')
                print('>', 'presence', status.screen, status.flushed, status.resume)
            } else if (/^\/api\/(session|patch|write|sync\/pause|sync\/release|db(\/|$))/.test(route)) print('>', r.method, route)
        })
        page.on('Network.responseReceived', async ({ response: r }) => {
            const route = pathOnly(r.url)
            if (r.status >= 400 || route === '/api/sync/status' || route === '/api/session' || route === '/api/patch') {
                const s = await d.status().catch(() => null)
                if (s) print('<', route, r.status, s.screen, s.canSync, s.dataEpoch, s.devicesEpoch, s.syncing, s.peers.map(p=>p.state))
            }
        })
        page.on('Page.frameNavigated', ({frame})=>{ if (!frame.parentId) print('New page') })
    }
    await page.send('Runtime.enable')
    page.on('Runtime.exceptionThrown', ({exceptionDetails:e}) => errors.push(e.exception?.description ?? e.text))
    page.on('Page.javascriptDialogOpening', ({type}) => {
        if (type !== 'beforeunload') errors.push('Unexpected dialog: ' + type)
        page.send('Page.handleJavaScriptDialog', { accept: type === 'beforeunload' }).catch(() => {})
    })
    await page.send('Page.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: shellInjection(d.server.shellToken) +
        (opt('ui','new') === 'classic' ? ';localStorage.setItem("risupost-ui-mode","classic")' : '') })
    await page.send('Emulation.setDeviceMetricsOverride', {width,height:840,deviceScaleFactor:1,mobile:width<500})
    await page.send('Page.navigate', { url: d.url + '/' })
    await ready(d, '!!globalThis.__risupostTest && document.body.innerText.includes("은서")')
    // Both native boots can normalize their own copy. Let the automatic
    // post-sync reload finish before opening a conversation.
    await ready(d,'!!globalThis.__risupostTest && (document.body.innerText.includes("이 기기를 활성화") || document.body.innerText.includes("Set this device as active"))')
    await sleep(900)
}

async function click(d, ref) {
    await ready(d, '!!(' + ref + ')')
    const point = '(() => {const e=' + ref + '; if (!e || e.disabled) return null; e.scrollIntoView({block:"nearest",behavior:"instant"});const r=e.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2; return e.contains(document.elementFromPoint(x,y)) ? {x,y} : null})()'
    await ready(d, '!!' + point)
    // Wait for open/close transitions to settle before sending a real pointer.
    await sleep(240)
    await ready(d, '!!' + point)
    const { x, y } = await d.page.evaluate(point)
    await d.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    for (const type of ['mousePressed','mouseReleased']) await d.page.send('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, x, y })
}
async function handOffDraft(source, target, text, existing) {
    const incoming = 'document.querySelector("[data-testid=incoming-draft]")'
    const menu = 'document.querySelector(".plugin-compat-items-stretch button[aria-label=menu]")'
    await source.page.evaluate('(() => { const e=' + draft + ';e.value=' + JSON.stringify(text) + ';e.dispatchEvent(new Event("input",{bubbles:true})) })()')
    await click(source, menu)
    await click(source, '[...document.querySelectorAll("[role=menuitem]")].find(e=>/초안과 함께 넘기기|Hand off with draft/.test(e.innerText))')
    await ready(source, 'document.body.innerText.includes("10분") || document.body.innerText.includes("10 minutes")')
    await snapshot(source,'choose-recipient')
    await click(source, '[...document.querySelectorAll("button")].find(e=>e.innerText.includes(' + JSON.stringify(target.name + ' ·') + '))')
    await ready(source, '!!' + rest + ' && /전송을 준비했습니다|Draft offered/.test(' + rest + '.innerText)')
    assert.equal(JSON.stringify(await source.status()).includes(text), false)
    await click(target, rest + '.querySelector("button")')
    await ready(target, '!!' + incoming + ' && !' + rest + ' && ' + draft + '.value === ' + JSON.stringify(existing))
    assert.equal(await target.page.evaluate(incoming + '.innerText.includes(' + JSON.stringify(text) + ')'), false)
    await click(target, incoming + '.querySelector("button")')
    await ready(target, incoming + '.innerText.includes(' + JSON.stringify(text) + ')')
    await snapshot(target,'draft-preview')
    await click(target, incoming + '.querySelector("button")')
    await ready(target, '!' + incoming + ' && ' + draft + '.value === ' + JSON.stringify([existing,text].filter(Boolean).join('\n')))
    assert.equal(await target.page.evaluate(chat + '.message.length'), 1)
    assert.equal(JSON.stringify(await target.status()).includes(text), false)
    console.log(source.name + ' → ' + target.name + ' opted-in draft preview, append and dismissal OK')
}

async function snapshot(d, tag) {
    if (!shots || !d.page) return
    fs.mkdirSync(shots, { recursive: true })
    const { data } = await d.page.send('Page.captureScreenshot', {format:'png'})
    fs.writeFileSync(path.join(shots, d.name + '-' + tag + '.png'), Buffer.from(data,'base64'))
}

try {
    const home = await create('Desktop', port)
    const phone = await create('Phone', port + 2)
    for (const d of devices) await writeDb(d.port, d.jwt, Buffer.concat([RISUSAVE_MAGIC, packr().pack(seed)]))
    await phone.api('/api/sync/peers', { url: home.url, password, firstSync: 'adopt-remote' })
    await Promise.all([boot(home,1280),boot(phone,390)])
    await ready(phone,'!!globalThis.__risupostTest && document.readyState === "complete"')
    if (trace) console.log(Date.now() - begun, 'Phone open conversation')
    await phone.page.evaluate('__risupostTest.golden().then(({characters}) => characters.changeChar(0))')
    await ready(phone, '!!' + draft + ' && document.body.innerText.includes("비 내리는 오후")')
    await sleep(450)
    await phone.page.evaluate(`(() => {
        const data = new DataTransfer()
        const bytes = Uint8Array.from(atob('${pixel}'), c => c.charCodeAt(0))
        data.items.add(new File([bytes],'tiny.png',{ type: 'image/png' }))
        ${draft}.dispatchEvent(new ClipboardEvent('paste',{ bubbles:true, cancelable:true, clipboardData:data }))
    })()`)
    await ready(phone, '!!' + attachment + '?.naturalWidth')
    // Mutate real tracked fields, then yield *before* the normal debounce.
    await phone.page.evaluate('(() => {const e=' + draft + ';e.value="나만 보는 초안";e.dispatchEvent(new Event("input",{bubbles:true}));' + chat + '.note="전화기에서 저장";})()')
    const started = Date.now()
    await click(phone, 'document.querySelector(".plugin-compat-items-stretch button[aria-label=menu]")')
    await click(phone, '[...document.querySelectorAll("[role=menuitem]")].find(e=>/다른 기기로 넘기기|Hand off to another device/.test(e.innerText))')
    await ready(phone, '!!' + rest)
    await ready(home, '!!document.querySelector("[data-testid=continue-elsewhere]")')
    console.log('Saved then offered destination at ' + (Date.now()-started) + ' ms')
    await snapshot(phone,'rest')
    await snapshot(home,'resume')
    await click(home, 'document.querySelector("[data-testid=continue-elsewhere]")')
    await ready(home, '!!' + draft + ' && !' + rest + ' && ' + chat + '.note === "전화기에서 저장"')
    assert.equal(await home.page.evaluate(draft + '.value'), '')
    assert.equal(await home.page.evaluate('!!' + attachment), false)
    console.log('Desktop opened the right chat without receiving the local text or attachment draft')
    await home.page.evaluate('__risupostTest.contextMenuTest().then(({generation})=>generation.startGeneration("room-transfer","paused-reply"))')
    await sleep(350)
    const back = Date.now()
    await click(phone, rest + '.querySelector("button")')
    await ready(phone,'document.body.innerText.includes("최근 대화를 가져오는 중") || document.body.innerText.includes("Getting the latest")')
    await sleep(600)
    assert.equal((await phone.status()).handoffReady, false)
    assert.equal(await home.page.evaluate('!!' + rest), false)
    await snapshot(phone,'waiting')
    await home.page.evaluate('__risupostTest.contextMenuTest().then(({generation})=>{' + chat + '.note="완료한 답변";generation.endGeneration("room-transfer")})')
    await ready(home, '!!' + rest)
    await ready(phone, '!!' + draft + ' && !' + rest + ' && ' + chat + '.note === "완료한 답변" && ' + draft + '.value === "나만 보는 초안"')
    await ready(phone, '!!' + attachment + '?.naturalWidth')
    assert.equal(await phone.page.evaluate('document.querySelectorAll("[data-testid=draft-attachment] img").length'), 1)
    console.log('Phone resumed after generation at ' + (Date.now()-back) + ' ms with its own draft and attachment')
    if (process.argv.includes('--draft')) {
        await handOffDraft(phone, home, '휴대폰에서 보내는 편지', '')
        assert.equal(await home.page.evaluate('!!' + attachment), false)
        await handOffDraft(home, phone, 'PC에서 추가한 문장', '휴대폰에서 보내는 편지')
        await ready(phone, '!!' + attachment + '?.naturalWidth')
        assert.equal(await phone.page.evaluate('document.querySelectorAll("[data-testid=draft-attachment] img").length'), 1)
    }
    if (process.argv.includes('--inactive')) {
        await ready(home, '!!' + rest)
        const recipient = await phone.status()
        await click(home, rest + '.querySelector("button:last-child")')
        const banner = 'document.querySelector("[data-testid=inactive-banner]")'
        await ready(home, '!!' + banner + ' && !' + rest)
        await home.page.evaluate(chat + '.note="임시 편집 내용"')
        await snapshot(home, 'inactive')
        await sleep(1200)
        assert.equal(await home.page.evaluate('sessionStorage.getItem("risu-screen-resting")'), '1')
        assert.notEqual(await phone.page.evaluate(chat + '.note'), '임시 편집 내용')
        assert.deepEqual((await phone.status()).activeDevice, recipient.activeDevice)
        await phone.page.evaluate('__risupostTest.golden().then(({stores})=>{stores.SettingsMenuIndex.set(30);stores.settingsOpen.set(true)})')
        const pair = 'document.querySelector("[data-connection=pair]")'
        const shared = 'document.querySelector("[data-connection=phone]")'
        await ready(phone, pair + '?.getAttribute("aria-pressed")==="true" && !!document.querySelector(".connections [data-device-role=active]")')
        await snapshot(phone, 'active')
        await click(phone, shared)
        await ready(phone, shared + '?.getAttribute("aria-pressed")==="true" && !!document.querySelector("#phone-host")')
        await phone.page.evaluate('(() => {const e=document.querySelector("#phone-host");e.value="100.64.11.22";e.dispatchEvent(new Event("input",{bubbles:true}))})()')
        await ready(phone, 'document.querySelector(".connect a").href === "https://100.64.11.22:6137/"')
        await snapshot(phone, 'connect')
        await click(phone, pair)
        assert.ok(!(await phone.status()).paused)
        await home.api('/api/sync/pause', {paused:true})
        const changed = await home.api('/api/sync/pause',{paused:false, activate:'other-tab', awaitSync:true, keepPaused:true})
        assert.ok(changed.paused)
        assert.equal(changed.activeDevice.from, undefined)
        const here = await home.status()
        assert.equal(here.activeScreen, 'other-tab')
        assert.ok(here.paused)
        console.log('Inactive browsing, isolated edits, active badge, connection selector, address and pause preservation OK')
    }
    assert.deepEqual(errors, [])
} catch (error) {
    console.error(error, errors)
    for (const d of devices) {
        const s = await d.status?.().catch(()=>null)
        if (s) console.error(d.name, s.screen, s.canSync, s.handoffReady, s.activeDevice, s.peers.map(p=>p.state), s.questions.length)
        await snapshot(d,'failure').catch(()=>{})
    }
    process.exitCode = 1
} finally {
    for (const d of devices) d.page?.close()
    await Promise.all(devices.map(d=>d.browser?.close()))
    await Promise.all(devices.map(d=>d.server.stop()))
    rmrf(temp)
    process.exit(process.exitCode ?? 0)
}
