import { defineConfig } from 'vite'
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte'
import { readFileSync } from 'node:fs'

// Deliberately separate from the chat app, its service worker, assets and ML dependencies.
export default defineConfig({
    root: 'region',
    define: { __RISUPOST_VERSION__: JSON.stringify(JSON.parse(readFileSync('./src-tauri/tauri.conf.json', 'utf8')).version) },
    base: './',
    publicDir: false,
    cacheDir: '../node_modules/.vite-region',
    plugins: [
        svelte({ preprocess: vitePreprocess() }),
        {
            name: 'watch-shared-region-components',
            configureServer(server) {
                server.watcher.add('src/lib/Region')
            },
        },
    ],
    server: { host: '127.0.0.1', port: 5196, strictPort: true },
    preview: { host: '127.0.0.1', port: 4196, strictPort: true },
    build: { outDir: '../dist-region', emptyOutDir: true },
})
