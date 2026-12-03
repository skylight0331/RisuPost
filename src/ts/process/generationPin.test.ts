import { get, writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[], globalChatVariables: {} as Record<string, string> } }

vi.mock('../stores.svelte', () => ({ DBState, selectedCharID }))
vi.mock('../util', () => ({ parseKeyValue: () => [] }))

const pin = await import('./generationPin')
const { runAwaitedPluginHook } = await import('./generationState')
const { getChatVar, setChatVar, getGlobalChatVar } = await import('../parser/chatVar.svelte')

function chat(id: string, vars: Record<string, string> = {}) {
    return { id, message: [], scriptstate: Object.fromEntries(Object.entries(vars).map(([k, v]) => ['$' + k, v])) } as any
}

function char(chaId: string, chats: any[], chatPage = 0) {
    return { chaId, chats, chatPage, defaultVariables: '' } as any
}

beforeEach(() => {
    pin.resetGenerationPins()
    selectedCharID.set(0)
    DBState.db.characters = [
        char('A', [chat('a1', { mood: 'a1' }), chat('a2', { mood: 'a2' })]),
        char('B', [chat('b1', { mood: 'b1' })]),
    ]
    DBState.db.globalChatVariables = { toggle_x: '1' }
})

describe('generation pin', () => {
    test('without a pin, current = the screen', () => {
        selectedCharID.set(1)
        expect(pin.activeCharIndex()).toBe(1)
        expect(pin.activeChatIndexOf(DBState.db.characters[0])).toBe(0)
        expect(getChatVar('mood')).toBe('b1')
    })

    test('a pinned send keeps reading and writing its own chat after the screen moves', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        // The user opens another bot, then another chat of the same bot.
        selectedCharID.set(1)
        expect(pin.activeCharIndex()).toBe(0)
        expect(getChatVar('mood')).toBe('a1')
        setChatVar('mood', 'written')
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('written')
        expect(DBState.db.characters[1].chats[0].scriptstate.$mood).toBe('b1')

        selectedCharID.set(0)
        DBState.db.characters[0].chatPage = 1
        expect(pin.activeChatIndexOf(DBState.db.characters[0])).toBe(0)
        expect(getChatVar('mood')).toBe('written')

        pin.releaseGenerationPin(token)
        expect(getChatVar('mood')).toBe('a2')
    })

    test('follows its chat by id when chats or characters move', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        DBState.db.characters.reverse()
        DBState.db.characters[1].chats.reverse()
        expect(pin.activeCharIndex()).toBe(1)
        expect(pin.activeChatIndexOf(DBState.db.characters[1])).toBe(1)
        expect(getChatVar('mood')).toBe('a1')
        pin.releaseGenerationPin(token)
    })

    test('a deleted pinned character points at nothing, not at the screen', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        DBState.db.characters.splice(0, 1)
        selectedCharID.set(0)
        expect(pin.activeCharIndex()).toBe(-1)
        expect(setChatVar('mood', 'x')).toBe(false)
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('b1')
        pin.releaseGenerationPin(token)
    })

    test('nested pins: the newest wins, each release removes only its own', () => {
        const outer = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        const inner = pin.pinGenerationTarget({ chaId: 'B', chatId: 'b1' }, { charIndex: 1, chatIndex: 0 })
        expect(pin.activeCharIndex()).toBe(1)
        pin.releaseGenerationPin(outer)
        expect(pin.activeCharIndex()).toBe(1)
        pin.releaseGenerationPin(inner)
        expect(pin.hasGenerationPin()).toBe(false)
    })

    test('a synchronous scope reads another character (rendering it) without leaking', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        selectedCharID.set(1)
        expect(pin.withCharacterScope(1, () => getChatVar('mood'))).toBe('b1')
        expect(getChatVar('mood')).toBe('a1')
        expect(() => pin.withCharacterScope(1, () => { throw new Error('x') })).toThrow()
        expect(getChatVar('mood')).toBe('a1')
        pin.releaseGenerationPin(token)
    })

    test('prompt toggles stay as the send started; follow-ups inherit them', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 }, { toggle_x: '1' })
        DBState.db.globalChatVariables.toggle_x = '0' // another chat's toggles applied
        DBState.db.globalChatVariables.other = 'live'
        expect(getGlobalChatVar('toggle_x')).toBe('1')
        expect(getGlobalChatVar('toggle_missing')).toBe('null')
        expect(getGlobalChatVar('other')).toBe('live')
        const follow = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        expect(getGlobalChatVar('toggle_x')).toBe('1')
        pin.releaseGenerationPin(follow)
        pin.releaseGenerationPin(token)
        expect(getGlobalChatVar('toggle_x')).toBe('0')
    })

    test('plugin API: the generating chat only inside a hook the send awaits', async () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        selectedCharID.set(1)
        expect(pin.pluginCharIndex()).toBe(1)
        expect(await runAwaitedPluginHook(() => pin.pluginCharIndex())).toBe(0)
        pin.releaseGenerationPin(token)
    })

    // ── 0.7.2 pin review ──

    test('the screen scope reads the open chat, also another chat of the generating bot', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        // Same bot, other chat on screen.
        DBState.db.characters[0].chatPage = 1
        expect(getChatVar('mood')).toBe('a1')
        expect(pin.withShownScope(() => getChatVar('mood'))).toBe('a2')
        pin.withShownScope(() => setChatVar('mood', 'shown-write'))
        expect(DBState.db.characters[0].chats[1].scriptstate.$mood).toBe('shown-write')
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('a1')
        // Another bot on screen.
        selectedCharID.set(1)
        expect(pin.withShownScope(() => getChatVar('mood'))).toBe('b1')
        expect(getChatVar('mood')).toBe('a1')
        pin.releaseGenerationPin(token)
    })

    test('an explicit chat scope reads that chat; nested scopes keep the outer one', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        expect(pin.withCharacterScope(0, () => getChatVar('mood'), 1)).toBe('a2')
        expect(pin.withCharacterScope(0, () => pin.inCharacterScope(), 1)).toBe(true)
        expect(pin.inCharacterScope()).toBe(false)
        pin.releaseGenerationPin(token)
    })

    test('without a pin the screen scope changes nothing', () => {
        selectedCharID.set(1)
        expect(pin.withShownScope(() => getChatVar('mood'))).toBe('b1')
        expect(pin.inCharacterScope()).toBe(false)
    })

    test('a vanished pinned chat points at nothing, not at the open chat', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        DBState.db.characters[0].chats.splice(0, 1) // a1 deleted elsewhere; a2 is now index 0
        DBState.db.characters[0].chatPage = 0
        expect(pin.activeChatIndexOf(DBState.db.characters[0])).toBe(-1)
        expect(getChatVar('mood')).toBe('null')
        expect(setChatVar('mood', 'x')).toBe(false)
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('a2')
        pin.releaseGenerationPin(token)
    })

    test('a send for another chat conflicts with a live pin; follow-ups of the same chat do not', () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        const live = () => true
        expect(pin.conflictingGenerationPin({ chaId: 'A', chatId: 'a1' }, live)).toBeNull()
        expect(pin.conflictingGenerationPin({ chaId: 'B', chatId: 'b1' }, live)).toEqual({ chaId: 'A', chatId: 'a1' })
        expect(pin.conflictingGenerationPin({ chaId: 'A', chatId: 'a2' }, live)).toEqual({ chaId: 'A', chatId: 'a1' })
        // A send stuck after Stop force-released it does not block forever.
        expect(pin.conflictingGenerationPin({ chaId: 'B', chatId: 'b1' }, () => false)).toBeNull()
        pin.releaseGenerationPin(token)
        expect(pin.conflictingGenerationPin({ chaId: 'B', chatId: 'b1' }, live)).toBeNull()
    })

    test('plugin writes go to the character handed back, not the one at the current position', async () => {
        const token = pin.pinGenerationTarget({ chaId: 'A', chatId: 'a1' }, { charIndex: 0, chatIndex: 0 })
        selectedCharID.set(1)
        // A panel read B before the hook, writes it while the send awaits a hook.
        expect(await runAwaitedPluginHook(() => pin.pluginWriteCharIndex('B'))).toBe(1)
        expect(await runAwaitedPluginHook(() => pin.pluginWriteCharIndex('A'))).toBe(0)
        expect(pin.pluginWriteCharIndex('A')).toBe(0)
        expect(pin.pluginWriteCharIndex(undefined)).toBe(1)
        expect(pin.pluginWriteCharIndex('missing')).toBe(1)
        pin.releaseGenerationPin(token)
    })
})

// ── 0.8.5: several sends at once (the send lock) ──
describe('send lock', () => {
    const A = { ref: { chaId: 'A', chatId: 'a1' }, at: { charIndex: 0, chatIndex: 0 } }
    const B = { ref: { chaId: 'B', chatId: 'b1' }, at: { charIndex: 1, chatIndex: 0 } }
    const tick = () => new Promise<void>((r) => setTimeout(r, 0))
    function deferred<T = void>() {
        let resolve!: (v: T) => void
        const promise = new Promise<T>((r) => { resolve = r })
        return { promise, resolve }
    }

    test('FIFO: a second chat waits for its turn, a third after it', async () => {
        const order: string[] = []
        const gateA = deferred()
        const runA = pin.runPinned(A.ref, A.at, undefined, async () => {
            order.push('A start')
            await gateA.promise
            order.push('A end')
        })
        const runB = pin.runPinned(B.ref, B.at, undefined, () => { order.push('B') })
        const runA2 = pin.runPinned({ chaId: 'A', chatId: 'a2' }, { charIndex: 0, chatIndex: 1 }, undefined, () => { order.push('A2') })
        await tick()
        expect(order).toEqual(['A start'])
        gateA.resolve()
        await Promise.all([runA, runB, runA2])
        expect(order).toEqual(['A start', 'A end', 'B', 'A2'])
    })

    test('re-entrant for the chat holding the lock (a follow-up send)', async () => {
        const seen = await pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            expect(pin.isLaneHolding(A.ref, A.at)).toBe(true)
            return await pin.runPinned(A.ref, A.at, undefined, () => pin.activeCharIndex(), hold)
        })
        expect(seen).toBe(0)
        expect(pin.isLanePinned(A.ref, A.at)).toBe(false)
    })

    test('while A waits on the network (yieldLane), B runs with B as the current chat', async () => {
        selectedCharID.set(1) // screen on B; irrelevant to both
        const net = deferred<string>()
        const reads: string[] = []
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            reads.push('A before: ' + getChatVar('mood'))
            const body = await pin.yieldLane(hold, () => net.promise)
            reads.push('A after: ' + getChatVar('mood') + ' ' + body)
        })
        await tick()
        await pin.runPinned(B.ref, B.at, undefined, async () => {
            reads.push('B: ' + getChatVar('mood'))
            setChatVar('mood', 'b-written')
        })
        net.resolve('reply')
        await runA
        expect(reads).toEqual(['A before: a1', 'B: b1', 'A after: a1 reply'])
        expect(DBState.db.characters[1].chats[0].scriptstate.$mood).toBe('b-written')
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('a1')
    })

    test('A takes its turn back before returning from yieldLane: B mid-work is not interrupted', async () => {
        const net = deferred<void>()
        const gateB = deferred<void>()
        const order: string[] = []
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            await pin.yieldLane(hold, () => net.promise)
            order.push('A resumed: ' + pin.activeCharIndex())
        })
        await tick()
        const runB = pin.runPinned(B.ref, B.at, undefined, async () => {
            order.push('B start')
            net.resolve() // A's network wait ends while B holds the lock
            await tick()
            order.push('B still current: ' + pin.activeCharIndex())
            await gateB.promise
            order.push('B end')
        })
        await tick()
        await tick()
        expect(order).toEqual(['B start', 'B still current: 1'])
        gateB.resolve()
        await Promise.all([runA, runB])
        expect(order).toEqual(['B start', 'B still current: 1', 'B end', 'A resumed: 0'])
    })

    test('no yield while a script runs (the script engines share one mutex)', async () => {
        const net = deferred<void>()
        let bRan = false
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            const script = pin.enterScriptRun()
            try {
                await pin.yieldLane(hold, async () => {
                    await tick()
                    // B could not take the lock meanwhile.
                    expect(bRan).toBe(false)
                    await net.promise
                })
            } finally {
                pin.exitScriptRun(script)
            }
        })
        await tick()
        const runB = pin.runPinned(B.ref, B.at, undefined, () => { bRan = true })
        await tick()
        expect(bRan).toBe(false)
        net.resolve()
        await Promise.all([runA, runB])
        expect(bRan).toBe(true)
    })

    test('inLane: work of a yielded send (a stream chunk) waits for its turn and reads its own chat', async () => {
        const net = deferred<void>()
        const reads: string[] = []
        const gateB = deferred<void>()
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            await pin.yieldLane(hold, async () => {
                await net.promise
                // A chunk of A's stream, while B holds the lock.
                reads.push('chunk: ' + await pin.inLane(hold, () => getChatVar('mood')))
            })
        })
        await tick()
        const runB = pin.runPinned(B.ref, B.at, undefined, async () => {
            net.resolve()
            await tick()
            await tick()
            reads.push('B: ' + getChatVar('mood'))
            await gateB.promise
        })
        await tick()
        await tick()
        expect(reads).toEqual(['B: b1'])
        gateB.resolve()
        await Promise.all([runA, runB])
        expect(reads).toEqual(['B: b1', 'chunk: a1'])
    })

    test('a follow-up yields together with the send it continues', async () => {
        const net = deferred<void>()
        let bRan = false
        const runA = pin.runPinned(A.ref, A.at, undefined, async (outer) => {
            await pin.runPinned(A.ref, A.at, undefined, async (inner) => {
                await pin.yieldLane(inner, async () => {
                    await tick()
                    await tick()
                    expect(bRan).toBe(true)
                    await net.promise
                })
            }, outer)
        })
        await tick()
        const runB = pin.runPinned(B.ref, B.at, undefined, () => { bRan = true })
        await tick()
        net.resolve()
        await Promise.all([runA, runB])
    })

    test('a force-released chat (Stop that could not stop) never takes the lock again', async () => {
        const { stopGeneration, startGeneration, registerAbort, endAllGenerations } = await import('./generationState')
        vi.useFakeTimers()
        try {
            const net = deferred<void>()
            let continued = false
            const ctrl = new AbortController()
            registerAbort('a1', ctrl)
            startGeneration('a1', 'gen-a')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
            const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
                await pin.yieldLane(hold, () => net.promise)
                continued = true
            })
            await vi.advanceTimersByTimeAsync(0)
            stopGeneration('a1')
            await vi.advanceTimersByTimeAsync(60_000)
            net.resolve()
            await expect(runA).rejects.toBeInstanceOf(pin.LaneReleasedError)
            expect(continued).toBe(false)
            // Other chats are not held up.
            expect(await pin.runPinned(B.ref, B.at, undefined, () => pin.activeCharIndex())).toBe(1)
            endAllGenerations()
        } finally {
            vi.useRealTimers()
        }
    })

    test('a read outside the lock with two sends running is logged once per call site', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const netA = deferred<void>()
        const netB = deferred<void>()
        const runA = pin.runPinned(A.ref, A.at, undefined, (hold) => pin.yieldLane(hold, () => netA.promise))
        const runB = pin.runPinned(B.ref, B.at, undefined, (hold) => pin.yieldLane(hold, () => netB.promise))
        await tick()
        // Nobody holds the lock: falls back to the newest pin, as before 0.8.5.
        const results: number[] = []
        for (let i = 0; i < 3; i++) results.push(pin.activeCharIndex())
        expect(results).toEqual([1, 1, 1])
        expect(warn.mock.calls.filter((c) => String(c[0]).includes('[generationPin]')).length).toBe(1)
        netA.resolve(); netB.resolve()
        await Promise.all([runA, runB])
        warn.mockRestore()
    })

    test('a send started from a script or hook that another send awaits is refused (would wait forever)', async () => {
        const gate = deferred<void>()
        let seenInScript: boolean | null = null
        let seenInHook: boolean | null = null
        let seenPlain: boolean | null = null
        const runA = pin.runPinned(A.ref, A.at, undefined, async () => {
            seenPlain = pin.lockHeldByAwaitingSend(B.ref, B.at)
            const script = pin.enterScriptRun()
            seenInScript = pin.lockHeldByAwaitingSend(B.ref, B.at)
            // Its own chat is a follow-up, never refused.
            expect(pin.lockHeldByAwaitingSend(A.ref, A.at)).toBe(false)
            pin.exitScriptRun(script)
            await runAwaitedPluginHook(async () => {
                seenInHook = pin.lockHeldByAwaitingSend(B.ref, B.at)
                await gate.promise
            })
        })
        await tick()
        gate.resolve()
        await runA
        expect(seenPlain).toBe(false)
        expect(seenInScript).toBe(true)
        expect(seenInHook).toBe(true)
        // Nobody holds the lock: nothing to wait for.
        expect(pin.lockHeldByAwaitingSend(B.ref, B.at)).toBe(false)
    })

    test('shown chat generating follows the screen, not any chat', async () => {
        const { startGeneration, endGeneration } = await import('./generationState')
        selectedCharID.set(1)
        startGeneration('a1', 'gen-a')
        expect(pin.isShownChatGenerating()).toBe(false)
        selectedCharID.set(0)
        expect(pin.isShownChatGenerating()).toBe(true)
        endGeneration('a1')
        expect(pin.isShownChatGenerating()).toBe(false)
    })
})

// ── 0.8.5 review fixes ──
describe('send lock: review fixes', () => {
    const A = { ref: { chaId: 'A', chatId: 'a1' }, at: { charIndex: 0, chatIndex: 0 } }
    const B = { ref: { chaId: 'B', chatId: 'b1' }, at: { charIndex: 1, chatIndex: 0 } }
    const tick = () => new Promise<void>((r) => setTimeout(r, 0))
    function deferred<T = void>() {
        let resolve!: (v: T) => void
        const promise = new Promise<T>((r) => { resolve = r })
        return { promise, resolve }
    }

    // #1: a send stuck in an in-lock await (a start trigger) is force-released;
    // it wakes later. Before: its pin was gone, so its code resolved to the
    // screen or to the chat holding the lock.
    test('a force-released send keeps its pin: alone it still reads its own chat; it knows it may not write', async () => {
        const { stopGeneration, startGeneration, registerAbort, endAllGenerations } = await import('./generationState')
        vi.useFakeTimers()
        try {
            selectedCharID.set(1) // the screen shows B
            const trigger = deferred<void>()
            const seen: { idx: number, dead: boolean }[] = []
            registerAbort('a1', new AbortController())
            startGeneration('a1', 'gen-a')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
            const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
                await trigger.promise // in-lock, never yields
                seen.push({ idx: pin.activeCharIndex(), dead: hold.lane.dead })
            })
            await vi.advanceTimersByTimeAsync(0)
            stopGeneration('a1')
            await vi.advanceTimersByTimeAsync(60_000) // force release
            expect(pin.hasGenerationPin()).toBe(true)
            // Nothing else runs: A's code (and "current") still means A, not the screen.
            trigger.resolve()
            await runA
            expect(seen).toEqual([{ idx: 0, dead: true }])
            expect(pin.hasGenerationPin()).toBe(false)
            endAllGenerations()
        } finally {
            vi.useRealTimers()
        }
    })

    test('with another chat holding the lock the dead pin is not used by that chat', async () => {
        const { stopGeneration, startGeneration, registerAbort, endAllGenerations } = await import('./generationState')
        vi.useFakeTimers()
        try {
            const trigger = deferred<void>()
            let deadSeen = false
            registerAbort('a1', new AbortController())
            startGeneration('a1', 'gen-a')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
            const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
                await trigger.promise
                deadSeen = hold.lane.dead
            })
            await vi.advanceTimersByTimeAsync(0)
            stopGeneration('a1')
            await vi.advanceTimersByTimeAsync(60_000)
            const gateB = deferred<void>()
            const reads: number[] = []
            const runB = pin.runPinned(B.ref, B.at, undefined, async () => {
                reads.push(pin.activeCharIndex())
                trigger.resolve() // A wakes while B holds the lock
                await vi.advanceTimersByTimeAsync(0)
                reads.push(pin.activeCharIndex())
                await gateB.promise
            })
            await vi.advanceTimersByTimeAsync(0)
            gateB.resolve()
            await Promise.all([runA, runB])
            expect(reads).toEqual([1, 1])
            // A's own code sees it was released (sendChat: stillOwned) and does not write.
            expect(deadSeen).toBe(true)
            endAllGenerations()
        } finally {
            vi.useRealTimers()
        }
    })

    // #2
    test('stream work Stop gave up on never runs after the send ended', async () => {
        const netA = deferred<void>()
        const gateB = deferred<void>()
        let ran = false
        let flush!: Promise<unknown>
        const ctl = new AbortController()
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            await pin.yieldLane(hold, async () => {
                await netA.promise
                // A flush queued while B holds the lock, then given up (Stop).
                flush = pin.inLane(hold, () => { ran = true }, ctl.signal).catch((e) => e)
                ctl.abort()
            })
        })
        await tick()
        const runB = pin.runPinned(B.ref, B.at, undefined, async () => {
            netA.resolve()
            await tick(); await tick()
            await gateB.promise
        })
        await tick(); await tick()
        gateB.resolve()
        await Promise.all([runA, runB])
        expect(await flush).toBeInstanceOf(pin.LaneReleasedError)
        expect(ran).toBe(false)
    })

    test('inLane for a send that already ended throws instead of running', async () => {
        let saved: any
        await pin.runPinned(A.ref, A.at, undefined, (hold) => { saved = hold })
        let ran = false
        await expect(pin.inLane(saved, () => { ran = true })).rejects.toBeInstanceOf(pin.LaneReleasedError)
        expect(ran).toBe(false)
    })

    test('runPinned stopped while waiting for its turn leaves the queue and never runs', async () => {
        const gateA = deferred<void>()
        const runA = pin.runPinned(A.ref, A.at, undefined, () => gateA.promise)
        const ctl = new AbortController()
        let ran = false
        const runB = pin.runPinned(B.ref, B.at, undefined, () => { ran = true }, null, ctl.signal)
        await tick()
        expect(pin.laneWaitOf('b1')).toMatchObject({ holderGenKey: 'a1' })
        ctl.abort()
        await expect(runB).rejects.toBeInstanceOf(pin.LaneReleasedError)
        expect(pin.laneWaitOf('b1')).toBeNull()
        gateA.resolve()
        await runA
        expect(ran).toBe(false)
    })

    // #11
    test('script runs count per lane: another chat still yields, a dead lane does not pin the count', async () => {
        const netA = deferred<void>()
        const netB = deferred<void>()
        let script: any
        let aYielded = false
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            script = pin.enterScriptRun() // A runs a script that waits
            await pin.yieldLane(hold, async () => { aYielded = !pin.isLaneHolding(A.ref, A.at); await netA.promise })
            pin.exitScriptRun(script)
        })
        await tick()
        // A did not let go (its script runs): B waits.
        let bStarted = false
        const runB = pin.runPinned(B.ref, B.at, undefined, async (hold) => {
            bStarted = true
            await pin.yieldLane(hold, () => netB.promise)
        })
        await tick()
        expect(bStarted).toBe(false)
        netA.resolve()
        await runA
        await tick()
        expect(bStarted).toBe(true)
        // B yields although A's script count was A's: other chats run meanwhile.
        expect(pin.isLaneHolding(B.ref, B.at)).toBe(false)
        netB.resolve()
        await runB
        expect(aYielded).toBe(false)
    })

    test('a script run with no send holding the lock does not stop sends from yielding', async () => {
        const screenScript = pin.enterScriptRun() // a display script on screen
        const net = deferred<void>()
        const runA = pin.runPinned(A.ref, A.at, undefined, (hold) => pin.yieldLane(hold, () => net.promise))
        await tick()
        expect(pin.isLaneHolding(A.ref, A.at)).toBe(false)
        net.resolve()
        await runA
        pin.exitScriptRun(screenScript)
    })

    // #16
    test('force release finds the lane by its generation: another old chat without an id is not killed', async () => {
        const { stopGeneration, startGeneration, registerAbort, endAllGenerations } = await import('./generationState')
        vi.useFakeTimers()
        try {
            const L1 = { ref: { chaId: 'A' }, at: { charIndex: 0, chatIndex: 0 } }
            const L2 = { ref: { chaId: 'A' }, at: { charIndex: 0, chatIndex: 1 } }
            const stuck = deferred<void>()
            registerAbort('nochat', new AbortController())
            startGeneration('nochat', 'gen-old')
            pin.tagLaneGeneration(L1.ref, L1.at, 'gen-old')
            const run1 = pin.runPinned(L1.ref, L1.at, undefined, (hold) => pin.yieldLane(hold, () => stuck.promise))
            // Other old chat: a suggestion request waiting on the network.
            const net2 = deferred<void>()
            let second = 'pending'
            const run2 = pin.runPinned(L2.ref, L2.at, undefined, (hold) => pin.yieldLane(hold, () => net2.promise)).then(() => { second = 'done' }, () => { second = 'killed' })
            await vi.advanceTimersByTimeAsync(0)
            stopGeneration('nochat')
            await vi.advanceTimersByTimeAsync(60_000)
            net2.resolve()
            await vi.advanceTimersByTimeAsync(0)
            await run2
            expect(second).toBe('done')
            stuck.resolve()
            await expect(run1).rejects.toBeInstanceOf(pin.LaneReleasedError)
            endAllGenerations()
        } finally {
            vi.useRealTimers()
        }
    })

    // #13
    test('the hold yielding right now is visible to the transport call it starts (interceptors)', async () => {
        let seen: any = 'unset'
        let later: any = 'unset'
        await pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            await pin.yieldLane(hold, async () => {
                seen = pin.currentYieldingHold()
                await tick()
                later = pin.currentYieldingHold()
            })
            expect(seen).toBe(hold)
        })
        expect(later).toBeNull()
        expect(pin.currentYieldingHold()).toBeNull()
    })
})

describe('send lock: second review fixes', () => {
    const A = { ref: { chaId: 'A', chatId: 'a1' }, at: { charIndex: 0, chatIndex: 0 } }
    const B = { ref: { chaId: 'B', chatId: 'b1' }, at: { charIndex: 1, chatIndex: 0 } }
    const tick = () => new Promise<void>((r) => setTimeout(r, 0))
    function deferred<T = void>() {
        let resolve!: (v: T) => void
        const promise = new Promise<T>((r) => { resolve = r })
        return { promise, resolve }
    }

    // A force-released send (A) wakes while B holds the lock.
    async function deadAWhileBHolds(body: (holdA: any) => void | Promise<void>) {
        const { stopGeneration, startGeneration, registerAbort, endAllGenerations } = await import('./generationState')
        vi.useFakeTimers()
        try {
            const netA = deferred<void>()
            let holdA: any
            registerAbort('a1', new AbortController())
            startGeneration('a1', 'gen-a')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
            const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
                holdA = hold
                await pin.yieldLane(hold, () => netA.promise)
            }).catch((e) => e)
            await vi.advanceTimersByTimeAsync(0)
            const runB = pin.runPinned(B.ref, B.at, undefined, async () => {
                stopGeneration('a1')
                await vi.advanceTimersByTimeAsync(10_000) // force release
                expect(holdA.lane.dead).toBe(true)
                expect(pin.activeCharIndex()).toBe(1)
                await body(holdA)
            })
            await runB
            netA.resolve()
            expect(await runA).toBeInstanceOf(pin.LaneReleasedError)
            endAllGenerations()
        } finally {
            vi.useRealTimers()
        }
    }

    // A6
    test('yieldLane of a force-released send throws and starts nothing', async () => {
        await deadAWhileBHolds(async (holdA) => {
            let started = false
            await expect(pin.yieldLane(holdA, () => { started = true })).rejects.toBeInstanceOf(pin.LaneReleasedError)
            expect(started).toBe(false)
        })
    })

    // A1/A3: {{setvar}} and scripts of a send resolve through its own scope.
    test('withSendScope: a send reads and writes its own chat with its own toggles, whichever chat holds the lock', async () => {
        const netA = deferred<void>()
        const gateB = deferred<void>()
        let holdA: any
        const runA = pin.runPinned(A.ref, A.at, { toggle_x: 'A' }, async (hold) => {
            holdA = hold
            await pin.yieldLane(hold, () => netA.promise)
        })
        await tick()
        const runB = pin.runPinned(B.ref, B.at, { toggle_x: 'B' }, async () => {
            expect(getChatVar('mood')).toBe('b1')
            pin.withSendScope(holdA, () => {
                expect(getChatVar('mood')).toBe('a1')
                expect(getGlobalChatVar('toggle_x')).toBe('A')
                setChatVar('mood', 'set by A')
            })
            expect(getGlobalChatVar('toggle_x')).toBe('B')
            await gateB.promise
        })
        await tick()
        gateB.resolve()
        await runB
        netA.resolve()
        await runA
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('set by A')
        expect(DBState.db.characters[1].chats[0].scriptstate.$mood).toBe('b1')
    })

    test('withSendScope finds the chat by id after the list moved, and throws when it is gone', async () => {
        await pin.runPinned(A.ref, A.at, undefined, (hold) => {
            DBState.db.characters[0].chats.unshift(chat('a0', { mood: 'a0' }))
            expect(pin.withSendScope(hold, () => getChatVar('mood'))).toBe('a1')
            DBState.db.characters[0].chats.splice(1, 1)
            expect(() => pin.withSendScope(hold, () => setChatVar('mood', 'x'))).toThrow(pin.LaneReleasedError)
        })
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('a0')
    })

    test('withSendScope of a force-released send throws: its {{setvar}} never lands in the chat holding the lock', async () => {
        await deadAWhileBHolds((holdA) => {
            let ran = false
            expect(() => pin.withSendScope(holdA, () => { ran = true; setChatVar('mood', 'stale A') })).toThrow(pin.LaneReleasedError)
            expect(ran).toBe(false)
        })
        expect(DBState.db.characters[1].chats[0].scriptstate.$mood).toBe('b1')
        expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('a1')
    })

    // B1
    test('laneWaitOf reports a send waiting to start, not a running send waiting for its turn', async () => {
        const netA = deferred<void>()
        const gateB = deferred<void>()
        let inLaneDone!: Promise<unknown>
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            await pin.yieldLane(hold, async () => {
                await netA.promise
                inLaneDone = pin.inLane(hold, () => 'chunk') // a stream piece of A
            })
        })
        await tick()
        const runB = pin.runPinned(B.ref, B.at, undefined, () => gateB.promise)
        await tick()
        netA.resolve()
        await tick(); await tick()
        // A's stream piece and A's return from the network wait behind B: A runs, it does not wait to start.
        expect(pin.laneWaitOf('a1')).toBeNull()
        // A send of another chat C waiting to start does count, and stays the same wait.
        const C = { ref: { chaId: 'A', chatId: 'a2' }, at: { charIndex: 0, chatIndex: 1 } }
        const ctl = new AbortController()
        const runC = pin.runPinned(C.ref, C.at, undefined, () => 'c', null, ctl.signal).catch((e) => e)
        await tick()
        const w = pin.laneWaitOf('a2')
        expect(w).toMatchObject({ holderGenKey: 'b1' })
        expect(pin.laneWaitOf('a2')?.wait).toBe(w!.wait)
        expect(pin.isStillWaiting(w!.wait)).toBe(true)
        ctl.abort()
        await runC
        expect(pin.isStillWaiting(w!.wait)).toBe(false)
        gateB.resolve()
        await Promise.all([runA, runB, inLaneDone])
    })

    // B3
    test('dead pins: used only for a while, and dropped when their send returns', async () => {
        const { stopGeneration, startGeneration, registerAbort, endAllGenerations } = await import('./generationState')
        vi.useFakeTimers()
        try {
            selectedCharID.set(1)
            const stuck = deferred<void>()
            registerAbort('a1', new AbortController())
            startGeneration('a1', 'gen-a')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
            const runA = pin.runPinned(A.ref, A.at, undefined, () => stuck.promise)
            await vi.advanceTimersByTimeAsync(0)
            stopGeneration('a1')
            await vi.advanceTimersByTimeAsync(10_000)
            expect(pin.activeCharIndex()).toBe(0) // the stuck send's own code, alone
            await vi.advanceTimersByTimeAsync(pin.DEAD_PIN_TTL_MS)
            expect(pin.hasGenerationPin()).toBe(false)
            expect(pin.activeCharIndex()).toBe(1) // the screen again
            stuck.resolve()
            await runA

            // Its send returning drops its dead pin before the time limit.
            const stuck2 = deferred<void>()
            registerAbort('a1', new AbortController())
            startGeneration('a1', 'gen-a2')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a2')
            const runA2 = pin.runPinned(A.ref, A.at, undefined, () => stuck2.promise)
            await vi.advanceTimersByTimeAsync(0)
            stopGeneration('a1')
            await vi.advanceTimersByTimeAsync(10_000)
            expect(pin.hasGenerationPin()).toBe(true)
            stuck2.resolve()
            await runA2
            expect(pin.hasGenerationPin()).toBe(false)
            expect(pin.activeCharIndex()).toBe(1)
            endAllGenerations()
        } finally {
            vi.useRealTimers()
        }
    })

    // B2
    test('Stop of a send still preparing: its stuck input step is force-released and its slot freed', async () => {
        const gs = await import('./generationState')
        vi.useFakeTimers()
        try {
            const prep = gs.beginPreparing('a1')!
            pin.tagLaneGeneration(A.ref, A.at, gs.preparingIdOf('a1', prep)!)
            const inputTrigger = deferred<void>()
            let deadAfter: boolean | null = null
            const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
                await inputTrigger.promise // a Lua input trigger that never returns
                deadAfter = hold.lane.dead
            }, null, prep.signal)
            await vi.advanceTimersByTimeAsync(0)
            // B waits behind the stuck input step.
            let bRan = false
            const runB = pin.runPinned(B.ref, B.at, undefined, () => { bRan = true })
            await vi.advanceTimersByTimeAsync(0)
            expect(bRan).toBe(false)
            expect(pin.laneWaitOf('b1')).toMatchObject({ holderGenKey: 'a1' })
            const released: string[] = []
            gs.stopPreparing('a1', { onForceReleased: (k) => released.push(k) })
            expect(prep.signal.aborted).toBe(true)
            await vi.advanceTimersByTimeAsync(gs.STOP_GRACE_MS)
            await runB
            expect(bRan).toBe(true)
            expect(released).toEqual(['a1'])
            expect(get(gs.preparingGenerations).has('a1')).toBe(false)
            inputTrigger.resolve()
            await runA
            expect(deadAfter).toBe(true) // the screen's input step sees it and writes nothing
        } finally {
            vi.useRealTimers()
        }
    })

    test('Stop of a send preparing that does stop in time releases nothing', async () => {
        const gs = await import('./generationState')
        vi.useFakeTimers()
        try {
            const prep = gs.beginPreparing('a1')!
            pin.tagLaneGeneration(A.ref, A.at, gs.preparingIdOf('a1', prep)!)
            const released: string[] = []
            gs.stopPreparing('a1', { onForceReleased: (k) => released.push(k) })
            gs.endPreparing('a1', prep)
            await vi.advanceTimersByTimeAsync(gs.STOP_GRACE_MS)
            expect(released).toEqual([])
        } finally {
            vi.useRealTimers()
        }
    })
})

describe('send lock: third review fixes', () => {
    const A = { ref: { chaId: 'A', chatId: 'a1' }, at: { charIndex: 0, chatIndex: 0 } }
    const B = { ref: { chaId: 'B', chatId: 'b1' }, at: { charIndex: 1, chatIndex: 0 } }
    function deferred<T = void>() {
        let resolve!: (v: T) => void
        const promise = new Promise<T>((r) => { resolve = r })
        return { promise, resolve }
    }

    // Defect 2: a suggestion request (runPinned without a parent) right after
    // Stop used to drop the dead pins, so the released send's late code
    // resolved to the screen.
    test('a request started after Stop does not drop the dead pin; its late writes are refused; a new send of the same chat works', async () => {
        const { stopGeneration, startGeneration, registerAbort, endAllGenerations } = await import('./generationState')
        vi.useFakeTimers()
        try {
            selectedCharID.set(1) // the screen shows B
            const stuck = deferred<void>()
            const late: { idx: number, wrote: boolean }[] = []
            registerAbort('a1', new AbortController())
            startGeneration('a1', 'gen-a')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
            const runA = pin.runPinned(A.ref, A.at, undefined, async () => {
                await stuck.promise
                late.push({ idx: pin.activeCharIndex(), wrote: setChatVar('mood', 'late A') })
            })
            await vi.advanceTimersByTimeAsync(0)
            stopGeneration('a1')
            await vi.advanceTimersByTimeAsync(10_000)
            // A suggestion request for the chat on screen comes and goes.
            await pin.runPinned(B.ref, B.at, undefined, () => undefined)
            expect(pin.hasGenerationPin()).toBe(true)
            expect(pin.currentIsReleased()).toBe(true)
            // A new send in chat A right away: its own live lane, normal reads and writes.
            await pin.runPinned(A.ref, A.at, undefined, () => {
                expect(pin.currentIsReleased()).toBe(false)
                expect(pin.activeCharIndex()).toBe(0)
                expect(setChatVar('mood', 'new A')).toBe(true)
            })
            stuck.resolve()
            await runA
            // The released send's late code still resolved to its own chat (not the
            // screen) but wrote nothing, not even there.
            expect(late).toEqual([{ idx: 0, wrote: false }])
            expect(DBState.db.characters[0].chats[0].scriptstate.$mood).toBe('new A')
            expect(DBState.db.characters[1].chats[0].scriptstate.$mood).toBe('b1')
            endAllGenerations()
        } finally {
            vi.useRealTimers()
        }
    })

    // Defect 4
    test('a plugin hook of a force-released send that wakes up cannot write a character; other plugin calls can', async () => {
        const { stopGeneration, startGeneration, registerAbort, endAllGenerations } = await import('./generationState')
        vi.useFakeTimers()
        try {
            selectedCharID.set(1)
            const handler = deferred<void>()
            let lateWrite: unknown = 'not called'
            registerAbort('a1', new AbortController())
            startGeneration('a1', 'gen-a')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
            const runA = pin.runPinned(A.ref, A.at, undefined, async () => {
                await runAwaitedPluginHook(async () => {
                    await handler.promise
                    // getChar -> setChar in the plugin's output handler.
                    try { lateWrite = pin.pluginWriteCharIndex(undefined) } catch (e) { lateWrite = e }
                })
            }).catch(() => undefined)
            await vi.advanceTimersByTimeAsync(0)
            stopGeneration('a1')
            await vi.advanceTimersByTimeAsync(10_000)
            // A live send's own hook (B holds the lock and awaits it): allowed.
            let bWrite: unknown
            await pin.runPinned(B.ref, B.at, undefined, async () => {
                await runAwaitedPluginHook(async () => { bWrite = pin.pluginWriteCharIndex('B') })
            })
            expect(bWrite).toBe(1)
            handler.resolve()
            await vi.advanceTimersByTimeAsync(0)
            await runA
            expect(lateWrite).toBeInstanceOf(pin.LaneReleasedError)
            // Nothing awaited any more: plugin writes as before.
            expect(pin.pluginWriteCharIndex('B')).toBe(1)
            endAllGenerations()
        } finally {
            vi.useRealTimers()
        }
    })
})
