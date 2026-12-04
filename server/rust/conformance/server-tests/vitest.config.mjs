// The tests in this folder (run-server-tests.mjs / sync-e2e.mjs): node
// environment, one file at a time (each starts real servers; ports come from
// RISUPOST_TEST_PORTS when set). Not part of `pnpm test` (vitest.config.ts
// excludes server/rust/**).
export default {
    test: {
        environment: 'node',
        include: ['server/rust/conformance/server-tests/**/*.test.ts'],
        fileParallelism: false,
        maxWorkers: 1,
        testTimeout: 30_000,
        hookTimeout: 30_000,
    },
}
