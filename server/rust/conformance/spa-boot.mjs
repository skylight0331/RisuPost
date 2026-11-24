#!/usr/bin/env node
// Headless SPA boot check: start a server (node|rust) on an empty data
// folder, open http://127.0.0.1:<port>/ in headless Chrome/Edge via CDP,
// optionally walk the first-run password screen, and report every /api
// request with its status, console errors and the visible text.
//
//   node server/rust/conformance/spa-boot.mjs --server rust|node [--tmp <dir>]
//        [--port 6211] [--cdp-port 6219] [--shot out.png] [--wait 8000]
//        [--set-password]   # type a random password into the first-run form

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
const WAIT = Number(opt('wait', '8000'))
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-spa-boot')))
const SHOT = opt('shot', '')
const SET_PASSWORD = args.includes('--set-password')
const exe = process.platform === 'win32' ? '.exe' : ''
const RUST_BIN = path.resolve(opt('rust-bin', path.join(HERE, '../target/release/risupost-server' + exe)))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const BROWSERS = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
]

async function main() {
    const root = path.join(TMP, `${KIND}-${Date.now()}`)
    const data = path.join(root, 'data')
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
    for (let i = 0; i < 300; i++) {
        try { await fetch(`http://127.0.0.1:${PORT}/api/test_auth`); break } catch { await sleep(50) }
    }
    const browserPath = BROWSERS.find((p) => fs.existsSync(p))
    const prof = path.join(root, 'profile')
    const br = spawn(browserPath, ['--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${prof}`,
        '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' })
    let target
    for (let i = 0; i < 100 && !target; i++) {
        try { target = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((t) => t.type === 'page') } catch { await sleep(100) }
    }
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((r) => { ws.onopen = r })
    let id = 0
    const pending = new Map()
    const requests = new Map()
    const consoleLines = []
    ws.onmessage = (m) => {
        const d = JSON.parse(m.data)
        if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); return }
        if (d.method === 'Network.requestWillBeSent') requests.set(d.params.requestId, { method: d.params.request.method, url: d.params.request.url })
        if (d.method === 'Network.responseReceived') { const r = requests.get(d.params.requestId); if (r) r.status = d.params.response.status }
        if (d.method === 'Network.loadingFailed') { const r = requests.get(d.params.requestId); if (r) r.failed = d.params.errorText }
        if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) consoleLines.push(`${d.params.type}: ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)}`)
        if (d.method === 'Runtime.exceptionThrown') consoleLines.push(`exception: ${d.params.exceptionDetails.exception?.description?.slice(0, 300)}`)
    }
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
    const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true }))?.result?.value
    await send('Network.enable'); await send('Runtime.enable'); await send('Page.enable')
    const t0 = Date.now()
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` })
    await sleep(WAIT)
    let text = await evaluate('document.body.innerText')
    if (SET_PASSWORD) {
        const pw = crypto.randomBytes(9).toString('base64url')
        const filled = await evaluate(`(() => { const ins = [...document.querySelectorAll('input')].filter((i) => i.offsetParent && ['password', 'text', ''].includes(i.type)).slice(0, 1); if (!ins.length) return 0;
            for (const i of ins) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(pw)}); i.dispatchEvent(new Event('input', { bubbles: true })) }
            const vis = [...document.querySelectorAll('button')].filter((b) => b.offsetParent); const btn = vis.find((b) => /^(confirm|ok|확인)$/i.test(b.innerText.trim())) || vis.at(-1); btn?.click(); return ins.length })()`)
        console.log(`[spa-boot] filled ${filled} password field(s)`)
        await sleep(WAIT)
        text = await evaluate('document.body.innerText')
    }
    if (SHOT) {
        const r = await send('Page.captureScreenshot', { format: 'png' })
        fs.writeFileSync(SHOT, Buffer.from(r.data, 'base64'))
    }
    const api = [...requests.values()].filter((r) => r.url.includes(`127.0.0.1:${PORT}`) && !/\/assets\/|\.(png|webp|svg|json|ico|mp3|woff2?)$/.test(r.url))
    console.log(`[spa-boot] ${KIND} port ${PORT}, ${requests.size} requests in ${Date.now() - t0} ms`)
    for (const r of api) console.log(`  ${r.status ?? r.failed ?? '?'} ${r.method} ${r.url.replace(`http://127.0.0.1:${PORT}`, '')}`)
    const assetFails = [...requests.values()].filter((r) => (r.status && r.status >= 400) || r.failed)
    console.log(`[spa-boot] failed requests: ${assetFails.length}`)
    for (const r of assetFails.slice(0, 20)) console.log(`  ${r.status ?? r.failed} ${r.url}`)
    console.log(`[spa-boot] console errors/warnings: ${consoleLines.length}`)
    for (const l of consoleLines.slice(0, 20)) console.log(`  ${l}`)
    console.log(`[spa-boot] visible text:\n${String(text || '').split('\n').filter(Boolean).slice(0, 25).map((l) => '  | ' + l).join('\n')}`)
    ws.close()
    br.kill()
    srv.stdin.end()
    await Promise.race([new Promise((r) => srv.once('exit', r)), sleep(10000)])
    if (srv.exitCode === null) srv.kill()
    await sleep(500)
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    process.exit(0)
}

main().catch((e) => { console.error(e); process.exit(1) })
