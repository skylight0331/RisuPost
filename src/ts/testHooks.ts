// Headless test hooks. Only compiled in when the build sets
// VITE_RISUPOST_TEST_HOOKS=1 (main.ts drops the import otherwise), so a
// normal build carries none of this.
import { get } from 'svelte/store'
import { DBState, selectedCharID, additionalSettingsMenu } from './stores.svelte'
import { importPlugin, pluginV2 } from './plugins/plugins.svelte'
import { generationStates } from './process/generationState'
import { generationCards } from './notifications/generationTracker.svelte'
import { applyPluginChatWrite } from './plugins/pluginChatAccess.svelte'
import * as pluginStorageStore from './plugins/pluginStorageStore'
import { handleShellBack } from './native/backButton'

;(globalThis as any).__risupostTest = {
    DBState,
    pluginV2,
    applyPluginChatWrite,
    importPlugin,
    reloadV3Plugin: async (name: string) => {
        const plugin = DBState.db.plugins.find(p => p.name === name)
        if (!plugin) throw new Error('Missing test plugin')
        await (await import('./plugins/apiV3/v3.svelte')).reloadV3Plugin(plugin)
    },
    pluginStorageStore,
    additionalSettingsMenu,
    generationCards,
    /** The Android back key's page side (MainActivity asks window.__risupostBack). */
    shellBack: () => handleShellBack(),
    selectedChar: () => get(selectedCharID),
    /** Boot timing marks/measures (bootstrap.ts) plus navigation and resource timing, read-only. */
    bootTimings: () => {
        const pick = (e: PerformanceEntry) => ({ name: e.name, start: e.startTime, duration: e.duration })
        return {
            marks: performance.getEntriesByType('mark').filter((e) => e.name.startsWith('rp:boot:')).map(pick),
            measures: performance.getEntriesByType('measure').filter((e) => e.name.startsWith('rp:boot:')).map(pick),
            navigation: performance.getEntriesByType('navigation').map((e) => (e as PerformanceNavigationTiming).toJSON()),
            resources: performance.getEntriesByType('resource').map((e) => {
                const r = e as PerformanceResourceTiming
                return { name: r.name, start: r.startTime, responseEnd: r.responseEnd, duration: r.duration, transferSize: r.transferSize, decodedBodySize: r.decodedBodySize, initiatorType: r.initiatorType }
            }),
        }
    },
    /** 0.7.5 context menu / drag checks: create characters, read the open menu, fake a running reply. */
    contextMenuTest: async () => ({ characters: await import('./characters'), menu: await import('src/lib/UI/ContextMenu/contextMenu.svelte'), generation: await import('./process/generationState') }),
    generating: () => [...get(generationStates).entries()].map(([k, v]) => ({ key: k, id: v.generationId, kind: v.kind })),
    /** W2 golden tests (test/golden): the real import/export/render modules, read-only access, nothing replaced. */
    golden: async () => ({ cards: await import('./characterCards'), modules: await import('./process/modules'), database: await import('./storage/database.svelte'), globalApi: await import('./globalApi.svelte'), interchange: await import('./interchangeability'), parser: await import('./parser/parser.svelte'), scripts: await import('./process/scripts'), lorebook: await import('./process/lorebook.svelte'), process: await import('./process/index.svelte'), alert: await import('./alert'), stores: await import('./stores.svelte'), characters: await import('./characters') }),
}
