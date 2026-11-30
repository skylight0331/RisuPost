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
    pluginStorageStore,
    additionalSettingsMenu,
    generationCards,
    /** The Android back key's page side (MainActivity asks window.__risupostBack). */
    shellBack: () => handleShellBack(),
    selectedChar: () => get(selectedCharID),
    generating: () => [...get(generationStates).entries()].map(([k, v]) => ({ key: k, id: v.generationId, kind: v.kind })),
}
