#!/usr/bin/env node
// Chats with few but very large messages (0.8.0 chat-perf). Synthetic data only.
// Run through bench-chat.mjs:  node scripts/bench-chat.mjs --suite big [options]
//
//   --apps base[,fix]      app roots under .claude/scratch/0.8.0/chatperf/app-<name> (alternated per condition);
//                          "<name>+cv" also injects content-visibility:auto on message containers (CSS experiment)
//   --sizes 10,20,50,100   KB (UTF-8) per message        --msgs 30
//   --kinds mixed          prose|md|json|html|img|mixed (comma list)
//   --cpu 1[,4,6]          CDP CPU throttling rates      --width 1400 (docked panel; 900 = narrow, 400 = phone)
//   --steps open,reopen,switch,panel,tabs,drawer,append,edit,delmid,dellast,stream
//   --profile <step>       also take one CPU profile of that step (per condition)
//   --port 7011 --cdp-port 7019 --json out.json
//
// Each condition: a fresh server data folder + fresh browser profile, New
// RisuPost UI forced through localStorage, one character with two chats (a
// small one first, the big one selected).
import fs from 'node:fs'
import path from 'node:path'
import { args, median, fmt, packr, RISUSAVE_MAGIC, startServer, shellLogin, writeDb, startBrowser, connect, shellInjection, summarizeProfile, mdTable, rmrf, REPO, sleep } from './bench-lib.mjs'

const { opt } = args()
const ROOT = path.join(REPO, '.claude/scratch/0.8.0/chatperf')
const APPS = opt('apps', 'base').split(',')
const SIZES = opt('sizes', '10,20,50,100').split(',').map(Number)
const MSGS = Number(opt('msgs', '30'))
const KINDS = opt('kinds', 'mixed').split(',')
const CPUS = opt('cpu', '1').split(',').map(Number)
const WIDTH = Number(opt('width', '1400'))
const HEIGHT = Number(opt('height', '900'))
const STEPS = opt('steps', 'open,reopen,switch,panel,tabs,append,edit,delmid,dellast,stream').split(',')
const PROFILE = opt('profile', '')
const TRACE = opt('trace', '') // steps to record a timeline trace of (style / layout / paint / HTML parse / script totals)
const REPEAT = Number(opt('repeat', '3'))
const PORT = Number(opt('port', '7011'))
const CDP = Number(opt('cdp-port', '7019'))
const JSON_OUT = opt('json', '')
const NAME = '큰 메시지 벤치'
const WHEEL = Number(opt('wheel', '1500'))
const COMPAT = args().flag('compat')
const BOOT_WAIT = Number(opt('boot-wait', '2000'))

let seed = 7
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const words = ['그녀는', '창밖을', '바라보았다', 'the', 'quiet', 'evening', 'light', '바람이', '불었다', 'and', 'nothing', 'moved', '"안녕"', '하고', '말했다.', '*한숨*', '**정말로**', '그리고', '조용히', '웃었다.']
const sent = (n) => Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]).join(' ')
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAKklEQVR4nGNkYPjPgB0wMTAwMDAwMjIyMDAwMPxnYGBgYGBgZGRkYGBgAAA2XAQKSyyY3QAAAABJRU5ErkJggg=='
const bytes = (s) => Buffer.byteLength(s, 'utf8')

function block(kind, i, j) {
    switch (kind) {
        case 'prose': return sent(60 + Math.floor(rnd() * 60))
        case 'md': return [`### 장면 ${i}-${j}`, sent(30), `- **${sent(3)}** ${sent(8)}\n- *${sent(4)}* ${sent(6)}\n  - ${sent(5)}`, `> ${sent(14)}`, `| 항목 | 값 | 비고 |\n|---|---|---|\n| HP | ${j} | ${sent(3)} |\n| MP | ${j * 2} | ${sent(2)} |`, '`inline` ' + sent(10)].join('\n\n')
        case 'html': return [`[[장면|${sent(2)}|${sent(18)}]]`, `[[장면|${sent(1)}|${sent(12)}]]`, `[상태: 호감도 ${j % 100}] ((속마음: ${sent(5)}))`, sent(20)].join('\n')
        case 'img': return `${sent(40)}\n\n<img src="${PNG}" width="320" height="200" alt="삽화 ${i}-${j}">\n\n${sent(40)}`
        default: return sent(50)
    }
}
function jsonBody(i, target) {
    const items = []
    let s = ''
    for (let j = 0; bytes(s) < target - 200; j++) {
        items.push({ id: j, speaker: j % 2 ? '{{char}}' : '{{user}}', text: sent(14), mood: ['calm', 'angry', 'shy'][j % 3], effects: { bg: `scene_${j % 7}`, bgm: null, shake: j % 5 === 0 } })
        if (j % 10 === 0) s = '```json\n' + JSON.stringify({ turn: i, events: items }, null, 2) + '\n```'
    }
    return '```json\n' + JSON.stringify({ turn: i, events: items }, null, 2) + '\n```\n\n' + sent(20)
}
function message(kind, i, target) {
    if (kind === 'mixed') kind = ['prose', 'md', 'json', 'html', 'img'][i % 5]
    let body = ''
    if (kind === 'json') body = jsonBody(i, target)
    else { const parts = []; for (let j = 0; bytes(parts.join('\n\n')) < target; j++) parts.push(block(kind, i, j)); body = parts.join('\n\n') }
    if (COMPAT && i === 2) body = 'FARTOKEN' + 'Q7 ' + body
    if (COMPAT && i === 6) body = '<span style="position:absolute;right:6px;top:6px;font-size:9px" class="bench-deco">DECO</span>' + '\n\n' + body
    if (COMPAT && i === 4) body = '<div style="position:fixed;top:0;left:0;pointer-events:none;font-size:9px" class="bench-pinned">PINNED</div>' + '\n\n' + body
    const tag = (i === 0 ? '<span class="bench-start">S</span> ' : '') + body + `\n\n<span class="bench-me">.</span>` + (i === MSGS - 1 ? '<span class="bench-end">E</span>' : '')
    return tag
}
const regexes = [
    { comment: 'scene', in: '\\[\\[장면\\|([^|\\]]+)\\|([^\\]]+)\\]\\]', out: '<div class="bench-scene" style="border:1px solid #8884;border-radius:8px;padding:8px 12px;margin:6px 0;background:linear-gradient(#fff1,#0001)"><div class="bench-name" style="font-weight:700;display:flex;gap:6px"><span>◆</span><span>$1</span></div><div class="bench-line" style="padding-left:12px">$2</div></div>', type: 'editdisplay', flag: 'g', ableFlag: true },
    { comment: 'status', in: '\\[상태: 호감도 (\\d+)\\]', out: '<span class="bench-status" style="color:#e66">♥ $1</span>', type: 'editdisplay', flag: 'g', ableFlag: true },
    { comment: 'inner', in: '\\(\\(속마음: ([^)]+)\\)\\)', out: '<i class="bench-inner">$1</i>', type: 'editdisplay', flag: 'g', ableFlag: true },
    { comment: 'word', in: '(바람|창밖|evening)', out: '$1', type: 'editdisplay', flag: 'gu', ableFlag: true },
    { comment: 'look', in: '(?<=그녀는) (\\S+)', out: ' <b>$1</b>', type: 'editdisplay', flag: 'g', ableFlag: true },
]
function buildDb(kind, kb) {
    const target = kb * 1024
    const big = Array.from({ length: MSGS }, (_, i) => ({ role: i % 2 ? 'char' : 'user', data: message(kind, i, target), chatId: `bm-${i}`, time: 1700000000000 + i * 1000, saying: i % 2 ? 'cha-big' : undefined }))
    const small = Array.from({ length: 4 }, (_, i) => ({ role: i % 2 ? 'char' : 'user', data: 'small ' + sent(20) + (i === 3 ? ' <span class="bench-small-end">e</span>' : ''), chatId: `sm-${i}`, time: 1700000000000 + i * 1000 }))
    const ch = {
        chaId: 'cha-big', name: NAME, type: 'character', image: '', firstMessage: sent(30), desc: sent(400), personality: '', scenario: '',
        alternateGreetings: [], tags: [], chatPage: 1, chatFolders: [], emotionImages: [], additionalAssets: [], globalLore: [], customscript: regexes,
        backgroundHTML: '<style>.bench-scene{box-shadow:0 1px 3px #0003}.chattext p{margin:.4em 0}</style>',
        chats: [
            { id: 'chat-small', name: 'Small chat', message: small, note: '', localLore: [], lastDate: 1800000000000, fmIndex: -1, hypaV3Data: { summaries: [] } },
            { id: 'chat-big', name: 'Big chat', message: big, note: '', localLore: [], lastDate: 1800000000001, fmIndex: -1, hypaV3Data: { summaries: [] } },
        ],
        lastInteraction: 1800000000000,
    }
    const db = { characters: [ch], botPresets: [], botPresetsId: 0, modules: [], personas: [], pluginCustomStorage: {}, language: 'ko', didFirstSetup: true, ...(COMPAT ? { theme: 'standardRisu' } : {}) }
    const chatBytes = packr().pack(ch.chats[1]).length
    return { db, chatBytes, msgChars: big.reduce((a, m) => a + m.data.length, 0) }
}

// Page side: long tasks, DOM mutations per message container, quiet detection.
const PAGE_HELPERS = `
window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([e.startTime, e.duration]) }).observe({ type: 'longtask', buffered: true }) } catch {}
try { localStorage.setItem('risupost-ui-mode', 'new') } catch {}
window.__idb = []
try { const o = IDBFactory.prototype.open; IDBFactory.prototype.open = function (name, v) { const t = performance.now(); const r = o.call(this, name, v); r.addEventListener('success', () => window.__idb.push(['open', name, Math.round(t), Math.round(performance.now() - t)])); return r }
  const g = IDBObjectStore.prototype.get; IDBObjectStore.prototype.get = function (k) { const t = performance.now(); const r = g.call(this, k); const n = this.name; r.addEventListener('success', () => window.__idb.push(['get', n, Math.round(t), Math.round(performance.now() - t), String(k).slice(0, 40)])); return r } } catch {}
window.__bench = {
  async measure(action, done, { idleMs = 700, maxMs = 30000 } = {}) {
    let lastMut = 0; const touched = new Set(); let muts = 0
    const mo = new MutationObserver((recs) => { lastMut = performance.now(); for (const r of recs) { if (r.type !== 'childList') continue; muts++; const c = r.target.closest ? r.target.closest('.chat-message-container') : null; if (c) touched.add(c.getAttribute('data-msg-key') || c.getAttribute('x-hashed')) } })
    mo.observe(document.body, { childList: true, subtree: true })
    const t0 = performance.now()
    await action()
    let frame = null
    requestAnimationFrame(() => setTimeout(() => { frame = performance.now() - t0 }, 0))
    let seen = null
    const prog = []; let lastC = -1; let lastSk = -1; let newest = null; let tick = 0
    for (;;) {
      await new Promise((r) => setTimeout(r, 16))
      const now = performance.now()
      const c = (++tick % 6 === 0) ? document.querySelectorAll('.x-risu-bench-me').length : lastC; const sk = document.querySelectorAll('[data-offscreen-skip]').length; if (c !== lastC || sk !== lastSk) { prog.push([Math.round(now - t0), c, sk, document.querySelectorAll('.chat-message-container').length]); lastC = c; lastSk = sk }
      if (newest === null && document.querySelector('.x-risu-bench-end')) newest = now - t0
      if (seen === null && (!done || (tick % 3 === 0 && done()))) seen = now - t0
      const lastLt = window.__lt.filter(([s]) => s >= t0 - 1).reduce((a, [s, d]) => Math.max(a, s + d), 0)
      if (seen !== null && frame !== null && now - Math.max(lastMut, lastLt, t0) > idleMs) break
      if (now - t0 > maxMs) break
    }
    mo.disconnect()
    const after = window.__lt.filter(([s]) => s >= t0 - 1)
    const settled = Math.max(seen ?? 0, frame ?? 0, after.length ? Math.max(...after.map(([s, d]) => s + d)) - t0 : 0, lastMut ? lastMut - t0 : 0)
    return { frame, seen, settled, lt: after.length, ltSum: after.reduce((a, [, d]) => a + d, 0), ltMax: after.reduce((a, [, d]) => Math.max(a, d), 0), touched: touched.size, muts, newest, prog: prog.length > 40 ? [...prog.slice(0, 20), ...prog.slice(-20)] : prog }
  },
  stats() {
    return { nodes: document.getElementsByTagName('*').length, msgs: document.querySelectorAll('.chat-message-container').length, ends: document.querySelectorAll('.x-risu-bench-me').length, scenes: document.querySelectorAll('.x-risu-bench-scene').length, imgs: document.querySelectorAll('.chat-message-container img').length, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null }
  },
  chat() { const d = __risupostTest.DBState.db; const c = d.characters.find((x) => x.chaId === 'cha-big'); return { c, chat: c.chats[c.chatPage] } },
  clickText(t, needButton) { const els = [...document.querySelectorAll('button, a, [role=button], div, span, p, h1, h2, h3, li, strong')].filter((e) => e.offsetParent && (e.innerText || '').trim() === t); const leaf = els.filter((e) => !els.some((o) => o !== e && e.contains(o)) && (!needButton || e.closest('button, a, [role=button]'))); const el = leaf[0]; if (!el) throw new Error('not on screen: ' + t); (el.closest('button, a, [role=button]') || el).click() },
  allShown(n) { return document.querySelectorAll('.x-risu-bench-me').length >= n && !!document.querySelector('.x-risu-bench-end') },
}
`

// Totals (ms) of the renderer main thread's top-level work by kind.
function summarizeTrace(events) {
    const main = events.filter((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain').map((e) => `${e.pid}:${e.tid}`)
    const keep = new Set(['UpdateLayoutTree', 'Layout', 'Paint', 'PrePaint', 'Layerize', 'ParseHTML', 'FunctionCall', 'EvaluateScript', 'TimerFire', 'FireAnimationFrame', 'RunMicrotasks', 'v8.run', 'ParseAuthorStyleSheet', 'UpdateLayer', 'Commit', 'IntersectionObserverController::computeIntersections', 'ResizeObserverController::deliverObservations', 'ScheduleStyleRecalculation', 'InvalidateLayout', 'HitTest', 'Decode Image', 'ImageDecodeTask'])
    const tot = {}, counts = {}
    for (const e of events) {
        if (e.ph !== 'X' || !main.includes(`${e.pid}:${e.tid}`) || !keep.has(e.name)) continue
        tot[e.name] = (tot[e.name] ?? 0) + (e.dur ?? 0) / 1000; counts[e.name] = (counts[e.name] ?? 0) + 1
    }
    const layoutRoots = events.filter((e) => e.name === 'Layout' && e.ph === 'X' && main.includes(`${e.pid}:${e.tid}`)).map((e) => e.args?.endData?.layoutRoots?.length ?? null)
    const styleEls = events.filter((e) => e.name === 'UpdateLayoutTree' && e.ph === 'X' && main.includes(`${e.pid}:${e.tid}`)).map((e) => e.args?.elementCount ?? null).filter((x) => x != null)
    const big = events.filter((e) => (e.name === 'Layout' || e.name === 'UpdateLayoutTree') && e.ph === 'X' && main.includes(`${e.pid}:${e.tid}`) && (e.dur ?? 0) > 100000)
        .map((e) => [e.name, Math.round(e.dur / 1000), e.args?.elementCount ?? null, (e.args?.beginData?.stackTrace ?? e.args?.data?.stackTrace ?? []).slice(0, 4).map((f) => `${f.functionName}@${String(f.url).split('/').pop()}:${f.lineNumber}`).join(' < ')])
    return { big, ms: Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, +v.toFixed(1)]).sort((a, b) => b[1] - a[1])), counts, styleElements: styleEls.slice(0, 20) }
}

const CV_CSS = `;document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '.chat-message-container{content-visibility:auto;contain-intrinsic-size:auto 800px}'; document.head.appendChild(s) })`

function stepsExpr(step) {
    const N = MSGS
    const m = (action, done = 'null', o = '{}') => `(async () => window.__bench.measure(async () => { ${action} }, ${done}, ${o}))()`
    switch (step) {
        case 'open': case 'reopen':
            // the home list's row button; layouts without one (narrow/phone home) go through changeChar, what that row calls
            return m(`try { window.__bench.clickText(${JSON.stringify(NAME)}, true) } catch { const g = await __risupostTest.golden(); g.characters.changeChar(g.stores.DBState.db.characters.findIndex((c) => c.chaId === 'cha-big')) }`, `() => window.__bench.allShown(${N})`)
        case 'home':
            return `(async () => { (await __risupostTest.golden()).characters.deselectCharacter(); await new Promise((r) => setTimeout(r, 1500)); return true })()`
        case 'toSmall':
            return m(`(await __risupostTest.golden()).globalApi.changeChatTo(0)`, `() => !!document.querySelector('.x-risu-bench-small-end') && !document.querySelector('.x-risu-bench-end')`)
        case 'switch':
            return m(`(await __risupostTest.golden()).globalApi.changeChatTo(1)`, `() => window.__bench.allShown(${N})`)
        case 'panelToggle':
            return m(`const b = [...document.querySelectorAll('header.nu-topbar button[aria-pressed]')].at(-1); b.click()`)
        case 'sidebarToggle':
            // New UI left sidebar fold (Ctrl+B, 3ffb207e)
            return m(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', ctrlKey: true, bubbles: true, cancelable: true }))`)
        case 'drawerToggle':
            return m(`const b = document.querySelector('header.nu-topbar button[aria-expanded]'); if (!b) throw new Error('no drawer button'); b.click()`)
        case 'tab0': case 'tab1': case 'tab2':
            return m(`const t = document.querySelectorAll('.nu-inspector .nu-tab')[${step.at(-1)}]; if (!t) throw new Error('no tab'); t.click()`)
        case 'append':
            return m(`window.__bench.chat().chat.message.push({ role: 'user', data: 'bench append ' + Date.now() + ' <span class="bench-app">a</span>', chatId: 'ap' + Date.now(), time: Date.now() })`, `() => !!document.querySelector('.x-risu-bench-app')`)
        case 'edit':
            return m(`const x = window.__bench.chat().chat.message[${Math.floor(N / 2)}]; x.data = x.data + ' <span class="bench-edited">x</span>'`, `() => !!document.querySelector('.x-risu-bench-edited')`)
        case 'delmid':
            return m(`window.__bench.chat().chat.message.splice(5, 1)`)
        case 'dellast':
            return m(`window.__bench.chat().chat.message.pop()`)
        case 'stream':
            // A reply that grows by ~1 KB every 100 ms for 40 chunks (streaming optimization off, the default).
            return `(async () => { const ch = window.__bench.chat().chat; ch.message.push({ role: 'char', data: '', chatId: 'st' + Date.now(), time: Date.now(), saying: 'cha-big' }); await new Promise((r) => setTimeout(r, 1500)); const msg = ch.message[ch.message.length - 1]; const piece = ${JSON.stringify(sent(150))}; const t0 = performance.now(); window.__lt.length = 0; let text = ''; const gaps = []; for (let k = 0; k < 40; k++) { text += piece + '\\n\\n'; const a = performance.now(); msg.data = text; await new Promise((r) => setTimeout(r, 100)); gaps.push(performance.now() - a - 100) } const r = await window.__bench.measure(async () => { msg.data = text + ' <span class="bench-stream-end">z</span>' }, () => !!document.querySelector('.x-risu-bench-stream-end')); const lt = window.__lt.filter(([s]) => s >= t0); return { chunks: 40, wallMs: performance.now() - t0, lt: lt.length, ltSum: lt.reduce((a, [, d]) => a + d, 0), ltMax: lt.reduce((a, [, d]) => Math.max(a, d), 0), lagAvg: gaps.reduce((a, b) => a + b, 0) / gaps.length, final: r } })()`
    }
    throw new Error('unknown step ' + step)
}

// Wheel-scrolls the chat from the bottom to the top in 400 px steps (real
// input events, so the scroll keeper sees a user scroll) and checks that the
// message under the middle of the screen moves by exactly what was scrolled.
async function scrollUp(page) {
    const geo = await page.evaluate(`(() => { const s = document.querySelector('.default-chat-screen'); if (!s) return null; const r = s.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, h: r.height } })()`)
    if (!geo) return { error: 'no scroller' }
    const probe = `(() => { const s = document.querySelector('.default-chat-screen'); const mid = ${geo.top + geo.h / 2}; let best = null; for (const c of document.querySelectorAll('.chat-message-container')) { const r = c.getBoundingClientRect(); if (r.top <= mid && r.bottom >= mid) { best = { key: c.getAttribute('data-msg-key'), top: r.top }; break } } return { st: s.scrollTop, sh: s.scrollHeight, ch: s.clientHeight, best, skipped: document.querySelectorAll('[data-offscreen-skip]').length } })()`
    const steps = []
    let t0 = Date.now(); let lt0 = await page.evaluate('window.__lt.length')
    for (let k = 0; k < 150; k++) {
        const a = await page.evaluate(probe)
        await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: geo.x, y: geo.y, deltaX: 0, deltaY: -WHEEL })
        await sleep(220)
        const b = await page.evaluate(probe)
        const moved = a.best && b.best && a.best.key === b.best.key ? b.best.top - a.best.top : null
        const scrolled = a.st - b.st
        steps.push({ moved, scrolled, skippedBefore: a.skipped, skippedAfter: b.skipped, sh: b.sh })
        if (Math.abs(b.st - a.st) < 1 && k > 2) break
    }
    // jump: the anchor message moved by something other than what the scroll position changed by
    const jumps = steps.filter((x) => x.moved != null && Math.abs(x.moved - x.scrolled) > 2).map((x) => +(x.moved - x.scrolled).toFixed(1))
    // and against what the wheel asked for (a correction the user would see as a jump)
    const offWheel = steps.filter((x) => x.moved != null && Math.abs(x.scrolled - WHEEL) < 2 === false && Math.abs(x.moved - WHEEL) > 2).map((x) => [Math.round(x.moved), Math.round(x.scrolled)])
    const lt = await page.evaluate(`window.__lt.slice(${lt0})`)
    const containers = await page.evaluate(`document.querySelectorAll('.chat-message-container').length`)
    const atTop = await page.evaluate(`!!document.querySelector('.x-risu-bench-start') && (() => { const s = document.querySelector('.default-chat-screen'); const r = document.querySelector('.x-risu-bench-start').getBoundingClientRect(); const sr = s.getBoundingClientRect(); return r.top >= sr.top - 5 && r.top <= sr.bottom })()`)
    return { containers, atTop, offWheel: offWheel.length, offWheelSample: offWheel.slice(0, 8), steps: steps.length, wallMs: Date.now() - t0, jumps: jumps.length, jumpPx: jumps.slice(0, 10), shFirst: steps[0]?.sh, shLast: steps.at(-1)?.sh, lt: lt.length, ltSum: lt.reduce((x, [, d]) => x + d, 0), ltMax: lt.reduce((x, [, d]) => Math.max(x, d), 0) }
}

// Compatibility checks on the open chat (run with --compat, which also plants
// a search token in message 2 and a fixed-position element in message 4).
async function compatChecks(page) {
    const out = {}
    const ev = (x) => page.evaluate(x).catch((e) => ({ error: String(e.message).slice(0, 150) }))
    out.skippedNow = await ev(`document.querySelectorAll('[data-offscreen-skip]').length`)
    // a plugin measuring a far message's DOM
    out.farMeasure = await ev(`(() => { const el = document.querySelector('[data-chat-index="2"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { offsetHeight: el.offsetHeight, rectH: Math.round(r.height), scene: document.querySelector('[data-chat-index="2"] .x-risu-bench-scene')?.getBoundingClientRect().height ?? null } })()`)
    // fixed content in a far message: still drawn on screen, container not skipped
    out.pinned = await ev(`(() => { const p = document.querySelector('.x-risu-bench-pinned'); if (!p) return null; const r = p.getBoundingClientRect(); const c = p.closest('.chat-message-container'); return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), painted: getComputedStyle(p).visibility !== 'hidden' && r.width > 0, containerSkipped: c?.hasAttribute('data-offscreen-skip') ?? null } })()`)
    // browser find (window.find shares find-in-page's text search)
    out.find = await ev(`(() => { const s = document.querySelector('.default-chat-screen'); const before = s.scrollTop; const ok = window.find('FARTOKENQ7'); const sel = getSelection(); const node = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement); const r = node ? node.getBoundingClientRect() : null; const sr = s.getBoundingClientRect(); const res = { found: ok, idx: node?.closest('[data-chat-index]')?.getAttribute('data-chat-index') ?? null, scrolled: Math.round(before - s.scrollTop), inView: r ? r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1 : null }; sel.removeAllRanges(); return res })()`)
    // bookmark / jump to a message
    await ev(`(async () => { const s = document.querySelector('.default-chat-screen'); s.scrollTop = 0; await new Promise((r) => setTimeout(r, 300)); (await __risupostTest.golden()).stores.ScrollToMessageStore.value = 3; return true })()`)
    await sleep(7000)
    out.jump = await ev(`(() => { const s = document.querySelector('.default-chat-screen'); const el = document.querySelector('[data-chat-index="3"]'); if (!el) return null; const r = el.getBoundingClientRect(); const sr = s.getBoundingClientRect(); return { offsetFromTop: Math.round(r.top - sr.top) } })()`)
    // right-click menu on the message under the middle of the screen
    const c = await ev(`(() => { const s = document.querySelector('.default-chat-screen'); const r = s.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 3) } })()`)
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: type === 'mouseMoved' ? 'none' : 'right', clickCount: 1 })
    await sleep(400)
    out.menu = await ev(`(() => { const m = document.querySelector('.rp-menu[role=menu]'); const n = m ? m.querySelectorAll('[role^=menuitem]').length : 0; const under = document.elementFromPoint(${'${c.x}'}, ${'${c.y}'})?.closest('[data-chat-index]')?.getAttribute('data-chat-index') ?? null; return { open: !!m, items: n, msg: under } })()`.replaceAll('${c.x}', String(c.x)).replaceAll('${c.y}', String(c.y)))
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    // print: all messages present in the PDF
    try {
        const pdf = await page.send('Page.printToPDF', { printBackground: false })
        const buf = Buffer.from(pdf.data, 'base64')
        out.print = { kb: Math.round(buf.length / 1024), pages: (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length }
    } catch (e) { out.print = { error: String(e.message).slice(0, 100) } }
    return out
}

// Review checks (0.8.0 chat-perf phase 2): the "new message" button during a
// stream, a jump to a far message, the bottom button row, absolute decoration.
async function verifyChecks(page) {
    const out = {}
    const ev = (x, t) => page.evaluate(x, t).catch((e) => ({ error: String(e.message).slice(0, 200) }))
    // bottom button row on the newest (visible, long) message
    out.bottomRow = await ev(`(async () => { const seen = new Set(); for (let k = 0; k < 20; k++) { const c = document.querySelector('.chat-message-container'); seen.add(c ? c.querySelectorAll('[data-message-buttons="bottom"]').length : -1); await new Promise((r) => setTimeout(r, 100)) } const unskipped = [...document.querySelectorAll('.chat-message-container:not([data-offscreen-skip])')]; return { newestRowsSeen: [...seen], unskippedWithRow: unskipped.filter((c) => c.querySelector('[data-message-buttons="bottom"]')).length, unskipped: unskipped.length, allRows: document.querySelectorAll('[data-message-buttons="bottom"]').length } })()`)
    // absolute decoration (message 6): drawn where it would be without skipping
    out.deco = await ev(`(() => { const d = document.querySelector('.x-risu-bench-deco'); if (!d) return null; const c = d.closest('.chat-message-container'); const r = d.getBoundingClientRect(); const cr = c.getBoundingClientRect(); let p = d.parentElement, positioned = null; for (; p && p !== c; p = p.parentElement) if (getComputedStyle(p).position !== 'static') { positioned = p.className.slice(0, 40); break } return { containerSkipped: c.hasAttribute('data-offscreen-skip'), positionedAncestorInside: positioned, dx: Math.round(r.right - cr.right), dy: Math.round(r.top - cr.top) } })()`)
    // jump to message 3 from the bottom; where is it after 0.5 / 2 / 7 s
    out.jump = await ev(`(async () => { const s = document.querySelector('.default-chat-screen'); s.scrollTop = 0; await new Promise((r) => setTimeout(r, 1500)); (await __risupostTest.golden()).stores.ScrollToMessageStore.value = 3; const at = []; for (const ms of [500, 1500, 5000]) { await new Promise((r) => setTimeout(r, ms)); const el = document.querySelector('[data-chat-index="3"]'); const sr = s.getBoundingClientRect(); at.push(el ? Math.round(el.getBoundingClientRect().top - sr.top) : null) } return at })()`, 30000)
    // "new message" button while a long reply streams and the reader is far up
    out.newMessage = await ev(`(async () => {
        const db = __risupostTest.DBState.db; db.autoScrollToNewMessage = true; db.alwaysScrollToNewMessage = false
        const s = document.querySelector('.default-chat-screen'); const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        s.scrollTop = -(s.scrollHeight - s.clientHeight) + 50; await wait(1500)
        const ch = window.__bench.chat().chat
        ch.message.push({ role: 'char', data: 'NEWSTART ' + ${JSON.stringify(sent(80))}, chatId: 'nm' + Date.now(), time: Date.now(), saying: 'cha-big' })
        await wait(400)
        const msg = ch.message[ch.message.length - 1]; let text = msg.data
        for (let k = 0; k < 25; k++) { text += String.fromCharCode(10, 10) + ${JSON.stringify(sent(200))}; msg.data = text; await wait(120) }
        await wait(1500)
        const btn = [...document.querySelectorAll('button')].find((b) => b.className.includes('rounded-full') && b.className.includes('z-50') && b.offsetParent)
        if (!btn) return { error: 'no new-message button', skipped: document.querySelectorAll('[data-offscreen-skip]').length }
        btn.click(); await wait(800)
        const c = document.querySelector('.chat-message-container'); const sr = s.getBoundingClientRect(); const r = c.getBoundingClientRect()
        const startVisible = (() => { const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.nodeValue.includes('NEWSTART')) { const rg = document.createRange(); rg.selectNodeContents(n); const rr = rg.getBoundingClientRect(); return rr.top >= sr.top - 2 && rr.top <= sr.bottom } return null })()
        return { offsetFromTop: Math.round(r.top - sr.top), height: Math.round(r.height), startVisible, newestSkipped: c.hasAttribute('data-offscreen-skip') }
    })()`, 60000)
    return out
}

async function runCondition({ app, kind, kb, cpu }) {
    const { db, chatBytes, msgChars } = buildDb(kind, kb)
    const bin = Buffer.concat([RISUSAVE_MAGIC, packr().pack(db)])
    const root = path.join(ROOT, `run-${Date.now()}`)
    const [appDir, ...variants] = app.split('+')
    const srv = await startServer({ port: PORT, data: path.join(root, 'data'), appRoot: path.join(ROOT, `app-${appDir}`) })
    await writeDb(PORT, await shellLogin(PORT, srv.shellToken), bin)
    const br = await startBrowser({ cdpPort: CDP, profile: path.join(root, 'profile'), extraArgs: [`--window-size=${WIDTH},${HEIGHT}`] })
    const res = { app, kind, kb, cpu, width: WIDTH, chatKB: Math.round(chatBytes / 1024), msgChars, steps: {} }
    try {
        const page = await connect((await br.pageTarget()).webSocketDebuggerUrl)
        await page.send('Page.enable'); await page.send('Runtime.enable')
        await page.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false })
        await page.send('Page.addScriptToEvaluateOnNewDocument', { source: shellInjection(srv.shellToken) + ';' + PAGE_HELPERS + (variants.includes('cv') ? CV_CSS : '') + (variants.includes('measured') ? ";try { localStorage.setItem('risupost-chat-skip-offscreen', 'measured') } catch {}" : '') + (variants.includes('nocheck') ? ";window.__risupostNoPinnedRecheck = true" : '') })
        page.on('Page.javascriptDialogOpening', () => page.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}))
        const load = async () => {
            await page.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` })
            for (let i = 0; i < 400; i++) { await sleep(100); if (await page.evaluate(`performance.getEntriesByName('rp:boot:first-frame').length > 0 && !!globalThis.__risupostTest`, 5000).catch(() => false)) break }
            await sleep(BOOT_WAIT)
        }
        await load()
        if (cpu > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: cpu })
        const rec = async (name, expr, timeout = 120000) => {
            const prof = PROFILE.split(',').includes(name) && !res.steps[name]
            if (prof) { await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 250 }); await page.send('Profiler.start') }
            const tr = TRACE.split(',').includes(name) && !res.steps[name]
            const events = []
            if (tr) {
                page.on('Tracing.dataCollected', (p) => { events.push(...p.value) })
                await page.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.stack', 'blink.user_timing', 'disabled-by-default-devtools.timeline.invalidationTracking'] }, transferMode: 'ReportEvents' })
            }
            let r
            try { r = await page.evaluate(expr, timeout) } catch (e) { r = { error: String(e.message).slice(0, 200) } }
            if (tr) {
                const done = new Promise((ok) => page.on('Tracing.tracingComplete', ok))
                await page.send('Tracing.end'); await done
                r = { ...r, trace: summarizeTrace(events) }
                if (process.env.BENCH_RAW_TRACE) fs.writeFileSync(process.env.BENCH_RAW_TRACE, JSON.stringify(events))
            }
            if (prof) {
                const p = (await page.send('Profiler.stop')).profile
                const sum = summarizeProfile(p, { top: 40, match: [/^ParseMarkdown /, /^markParsing /, /^renderHighlightableMarkdown /, /^renderMarkdown /, /^risuChatParser /, /^processScriptFull /, /^trimMarkdown/, /^sanitize /, /^parseInlayAssets /, /^displaya /, /^updateChatBody /, /^infoFromMessages /, /^tokenize|^encode/, /^getBoundingClientRect/, /^parseFromString/, /^addMetadataToElement /, /^hashCode /] })
                fs.writeFileSync(path.join(ROOT, `profile-${app.replace('+', '_')}-${kind}-${kb}-cpu${cpu}-${name}.json`), JSON.stringify(sum, null, 1))
                r = { ...r, profile: { total: sum.totalMs, matched: sum.matched } }
            }
            ;(res.steps[name] ??= []).push(r)
            return r
        }
        const has = (s) => STEPS.includes(s)
        // first open right after boot (the big chat is a placeholder until opened)
        if (has('probe')) console.log('[probe]', JSON.stringify(await page.evaluate(`(() => { const els = [...document.querySelectorAll('*')].filter((e) => (e.innerText || '').trim() === ${JSON.stringify(NAME)}); return { w: innerWidth, layout: document.querySelector('.nu-root')?.dataset.layout, sel: __risupostTest.selectedChar(), els: els.map((e) => e.tagName + '.' + e.className + ' vis=' + !!e.offsetParent + ' btn=' + !!e.closest('button,a,[role=button]')).slice(0, 8) } })()`)))
        const resMark = await page.evaluate('performance.now()')
        await rec('open', stepsExpr('open'))
        res.idb = await page.evaluate(`window.__idb.filter((x) => x[2] >= ${resMark}).map((x) => [x[0], x[1], x[2] - Math.round(${resMark}), x[3], x[4]])`)
        res.openFetches = await page.evaluate(`performance.getEntriesByType('resource').filter((e) => e.startTime >= ${resMark} && e.name.includes('/api/')).map((e) => ({ url: new URL(e.name).pathname + new URL(e.name).search.slice(0, 40), at: Math.round(e.startTime - ${resMark}), ms: Math.round(e.duration), kb: Math.round((e.decodedBodySize || 0) / 1024) })).filter((e) => e.ms >= 5)`)
        res.afterOpen = await page.evaluate('window.__bench.stats()')
        if (has('restart')) {
            // app restarted: the chat is a placeholder again, its copy is in IndexedDB now
            for (let i = 0; i < REPEAT; i++) {
                await sleep(1500); await load(); if (cpu > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: cpu })
                const m0 = await page.evaluate('performance.now()')
                await rec('restartOpen', stepsExpr('open'))
                ;(res.restartIdb ??= []).push(await page.evaluate(`window.__idb.filter((x) => x[2] >= ${'${m0}'}).map((x) => [x[0], x[1], x[2] - Math.round(${'${m0}'}), x[3]])`.replaceAll('${m0}', String(m0))))
            }
        }
        if (has('panel')) for (let i = 0; i < REPEAT * 2; i++) { await sleep(400); await rec(i % 2 ? 'panelOpen' : 'panelClose', stepsExpr('panelToggle')) }
        if (has('tabs')) for (let i = 0; i < REPEAT; i++) for (const t of ['tab1', 'tab2', 'tab0']) { await sleep(400); await rec(t, stepsExpr(t)) }
        if (has('sidebar')) for (let i = 0; i < REPEAT * 2; i++) { await sleep(400); await rec(i % 2 ? 'sidebarOpen' : 'sidebarFold', stepsExpr('sidebarToggle')) }
        if (has('drawer')) for (let i = 0; i < REPEAT * 2; i++) { await sleep(400); await rec(i % 2 ? 'drawerClose' : 'drawerOpen', stepsExpr('drawerToggle')) }
        if (has('reopen')) for (let i = 0; i < REPEAT; i++) { await page.evaluate(stepsExpr('home')); await rec('reopen', stepsExpr('reopen')) }
        if (has('switch')) for (let i = 0; i < REPEAT; i++) { await sleep(400); await rec('toSmall', stepsExpr('toSmall')); await sleep(400); await rec('switch', stepsExpr('switch')) }
        for (const s of ['append', 'edit', 'dellast', 'delmid']) if (has(s)) { await sleep(800); await rec(s, stepsExpr(s)) }
        if (has('pinprobe')) { await sleep(5000); console.log('[pinprobe]', JSON.stringify(await page.evaluate(`(() => { const found = []; const walk = (rules, href) => { for (const r of rules) { if (r.style && r.selectorText) { const p = r.style.getPropertyValue('position'); if (p === 'fixed' || p === 'sticky') { let n = 0; try { n = [...document.querySelectorAll('.chat-message-container')].filter((c) => c.querySelector(r.selectorText)).length } catch {} if (n) found.push([r.selectorText.slice(0, 80), n, (href || 'inline').slice(-40)]) } } if (r.cssRules && r.cssRules.length) walk(r.cssRules, href) } }; for (const sh of document.styleSheets) { try { walk(sh.cssRules, sh.href) } catch {} } const inl = [...document.querySelectorAll('.chat-message-container [style]')].filter((e) => /position\s*:\s*(fixed|sticky)/i.test(e.getAttribute('style'))).map((e) => e.tagName + ':' + e.getAttribute('style').slice(0, 60)).slice(0, 5); return { skipped: document.querySelectorAll('[data-offscreen-skip]').length, containers: document.querySelectorAll('.chat-message-container').length, found, inl } })()`))) }
        if (has('verify')) { await sleep(1500); res.verify = await verifyChecks(page); console.log('[verify]', app, JSON.stringify(res.verify)) }
        if (has('compat')) { await sleep(1500); res.compat = await compatChecks(page) }
        if (has('scrollup')) { await sleep(800); res.steps.scrollup = [await scrollUp(page)] }
        if (has('stream')) { await sleep(800); await rec('stream', stepsExpr('stream'), 180000) }
        res.end = await page.evaluate('window.__bench.stats()')
        if (cpu > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: 1 })
        page.close()
    } finally {
        await br.close(); await srv.stop(); await sleep(300); rmrf(root)
    }
    return res
}

const pick = (arr, k) => median((arr ?? []).map((r) => r?.[k]))
function summarize(r) {
    const row = (name) => { const a = r.steps[name]; if (!a) return null; return `${fmt(pick(a, 'frame'))}/${pick(a, 'newest') != null ? fmt(pick(a, 'newest')) + '/' : ''}${fmt(pick(a, 'settled'))} (lt ${fmt(pick(a, 'ltSum'))}, re ${fmt(pick(a, 'touched'))})` }
    return row
}

export async function main() {
    const results = []
    const out = JSON_OUT || path.join(ROOT, `big-${Date.now()}.json`)
    for (const cpu of CPUS) for (const kind of KINDS) for (const kb of SIZES) for (const app of APPS) {
        const t = Date.now()
        const r = await runCondition({ app, kind, kb, cpu })
        results.push(r)
        fs.writeFileSync(out, JSON.stringify(results, null, 1))
        const row = summarize(r)
        console.log(`[big] ${app} ${kind} ${kb}KB cpu×${cpu} w${WIDTH} chat ${r.chatKB}KB (${Math.round((Date.now() - t) / 1000)} s) shown ${JSON.stringify(r.afterOpen)} compat ${JSON.stringify(r.compat)} fetches ${JSON.stringify(r.openFetches)} idb ${JSON.stringify(r.idb)} restartIdb ${JSON.stringify(r.restartIdb)}`)
        for (const k of Object.keys(r.steps)) {
            if (k === 'scrollup') { console.log(`   scrollup: ${JSON.stringify(r.steps.scrollup[0])}`); continue }
            if (k === 'stream') { const s = r.steps.stream[0]; console.log(`   stream: ${JSON.stringify(s && { ...s, final: s.final && { settled: s.final.settled, lt: s.final.ltSum } })}`); continue }
            console.log(`   ${k.padEnd(10)} frame/settled ${row(k)}  ${r.steps[k][0]?.error ?? ''}${r.steps[k][0]?.profile ? ' profile ' + JSON.stringify(r.steps[k][0].profile) : ''}${r.steps[k][0]?.trace ? ' trace ' + JSON.stringify(r.steps[k][0].trace) : ''}`)
        }
    }
    console.log(`[big] wrote ${out}`)
    const steps = [...new Set(results.flatMap((r) => Object.keys(r.steps)))].filter((s) => s !== 'stream' && s !== 'scrollup')
    console.log('\n' + mdTable(['app', 'kind', 'KB', 'cpu', ...steps, 'nodes', 'heapMB'], results.map((r) => [r.app, r.kind, r.kb, r.cpu, ...steps.map((s) => summarize(r)(s) ?? '—'), r.afterOpen?.nodes, r.afterOpen?.heapMB])))
}
