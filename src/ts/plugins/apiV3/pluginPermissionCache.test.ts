import { describe, expect, it } from 'vitest'
import {
    buildPermissionAnswer,
    createPluginPermissionGate,
    groupPermissionItems,
    createPluginScriptHashGetter,
    type PluginPermission,
    type PluginPermissionAnswer,
    type PluginPermissionPrompt,
    type PluginPermissionRequestItem,
    type PluginPermissionState,
} from './pluginPermissionCache'

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// The gate against an in-memory copy of the server state file. `restart()`
// builds a fresh gate over the same stored state, like a page reload.
// Each dialog logs `ask <plugin> <permission>` per listed item, and answers
// every item with `answer` (or the whole dialog with `answerDialog`).
function makeHarness(initial: PluginPermissionState | null = null) {
    let stored: PluginPermissionState | null = initial && structuredClone(initial)
    const events: string[] = []
    const dialogs: PluginPermissionRequestItem[][] = []
    let answer: (pluginName: string, permission: PluginPermission) => boolean = () => true
    let answerDialog: ((prompt: PluginPermissionPrompt) => Promise<PluginPermissionAnswer>) | null = null
    let live = 0
    let maxLive = 0

    const deps = {
        read: async () => stored && structuredClone(stored),
        write: async (state: PluginPermissionState) => { stored = structuredClone(state) },
        remove: async () => { stored = null },
        batchDelayMs: 0,
        prompt: async (prompt: PluginPermissionPrompt): Promise<PluginPermissionAnswer> => {
            live++
            maxLive = Math.max(maxLive, live)
            try {
                await sleep(5)
                if (answerDialog) {
                    const result = await answerDialog(prompt)
                    dialogs.push(prompt.items())
                    return result
                }
                const items = prompt.items()
                dialogs.push(items)
                const result: Record<string, boolean> = {}
                for (const item of items) {
                    events.push(`ask ${item.pluginName} ${item.permission}`)
                    result[item.key] = answer(item.pluginName, item.permission)
                }
                return result
            } finally {
                live--
            }
        },
        onDenied: async (pluginNames: string[]) => {
            events.push(`denied ${pluginNames.join(',')}`)
        },
    }

    return {
        events,
        dialogs,
        asks: () => events.filter((e) => e.startsWith('ask ')),
        stored: () => stored,
        maxLive: () => maxLive,
        setAnswer: (fn: typeof answer) => { answer = fn },
        setDialog: (fn: typeof answerDialog) => { answerDialog = fn },
        restart: () => createPluginPermissionGate(deps),
    }
}

describe('createPluginScriptHashGetter', () => {
    it('hashes the loaded plugin script only once', async () => {
        let hashCalls = 0
        const getScriptHash = createPluginScriptHashGetter('plugin-script', async (data) => {
            hashCalls++
            expect(new TextDecoder().decode(data)).toBe('plugin-script')
            return 'script-hash'
        })

        expect(hashCalls).toBe(0)
        const hashes = await Promise.all([getScriptHash(), getScriptHash(), getScriptHash()])
        expect(hashes).toEqual(['script-hash', 'script-hash', 'script-hash'])
        expect(hashCalls).toBe(1)
    })
})

describe('plugin permission gate', () => {
    it('asks once for the same code, also after a restart', async () => {
        const h = makeHarness()
        const gate = h.restart()

        expect(await gate.request('Plug', 'code-1', 'db', 'periodically')).toBe(true)
        expect(await gate.request('Plug', 'code-1', 'db', 'periodically')).toBe(true)
        expect(await h.restart().request('Plug', 'code-1', 'db', 'periodically')).toBe(true)

        expect(h.asks()).toEqual(['ask Plug db'])
        expect(h.stored()).toEqual({ cache: [['code-1_db', true]] })
    })

    it('asks again when the code under the same name changes', async () => {
        const h = makeHarness()
        const gate = h.restart()
        await gate.request('Plug', 'code-1', 'db')

        // An update, or another plugin reinstalled under the same name.
        h.setAnswer(() => false)
        expect(await gate.request('Plug', 'code-2', 'db')).toBe(false)
        expect(h.asks()).toEqual(['ask Plug db', 'ask Plug db'])

        // The old code's grant is its own decision and is untouched.
        expect(await gate.request('Plug', 'code-1', 'db')).toBe(true)
        expect(h.asks()).toHaveLength(2)
    })

    it('keeps each permission separate', async () => {
        const h = makeHarness()
        const gate = h.restart()
        await gate.request('Plug', 'code-1', 'fetchLogs')

        h.setAnswer(() => false)
        expect(await gate.request('Plug', 'code-1', 'db')).toBe(false)
        expect(await gate.request('Plug', 'code-1', 'fetchLogs')).toBe(true)
        expect(h.asks()).toEqual(['ask Plug fetchLogs', 'ask Plug db'])
    })

    it('remembers a denial for that code across restarts, and shows the guide once', async () => {
        const h = makeHarness()
        h.setAnswer(() => false)
        const gate = h.restart()

        expect(await gate.request('Plug', 'code-1', 'mainDom')).toBe(false)
        expect(await gate.request('Plug', 'code-1', 'mainDom')).toBe(false)
        expect(await h.restart().request('Plug', 'code-1', 'mainDom')).toBe(false)
        expect(h.events).toEqual(['ask Plug mainDom', 'denied Plug'])

        h.setAnswer(() => true)
        expect(await gate.request('Plug', 'code-2', 'mainDom')).toBe(true)
        expect(h.asks()).toHaveLength(2)
    })

    it('ignores the name-keyed decisions of older versions but keeps their code-keyed grants', async () => {
        const h = makeHarness({
            given: [JSON.stringify(['Plug', 'db']), 'Plug'],
            denied: [JSON.stringify(['Plug', 'mainDom'])],
            cache: [
                ['code-1_db', true],
                [JSON.stringify(['Plug', 'db']) + '_lastGrantTime', 1_700_000_000_000],
                ['Plug_db_lastGrantTime', 1_600_000_000_000],
            ],
        })
        const gate = h.restart()

        // Unchanged code keeps its grant without a dialog.
        expect(await gate.request('Plug', 'code-1', 'db')).toBe(true)
        expect(h.asks()).toEqual([])
        // The name grant no longer carries over to changed code...
        expect(await gate.request('Plug', 'code-2', 'db')).toBe(true)
        // ...and the name denial no longer blocks a fresh question.
        expect(await gate.request('Plug', 'code-1', 'mainDom')).toBe(true)
        expect(h.asks()).toEqual(['ask Plug db', 'ask Plug mainDom'])

        // The next write drops the legacy lists and the 3-day reconfirm timers.
        expect(h.stored()).toEqual({
            cache: [['code-1_db', true], ['code-2_db', true], ['code-1_mainDom', true]],
        })
    })

    it('merges concurrent requests of several plugins into one dialog; duplicates share the answer', async () => {
        const h = makeHarness()
        h.setAnswer((pluginName) => pluginName !== 'B')
        const gate = h.restart()

        const results = await Promise.all([
            gate.request('A', 'code-a', 'db'),
            gate.request('B', 'code-b', 'db'),
            gate.request('A', 'code-a', 'db'),
            gate.request('A', 'code-a', 'mainDom'),
            gate.request('C', 'code-c', 'fetchLogs'),
        ])

        expect(results).toEqual([true, false, true, true, true])
        expect(h.dialogs).toHaveLength(1)
        expect(h.dialogs[0].map((i) => `${i.pluginName} ${i.permission}`)).toEqual(['A db', 'B db', 'A mainDom', 'C fetchLogs'])
        // The denial guide comes once, after the dialog.
        expect(h.events).toEqual(['ask A db', 'ask B db', 'ask A mainDom', 'ask C fetchLogs', 'denied B'])
        expect(h.stored()?.cache).toEqual([['code-a_db', true], ['code-b_db', false], ['code-a_mainDom', true], ['code-c_fetchLogs', true]])
    })

    it('a request made while the dialog is open joins it', async () => {
        const h = makeHarness()
        const gate = h.restart()
        let later: Promise<boolean> | undefined
        const seen: number[] = []
        h.setDialog(async (prompt) => {
            prompt.subscribe((items) => seen.push(items.length))
            later = gate.request('A', 'code-a', 'sendChat')
            await sleep(5)
            return Object.fromEntries(prompt.items().map((i) => [i.key, true]))
        })

        expect(await gate.request('A', 'code-a', 'db')).toBe(true)
        expect(await later).toBe(true)
        expect(seen).toEqual([2])
        expect(h.dialogs).toHaveLength(1)
        expect(h.maxLive()).toBe(1)
    })

    it('allows only the selected permissions and remembers the rest as denied', async () => {
        const h = makeHarness()
        h.setAnswer((_, permission) => permission === 'db')
        const gate = h.restart()

        const results = await Promise.all([
            gate.request('A', 'code-a', 'db'),
            gate.request('A', 'code-a', 'mainDom'),
            gate.request('A', 'code-a', 'fetchLogs'),
        ])
        expect(results).toEqual([true, false, false])
        expect(h.events.at(-1)).toBe('denied A')

        // Remembered: no further dialog for any of them.
        const again = await Promise.all([
            h.restart().request('A', 'code-a', 'db'),
            h.restart().request('A', 'code-a', 'mainDom'),
        ])
        expect(again).toEqual([true, false])
        expect(h.dialogs).toHaveLength(1)
    })

    it('never grants a permission that was not requested, and asks again for one left unanswered', async () => {
        const h = makeHarness()
        const gate = h.restart()
        let round = 0
        h.setDialog(async (prompt) => {
            round++
            const items = prompt.items()
            if (round === 1) {
                // Answers only db, plus keys nobody asked for.
                return { 'code-a_db': true, 'code-a_mainDom': true, 'code-x_db': true }
            }
            return Object.fromEntries(items.map((i) => [i.key, false]))
        })

        const [db, logs] = await Promise.all([
            gate.request('A', 'code-a', 'db'),
            gate.request('A', 'code-a', 'fetchLogs'),
        ])
        expect(db).toBe(true)
        // fetchLogs was left out of the first answer and asked in a second dialog.
        expect(logs).toBe(false)
        expect(h.dialogs.map((d) => d.map((i) => i.permission))).toEqual([['db', 'fetchLogs'], ['fetchLogs']])
        expect(h.stored()?.cache).toEqual([['code-a_db', true], ['code-a_fetchLogs', false]])

        // mainDom was never requested: it is still asked.
        h.setDialog(null)
        expect(await gate.request('A', 'code-a', 'mainDom')).toBe(true)
        expect(h.asks()).toEqual(['ask A mainDom'])
    })

    it('closing the dialog denies for this session without remembering', async () => {
        const h = makeHarness()
        h.setDialog(async () => null)
        const gate = h.restart()

        expect(await Promise.all([gate.request('A', 'code-a', 'db'), gate.request('B', 'code-b', 'inlay')])).toEqual([false, false])
        expect(h.stored()).toBeNull()
        expect(h.events).toEqual([])
        // Not reopened in this session...
        expect(await gate.request('A', 'code-a', 'db')).toBe(false)
        expect(h.dialogs).toHaveLength(1)
        // ...but asked again after a reload.
        h.setDialog(null)
        expect(await h.restart().request('A', 'code-a', 'db')).toBe(true)
        expect(h.dialogs).toHaveLength(2)
    })

    it('leaving the page denies every waiting request and closes the dialog', async () => {
        const h = makeHarness()
        const gate = h.restart()
        let aborted = false
        h.setDialog((prompt) => new Promise(() => {
            // Never answers; only the abort ends it.
            prompt.signal.addEventListener('abort', () => { aborted = true })
        }))

        const first = gate.request('A', 'code-a', 'db')
        await sleep(20)
        const second = gate.request('B', 'code-b', 'db')
        await sleep(1) // let it reach the open dialog
        gate.cancelAll()

        expect(await first).toBe(false)
        expect(await second).toBe(false)
        expect(aborted).toBe(true)
        expect(h.stored()).toBeNull()

        // The gate keeps working afterwards.
        h.setDialog(null)
        expect(await gate.request('A', 'code-a', 'db')).toBe(true)
    })

    it('a failing dialog does not block later requests', async () => {
        const h = makeHarness()
        h.setAnswer((pluginName) => {
            if (pluginName === 'A') throw new Error('dialog failed')
            return true
        })
        const gate = h.restart()

        // Everything in the failed dialog is rejected...
        await expect(gate.request('A', 'code-a', 'db')).rejects.toThrow('dialog failed')
        // ...and the next dialog still opens.
        expect(await gate.request('B', 'code-b', 'db')).toBe(true)
    })

    it('refuses an unknown permission without a dialog or a record', async () => {
        const h = makeHarness()
        const gate = h.restart()

        expect(await gate.request('Plug', 'code-1', 'everything' as PluginPermission)).toBe(false)
        expect(h.events).toEqual([])
        expect(h.stored()).toBeNull()
    })

    it('reset clears one version of the code; reset all removes the file', async () => {
        const h = makeHarness()
        const gate = h.restart()
        await gate.request('Plug', 'code-1', 'db')
        await gate.request('Plug', 'code-1', 'fetchLogs')
        await gate.request('Other', 'code-2', 'db')

        await gate.resetScript('code-1')
        expect(h.stored()).toEqual({ cache: [['code-2_db', true]] })
        await gate.request('Plug', 'code-1', 'db')
        await gate.request('Other', 'code-2', 'db')
        expect(h.asks()).toHaveLength(4)

        await gate.resetAll()
        expect(h.stored()).toBeNull()
        await gate.request('Other', 'code-2', 'db')
        expect(h.asks()).toHaveLength(5)
    })
})

describe('permission dialog helpers', () => {
    const item = (pluginName: string, permission: PluginPermission): PluginPermissionRequestItem =>
        ({ key: `${pluginName}-hash_${permission}`, pluginName, scriptHash: `${pluginName}-hash`, permission })
    const items = [item('A', 'db'), item('B', 'inlay'), item('A', 'mainDom')]

    it('groups rows by plugin in first-asked order', () => {
        expect(groupPermissionItems(items).map((g) => [g.pluginName, g.items.map((i) => i.permission)]))
            .toEqual([['A', ['db', 'mainDom']], ['B', ['inlay']]])
    })

    it('builds answers over exactly the shown rows', () => {
        expect(buildPermissionAnswer(items, 'all')).toEqual({ 'A-hash_db': true, 'B-hash_inlay': true, 'A-hash_mainDom': true })
        expect(buildPermissionAnswer(items, 'none')).toEqual({ 'A-hash_db': false, 'B-hash_inlay': false, 'A-hash_mainDom': false })
        expect(buildPermissionAnswer(items, 'selected', new Set(['A-hash_mainDom'])))
            .toEqual({ 'A-hash_db': true, 'B-hash_inlay': true, 'A-hash_mainDom': false })
    })
})
