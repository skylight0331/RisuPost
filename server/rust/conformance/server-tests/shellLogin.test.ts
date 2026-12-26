// Moved from server/node/ in 0.9.0 (Node server removed): starts the Rust
// server through launcher.cjs (run-server-tests.mjs sets the binary).
import { afterEach, describe, expect, it } from 'vitest'
import { SERVER_ENTRY, freePort, rmRetry } from './helpers'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// The native app shell signs in with a per-launch token instead of the
// server password: only with the token it set, only from loopback.

const SERVER_PATH = SERVER_ENTRY
const SHELL_TOKEN = 'a'.repeat(64)

let tmpDir: string
let base: string
let child: ChildProcessWithoutNullStreams | null = null
let output = ''

async function startServer(shellToken?: string) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-login-test-'))
    const port = await freePort()
    base = `http://127.0.0.1:${port}`
    output = ''
    const env: NodeJS.ProcessEnv = {
        ...process.env,
        PORT: String(port),
        POCKETRISU_HOST: '127.0.0.1',
        RISU_TUNNEL_DISABLED: 'true',
        RISU_UPDATE_CHECK: 'false',
        POCKETRISU_BACKUP_INTERVAL_MS: String(60 * 60 * 1000),
    }
    delete env.POCKETRISU_SHELL_TOKEN
    if (shellToken) env.POCKETRISU_SHELL_TOKEN = shellToken
    const proc = spawn(process.execPath, [SERVER_PATH], { cwd: tmpDir, env })
    child = proc
    proc.stdout.on('data', (chunk) => { output += String(chunk) })
    proc.stderr.on('data', (chunk) => { output += String(chunk) })
    const deadline = Date.now() + 10_000
    while (Date.now() < deadline) {
        if (proc.exitCode !== null) throw new Error(`server exited early\n${output}`)
        try {
            if ((await fetch(`${base}/api/test_auth`)).ok) return
        } catch { /* not listening yet */ }
        await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error(`server did not start\n${output}`)
}

afterEach(async () => {
    const proc = child
    child = null
    if (proc && proc.exitCode === null) {
        const exited = new Promise<void>((resolve) => proc.once('exit', () => resolve()))
        ;(proc.stdin && !proc.stdin.destroyed ? proc.stdin.end() : proc.kill('SIGTERM'))
        await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 3000))])
        if (proc.exitCode === null) proc.kill('SIGKILL')
    }
    await rmRetry(tmpDir)
})

function shellLogin(token: unknown, headers: Record<string, string> = {}) {
    return fetch(`${base}/api/shell-login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ token }),
    })
}

describe('/api/shell-login', () => {
    it('registers a native boot and returns the cookie and boot flags in the same response', async () => {
        await startServer(SHELL_TOKEN)
        const login = (token: string) => fetch(`${base}/api/shell-login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ token, sessionId: 'native-boot' }),
        })
        const refused = await login('wrong')
        expect(refused.status).toBe(403)
        expect(refused.headers.has('set-cookie')).toBe(false)
        const res = await login(SHELL_TOKEN)
        expect(res.status).toBe(200)
        expect(res.headers.get('set-cookie')).toMatch(/^risu-session=[^;]+; HttpOnly; SameSite=Strict;/)
        expect(await res.json()).toMatchObject({
            token: expect.any(String), sessionRegistered: true, stale: false,
            accountImportBlocking: false, bootBackupReminder: false,
        })
        const refresh = await shellLogin(SHELL_TOKEN)
        expect(refresh.headers.has('set-cookie')).toBe(false)
        expect(await refresh.json()).not.toHaveProperty('sessionRegistered')
    })

    it('gives a working JWT for the matching token while no password is set', async () => {
        await startServer(SHELL_TOKEN)
        expect(await (await fetch(`${base}/api/test_auth`)).json()).toEqual({ status: 'unset' })

        const res = await shellLogin(SHELL_TOKEN)
        expect(res.status).toBe(200)
        const data = await res.json()
        expect(data.status).toBe('success')
        expect(typeof data.token).toBe('string')

        // The JWT opens the session cookie flow like a password login does.
        const session = await fetch(`${base}/api/session`, { method: 'POST', headers: { 'risu-auth': data.token } })
        expect(session.status).toBe(200)
        expect(session.headers.get('set-cookie') ?? '').toContain('risu-session=')

        // The password can still be set afterwards, and is then reported as set.
        const set = await fetch(`${base}/api/set_password`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ password: 'hashed-secret' }),
        })
        expect(set.status).toBe(200)
        expect((await (await fetch(`${base}/api/test_auth`)).json()).status).toBe('incorrect')
        const login = await fetch(`${base}/api/login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ password: 'hashed-secret' }),
        })
        expect(login.status).toBe(200)

        // Shell login keeps working once a password exists.
        expect((await shellLogin(SHELL_TOKEN)).status).toBe(200)
    })

    it('refuses a wrong or missing token', async () => {
        await startServer(SHELL_TOKEN)
        expect((await shellLogin('b'.repeat(64))).status).toBe(403)
        expect((await shellLogin(SHELL_TOKEN.slice(1))).status).toBe(403)
        expect((await shellLogin('')).status).toBe(403)
        expect((await shellLogin(123)).status).toBe(403)
    })

    it('refuses a forwarded (non-loopback) request even with the right token', async () => {
        await startServer(SHELL_TOKEN)
        const res = await shellLogin(SHELL_TOKEN, { 'x-forwarded-for': '203.0.113.5' })
        expect(res.status).toBe(403)
    })

    it('does not exist when the shell did not set a token', async () => {
        await startServer()
        const res = await shellLogin(SHELL_TOKEN)
        expect(res.status).toBe(404)
        await res.body?.cancel()
    })
})
