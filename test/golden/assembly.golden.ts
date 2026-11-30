// G4 prompt assembly + G5 display. A fixed character (fixtures assembly.json:
// lorebook with key match / recursion / probability 0 and 100 / depth /
// position / regex key / selective; regex scripts for input, output, request
// and display; CBS; a Lua trigger with onStart/onInput/onOutput and
// editRequest/editDisplay listeners) plus a module, a chat history and a
// preset. The message is typed and sent through the real chat screen; the
// local fake upstream records the request body the app sent.
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildFixtures } from './fixtures/gen.mjs'
import { openApp, pretty, sleep, snapPath } from './harness/app.mjs'
import { normalize, sortKeys } from './harness/normalize.mjs'

const fx = buildFixtures()
const byName = (n: string) => fx.find((f) => f.name === n)!
let app: any

beforeAll(async () => {
    app = await openApp('g4-assembly')
    // the module (lorebook key '모듈', output regex foo->bar), enabled for every chat
    const m = byName('no-assets.risum')
    const r = await app.G((G: any, a: any) => G.importModuleFile(a.name, a.b64), { name: m.name, b64: m.bytes.toString('base64') })
    await app.G((G: any, i: number) => { const db = G.db(); db.enabledModules = [...(db.enabledModules ?? []), db.modules[i].id] }, r.index)
})
afterAll(async () => { await app?.close() })

/** Fresh character from assembly.json, opened like a click in the list (changeChar). */
async function openFreshCharacter(history: { role: string, data: string }[]) {
    const card = byName('assembly.json')
    const imp = await app.G((G: any, a: any) => G.importCard(a.name, a.b64), { name: card.name, b64: card.bytes.toString('base64') })
    await app.G((G: any, a: any) => {
        G.g.characters.changeChar(a.idx)
        const c = G.db().characters[a.idx]; const ch = c.chats[c.chatPage]
        ch.message = [...ch.message, ...a.history]
    }, { idx: imp.index, history })
    await sleep(1500)
    return imp.index as number
}

async function setModel(streaming: boolean) {
    await app.G((G: any, a: any) => {
        const db = G.db()
        db.aiModel = 'reverse_proxy'; db.subModel = 'reverse_proxy'
        db.forceReplaceUrl = `http://127.0.0.1:${a.up}/v1/chat/completions`
        db.proxyRequestModel = 'custom'; db.customProxyRequestModel = 'golden-model'; db.proxyKey = 'golden-test'
        db.useStreaming = a.streaming
    }, { up: app.UP, streaming })
}

async function send(idx: number, text: string, reply: string) {
    app.upstream.clear(); app.upstream.setReplies([reply])
    const count = () => app.G((G: any, i: number) => { const c = G.db().characters[i]; return c.chats[c.chatPage].message.length }, idx)
    const before = await count()
    await app.page.locator('textarea:visible').last().fill(text)
    await app.page.locator('.button-icon-send:visible').first().click({ timeout: 10000 })
    for (let i = 0; i < 120; i++) {
        await sleep(250)
        const gen = await app.page.evaluate(() => (globalThis as any).__risupostTest.generating())
        if (app.upstream.log.length && !gen.length && (await count()) >= before + 2) break
    }
    await sleep(800) // output trigger + display re-render
    return app.upstream.log.map((e: any) => e.body)
}

/** Chat after the turn, with clock / id / timing fields normalized. */
async function chatState(idx: number) {
    const st = await app.G((G: any, i: number) => { const c = G.db().characters[i]; const ch = c.chats[c.chatPage]; return G.plain({ message: ch.message, scriptstate: ch.scriptstate }) }, idx)
    for (const m of st.message) {
        if (m.generationInfo?.stageTiming) m.generationInfo.stageTiming = '<ms>'
    }
    return normalize(st)
}

/** G5: the chat screen's rendered message bodies + ParseMarkdown called directly on each message. */
async function display(idx: number) {
    const dom = await app.page.evaluate(() => [...document.querySelectorAll('.chattext')].map((e) => e.innerHTML))
    const direct = await app.G(async (G: any, i: number) => {
        const c = G.db().characters[i]; const ch = c.chats[c.chatPage]; const out = []
        for (let k = 0; k < ch.message.length; k++) out.push(await G.g.parser.ParseMarkdown(ch.message[k].data, c, 'normal', k))
        out.push({ firstMessage: await G.g.parser.ParseMarkdown(c.firstMessage, c, 'normal', -1) })
        out.push({ cbs: G.g.parser.risuChatParser('{{char}}|{{user}}|{{getvar::mood}}|{{calc::(3+4)*2}}|{{upper::abc}}|{{replace::가나다::나::X}}|{{#if 1}}참{{/if}}|{{lua_output}}', { chara: c }) })
        return out
    }, idx)
    const clean = (h: any) => typeof h === 'string' ? h.replace(/<!---->/g, '').replace(/ class="[^"]*svelte-[^"]*"/g, '') : h
    return { dom: dom.map(clean), direct: direct.map(clean) }
}

const HISTORY = [
    { role: 'user', data: '안녕 사과 이야기 [OOC] 이 줄은 요청에서 지워져야 함' },
    { role: 'char', data: '**좋아요** 고양이도 있어요 foo' },
]

describe('G4 assembly / G5 display', () => {
    test('default settings (legacy formatting order), non-streaming', async () => {
        await setModel(false)
        const idx = await openFreshCharacter(HISTORY)
        const bodies = await send(idx, '귤 하나 포도 하나 모듈 계산 {{calc::2+3}} {{setvar::mood::신남}}', '**강조된** 답변 고양이 @@이름@@ foo 기분={{getvar::mood}}')
        await expect(pretty({ requests: bodies.map((b: any) => sortKeys(normalize(b))), chat: await chatState(idx) })).toMatchFileSnapshot(snapPath('G4', 'default-nonstream'))
        await expect(pretty(await display(idx))).toMatchFileSnapshot(snapPath('G5', 'default-nonstream'))
    })

    test('default settings, streaming', async () => {
        await setModel(true)
        const idx = await openFreshCharacter(HISTORY)
        const bodies = await send(idx, '귤 하나 포도 하나 모듈', '**스트림** 답변 foo')
        await expect(pretty({ requests: bodies.map((b: any) => sortKeys(normalize(b))), chat: await chatState(idx) })).toMatchFileSnapshot(snapPath('G4', 'default-stream'))
    })

    test('prompt-template preset (.risup), two turns', async () => {
        const p = byName('golden.risup')
        const imp = await app.G((G: any, a: any) => G.importPresetFile(a.name, a.b64), { name: p.name, b64: p.bytes.toString('base64') })
        await app.G((G: any, i: number) => G.g.database.changeToPreset(i), imp.index)
        await setModel(false) // the preset carries a placeholder URL; point it at the local fake upstream
        const idx = await openFreshCharacter(HISTORY)
        const turn1 = await send(idx, '첫 턴: 사과와 [프리셋지움] 두번째', '첫 답 **굵게**')
        const turn2 = await send(idx, '둘째 턴: 두번째 셋째 포도', '둘째 답')
        await expect(pretty({ turn1: turn1.map((b: any) => sortKeys(normalize(b))), turn2: turn2.map((b: any) => sortKeys(normalize(b))), chat: await chatState(idx) })).toMatchFileSnapshot(snapPath('G4', 'template-preset'))
        await expect(pretty(await display(idx))).toMatchFileSnapshot(snapPath('G5', 'template-preset'))
    })

    test('no request left the machine', async () => {
        // only the Google Fonts stylesheet main.ts links after the first frame is expected here
        // (blocked, cosmetic). KaTeX's CSS and the Lua engine's wasm ship with the app since 0.8.0.
        const unexpected = app.blocked.filter((b: string) => !/^GET https:\/\/fonts\.googleapis\.com\/css2\?/.test(b))
        expect(unexpected).toEqual([])
    })
})
