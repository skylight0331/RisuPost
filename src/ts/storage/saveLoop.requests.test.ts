// Save loop requests (0.9.0 R1 safety net): pins what the real save loop
// (saveDb in globalApi.svelte.ts, later storage/saveLoop.svelte.ts) sends to
// the server for a sequence of edits: the kind, order, headers and body of
// every request — /api/patch (JSON patch + expected hash), /api/write (full
// database.bin), /api/read (rebase download), /api/chat-content (chat bodies).
// Written before the loop was moved out of globalApi, so the move is checked
// against the behaviour it had in place.
// Snapshots: test/golden/snapshots/G16/*.json (regenerate only with a reason,
// see test/golden/README.md).
//
// Real: the save loop, its change tracking ($effect), RisuSavePatcher /
// RisuSaveEncoder, chat delta sync, NodeStorage (fetch injected: an in-memory
// server). Patch sync on, as the app's server serves it (__PATCH_SYNC__).
// Fixed: uuid v4 (counter). Mocked: alerts, lang, device sync polling,
// moduleUpdate (see below).
// One save loop per page life, so the scenarios run in order on one loop and
// each waits until the loop is quiet before reading what was sent.
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
    ;(globalThis as any).__NODE__ = true
    ;(globalThis as any).__PATCH_SYNC__ = true
    return { uuid: 0, alerts: [] as any[] }
})

vi.mock('uuid', () => {
    const v4 = () => `uuid-${String(++h.uuid).padStart(4, '0')}`
    return { v4, default: { v4 } }
})
vi.mock('../alert', () => {
    const rec = (kind: string) => (...args: any[]) => { h.alerts.push({ [kind]: String(args[0]?.message ?? args[0]) }) }
    return {
        alertError: rec('alertError'), alertNormal: rec('alertNormal'), alertNormalWait: async () => {},
        alertWait: rec('alertWait'), alertClear: () => {}, alertConfirm: async () => false,
        alertConfirmMulti: async () => -1, alertMd: rec('alertMd'), alertSelect: async () => '',
        alertTOS: async () => true, alertInput: async () => '', waitAlert: async () => {},
        notifySuccess: rec('notifySuccess'), notifyError: rec('notifyError'), notifyInfo: rec('notifyInfo'),
        notifyWarning: rec('notifyWarning'), doingAlert: () => false,
    }
})
// The save loop reads only a few strings; the real module costs minutes to transform.
vi.mock('../../lang', () => {
    const language: any = new Proxy({}, { get: (_t, k) => k === 'errors' || k === 'deviceSync' ? new Proxy({}, { get: (_u, j) => String(j) }) : String(k) })
    return { language, changeLanguage: () => {} }
})
vi.mock('src/lang', () => {
    const language: any = new Proxy({}, { get: (_t, k) => k === 'errors' || k === 'deviceSync' ? new Proxy({}, { get: (_u, j) => String(j) }) : String(k) })
    return { language, changeLanguage: () => {} }
})
vi.mock('../sync/deviceSyncStatus.svelte', () => ({ startDeviceSyncPolling: () => {} }))
// stores.svelte's module effect calls moduleUpdate on its first flush, which the
// test module runner reaches while it is still loading the import cycle (it
// awaits between modules; the app's bundle does not). Module lists play no
// part in what the save loop sends.
vi.mock('../process/modules', async (importOriginal) => ({ ...(await importOriginal<any>()), moduleUpdate: () => {} }))

const { setDatabase, getDatabase } = await import('./database.svelte')
const globalApi = await import('../globalApi.svelte')
const { DBState, selectedCharID } = await import('../stores.svelte')
const { NodeStorage } = await import('./nodeStorage')
const { decodeRisuSave, normalizeJSON } = await import('./risuSave')
const { tick } = await import('svelte')

const SNAP = '../../../test/golden/snapshots/G16/'

// ── in-memory server ─────────────────────────────────────────────────────────

type Logged = Record<string, unknown>
const server = {
    etagN: 1,
    etag: 'e1',
    dbBytes: null as Uint8Array | null,
    log: [] as Logged[],
    inFlight: 0,
    lastActivity: 0,
    patchReplies: [] as ((body: any) => { status: number, body: any })[],
    chatReplies: [] as { status: number, body?: any }[],
}

const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex').slice(0, 16)

function headerSubset(headers: Headers) {
    const out: Record<string, string> = {}
    for (const key of ['file-path', 'x-if-match', 'x-chat-id', 'x-chat-base-count', 'x-chat-base-fp', 'content-encoding', 'content-type']) {
        const value = headers.get(key)
        if (value === null) continue
        out[key] = key === 'file-path' ? Buffer.from(value, 'hex').toString('utf-8') : value
    }
    return out
}

function summarizeDb(db: any) {
    return {
        rootKeys: Object.keys(db).length,
        username: db.username,
        characters: (db.characters ?? []).map((c: any) => ({
            chaId: c.chaId,
            name: c.name,
            chats: (c.chats ?? []).map((chat: any) => ({ id: chat.id, name: chat.name, stub: chat._stub === true, messages: Array.isArray(chat.message) ? chat.message.length : null })),
        })),
    }
}

async function readBody(init: RequestInit | undefined): Promise<Uint8Array> {
    const body = init?.body
    if (body == null) return new Uint8Array()
    if (typeof body === 'string') return new TextEncoder().encode(body)
    if (body instanceof Uint8Array) return body
    if (body instanceof ArrayBuffer) return new Uint8Array(body)
    return new Uint8Array(await new Response(body as BodyInit).arrayBuffer())
}

const json = (status: number, body: any, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    server.inFlight++
    server.lastActivity = Date.now()
    try {
        const url = new URL(String(input), 'http://localhost')
        const method = (init?.method ?? 'GET').toUpperCase()
        const headers = new Headers(init?.headers)
        const bytes = await readBody(init)
        const entry: Logged = { method, path: url.pathname, headers: headerSubset(headers) }
        server.log.push(entry)
        if (url.pathname === '/api/patch') {
            const body = JSON.parse(new TextDecoder().decode(bytes))
            entry.body = { expectedHash: body.expectedHash, patch: body.patch }
            const reply = server.patchReplies.shift()?.(body)
            if (reply) {
                entry.reply = reply.status
                return json(reply.status, reply.body)
            }
            server.etag = `e${++server.etagN}`
            entry.reply = 200
            return json(200, { success: true, etag: server.etag })
        }
        if (url.pathname === '/api/write') {
            const decoded = await decodeRisuSave(bytes)
            entry.body = { bytes: bytes.byteLength, sha: sha(bytes), dbSha: sha(JSON.stringify(normalizeJSON(decoded))), db: summarizeDb(decoded) }
            const ifMatch = headers.get('x-if-match')
            if (ifMatch && ifMatch !== server.etag) {
                entry.reply = 409
                return json(409, { error: 'etag mismatch', currentEtag: server.etag })
            }
            server.dbBytes = bytes
            server.etag = `e${++server.etagN}`
            entry.reply = 200
            return json(200, { success: true, etag: server.etag })
        }
        if (url.pathname === '/api/read') {
            entry.reply = 200
            return new Response((server.dbBytes ?? new Uint8Array()) as BodyInit, { status: 200, headers: { 'x-db-etag': server.etag } })
        }
        if (url.pathname.startsWith('/api/chat-content/')) {
            let raw = bytes
            if (headers.get('content-encoding') === 'gzip') {
                raw = new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
            }
            const chat = await decodeRisuSave(raw)
            entry.body = { sha: sha(raw), id: chat?.id, name: chat?.name, messages: (chat?.message ?? []).map((m: any) => `${m.role}:${m.data}`) }
            const reply = server.chatReplies.shift() ?? { status: 200, body: { success: true } }
            entry.reply = reply.status
            return json(reply.status, reply.body ?? {})
        }
        if (url.pathname === '/api/session/lock-status') {
            entry.reply = 200
            return json(200, { state: 'active' })
        }
        entry.reply = 404
        return json(404, { error: 'not in fake server' })
    } finally {
        server.inFlight--
        server.lastActivity = Date.now()
    }
}

/** Waits until the loop has been idle (nothing in flight, nothing sent) for `quietMs`. */
async function waitQuiet(quietMs = 1500, capMs = 20_000) {
    const start = Date.now()
    await tick()
    await new Promise((r) => setTimeout(r, quietMs))
    while (Date.now() - start < capMs) {
        const idle = server.inFlight === 0 && !globalApi.saving.state && Date.now() - server.lastActivity >= quietMs
        if (idle) return
        await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('save loop did not go quiet')
}

function takeLog() {
    const out = { requests: server.log, alerts: h.alerts }
    server.log = []
    h.alerts = []
    return JSON.stringify(out, null, 2) + '\n'
}

// ── database ─────────────────────────────────────────────────────────────────

const msg = (role: 'user' | 'char', data: string, chatId: string) => ({ role, data, chatId, saying: '', time: 0 })

function makeDb() {
    return {
        username: 'User',
        characters: [
            {
                type: 'character', chaId: 'char-a', name: 'Alice', desc: '', firstMessage: 'hi', chatPage: 0,
                image: '', emotionImages: [], bias: [], viewScreen: 'none', globalLore: [], sdData: [],
                utilityBot: false, customscript: [], exampleMessage: '', creatorNotes: '', systemPrompt: '',
                postHistoryInstructions: '', alternateGreetings: [], tags: [], creator: '', characterVersion: '',
                personality: '', scenario: '', firstMsgIndex: -1, replaceGlobalNote: '', triggerscript: [],
                additionalText: '', chaIdLegacy: undefined,
                chats: [
                    { id: 'chat-a1', name: 'A1', note: '', localLore: [], message: [msg('user', 'hello', 'm1'), msg('char', 'hi there', 'm2')] },
                    { id: 'chat-a2', name: 'A2', note: '', localLore: [], message: [] },
                ],
            },
            {
                type: 'character', chaId: 'char-b', name: 'Bob', desc: '', firstMessage: 'yo', chatPage: 0,
                image: '', emotionImages: [], bias: [], viewScreen: 'none', globalLore: [], sdData: [],
                utilityBot: false, customscript: [], exampleMessage: '', creatorNotes: '', systemPrompt: '',
                postHistoryInstructions: '', alternateGreetings: [], tags: [], creator: '', characterVersion: '',
                personality: '', scenario: '', firstMsgIndex: -1, replaceGlobalNote: '', triggerscript: [],
                additionalText: '',
                chats: [
                    { id: 'chat-b1', name: 'B1', note: '', localLore: [], message: [msg('user', 'q', 'm3')] },
                ],
            },
        ],
    }
}

let loopError: unknown = null

beforeAll(async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.25)
    ;(NodeStorage as any).sessionInitialized = true
    ;(NodeStorage as any).sessionPending = null
    const storage = new NodeStorage(fakeFetch as any, { baseDelayMs: 0, delay: async () => {}, random: () => 1 })
    storage.authChecked = true
    vi.spyOn(storage, 'createAuth').mockResolvedValue('token')
    globalApi.forageStorage.realStorage = storage
    storage.setDbEtag(server.etag)

    setDatabase(makeDb() as any)
    selectedCharID.set(0)
    globalApi.setPatchSyncBaseline(getDatabase())
    globalApi.saveDb().catch((e) => { loopError = e })
    // The loop is running once a flush answers (nothing tracked yet).
    expect(await globalApi.flushSaves()).toBe(true)
    await waitQuiet()
}, 60_000)

afterAll(() => {
    vi.restoreAllMocks()
})

describe('save loop requests', () => {
    test('boot: nothing tracked, nothing sent', async () => {
        expect(loopError).toBeNull()
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}01-boot.json`)
    })

    test('root setting edit: one patch', async () => {
        DBState.db.username = 'Carol'
        await waitQuiet()
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}02-root-edit.json`)
    })

    test('message added to the open chat: chat body, then patch', async () => {
        DBState.db.characters[0].chats[0].message.push(msg('user', 'new line', 'm4') as any)
        await waitQuiet()
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}03-open-chat-edit.json`)
    })

    test('another character\'s chat through trackChatForSave', async () => {
        DBState.db.characters[1].chats[0].message.push(msg('char', 'answer', 'm5') as any)
        globalApi.trackChatForSave('char-b', 'chat-b1')
        expect(await globalApi.flushSaves()).toBe(true)
        await waitQuiet()
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}04-track-other-chat.json`)
    })

    test('patch refused for our own etag (hash mismatch): full write', async () => {
        server.patchReplies.push(() => ({ status: 409, body: { error: 'Hash mismatch', code: 'HASH_MISMATCH', currentEtag: server.etag } }))
        DBState.db.characters[0].name = 'Alice 2'
        await waitQuiet()
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}05-hash-mismatch-full-write.json`)
    })

    test('patch refused for a foreign etag: download, rebase, patch again', async () => {
        server.patchReplies.push(() => {
            server.etag = 'foreign-1'
            return { status: 409, body: { error: 'Hash mismatch', code: 'HASH_MISMATCH', currentEtag: 'foreign-1' } }
        })
        DBState.db.characters[0].desc = 'changed elsewhere too'
        await waitQuiet(2500)
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}06-foreign-etag-rebase.json`)
    })

    test('requestImmediateSave with forceFullWrite: full write', async () => {
        await globalApi.requestImmediateSave({ forceFullWrite: true })
        await waitQuiet()
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}07-force-full-write.json`)
    })

    test('chat body upload fails once: error, requeue, retry', async () => {
        server.chatReplies.push({ status: 500, body: { error: 'disk' } })
        DBState.db.characters[0].chats[0].message.push(msg('char', 'reply', 'm6') as any)
        await waitQuiet(2500)
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}08-chat-upload-retry.json`)
    })

    test('flushSavesFull marks everything and saves', async () => {
        expect(await globalApi.flushSavesFull()).toBe(true)
        await waitQuiet()
        await expect(takeLog()).toMatchFileSnapshot(`${SNAP}09-flush-full.json`)
        expect(loopError).toBeNull()
    })
})
