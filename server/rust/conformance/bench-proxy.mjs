#!/usr/bin/env node
// Streaming proxy / model-job benchmark, the Rust server (and a second build with --ref-bin; until 0.9.0 the Node server), against the local mock.
//
//   node server/rust/conformance/bench-proxy.mjs --rust-bin <exe> [--ref-bin <exe>] [--port-base 6215] [--tmp <dir>] [--runs 5]
//
// Measures (median of --runs):
//   ttfb      /proxy2 POST → mock /sse (first event immediately): request start → first body byte
//   job-ttfb  POST /api/model-jobs + GET /stream → first body byte
//   thru      /proxy2 GET of a 64 MiB body (64 KiB writes), MB/s; plus the mock alone
//   conc      N concurrent slow SSE streams through /proxy2: server Working Set (idle / peak)
// Windows-only memory sampling (PowerShell Get-Process).
import { spawn, exec } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { startMock } from './mock-target.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
const BASE = Number(opt('port-base', '6215'))
const RUNS = Number(opt('runs', '5'))
const CONC = Number(opt('conc', '50'))
const TMP = path.resolve(opt('tmp', path.join(os.tmpdir(), 'risupost-bench')))
const RUST_BIN = opt('rust-bin')
const REF_BIN = opt('ref-bin', '') ? path.resolve(opt('ref-bin', '')) : ''
const MOCK_PORT = BASE + 2
const MOCK = `http://127.0.0.1:${MOCK_PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
const agent = new http.Agent({ keepAlive: true, maxSockets: 512 })

function req(port, method, p, headers = {}, body, onFirst) {
    return new Promise((resolve, reject) => {
        const t0 = process.hrtime.bigint()
        let first = null, bytes = 0
        const r = http.request({ host: '127.0.0.1', port, method, path: p, headers, agent }, (res) => {
            res.on('data', (c) => { if (first === null) { first = Number(process.hrtime.bigint() - t0) / 1e6; onFirst?.() } bytes += c.length })
            res.on('end', () => resolve({ status: res.statusCode, first, total: Number(process.hrtime.bigint() - t0) / 1e6, bytes, headers: res.headers }))
            res.on('error', reject)
        })
        r.on('error', reject)
        if (body) r.write(body)
        r.end()
    })
}
async function json(port, method, p, headers, obj) {
    return new Promise((resolve, reject) => {
        const body = obj === undefined ? null : Buffer.from(JSON.stringify(obj))
        const r = http.request({ host: '127.0.0.1', port, method, path: p, agent, headers: { ...headers, ...(body ? { 'content-type': 'application/json', 'content-length': body.length } : {}) } }, (res) => {
            const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(c))) } catch { resolve(null) } })
        })
        r.on('error', reject); if (body) r.write(body); r.end()
    })
}

function workingSet(pid) {
    // async: a blocking sampler would stall the benchmark client itself
    const ps = `$p=Get-Process -Id ${pid}; Write-Output "$($p.WorkingSet64) $($p.PeakWorkingSet64)"`
    return new Promise((resolve) => exec(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, (e, out) => {
        const v = String(out).trim().split(' ').map(Number)
        resolve({ ws: v[0] || 0, peak: v[1] || 0 })
    }))
}

async function startServer(kind, port) {
    const dir = path.join(TMP, `${kind}-${Date.now()}`)
    fs.mkdirSync(dir, { recursive: true })
    const env = { ...process.env, PORT: String(port), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: REPO, RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true', RISUPOST_DEFAULT_DATA_DIR: dir, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: String(86400000) }
    const [cmd, a] = kind === 'ref' ? [REF_BIN, []] : [RUST_BIN, []]
    const proc = spawn(cmd, a, { cwd: dir, env, stdio: ['pipe', 'ignore', 'ignore'] })
    for (let i = 0; i < 500; i++) {
        try { await json(port, 'GET', '/api/test_auth', {}); break } catch { await sleep(20) }
    }
    const pw = 'bench-' + Math.random().toString(36).slice(2)
    await json(port, 'POST', '/api/set_password', {}, { password: pw })
    const { token } = await json(port, 'POST', '/api/login', {}, { password: pw })
    return { kind, port, proc, dir, token }
}
async function stopServer(s) {
    const exited = new Promise((r) => s.proc.once('exit', r))
    s.proc.stdin.end()
    await Promise.race([exited, sleep(20000)])
    try { fs.rmSync(s.dir, { recursive: true, force: true }) } catch { /* ignore */ }
}

const proxyHeaders = (s, url, extra = {}) => ({ 'risu-auth': s.token, 'risu-url': encodeURIComponent(url), 'risu-header': encodeURIComponent('{}'), ...extra })

async function bench(s) {
    const out = {}
    // warm-up
    await req(s.port, 'POST', '/proxy2', proxyHeaders(s, `${MOCK}/sse?n=2&delay=1`))
    const tt = []
    for (let i = 0; i < RUNS * 4; i++) tt.push((await req(s.port, 'POST', '/proxy2', proxyHeaders(s, `${MOCK}/sse?n=3&delay=30`))).first)
    out.ttfb_ms = median(tt)
    const jt = []
    for (let i = 0; i < RUNS * 2; i++) {
        const t0 = process.hrtime.bigint()
        const { jobId } = await json(s.port, 'POST', '/api/model-jobs', { 'risu-auth': s.token }, { chatId: `b${i}-${Math.random()}`, targetUrl: `${MOCK}/sse?n=3&delay=30`, body: '{}' })
        let firstAt = null
        await req(s.port, 'GET', `/api/model-jobs/${jobId}/stream`, { 'risu-auth': s.token }, null, () => { firstAt = Number(process.hrtime.bigint() - t0) / 1e6 })
        jt.push(firstAt)
    }
    out.job_ttfb_ms = median(jt)
    const th = []
    for (let i = 0; i < RUNS; i++) {
        const r = await req(s.port, 'GET', '/proxy2', proxyHeaders(s, `${MOCK}/big?kb=65536&ck=64`))
        th.push(r.bytes / 1048576 / (r.total / 1000))
    }
    out.thru_MBps = median(th)
    await sleep(500)
    const idle = await workingSet(s.proc.pid)
    out.idle_ws_MB = idle.ws / 1048576
    let peak = 0
    let stop = false
    const sampler = (async () => { while (!stop) { peak = Math.max(peak, (await workingSet(s.proc.pid)).ws); await sleep(150) } })()
    const t0 = Date.now()
    await Promise.all(Array.from({ length: CONC }, () => req(s.port, 'POST', '/proxy2', proxyHeaders(s, `${MOCK}/sse?n=60&delay=50`))))
    stop = true
    await sampler
    out.conc = CONC
    out.conc_wall_ms = Date.now() - t0
    out.conc_peak_ws_MB = peak / 1048576
    return out
}

async function main() {
    if (!RUST_BIN) throw new Error('--rust-bin required')
    fs.mkdirSync(TMP, { recursive: true })
    const mock = await startMock(MOCK_PORT)
    // the mock alone (upper bound for throughput)
    const direct = []
    for (let i = 0; i < RUNS; i++) {
        const r = await new Promise((resolve) => {
            const t0 = process.hrtime.bigint(); let n = 0
            http.get(`${MOCK}/big?kb=65536&ck=64`, { agent }, (res) => { res.on('data', (c) => { n += c.length }); res.on('end', () => resolve(n / 1048576 / (Number(process.hrtime.bigint() - t0) / 1e9))) })
        })
        direct.push(r)
    }
    const results = { mock_direct_MBps: median(direct) }
    for (const [kind, port] of [...(REF_BIN ? [['ref', BASE]] : []), ['rust', BASE + 1]]) {
        const s = await startServer(kind, port)
        try { results[kind] = await bench(s) } finally { await stopServer(s) }
    }
    mock.closeAllConnections?.(); mock.close()
    console.log(JSON.stringify(results, null, 2))
    agent.destroy()
}
main().catch((e) => { console.error(e); process.exit(1) })
