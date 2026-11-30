// G6 plugins: two hand-written v3 plugins (fixtures/plugins) installed through
// the app's importPlugin and run in the real sandboxed iframe. They record what
// they did in their own `golden_log` argument; the test also reads the host
// side (plugin list, chat panel / menu stores, iframe state, the request body
// the fake upstream got, the chat). Permission prompts are answered "모두 허용".
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildFixtures } from './fixtures/gen.mjs'
import { openApp, pretty, sleep, snapPath } from './harness/app.mjs'
import { chatState, openFreshCharacter, send, setFakeModel } from './harness/chat.mjs'
import { normalize, sortKeys } from './harness/normalize.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const pluginSrc = (n: string) => fs.readFileSync(path.join(HERE, 'fixtures/plugins', n), 'utf-8')
const card = buildFixtures().find((f) => f.name === 'assembly.json')!
let app: any
let allow: any

async function logs() {
    return app.G((G: any) => Object.fromEntries(G.db().plugins.filter((p: any) => p.name.startsWith('golden-')).map((p: any) => [p.name, JSON.parse(p.realArg?.golden_log || '[]')])))
}
async function waitLogs(pred: (l: any) => boolean, ms = 30000) {
    const t = Date.now()
    while (Date.now() - t < ms) { const l = await logs(); if (pred(l)) return l; await sleep(250) }
    return logs()
}

beforeAll(async () => {
    app = await openApp('g6-plugins')
    // answer plugin permission prompts the way a user who trusts the plugin does
    allow = setInterval(() => { app.page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^모두 허용$/.test((b as HTMLElement).innerText.trim()) && (b as HTMLElement).offsetParent) (b as HTMLElement).click() }).catch(() => {}) }, 300)
})
afterAll(async () => { clearInterval(allow); await app?.close() })

describe('G6 plugins (v3, sandboxed iframe)', () => {
    test('install: settings, storage, UI parts, container', async () => {
        for (const n of ['golden-v3-a.js', 'golden-v3-b.js', 'golden-v3-c.js']) {
            const r = await app.page.evaluate((c: string) => (globalThis as any).__risupostTest.importPlugin(c).then(String).catch((e: any) => 'err ' + e), pluginSrc(n))
            expect(r).not.toMatch(/^err/)
        }
        const l = await waitLogs((x) => x['golden-v3-a']?.some((e: any) => e.step === 'init-done') && x['golden-v3-b']?.some((e: any) => e.step === 'init-done'))
        await sleep(2000) // golden-v3-c is expected NOT to log anything (see its header); give it time anyway
        const host = await app.G((G: any) => {
            const s = G.g.stores
            const plugins = G.db().plugins.filter((p: any) => p.name.startsWith('golden-')).map((p: any) => {
                const { script, realArg, ...rest } = p
                const { golden_log, ...args } = realArg ?? {}
                return { ...rest, realArg: args, scriptLength: script?.length }
            })
            const iframes = [...document.querySelectorAll('iframe')].map((f: any) => ({ sandbox: f.getAttribute('sandbox'), display: f.style.display, position: f.style.position, inBody: f.parentElement === document.body }))
            return G.plain({
                plugins,
                chatPanels: s.chatPanelStore,
                settingsMenu: (s.additionalSettingsMenu ?? []).map((m: any) => ({ id: m.id, name: m.name })),
                chatMenu: (s.additionalChatMenu ?? []).map((m: any) => ({ id: m.id, name: m.name })),
                providers: [...G.T.pluginV2.providers.keys()],
                iframes,
            })
        })
        await expect(pretty({ logs: l, host: normalize(host) })).toMatchFileSnapshot(snapPath('G6', 'install'))
    })

    test('request interception + output listener (fake upstream model)', async () => {
        await setFakeModel(app, false)
        const idx = await openFreshCharacter(app, card, [])
        const bodies = await send(app, idx, '플러그인 시험 메시지', '업스트림 답')
        const l = await waitLogs((x) => x['golden-v3-a']?.some((e: any) => e.step === 'output-listener') && x['golden-v3-b']?.some((e: any) => e.step === 'dom-read'))
        await expect(pretty({ requests: bodies.map((b: any) => sortKeys(normalize(b))), chat: await chatState(app, idx), logs: l })).toMatchFileSnapshot(snapPath('G6', 'intercept'))
    })

    test('plugin provider (pluginmodel:::golden-provider)', async () => {
        await app.G((G: any) => { const db = G.db(); db.aiModel = 'pluginmodel:::golden-provider'; db.subModel = 'pluginmodel:::golden-provider' })
        const idx = await openFreshCharacter(app, card, [])
        const bodies = await send(app, idx, '제공자에게 보내는 메시지', 'unused', { expectUpstream: false })
        const l = await waitLogs((x) => x['golden-v3-b']?.some((e: any) => e.step === 'provider-called'))
        await expect(pretty({ upstreamRequests: bodies.length, chat: await chatState(app, idx), logs: l })).toMatchFileSnapshot(snapPath('G6', 'provider'))
    })
})
