// Asset list edits as positional operations — the same shape the server's
// asset manifest PATCH takes (append / insert / remove / rename / replace,
// applied in order). Inline lists (`additionalAssets`) apply them locally.
// Pure.

export type Tuple = [string, string, string]

export type ListOp =
    | { type: 'append'; item: Tuple }
    | { type: 'insert'; index: number; item: Tuple }
    | { type: 'remove'; index: number }
    | { type: 'rename'; index: number; name: string }
    | { type: 'replace'; index: number; item: Tuple }

/** Applies `ops` to a copy of `items`, exactly like the server does. Throws on a bad index. */
export function applyListOps(items: readonly Tuple[], ops: readonly ListOp[]): Tuple[] {
    const next = items.map((t) => [...t] as Tuple)
    for (const op of ops) {
        if (op.type === 'append') { next.push([...op.item] as Tuple); continue }
        const max = next.length + (op.type === 'insert' ? 1 : 0)
        if (!Number.isInteger(op.index) || op.index < 0 || op.index >= max) throw new Error(`Invalid asset list operation index: ${op.index}`)
        switch (op.type) {
            case 'insert': next.splice(op.index, 0, [...op.item] as Tuple); break
            case 'remove': next.splice(op.index, 1); break
            case 'rename': next[op.index][0] = op.name; break
            case 'replace': next[op.index] = [...op.item] as Tuple; break
        }
    }
    return next
}

export function renameOps(renames: ReadonlyMap<number, string>): ListOp[] {
    return [...renames].sort((a, b) => a[0] - b[0]).map(([index, name]) => ({ type: 'rename', index, name }))
}

/** Removal of the given indices; highest first so earlier indices stay valid. */
export function removeOps(indices: Iterable<number>): ListOp[] {
    return [...new Set(indices)].sort((a, b) => b - a).map((index) => ({ type: 'remove', index }))
}

/** Undo of `removeOps`: put each item back at its original index (ascending). */
export function reinsertOps(removed: ReadonlyArray<{ index: number; item: Tuple }>): ListOp[] {
    return [...removed].sort((a, b) => a.index - b.index).map(({ index, item }) => ({ type: 'insert', index, item }))
}

export function appendOps(items: readonly Tuple[]): ListOp[] {
    return items.map((item) => ({ type: 'append', item }))
}

/** Splits into server-sized batches (1–1000 operations each). */
export function chunkOps(ops: readonly ListOp[], size = 1000): ListOp[][] {
    const out: ListOp[][] = []
    for (let i = 0; i < ops.length; i += size) out.push(ops.slice(i, i + size))
    return out
}

/** Normalizes a stored tuple: always three fields, extension from the file key when missing. */
export function normalizeTuple(t: readonly string[]): Tuple {
    const path = t[1] ?? ''
    let ext = t[2] ?? ''
    if (!ext) {
        const dot = path.lastIndexOf('.')
        ext = dot >= 0 ? path.slice(dot + 1) : ''
    }
    return [t[0] ?? '', path, ext]
}
