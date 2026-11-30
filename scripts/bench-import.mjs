#!/usr/bin/env node
// Large card import/export memory benchmark (0.8.0 W1). Synthetic files only
// (scripts/bench-gen-cards.mjs). Fresh server + browser per file, 127.0.0.1 only.
//
//   node scripts/bench-import.mjs [--files bench-10mb.charx,bench-100mb.charx,bench-300mb.charx,bench-50mb.risum]
//        [--cards <dir>] [--app <app root with a VITE_RISUPOST_TEST_HOOKS=1 build>]
//        [--heap-limit-mb 0] [--port 6421] [--cdp-port 6429] [--json out.json]
//        [--server <risupost-server.exe>] [--containers legacy]   (0.8.0: force the page-side unpack/pack path; default = whatever the server offers)
//
// Per file, through the app's own code paths:
//   .charx  import = characterCards.importCharacter() with the file given to its
//           file chooser (CDP) — the File object streams from disk like a user pick;
//           export-stream = exportCharacterCard(char, 'charx', {spec:'v3'}) with the
//           default LocalWriter (streamsaver → browser download);
//           export-memory = the same into a VirtualWriter (whole file in memory,
//           what a blob download does).
//   .risum  import = modules.importModule() (file chooser) then push to db.modules;
//           export = exportModuleLegacy(module) (builds the file in memory, downloadFile).
// Memory: JS heap (CDP Runtime.getHeapUsage, every 100 ms), renderer + browser +
// server process Working Set / private bytes (PowerShell, every 100 ms), peak
// during each step. --heap-limit-mb N passes --max-old-space-size=N to V8
// (limits the JS heap only; ArrayBuffers and the process are not limited).

import fs from 'node:fs'
import path from 'node:path'
import { args, fmt, packr, RISUSAVE_MAGIC, startServer, shellLogin, writeDb, startBrowser, connect, shellInjection, mdTable, rmrf, memSampler, W1, sleep } from './bench-lib.mjs'

const { opt } = args()
const CARDS = path.resolve(opt('cards', path.join(W1, 'cards')))
const FILES = opt('files', 'bench-10mb.charx,bench-100mb.charx,bench-300mb.charx,bench-50mb.risum').split(',')
const APP = path.resolve(opt('app', path.join(W1, 'app-hooks')))
const HEAP_LIMIT = Number(opt('heap-limit-mb', '0'))
const PORT = Number(opt('port', '6421'))
const CDP = Number(opt('cdp-port', '6429'))
const JSON_OUT = opt('json', '')
const TMP = path.join(W1, 'tmp-import')
const CONTAINERS = opt('containers', '')
const SERVER = opt('server', '') // risupost-server(.exe) to run (default: bench-lib DEFAULT_SERVER, the 0.7.4 copy)

async function step(page, sampler, expr, { timeoutMs = 900000, onTick } = {}) {
    await page.evaluate(`window.__bench = { done: false, err: null, result: null }; (async () => { ${expr} })().then((r) => { window.__bench.result = r ?? null; window.__bench.done = true }, (e) => { window.__bench.err = String(e?.stack ?? e).slice(0, 500); window.__bench.done = true }); true`)
    sampler.reset()
    let heapPeak = 0, heapStart = null
    const t0 = Date.now()
    let st
    for (;;) {
        const h = await page.send('Runtime.getHeapUsage').catch(() => null)
        if (h) { heapStart ??= h.usedSize; heapPeak = Math.max(heapPeak, h.usedSize) }
        st = await page.evaluate('window.__bench', 10000).catch(() => null)
        if (onTick) await onTick()
        if (st?.done) break
        if (Date.now() - t0 > timeoutMs) { st = { err: 'timeout' }; break }
        await sleep(100)
    }
    const ms = Date.now() - t0
    await sleep(300)
    return { ms, heapStartMB: heapStart / 1048576, heapPeakMB: heapPeak / 1048576, err: st?.err ?? null, result: st?.result ?? null, mem: sampler.snapshot() }
}

async function runFile(file) {
    const full = path.join(CARDS, file)
    const size = fs.statSync(full).size
    const root = path.join(TMP, `${path.basename(file)}-${Date.now()}`)
    const downloads = path.join(root, 'downloads')
    fs.mkdirSync(downloads, { recursive: true })
    const srv = await startServer({ ...(SERVER ? { exe: path.resolve(SERVER) } : {}), port: PORT, data: path.join(root, 'data'), appRoot: APP })
    const jwt = await shellLogin(PORT, srv.shellToken)
    await writeDb(PORT, jwt, Buffer.concat([RISUSAVE_MAGIC, packr().pack({ characters: [], didFirstSetup: true, language: 'ko', plugins: [], modules: [], personas: [], botPresets: [], botPresetsId: 0 })]))
    const extra = HEAP_LIMIT > 0 ? [`--js-flags=--max-old-space-size=${HEAP_LIMIT}`] : []
    const br = await startBrowser({ cdpPort: CDP, profile: path.join(root, 'profile'), extraArgs: extra })
    const bws = await connect(br.browserWs)
    await bws.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true })
    const dl = new Map()
    bws.on('Browser.downloadWillBegin', (p) => dl.set(p.guid, { name: p.suggestedFilename, state: 'started', t0: Date.now() }))
    bws.on('Browser.downloadProgress', (p) => { const d = dl.get(p.guid); if (d) { d.state = p.state; d.bytes = p.receivedBytes; if (p.state !== 'inProgress') d.t1 = Date.now() } })
    const page = await connect((await br.pageTarget()).webSocketDebuggerUrl)
    let crashed = null
    page.on('Inspector.targetCrashed', () => { crashed = 'renderer crashed' })
    page.on('Page.javascriptDialogOpening', () => page.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}))
    await page.send('Page.enable'); await page.send('Runtime.enable'); await page.send('Inspector.enable').catch(() => {})
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: shellInjection(srv.shellToken) })
    if (CONTAINERS === 'legacy') await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('risupost.containers', 'legacy') } catch {}" })
    await page.send('Page.setInterceptFileChooserDialog', { enabled: true })
    page.on('Page.fileChooserOpened', (p) => { page.send('DOM.setFileInputFiles', { files: [full], backendNodeId: p.backendNodeId }).catch((e) => console.error('setFileInputFiles', e.message)) })
    await page.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` })
    for (let i = 0; i < 300; i++) { await sleep(100); if (await page.evaluate(`!!globalThis.__risupostTest && performance.getEntriesByName('rp:boot:first-frame').length > 0`, 5000).catch(() => false)) break }
    await sleep(1500)
    const { processInfo } = await bws.send('SystemInfo.getProcessInfo')
    const renderers = processInfo.filter((p) => p.type === 'renderer').map((p) => p.id)
    const browserPid = processInfo.find((p) => p.type === 'browser')?.id
    const pids = [...renderers, browserPid, srv.proc.pid].filter(Boolean)
    const sampler = memSampler(pids)
    await sampler.ready()
    await sleep(500)
    const idle = sampler.snapshot()
    const out = { file, sizeMB: size / 1048576, heapLimit: HEAP_LIMIT, renderers, browserPid, serverPid: srv.proc.pid, idle, steps: {} }
    const G = `const g = await __risupostTest.golden(); const T = __risupostTest;`
    if (file.endsWith('.charx')) {
        out.steps.import = await step(page, sampler, `${G} const before = T.DBState.db.characters.length; await g.cards.importCharacter(); const c = T.DBState.db.characters.at(-1); return { added: T.DBState.db.characters.length - before, assets: (c?.emotionImages?.length ?? 0) + (c?.additionalAssets?.length ?? 0) }`)
        if (!crashed) {
            const t0 = Date.now()
            out.steps.exportStream = await step(page, sampler, `${G} const c = T.DBState.db.characters.at(-1); await g.cards.exportCharacterCard(c, 'charx', { spec: 'v3' }); return true`, {
                timeoutMs: Number(opt('stream-timeout-ms', '20000')), // streamsaver loads its helper page from jimmywarting.github.io: offline it never starts
            })
            // the page side ends before the browser finishes writing the download
            for (let i = 0; i < (out.steps.exportStream.err ? 0 : 600) && ![...dl.values()].some((d) => d.state === 'completed' || d.state === 'canceled'); i++) await sleep(100)
            const d = [...dl.values()].at(-1)
            out.steps.exportStream.download = d ? { state: d.state, MB: (d.bytes ?? 0) / 1048576, msFromStart: (d.t1 ?? Date.now()) - t0 } : null
        }
        if (!crashed) out.steps.exportMemory = await step(page, sampler, `${G} const c = T.DBState.db.characters.at(-1); const w = new g.globalApi.VirtualWriter(); await g.cards.exportCharacterCard(c, 'charx', { spec: 'v3', writer: w }); return { MB: w.buf.buffer.byteLength / 1048576 }`)
    } else {
        out.steps.import = await step(page, sampler, `${G} const before = T.DBState.db.modules?.length ?? 0; await g.modules.importModule(); const m = T.DBState.db.modules?.at(-1); return { added: (T.DBState.db.modules?.length ?? 0) - before, assets: m?.assets?.length ?? 0 }`)
        if (!crashed) {
            const t0 = Date.now()
            out.steps.export = await step(page, sampler, `${G} const m = T.DBState.db.modules.at(-1); const b = await g.modules.exportModuleLegacy(m, { alertEnd: false, saveData: true }); return { MB: b.byteLength / 1048576 }`)
            for (let i = 0; i < (out.steps.export.err ? 0 : 600) && ![...dl.values()].some((d) => d.state === 'completed' || d.state === 'canceled'); i++) await sleep(100)
            const d = [...dl.values()].at(-1)
            out.steps.export.download = d ? { state: d.state, MB: (d.bytes ?? 0) / 1048576, msFromStart: (d.t1 ?? Date.now()) - t0 } : null
        }
    }
    out.crashed = crashed
    out.containers = await page.evaluate('JSON.stringify(globalThis.__risupostContainers ?? null)', 5000).catch(() => null)
    sampler.stop()
    out.downloads = [...dl.values()]
    page.close(); bws.close()
    await br.close()
    await srv.stop()
    await sleep(500)
    rmrf(root)
    return out
}

const results = []
fs.mkdirSync(TMP, { recursive: true })
for (const f of FILES) {
    if (!fs.existsSync(path.join(CARDS, f))) { console.log(`[bench-import] missing ${f}; run scripts/bench-gen-cards.mjs first`); continue }
    const r = await runFile(f)
    results.push(r)
    const brief = Object.fromEntries(Object.entries(r.steps).map(([k, s]) => [k, { ms: s.ms, heapPeakMB: +s.heapPeakMB.toFixed(1), err: s.err, result: s.result, download: s.download }]))
    console.log(`[bench-import] ${f}: ${JSON.stringify(brief)}${r.crashed ? ' CRASHED' : ''}`)
    if (JSON_OUT) fs.appendFileSync(JSON_OUT + 'l', JSON.stringify(r) + '\n') // one line per file, written as soon as it is done
}
const rows = []
for (const r of results) {
    const rend = (snap, k) => r.renderers.reduce((a, pid) => a + (snap[pid]?.[k] ?? 0), 0)
    rows.push([r.file, '대기(로드 직후)', '—', '—', '—', fmt(rend(r.idle, 'lastWs')), fmt(rend(r.idle, 'lastPriv')), fmt(r.idle[r.browserPid]?.lastPriv), fmt(r.idle[r.serverPid]?.lastPriv), ''])
    for (const [k, s] of Object.entries(r.steps)) {
        rows.push([r.file, k, fmt(s.ms), fmt(s.heapStartMB, 1), fmt(s.heapPeakMB, 1), fmt(rend(s.mem, 'peakWs')), fmt(rend(s.mem, 'peakPriv')), fmt(s.mem[r.browserPid]?.peakPriv), fmt(s.mem[r.serverPid]?.peakPriv),
            (s.err ? `오류: ${s.err.slice(0, 80)}` : JSON.stringify(s.result ?? '')) + (s.download ? ` 내려받기 ${s.download.state} ${fmt(s.download.MB, 1)} MB ${fmt(s.download.msFromStart)} ms` : '')])
    }
    if (r.crashed) rows.push([r.file, '렌더러 종료', '', '', '', '', '', '', '', r.crashed])
}
console.log('\n' + mdTable(['파일', '단계', 'ms', 'JS 힙 시작 MB', 'JS 힙 최대 MB', '렌더러 WS 최대 MB', '렌더러 전용 최대 MB', '브라우저 전용 최대 MB', '서버 전용 최대 MB', '결과'], rows))
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1))
process.exit(0)
