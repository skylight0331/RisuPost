import { svelte } from "@sveltejs/vite-plugin-svelte"
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    svelte(),
  ],
  resolve: {
    alias: {
      src: '/src',
    },
    conditions: ['browser'],
  },
  test: {
    environment: 'happy-dom',
    setupFiles: ['vitest.setup.ts'],
    // compat/server suites have their own node-environment configs
    // (vitest.config.compat.ts / vitest.config.server.ts); exclude here so
    // `pnpm test` doesn't pick them up under the wrong environment.
    // tools/** suites use node:test (run with `node --test`), not vitest.
    // server/rust/** holds the patched copies run-node-test.mjs writes to
    // conformance/.out/vitest (they need node-shim and the Rust server).
    exclude: ['node_modules/**', 'test/compat/**', 'server/node/**', 'server/rust/**', 'tools/**'],
  },
})
