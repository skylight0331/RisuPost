// Its own module since 0.9.0 R5 so the low-level modules (alert, file I/O, the
// popup list) can wait without importing util.ts; util.ts re-exports it.
export function sleep(ms: number) {
    return new Promise( resolve => setTimeout(resolve, ms) );
}
