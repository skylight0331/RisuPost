// Build with VITE_RISUPOST_TEST_HOOKS=1 and run with --app <parent of dist>.
// Tests the production parser, scripts and module collectors on a synthetic library.
// No external provider calls or real DB. See bench-lib.mjs for isolation.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { args, median, packr, RISUSAVE_MAGIC, startServer, shellLogin, writeDb, startBrowser, connect, shellInjection, rmrf, sleep } from './bench-lib.mjs'

const { opt, flag } = args()
const count = Number(opt('msgs', 5000))
const modules = Number(opt('modules', 40))
const repeat = Number(opt('repeat', 8))
if (!Number.isSafeInteger(repeat) || repeat < 1 || repeat > 4096 || repeat * count > 2_000_000) throw Error('Invalid --repeat or fixture too large')
const runs = Number(opt('runs', 5))
const pluginCount = Number(opt('plugins', 0))
const pluginKiB = Number(opt('plugin-kib', 512))
if (!Number.isSafeInteger(pluginCount) || !Number.isSafeInteger(pluginKiB) || pluginCount < 0 ||
    pluginCount > 64 || pluginKiB < 1 || pluginCount * pluginKiB > 65536) throw Error('Expected up to 64 plugins / 64 MiB total')
// Only run generated fixture code, never installed plugins or real storage.
// Exercise the same srcdoc escaping as a plugin with a large HTML template.
const plugins = Array.from({length:pluginCount}, (_,i) => {
    const item = '<li class="entry">fixture text</li>\n'
    const body = item.repeat(Math.ceil(pluginKiB * 1024 / item.length)).slice(0, pluginKiB * 1024)
    const command = 'const template=' + JSON.stringify(body) + ';parent.postMessage({__rpSyntheticReady:' + i + ',size:template.length},"*");'
    return {name:'Fixture-' + i, enabled:true, version:'3.0', arguments:{}, realArg:{}, argMeta:{}, customLink:[], script:command}
})
function diagnostics() {
    if (window !== window.top) return
    const tasks = []
    const fixtures = {}
    globalThis.__rpBoot = { fixtures, tasks }
    window.addEventListener('message', e => {
        const id = e.data?.__rpSyntheticReady
        if (Number.isInteger(id)) fixtures[id] = { size:e.data.size, ms:Math.round(performance.now()) }
    })
    if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
        new PerformanceObserver(entries => {
            for (const r of entries.getEntries()) tasks.push({start: Math.round(r.startTime), ms:Math.round(r.duration)})
        }).observe({ type:'longtask', buffered:true })
    }
}
const port = Number(opt('port', 7041))
const cdpPort = Number(opt('cdp-port', port + 1))
const appRoot = path.resolve(opt('app', '.'))
const out = opt('json', '')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'risupost-history-'))
const marker = '끝됐습니다762'
const list = Array.from({length: modules}, (_, n) => ({
    id: 'm-' + n, name: 'Module ' + n,
    lorebook: Array.from({length: 32}, (_, i) => ({key: 'key' + i, content: 'A quiet summer evening. '.repeat(20), comment: 'Lore ' + i})),
    assets: Array.from({length: 32}, (_, i) => ['sample-' + n + '-' + i, 'assets/empty', 'png']),
    regex: [{in: 'never-matches-' + n, out: 'scene', type: 'editdisplay', flag: 'g<order 1>', ableFlag: true}],
}))
const messages = Array.from({length: count}, (_, i) => ({
    chatId: 'mid-' + i, role: i % 2 ? 'char' : 'user', time: 1700000000000 + i,
    data: '마을 광장 뒤편에서 모닥불이 타오르고 있었다. On the long way home we passed a hill. '.repeat(repeat)
        + i + (i % 4 === 0 ? ' {{char}}' : '') + (i === count - 1 ? marker : ''),
}))
const character = {
    chaId: 'cha-long', name: '긴 대화 실험실', type: 'character', image: '', firstMessage: 'Hi', desc: 'Large character'.repeat(1200),
    personality: '', scenario: '', alternateGreetings: [], tags: [], chatPage: 0, chatFolders: [],
    emotionImages: [], additionalAssets: [], globalLore: [], customscript: [], triggerscript: [],
    chats: [{ id: 'chat-long', name: 'Long chat', message: messages, note: '', localLore: [], lastDate: 1800000000000,
        fmIndex: -1, hypaV3Data: { summaries: [] } }], lastInteraction: 1800000000000,
}
const db = { characters: [character], botPresets: [], botPresetsId: 0, modules: list, enabledModules: list.map(x => x.id),
    ...(plugins.length ? { plugins } : {}), personas: [], pluginCustomStorage: {}, language: 'ko', didFirstSetup: true }
const bytes = Buffer.concat([RISUSAVE_MAGIC, packr().pack(db)])
let server, browser, page
async function ready(condition) {
    for (let i = 0; i < 300; i++) {
        if (await page.evaluate(condition, 5000).catch(() => false)) return
        await sleep(100)
    }
    throw new Error('Timed out ' + condition + ' ' + await page.evaluate('document.body.innerText.slice(0, 300)'))
}
async function patchWorkload(runs) {
    const { globalApi } = await globalThis.__risupostTest.golden()
    const db = globalThis.__risupostTest.DBState.db
    if (!await globalApi.flushSaves()) throw Error('Initial checkpoint failed')
    performance.setResourceTimingBufferSize(4096)
    performance.clearResourceTimings()
    const patches = [], waits = []
    for (let i = 0; i <= runs; i++) {
        const started = performance.now()
        db.username = 'fixture-user-' + i
        await Promise.resolve()
        if (!await globalApi.flushSaves()) throw Error('Checkpoint failed')
        const finished = performance.now()
        await new Promise(r => setTimeout(r, 80))
        const patch = performance.getEntriesByType('resource')
            .find(e => new URL(e.name).pathname === '/api/patch' && e.startTime >= started)
        if (!patch) throw Error('No patch for setting ' + i)
        if (i) {
            patches.push(+(patch.startTime - started).toFixed(2))
            waits.push(+(finished - started).toFixed(2))
        }
    }
    return { patches, waits }
}
async function workload() {
    const { parser, scripts, modules, database } = await globalThis.__risupostTest.golden()
    const char = database.getShownCharacter()
    const chat = char.chats[char.chatPage]
    const samples = {}
    let sum = 0
    let t = performance.now()
    for (const msg of chat.message) sum += parser.risuChatParser(msg.data, {chara: char, runVar: true}).length
    samples.parseMs = performance.now() - t
    t = performance.now()
    for (let i = 0; i < 100; i++) sum += modules.getModuleLorebooks().length + modules.getModuleAssets().length
    samples.collectMs = performance.now() - t
    t = performance.now()
    let i = 0
    for (const msg of chat.message.slice(-1000)) sum += (await scripts.processScriptFull(char, msg.data, 'editprocess', i++)).data.length
    samples.editMs = performance.now() - t
    return { ...samples, sum, modules: modules.getModules().length, messages: chat.message.length }
}
try {
    server = await startServer({port, data: path.join(temp, 'db'), appRoot})
    await writeDb(port, await shellLogin(port, server.shellToken), bytes)
    browser = await startBrowser({cdpPort, profile: path.join(temp, 'profile')})
    page = await connect((await browser.pageTarget()).webSocketDebuggerUrl)
    await page.send('Page.enable')
    if (flag('phone')) await page.send('Emulation.setDeviceMetricsOverride', {width:390, height:840, deviceScaleFactor:1, mobile:true})
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: shellInjection(server.shellToken) })
    if (plugins.length) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + diagnostics.toString() + ')()' })
    if (flag('profile')) {
        await page.send('Profiler.enable')
        await page.send('Profiler.setSamplingInterval', { interval: 500 })
        await page.send('Profiler.start')
    }
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' })
    await ready('!!globalThis.__risupostTest && document.body.innerText.includes("긴 대화 실험실")')
    let boot
    if (plugins.length) {
        await ready('Object.keys(__rpBoot.fixtures).length === ' + plugins.length)
        await sleep(300)
        boot = await page.evaluate(`(() => {
            const { fixtures, tasks } = __rpBoot
            const measured = Object.fromEntries(performance.getEntriesByType("measure").filter(e => e.name.startsWith("rp:boot:")).map(e=>[e.name.slice(8),Math.round(e.duration)]))
            const last = Math.max(...Object.values(fixtures).map(f=>f.ms))
            return { fixtures, last, tasks, measured, longestMs: Math.max(0,...tasks.map(t=>t.ms)) }
        })()`)
        if (Object.values(boot.fixtures).some(f=>f.size !== pluginKiB * 1024)) throw Error('Wrong plugin fixture size')
        console.log('All ' + plugins.length + ' frames ready after ' + boot.last + ' ms, longest main-thread task ' + boot.longestMs + ' ms')
    }
    await sleep(1000)
    if (flag('profile')) {
        const {profile} = await page.send('Profiler.stop')
        if (out) fs.writeFileSync(out + '.cpuprofile', JSON.stringify(profile))
    }
    await page.evaluate('(() => { const el = document.querySelector("button[data-cha-id=cha-long],.nu-continue button") ?? [...document.querySelectorAll("*")].find(e => e.offsetParent && e.innerText?.trim() === "긴 대화 실험실"); (el.closest("button,[role=button],a") || el).click() })()')
    await ready('document.body.innerText.includes("' + marker + '")')
    await sleep(1500)
    const command = '(' + workload.toString() + ')()'
    const warm = await page.evaluate(command)
    if (warm.modules !== modules || warm.messages !== count) throw new Error('Wrong fixture ' + JSON.stringify(warm))
    const records = []
    for (let i = 0; i < runs; i++) {
        const record = await page.evaluate(command)
        if (record.sum !== warm.sum) throw new Error('Unstable output')
        records.push(record)
        await sleep(150)
    }
    const result = { count, modules, runs, bytes: bytes.length, sum: warm.sum, ...(boot ? { boot, pluginCount, pluginKiB } : {}),
        medians: Object.fromEntries(['parseMs', 'collectMs', 'editMs'].map(key => [key, median(records.map(x => x[key]))])), records }
    if (flag('save')) {
        const { patches, waits } = await page.evaluate('(' + patchWorkload.toString() + ')(' + runs + ')')
        result.save = { patches, waits, toRequestMs:median(patches), toAckMs:median(waits) }
    }
    if (flag('window') || flag('capture')) {
        const {testWindow, testCapture} = await import('./bench-history-workflows.mjs')
        if (flag('window')) result.window = await testWindow(page)
        if (flag('capture')) result.capture = await testCapture(page, temp, flag('cancel'))
    }
    if (out) fs.writeFileSync(out, JSON.stringify(result, null, 2))
    console.log(result)
} catch (error) {
    console.error(error)
    process.exitCode = 1
} finally {
    page?.close()
    await browser?.close()
    await server?.stop()
    rmrf(temp)
    process.exit(process.exitCode ?? 0)
}
