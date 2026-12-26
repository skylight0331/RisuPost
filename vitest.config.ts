import { svelte } from "@sveltejs/vite-plugin-svelte"
import { existsSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

const providerPresent = existsSync(new URL('./src/ts/plugins/bundled/provider-manager.plugin.txt', import.meta.url))
const missingProvider = '\0risupost-missing-optional-provider'

export default defineConfig({
  plugins: [
    svelte(),
    // Vite resolves even disabled dynamic imports during test discovery.
    // Keep the optional script absent on a clean checkout and fail if it is ever executed.
    !providerPresent && {
      name: 'missing-optional-provider',
      enforce: 'pre',
      resolveId(id) {
        if (id === './provider-manager.plugin.txt?raw') return missingProvider
      },
      load(id) {
        if (id === missingProvider) return 'throw new Error("Optional provider is not installed")'
      },
    },
  ],
  resolve: {
    alias: {
      src: '/src',
    },
    conditions: ['browser'],
  },
  test: {
    // The checkout can contain native build trees, release packages and
    // independent projects. Only discover this app's test sources.
    include: ['src/**/*.{test,spec}.?(c|m)[jt]s?(x)', 'test/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    environment: 'happy-dom',
    setupFiles: ['vitest.setup.ts'],
    // The compat suite has its own node-environment config
    // (vitest.config.compat.ts); exclude it here so `pnpm test` doesn't pick
    // it up under the wrong environment. tools/** suites use node:test (run
    // with `node --test`), not vitest. server/rust/** holds the server tests
    // run-server-tests.mjs runs against a Rust server binary. .claude/** is
    // local scratch space.
    exclude: ['node_modules/**', 'region-api/node_modules/**', 'test/compat/**', 'server/rust/**', 'tools/**', '.claude/**', 'plugins-illust/**'],
  },
})
