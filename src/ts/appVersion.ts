// The build's version strings (vite.config.ts `define`). Their own module since
// 0.9.0 R5 so alert.ts can read them without importing the database barrel;
// storage/database.svelte.ts re-exports them. (appVer stays in
// database.svelte.ts: the version bump looks for it there.)
export const nodeOnlyVer: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0'
/** RisuPost's own version (src-tauri/tauri.conf.json), for display only. */
export const risupostVer: string = typeof __RISUPOST_VERSION__ !== 'undefined' ? __RISUPOST_VERSION__ : '0.0.0'
