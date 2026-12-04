// The app's one storage handle (server-backed). Its own module since 0.9.0 R5
// so the storage, network and save modules can use it without importing
// globalApi.svelte.ts (which pulls in most of the app); globalApi.svelte.ts
// re-exports it, so `import { forageStorage } from '.../globalApi.svelte'`
// still gives the same object.
import { AutoStorage } from './autoStorage'

export const forageStorage = new AutoStorage()
