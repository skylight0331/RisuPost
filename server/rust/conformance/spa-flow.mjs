#!/usr/bin/env node
// Headless end-to-end flow against one server: first run (password) →
// "새로 시작" → create a character → open its chat → send a user message →
// reload → the message is still there. Outbound model/proxy calls are
// blocked in the browser (CDP Fetch), so no AI request ever leaves.
//
//   node server/rust/conformance/spa-flow.mjs --server rust|node [--tmp <dir>]
//        [--port 6211] [--cdp-port 6219] [--shots <dir>] [--keep-data <dir>]
//        [--data <existing data folder>]   (reuse a folder, e.g. one Node wrote)

import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
const KIND = opt('server', 'rust')
const PORT = Number(opt('port', KIND === 'rust' ? '6211' : '6210'))
const CDP = Number(opt('cdp-port', '6219'))
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-spa-flow')))
const SHOTS = opt('shots', '')
const DATA = opt('data', '')
const STEPS = (opt('steps', 'boot,start,create,chat,send,reload,restart')).split(',')
const PASSWORD = opt('password', crypto.randomBytes(9).toString('base64url'))
const MESSAGE = opt('message', `flow-${crypto.randomBytes(4).toString('hex')} 안녕하세요`)
const exe = process.platform === 'win32' ? '.exe' : ''
const RUST_BIN = path.resolve(opt('rust-bin', path.join(HERE, '../target/release/risupost-server' + exe)))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const BROWSERS = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']

let shotN = 0
async function main() {
    const root = path.join(TMP, `${KIND}-${Date.now()}`)
    const data = DATA ? path.resolve(DATA) : path.join(root, 'data')
    fs.mkdirSync(data, { recursive: true })
    const env = {
        ...process.env, PORT: String(PORT), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO,
        RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true', RISUPOST_DEFAULT_DATA_DIR: data,
        RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: String(864e5),
    }
    const srv = KIND === 'rust'
        ? spawn(RUST_BIN, [], { cwd: data, env, stdio: ['pipe', 'pipe', 'pipe'] })
        : spawn(process.execPath, [path.join(REPO, 'src-tauri/sidecar/server-main.cjs')], { cwd: data, env, stdio: ['pipe', 'pipe', 'pipe'] })
    let srvLog = ''
    srv.stdout.on('data', (c) => { srvLog += c }); srv.stderr.on('data', (c) => { srvLog += c })
    for (let i = 0; i < 300; i++) { try { await fetch(`http://127.0.0.1:${PORT}/api/test_auth`); break } catch { await sleep(50) } }
    const prof = path.join(root, 'profile')
    const br = spawn(BROWSERS.find((p) => fs.existsSync(p)), ['--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`,
        '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' })
    let target
    for (let i = 0; i < 100 && !target; i++) {
        try { target = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((t) => t.type === 'page') } catch { await sleep(100) }
    }
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((r) => { ws.onopen = r })
    let id = 0
    const pending = new Map()
    const api = []
    const blocked = []
    const consoleLines = []
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
    ws.onmessage = (m) => {
        const d = JSON.parse(m.data)
        if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? { error: d.error }); pending.delete(d.id); return }
        if (d.method === 'Fetch.requestPaused') {
            const u = d.params.request.url
            const local = u.startsWith(`http://127.0.0.1:${PORT}/`)
            const outbound = !local || /\/(proxy2?|hub-proxy|proxy-stream-jobs)(\/|\?|$)/.test(u) || (/\/api\/model-jobs$/.test(new URL(u).pathname) && d.params.request.method === 'POST')
            if (outbound) { blocked.push(`${d.params.request.method} ${u.slice(0, 120)}`); send('Fetch.failRequest', { requestId: d.params.requestId, errorReason: 'BlockedByClient' }) }
            else send('Fetch.continueRequest', { requestId: d.params.requestId })
        }
        if (d.method === 'Network.responseReceived' && d.params.response.url.includes(`127.0.0.1:${PORT}/api/`)) {
            api.push(`${d.params.response.status} ${d.params.response.url.replace(`http://127.0.0.1:${PORT}`, '')}`)
        }
        if (d.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true })
        if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleLines.push(d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200))
        if (d.method === 'Runtime.exceptionThrown') consoleLines.push(`exception: ${d.params.exceptionDetails.exception?.description?.slice(0, 200)}`)
    }
    const evaluate = async (expr) => (await Promise.race([
        send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true }),
        sleep(20000).then(() => ({ result: { value: '<evaluate timeout>' } })),
    ]))?.result?.value
    const text = () => evaluate('document.body.innerText')
    const shot = async (name) => {
        if (!SHOTS) return
        fs.mkdirSync(SHOTS, { recursive: true })
        const r = await send('Page.captureScreenshot', { format: 'png' })
        fs.writeFileSync(path.join(SHOTS, `${KIND}-${String(++shotN).padStart(2, '0')}-${name}.png`), Buffer.from(r.data, 'base64'))
    }
    // Click the innermost visible element whose text matches.
    const clickText = (re) => evaluate(`(() => { const re = new RegExp(${JSON.stringify(re)});
        const els = [...document.querySelectorAll('button, a, [role=button], div, span, p, h1, h2, h3, li')].filter((e) => e.offsetParent && re.test((e.innerText || '').trim()));
        const leaf = els.filter((e) => !els.some((o) => o !== e && e.contains(o)));
        const el = leaf[0]; if (!el) return false;
        const btn = el.closest('button, a, [role=button]') || el; btn.scrollIntoView(); btn.click(); return (btn.innerText || '').trim().slice(0, 60) })()`)
    const typeInto = (selector, value) => evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.offsetParent).pop(); if (!el) return false;
        el.focus(); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
    const waitFor = async (re, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (new RegExp(re).test(await text() || '')) return true; await sleep(250) } return false }

    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
    await send('Network.enable'); await send('Runtime.enable'); await send('Page.enable')
    const result = { server: KIND, steps: {} }
    const step = async (name, fn) => {
        if (!STEPS.includes(name)) return
        try { result.steps[name] = await fn() } catch (e) { result.steps[name] = `error: ${e.message}` }
        await shot(name)
        console.log(`[spa-flow] ${name}: ${JSON.stringify(result.steps[name])}`)
    }

    await step('boot', async () => {
        await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` })
        await sleep(6000)
        let t = await text()
        if (/Set your password|비밀번호/.test(t)) {
            await typeInto('input', PASSWORD)
            await clickText('^(Confirm|확인)$')
            await sleep(6000)
            t = await text()
        } else if (/password|비밀번호/i.test(t)) {
            await typeInto('input[type=password], input', PASSWORD)
            await clickText('^(Login|로그인|Confirm|확인)$')
            await sleep(6000)
            t = await text()
        }
        return t.split('\n').filter(Boolean).slice(0, 3).join(' | ')
    })
    await step('start', async () => {
        const c = await clickText('^새로 시작$')
        await sleep(2500)
        return c
    })
    await step('create', async () => {
        const a = await clickText('^새 캐릭터 만들기/가져오기$')
        await sleep(1500)
        const b = await clickText('^(새 캐릭터 생성|새 캐릭터 만들기|Create New Character)$')
        await sleep(3000)
        return { a, b }
    })
    await step('chat', async () => {
        return await evaluate(`[...document.querySelectorAll('textarea, input, [contenteditable=true]')].filter((e) => e.offsetParent)
            .map((e) => e.tagName + ':' + (e.getAttribute('placeholder') || ''))`)
    })
    await step('send', async () => {
        const typed = await typeInto('textarea', MESSAGE)
        await sleep(300)
        const clicked = await evaluate(`(() => { const ta = [...document.querySelectorAll('textarea')].filter((e) => e.offsetParent).pop(); if (!ta) return false;
            const r = ta.getBoundingClientRect(); const cy = (r.top + r.bottom) / 2;
            const btns = [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => [b, b.getBoundingClientRect()])
                .filter(([, br]) => Math.abs((br.top + br.bottom) / 2 - cy) < 40 && br.left > r.right - 10).sort((x, y) => y[1].left - x[1].left);
            if (!btns.length) return false; btns[0][0].click(); return true })()`)
        await sleep(9000) // client save + server 5 s debounce
        return { typed, clicked, visible: (await text()).includes(MESSAGE) }
    })
    await step('reload', async () => {
        await clickText('^확인$')
        await sleep(500)
        await send('Page.reload', {})
        await sleep(8000)
        const opened = await clickText('^(Unnamed|이름 없음)$')
        await sleep(4000)
        const found = (await text()).includes(MESSAGE)
        return { opened, found }
    })
    // Opened on a folder another server wrote (--data): the message must be there.
    await step('check', async () => {
        const opened = await clickText('^(Unnamed|이름 없음)$')
        await sleep(4000)
        return { opened, found: (await text()).includes(MESSAGE) }
    })
    // Restart the server process on the same data folder, then reload.
    let srvRef = srv
    await step('restart', async () => {
        srvRef.stdin.end()
        await Promise.race([new Promise((r) => srvRef.once('exit', r)), sleep(20000)])
        srvRef = KIND === 'rust'
            ? spawn(RUST_BIN, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
            : spawn(process.execPath, [path.join(REPO, 'src-tauri/sidecar/server-main.cjs')], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
        for (let i = 0; i < 300; i++) { try { await fetch(`http://127.0.0.1:${PORT}/api/test_auth`); break } catch { await sleep(50) } }
        await send('Page.reload', {})
        await sleep(8000)
        let t = await text()
        if (/password|비밀번호/i.test(t) && !t.includes(MESSAGE)) {
            await typeInto('input', PASSWORD)
            await clickText('^(Login|로그인|Confirm|확인)$')
            await sleep(6000)
            t = await text()
        }
        const opened = await clickText('^(Unnamed|이름 없음)$')
        await sleep(4000)
        return { opened, found: (await text()).includes(MESSAGE) }
    })
    // Optional (--steps ...,bell,bundled): the notification bell is on screen;
    // a bundled plugin (build with RISUPOST_BUNDLE_YUMI=1) was installed on new
    // data and shows the "bundled" badge in Settings > Plugins.
    await step('bell', async () => evaluate(`[...document.querySelectorAll('[data-notification-bell]')]
        .map((e) => ({ visible: !!e.offsetParent, label: e.getAttribute('aria-label') }))`))
    await step('bundled', async () => {
        await sleep(6000) // installed 3 s after the first screen
        const before = (await text()).split('\n').filter(Boolean).slice(0, 8).join(' | ')
        // Classic sidebar: the settings icon sits in the hamburger menu (no text).
        const s = await clickText('^(설정|Settings)$') || await evaluate(`(async () => {
            const gear = () => [...document.querySelectorAll('button')].find((b) => b.offsetParent && b.querySelector('svg.lucide-settings'));
            if (!gear()) document.querySelector('.rs-sidebar > button')?.click();
            await new Promise((r) => setTimeout(r, 800));
            const g = gear(); if (!g) return false; g.click(); return 'gear' })()`)
        await sleep(1500)
        const p = await clickText('^(플러그인|Plugin|Plugins)$')
        await sleep(2500)
        const t = await text()
        const badge = await evaluate(`[...document.querySelectorAll('span')].filter((e) => e.offsetParent && /^(기본 탑재|Bundled)$/.test(e.innerText.trim()))
            .map((e) => (e.parentElement?.innerText || '').replace(/\\s+/g, ' ').slice(0, 120))`)
        return { before, settings: s, plugins: p, badge, providerManager: /provider-manager|Provider Manager/i.test(t) }
    })
    // Server-side truth: the message in the stored chat bodies.
    const token = (await (await fetch(`http://127.0.0.1:${PORT}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: crypto.createHash('sha256').update(PASSWORD).digest('hex') }) })).json()).token
    result.loginOk = !!token
    result.blockedOutbound = blocked.length
    result.blockedSample = [...new Set(blocked)].slice(0, 10)
    result.apiErrors = api.filter((l) => !/^2|^304/.test(l))
    result.consoleErrors = consoleLines.slice(0, 10)
    console.log(JSON.stringify(result, null, 2))
    ws.close(); br.kill()
    srvRef.stdin.end()
    await Promise.race([new Promise((r) => srvRef.once('exit', r)), sleep(15000)])
    if (srvRef.exitCode === null) srvRef.kill()
    await sleep(500)
    const keep = opt('keep-data', '')
    if (keep) { fs.mkdirSync(path.dirname(path.resolve(keep)), { recursive: true }); fs.cpSync(data, path.resolve(keep), { recursive: true }) }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
