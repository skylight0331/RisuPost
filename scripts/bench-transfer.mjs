// Run with a built dist/, a release server and RP_PW as in bench-story.mjs.
// Only synthetic files are used. Each run starts a new server, browser profile and library.
// node scripts/bench-transfer.mjs --repeat 3 --cards 100 --rooms 3 --messages 24
import { strict as assert } from 'node:assert'
import { mkdtemp, rm, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import os from 'node:os'
import { args, median, packr, RISUSAVE_MAGIC, shellInjection, shellLogin, startServer, writeDb } from './bench-lib.mjs'

const { opt, flag } = args()
const { chromium, webkit } = createRequire(import.meta.url)(process.env.RP_PW ?? 'playwright')
const count = Number(opt('cards', 100)),
    rooms = Number(opt('rooms', 3)),
    messages = Number(opt('messages', 24))
const repeat = Number(opt('repeat', 3)),
    port = Number(opt('port', 17926))
for (const n of [count, rooms, messages, repeat]) assert.ok(Number.isSafeInteger(n) && n > 0)
const root = await mkdtemp(path.join(os.tmpdir(), 'rp-transfer-bench-'))
const folder = path.join(root, 'source')
const source = path.join(folder, 'risuai-local.sqlite3')
const testDb = {
    characters: [],
    modules: [],
    botPresets: [],
    botPresetsId: 0,
    enabledModules: [],
    username: '테스트',
    language: 'ko',
    didFirstSetup: true,
    aiModel: 'echo_model',
    subModel: 'echo_model',
    echoMessage: '테스트',
    plugins: [],
    pluginCustomStorage: {},
    personas: [],
    zoomsize: 100
}
const mediaKb = Number(opt('media-kb', 0)),
    chars = Number(opt('chars', 0))
const fork = opt('fork', 'sea')
assert.ok(['sea', 'nest', 'split', 'bard', 'risu'].includes(fork))
assert.ok(Number.isSafeInteger(mediaKb) && mediaKb >= 0 && Number.isSafeInteger(chars) && chars >= 0)
const extra = flag('media') || mediaKb ? count : 0
const padding = ' 등대 끝에 자리한 항구에서 다시 만나기로 약속했다.'.repeat(Math.ceil(chars / 16)).slice(0, chars)
const inlays = flag('inlays') ? count * rooms : 0
const imageId = (index) => '8c40f34a-370e-4262-932a-' + String(index).padStart(12, '0')
const content = (id, i) => {
    const text = '등대에서 다시 맞이한 아침 ' + id + ' / ' + i + padding
    if (!inlays || i !== 0) return text
    const [card, room] = id.slice(1).split('-').map(Number)
    return text + ' {{inlay::' + imageId(card * rooms + room) + '}}'
}
const digest = (data) => createHash('sha256').update(data).digest('hex')
const expectedImages = new Set()
const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+pUy0AAAAASUVORK5CYII=',
    'base64'
)
async function write(relative, data) {
    const file = path.join(folder, relative)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, typeof data === 'string' ? data : JSON.stringify(data))
}

async function seedOther() {
    const nest = fork === 'nest' || fork === 'split'
    const db = nest ? new DatabaseSync(source) : null
    const characters = [],
        personas = [],
        modules = []
    try {
        if (db)
            db.exec(`BEGIN;
            CREATE TABLE meta(key,value); INSERT INTO meta VALUES('activeGeneration','"active"');
            CREATE TABLE characters(generation,character_id,name,image,configured_index,compact_detail,PRIMARY KEY(generation,character_id));
            CREATE TABLE conversations(generation,character_id,conversation_id,name,configured_index,message_count,compact_detail,PRIMARY KEY(generation,character_id,conversation_id));
            CREATE TABLE messages(generation,character_id,conversation_id,message_index,message_id,value,PRIMARY KEY(generation,character_id,conversation_id,message_index));
            CREATE TABLE message_page_indexes(generation,character_id,conversation_id,page_start,message_count,PRIMARY KEY(generation,character_id,conversation_id,page_start));
            CREATE TABLE library_roots(generation,raw_value);
            CREATE TABLE root_fields(generation,field,kind,value);
            CREATE TABLE root_members(generation,field,member,value,PRIMARY KEY(generation,field,member));`)
        const msg = db?.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?)')
        for (let i = 0; i < count; i++) {
            const owner = 'c' + i,
                image = i < extra ? 'assets/' + i + '.png' : ''
            const persona = { id: 'p' + i, name: '화자 ' + i, personaPrompt: '화자 설명 ' + i, icon: image }
            const mod = { id: 'm' + i, name: '모듈 ' + i, description: '설명 ' + i }
            personas.push(persona)
            modules.push(mod)
            const card = { name: '인물 ' + i, chaId: owner, image, type: 'character' }
            const chats = []
            if (db)
                db.prepare('INSERT INTO characters VALUES(?,?,?,?,?,?)').run(
                    'active',
                    owner,
                    card.name,
                    image,
                    i,
                    JSON.stringify(card)
                )
            if (fork === 'bard') {
                await write('personas/' + persona.id + '.json', persona)
                await write('modules/' + mod.id + '.json', mod)
                await write('characters/' + owner + '/metadata.json', card)
            }
            for (let j = 0; j < rooms; j++) {
                const id = 'r' + i + '-' + j
                const chat = { id, name: '기록 ' + id, bindedPersona: persona.id }
                const rows = Array.from({ length: messages }, (_, t) => ({
                    chatId: id + '-' + t,
                    role: t % 2 ? 'user' : 'char',
                    data: content(id, t)
                }))
                if (db) {
                    db.prepare('INSERT INTO conversations VALUES(?,?,?,?,?,?,?)').run(
                        'active',
                        owner,
                        id,
                        chat.name,
                        j,
                        messages,
                        JSON.stringify(chat)
                    )
                    db.prepare('INSERT INTO message_page_indexes VALUES(?,?,?,?,?)').run(
                        'active',
                        owner,
                        id,
                        0,
                        messages
                    )
                    for (const [t, row] of rows.entries())
                        msg.run('active', owner, id, t, row.chatId, JSON.stringify(row))
                } else if (fork === 'bard') {
                    const dir = 'characters/' + owner + '/chats/' + id + '/'
                    await write(dir + 'metadata.json', chat)
                    await write(dir + 'messages.jsonl', rows.map((row) => JSON.stringify(row)).join('\n') + '\n')
                    chats.push({ ...chat, messageCount: messages })
                } else chats.push({ ...chat, message: rows })
            }
            characters.push(fork === 'bard' ? { id: owner, chats } : { ...card, chats })
        }
        if (db) {
            const split = fork === 'split'
            db.prepare('INSERT INTO library_roots VALUES(?,?)').run(
                'active',
                split ? null : JSON.stringify({ personas, modules })
            )
            if (split)
                for (const [key, values] of Object.entries({ personas, modules })) {
                    db.prepare('INSERT INTO root_fields VALUES(?,?,?,?)').run(
                        'active',
                        key,
                        2,
                        Buffer.from(JSON.stringify(values.map((v) => v.id)))
                    )
                    for (const v of values)
                        db.prepare('INSERT INTO root_members VALUES(?,?,?,?)').run(
                            'active',
                            key,
                            v.id,
                            Buffer.from(JSON.stringify(v))
                        )
                }
            db.exec('COMMIT')
        } else if (fork === 'bard') {
            await write('index/sidebar.json', {
                characters,
                collections: { personas: personas.map((v) => v.id), modules: modules.map((v) => v.id) }
            })
        } else await write('database/database.bin', { characters, personas, modules })
    } finally {
        db?.close()
    }
}

async function seed() {
    if (inlays) {
        await mkdir(path.join(folder, 'inlays'), { recursive: true })
        for (let i = 0; i < inlays; i++) {
            const bytes = Buffer.concat([png, Buffer.from('chat' + i), Buffer.alloc(mediaKb * 1024, i % 256)])
            await writeFile(path.join(folder, 'inlays', imageId(i) + '.png'), bytes)
            expectedImages.add(digest(bytes))
        }
    }
    await mkdir(path.join(folder, 'assets'), { recursive: true })
    for (let i = 0; i < extra; i++)
        await writeFile(
            path.join(folder, 'assets', i + '.png'),
            Buffer.concat([png, Buffer.from('c' + i), Buffer.alloc(mediaKb * 1024, i % 256)])
        )
    if (fork !== 'sea') return seedOther()
    const db = new DatabaseSync(source)
    try {
        db.exec(
            'BEGIN;' +
                'CREATE TABLE system__storage_meta(initialized,schema_version); INSERT INTO system__storage_meta VALUES(1,4);' +
                'CREATE TABLE character__characters(id TEXT PRIMARY KEY,name TEXT,kind TEXT,position INTEGER,image TEXT);' +
                'CREATE TABLE character__emotions(character_id,position,emotion,asset,PRIMARY KEY(character_id,position));' +
                'CREATE TABLE character__assets(character_id,position,asset_source,name,uri,extension,PRIMARY KEY(character_id,position));' +
                'CREATE TABLE character__lore_entries(character_id,position,lore_id,primary_key,content,PRIMARY KEY(character_id,position));' +
                'CREATE TABLE chat__chats(id TEXT PRIMARY KEY,character_id,position,name,bound_persona_id,messages_loaded);' +
                'CREATE TABLE chat__messages(id,chat_id,position,role,content_text,PRIMARY KEY(chat_id,position));' +
                'CREATE TABLE chat__message_branch_links(chat_id, message_id, parent_message_id, PRIMARY KEY(chat_id,message_id));' +
                'CREATE TABLE chat__bookmarks(chat_id,position,message_id,name,PRIMARY KEY(chat_id,position));' +
                'CREATE TABLE chat__lore_entries(chat_id,position,lore_id,primary_key,content,PRIMARY KEY(chat_id,position));' +
                'CREATE TABLE system__personas(position,persona_id,name,prompt,icon,note);' +
                'CREATE TABLE system__modules(position,module_id,name,description);'
        )
        const put = (table, n) => db.prepare('INSERT INTO ' + table + ' VALUES(' + Array(n).fill('?').join(',') + ')')
        const card = put('character__characters', 5),
            chat = put('chat__chats', 6),
            msg = put('chat__messages', 5)
        const lore = put('character__lore_entries', 5),
            mark = put('chat__bookmarks', 4)
        const persona = put('system__personas', 6),
            mod = put('system__modules', 4)
        for (let i = 0; i < count; i++) {
            const owner = 'c' + i,
                asset = i < extra ? 'assets/' + i + '.png' : ''
            card.run(owner, '인물 ' + i, 'character', i, asset)
            lore.run(owner, 0, 'l' + i, '지도', '항구의 지도 ' + i)
            persona.run(i, 'p' + i, '화자 ' + i, '화자 설명 ' + i, asset, '비고')
            mod.run(i, 'm' + i, '모듈 ' + i, '설명 ' + i)
            for (let j = 0; j < rooms; j++) {
                const id = 'r' + i + '-' + j
                chat.run(id, owner, j, '기록 ' + id, 'p' + i, 1)
                mark.run(id, 0, id + '-0', '시작')
                for (let t = 0; t < messages; t++) msg.run(id + '-' + t, id, t, t % 2 ? 'user' : 'char', content(id, t))
            }
        }
        db.exec('COMMIT')
    } finally {
        db.close()
    }
}
const marker =
    fork === 'bard'
        ? path.join(folder, 'index/sidebar.json')
        : fork === 'risu'
          ? path.join(folder, 'database/database.bin')
          : source
async function run(browser, index) {
    const data = path.join(root, 'data-' + index)
    const appRoot = path.resolve(opt('app', '.'))
    const server = await startServer({ port, data, appRoot })
    let page, ctx
    try {
        const jwt = await shellLogin(port, server.shellToken)
        await writeDb(port, jwt, Buffer.concat([RISUSAVE_MAGIC, packr().pack(testDb)]))
        ctx = await browser.newContext({
            locale: 'ko-KR',
            viewport: { width: 1416, height: 800 },
            reducedMotion: 'reduce'
        })
        await ctx.addInitScript({
            content:
                shellInjection(server.shellToken) +
                ';localStorage.setItem("risupost-ui-mode","new");localStorage.setItem("risupost.telemetry.optOut.v1","1")'
        })
        page = await ctx.newPage()
        const origin = 'http://127.0.0.1:' + port
        const requests = new Map(),
            errors = []
        page.setDefaultTimeout(Number(opt('timeout', 120000)))
        if (flag('webkit'))
            await page.route('**/*', (r) =>
                r
                    .request()
                    .url()
                    .startsWith(origin + '/')
                    ? r.continue()
                    : r.abort()
            )
        page.on('pageerror', (e) => errors.push(e.message))
        if (flag('trace')) {
            page.on('requestfailed', (r) => console.log('failed', new URL(r.url()).pathname, r.failure()?.errorText))
            page.on('response', (r) => {
                if (r.status() >= 400 || r.url().includes('wa-sqlite'))
                    console.log(r.status(), new URL(r.url()).pathname)
            })
            page.on('console', (m) => {
                if (m.type() === 'error') console.log(m.text().slice(0, 250))
            })
        }
        page.on('request', (r) => {
            const name =
                r.method() +
                ' ' +
                new URL(r.url()).pathname.replace(/^\/api\/chat-content\/[^/]+\/.+/, '/api/chat-content/:id')
            requests.set(name, 1 + (requests.get(name) || 0))
        })
        await page.goto(origin)
        await page.locator('[aria-label="설정"]:visible').first().click({ timeout: 30000 })
        await page.locator('.directory').getByText('원클릭 이사', { exact: true }).last().click()
        const area = page.getByTestId('transfer-page')
        await area.waitFor()
        const btn = (name) => area.getByRole('button', { name, exact: true })
        // Avoid Playwright's actionability polling in timing boundaries.
        const ready = async (label) =>
            page.waitForFunction(
                (text) =>
                    Array.from(document.querySelectorAll('[data-testid=transfer-page] button')).some(
                        (b) => b.textContent.trim() === text && !b.disabled
                    ),
                label
            )
        const shot = async (key) => {
            if (flag('shots') && process.env.RP_SHOTS)
                await page.screenshot({
                    path: path.join(process.env.RP_SHOTS, 'move-' + fork + '-' + key + '.png'),
                    animations: 'disabled'
                })
        }
        const before = performance.now()
        await area.locator('..').locator('input[webkitdirectory]').first().setInputFiles(folder)
        await ready('전체 선택')
        const opened = performance.now()
        const categories = await area.locator('.categories button').allTextContents()
        assert.ok(
            [1, 3].every((i) => Number(categories[i].trim().match(/\d+$/)?.[0]) === count),
            categories.join(' ')
        )
        await btn('전체 선택').evaluate((b) => b.click())
        await shot('scope')
        const review = await btn('선택 확인').elementHandle()
        const start = performance.now()
        await review.evaluate((b) => b.click())
        await ready('선택한 항목 가져오기')
        const reviewed = performance.now()
        const summary = await area.locator('h3').first().innerText()
        for (const tag of ['캐릭터 ' + count, '대화 ' + rooms * count, '페르소나 ' + count, '모듈 ' + count])
            assert.ok(summary.split(' · ').includes(tag), summary)
        const copy = await btn('선택한 항목 가져오기').elementHandle()
        await shot('review')
        if (flag('changed')) {
            assert.equal(fork, 'bard')
            assert.equal(repeat, 1)
            // Modify only a file created by this fixture, outside the marker
            // used to verify that analysis did not mutate the source.
            await write('characters/c0/chats/r0-0/messages.jsonl', '{"role":"char","data":"different"}\n')
            await copy.evaluate((b) => b.click())
            await area.getByText('원본이 바뀌었거나', { exact: false }).first().waitFor()
            await shot('changed')
            assert.ok(!requests.has('POST /api/chat-content/import'))
            assert.ok(!(await btn('마지막 대화 열기').isVisible()))
            console.log('Changed source stopped before insertion')
            return {}
        }
        const save = performance.now()
        await copy.evaluate((b) => b.click())
        await ready('마지막 대화 열기')
        const saved = performance.now()
        assert.deepEqual(errors, [])
        const times = {
            open: Math.round(opened - before),
            review: Math.round(reviewed - start),
            save: Math.round(saved - save)
        }
        times.total = times.open + times.review + times.save
        console.log(
            'round',
            index,
            JSON.stringify(times),
            JSON.stringify(
                [...requests]
                    .filter(
                        ([k, n]) =>
                            n >= 10 ||
                            k.includes('/api/chat-content') ||
                            k.includes('/bulk-') ||
                            k.includes('transfer-')
                    )
                    .slice(0, 12)
            )
        )
        await shot('done')
        if (flag('reopen')) {
            await page.reload()
            await page.locator('[aria-label="설정"]:visible').first().click()
            await page.locator('.directory').getByText('원클릭 이사', { exact: true }).last().click()
            await area.locator('details summary').first().click()
            assert.ok((await area.innerText()).includes(summary))
            await btn('마지막 대화 열기').first().click()
            await page
                .getByText('등대에서 다시 맞이한 아침 r0-0 / ' + (messages - 1), { exact: false })
                .first()
                .waitFor()
            console.log('Restart and active room verified')
        }
        if (inlays) {
            const directory = path.join(data, 'save', 'inlays')
            const files = (await readdir(directory)).filter((name) => name.endsWith('.png'))
            assert.equal(files.length, inlays)
            const actual = new Set()
            for (const name of files) {
                actual.add(digest(await readFile(path.join(directory, name))))
                const raw = await readFile(path.join(directory, name.slice(0, -4) + '.meta.json'), 'utf8')
                const info = JSON.parse(raw)
                assert.equal(info.type, 'image')
                assert.equal(info.ext, 'png')
                assert.equal(info.name, name)
            }
            assert.deepEqual(actual, expectedImages)
            for (const name of [files[0], files.at(-1)]) {
                const key = Buffer.from('inlay_meta/' + name.slice(0, -4)).toString('hex')
                const response = await fetch(origin + '/api/read', { headers: { 'file-path': key, 'risu-auth': jwt } })
                assert.ok(response.ok, 'owner ' + response.status)
                const meta = await response.json()
                assert.ok(meta.charId && meta.chatId && meta.createdAt > 0 && meta.updatedAt >= meta.createdAt)
            }
            console.log('Verified inline media, sidecars and owners', files.length)
        }
        return times
    } catch (error) {
        if (page) console.error((await page.locator('body').innerText()).slice(-680))
        throw error
    } finally {
        await ctx?.close()
        await server.stop()
    }
}
let browser
try {
    await seed()
    const original = await readFile(marker)
    browser = flag('webkit')
        ? await webkit.launch()
        : await chromium.launch({
              channel: 'chrome',
              args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
          })
    const results = []
    for (let i = 0; i < repeat; i++) results.push(await run(browser, i + 1))
    assert.deepEqual(await readFile(marker), original)
    if (!flag('changed'))
        console.log(
            'median ms',
            JSON.stringify({
                fork,
                count,
                rooms,
                messages,
                extra,
                inlays,
                mediaKb,
                chars,
                repeat,
                ...Object.fromEntries(
                    ['open', 'review', 'save', 'total'].map((k) => [k, median(results.map((r) => r[k]))])
                )
            })
        )
} catch (error) {
    console.error(error)
    process.exitCode = 1
} finally {
    await browser?.close()
    if (path.dirname(root) === path.resolve(os.tmpdir()) && path.basename(root).startsWith('rp-transfer-bench-')) {
        await rm(root, { recursive: true, force: true, maxRetries: 3 })
    }
}
process.exit(process.exitCode ?? 0)
