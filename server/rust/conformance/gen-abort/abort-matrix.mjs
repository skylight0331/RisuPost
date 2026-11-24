// Abort / failure / navigation matrix. Each case: configure model -> send -> act -> measure release and re-send.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startAll, firstRun, sleep, txt, blocked, PORT, MOCK, SCRATCH, clickText } from './harness.mjs'
const HERE = path.dirname(fileURLToPath(import.meta.url))
const ONLY = (process.argv[2] || '').split(',').filter(Boolean)
const OUT = process.env.MATRIX_OUT || path.join(SCRATCH, 'matrix.json')
const h = await startAll()
const { page } = h
const results = []
const T = (fn, arg) => page.evaluate(fn, arg)

async function setCustom(model, streaming = true) {
  await T(([m, s, port]) => { const db = globalThis.__risupostTest.DBState.db
    db.aiModel = 'reverse_proxy'; db.subModel = 'reverse_proxy'; db.forceReplaceUrl = `http://127.0.0.1:${port}/v1/chat/completions`
    db.proxyRequestModel = 'custom'; db.customProxyRequestModel = m; db.useStreaming = s; db.proxyKey = 'test' }, [model, streaming, MOCK])
}
// v2-level plugin provider in the main window (no iframe)
async function setPlugin(kind) {
  await T((k) => { const X = globalThis.__risupostTest; const db = X.DBState.db
    const wait = (ms, sig) => new Promise((r, j) => { const t = setTimeout(r, ms); if (sig) sig.addEventListener('abort', () => { clearTimeout(t); j(new DOMException('aborted', 'AbortError')) }, { once: true }) })
    const fns = {
      'stream-honor': async (arg, sig) => ({ success: true, content: new ReadableStream({ async start(c) { try { for (let i = 0; i < 60; i++) { await wait(250, sig); c.enqueue('조각' + i + ' ') } c.close() } catch (e) { c.error(e) } } }) }),
      'stream-ignore': async () => ({ success: true, content: new ReadableStream({ async start(c) { for (let i = 0; i < 5; i++) { await wait(250); c.enqueue('조각' + i + ' ') } } }) }),
      'stream-ignore-nocancel': async () => { let i = 0; return { success: true, content: new ReadableStream({ async pull(c) { if (i < 5) { await wait(250); c.enqueue('조각' + (i++) + ' ') } else await new Promise(() => {}) } }) } },
      'full-honor': async (arg, sig) => { await wait(4000, sig); return { success: true, content: '한 번에 온 답변 입니다 여기 있어요' } },
      'full-ignore': async () => { await new Promise(() => {}) },
      'full-slow-ignore': async () => { await wait(15000); return { success: true, content: '늦게 온 답변' } },
      'throws': async () => { await wait(500); throw new Error('plugin provider boom') },
      'fail': async () => { await wait(500); return { success: false, content: 'provider said no' } },
    }
    X.pluginV2.providers.set('test-' + k, fns[k])
    db.aiModel = 'custom'; db.subModel = 'custom'; db.currentPluginProvider = 'test-' + k }, kind)
}
const state = () => T(() => ({ g: globalThis.__risupostTest.generating(), cards: globalThis.__risupostTest.generationCards.items.map(c => ({ phase: c.phase, chars: c.receivedChars, model: c.model, bytes: c.receivedBytes, words: c.words, est: c.estimatedTokens })) }))
const msgCount = () => T(() => { const X = globalThis.__risupostTest; const c = X.DBState.db.characters[X.selectedChar()]; return c.chats[c.chatPage].message.length })
async function send(text = '안녕') {
  const ta = page.locator('textarea:visible').last(); await ta.fill(text)
  await page.locator('.button-icon-send:visible').first().click({ timeout: 5000 })
}
const stopBtn = () => page.locator('button[aria-labelledby="cancel"]:visible').first()
async function waitIdle(ms = 30000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await state().catch(() => null); if (s && s.g.length === 0) return Date.now() - t0; await sleep(100) } return -1 }
async function responsive() { const t0 = Date.now(); return Promise.race([page.evaluate(() => 1).then(() => Date.now() - t0), sleep(5000).then(() => -1)]) }
async function apiOk() { const t0 = Date.now(); try { const r = await Promise.race([fetch(`http://127.0.0.1:${PORT}/api/test_auth`).then(r => r.status), sleep(5000).then(() => 'timeout')]); return `${r} ${Date.now() - t0}ms` } catch (e) { return 'err ' + e.message } }
async function dismissAlerts() {
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^(확인|OK|닫기|모두 허용)$/.test(b.innerText.trim()) && b.offsetParent) b.click() }).catch(() => {})
}
// permission dialogs of the v3 test plugin: allow all whenever one shows
setInterval(() => { page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^모두 허용$/.test(b.innerText.trim()) && b.offsetParent) b.click() }).catch(() => {}) }, 400)
async function setV3(name) { await T((n) => { const db = globalThis.__risupostTest.DBState.db; db.aiModel = 'pluginmodel:::' + n; db.subModel = 'pluginmodel:::' + n }, name) }
async function resend() {
  await setCustom('fast-sse', true)
  const before = await msgCount(); const t0 = Date.now()
  try { await send('다시 보내기') } catch (e) { return { error: 'send button not available: ' + e.message.slice(0, 80) } }
  await sleep(300)
  const started = (await state()).g.length > 0
  const idle = await waitIdle(20000)
  const after = await msgCount()
  return { started, idleMs: idle, grew: after - before, ms: Date.now() - t0 }
}
async function runCase(name, prepare, act, { stopAt = 1500, after } = {}) {
  if (ONLY.length && !ONLY.includes(name)) return
  const r = { name }
  try {
    await waitIdle(5000)
    await dismissAlerts()
    await prepare()
    await send('중단 시험 ' + name)
    await sleep(stopAt)
    r.during = await state()
    const t0 = Date.now()
    r.act = await act()
    r.releaseMs = await waitIdle(name.includes('nostop') ? 75000 : 30000); r.releaseFromAct = r.releaseMs < 0 ? -1 : Date.now() - t0
    r.cardAfter = (await state()).cards
    r.mainThread = await responsive(); r.api = await apiOk()
    r.screen = ((await txt(page)).match(/[^\n]*(오류|Error|error|강제|멈추)[^\n]{0,80}/)?.[0] || '').slice(0, 140)
    await dismissAlerts(); await sleep(500)
    if (after) await after()
    r.resend = await resend()
    await sleep(1500)
    r.cardEnd = (await state()).cards
  } catch (e) { r.error = e.message.slice(0, 200) }
  // leave nothing running for the next case
  if ((await state().catch(() => ({ g: [] }))).g.length) { await clickStop(); r.leftover = await waitIdle(12000) }
  console.log(JSON.stringify(r)); results.push(r)
  fs.writeFileSync(OUT, JSON.stringify(results, null, 1))
}
const clickStop = async () => { try { await stopBtn().click({ timeout: 2000 }); return 'stop' } catch { return 'no-stop-button' } }
const none = async () => 'none'

try {
  await firstRun(page)
  await runCase('custom-stream-stop', () => setCustom('slow-sse'), clickStop)
  await runCase('custom-full-stop', () => setCustom('full', false), clickStop)
  await runCase('custom-hang-stop', () => setCustom('hang'), clickStop)
  await runCase('custom-cut', () => setCustom('cut'), none, { stopAt: 500 })
  await runCase('custom-error', () => setCustom('error'), none, { stopAt: 500 })
  await runCase('custom-reason-stop', () => setCustom('reason'), clickStop)
  await runCase('plugin-stream-honor-stop', () => setPlugin('stream-honor'), clickStop)
  await runCase('plugin-stream-ignore-stop', () => setPlugin('stream-ignore'), clickStop)
  await runCase('plugin-stream-ignore-nocancel-stop', () => setPlugin('stream-ignore-nocancel'), clickStop, { stopAt: 2500 })
  await runCase('plugin-stream-ignore-nostop', () => setPlugin('stream-ignore'), none, { stopAt: 3000 })
  await runCase('plugin-full-honor-stop', () => setPlugin('full-honor'), clickStop)
  await runCase('plugin-full-ignore-stop', () => setPlugin('full-ignore'), clickStop)
  await runCase('plugin-full-slow-ignore-stop', () => setPlugin('full-slow-ignore'), clickStop)
  await runCase('plugin-throws', () => setPlugin('throws'), none, { stopAt: 300 })
  await runCase('plugin-fail', () => setPlugin('fail'), none, { stopAt: 300 })
  // 0.5.0 deferred plugin write inside an awaited hook (chat output listener)
  await runCase('hook-deferred-write', async () => {
    await setCustom('fast-sse')
    await T(() => { const X = globalThis.__risupostTest
      globalThis.__hookRan = 0
      const l = async (ev) => { globalThis.__hookRan++; const chat = JSON.parse(JSON.stringify(ev.chat)); chat.note = 'x' + Date.now(); await X.applyPluginChatWrite(ev.characterIndex, ev.chatIndex, chat); globalThis.__hookRan += 10 }
      globalThis.__hookL = l; X.pluginV2.chatOutput.add(l) })
  }, none, { stopAt: 4000, after: () => T(() => { globalThis.__risupostTest.pluginV2.chatOutput.delete(globalThis.__hookL) }) })
  await runCase('hook-deferred-write-stop', async () => {
    await setCustom('fast-sse')
    await T(() => { const X = globalThis.__risupostTest
      const l = async (ev) => { const chat = JSON.parse(JSON.stringify(ev.chat)); chat.note = 'y'; await X.applyPluginChatWrite(ev.characterIndex, ev.chatIndex, chat) }
      globalThis.__hookL = l; X.pluginV2.chatOutput.add(l) })
  }, clickStop, { stopAt: 4000, after: () => T(() => { globalThis.__risupostTest.pluginV2.chatOutput.delete(globalThis.__hookL) }) })
  await runCase('hook-beforeRequest-hang-stop', async () => {
    await setCustom('fast-sse')
    await T(() => { const X = globalThis.__risupostTest; const f = async (m) => { await new Promise(() => {}); return m }; globalThis.__hookB = f; X.pluginV2.replacerbeforeRequest.add(f) })
  }, clickStop, { stopAt: 1500, after: () => T(() => { globalThis.__risupostTest.pluginV2.replacerbeforeRequest.delete(globalThis.__hookB) }) })
  await runCase('hook-output-script-hang-stop', async () => {
    await setCustom('slow-sse')
    await T(() => { const X = globalThis.__risupostTest; const f = async (c) => { await new Promise(() => {}); return c }; globalThis.__hookS = f; X.pluginV2.editoutput.add(f) })
  }, clickStop, { stopAt: 2000, after: () => T(() => { globalThis.__risupostTest.pluginV2.editoutput.delete(globalThis.__hookS) }) })
  await runCase('chat-switch-during-stream', async () => {
    await setCustom('slow-sse')
    await T(() => { const X = globalThis.__risupostTest; const c = X.DBState.db.characters[X.selectedChar()]
      if (c.chats.length < 2) c.chats.push({ ...JSON.parse(JSON.stringify(c.chats[0])), id: 'second-' + Date.now(), name: 'Chat 2', message: [] }) })
  }, async () => { await T(() => { const X = globalThis.__risupostTest; const c = X.DBState.db.characters[X.selectedChar()]; c.chatPage = 1 }); return 'switched' },
  { stopAt: 1500, after: () => T(() => { const X = globalThis.__risupostTest; const c = X.DBState.db.characters[X.selectedChar()]; c.chatPage = 0 }) })
  await runCase('send-spam-then-stop', () => setCustom('slow-sse'), async () => {
    for (let i = 0; i < 5; i++) { await page.locator('textarea:visible').last().fill('연타 ' + i).catch(() => {}); await page.keyboard.press('Enter').catch(() => {}); await sleep(80) }
    return clickStop()
  })
  await runCase('hook-output-listener-hang-nostop', async () => {
    await setCustom('fast-sse')
    await T(() => { const X = globalThis.__risupostTest; const l = async () => { await new Promise(() => {}) }; globalThis.__hookL = l; X.pluginV2.chatOutput.add(l) })
  }, none, { stopAt: 2000, after: () => T(() => { globalThis.__risupostTest.pluginV2.chatOutput.delete(globalThis.__hookL) }) })
  if (ONLY.some((n) => n.startsWith('v3-'))) {
    const code = fs.readFileSync(path.join(HERE, 'v3-test-plugin.js'), 'utf8').replaceAll('127.0.0.1:6222', '127.0.0.1:' + MOCK)
    console.log('install', await T((c) => globalThis.__risupostTest.importPlugin(c).then(String).catch((e) => 'err ' + e), code))
    await sleep(6000)
    console.log('providers', await T(() => [...globalThis.__risupostTest.pluginV2.providers.keys()]))
  }
  await runCase('v3-stream-honor-stop', () => setV3('v3-stream-honor'), clickStop)
  await runCase('v3-stream-ignore-stop', () => setV3('v3-stream-ignore'), clickStop)
  await runCase('v3-full-honor-stop', () => setV3('v3-full-honor'), clickStop)
  await runCase('v3-full-ignore-stop', () => setV3('v3-full-ignore'), clickStop)
  await runCase('v3-fetch-whole', () => setV3('[PM] v3-fetch-whole (Local 1)'), async () => { const s = []; for (let i = 0; i < 8; i++) { s.push((await state()).cards.slice(-1)[0]); await sleep(1000) } return JSON.stringify(s.map(c => c && (c.phase + ':' + c.model + ':' + c.bytes))) }, { stopAt: 500 })
  await runCase('v3-fetch-whole-stop', () => setV3('[PM] v3-fetch-whole (Local 1)'), clickStop, { stopAt: 3000 })
  await runCase('v3-listener-deferred-write', async () => {
    await setCustom('fast-sse')
    await T(() => { const X = globalThis.__risupostTest; const c = X.DBState.db.characters[X.selectedChar()]; c.chats[c.chatPage].name = 'DEFER' })
  }, none, { stopAt: 4000, after: () => T(() => { const X = globalThis.__risupostTest; const c = X.DBState.db.characters[X.selectedChar()]; const n = c.chats[c.chatPage].note; c.chats[c.chatPage].name = 'Chat'; return n }).then((n) => console.log('listener write applied note =', n)) })
  await runCase('reload-during-stream', () => setCustom('slow-sse'), async () => {
    await page.reload(); await page.waitForFunction(() => !!globalThis.__risupostTest, null, { timeout: 20000 }); await sleep(3000)
    if (!(await page.locator('textarea:visible').count())) { await clickText(page, '^(Unnamed|이름 없음)$'); await sleep(3000) }
    return 'reloaded' })
} finally {
  console.log('blocked', JSON.stringify(blocked.filter(b => !/katex|fonts.g|rsyumi/.test(b)).slice(0, 10)))
  console.log('console errors', JSON.stringify(h.consoleErr.filter(e => !/BLOCKED_BY_CLIENT|serviceWorker|400/.test(e)).slice(0, 15)))
  await h.cleanup()
  process.exit(0)
}
