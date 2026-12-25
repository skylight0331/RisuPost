import { isDevDebugMode } from './devDebugMode.svelte'

export type SnapshotKind = 'character' | 'lorebook' | 'preset'

export interface LocalSnapshot<T = unknown> {
    id: string
    scopeKey: string
    kind: SnapshotKind
    label: string
    summary: string
    createdAt: number
    data: T
}

export interface SnapshotDiffItem {
    field: string
    status: 'added' | 'removed' | 'changed'
    preview: string
}

const STORAGE_KEY = 'risupost:localSnapshots:v1'
const MAX_PER_SCOPE = 10

type StoreShape = Record<string, LocalSnapshot[]>

function loadAll(): StoreShape {
    try {
        if (typeof localStorage === 'undefined') return {}
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return {}
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed === 'object' ? (parsed as StoreShape) : {}
    } catch {
        return {}
    }
}

function saveAll(store: StoreShape): boolean {
    try {
        if (typeof localStorage === 'undefined') return false
        localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
        return true
    } catch {
        // Trim oldest snapshots across scopes on quota exhaustion
        const scopes = Object.keys(store)
        for (let attempt = 0; attempt < 4; attempt++) {
            let trimmed = false
            for (const s of scopes) {
                if (store[s] && store[s].length > 1) {
                    store[s].pop()
                    trimmed = true
                }
            }
            if (!trimmed) break
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
                    return true
                }
            } catch {}
        }
        return false
    }
}

function safeClone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
}

export function listSnapshots<T = unknown>(scopeKey: string): LocalSnapshot<T>[] {
    if (!scopeKey) return []
    const store = loadAll()
    return (store[scopeKey] ?? []) as LocalSnapshot<T>[]
}

export function saveSnapshot<T>(
    scopeKey: string,
    kind: SnapshotKind,
    data: T,
    label = '',
    summary = '',
): LocalSnapshot<T> | null {
    if (!isDevDebugMode() || !scopeKey) return null
    const store = loadAll()
    const list = store[scopeKey] ?? []
    const entry: LocalSnapshot<T> = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        scopeKey,
        kind,
        label: label.trim() || new Date().toLocaleTimeString(),
        summary: summary.trim(),
        createdAt: Date.now(),
        data: safeClone(data),
    }
    const next = [entry, ...list].slice(0, MAX_PER_SCOPE)
    store[scopeKey] = next
    if (!saveAll(store)) return null
    return entry
}

export function deleteSnapshot(scopeKey: string, snapshotId: string): boolean {
    if (!scopeKey || !snapshotId) return false
    const store = loadAll()
    const list = store[scopeKey]
    if (!list) return false
    const filtered = list.filter(s => s.id !== snapshotId)
    if (filtered.length === list.length) return false
    if (filtered.length === 0) delete store[scopeKey]
    else store[scopeKey] = filtered
    return saveAll(store)
}

function shortValue(val: unknown): string {
    if (typeof val === 'string') {
        const clean = val.replace(/\s+/g, ' ').trim()
        return clean.length > 60 ? clean.slice(0, 60) + '…' : clean
    }
    if (Array.isArray(val)) return `[${val.length} items]`
    if (val && typeof val === 'object') return `{${Object.keys(val).length} keys}`
    return String(val)
}

export function computeObjectDiffSummary(before: unknown, after: unknown): SnapshotDiffItem[] {
    const out: SnapshotDiffItem[] = []
    if (Array.isArray(before) && Array.isArray(after)) {
        if (before.length !== after.length) {
            out.push({ field: 'count', status: 'changed', preview: `${before.length} → ${after.length}` })
        }
        const max = Math.max(before.length, after.length)
        for (let i = 0; i < max && out.length < 25; i++) {
            const b = before[i]
            const a = after[i]
            if (b === undefined) {
                out.push({ field: `#${i + 1}`, status: 'added', preview: shortValue((a as any)?.comment || (a as any)?.key || a) })
            } else if (a === undefined) {
                out.push({ field: `#${i + 1}`, status: 'removed', preview: shortValue((b as any)?.comment || (b as any)?.key || b) })
            } else if (JSON.stringify(b) !== JSON.stringify(a)) {
                out.push({ field: `#${i + 1} (${(a as any)?.comment || (b as any)?.comment || 'entry'})`, status: 'changed', preview: `${shortValue((b as any)?.content ?? b)} → ${shortValue((a as any)?.content ?? a)}` })
            }
        }
        return out
    }
    if (before && after && typeof before === 'object' && typeof after === 'object') {
        const bObj = before as Record<string, unknown>
        const aObj = after as Record<string, unknown>
        const keys = new Set([...Object.keys(bObj), ...Object.keys(aObj)])
        for (const k of keys) {
            if (out.length >= 30) break
            const hasB = k in bObj && bObj[k] !== undefined
            const hasA = k in aObj && aObj[k] !== undefined
            if (!hasB && hasA) {
                out.push({ field: k, status: 'added', preview: shortValue(aObj[k]) })
            } else if (hasB && !hasA) {
                out.push({ field: k, status: 'removed', preview: shortValue(bObj[k]) })
            } else if (JSON.stringify(bObj[k]) !== JSON.stringify(aObj[k])) {
                out.push({ field: k, status: 'changed', preview: `${shortValue(bObj[k])} → ${shortValue(aObj[k])}` })
            }
        }
    }
    return out
}
