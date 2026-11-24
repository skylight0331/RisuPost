import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { validateTarget, createShellTokenCheck, createEventQueue, install, MOVING_MARKER, clearInterruptedMove } = require('./app-shell.cjs')

const win = process.platform === 'win32'
let root = ''

function request(headers: Record<string, string>, remoteAddress = '127.0.0.1') {
    return { headers, socket: { remoteAddress } }
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'risupost-app-shell-'))
    fs.mkdirSync(path.join(root, 'current', 'save'), { recursive: true })
    fs.writeFileSync(path.join(root, 'current', 'desktop-port'), '16001')
})

afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true })
})

describe('shell token check', () => {
    const check = createShellTokenCheck('secret-token')

    it('accepts the token from loopback only', () => {
        expect(check(request({ 'x-risupost-shell': 'secret-token' }))).toBe(true)
        expect(check(request({ 'x-risupost-shell': 'secret-token' }, '192.168.0.5'))).toBe(false)
        expect(check(request({ 'x-risupost-shell': 'secret-token', 'x-forwarded-for': '1.2.3.4' }))).toBe(false)
    })

    it('rejects a wrong or missing token', () => {
        expect(check(request({ 'x-risupost-shell': 'wrong' }))).toBe(false)
        expect(check(request({}))).toBe(false)
        expect(createShellTokenCheck('')(request({ 'x-risupost-shell': '' }))).toBe(false)
    })
})

describe('install', () => {
    it('registers nothing without a shell token', () => {
        const routes: string[] = []
        const app = { get: (p: string) => routes.push(p), post: (p: string) => routes.push(p) }
        expect(install({ app, checkAuth: async () => true, shellToken: '' })).toBeNull()
        expect(routes).toEqual([])
        install({ app, checkAuth: async () => true, shellToken: 't' })
        expect(routes).toContain('/api/app/info')
        expect(routes).toContain('/api/app/shell-events')
    })
})

describe('data location route', () => {
    function route() {
        const handlers: Record<string, (req: unknown, res: unknown) => Promise<void>> = {}
        const app = {
            get: (p: string, h: never) => { handlers[`GET ${p}`] = h },
            post: (p: string, h: never) => { handlers[`POST ${p}`] = h },
        }
        install({
            app, checkAuth: async () => true, shellToken: 't', platform: 'windows',
            dataDir: path.join(root, 'current'), defaultDataDir: path.join(root, 'current'), logger: {},
        })
        return async (body: unknown) => {
            const out = { status: 200, body: null as unknown }
            const res = {
                status(code: number) { out.status = code; return res },
                send(data: unknown) { out.body = data },
                json(data: unknown) { out.body = data },
            }
            await handlers['POST /api/app/data-location']({ ...request({}), body }, res)
            return out
        }
    }

    it('never uses a half copy as data, and clears it for a new move', async () => {
        const call = route()
        const half = path.join(root, 'half')
        fs.mkdirSync(path.join(half, 'save'), { recursive: true })
        fs.writeFileSync(path.join(half, MOVING_MARKER), JSON.stringify({ entries: ['save'] }))
        const used = await call({ path: half, mode: 'use-existing' })
        expect(used.status).toBe(409)
        expect(used.body).toMatchObject({ code: 'INTERRUPTED' })
        expect(fs.existsSync(path.join(half, 'save'))).toBe(true)
        const moved = await call({ path: half, mode: 'move' })
        expect(moved.body).toMatchObject({ status: 'scheduled' })
        expect(fs.existsSync(path.join(half, 'save'))).toBe(false)
        expect(fs.existsSync(path.join(half, MOVING_MARKER))).toBe(false)
    })

    it('still offers real RisuPost data for use', async () => {
        const call = route()
        const other = path.join(root, 'other')
        fs.mkdirSync(path.join(other, 'save'), { recursive: true })
        expect((await call({ path: other, mode: 'move' })).body).toMatchObject({ code: 'HAS_DATA' })
        expect((await call({ path: other, mode: 'use-existing' })).body).toMatchObject({ status: 'scheduled', mode: 'use-existing' })
        expect(fs.existsSync(path.join(other, 'save'))).toBe(true)
    })
})

describe('target folder validation', () => {
    const opts = () => ({ currentDir: path.join(root, 'current'), defaultDir: path.join(root, 'default') })

    it('accepts a new folder elsewhere', () => {
        const result = validateTarget(path.join(root, 'new'), opts())
        expect(result.ok).toBe(true)
    })

    it('rejects relative, empty and same paths', () => {
        expect(validateTarget('relative\\dir', opts()).code).toBe('INVALID')
        expect(validateTarget('', opts()).code).toBe('INVALID')
        expect(validateTarget(path.join(root, 'current'), opts()).code).toBe('SAME')
    })

    it('rejects nested folders', () => {
        expect(validateTarget(path.join(root, 'current', 'inner'), opts()).code).toBe('NESTED')
        expect(validateTarget(root, opts()).code).toBe('NESTED')
    })

    it('reports other RisuPost data instead of overwriting it', () => {
        fs.mkdirSync(path.join(root, 'other', 'save'), { recursive: true })
        expect(validateTarget(path.join(root, 'other'), opts()).code).toBe('HAS_DATA')
    })

    it('rejects a folder whose entries would collide', () => {
        fs.mkdirSync(path.join(root, 'busy'))
        fs.writeFileSync(path.join(root, 'busy', 'desktop-port'), 'x')
        expect(validateTarget(path.join(root, 'busy'), opts()).code).toBe('CONFLICT')
        fs.writeFileSync(path.join(root, 'file.txt'), 'x')
        expect(validateTarget(path.join(root, 'file.txt'), opts()).code).toBe('NOT_DIR')
    })

    it('rejects a folder with unrelated files, which a later move would carry off', () => {
        fs.mkdirSync(path.join(root, 'docs'))
        fs.writeFileSync(path.join(root, 'docs', 'notes.txt'), 'x')
        expect(validateTarget(path.join(root, 'docs'), opts()).code).toBe('NOT_EMPTY')
        fs.mkdirSync(path.join(root, 'blank'))
        fs.writeFileSync(path.join(root, 'blank', 'desktop.ini'), 'x')
        expect(validateTarget(path.join(root, 'blank'), opts()).ok).toBe(true)
    })

    it('treats a half copy from an interrupted move as neither data nor a clash', () => {
        const half = path.join(root, 'half')
        fs.mkdirSync(path.join(half, 'save'), { recursive: true })
        fs.writeFileSync(path.join(half, 'desktop-port'), '1')
        fs.writeFileSync(path.join(half, MOVING_MARKER), JSON.stringify({ entries: ['save', 'desktop-port'] }))
        expect(validateTarget(half, opts())).toMatchObject({ ok: true, interrupted: true })
        // Something the move did not put there still blocks it.
        fs.writeFileSync(path.join(half, 'notes.txt'), 'x')
        expect(validateTarget(half, opts()).code).toBe('NOT_EMPTY')
    })

    it('clears only what the marker lists', async () => {
        const half = path.join(root, 'half')
        fs.mkdirSync(path.join(half, 'save', 'sub'), { recursive: true })
        fs.writeFileSync(path.join(half, 'save', 'sub', 'a.bin'), 'x')
        fs.writeFileSync(path.join(half, 'keep.txt'), 'keep')
        fs.writeFileSync(path.join(half, 'data-location.json'), '{}')
        fs.writeFileSync(path.join(root, 'outside.txt'), 'outside')
        fs.writeFileSync(path.join(half, MOVING_MARKER),
            JSON.stringify({ entries: ['save', 'keep.txt/..', '..', '../outside.txt', 'data-location.json'] }))
        await clearInterruptedMove(half)
        expect(fs.existsSync(path.join(half, 'save'))).toBe(false)
        expect(fs.existsSync(path.join(half, MOVING_MARKER))).toBe(false)
        expect(fs.readFileSync(path.join(half, 'keep.txt'), 'utf-8')).toBe('keep')
        expect(fs.existsSync(path.join(half, 'data-location.json'))).toBe(true)
        expect(fs.existsSync(path.join(root, 'outside.txt'))).toBe(true)
        // Without a marker nothing is touched.
        await clearInterruptedMove(path.join(root, 'current'))
        expect(fs.existsSync(path.join(root, 'current', 'save'))).toBe(true)
    })

    it.runIf(win)('compares Windows paths without case', () => {
        expect(validateTarget(path.join(root, 'CURRENT'), opts()).code).toBe('SAME')
    })
})

describe('event queue', () => {
    it('delivers queued events once to the next reader', async () => {
        const queue = createEventQueue()
        queue.push({ type: 'notify', title: 'a' })
        const sent: unknown[] = []
        const res = { headersSent: false, json: (v: unknown) => sent.push(v) }
        const req = { on: () => {} }
        queue.wait(req, res, 50)
        expect(sent).toHaveLength(1)
        expect((sent[0] as { events: { type: string }[] }).events[0].type).toBe('notify')
        queue.wait(req, res, 20)
        await new Promise((r) => setTimeout(r, 40))
        expect((sent[1] as { events: unknown[] }).events).toEqual([])
    })
})
