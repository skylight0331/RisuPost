import { describe, expect, it } from 'vitest'
import type { Database, Chat, character } from '../storage/databaseTypes'
import { performancePlan, selectedModuleIds, summarizeLoad } from './performance'
import { assistantSnapshot, commitChanges, noAccess, prepareChanges } from './assistantActions'

const seed = () => ({
    enabledModules: ['m1', 'm1'], moduleIntergration: ' scripts, , assets ',
    modules: [
        { id: 'm1', name: 'Town', lorebook: [{ comment: 'secret' }] },
        { id: 'm2', name: 'Avatars', namespace: 'assets', assetManifest: { count: 30000 },
            get assets() { throw Error('must not load assets') } },
        { id: 'm3', name: 'Scripts', namespace: 'scripts', regex: [1, 2], trigger: [1] },
        { id: 'm4', name: 'Location', lorebook: [1, 2] },
        { id: 'off', name: 'disabled' },
    ],
    plugins: [{name: 'Short', script: 'text'}, { name: 'Long', script: 'private implementation' }, {name: 'off', enabled: false}],
    chatLoadInitialPages: 48, chatLoadAdditionalPages: 32, streamingDisplayOptimizationMode: 'off',
    maxContext: 32000
}) as unknown as Database

describe('on-device load inspection', () => {
    it('resolves enabled modules once with merged scopes and reads manifest counts only', () => {
        const db = seed()
        const char = { modules: ['m1','m4'], additionalAssetManifest: { count: 900 } } as character
        const chat = { modules: ['m4'], message: [{ data: 'private transcript' }] } as Chat
        expect([...selectedModuleIds(db, char, chat)]).toEqual(['m1','m4','scripts','assets'])
        const info = summarizeLoad(db, char, chat, undefined, true)
        expect(info).toMatchObject({ activeModules: 4, enabledPlugins: 2, moduleAssets: 30000, moduleLore: 3, moduleRules: 3,
            currentChat: { turns: 1 }, currentBot: { assets: 900 } })
        expect(info.largestByEntries[0].name).toBe('Avatars')
        expect(info.pluginSizes[0].name).toBe('Long')
        expect(JSON.stringify(info)).not.toMatch(/secret|private|disabled/)
    })
    it('never reads code or opens placeholders for a model lookup', () => {
        const db = seed()
        Object.defineProperty(db.plugins[0], 'script', {get() { throw Error('must not read plugin') }})
        const chat = { _placeholder: true, get message() { throw Error('must not hydrate') } } as unknown as Chat
        const info = summarizeLoad(db, undefined, chat)
        expect(info.currentChat).toBeUndefined()
        expect(info.pluginSizes).toBeUndefined()
        expect(info.activeModules).toBe(3)
    })
    it('lets the user accept and revert just the selected display settings', () => {
        const db = seed()
        const scope = assistantSnapshot({ db, ko: true }, noAccess)
        const { changes } = prepareChanges(scope, performancePlan(db, true))
        expect(changes).toHaveLength(3)
        expect(db.chatLoadInitialPages).toBe(48)
        expect(commitChanges(scope, changes.slice(0,2))).toBe(true)
        expect(db).toMatchObject({ chatLoadInitialPages: 12, chatLoadAdditionalPages: 8, maxContext: 32000, streamingDisplayOptimizationMode: 'off' })
        expect(performancePlan(db, false)).toHaveLength(1)
        expect(commitChanges(scope, changes.slice(0,2), true)).toBe(true)
        expect(db.chatLoadInitialPages).toBe(48)
    })
    it('never increases a smaller window or imposes other changes', () => {
        const db = seed()
        db.chatLoadInitialPages = db.chatLoadAdditionalPages = 3
        db.streamingDisplayOptimizationMode = 'strong'
        expect(performancePlan(db, true)).toEqual([])
        expect(performancePlan(db, false)).toEqual([])
    })
})
