// Shared state for rootFreeze.test.ts: two separately mounted roots read it,
// so one write schedules both in the same batch (like a chat message root
// and the App root reading the database).
export const fx = $state({
    n: 0,
    boom: false,
    /** Like DBState.db.characters and the selected index. */
    chars: [{ ttsMode: 'none' }] as { ttsMode: string }[],
    sel: 0,
})

/** Calls MessageLike received through its exported functions, by instance. */
export const applied: { instance: number, kind: 'streaming' | 'reroll', state: unknown }[] = []
let instances = 0
export function nextInstance() { return ++instances }
