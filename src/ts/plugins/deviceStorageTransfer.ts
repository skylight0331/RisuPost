// Moves device-only plugin values (getLocalPluginStorage + safeLocalStorage)
// between devices/apps via a ".risuplugindata.json" file. Both stores are a
// single global key space; the owning plugin comes from pluginStorageMeta
// (recorded on V3 writes only), so keys without a record are "unassigned".
// File format is shared with tools/risunest-to-pocketrisu/lib/device-plugin-storage.cjs.

export const DEVICE_STORAGE_FORMAT = 'risupost-device-plugin-storage'
export const DEVICE_STORAGE_VERSION = 1
export const DEVICE_STORAGE_SUFFIX = '.risuplugindata.json'

export type DeviceStorageSpace = 'local' | 'string'
export interface DeviceStorageBucket {
    local?: Record<string, unknown>
    string?: Record<string, string>
}
export interface DeviceStorageFile {
    format: typeof DEVICE_STORAGE_FORMAT
    version: typeof DEVICE_STORAGE_VERSION
    createdBy: { app: string; tool?: string; createdAt: string }
    plugins: Record<string, DeviceStorageBucket>
    unassigned?: DeviceStorageBucket
}
export interface DeviceStorageEntry {
    plugin: string | null
    space: DeviceStorageSpace
    key: string
    value: unknown
}

const TYPED_ARRAYS = ['Uint8Array', 'Int8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array',
    'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView']

const isPlainObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v)

function toBase64(bytes: Uint8Array): string {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
}

function fromBase64(text: string): ArrayBuffer {
    const b = Buffer.from(text, 'base64')
    const out = new Uint8Array(b.byteLength)
    out.set(b)
    return out.buffer
}

// JSON-safe encoding; anything JSON cannot hold is tagged with "$type".
export function encodeTransferValue(value: unknown, stack: object[] = []): unknown {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
    if (value === undefined) return { $type: 'undefined' }
    if (typeof value === 'number') {
        if (Number.isFinite(value) && !Object.is(value, -0)) return value
        return { $type: 'number', value: Object.is(value, -0) ? '-0' : String(value) }
    }
    if (typeof value === 'bigint') return { $type: 'bigint', value: value.toString() }
    if (typeof value !== 'object') throw new Error(`unsupported value type ${typeof value}`)
    if (stack.includes(value)) throw new Error('circular value')
    if (value instanceof ArrayBuffer) return { $type: 'ArrayBuffer', base64: toBase64(new Uint8Array(value)) }
    if (ArrayBuffer.isView(value)) {
        const name = value.constructor?.name
        return { $type: TYPED_ARRAYS.includes(name) ? name : 'Uint8Array', base64: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) }
    }
    if (value instanceof Date) return { $type: 'Date', value: Number.isNaN(value.getTime()) ? null : value.toISOString() }
    const next = [...stack, value]
    if (value instanceof Map) return { $type: 'Map', entries: [...value].map(([k, v]) => [encodeTransferValue(k, next), encodeTransferValue(v, next)]) }
    if (value instanceof Set) return { $type: 'Set', values: [...value].map((v) => encodeTransferValue(v, next)) }
    if (Array.isArray(value)) {
        const out = new Array(value.length)
        for (let i = 0; i < value.length; i++) out[i] = encodeTransferValue(value[i], next)
        return out
    }
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value)) out[key] = encodeTransferValue((value as any)[key], next)
    return Object.prototype.hasOwnProperty.call(value, '$type') ? { $type: 'object', value: out } : out
}

export function decodeTransferValue(value: unknown): unknown {
    if (value === null || typeof value !== 'object') return value
    if (Array.isArray(value)) return value.map(decodeTransferValue)
    const v = value as Record<string, any>
    const plain = (obj: Record<string, unknown>) => {
        const out: Record<string, unknown> = {}
        for (const key of Object.keys(obj)) out[key] = decodeTransferValue(obj[key])
        return out
    }
    if (typeof v.$type !== 'string') return plain(v)
    switch (v.$type) {
        case 'undefined': return undefined
        case 'number': return v.value === '-0' ? -0 : Number(v.value)
        case 'bigint': return BigInt(v.value)
        case 'Date': return new Date(v.value === null ? NaN : v.value)
        case 'Map': return new Map(v.entries.map(([k, x]: [unknown, unknown]) => [decodeTransferValue(k), decodeTransferValue(x)]))
        case 'Set': return new Set(v.values.map(decodeTransferValue))
        case 'object': return plain(v.value)
        case 'ArrayBuffer': return fromBase64(v.base64)
        default: {
            if (!TYPED_ARRAYS.includes(v.$type)) throw new Error(`unknown $type ${v.$type}`)
            const buffer = fromBase64(v.base64)
            if (v.$type === 'DataView') return new DataView(buffer)
            const Ctor = (globalThis as any)[v.$type]
            return new Ctor(buffer)
        }
    }
}

export function buildDeviceStorageFile(entries: DeviceStorageEntry[], createdAt = new Date().toISOString()): DeviceStorageFile {
    const file: DeviceStorageFile = {
        format: DEVICE_STORAGE_FORMAT, version: DEVICE_STORAGE_VERSION,
        createdBy: { app: 'RisuPost', tool: 'deviceStorageTransfer', createdAt }, plugins: {},
    }
    for (const e of entries) {
        const bucket = e.plugin === null ? (file.unassigned ??= {}) : (file.plugins[e.plugin] ??= {})
        if (e.space === 'string') {
            if (typeof e.value !== 'string') throw new Error('string space holds strings only')
            ;(bucket.string ??= {})[e.key] = e.value
        } else {
            (bucket.local ??= {})[e.key] = encodeTransferValue(e.value)
        }
    }
    return file
}

export function parseDeviceStorageFile(text: string): DeviceStorageFile {
    const file = JSON.parse(text)
    if (!isPlainObject(file) || file.format !== DEVICE_STORAGE_FORMAT) throw new Error('not a device plugin storage file')
    if (file.version !== DEVICE_STORAGE_VERSION) throw new Error(`unsupported version ${file.version}`)
    if (!isPlainObject(file.plugins)) throw new Error('plugins missing')
    const check = (b: unknown) => {
        if (!isPlainObject(b)) throw new Error('bad plugin bucket')
        if (b.local !== undefined && !isPlainObject(b.local)) throw new Error('bad local bucket')
        if (b.string !== undefined && (!isPlainObject(b.string) || Object.values(b.string).some((x) => typeof x !== 'string'))) {
            throw new Error('bad string bucket')
        }
    }
    Object.values(file.plugins).forEach(check)
    if (file.unassigned !== undefined) check(file.unassigned)
    return file as DeviceStorageFile
}

export interface PlannedEntry {
    plugin: string | null
    space: DeviceStorageSpace
    key: string
    encoded: unknown
    installed: boolean
    exists: boolean
    // Same space+key already claimed by an earlier plugin in the file.
    duplicate: boolean
}
export interface ImportPlan {
    entries: PlannedEntry[]
    conflicts: number
    notInstalled: (string | null)[]
}

export function planDeviceStorageImport(
    file: DeviceStorageFile,
    installed: Set<string>,
    existing: Record<DeviceStorageSpace, Set<string>>,
): ImportPlan {
    const entries: PlannedEntry[] = []
    const claimed = { local: new Set<string>(), string: new Set<string>() }
    const notInstalled = new Set<string | null>()
    const buckets: [string | null, DeviceStorageBucket][] = Object.entries(file.plugins)
    if (file.unassigned) buckets.push([null, file.unassigned])
    for (const [plugin, bucket] of buckets) {
        // Unassigned keys have no plugin to match; they go with "keep not installed".
        const isInstalled = plugin !== null && installed.has(plugin)
        for (const space of ['local', 'string'] as const) {
            for (const [key, encoded] of Object.entries(bucket[space] ?? {})) {
                const duplicate = claimed[space].has(key)
                claimed[space].add(key)
                if (!isInstalled) notInstalled.add(plugin)
                entries.push({ plugin, space, key, encoded, installed: isInstalled, exists: existing[space].has(key), duplicate })
            }
        }
    }
    return {
        entries,
        conflicts: entries.filter((e) => e.exists && !e.duplicate).length,
        notInstalled: [...notInstalled],
    }
}

export interface ImportChoice { overwrite: boolean; keepNotInstalled: boolean }
export interface ImportSelection {
    write: PlannedEntry[]
    skippedExisting: number
    skippedNotInstalled: number
    skippedDuplicate: number
}

export function selectImportEntries(plan: ImportPlan, choice: ImportChoice): ImportSelection {
    const out: ImportSelection = { write: [], skippedExisting: 0, skippedNotInstalled: 0, skippedDuplicate: 0 }
    for (const e of plan.entries) {
        if (e.duplicate) out.skippedDuplicate++
        else if (!e.installed && !choice.keepNotInstalled) out.skippedNotInstalled++
        else if (e.exists && !choice.overwrite) out.skippedExisting++
        else out.write.push(e)
    }
    return out
}

// ── IO (dynamic imports keep the pure part above testable in isolation) ─────

async function readDeviceStorage(): Promise<DeviceStorageEntry[]> {
    const { SafeLocalPluginStorage, SafeLocalStorage } = await import('./pluginSafeClass')
    const { getOwners } = await import('./pluginStorageMeta')
    const entries: DeviceStorageEntry[] = []
    const idb = new SafeLocalPluginStorage()
    const idbOwners = await getOwners('idb')
    for (const key of await idb.keys()) {
        const value = await idb.getItem(key)
        if (value === null) continue
        entries.push({ plugin: idbOwners[key] ?? null, space: 'local', key, value })
    }
    const local = new SafeLocalStorage()
    const localOwners = await getOwners('local')
    for (const key of local.keys()) {
        const value = local.getItem(key)
        if (value === null) continue
        entries.push({ plugin: localOwners[key] ?? null, space: 'string', key, value })
    }
    return entries
}

export async function listDeviceStoragePlugins(): Promise<{ plugin: string | null; count: number }[]> {
    const counts = new Map<string | null, number>()
    for (const e of await readDeviceStorage()) counts.set(e.plugin, (counts.get(e.plugin) ?? 0) + 1)
    return [...counts].map(([plugin, count]) => ({ plugin, count }))
        .sort((a, b) => (a.plugin ?? '￿').localeCompare(b.plugin ?? '￿'))
}

// `plugins` undefined = everything; null inside it selects unassigned keys.
export async function exportDeviceStorage(plugins?: (string | null)[]): Promise<{ text: string; count: number }> {
    const all = await readDeviceStorage()
    const entries = plugins ? all.filter((e) => plugins.includes(e.plugin)) : all
    return { text: `${JSON.stringify(buildDeviceStorageFile(entries))}\n`, count: entries.length }
}

export async function loadDeviceStorageImportPlan(text: string, installed: Set<string>): Promise<{ file: DeviceStorageFile; plan: ImportPlan }> {
    const { SafeLocalPluginStorage, SafeLocalStorage } = await import('./pluginSafeClass')
    const file = parseDeviceStorageFile(text)
    const existing = {
        local: new Set(await new SafeLocalPluginStorage().keys()),
        string: new Set(new SafeLocalStorage().keys()),
    }
    return { file, plan: planDeviceStorageImport(file, installed, existing) }
}

// ── Settings page flows ─────────────────────────────────────────────────────

export interface DeviceStorageImportSummary {
    written: number
    skippedExisting: number
    skippedNotInstalled: number
    skippedDuplicate: number
    failed: number
    notInstalled: (string | null)[]
}

export async function runDeviceStorageExport(): Promise<void> {
    const { alertSelect, notifyError, notifySuccess } = await import('../alert')
    const { downloadFile } = await import('../globalApi.svelte')
    const { language } = await import('../../lang')
    const t = language.pluginDeviceData
    const groups = await listDeviceStoragePlugins()
    if (groups.length === 0) { notifyError(t.empty); return }
    let selected: (string | null)[] | undefined
    if (groups.length > 1) {
        const total = groups.reduce((n, g) => n + g.count, 0)
        const pick = parseInt(await alertSelect(
            [t.exportAll(total), ...groups.map((g) => `${g.plugin ?? t.unassigned} (${g.count})`)], t.exportPick))
        if (isNaN(pick) || pick < 0 || pick > groups.length) return
        if (pick > 0) selected = [groups[pick - 1].plugin]
    }
    const { text, count } = await exportDeviceStorage(selected)
    const stamp = new Date().toISOString().slice(0, 10)
    const name = selected?.[0] ? selected[0].replace(/[\\/:*?"<>|]/g, '_') : 'all'
    await downloadFile(`risupost-device-plugin-data-${name}-${stamp}${DEVICE_STORAGE_SUFFIX}`, text)
    notifySuccess(t.exported(count))
}

export async function runDeviceStorageImport(installed: string[]): Promise<DeviceStorageImportSummary | null> {
    const { alertConfirm, alertConfirmMulti, alertError } = await import('../alert')
    const { selectSingleFile } = await import('../util')
    const { language } = await import('../../lang')
    const t = language.pluginDeviceData
    const picked = await selectSingleFile(['json'])
    if (!picked) return null
    let plan: ImportPlan
    try {
        plan = (await loadDeviceStorageImportPlan(new TextDecoder().decode(picked.data), new Set(installed))).plan
    } catch (error) {
        alertError(`${t.badFile} (${error instanceof Error ? error.message : String(error)})`)
        return null
    }
    let overwrite = false
    if (plan.conflicts > 0) {
        const choice = await alertConfirmMulti(t.conflictTitle, [t.overwrite, t.skip], t.conflictDetail(plan.conflicts))
        if (choice < 0) return null
        overwrite = choice === 0
    }
    let keepNotInstalled = false
    if (plan.notInstalled.length > 0) {
        keepNotInstalled = await alertConfirm(t.keepNotInstalled(plan.notInstalled.map((p) => p ?? t.unassigned).join(', ')))
    }
    const selection = selectImportEntries(plan, { overwrite, keepNotInstalled })
    const { written, failed } = await applyDeviceStorageImport(selection.write)
    if (failed.length) console.warn('[device plugin data] failed keys', failed)
    return {
        written,
        skippedExisting: selection.skippedExisting,
        skippedNotInstalled: selection.skippedNotInstalled,
        skippedDuplicate: selection.skippedDuplicate,
        failed: failed.length,
        notInstalled: plan.notInstalled,
    }
}

export async function applyDeviceStorageImport(entries: PlannedEntry[]): Promise<{ written: number; failed: { plugin: string | null; key: string; error: string }[] }> {
    const { SafeLocalPluginStorage, SafeLocalStorage } = await import('./pluginSafeClass')
    const { recordOwner } = await import('./pluginStorageMeta')
    const failed: { plugin: string | null; key: string; error: string }[] = []
    let written = 0
    const local = new SafeLocalStorage()
    for (const e of entries) {
        try {
            if (e.space === 'string') {
                local.setItem(e.key, e.encoded as string)
                if (e.plugin) recordOwner('local', e.key, e.plugin)
            } else {
                // The owner argument records origin metadata like a V3 write.
                await new SafeLocalPluginStorage(e.plugin ?? undefined).setItem(e.key, decodeTransferValue(e.encoded))
            }
            written++
        } catch (error) {
            failed.push({ plugin: e.plugin, key: e.key, error: error instanceof Error ? error.message : String(error) })
        }
    }
    return { written, failed }
}
