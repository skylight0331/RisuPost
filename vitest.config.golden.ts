import { defineConfig } from 'vitest/config'

// Golden (compatibility regression) suite: test/golden/README.md.
// Node environment; the tests drive the real app (test-hooks build) in
// headless chromium against a real server on a throwaway data folder.
// Files are *.golden.ts so the default `pnpm test` (**/*.test.ts) never
// picks them up. One file at a time: each starts its own server and browser.
export default defineConfig({
    test: {
        environment: 'node',
        include: ['test/golden/**/*.golden.ts'],
        // the PC stays usable: one file, one worker, one headless browser at a time
        fileParallelism: false,
        maxWorkers: 1,
        testTimeout: 180_000,
        hookTimeout: 180_000,
    },
})
