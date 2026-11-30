#!/usr/bin/env node
// G7: makes the frozen backup the golden backup test imports. Run once with the
// baseline server (0.7.4) and keep the output in the repo; later servers must
// import it and export the same frames (backup.golden.ts).
//
//   GOLDEN_APPROOT=... GOLDEN_SERVER_BIN=<0.7.4 server> PLAYWRIGHT_DIR=... \
//     node test/golden/fixtures/make-backup.mjs [--out test/golden/fixtures/backup]
//
// Content: the app itself (real UI on the baseline server) imports golden
// fixtures (cards with assets, a module with assets, a preset, a v3 plugin) and
// a short chat, then the server's /api/backup/export writes the .bin. All of it
// is generated data (fixtures/gen.mjs); no personal data.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildFixtures } from './gen.mjs'
import { openApp, sleep } from '../harness/app.mjs'
import { send, setFakeModel } from '../harness/chat.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const i = process.argv.indexOf('--out')
const OUT = path.resolve(i > 0 ? process.argv[i + 1] : path.join(HERE, 'backup'))
const fx = buildFixtures()
const by = (n) => fx.find((f) => f.name === n)
const b64 = (n) => by(n).bytes.toString('base64')

const app = await openApp('g7-make')
try {
    for (const n of ['max.charx', 'v2-card.png', 'v3.json', 'assembly.json']) {
        const r = await app.G((G, a) => G.importCard(a.name, a.b64), { name: n, b64: b64(n) })
        if (!r.added) throw new Error('import failed: ' + n + ' ' + JSON.stringify(r))
    }
    const m = await app.G((G, a) => G.importModuleFile(a.name, a.b64), { name: 'with-assets.risum', b64: b64('with-assets.risum') })
    await app.G((G, idx) => { const db = G.db(); db.enabledModules = [db.modules[idx].id] }, m.index)
    await app.G((G, a) => G.importPresetFile(a.name, a.b64), { name: 'golden.risup', b64: b64('golden.risup') })
    const plugin = fs.readFileSync(path.join(HERE, 'plugins/golden-v3-b.js'), 'utf-8')
    await app.page.evaluate((c) => globalThis.__risupostTest.importPlugin(c), plugin)
    // a real chat: typed and sent through the chat screen to the local fake upstream (so the app saves it its own way)
    await setFakeModel(app, false)
    const idx = await app.G((G) => G.db().characters.findIndex((c) => c.name === '조립이'))
    await app.G((G, i) => G.g.characters.changeChar(i), idx)
    await sleep(1500)
    await send(app, idx, '백업 시험 메시지 😀 사과', '백업 시험 답 **굵게**')
    await send(app, idx, '두 번째 메시지', '두 번째 답')
    const turns = await app.G((G, i) => { const c = G.db().characters[i]; return c.chats[c.chatPage].message.length }, idx)
    if (turns < 5) throw new Error('chat did not grow: ' + turns)
    await app.G((G) => G.g.globalApi.flushSaves())
    await sleep(7000) // server-side write debounce
    let token = null
    for (const pw of [crypto.createHash('sha256').update(app.password).digest('hex'), app.password]) {
        const r = await fetch(`http://127.0.0.1:${app.PORT}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw }) })
        if (r.ok) { token = (await r.json()).token; if (token) break }
    }
    if (!token) throw new Error('login failed')
    const res = await fetch(`http://127.0.0.1:${app.PORT}/api/backup/export`, { headers: { 'risu-auth': token } })
    if (!res.ok) throw new Error('export failed ' + res.status)
    const bin = Buffer.from(await res.arrayBuffer())
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'golden-0.7.4.bin'), bin)
    console.log(`[golden] wrote ${path.join(OUT, 'golden-0.7.4.bin')} (${bin.length} bytes, sha ${crypto.createHash('sha256').update(bin).digest('hex').slice(0, 16)})`)
} finally {
    await app.close()
}
