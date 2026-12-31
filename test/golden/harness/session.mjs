// One golden session: a throwaway data folder, the RisuPost server on it, a
// local fake upstream (records every request body), headless chromium on the
// test-hooks build. Every request that leaves 127.0.0.1:<server> is blocked,
// except the fake upstream; nothing reaches the internet or a real model.
//
// Environment (all optional except where the defaults do not exist):
//   GOLDEN_APPROOT    folder holding dist/ (build-approot.mjs --out)   [.claude/scratch/golden/approot]
//   GOLDEN_SERVER_BIN risupost-server(.exe)                            [server/rust/target/release/...]
//   GOLDEN_CHROME     chromium / headless shell                        [ms-playwright headless shell 1243, then Chrome, Edge]
//   PLAYWRIGHT_DIR    folder with node_modules/playwright-core         [repo, then .claude/scratch/golden/pw]
//   GOLDEN_TMP        where data folders go (deleted after the session) [os tmp]
//   GOLDEN_PORT       base port (server = base, fake upstream = base+1) [6770]
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO = path.resolve(HERE, '../../..')
const exe = process.platform === 'win32' ? '.exe' : ''
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function firstExisting(list) { return list.find((p) => p && fs.existsSync(p)) }

export function resolveEnv() {
    const approot = path.resolve(process.env.GOLDEN_APPROOT || path.join(REPO, '.claude/scratch/golden/approot'))
    const bin = path.resolve(process.env.GOLDEN_SERVER_BIN || path.join(REPO, 'server/rust/target/release/risupost-server' + exe))
    const chrome = firstExisting([process.env.GOLDEN_CHROME,
        path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe'),
        'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        '/usr/bin/chromium', '/usr/bin/google-chrome'])
    const pwDirs = [process.env.PLAYWRIGHT_DIR, REPO, path.join(REPO, '.claude/scratch/golden/pw')].filter(Boolean).map((d) => path.resolve(d))
    const pwDir = pwDirs.find((d) => fs.existsSync(path.join(d, 'node_modules/playwright-core')))
    const missing = []
    if (!fs.existsSync(path.join(approot, 'dist/index.html'))) missing.push(`GOLDEN_APPROOT (${approot}/dist/index.html) - run node test/golden/harness/build-approot.mjs --out <dir>`)
    if (!fs.existsSync(bin)) missing.push(`GOLDEN_SERVER_BIN (${bin})`)
    if (!chrome) missing.push('GOLDEN_CHROME (no chromium found)')
    if (!pwDir) missing.push('PLAYWRIGHT_DIR (no node_modules/playwright-core; npm i playwright-core@1.57.0 in a scratch folder)')
    return { approot, bin, chrome, pwDir, missing }
}

/** GOLDEN_CONTAINERS: '' (server path), 'legacy' or 'server-off'. */
export function containerMode() {
    const m = (process.env.GOLDEN_CONTAINERS || '').trim()
    if (m && m !== 'legacy' && m !== 'server-off') throw new Error(`GOLDEN_CONTAINERS must be legacy or server-off, not ${m}`)
    return m
}

/** Fake OpenAI-compatible upstream. Records each request; answers from a script. */
export function startUpstream(port) {
    const log = []
    let replies = []
    const server = http.createServer((req, res) => {
        res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', '*'); res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS')
        if (req.method === 'OPTIONS') { res.writeHead(204); return res.end() }
        const parts = []
        req.on('data', (c) => parts.push(c))
        req.on('end', () => {
            const raw = Buffer.concat(parts).toString('utf-8')
            let body = raw; try { body = JSON.parse(raw) } catch { /* keep text */ }
            log.push({ method: req.method, url: req.url, body })
            const content = replies.length ? replies.shift() : 'fake reply'
            if (body && body.stream) {
                res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
                res.write(`data: ${JSON.stringify({ id: 'golden', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`)
                res.write(`data: ${JSON.stringify({ id: 'golden', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`)
                res.end('data: [DONE]\n\n')
                return
            }
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ id: 'golden', object: 'chat.completion', model: body?.model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }))
        })
    })
    return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', () => resolve({
            server, log, setReplies: (r) => { replies = [...r] }, clear: () => { log.length = 0 },
            close: () => new Promise((r) => server.close(() => r())),
        }))
    })
}

// The golden files were written against Classic UI. New UI is the default
// shell since 0.8.2, so every session stores 'classic' unless it asks for
// uiMode 'new' (or 'unset': no stored choice, the app's own default).
export async function startSession({ name = 'golden', viewport = { width: 1280, height: 900 }, uiMode = 'classic', userAgent, lowSpec = false } = {}) {
    const env0 = resolveEnv()
    if (env0.missing.length) throw new Error('golden environment incomplete:\n  ' + env0.missing.join('\n  '))
    const { chromium } = createRequire(path.join(env0.pwDir, 'noop.js'))('playwright-core')
    const PORT = Number(process.env.GOLDEN_PORT || 6770)
    const UP = PORT + 1
    const tmpBase = path.resolve(process.env.GOLDEN_TMP || path.join(os.tmpdir(), 'risupost-golden'))
    const root = path.join(tmpBase, `${name}-${process.pid}-${Date.now()}`)
    const data = path.join(root, 'data')
    fs.mkdirSync(data, { recursive: true })
    const upstream = await startUpstream(UP)
    const env = { ...process.env, PORT: String(PORT), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: env0.approot,
        RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true', RISUPOST_DEFAULT_DATA_DIR: data,
        RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: String(864e5) }
    // GOLDEN_CONTAINERS (0.8.0 card/module containers): unset = the server path;
    // legacy = the page's own code (the localStorage switch); server-off = the
    // server without the routes (RISUPOST_CONTAINERS=0: the automatic fallback).
    const containers = containerMode()
    if (containers === 'server-off') env.RISUPOST_CONTAINERS = '0'
    const srv = spawn(env0.bin, [], { cwd: data, env, stdio: ['pipe', 'pipe', 'pipe'] })
    let srvLog = ''
    srv.stdout.on('data', (c) => { srvLog += c }); srv.stderr.on('data', (c) => { srvLog += c })
    let up = false
    for (let i = 0; i < 300 && !up; i++) { try { await fetch(`http://127.0.0.1:${PORT}/api/test_auth`); up = true } catch { await sleep(50) } }
    if (!up) throw new Error('server did not start:\n' + srvLog.slice(-2000))
    const browser = await chromium.launch({ executablePath: env0.chrome, headless: true })
    const ctx = await browser.newContext({ viewport, userAgent, serviceWorkers: 'block', deviceScaleFactor: 1, locale: 'ko-KR', timezoneId: 'Asia/Seoul' })
    // Startup + reloads can exceed Chromium's 250-entry resource timing buffer;
    // raise the limit before first navigation so resource checks never drop late fetches.
    await ctx.addInitScript(() => { try { performance.setResourceTimingBufferSize?.(4096) } catch { /* */ } })
    if (lowSpec) await ctx.addInitScript(() => localStorage.setItem('risupost-low-spec-mode', '1'))
    if (uiMode !== 'unset') await ctx.addInitScript((mode) => { try { if (!localStorage.getItem('risupost-ui-mode')) localStorage.setItem('risupost-ui-mode', mode) } catch { /* */ } }, uiMode)
    if (containers === 'legacy') await ctx.addInitScript(() => { try { localStorage.setItem('risupost.containers', 'legacy') } catch { /* */ } })
    const blocked = []
    const allowedTarget = (u) => { try { const x = new URL(u); return x.hostname === '127.0.0.1' && Number(x.port) === UP } catch { return false } }
    await ctx.route('**/*', async (route) => {
        const req = route.request(); const u = req.url()
        if (u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('about:')) return route.continue()
        if (u.startsWith(`http://127.0.0.1:${UP}/`)) return route.continue()
        // No CDN exceptions: the Lua engine's wasm is bundled with the app since 0.8.0 (was unpkg.com, D8).
        if (!u.startsWith(`http://127.0.0.1:${PORT}/`)) { blocked.push(req.method() + ' ' + u.slice(0, 120)); return route.abort('blockedbyclient') }
        const p = new URL(u).pathname
        if (/^\/(proxy2?|hub-proxy)(\/|$)/.test(p)) {
            const h = req.headers()['risu-url']
            const target = h ? decodeURIComponent(h) : decodeURIComponent(p.replace(/^\/proxy2?\//, ''))
            if (!allowedTarget(target)) { blocked.push('proxy ' + target.slice(0, 120)); return route.abort('blockedbyclient') }
        }
        if ((p === '/api/model-jobs' || p.startsWith('/proxy-stream-jobs')) && req.method() === 'POST') {
            let t = ''; try { const b = JSON.parse(req.postData() || '{}'); t = b.url || b.targetUrl } catch { /* */ }
            if (!allowedTarget(t)) { blocked.push('job ' + String(t).slice(0, 120)); return route.abort('blockedbyclient') }
        }
        return route.continue()
    })
    const page = await ctx.newPage()
    const consoleErr = []
    page.on('console', (m) => { if (m.type() === 'error') consoleErr.push(m.text().slice(0, 300)) })
    page.on('pageerror', (e) => consoleErr.push('pageerror ' + String(e).slice(0, 300)))
    page.on('dialog', (d) => d.accept().catch(() => {}))
    const close = async () => {
        try { await browser.close() } catch { /* */ }
        try { srv.stdin.end(); await Promise.race([new Promise((r) => srv.once('exit', r)), sleep(8000)]); if (srv.exitCode === null) srv.kill() } catch { /* */ }
        try { await upstream.close() } catch { /* */ }
        if (!process.env.GOLDEN_KEEP) { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch { /* */ } }
    }
    const s = { page, ctx, browser, srv, upstream, root, data, PORT, UP, blocked, consoleErr, close, srvLog: () => srvLog }
    return s
}

export const txt = (page) => page.evaluate(() => document.body.innerText).catch(() => '')
export async function clickText(page, re) {
    return page.evaluate((src) => {
        const re = new RegExp(src)
        const els = [...document.querySelectorAll('button, a, [role=button], div, span, p, h1, h2, h3, li, label')].filter((e) => e.offsetParent && re.test((e.innerText || '').trim()))
        const leaf = els.filter((e) => !els.some((o) => o !== e && e.contains(o))); const el = leaf[0]; if (!el) return false
        const b = el.closest('button, a, [role=button], label') || el; b.scrollIntoView(); b.click(); return (b.innerText || '').trim().slice(0, 60)
    }, re)
}

/** First run: password → "새로 시작" → hooks ready. Leaves the home screen up. */
export async function firstRun(s) {
    const { page, PORT } = s
    const pw = crypto.randomBytes(9).toString('base64url')
    await page.goto(`http://127.0.0.1:${PORT}/`)
    for (let i = 0; i < 60; i++) { const t = await txt(page); if (/Set your password|비밀번호|새로 시작/.test(t)) break; await sleep(250) }
    const t = await txt(page)
    if (/Set your password|비밀번호/.test(t) && !/새로 시작/.test(t)) {
        await page.locator('input').first().fill(pw)
        await clickText(page, '^(Confirm|확인)$')
    }
    for (let i = 0; i < 80; i++) { if (/새로 시작/.test(await txt(page))) break; await sleep(250) }
    await clickText(page, '^새로 시작$')
    await page.waitForFunction(() => !!globalThis.__risupostTest?.golden, null, { timeout: 30000 })
    await sleep(1500)
    // The first-run "allow all" / notice dialogs, if any.
    await dismiss(page)
    return pw
}

export async function dismiss(page) {
    await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^(확인|OK|닫기)$/.test(b.innerText.trim()) && b.offsetParent) b.click() }).catch(() => {})
}

/** Server only (no browser): a throwaway data folder, password set, logged in. For HTTP-level tests (G7). */
export async function startServerOnly({ name = 'golden-srv', port } = {}) {
    const env0 = resolveEnv()
    if (!fs.existsSync(env0.bin)) throw new Error('GOLDEN_SERVER_BIN not found: ' + env0.bin)
    const PORT = Number(port || process.env.GOLDEN_PORT || 6770) + 5
    const tmpBase = path.resolve(process.env.GOLDEN_TMP || path.join(os.tmpdir(), 'risupost-golden'))
    const root = path.join(tmpBase, `${name}-${process.pid}-${Date.now()}`)
    const data = path.join(root, 'data')
    fs.mkdirSync(data, { recursive: true })
    const env = { ...process.env, PORT: String(PORT), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: env0.approot,
        RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true', RISUPOST_DEFAULT_DATA_DIR: data,
        RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: String(864e5) }
    const srv = spawn(env0.bin, [], { cwd: data, env, stdio: ['pipe', 'pipe', 'pipe'] })
    let srvLog = ''
    srv.stdout.on('data', (c) => { srvLog += c }); srv.stderr.on('data', (c) => { srvLog += c })
    const base = `http://127.0.0.1:${PORT}`
    let up = false
    for (let i = 0; i < 300 && !up; i++) { try { await fetch(`${base}/api/test_auth`); up = true } catch { await sleep(50) } }
    if (!up) throw new Error('server did not start:\n' + srvLog.slice(-2000))
    const password = crypto.randomBytes(12).toString('hex')
    await fetch(`${base}/api/set_password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) })
    const token = (await (await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) })).json()).token
    const authFetch = (p, init = {}) => { const h = new Headers(init.headers); h.set('risu-auth', token); return fetch(base + p, { ...init, headers: h }) }
    const close = async () => {
        try { srv.stdin.end(); await Promise.race([new Promise((r) => srv.once('exit', r)), sleep(8000)]); if (srv.exitCode === null) srv.kill() } catch { /* */ }
        if (!process.env.GOLDEN_KEEP) { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch { /* */ } }
    }
    return { PORT, base, token, fetch: authFetch, data, close, srvLog: () => srvLog }
}
