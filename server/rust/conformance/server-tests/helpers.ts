// Shared by the tests in this folder (moved from server/node/ in 0.9.0; they
// drive a real Rust server over HTTP through launcher.cjs).
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO = path.resolve(HERE, '../../../..')
/** What the tests spawn with `process.execPath`: runs RISUPOST_TEST_SERVER_BIN. */
export const SERVER_ENTRY = path.join(HERE, 'launcher.cjs')

function canBind(port: number): Promise<boolean> {
    return new Promise((resolve) => {
        const probe = net.createServer()
        probe.once('error', () => resolve(false))
        probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
    })
}

let nextInRange = 0
/**
 * A free port for a server. RISUPOST_TEST_PORTS="6890-6899" keeps servers in
 * that range (taken in turn, so ports handed out back to back differ);
 * without it the OS picks one.
 */
export async function freePort(): Promise<number> {
    const range = /^(\d+)-(\d+)$/.exec(process.env.RISUPOST_TEST_PORTS || '')
    if (range) {
        const lo = Number(range[1]), hi = Number(range[2])
        const n = hi - lo + 1
        for (let i = 0; i < n; i++) {
            const port = lo + ((nextInRange + i) % n)
            if (await canBind(port)) { nextInRange = (port - lo + 1) % n; return port }
        }
        throw new Error(`no free port in ${process.env.RISUPOST_TEST_PORTS}`)
    }
    return new Promise((resolve, reject) => {
        const probe = net.createServer()
        probe.once('error', reject)
        probe.listen(0, '127.0.0.1', () => {
            const { port } = probe.address() as net.AddressInfo
            probe.close(() => resolve(port))
        })
    })
}

/**
 * Removes a test data folder. The server may still be finishing its graceful
 * shutdown (closing sockets, checkpointing) and hold the folder for a moment
 * on Windows (EBUSY/EPERM): retry for up to 15 s.
 */
export async function rmRetry(dir: string) {
    for (let i = 0; ; i++) {
        try { fs.rmSync(dir, { recursive: true, force: true }); return } catch (e) {
            if (i >= 150) throw e
            await new Promise((r) => setTimeout(r, 100))
        }
    }
}
