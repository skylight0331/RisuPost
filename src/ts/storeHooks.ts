// Callbacks stores.svelte.ts runs on store changes, registered by the modules
// that own the work (0.9.0 R5). stores.svelte.ts used to import
// process/modules.ts and process/scripts.ts for this, which put the stores in
// the middle of the app's import cycle; now those modules register here when
// they load (both load during start-up, before the stores' effect first runs).
// A module of its own (not part of stores.svelte.ts) so tests that mock the
// stores still load the modules that register.
let moduleUpdateHandler: (() => void) | null = null
let scriptCacheResetHandler: (() => void) | null = null

/** process/modules.ts: recompute module state when the modules in use may have changed. */
export function setModuleUpdateHandler(fn: () => void) { moduleUpdateHandler = fn }
/** process/scripts.ts: drop the script result cache when the GUI reloads. */
export function setScriptCacheResetHandler(fn: () => void) { scriptCacheResetHandler = fn }

export function runModuleUpdate() { moduleUpdateHandler?.() }
export function runScriptCacheReset() { scriptCacheResetHandler?.() }
