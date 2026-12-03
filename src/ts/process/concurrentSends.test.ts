// 0.8.5: replies for two chats generated at the same time — the LOCK MODEL
// only. sendChat itself (index.svelte.ts) is not run here: its module pulls in
// most of the app. This drives the real generationPin / generationState /
// chatVar code with a stand-in pipeline that has sendChat's shape: it builds
// the prompt holding the send lock, lets it go while a fake model answers
// (yieldLane), reads the streamed reply without it, and runs each chunk's
// work in its own turn (inLane). It shows the lock keeps "the current chat"
// and variable writes apart when the model calls interleave. NOT covered:
// that sendChat really places its awaits and writes this way, the screen
// (DefaultChatScreen), and the plugin API's sendChat (v3.svelte.ts).
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[], globalChatVariables: {} as Record<string, string> } }

vi.mock('../stores.svelte', () => ({ DBState, selectedCharID }))
vi.mock('../util', () => ({ parseKeyValue: () => [] }))

const pin = await import('./generationPin')
const gen = await import('./generationState')
const { getChatVar, setChatVar } = await import('../parser/chatVar.svelte')

function chat(id: string, mood: string) {
    return { id, message: [{ role: 'user', data: `hi from ${id}` }], scriptstate: { $mood: mood } } as any
}

beforeEach(() => {
    pin.resetGenerationPins()
    gen.generationStates.set(new Map())
    gen.endAllGenerations()
    selectedCharID.set(0)
    DBState.db.characters = [
        { chaId: 'A', chatPage: 0, chats: [chat('a1', 'calm')], defaultVariables: '' },
        { chaId: 'B', chatPage: 0, chats: [chat('b1', 'angry')], defaultVariables: '' },
    ]
    DBState.db.globalChatVariables = {}
})

const tick = () => new Promise<void>((r) => setTimeout(r, 0))

/** A fake model: answers when the test says, then streams chunks on demand. */
function fakeModel() {
    let respond!: () => void
    const responded = new Promise<void>((r) => { respond = r })
    let push!: (chunk: string | null) => void
    const chunks: (string | null)[] = []
    let wake: (() => void) | null = null
    push = (chunk) => { chunks.push(chunk); wake?.(); wake = null }
    const stream = {
        async read(): Promise<string | null> {
            while (chunks.length === 0) await new Promise<void>((r) => { wake = r })
            return chunks.shift()!
        },
    }
    return { respond, push, fetch: async () => { await responded; return stream } }
}

/** The send pipeline, shaped like sendChat → sendChatPinned. */
async function simulatedSend(charIndex: number, model: ReturnType<typeof fakeModel>, log: string[]) {
    const char = DBState.db.characters[charIndex]
    const ref = { chaId: char.chaId, chatId: char.chats[char.chatPage].id }
    const at = { charIndex, chatIndex: char.chatPage }
    const key = gen.chatGenKey(ref.chatId)
    gen.startGeneration(key, 'gen-' + ref.chatId)
    try {
        await pin.runPinned(ref, at, undefined, async (hold) => {
            // Prompt building: reads the current chat and its variables.
            const current = pin.activeChat<any>()
            const prompt = `${current.message.at(-1).data} (mood ${getChatVar('mood')})`
            log.push(`${ref.chatId} prompt: ${prompt}`)
            gen.setGenerationStage(key, 3)
            // The model request: the lock is let go while it waits.
            const stream = await pin.yieldLane(hold, () => model.fetch())
            pin.activeChat<any>().message.push({ role: 'char', data: '' })
            const read = async () => {
                for (;;) {
                    const chunk = await stream.read()
                    if (chunk === null) break
                    // editoutput scripts + the write: in this send's turn.
                    await pin.inLane(hold, async () => {
                        const msgs = pin.activeChat<any>().message
                        msgs[msgs.length - 1].data += chunk
                        setChatVar('last', chunk)
                    })
                }
            }
            await pin.yieldLane(hold, read)
            // Output trigger after the reply: in-lock again.
            setChatVar('mood', getChatVar('mood') + '+replied')
            log.push(`${ref.chatId} done`)
        })
    } finally {
        gen.endGeneration(key)
    }
}

describe('lock model: two chats generating at once (stand-in pipeline, not sendChat)', () => {
    test('variables, current chat and the reply body stay in their own chat', async () => {
        const log: string[] = []
        const modelA = fakeModel()
        const modelB = fakeModel()
        const sendA = simulatedSend(0, modelA, log)
        await tick()
        // The user opens B and sends there while A waits on its model.
        selectedCharID.set(1)
        const sendB = simulatedSend(1, modelB, log)
        await tick()
        expect(gen.generationSlotAvailable('c3')).toBe(true)
        expect(log).toEqual(['a1 prompt: hi from a1 (mood calm)', 'b1 prompt: hi from b1 (mood angry)'])

        // Both models answer; chunks interleave.
        modelB.respond()
        modelA.respond()
        await tick()
        modelA.push('Hel')
        modelB.push('Grr')
        await tick()
        modelB.push('!')
        modelA.push('lo')
        await tick()
        modelB.push(null)
        await tick()
        modelA.push(null)
        await Promise.all([sendA, sendB])

        const [a, b] = DBState.db.characters.map((c) => c.chats[0])
        expect(a.message.at(-1)).toEqual({ role: 'char', data: 'Hello' })
        expect(b.message.at(-1)).toEqual({ role: 'char', data: 'Grr!' })
        expect(a.scriptstate).toMatchObject({ $mood: 'calm+replied', $last: 'lo' })
        expect(b.scriptstate).toMatchObject({ $mood: 'angry+replied', $last: '!' })
        expect(a.message).toHaveLength(2)
        expect(b.message).toHaveLength(2)
        expect(pin.hasGenerationPin()).toBe(false)
    })

    test('each chat shows its own stage; ending one leaves the other generating', async () => {
        const modelA = fakeModel()
        const modelB = fakeModel()
        const sendA = simulatedSend(0, modelA, [])
        const sendB = simulatedSend(1, modelB, [])
        await tick()
        expect(gen.generationStageOf('a1')).toBe(3)
        expect(gen.generationStageOf('b1')).toBe(3)
        modelA.respond()
        await tick()
        modelA.push(null)
        await sendA
        expect(gen.isChatGenerating('a1')).toBe(false)
        expect(gen.isChatGenerating('b1')).toBe(true)
        expect(gen.generationStageOf('a1')).toBe(0)
        // The screen on A: not generating; on B: generating.
        selectedCharID.set(0)
        expect(pin.isShownChatGenerating()).toBe(false)
        selectedCharID.set(1)
        expect(pin.isShownChatGenerating()).toBe(true)
        modelB.respond()
        await tick()
        modelB.push(null)
        await sendB
    })

    test('ending one chat generation by its own key and controller leaves the other chat generating (the call v3 sendChat now makes; v3 itself is not run)', async () => {
        // Chat A generates (screen send).
        const modelA = fakeModel()
        const sendA = simulatedSend(0, modelA, [])
        await tick()
        // A plugin's sendChat for chat B (v3 sendChat: registers its own
        // controller, ends its own key; it used to call endAllGenerations).
        const ctrl = new AbortController()
        gen.registerAbort('b1', ctrl)
        gen.startGeneration('b1', 'gen-plugin')
        gen.endGeneration(gen.chatGenKey('b1'), { controller: ctrl })
        expect(gen.isChatGenerating('a1')).toBe(true)
        expect(gen.isChatGenerating('b1')).toBe(false)
        expect(gen.otherLiveGeneration('b1')?.[0]).toBe('a1')
        modelA.respond()
        await tick()
        modelA.push(null)
        await sendA
    })
})
