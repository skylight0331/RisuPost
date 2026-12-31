// A private, read-only VFS. SQLite receives just the pages it asks for.
// This module (and the wasm) is loaded only after choosing a SQLite source.
import * as SQL from '@journeyapps/wa-sqlite'
import init from '@journeyapps/wa-sqlite/dist/wa-sqlite-async.mjs'
import wasmUrl from '@journeyapps/wa-sqlite/dist/wa-sqlite-async.wasm?url'
import jspiUrl from '@journeyapps/wa-sqlite/dist/wa-sqlite-jspi.wasm?url'
import { yieldTask } from '../gui/yieldTask'
import { FacadeVFS } from '@journeyapps/wa-sqlite/src/FacadeVFS.js'
import type { SourceFile } from './files'

const BLOCK = 256 * 1024
class TransferVFS extends FacadeVFS {
    cache = new Map<number, Uint8Array>()
    failure: Error | undefined
    constructor(
        wasm: object,
        private input: SourceFile
    ) {
        super('source', wasm)
    }
    jOpen(_name: string, _id: number, flags: number, out: DataView) {
        if (!(flags & SQL.SQLITE_OPEN_MAIN_DB) || !(flags & SQL.SQLITE_OPEN_READONLY)) return SQL.SQLITE_CANTOPEN
        out.setInt32(0, SQL.SQLITE_OPEN_READONLY, true)
        return SQL.SQLITE_OK
    }
    jAccess(_name: string, _flags: number, out: DataView) {
        out.setInt32(0, 0, true)
        return SQL.SQLITE_OK
    }
    jClose() {
        this.cache.clear()
        return SQL.SQLITE_OK
    }
    jDeviceCharacteristics() {
        return 0x2000
    } // SQLITE_IOCAP_IMMUTABLE; WAL/journal checked separately.
    jFileSize(_id: number, out: DataView) {
        out.setBigInt64(0, BigInt(this.input.size), true)
        return SQL.SQLITE_OK
    }
    jWrite() {
        return SQL.SQLITE_READONLY
    }
    jTruncate() {
        return SQL.SQLITE_READONLY
    }
    jDelete() {
        return SQL.SQLITE_READONLY
    }
    async jRead(_id: number, dest: Uint8Array, offset: number) {
        try {
            let cursor = 0
            while (cursor < dest.length && offset < this.input.size) {
                const base = offset - (offset % BLOCK)
                let block = this.cache.get(base)
                if (!block) {
                    const size = Math.min(this.input.size - base, BLOCK)
                    block = await this.input.read(base, size)
                    if (block?.length !== size) throw new Error('changed')
                    if (this.cache.size >= 32) this.cache.delete(this.cache.keys().next().value)
                } else this.cache.delete(base)
                this.cache.set(base, block)
                const length = Math.min(dest.length - cursor, base + block.length - offset)
                dest.set(block.subarray(offset - base, offset - base + length), cursor)
                cursor += length
                offset += length
            }
            if (cursor < dest.length) {
                dest.fill(0, cursor)
                return SQL.SQLITE_IOERR_SHORT_READ
            }
            return SQL.SQLITE_OK
        } catch (e) {
            this.failure = e instanceof Error ? e : new Error('access')
            return SQL.SQLITE_IOERR
        }
    }
}

export type Row = Record<string, any>
type Param = string | number | Uint8Array
export interface ReadDatabase {
    tables: Set<string>
    rows(sql: string, ...args: Param[]): Promise<Row[]>
    close(): Promise<void>
}

async function sqliteModule(wasmBinary?: Uint8Array) {
    if (wasmBinary) return init({ wasmBinary })
    // New WebViews support native promise integration. Keep Asyncify for
    // older clients (including builds with only partial JSPI support).
    if ('Suspending' in WebAssembly && 'promising' in WebAssembly) {
        try {
            const { default: initNative } = await import('@journeyapps/wa-sqlite/dist/wa-sqlite-jspi.mjs')
            return await initNative({ locateFile: () => jspiUrl })
        } catch {
            /* use the portable module */
        }
    }
    return init({ locateFile: () => wasmUrl })
}

export async function openDatabase(file: SourceFile, wasmBinary?: Uint8Array): Promise<ReadDatabase> {
    const wasm = await sqliteModule(wasmBinary)
    const api = SQL.Factory(wasm)
    const vfs = new TransferVFS(wasm, file)
    await vfs.isReady()
    api.vfs_register(vfs)
    let db: number
    try {
        db = await api.open_v2('input.db', SQL.SQLITE_OPEN_READONLY, 'source')
        await api.exec(
            db,
            'PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-4096;'
        )
    } catch (e) {
        if (db) await api.close(db).catch(() => {})
        throw vfs.failure || new Error('damaged', { cause: e })
    }
    let tail = Promise.resolve()
    let closed = false,
        operations = 0
    api.progress_handler(db, 100000, () => Number(closed || ++operations > 5000), null)
    const source: ReadDatabase = {
        tables: new Set(),
        rows(sql, ...args) {
            // Asyncify cannot service interleaved statements on the same instance.
            const task = tail.then(async () => {
                if (closed) throw new Error('expired')
                operations = 0
                const out: Row[] = []
                let lastYield = performance.now()
                try {
                    for await (const stmt of api.statements(db, sql)) {
                        api.bind_collection(stmt, args)
                        const names = api.column_names(stmt)
                        while ((await api.step(stmt)) === SQL.SQLITE_ROW) {
                            const values = api.row(stmt)
                            const row: Row = Object.create(null)
                            for (let i = 0; i < names.length; i++) row[names[i]] = values[i]
                            out.push(row)
                            if (out.length % 512 === 0 && performance.now() - lastYield > 20) {
                                await yieldTask()
                                lastYield = performance.now()
                            }
                            if (out.length > 1_000_000) throw new Error('limit')
                        }
                    }
                    return out
                } catch (error) {
                    throw vfs.failure || error
                }
            })
            tail = task.then(
                () => {},
                () => {}
            )
            return task
        },
        async close() {
            if (!closed) {
                closed = true
                await tail
                await api.close(db)
            }
        }
    }
    try {
        const list = await source.rows(
            "SELECT name FROM sqlite_schema WHERE type='table' AND sql NOT LIKE 'CREATE VIRTUAL%'"
        )
        source.tables = new Set(list.map((r) => r.name))
        return source
    } catch (error) {
        await source.close()
        throw error
    }
}
