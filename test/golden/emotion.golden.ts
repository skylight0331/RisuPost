// Emotion images (viewScreen "emotion"): after a reply the sub model picks an
// emotion and the chat screen shows its image. Here the models are a V3
// provider plugin (fixtures/plugins/golden-v3-emotion.js). A provider decides
// itself whether it streams, and one that streams also answers the emotion
// pick with a stream: before 0.8.0 that pick failed with "Unexpected response
// type" and no emotion image ever showed. No snapshot: the checks are the
// emotion picked, the image on screen and the alerts.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildFixtures } from './fixtures/gen.mjs'
import { openApp, sleep } from './harness/app.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const card = buildFixtures().find((f) => f.name === 'max.charx')!
let app: any
let allow: any

const logs = () => app.G((G: any) => JSON.parse(G.db().plugins.find((p: any) => p.name === 'golden-v3-emotion')?.realArg?.golden_log || '[]'))

const calls = async () => (await logs()).filter((e: any) => e.step === 'provider-called')

beforeAll(async () => {
    app = await openApp('emotion')
    allow = setInterval(() => { app.page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^모두 허용$/.test((b as HTMLElement).innerText.trim()) && (b as HTMLElement).offsetParent) (b as HTMLElement).click() }).catch(() => {}) }, 300)
    const r = await app.page.evaluate((c: string) => (globalThis as any).__risupostTest.importPlugin(c).then(String).catch((e: any) => 'err ' + e),
        fs.readFileSync(path.join(HERE, 'fixtures/plugins/golden-v3-emotion.js'), 'utf-8'))
    expect(r).not.toMatch(/^err/)
    for (let i = 0; i < 120; i++) { if ((await logs()).some((e: any) => e.step === 'init-done')) break; await sleep(250) }
    await app.G((G: any) => { const db = G.db(); db.aiModel = 'pluginmodel:::golden-emotion'; db.subModel = 'pluginmodel:::golden-emotion' })
})
afterAll(async () => { clearInterval(allow); await app?.close() })

async function replyAndPick(stream: boolean, rename?: { names: [string, string], answer: string }) {
    await app.G((G: any, a: any) => {
        const p = G.db().plugins.find((x: any) => x.name === 'golden-v3-emotion')
        p.realArg = { ...p.realArg, golden_stream: a.stream ? '1' : '', golden_answer: a.rename?.answer ?? '' }
        G.takeAlerts()
    }, { stream, rename })
    const imp = await app.G((G: any, a: any) => G.importCard(a.name, a.b64), { name: card.name, b64: card.bytes.toString('base64') })
    const idx = imp.index
    await app.G((G: any, a: any) => {
        const i = a.idx
        const c = G.db().characters[i]
        // emotion names as some cards have them: capitals, a space
        if (a.rename) c.emotionImages = c.emotionImages.map((e: any) => [e[0] === '기쁨' ? a.rename.names[0] : e[0] === '슬픔' ? a.rename.names[1] : e[0], e[1]])
        // only the emotion path: no scripts, lorebook, embedded text or modules in the way
        c.customscript = []; c.triggerscript = []; c.globalLore = []; c.additionalText = ''; c.modules = []
        G.db().enabledModules = []
        G.g.characters.changeChar(i)
    }, { idx, rename })
    await sleep(2000)
    // the plugin keeps appending to its log: this send's calls come after these
    const before = (await calls()).length
    await app.page.locator('textarea:visible').last().fill('안녕')
    await app.page.locator('.button-icon-send:visible').first().click({ timeout: 10000 })
    for (let i = 0; i < 80; i++) {
        await sleep(250)
        const gen = await app.page.evaluate(() => (globalThis as any).__risupostTest.generating())
        if ((await calls()).length >= before + 2 && !gen.length) break
    }
    await sleep(1500)
    const state = await app.G((G: any, i: number) => {
        const c = G.db().characters[i]
        let emo: any; G.g.stores.CharEmotion.subscribe((v: any) => { emo = v })()
        const picked = emo?.[c.chaId] ?? []
        return {
            picked: picked.map((e: any) => e[0]),
            pickedPath: picked.length ? picked[picked.length - 1][1] : null,
            sadPath: c.emotionImages[1]?.[1],
            reply: c.chats[c.chatPage].message.at(-1)?.data,
            alerts: G.takeAlerts(),
        }
    }, idx)
    const shown = await app.page.evaluate(() => [...document.querySelectorAll('.box img')].map((i) => ({ src: i.getAttribute('src') || '', loaded: (i as HTMLImageElement).naturalWidth > 0 })))
    return { calls: (await calls()).slice(before), state, shown }
}

describe('emotion image after a reply (V3 provider plugin as the models)', () => {
    for (const stream of [false, true]) {
        test(stream ? 'streaming provider' : 'provider answering at once', async () => {
            const r = await replyAndPick(stream)
            expect(r.calls.map((c: any) => c.emotionPick)).toEqual([false, true])
            expect(r.state.reply).toBe('그녀는 슬프게 웃었다.')
            expect(r.state.alerts).toEqual([])
            expect(r.state.picked).toEqual(['슬픔'])
            expect(r.state.pickedPath).toBe(r.state.sadPath)
            // the emotion box (default theme) shows that image
            const hex = Buffer.from(r.state.sadPath, 'utf-8').toString('hex')
            expect(r.shown).toEqual([{ src: `/api/asset/${hex}`, loaded: true }])
        })
    }

    test('emotion names with capitals and a space ("Very Sad" for the answer "very sad")', async () => {
        const r = await replyAndPick(false, { names: ['Happy', 'Very Sad'], answer: 'very sad' })
        expect(r.state.alerts).toEqual([])
        expect(r.state.picked).toEqual(['Very Sad'])
        expect(r.state.pickedPath).toBe(r.state.sadPath)
        const hex = Buffer.from(r.state.sadPath, 'utf-8').toString('hex')
        expect(r.shown).toEqual([{ src: `/api/asset/${hex}`, loaded: true }])
    })
})
