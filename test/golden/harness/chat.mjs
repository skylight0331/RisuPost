// Chat helpers shared by assembly.golden.ts and plugins.golden.ts.
import { sleep } from './session.mjs'
import { normalize } from './normalize.mjs'

/** Imports `card` again (a fresh character), opens it like a click in the list (changeChar), appends `history`. */
export async function openFreshCharacter(app, card, history = []) {
    const imp = await app.G((G, a) => G.importCard(a.name, a.b64), { name: card.name, b64: card.bytes.toString('base64') })
    await app.G((G, a) => {
        G.g.characters.changeChar(a.idx)
        const c = G.db().characters[a.idx]; const ch = c.chats[c.chatPage]
        ch.message = [...ch.message, ...a.history]
    }, { idx: imp.index, history })
    await sleep(1500)
    return imp.index
}

/** The OpenAI-compatible "reverse proxy" model pointed at the local fake upstream. */
export async function setFakeModel(app, streaming) {
    await app.G((G, a) => {
        const db = G.db()
        db.aiModel = 'reverse_proxy'; db.subModel = 'reverse_proxy'
        db.forceReplaceUrl = `http://127.0.0.1:${a.up}/v1/chat/completions`
        db.proxyRequestModel = 'custom'; db.customProxyRequestModel = 'golden-model'; db.proxyKey = 'golden-test'
        db.useStreaming = a.streaming
    }, { up: app.UP, streaming })
}

/** Types `text` into the chat box and presses send; waits for the reply. Returns the request bodies the fake upstream got. */
export async function send(app, idx, text, reply = 'fake reply', { expectUpstream = true } = {}) {
    app.upstream.clear(); app.upstream.setReplies([reply])
    const count = () => app.G((G, i) => { const c = G.db().characters[i]; return c.chats[c.chatPage].message.length }, idx)
    const before = await count()
    await app.page.locator('textarea:visible').last().fill(text)
    await app.page.locator('.button-icon-send:visible').first().click({ timeout: 10000 })
    for (let i = 0; i < 120; i++) {
        await sleep(250)
        const gen = await app.page.evaluate(() => globalThis.__risupostTest.generating())
        if ((!expectUpstream || app.upstream.log.length) && !gen.length && (await count()) >= before + 2) break
    }
    await sleep(800) // output trigger + listeners + display re-render
    return app.upstream.log.map((e) => e.body)
}

/** Chat after a turn; clock / id / timing fields normalized. */
export async function chatState(app, idx) {
    const st = await app.G((G, i) => { const c = G.db().characters[i]; const ch = c.chats[c.chatPage]; return G.plain({ message: ch.message, scriptstate: ch.scriptstate, note: ch.note }) }, idx)
    for (const m of st.message) if (m.generationInfo?.stageTiming) m.generationInfo.stageTiming = '<ms>'
    return normalize(st)
}
