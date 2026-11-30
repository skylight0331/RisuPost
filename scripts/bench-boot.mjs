#!/usr/bin/env node
// Boot benchmark (0.8.0 W1): how the 3–5 s start splits between the server,
// downloading/parsing the entry JS and each step of bootstrap.ts loadData.
// Synthetic data only, fresh temporary data folders, 127.0.0.1 only.
//
//   node scripts/bench-boot.mjs [--runs 7] [--builds plain,yumi] [--data empty,large]
//        [--cache warm,cold] [--cpu 1] [--chars 200 --chats 10 --msgs 100]
//        [--port 6411] [--cdp-port 6419] [--server <exe>] [--profile] [--json out.json]
//
// Builds are app roots holding dist/ (default .claude/scratch/0.8.0/w1/app-<name>):
//   plain = normal build, yumi = RISUPOST_BUNDLE_YUMI=1 build.
// Each condition: one warm-up boot (first boot on that folder: creates the
// database / installs the bundled plugin; reported separately), then --runs
// measured boots (page navigations). warm = HTTP cache kept between runs,
// cold = cache disabled. --cpu 4 = CDP CPU throttling ×4 (a phone-ish CPU).
// --cdn blocked|delay<ms>: the two CDN stylesheets in index.html fail to
// resolve (default, offline) or are answered locally after <ms>.
// --launch N: instead, N full launches (server process + browser process
// started each time, data folder and browser profile kept, like the app).
// BENCH_BROWSER=edge uses Edge (WebView2's engine) instead of Chrome.

import fs from 'node:fs'
import path from 'node:path'
import { args, median, fmt, packr, RISUSAVE_MAGIC, startServer, shellLogin, writeDb, startBrowser, connect, shellInjection, summarizeProfile, mdTable, rmrf, procMem, W1, sleep } from './bench-lib.mjs'

const { opt, flag } = args()
const RUNS = Number(opt('runs', '7'))
const BUILDS = opt('builds', 'plain,yumi').split(',')
const DATAS = opt('data', 'empty,large').split(',')
const CACHES = opt('cache', 'warm,cold').split(',')
const CPUS = opt('cpu', '1').split(',').map(Number)
const PORT = Number(opt('port', '6411'))
const CDP = Number(opt('cdp-port', '6419'))
const SERVER = opt('server', undefined)
const PROFILE = flag('profile')
const JSON_OUT = opt('json', '')
const CDN = opt('cdn', 'blocked') // blocked | delay<ms>
const NONLOCAL = new Set()
const TMP = path.join(W1, 'tmp-boot')

const STEPS = ['module-to-start', 'account-import-status', 'storage-init', 'db-fetch', 'decode', 'patch-baseline', 'set-database',
    'fresh-database-setup', 'load-plugins', 'storage-persist', 'check-new-format', 'convert-stubs', 'update-states', 'backup-reminder',
    'loaded-store-set', 'load-data-total', 'loaded-to-first-frame', 'post-boot-sync-work']

async function buildLargeDb() {
    const { buildDb } = await import('../server/rust/conformance/bench-db-data.mjs')
    const db = buildDb()
    const bytes = Buffer.concat([RISUSAVE_MAGIC, packr().pack(db)])
    const msgs = db.characters.reduce((n, c) => n + c.chats.reduce((m, h) => m + h.message.length, 0), 0)
    return { bytes, desc: `${db.characters.length} chars, ${db.characters.reduce((n, c) => n + c.chats.length, 0)} chats, ${msgs} msgs, ${(bytes.length / 1048576).toFixed(1)} MB msgpack` }
}

/** One page boot; returns everything we read from the page. */
async function bootOnce(page, url, { waitMs = 45000 } = {}) {
    const nonLocal = []
    page._nonLocal = nonLocal
    await page.send('Page.navigate', { url })
    const t0 = Date.now()
    let done = false
    while (Date.now() - t0 < waitMs) {
        await sleep(100)
        try {
            done = await page.evaluate(`performance.getEntriesByName('rp:boot:first-frame').length > 0`, 5000)
            if (done) break
        } catch { /* navigating */ }
    }
    await sleep(800) // let post-boot work settle a bit before reading
    const m1 = Object.fromEntries((await page.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
    const r = await page.evaluate(`(() => {
        const ms = {}; for (const e of performance.getEntriesByType('measure')) if (e.name.startsWith('rp:boot:')) ms[e.name.slice(8)] = e.duration
        const marks = {}; for (const e of performance.getEntriesByType('mark')) if (e.name.startsWith('rp:boot:')) marks[e.name.slice(8)] = e.startTime
        const bytesMark = performance.getEntriesByName('rp:boot:db-bytes')[0]
        const nav = performance.getEntriesByType('navigation')[0]?.toJSON() ?? {}
        const res = performance.getEntriesByType('resource').map((e) => ({ name: e.name, start: e.startTime, end: e.responseEnd, size: e.decodedBodySize, transfer: e.transferSize, type: e.initiatorType }))
        const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null
        const heap = performance.memory ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize } : null
        return { ms, marks, dbBytes: bytesMark?.detail?.bytes ?? null, nav, res, fcp, heap, text: document.body.innerText.slice(0, 300), iframes: document.querySelectorAll('iframe').length }
    })()`)
    r.done = done
    r.metrics = {}
    // Performance.getMetrics resets on navigation: m1 covers this page load only.
    for (const k of ['ScriptDuration', 'V8CompileDuration', 'TaskDuration', 'LayoutDuration', 'RecalcStyleDuration']) r.metrics[k] = (m1[k] ?? 0) * 1000
    r.metrics.JSHeapUsedMB = (m1.JSHeapUsedSize ?? 0) / 1048576
    r.nonLocal = nonLocal.length
    // Entry JS: scripts the HTML references, and all JS loaded before loadData started.
    const scripts = r.res.filter((x) => /\.m?js(\?|$)/.test(x.name))
    const beforeStart = scripts.filter((x) => r.marks.start == null || x.start < r.marks.start)
    r.entryJsBytes = beforeStart.reduce((a, x) => a + (x.size || 0), 0)
    r.entryJsCount = beforeStart.length
    r.entryJsLastEnd = beforeStart.reduce((a, x) => Math.max(a, x.end || 0), 0)
    r.jsBeforeFirstFrame = scripts.filter((x) => r.marks['first-frame'] == null || x.start < r.marks['first-frame']).reduce((a, x) => a + (x.size || 0), 0)
    r.bigScripts = scripts.sort((a, b) => b.size - a.size).slice(0, 6).map((x) => ({ name: new URL(x.name).pathname, kb: Math.round(x.size / 1024), start: Math.round(x.start), end: Math.round(x.end) }))
    r.api = r.res.filter((x) => x.name.includes('/api/')).map((x) => ({ path: new URL(x.name).pathname, start: Math.round(x.start), ms: Math.round(x.end - x.start) }))
    r.apiReadMs = r.api.filter((x) => x.path === '/api/read').reduce((a, x) => Math.max(a, x.ms), 0)
    delete r.res
    return r
}

function summarize(runs) {
    const pick = (f) => median(runs.map(f))
    const s = {}
    for (const k of STEPS) s[k] = pick((r) => r.ms[k])
    s.navResponseEnd = pick((r) => r.nav.responseEnd)
    s.domInteractive = pick((r) => r.nav.domInteractive)
    s.dcl = pick((r) => r.nav.domContentLoadedEventEnd)
    s.entryJsLastEnd = pick((r) => r.entryJsLastEnd)
    s.moduleEvaluated = pick((r) => r.marks['module-evaluated'])
    s.start = pick((r) => r.marks.start)
    s.loaded = pick((r) => r.marks.loaded)
    s.firstFrame = pick((r) => r.marks['first-frame'])
    s.fcp = pick((r) => r.fcp)
    s.entryJsMB = pick((r) => r.entryJsBytes / 1048576)
    s.entryJsCount = pick((r) => r.entryJsCount)
    s.jsBeforeFirstFrameMB = pick((r) => r.jsBeforeFirstFrame / 1048576)
    s.script = pick((r) => r.metrics.ScriptDuration)
    s.compile = pick((r) => r.metrics.V8CompileDuration)
    s.task = pick((r) => r.metrics.TaskDuration)
    s.layout = pick((r) => r.metrics.LayoutDuration + r.metrics.RecalcStyleDuration)
    s.heapMB = pick((r) => r.metrics.JSHeapUsedMB)
    s.dbKB = pick((r) => (r.dbBytes ?? 0) / 1024)
    s.iframes = pick((r) => r.iframes)
    s.ok = runs.filter((r) => r.done).length
    s.nonLocal = runs.reduce((a, r) => a + r.nonLocal, 0)
    return s
}

/**
 * --launch N: an app launch, N times. The data folder and the browser profile
 * persist (HTTP cache, V8 code cache, localStorage), like the installed app;
 * each launch starts the server process and the browser process from nothing
 * (one after the other), navigates, and waits for the first frame.
 */
async function launchMode(n) {
    const large = DATAS.includes('large') ? await buildLargeDb() : null
    const rows = []
    for (const build of BUILDS) {
        const appRoot = path.resolve(opt(`app-${build}`, path.join(W1, `app-${build}`)))
        for (const data of DATAS) {
            const root = path.join(TMP, `launch-${build}-${data}-${Date.now()}`)
            const dataDir = path.join(root, 'data'), prof = path.join(root, 'profile')
            const once = async (prep) => {
                const t0 = performance.now()
                const srv = await startServer({ exe: SERVER, port: PORT, data: dataDir, appRoot })
                const tSrv = performance.now()
                if (prep && data === 'large') {
                    const jwt = await shellLogin(PORT, srv.shellToken)
                    await writeDb(PORT, jwt, large.bytes)
                }
                const tB0 = performance.now()
                const br = await startBrowser({ cdpPort: CDP, profile: prof })
                const page = await connect((await br.pageTarget()).webSocketDebuggerUrl)
                await page.send('Page.enable'); await page.send('Runtime.enable'); await page.send('Performance.enable')
                await page.send('Page.addScriptToEvaluateOnNewDocument', { source: shellInjection(srv.shellToken) })
                const tB1 = performance.now()
                const r = await bootOnce(page, `http://127.0.0.1:${PORT}/`)
                if (prep) await sleep(9000)
                page.close(); await br.close(); await srv.stop(); await sleep(300)
                return { serverMs: tSrv - t0, browserMs: tB1 - tB0, htmlEnd: r.nav.responseEnd, jsEnd: r.entryJsLastEnd, moduleEval: r.marks['module-evaluated'], start: r.marks.start, loaded: r.marks.loaded, firstFrame: r.marks['first-frame'], total: (tB1 - t0) + (r.marks['first-frame'] ?? NaN), loadData: r.ms['load-data-total'], plugins: r.ms['load-plugins'], decode: r.ms.decode, auth: r.ms['account-import-status'], dbFetch: r.ms['db-fetch'], format: r.ms['check-new-format'], render: r.ms['loaded-to-first-frame'], reminder: r.ms['backup-reminder'], script: r.metrics.ScriptDuration, apiRead: r.apiReadMs, api: r.api, compile: r.metrics.V8CompileDuration }
            }
            await once(true) // first launch: creates data, installs bundled plugin
            const runs = []
            for (let i = 0; i < n; i++) runs.push(await once(false))
            const m = (k) => median(runs.map((r) => r[k]))
            rows.push([`${build}/${data}`, fmt(m('serverMs')), fmt(m('browserMs')), fmt(m('htmlEnd')), fmt(m('jsEnd')), fmt(m('moduleEval')), fmt(m('start')), fmt(m('loadData')), fmt(m('auth')), fmt(m('dbFetch')), fmt(m('apiRead')), fmt(m('decode'), 1), fmt(m('plugins')), fmt(m('format')), fmt(m('reminder')), fmt(m('loaded')), fmt(m('render')), fmt(m('script')), fmt(m('firstFrame')), fmt(m('total')), `${runs.filter((r) => r.firstFrame).length}/${n}`])
            console.log(`[bench-boot] launch ${build}/${data}: ${JSON.stringify(runs.map((r) => Math.round(r.total)))}`)
            rmrf(root)
        }
    }
    console.log('\n' + mdTable(['조건', '서버 시작→첫 응답', '브라우저 시작→CDP 준비', 'HTML 끝', 'loadData 전 JS 끝', '모듈 평가', 'loadData 시작', 'loadData', '· 인증·가져오기 상태', '· database.bin 받기', '  (그중 /api/read 응답)', '· 디코드', '· 플러그인', '· checkNewFormat', '· 백업 알림 확인', 'loaded', 'loaded→첫 프레임(홈 그리기)', 'ScriptDuration', '첫 프레임(탐색 기준)', '합계(서버 시작→첫 프레임)', '성공'], rows))
}

async function main() {
    fs.mkdirSync(TMP, { recursive: true })
    if (opt('launch', '')) { await launchMode(Number(opt('launch'))); process.exit(0) }
    const large = DATAS.includes('large') ? await buildLargeDb() : null
    if (large) console.log(`[bench-boot] large data: ${large.desc}`)
    const results = []
    for (const build of BUILDS) {
        const appRoot = path.resolve(opt(`app-${build}`, path.join(W1, `app-${build}`)))
        if (!fs.existsSync(path.join(appRoot, 'dist/index.html'))) throw new Error(`no build at ${appRoot}/dist`)
        for (const data of DATAS) {
            const root = path.join(TMP, `${build}-${data}-${Date.now()}`)
            const srv = await startServer({ exe: SERVER, port: PORT, data: path.join(root, 'data'), appRoot })
            if (data === 'large') {
                const jwt = await shellLogin(PORT, srv.shellToken)
                await writeDb(PORT, jwt, large.bytes)
                await fetch(`http://127.0.0.1:${PORT}/api/db/flush`, { method: 'POST', headers: { 'risu-auth': jwt } }).catch(() => {})
            }
            const br = await startBrowser({ cdpPort: CDP, profile: path.join(root, 'profile') })
            const page = await connect((await br.pageTarget()).webSocketDebuggerUrl)
            page.on('Network.requestWillBeSent', (p) => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:|about:|chrome)/.test(p.request.url)) { page._nonLocal?.push(p.request.url); NONLOCAL.add(p.request.url.slice(0, 100)) } })
            await page.send('Page.enable'); await page.send('Runtime.enable'); await page.send('Network.enable'); await page.send('Performance.enable')
            await page.send('Page.addScriptToEvaluateOnNewDocument', { source: shellInjection(srv.shellToken) })
            page.on('Page.javascriptDialogOpening', () => page.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}))
            // index.html links two render-blocking CDN stylesheets (katex, Google Fonts).
            // blocked: the browser cannot resolve them (offline). delayN: answered locally
            // after N ms with an empty stylesheet (an online fetch, without leaving the machine).
            if (CDN.startsWith('delay')) {
                const delay = Number(CDN.slice(5)) || 0
                await page.send('Fetch.enable', { patterns: ['*://cdn.jsdelivr.net/*', '*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'].map((urlPattern) => ({ urlPattern })) })
                page.on('Fetch.requestPaused', (p) => setTimeout(() => page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200,
                    responseHeaders: [{ name: 'content-type', value: 'text/css' }, { name: 'access-control-allow-origin', value: '*' }], body: '' }).catch(() => {}), delay))
            }
            const url = `http://127.0.0.1:${PORT}/`
            const first = await bootOnce(page, url)
            // Bundled plugin installs ~3 s after the first screen; let it finish and save.
            await sleep(data === 'large' ? 9000 : 8000)
            console.log(`[bench-boot] ${build}/${data} first boot marks: ${JSON.stringify(Object.fromEntries(Object.entries(first.marks).map(([k, v]) => [k, Math.round(v)])))} nav responseEnd ${fmt(first.nav.responseEnd)} entryJsLastEnd ${fmt(first.entryJsLastEnd)}`)
            console.log(`[bench-boot] ${build}/${data} server ready ${fmt(srv.readyMs)} ms; first boot: first-frame ${fmt(first.marks['first-frame'])} ms, iframes ${first.iframes}, text: ${first.text.replace(/\s+/g, ' ').slice(0, 100)}`)
            for (const cpu of CPUS) {
                await page.send('Emulation.setCPUThrottlingRate', { rate: cpu })
                for (const cache of CACHES) {
                    await page.send('Network.setCacheDisabled', { cacheDisabled: cache === 'cold' })
                    const runs = []
                    for (let i = 0; i < RUNS; i++) runs.push(await bootOnce(page, url))
                    const s = summarize(runs)
                    const cond = { build, data, cache, cpu, serverReadyMs: srv.readyMs, first: { firstFrame: first.marks['first-frame'], loadPlugins: first.ms['load-plugins'], total: first.ms['load-data-total'], freshSetup: first.ms['fresh-database-setup'] }, s, bigScripts: runs.at(-1).bigScripts, serverMem: procMem(srv.proc.pid) }
                    results.push(cond)
                    console.log(`[bench-boot] ${build}/${data}/${cache}/cpu${cpu}: first-frame ${fmt(s.firstFrame)} ms (loadData ${fmt(s['load-data-total'])}, plugins ${fmt(s['load-plugins'])}, decode ${fmt(s.decode, 1)}, entry JS ${fmt(s.entryJsMB, 2)} MB done ${fmt(s.entryJsLastEnd)} ms, module-evaluated ${fmt(s.moduleEvaluated)} ms) ok ${s.ok}/${RUNS}`)
                }
            }
            if (PROFILE) {
                await page.send('Emulation.setCPUThrottlingRate', { rate: 1 })
                await page.send('Network.setCacheDisabled', { cacheDisabled: false })
                await page.send('Profiler.enable')
                await page.send('Profiler.setSamplingInterval', { interval: 200 })
                await page.send('Profiler.start')
                const pr = await bootOnce(page, url)
                const { profile } = await page.send('Profiler.stop')
                const sum = summarizeProfile(profile, { top: 30 })
                const out = path.join(W1, `profile-boot-${build}-${data}.json`)
                fs.writeFileSync(out, JSON.stringify({ firstFrame: pr.marks['first-frame'], ms: pr.ms, summary: sum }, null, 1))
                console.log(`[bench-boot] profile ${build}/${data}: ${out}`)
                results.push({ build, data, profile: sum, profileFirstFrame: pr.marks['first-frame'] })
            }
            page.close()
            await br.close()
            await srv.stop()
            await sleep(300)
            rmrf(root)
        }
    }
    // Table
    const conds = results.filter((r) => r.s)
    const header = ['단계(ms, 중앙값)', ...conds.map((c) => `${c.build}/${c.data}/${c.cache}${c.cpu > 1 ? `/cpu×${c.cpu}` : ''}`)]
    const row = (label, f, d = 0) => [label, ...conds.map((c) => fmt(f(c), d))]
    const rows = [
        row('서버 시작→첫 응답', (c) => c.serverReadyMs),
        row('HTML 응답 끝(responseEnd)', (c) => c.s.navResponseEnd),
        row('loadData 전 JS 받기 끝(마지막 응답)', (c) => c.s.entryJsLastEnd),
        row('bootstrap 모듈 평가(mark)', (c) => c.s.moduleEvaluated),
        row('domInteractive', (c) => c.s.domInteractive),
        row('loadData 시작(mark)', (c) => c.s.start),
        ...STEPS.map((k) => row(`· ${k}`, (c) => c.s[k], 1)),
        row('loaded(mark)', (c) => c.s.loaded),
        row('첫 프레임(mark)', (c) => c.s.firstFrame),
        row('FCP', (c) => c.s.fcp),
        row('loadData 전 JS(MB, 압축 푼 크기)', (c) => c.s.entryJsMB, 2),
        row('loadData 전 JS 파일 수', (c) => c.s.entryJsCount),
        row('첫 프레임 전 JS(MB)', (c) => c.s.jsBeforeFirstFrameMB, 2),
        row('ScriptDuration(CDP, 부팅+0.8 s)', (c) => c.s.script),
        row('V8CompileDuration', (c) => c.s.compile),
        row('Layout+Style', (c) => c.s.layout),
        row('JS 힙 사용(MB)', (c) => c.s.heapMB, 1),
        row('database.bin 받은 크기(KB)', (c) => c.s.dbKB),
        row('iframe 수', (c) => c.s.iframes),
        row('성공 회수', (c) => c.s.ok),
        row('외부 요청 시도', (c) => c.s.nonLocal),
    ]
    console.log('\n' + mdTable(header, rows))
    for (const c of conds.filter((c) => c.cache === 'warm' && c.cpu === 1)) console.log(`first boot ${c.build}/${c.data}: ${JSON.stringify(c.first)}; big scripts: ${JSON.stringify(c.bigScripts)}`)
    console.log(`cdn=${CDN}; non-local URLs the page asked for (never left the machine): ${JSON.stringify([...NONLOCAL])}`)
    if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1))
    process.exit(0)
}

main().catch((e) => { console.error(e); process.exit(1) })
