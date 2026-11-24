// Generation abort / failure regression harness (0.6.0): Rust server on a
// throwaway data folder + headless chromium (playwright-core). Every request
// leaving 127.0.0.1 is blocked; proxy hops go only to the local fake model.
//
// Needs a front-end built with the test hooks:
//   VITE_RISUPOST_TEST_HOOKS=1 pnpm exec vite build --outDir <ROOT>/approot/dist
//   (copy package.json into <ROOT>/approot), then
//   GEN_ABORT_ROOT=<ROOT> PLAYWRIGHT_DIR=<dir with node_modules/playwright-core> //   CHROME=<chromium or headless-shell exe> node abort-matrix.mjs [case,case...]
// Ports: GEN_ABORT_PORT (default 6221) and +1 for the fake model.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const HERE = path.dirname(fileURLToPath(import.meta.url))
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || HERE, 'noop.js'))('playwright-core')
export const SCRATCH = process.env.GEN_ABORT_ROOT || path.join(HERE, '.run')
export const PORT = Number(process.env.GEN_ABORT_PORT || 6221), MOCK = PORT + 1
const BIN = process.env.RUST_BIN || path.join(HERE, '../../target/release/risupost-server' + (process.platform === 'win32' ? '.exe' : ''))
const CHROME = process.env.CHROME || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe')
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const blocked = []
const allowedTarget = (u) => { try { const x = new URL(u); return x.hostname === '127.0.0.1' && Number(x.port) === MOCK } catch { return false } }

export async function startAll({ viewport = { width: 1440, height: 900 }, touch = false } = {}) {
  const root = path.join(SCRATCH, 'run-' + Date.now())
  const data = path.join(root, 'data'); fs.mkdirSync(data, { recursive: true })
  const env = { ...process.env, PORT: String(PORT), POCKETRISU_HOST: '127.0.0.1', POCKETRISU_APP_ROOT: path.join(SCRATCH, 'approot'),
    RISU_UPDATE_CHECK: 'false', RISU_TUNNEL_DISABLED: 'true', RISUPOST_DEFAULT_DATA_DIR: data, RISUPOST_EXIT_ON_STDIN_CLOSE: '1', POCKETRISU_SYNC_INTERVAL_MS: String(864e5) }
  const mock = spawn(process.execPath, [path.join(HERE, 'fake-model.mjs'), String(MOCK)], { stdio: ['ignore', 'pipe', 'pipe'] })
  const srv = spawn(BIN, [], { cwd: data, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let srvLog = ''; srv.stdout.on('data', (c) => { srvLog += c }); srv.stderr.on('data', (c) => { srvLog += c })
  for (let i = 0; i < 300; i++) { try { await fetch(`http://127.0.0.1:${PORT}/api/test_auth`); break } catch { await sleep(50) } }
  const browser = await chromium.launch({ executablePath: CHROME, headless: true })
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', deviceScaleFactor: 1 })
  await ctx.route('**/*', async (route) => {
    const req = route.request(); const u = req.url()
    if (u.startsWith('data:') || u.startsWith('blob:')) return route.continue()
    if (u.startsWith(`http://127.0.0.1:${MOCK}/`)) return route.continue()
    if (!u.startsWith(`http://127.0.0.1:${PORT}/`)) { blocked.push(req.method() + ' ' + u.slice(0, 100)); return route.abort('blockedbyclient') }
    const p = new URL(u).pathname
    if (/^\/(proxy2?|hub-proxy)(\/|$)/.test(p)) {
      const h = req.headers()['risu-url']; const target = h ? decodeURIComponent(h) : decodeURIComponent(p.replace(/^\/proxy2?\//, ''))
      if (!allowedTarget(target)) { blocked.push('proxy ' + target.slice(0, 100)); return route.abort('blockedbyclient') }
    }
    if (p === '/api/model-jobs' && req.method() === 'POST') {
      let t = ''; try { t = JSON.parse(req.postData() || '{}').targetUrl || JSON.parse(req.postData() || '{}').url } catch {}
      if (!allowedTarget(t)) { blocked.push('job ' + String(t).slice(0, 100)); return route.abort('blockedbyclient') }
    }
    if (p.startsWith('/proxy-stream-jobs') && req.method() === 'POST') {
      let t = ''; try { const b = JSON.parse(req.postData() || '{}'); t = b.url || b.targetUrl } catch {}
      if (!allowedTarget(t)) { blocked.push('sjob ' + String(t).slice(0, 100)); return route.abort('blockedbyclient') }
    }
    return route.continue()
  })
  const page = await ctx.newPage()
  const consoleErr = []
  page.on('console', (m) => { if (m.type() === 'error') consoleErr.push(m.text().slice(0, 200)) })
  page.on('pageerror', (e) => consoleErr.push('pageerror ' + String(e).slice(0, 200)))
  page.on('dialog', (d) => d.accept().catch(() => {}))
  const cleanup = async () => {
    try { await browser.close() } catch {}
    try { srv.stdin.end(); await Promise.race([new Promise((r) => srv.once('exit', r)), sleep(8000)]); if (srv.exitCode === null) srv.kill() } catch {}
    try { mock.kill() } catch {}
    try { fs.rmSync(root, { recursive: true, force: true }) } catch {}
  }
  return { page, ctx, browser, srv, mock, root, consoleErr, cleanup, srvLog: () => srvLog }
}

export const txt = (page) => page.evaluate(() => document.body.innerText).catch(() => '')
export async function clickText(page, re) {
  return page.evaluate((src) => { const re = new RegExp(src)
    const els = [...document.querySelectorAll('button, a, [role=button], div, span, p, h1, h2, h3, li, label')].filter((e) => e.offsetParent && re.test((e.innerText || '').trim()))
    const leaf = els.filter((e) => !els.some((o) => o !== e && e.contains(o))); const el = leaf[0]; if (!el) return false
    const b = el.closest('button, a, [role=button], label') || el; b.scrollIntoView(); b.click(); return (b.innerText || '').trim().slice(0, 60) }, re)
}
export async function waitText(page, re, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { if (new RegExp(re).test(await txt(page))) return true; await sleep(250) } return false }

/** First run → new start → one character, its chat open. */
export async function firstRun(page) {
  const pw = crypto.randomBytes(9).toString('base64url')
  await page.goto(`http://127.0.0.1:${PORT}/`); await sleep(5000)
  let t = await txt(page)
  if (/Set your password|비밀번호/.test(t)) { await page.locator('input').first().fill(pw); await clickText(page, '^(Confirm|확인)$'); await sleep(5000) }
  await clickText(page, '^새로 시작$'); await sleep(2500)
  await page.waitForFunction(() => !!globalThis.__risupostTest, null, { timeout: 20000 })
  await clickText(page, '^새 캐릭터 만들기/가져오기$'); await sleep(1500)
  await clickText(page, '^(새 캐릭터 생성|새 캐릭터 만들기|Create New Character)$'); await sleep(3000)
  return pw
}
