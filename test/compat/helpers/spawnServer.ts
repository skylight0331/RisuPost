/**
 * Spawn the RisuPost server (Rust, server/rust) in isolation on a temporary
 * data directory: the server keeps `save/` and `backups/` under its working
 * directory.
 *
 * Binary: RISUPOST_TEST_SERVER_BIN, else server/rust/target/release/risupost-server
 * (`cargo build --release` in server/rust). Until 0.9.0 this ran the Node
 * server (server/node/server.cjs), removed then.
 * Port: RISUPOST_TEST_PORTS="6890-6899" keeps servers in that range (taken in
 * turn); otherwise the OS picks one.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
const SERVER_BIN = process.env.RISUPOST_TEST_SERVER_BIN
  || path.join(PROJECT_ROOT, 'server', 'rust', 'target', 'release', process.platform === 'win32' ? 'risupost-server.exe' : 'risupost-server')

const TEST_PASSWORD = 'compat-test-pass'

export interface ServerHandle {
  port: number
  password: string
  cwd: string
  /** Stop the server and clean up the temp directory. */
  cleanup: () => Promise<void>
}

let nextInRange = 0
/** A free port: from RISUPOST_TEST_PORTS ("lo-hi") or the OS. */
async function getFreePort(): Promise<number> {
  const { createServer } = await import('node:net')
  const range = /^(\d+)-(\d+)$/.exec(process.env.RISUPOST_TEST_PORTS || '')
  if (range) {
    const lo = Number(range[1]), n = Number(range[2]) - lo + 1
    for (let i = 0; i < n; i++) {
      const port = lo + ((nextInRange + i) % n)
      const free = await new Promise<boolean>((resolve) => {
        const probe = createServer()
        probe.once('error', () => resolve(false))
        probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
      })
      if (free) { nextInRange = (port - lo + 1) % n; return port }
    }
    throw new Error(`no free port in ${process.env.RISUPOST_TEST_PORTS}`)
  }
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.listen(0, () => {
      const addr = srv.address()
      if (addr && typeof addr === 'object') {
        const port = addr.port
        srv.close(() => resolve(port))
      } else {
        srv.close(() => reject(new Error('Unable to determine port')))
      }
    })
    srv.on('error', reject)
  })
}

export interface SpawnServerOptions {
  /** Extra env vars to pass to the spawned server process. */
  env?: Record<string, string>
  /**
   * Seed files into the temp `save/` directory BEFORE the server boots — e.g.
   * to plant an old hex-named save folder and exercise migrateFromSaveDir.
   * Receives the absolute path to the `save/` dir.
   */
  seedSave?: (saveDir: string) => Promise<void>
}

export async function spawnServer(opts: SpawnServerOptions = {}): Promise<ServerHandle> {
  const tempDir = await mkdtemp(path.join(tmpdir(), 'risu-compat-'))
  await mkdir(path.join(tempDir, 'save'), { recursive: true })
  await mkdir(path.join(tempDir, 'backups'), { recursive: true })
  await writeFile(path.join(tempDir, 'save', '__password'), TEST_PASSWORD, 'utf-8')
  if (opts.seedSave) await opts.seedSave(path.join(tempDir, 'save'))

  const port = await getFreePort()

  const env: Record<string, string | undefined> = {
    ...process.env,
    PORT: String(port),
    POCKETRISU_HOST: '127.0.0.1',
    RISUPOST_DEFAULT_DATA_DIR: tempDir,
    // No outside requests, no LAN discovery on the installed app's port.
    RISU_UPDATE_CHECK: 'false',
    RISU_TUNNEL_DISABLED: 'true',
    POCKETRISU_SYNC_DISCOVERY_PORT: '16195',
    // Closing stdin is the graceful stop (cleanup below).
    RISUPOST_EXIT_ON_STDIN_CLOSE: '1',
    NODE_ENV: 'test',
    ...opts.env,
  }
  delete env.NODE_OPTIONS
  const child: ChildProcess = spawn(SERVER_BIN, [], { cwd: tempDir, env, stdio: ['pipe', 'pipe', 'pipe'] })

  // Collect output for diagnostics on failure
  let outputBuf = ''
  child.stdout?.on('data', (chunk: Buffer) => { outputBuf += chunk.toString() })
  child.stderr?.on('data', (chunk: Buffer) => { outputBuf += chunk.toString() })

  // Wait until it answers.
  let failed: Error | null = null
  child.on('error', (err) => { failed = err })
  const deadline = Date.now() + 10_000
  for (;;) {
    if (failed) throw failed
    if (child.exitCode !== null) throw new Error(`Server exited early with code ${child.exitCode}.\noutput: ${outputBuf}`)
    try {
      await fetch(`http://127.0.0.1:${port}/api/test_auth`)
      break
    } catch { /* not listening yet */ }
    if (Date.now() > deadline) {
      child.kill()
      throw new Error(`Server did not start within 10 s (${SERVER_BIN}).\noutput: ${outputBuf}`)
    }
    await new Promise((r) => setTimeout(r, 50))
  }

  // Track exit state via event listener (set up once, before any cleanup call)
  let exited = child.exitCode !== null
  child.on('exit', () => { exited = true })

  const cleanup = async () => {
    if (!exited) {
      // Graceful: the server flushes, closes its database, then exits.
      child.stdin?.end()
      await new Promise<void>(resolve => {
        const timeout = setTimeout(() => {
          if (!exited) child.kill('SIGKILL')
          resolve()
        }, 20_000)
        child.on('exit', () => { clearTimeout(timeout); resolve() })
      })
    }
    // Windows may hold the folder for a moment after the exit.
    for (let i = 0; ; i++) {
      try { await rm(tempDir, { recursive: true, force: true }); break } catch (e) {
        if (i >= 50) throw e
        await new Promise((r) => setTimeout(r, 100))
      }
    }
  }

  return { port, password: TEST_PASSWORD, cwd: tempDir, cleanup }
}
