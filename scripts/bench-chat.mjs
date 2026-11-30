#!/usr/bin/env node
// Long chat rendering and save-side hash/patch cost (0.8.0 W1). Synthetic data.
//
//   node scripts/bench-chat.mjs --suite big [...]   (few very large messages; see bench-chat-big.mjs)
//   node scripts/bench-chat.mjs [--app <hooks build root>] [--msgs 600] [--regex 12]
//        [--runs 5] [--with-large] [--port 6431] [--cdp-port 6439] [--json out.json]
//
// Data: one character "긴 대화 벤치" with one chat of --msgs messages (markdown:
// headings, lists, bold/italic, code blocks, tables, quotes, long paragraphs)
// and --regex display regex scripts (editdisplay, some with capture groups),
// plus (--with-large) the 200×10×100 synthetic library of bench-db-data.mjs.
// Steps:
//   open   click the character on the home list → the last message's marker is
//          in the DOM; also click → end of the last long task (settled).
//          Each run reloads the page first. A CPU profile of one open is
//          summarized by function (use an unminified build for names:
//          TAURI_ENV_DEBUG=true VITE_RISUPOST_TEST_HOOKS=1).
//   save   one small edit (append a message / rename another character), then a
//          CPU profile of the next 6 s: time inside calculateHash, normalizeJSON,
//          RisuSavePatcher, the encoder and fetch.

import fs from 'node:fs'
import path from 'node:path'
import { args, median, fmt, packr, RISUSAVE_MAGIC, startServer, shellLogin, writeDb, startBrowser, connect, shellInjection, summarizeProfile, mdTable, rmrf, W1, sleep } from './bench-lib.mjs'

const { opt, flag } = args()
// --suite big: few, very large messages (all on screen) — scripts/bench-chat-big.mjs
if (opt('suite', '') === 'big') { await (await import('./bench-chat-big.mjs')).main(); process.exit(0) }
const APP = path.resolve(opt('app', path.join(W1, 'app-hooks-dev')))
const MSGS = Number(opt('msgs', '600'))
const REGEX = Number(opt('regex', '12'))
const RUNS = Number(opt('runs', '5'))
const PORT = Number(opt('port', '6431'))
const CDP = Number(opt('cdp-port', '6439'))
const WITH_LARGE = flag('with-large')
const JSON_OUT = opt('json', '')
const TMP = path.join(W1, 'tmp-chat')
const NAME = '긴 대화 벤치'
const START = 'BENCHSTART7f3a', END = 'BENCHEND9c21'

let seed = 11
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const words = ['그녀는', '창밖을', '바라보았다', 'the', 'quiet', 'evening', 'light', '바람이', '불었다', 'and', 'nothing', 'moved', '"안녕"', '하고', '말했다.', '*한숨*', '**정말로**']
const sent = (n) => Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]).join(' ')
function mdMessage(i) {
    const parts = []
    if (i % 7 === 0) parts.push(`## 장면 ${i}`)
    parts.push(sent(40 + Math.floor(rnd() * 80)))
    if (i % 3 === 0) parts.push(['- ' + sent(8), '- ' + sent(10), '  - ' + sent(6), '1. ' + sent(7)].join('\n'))
    if (i % 5 === 0) parts.push('```js\nconst x = ' + i + ';\nfunction f(a) { return a * 2 }\n```')
    if (i % 11 === 0) parts.push('| 항목 | 값 |\n|---|---|\n| HP | ' + i + ' |\n| MP | ' + (i * 2) + ' |')
    if (i % 4 === 0) parts.push('> ' + sent(15))
    parts.push(`[상태: 호감도 ${i % 100}] {{char}}는 ${sent(12)} ((속마음: ${sent(6)}))`)
    return parts.join('\n\n')
}
function longCharacter() {
    const message = Array.from({ length: MSGS }, (_, i) => ({ role: i % 2 ? 'char' : 'user', data: (i === 0 ? START + ' ' : '') + mdMessage(i) + (i === MSGS - 1 ? ' ' + END : ''), chatId: `lm-${i}`, time: 1700000000000 + i * 1000, saying: i % 2 ? 'cha-long' : undefined }))
    const regex = Array.from({ length: REGEX }, (_, i) => [
        { comment: `status ${i}`, in: '\\[상태: 호감도 (\\d+)\\]', out: '<span class="bench-status">♥ $1</span>', type: 'editdisplay', flag: 'g', ableFlag: true },
        { comment: `inner ${i}`, in: '\\(\\(속마음: ([^)]+)\\)\\)', out: '<i class="bench-inner">$1</i>', type: 'editdisplay', flag: 'g', ableFlag: true },
        { comment: `word ${i}`, in: `(바람|창밖|evening)${i}?`, out: '$1', type: 'editdisplay', flag: 'gu', ableFlag: true },
        { comment: `look ${i}`, in: '(?<=그녀는) (\\S+)', out: ' <b>$1</b>', type: 'editdisplay', flag: 'g', ableFlag: true },
    ][i % 4])
    return {
        chaId: 'cha-long', name: NAME, type: 'character', image: '', firstMessage: sent(30), desc: sent(200), personality: '', scenario: '',
        alternateGreetings: [], tags: [], chatPage: 0, chatFolders: [], emotionImages: [], additionalAssets: [], globalLore: [], customscript: regex,
        chats: [{ id: 'chat-long-0', name: 'Long chat', message, note: '', localLore: [], lastDate: 1800000000000, fmIndex: -1, hypaV3Data: { summaries: [] } }],
        lastInteraction: 1800000000000,
    }
}

async function main() {
    fs.mkdirSync(TMP, { recursive: true })
    let db
    if (WITH_LARGE) { const { buildDb } = await import('../server/rust/conformance/bench-db-data.mjs'); db = buildDb() } else db = { characters: [], botPresets: [], botPresetsId: 0, modules: [], personas: [], pluginCustomStorage: {}, language: 'ko' }
    db.characters.push(longCharacter())
    db.didFirstSetup = true
    const bytes = Buffer.concat([RISUSAVE_MAGIC, packr().pack(db)])
    const longChatBytes = packr().pack(db.characters.at(-1).chats[0]).length
    console.log(`[bench-chat] DB ${(bytes.length / 1048576).toFixed(1)} MB, ${db.characters.length} chars; long chat ${MSGS} msgs ${(longChatBytes / 1024).toFixed(0)} KB msgpack, ${REGEX} display regex`)
    const root = path.join(TMP, `run-${Date.now()}`)
    const srv = await startServer({ port: PORT, data: path.join(root, 'data'), appRoot: APP })
    await writeDb(PORT, await shellLogin(PORT, srv.shellToken), bytes)
    const br = await startBrowser({ cdpPort: CDP, profile: path.join(root, 'profile') })
    const page = await connect((await br.pageTarget()).webSocketDebuggerUrl)
    await page.send('Page.enable'); await page.send('Runtime.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: shellInjection(srv.shellToken) + `; window.__longTasks = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longTasks.push([e.startTime, e.duration]) }).observe({ type: 'longtask', buffered: true }) } catch {}` })
    page.on('Page.javascriptDialogOpening', () => page.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}))
    const load = async () => {
        await page.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` })
        for (let i = 0; i < 400; i++) { await sleep(100); if (await page.evaluate(`performance.getEntriesByName('rp:boot:first-frame').length > 0 && !!globalThis.__risupostTest`, 5000).catch(() => false)) break }
        await sleep(2500)
    }
    const openExpr = `(async () => {
        const els = [...document.querySelectorAll('button, a, [role=button], div, span, p, h1, h2, h3, li')].filter((e) => e.offsetParent && (e.innerText || '').trim() === ${JSON.stringify(NAME)});
        const leaf = els.filter((e) => !els.some((o) => o !== e && e.contains(o)));
        const el = leaf[0]; if (!el) return { error: 'character not on screen', text: document.body.innerText.slice(0, 200) };
        const target = el.closest('button, a, [role=button]') || el;
        window.__longTasks = [];
        const t0 = performance.now(); target.click();
        const seen = await new Promise((res) => { const t = () => { if (document.body.textContent.includes(${JSON.stringify(END)})) res(performance.now() - t0); else if (performance.now() - t0 > 60000) res(null); else setTimeout(t, 5) }; t() });
        await new Promise((r) => setTimeout(r, 2500));
        const after = window.__longTasks.filter(([s]) => s >= t0);
        const settled = after.length ? Math.max(...after.map(([s, d]) => s + d)) - t0 : seen;
        const longSum = after.reduce((a, [, d]) => a + d, 0);
        const startShown = document.body.textContent.includes(${JSON.stringify(START)});
        const statusEls = document.querySelectorAll('.bench-status').length; const txt = document.body.textContent; const hearts = txt.split('♥').length - 1; const rawStatus = txt.split('[상태:').length - 1; const msgEls = txt.split('{{char}}').length - 1;
        const nodes = document.getElementsByTagName('*').length;
        return { seen, settled, longTasks: after.length, longSum, startShown, statusEls, hearts, rawStatus, nodes, heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null };
    })()`
    const opens = []
    for (let i = 0; i < RUNS; i++) {
        await load()
        opens.push(await page.evaluate(openExpr, 90000))
        console.log(`[bench-chat] open ${i}: ${JSON.stringify(opens.at(-1))}`)
    }
    // Profile one open.
    await load()
    await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 200 }); await page.send('Profiler.start')
    const pOpen = await page.evaluate(openExpr, 90000)
    const openProfile = summarizeProfile((await page.send('Profiler.stop')).profile, { top: 30, match: [/^ParseMarkdown /, /^renderMarkdown /, /^renderHighlightableMarkdown /, /^risuChatParser /, /^processScriptFull /, /^parseAdditionalAssets /, /^parseInlayAssets /, /^sanitize /, /^decodeRisuSave |^decode /, /^trimMarkdown /, /^(parse|tokenize|render) .*markdown-it/i] })
    fs.writeFileSync(path.join(W1, 'profile-chat-open.json'), JSON.stringify({ pOpen, openProfile }, null, 1))
    // Save cost: two kinds of edits, each followed by a 6 s profile window.
    const saves = {}
    const edits = {
        appendMessage: `const c = __risupostTest.DBState.db.characters.find((x) => x.chaId === 'cha-long'); c.chats[c.chatPage ?? 0].message.push({ role: 'user', data: 'bench edit ' + Date.now(), chatId: 'e' + Date.now(), time: Date.now() })`,
        renameOther: `const c = __risupostTest.DBState.db.characters[0]; c.name = c.name + '!'`,
    }
    for (const [k, expr] of Object.entries(edits)) {
        await sleep(3000)
        await page.send('Profiler.start')
        const t0 = Date.now()
        await page.evaluate(`(() => { ${expr}; return true })()`)
        await sleep(6000)
        const prof = (await page.send('Profiler.stop')).profile
        saves[k] = summarizeProfile(prof, { top: 25, match: [/^calculateHash /, /^normalizeJSON /, /^RisuSavePatcher|^(set|hash|diff|patch|computePatch|createPatch)\b/, /^diffArrayWithIdGuard /, /^encode|RisuSaveEncoder|^pack /, /^saveDb /, /^fetch /, /^safeStructuredClone |^structuredClone /] })
        saves[k].windowMs = Date.now() - t0
        console.log(`[bench-chat] save ${k}: matched ${JSON.stringify(saves[k].matched)}`)
    }
    fs.writeFileSync(path.join(W1, 'profile-chat-save.json'), JSON.stringify(saves, null, 1))
    const m = (k) => median(opens.map((o) => o?.[k]))
    console.log('\n' + mdTable(['항목', '값(중앙값)'], [
        ['클릭→마지막 메시지 DOM에 있음(ms)', fmt(m('seen'))], ['클릭→마지막 긴 작업 끝(ms)', fmt(m('settled'))], ['긴 작업 수 / 합(ms)', `${fmt(m('longTasks'))} / ${fmt(m('longSum'))}`],
        ['첫 메시지도 DOM에 있음', String(opens.map((o) => o?.startShown))], ['정규식 표시 결과 요소 수', fmt(m('statusEls'))], ['DOM 요소 수', fmt(m('nodes'))], ['JS 힙(MB)', fmt(m('heapMB'), 1)],
    ]))
    console.log(`open profile (one run, seen ${fmt(pOpen?.seen)} ms): inclusive top: ${JSON.stringify(openProfile.inclusiveTop.slice(0, 20))}`)
    console.log(`open profile by script: ${JSON.stringify(openProfile.byUrl.slice(0, 10))}`)
    for (const [k, s] of Object.entries(saves)) console.log(`save ${k}: total sampled ${s.totalMs} ms; inclusive top: ${JSON.stringify(s.inclusiveTop.slice(0, 15))}`)
    if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ opens, pOpen, openProfile, saves }, null, 1))
    page.close(); await br.close(); await srv.stop(); await sleep(300); rmrf(root)
    process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
