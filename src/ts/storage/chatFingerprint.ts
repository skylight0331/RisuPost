// Message fingerprints for chat delta sync. MUST stay byte-for-byte in step
// with the server's (server/rust/crates/server/src/jshash). Both are checked
// against outputs frozen from the former Node server's chatFingerprint.cjs
// (jshash/fixtures.json there, chatFingerprint.test.ts here).
//
// A fingerprint is a 64-bit hash of a canonical rendering of one message:
// object keys sorted, undefined/null object values dropped (msgpack and the
// client disagree on which one an absent field becomes), binary as hex. Two
// sides agreeing on a prefix fingerprint means the first k messages are the
// same content, so only the rest needs to cross the wire. Any disagreement
// (a legacy message without chatId, a field one side normalizes) only costs a
// full transfer — never a wrong merge.

export function canon(value: unknown): string {
    if (value === null || value === undefined) return 'null';
    const type = typeof value;
    if (type === 'string') return JSON.stringify(value);
    if (type === 'number') return Number.isFinite(value as number) ? JSON.stringify(value) : 'null';
    if (type === 'boolean') return value ? 'true' : 'false';
    if (type === 'bigint') return `"${(value as bigint).toString()}n"`;
    if (Array.isArray(value)) {
        let out = '[';
        for (let i = 0; i < value.length; i++) out += (i ? ',' : '') + canon(value[i]);
        return out + ']';
    }
    if (ArrayBuffer.isView(value)) {
        const view = value as ArrayBufferView;
        const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
        let hex = '';
        for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
        return `"b:${hex}"`;
    }
    if (type === 'object') {
        const record = value as Record<string, unknown>;
        const keys = Object.keys(record).sort();
        let out = '{';
        let first = true;
        for (const key of keys) {
            const v = record[key];
            if (v === undefined || v === null || typeof v === 'function') continue;
            out += (first ? '' : ',') + JSON.stringify(key) + ':' + canon(v);
            first = false;
        }
        return out + '}';
    }
    return 'null';
}

export function hash64(str: string): string {
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function messageFingerprint(message: unknown): string {
    return hash64(canon(message));
}

export function messageFingerprints(messages: readonly unknown[]): string[] {
    const out = new Array(messages.length);
    for (let i = 0; i < messages.length; i++) out[i] = messageFingerprint(messages[i]);
    return out;
}

// A message is mutable (including nested prompt metadata and swipes).
// Cache only when the exact small object tree can be verified again.
// Strings are immutable references, so verifying a 100 KB unchanged line
// costs no more than checking a short one. No approximation enters the wire
// protocol. Fall back to canon for binary, unusual or very large structures.
type Shape = { keys: string[], values: unknown[], children: (Shape | null)[] }

function rememberShape(value: object, budget: { left: number }): Shape | null {
    const array = Array.isArray(value)
    if (!array && Object.getPrototypeOf(value) !== Object.prototype) return null
    const keys = Object.keys(value)
    if ((budget.left -= keys.length + 1) < 0 || (array && keys.length !== value.length)) return null
    const values: unknown[] = []
    const children: (Shape | null)[] = []
    for (let i = 0; i < keys.length; i++) {
        if (array && keys[i] !== String(i)) return null
        const v = value[keys[i]]
        values.push(v)
        if (v && typeof v === 'object') {
            const child = rememberShape(v, budget)
            if (!child) return null
            children.push(child)
        } else children.push(null)
    }
    return { keys, values, children }
}

function stillMatches(value: object, shape: Shape): boolean {
    const keys = Object.keys(value)
    if (shape.keys.length !== keys.length || (Array.isArray(value) && keys.length !== value.length)) return false
    for (let i = 0; i < keys.length; i++) {
        if (keys[i] !== shape.keys[i]) return false
        const v = value[keys[i]]
        if (!Object.is(v, shape.values[i])) return false
        const child = shape.children[i]
        if (child && !stillMatches(v, child)) return false
    }
    return true
}

export function createMessageFingerprinter() {
    const known = new WeakMap<object, { shape: Shape, fingerprint: string }>()
    return (messages: readonly unknown[]) => {
        const result = new Array<string>(messages.length)
        for (let i = 0; i < messages.length; i++) {
            const row = messages[i]
            if (typeof row !== 'object' || !row || (row as { data?: string }).data?.length < 256) {
                result[i] = messageFingerprint(row)
                continue
            }
            const cached = known.get(row)
            if (cached && stillMatches(row, cached.shape)) {
                result[i] = cached.fingerprint
                continue
            }
            const shape = rememberShape(row, { left: 64 })
            const fingerprint = messageFingerprint(row)
            if (shape) known.set(row, { shape, fingerprint })
            else known.delete(row)
            result[i] = fingerprint
        }
        return result
    }
}

// Fingerprint of the first `count` messages (count included, so a shorter
// prefix can never collide with a longer one).
export function prefixFingerprint(fingerprints: readonly string[], count: number): string {
    return hash64(`${count}|` + fingerprints.slice(0, count).join(''));
}


/** Same-document dirty check for browser-only IndexedDB blocks. Unlike a
 * sync fingerprint this never crosses a session or device. Identical new
 * objects and shapes too costly to check simply cause one extra write. */
export function createLocalMessageVersions() {
    const known = new WeakMap<object, { shape: Shape, version: number }>()
    let next = 0
    return (messages: readonly unknown[]) => {
        const versions = new Array<number>(messages.length)
        for (let i = 0; i < messages.length; i++) {
            const row = messages[i]
            if (!row || typeof row !== 'object') { versions[i] = ++next; continue }
            const cached = known.get(row)
            if (cached && stillMatches(row, cached.shape)) {
                versions[i] = cached.version
                continue
            }
            const shape = rememberShape(row, { left: 96 })
            versions[i] = ++next
            if (shape) known.set(row, { shape, version: next })
            else known.delete(row)
        }
        return versions
    }
}
