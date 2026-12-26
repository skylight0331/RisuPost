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
        // Every install reruns all installed plugins (loadPlugins). Whether a
        // run of A cut off by the next install had already reached setArgument
        // - and so what A's recorded run read as its "initial" arguments -
        // used to vary from run to run (seen once golden-v3-c started running,
        // D7). So each install waits until every plugin installed so far has
        // finished its run, and A's arguments go back to the declared defaults
        // before the next install: every run of A, the recorded last one
        // included, starts from a fresh install's arguments. The logs are
        // cleared too, so "init-done" always means the new run finished.
        const done = (x: any, name: string) => x[name]?.some((e: any) => e.step === 'init-done')
        const installed: string[] = []
        for (const n of ['golden-v3-a.js', 'golden-v3-b.js', 'golden-v3-c.js']) {
            if (installed.length) {
                await app.G((G: any) => {
                    for (const p of G.db().plugins) {
                        if (!p.name.startsWith('golden-')) continue
                        p.realArg = { ...p.realArg, golden_log: '[]', ...(p.name === 'golden-v3-a' ? { golden_setting: '', golden_count: 0 } : {}) }
                    }
                })
            }
            const r = await app.page.evaluate((c: string) => (globalThis as any).__risupostTest.importPlugin(c).then(String).catch((e: any) => 'err ' + e), pluginSrc(n))
            expect(r).not.toMatch(/^err/)
            installed.push(n.replace(/\.js$/, ''))
            await waitLogs((x) => installed.every((name) => done(x, name)))
        }
        const l = await logs()
        await sleep(2000) // let anything still running settle before reading the host side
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

    test('reload during a pending display hook keeps the text and replaces the handler exactly once', async () => {
        await openFreshCharacter(app, card, [])
        const before = await app.G((G: any) => G.T.pluginV2.editdisplay.size)
        const source = `//@name golden-v3-reload
//@display-name Golden V3 Reload
//@api 3.0
//@version 1.0.0
//@arg golden_log string
(async () => {
  const api = globalThis.risuai || globalThis.Risuai
  const mark = step => api.setArgument('golden_log', JSON.stringify([{step}]))
  await api.addRisuScriptHandler('display', async text => {
    if (text === 'reload-pending ⟨lua 표시⟩') {
      await mark('entered')
      return new Promise(() => {})
    }
    return text === 'reload-next ⟨lua 표시⟩' ? text + '!' : text
  })
  await mark('ready')
})()`
        await app.page.evaluate((code: string) => (globalThis as any).__risupostTest.importPlugin(code), source)
        const waitStep = async (step: string) => {
            const result = await waitLogs(x => x['golden-v3-reload']?.[0]?.step === step)
            expect(result['golden-v3-reload']?.[0]?.step).toBe(step)
        }
        await waitStep('ready')
        const pending = app.G(async (G: any) => {
            const character = G.db().characters[G.T.selectedChar()]
            return (await G.g.scripts.processScriptFull(character, 'reload-pending', 'editdisplay', 0)).data
        }).catch((e: Error) => String(e))
        await waitStep('entered')
        await app.G((G: any) => G.T.reloadV3Plugin('golden-v3-reload'))
        // assembly.json runs its Lua display transformation before the
        // plugin. A terminated handler must preserve that work as well.
        expect(await pending).toBe('reload-pending ⟨lua 표시⟩')
        await waitStep('ready')
        const next = await app.G(async (G: any) => {
            const character = G.db().characters[G.T.selectedChar()]
            const rendered = await G.g.scripts.processScriptFull(character, 'reload-next', 'editdisplay', 0)
            return { text: rendered.data, handlers: G.T.pluginV2.editdisplay.size }
        })
        expect(next).toEqual({ text: 'reload-next ⟨lua 표시⟩!', handlers: before + 1 })
    })
})
