// Shared helpers for scripts/bench-*.mjs (0.8.0 measurement). Synthetic data
// only: every server gets a fresh temporary data folder, listens on
// 127.0.0.1 only, and the browser resolves no host except 127.0.0.1.
//
// Never point these at a real data folder or at the ports of a running
// RisuPost (16001/16100/16101, 6001).

import { spawn, execSync } from 'node:child_process'
import os from 'node:os'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

// Below-normal priority for this process; the servers and browsers it spawns inherit it,
// so a benchmark does not slow down the rest of the machine.
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { }

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const W1 = path.join(REPO, '.claude/scratch/0.8.0/w1')
export const DEFAULT_SERVER = process.env.RISUPOST_BENCH_SERVER
    ? path.resolve(process.env.RISUPOST_BENCH_SERVER)
    : path.join(REPO, 'server/rust/target/release', process.platform === 'win32' ? 'risupost-server.exe' : 'risupost-server')
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const FORBIDDEN_PORTS = new Set([6001, 16001, 16100, 16101])

export function args() {
    const a = process.argv.slice(2)
    return {
        opt: (n, d) => { const i = a.indexOf(`--${n}`); return i >= 0 ? a[i + 1] : d },
        flag: (n) => a.includes(`--${n}`),
    }
}

export function median(xs) {
    const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((p, q) => p - q)
    if (!v.length) return null
    const m = v.length >> 1
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}
export const fmt = (x, d = 0) => (x == null ? '—' : Number(x).toFixed(d))

export function packr() {
    const req = createRequire(path.join(REPO, 'package.json'))
    const { Packr } = req('msgpackr')
    return new Packr({ useRecords: false })
}
export const RISUSAVE_MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0, 7])
export const DBHEX = Buffer.from('database/database.bin').toString('hex')

function checkPort(p) {
    if (FORBIDDEN_PORTS.has(Number(p))) throw new Error(`port ${p} belongs to a real RisuPost/PocketRisu; pick another`)
}

/** Working set / private / peak working set (MB) of one pid we started. */
export function procMem(pid) {
    try {
        const out = execSync(`powershell -NoProfile -Command "$p=Get-Process -Id ${pid}; '' + $p.WorkingSet64 + ' ' + $p.PrivateMemorySize64 + ' ' + $p.PeakWorkingSet64"`).toString().trim()
        const [ws, priv, peak] = out.split(' ').map((x) => Number(x) / 1048576)
        return { ws: +ws.toFixed(1), priv: +priv.toFixed(1), peak: +peak.toFixed(1) }
    } catch { return null }
}

/**
 * Starts the Rust server on a fresh data folder. appRoot holds dist/.
 * Returns { proc, port, token (shell token), readyMs, stop() }.
 */
export async function startServer({ exe = DEFAULT_SERVER, port, data, appRoot, extraEnv = {} }) {
    checkPort(port)
    fs.mkdirSync(data, { recursive: true })
    const shellToken = crypto.randomBytes(18).toString('hex')
    const env = {
        ...process.env, PORT: String(port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: appRoot,
        RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true', RISUPOST_DEFAULT_DATA_DIR: data,
        RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: '86400000',
        POCKETRISU_SYNC_DISCOVERY_PORT: String(port + 7), POCKETRISU_SHELL_TOKEN: shellToken,
        ...extraEnv,
    }
    delete env.NODE_OPTIONS
    // Another agent's server on the same port would answer for us: refuse.
    const busy = await fetch(`http://127.0.0.1:${port}/api/test_auth`).then(() => true, () => false)
    if (busy) throw new Error(`port ${port} is already in use; pick another --port`)
    const t0 = process.hrtime.bigint()
    const proc = spawn(exe, [], { cwd: data, env, stdio: ['pipe', 'ignore', 'ignore'] })
    let readyMs = null
    for (let i = 0; i < 600; i++) {
        try { await fetch(`http://127.0.0.1:${port}/api/test_auth`); readyMs = Number(process.hrtime.bigint() - t0) / 1e6; break } catch { await sleep(10) }
    }
    if (readyMs == null) { proc.kill(); throw new Error('server did not start') }
    await sleep(50)
    if (proc.exitCode !== null) throw new Error(`server exited (${proc.exitCode}) right after start`)
    const stop = async () => {
        if (proc.exitCode !== null) return
        const e = new Promise((r) => proc.once('exit', r))
        try { proc.stdin.end() } catch { }
        await Promise.race([e, sleep(30000)])
        if (proc.exitCode === null) proc.kill()
    }
    return { proc, port, shellToken, readyMs, stop }
}

/** JWT for HTTP calls from the bench (loopback shell login). */
export async function shellLogin(port, shellToken) {
    const r = await fetch(`http://127.0.0.1:${port}/api/shell-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: shellToken }) })
    const j = await r.json()
    if (!j.token) throw new Error(`shell-login failed: ${JSON.stringify(j)}`)
    return j.token
}

export async function writeDb(port, jwt, bytes) {
    const r = await fetch(`http://127.0.0.1:${port}/api/write`, { method: 'POST', headers: { 'risu-auth': jwt, 'file-path': DBHEX, 'content-type': 'application/octet-stream' }, body: bytes })
    if (r.status !== 200) throw new Error(`write ${r.status} ${await r.text()}`)
}

const BROWSERS = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']

/**
 * Headless Chrome with only 127.0.0.1 resolvable (no request leaves the machine).
 * Returns { proc, cdp(target), newPage(), close() }.
 */
export async function startBrowser({ cdpPort, profile, extraArgs = [] }) {
    checkPort(cdpPort)
    fs.mkdirSync(profile, { recursive: true })
    // BENCH_BROWSER=edge: Edge (the same Chromium as WebView2) instead of Chrome.
    const exe = (process.env.BENCH_BROWSER === 'edge' ? [...BROWSERS].reverse() : BROWSERS).find((p) => fs.existsSync(p))
    const proc = spawn(exe, ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`,
        '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
        '--disable-component-update', '--disable-sync', '--disable-default-apps', '--metrics-recording-only',
        '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
        '--window-size=1280,900', '--enable-precise-memory-info', ...extraArgs, 'about:blank'], { stdio: 'ignore' })
    let version
    for (let i = 0; i < 200 && !version; i++) {
        try { version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json() } catch { await sleep(100) }
    }
    if (!version) { proc.kill(); throw new Error('browser did not start') }
    const pageTarget = async () => (await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json()).find((t) => t.type === 'page')
    const close = async () => {
        const e = new Promise((r) => proc.once('exit', r))
        proc.kill()
        await Promise.race([e, sleep(5000)])
    }
    return { proc, version: version.Browser, browserWs: version.webSocketDebuggerUrl, pageTarget, close }
}

/** Minimal CDP client over a target's websocket. */
export async function connect(wsUrl) {
    const ws = new WebSocket(wsUrl)
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
    let id = 0
    const pending = new Map()
    const listeners = new Map()
    ws.onmessage = (m) => {
        const d = JSON.parse(m.data)
        if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.reject(new Error(`${p.method}: ${d.error.message}`)) : p.resolve(d.result); return }
        for (const fn of listeners.get(d.method) ?? []) fn(d.params)
    }
    const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject, method }); ws.send(JSON.stringify({ id: i, method, params })) })
    const on = (method, fn) => { if (!listeners.has(method)) listeners.set(method, []); listeners.get(method).push(fn) }
    const evaluate = async (expression, timeoutMs = 120000) => {
        const r = await Promise.race([
            send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }),
            sleep(timeoutMs).then(() => ({ timeout: true })),
        ])
        if (r.timeout) throw new Error('evaluate timeout')
        if (r.exceptionDetails) throw new Error(`page exception: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
        return r.result?.value
    }
    return { ws, send, on, evaluate, close: () => ws.close() }
}

/** Injected before the page's scripts: the app shell's per-launch token, a big resource timing buffer. */
export function shellInjection(shellToken) {
    return `window.__RISUPOST_SHELL__ = { token: ${JSON.stringify(shellToken)} }; try { performance.setResourceTimingBufferSize(5000) } catch {}`
}

/** Aggregates a CDP CPU profile: self time and inclusive time per function and per script URL. */
export function summarizeProfile(profile, { top = 25, match = null } = {}) {
    const nodes = new Map(profile.nodes.map((n) => [n.id, n]))
    const parent = new Map()
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
    const selfUs = new Map()
    const dt = profile.timeDeltas
    for (let i = 0; i < profile.samples.length; i++) {
        const d = dt[i + 1] ?? dt[i] ?? 0
        selfUs.set(profile.samples[i], (selfUs.get(profile.samples[i]) ?? 0) + d)
    }
    const key = (n) => `${n.callFrame.functionName || '(anonymous)'} ${shortUrl(n.callFrame.url)}:${n.callFrame.lineNumber + 1}`
    const self = new Map(), incl = new Map(), byUrl = new Map()
    for (const [nid, us] of selfUs) {
        const n = nodes.get(nid)
        const k = key(n)
        self.set(k, (self.get(k) ?? 0) + us)
        const u = shortUrl(n.callFrame.url) || n.callFrame.functionName
        byUrl.set(u, (byUrl.get(u) ?? 0) + us)
        // inclusive: every distinct function on the stack gets this sample once
        const seen = new Set()
        for (let cur = nid; cur != null; cur = parent.get(cur)) {
            const ck = key(nodes.get(cur))
            if (seen.has(ck)) continue
            seen.add(ck)
            incl.set(ck, (incl.get(ck) ?? 0) + us)
        }
    }
    const sortTop = (m, f = () => true) => [...m].filter(([k]) => f(k)).sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, us]) => [k, +(us / 1000).toFixed(1)])
    const total = [...selfUs.values()].reduce((a, b) => a + b, 0) / 1000
    return {
        totalMs: +total.toFixed(1),
        selfTop: sortTop(self),
        inclusiveTop: sortTop(incl, (k) => !/^\((root|program|idle)\)/.test(k)),
        byUrl: sortTop(byUrl),
        matched: match ? Object.fromEntries(match.map((re) => [String(re), +(([...incl].filter(([k]) => re.test(k)).reduce((a, [, us]) => Math.max(a, us), 0)) / 1000).toFixed(1)])) : undefined,
    }
}
function shortUrl(u) {
    if (!u) return ''
    try { return new URL(u).pathname.replace(/^\/assets\//, '') } catch { return u }
}

export function mdTable(header, rows) {
    return [`| ${header.join(' | ')} |`, `|${header.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n')
}

export function rmrf(p) {
    try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch { }
}

/**
 * Samples Working Set and private bytes (MB) of the given pids every ~100 ms
 * (PowerShell). start() → stop() returns { [pid]: { peakWs, peakPriv, lastWs, lastPriv } }.
 */
export function memSampler(pids) {
    const script = `while($true){ (Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { $_.Id.ToString() + ':' + $_.WorkingSet64 + ':' + $_.PrivateMemorySize64 }) -join ' '; Start-Sleep -Milliseconds 100 }`
    const ps = spawn('powershell', ['-NoProfile', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'] })
    const st = Object.fromEntries(pids.map((p) => [p, { peakWs: 0, peakPriv: 0, lastWs: 0, lastPriv: 0, samples: 0 }]))
    let buf = ''
    let ready
    const readyP = new Promise((r) => { ready = r })
    ps.stdout.on('data', (c) => {
        buf += c
        const lines = buf.split('\n')
        buf = lines.pop()
        for (const line of lines) for (const part of line.trim().split(' ')) {
            const [pid, ws, pv] = part.split(':').map(Number)
            const e = st[pid]
            if (!e) continue
            e.lastWs = ws / 1048576; e.lastPriv = pv / 1048576; e.samples++
            e.peakWs = Math.max(e.peakWs, e.lastWs); e.peakPriv = Math.max(e.peakPriv, e.lastPriv)
            ready()
        }
    })
    return {
        ready: () => Promise.race([readyP, sleep(5000)]),
        reset: () => { for (const e of Object.values(st)) { e.peakWs = e.lastWs; e.peakPriv = e.lastPriv } },
        snapshot: () => JSON.parse(JSON.stringify(st)),
        stop: () => { ps.kill(); return st },
    }
}
