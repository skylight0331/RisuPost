'use strict';
// One device's side of a sync: its entity index, entity values, and the means
// to apply the other side's changes. Storage is reached only through `host`,
// so the same code runs against the live server and against an in-memory
// database in tests.
//
// host:
//   deviceId                     stable id of this device
//   now()                        current time in ms
//   exclusive(fn)                run fn with no other writer in between
//   readFullDb()                 full database object (chats inline), or null
//   replaceFullDb(db)            make db the stored database
//   getMeta(key) / setMeta(key, value)   small persistent JSON values
//   replaceDeviceRows(rows)      (optional) store other devices' rows of
//                                risuPostDevices (device id -> row) apart from
//                                the database: a change to those alone writes
//                                no database, so open screens need no reload
//   changedAt(id)                (optional) when the storage holding entity
//                                `id` was last written, in ms; a change this
//                                device's user made is dated by it (see #refresh)

const { decompose, compose, hashEntities, hashValue, entityHash, lastInteractionOf } = require('./entities.cjs');

const TOMBSTONE_TTL_MS = 180 * 24 * 60 * 60 * 1000;

// Rows of other devices' "what I had open" (device:<id>): they change by
// moving around the app, not by editing anything, so they never count as a
// change the user made.
const isDeviceRow = (id) => id.startsWith('device:');

/**
 * A character's content without which chat it has selected and when it was
 * last opened (lastInteraction): opening a chat is moving around, not a
 * change to the character.
 */
function contentHashOf(id, value) {
    if (!id.startsWith('char:') || value === null || typeof value !== 'object') return undefined;
    const body = value.body !== null && typeof value.body === 'object' && !Array.isArray(value.body)
        ? { ...value.body, lastInteraction: undefined } : value.body;
    return hashValue({ ...value, body, selectedChat: undefined });
}

/** The index as another device sees it: `k` stays here. */
function publicEntry(entry) {
    const out = { h: entry.h, t: entry.t };
    if ('f' in entry) out.f = entry.f;
    if (Number.isFinite(entry.m)) out.m = entry.m;
    if (Number.isFinite(entry.l)) out.l = entry.l;
    return out;
}

class SyncStore {
    constructor(host) {
        this.host = host;
        this.deviceId = host.deviceId;
    }

    /**
     * h: content hash (null: deleted), t: when this device saw it change,
     * f: (lists) the field identifying the items, m: when it last really
     * changed, in this device's clock (absent: not known).
     * @returns {Promise<{ deviceId: string, rev: string, entries: Map<string, {h: string|null, t: number, f?: string|null, m?: number}> }>}
     */
    async index() {
        return this.host.exclusive(async () => {
            const { entries } = await this.#refresh(await this.#read());
            return { deviceId: this.deviceId, rev: revOf(entries), entries };
        });
    }

    /** @param {string[]} ids @returns {Promise<Map<string, any>>} values of the ids that exist */
    async entities(ids) {
        return this.host.exclusive(async () => {
            const all = await this.#read();
            const picked = new Map();
            for (const id of ids) if (all.has(id)) picked.set(id, all.get(id));
            return picked;
        });
    }

    /**
     * Applies the other side's changes. `expect` holds, for every entity being
     * changed, the hash the caller planned against (null: absent); if any of
     * them changed here since, nothing is applied. Edits to other entities
     * made meanwhile do not get in the way.
     * `guard`, when given, is asked right before writing (with no other
     * writer in between); false refuses the change ({ refused: 'screen' }).
     * `lastInteraction` (chaId → time): when this write happens anyway, each
     * of those characters keeps the later of its own value and this one (it
     * is left out of the content hash, entities.cjs entityHash).
     * @param {{ expect?: Map<string, string|null>, upserts?: Map<string, {v: any, t?: number, m?: number}>, removes?: string[], guard?: () => boolean, lastInteraction?: Map<string, number> }} change
     * @returns {Promise<{ ok: boolean, rev: string, changed?: string[], refused?: 'screen' }>}
     */
    async apply({ expect = new Map(), upserts = new Map(), removes = [], guard, lastInteraction = new Map() }) {
        return this.host.exclusive(async () => {
            const all = await this.#read();
            const before = await this.#refresh(all);
            const rev = revOf(before.entries);
            const changed = [...expect].filter(([id, h]) => (before.entries.get(id)?.h ?? null) !== h).map(([id]) => id);
            if (changed.length > 0) return { ok: false, rev, changed };
            // What this device already holds needs no write.
            upserts = new Map([...upserts].filter(([id, { v }]) => entityHash(id, v) !== (before.entries.get(id)?.h ?? null)));
            if (upserts.size === 0 && removes.length === 0) return { ok: true, rev };
            if (guard && !guard()) return { ok: false, rev, refused: 'screen' };

            if (removes.length === 0 && this.host.replaceDeviceRows && isOtherDevicesRows(upserts.keys(), this.deviceId)) {
                // Only other devices' "what I had open" rows: kept apart from
                // the database, which (and every open screen) stays as it is.
                await this.host.replaceDeviceRows(Object.fromEntries([...upserts].map(([id, { v }]) => [id.slice(7), v])));
            } else {
                for (const id of removes) all.delete(id);
                for (const [id, { v }] of upserts) all.set(id, v);
                for (const [chaId, at] of lastInteraction) {
                    const id = `char:${chaId}`;
                    const value = all.get(id);
                    const own = lastInteractionOf(value);
                    if (!Number.isFinite(at) || own === undefined && !(value?.body && typeof value.body === 'object')) continue;
                    if (own === undefined || at > own) all.set(id, { ...value, body: { ...value.body, lastInteraction: at } });
                }
                await this.host.replaceFullDb(compose(all));
            }

            // Re-read: what was stored is what the next index will see. Every
            // change found now is this write's, not the user's.
            const after = await this.#refresh(await this.#read(), { synced: upserts });
            return { ok: true, rev: revOf(after.entries) };
        });
    }

    /**
     * Notices changes made here since the last index (dating them, see
     * #refresh) without anything else; the index stays for the next pass.
     */
    async notice() {
        await this.host.exclusive(async () => { await this.#refresh(await this.#read()); });
    }

    /** When this device's user last really changed its data (see #refresh), or null. */
    lastUsedAt() {
        const used = this.host.getMeta('used');
        return used?.v === 2 && Number.isFinite(used.at) ? used.at : null;
    }

    /** @returns {Map<string, string>|null} null when this peer was never synced with */
    getBase(peerId) {
        const stored = this.host.getMeta(`base/${peerId}`);
        return stored ? new Map(Object.entries(stored)) : null;
    }

    setBase(peerId, base) {
        this.host.setMeta(`base/${peerId}`, Object.fromEntries(base));
    }

    async #read() {
        return decompose((await this.host.readFullDb()) ?? {});
    }

    /**
     * Brings the stored index in line with the current entities.
     *
     * Outside of applying another device's changes (`synced` absent), an
     * entity whose content changed was changed here: its `t` is the time it
     * was noticed, its `m` the time the storage holding it was last written
     * (host.changedAt; never later than now), and that time is this device's
     * last use. Not counted as a change: device rows, a character that only
     * selected another chat, and the very first index (nothing to compare
     * with). Re-saving the same content changes no hash and counts for nothing.
     *
     * Right after applying (`synced`: the entities written, with the times
     * the other device gave), written entities take those times and nothing
     * counts as a use; other entities that changed (the write normalized
     * them) keep their `m`.
     */
    async #refresh(entities, { synced = null } = {}) {
        const now = this.host.now();
        const stored = this.host.getMeta('index') ?? {};
        const first = Object.keys(stored).length === 0;
        const hashes = hashEntities(entities);
        const next = {};
        let changed = false;
        let usedAt = null;
        const userStamp = (id) => {
            const at = this.host.changedAt?.(id);
            const stamp = Number.isFinite(at) && at > 0 ? Math.min(at, now) : now;
            usedAt = Math.max(usedAt ?? 0, stamp);
            return stamp;
        };

        for (const [id, h] of hashes) {
            const previous = stored[id];
            const same = previous?.h === h;
            const entry = { h, t: same ? previous.t : (synced?.get(id)?.t ?? now) };
            if (id.startsWith('list:') || id.startsWith('chats:')) entry.f = entities.get(id).field ?? null;
            const l = id.startsWith('char:') ? lastInteractionOf(entities.get(id)) : undefined;
            const k = same && previous.k !== undefined ? previous.k : contentHashOf(id, entities.get(id));
            if (k !== undefined) entry.k = k;
            let m = Number.isFinite(previous?.m) ? previous.m : undefined;
            if (!same) {
                if (synced) {
                    if (synced.has(id)) m = Number.isFinite(synced.get(id)?.m) ? synced.get(id).m : undefined;
                } else if (isDeviceRow(id) || (first && !previous)) {
                    // Not a change the user made, or nothing to compare with.
                } else if (!previous || previous.h === null || k === undefined) {
                    m = userStamp(id);
                } else if (previous.k !== undefined && previous.k !== k) {
                    m = userStamp(id);
                }
                // (A character from before 0.6.0 has no `k`: its hash changed
                // with the hashing rules, so it cannot tell a change.)
            }
            if (m !== undefined) entry.m = m;
            if (l !== undefined) entry.l = l;
            if (!previous || JSON.stringify(previous) !== JSON.stringify(entry)) changed = true;
            next[id] = entry;
        }
        for (const [id, previous] of Object.entries(stored)) {
            if (id in next) continue;
            if (previous.h === null) {
                if (now - previous.t > TOMBSTONE_TTL_MS) {
                    changed = true;
                    continue;
                }
                next[id] = previous;
                continue;
            }
            changed = true;
            const tombstone = { h: null, t: now };
            if (!synced && !isDeviceRow(id)) tombstone.m = userStamp(id);
            next[id] = tombstone;
        }
        if (changed) this.host.setMeta('index', next);
        if (usedAt !== null && usedAt > (this.lastUsedAt() ?? 0)) this.host.setMeta('used', { at: usedAt, v: 2 });
        const entries = new Map();
        for (const [id, entry] of Object.entries(next)) entries.set(id, publicEntry(entry));
        return { entries };
    }
}

/** Whether every id is another device's row of risuPostDevices (device:<id>). */
function isOtherDevicesRows(ids, ownId) {
    let any = false;
    for (const id of ids) {
        if (!id.startsWith('device:') || id === `device:${ownId}`) return false;
        any = true;
    }
    return any;
}

/** Identifies an index state; equal revs mean equal content everywhere. */
function revOf(entries) {
    const pairs = [...entries].filter(([, entry]) => entry.h !== null).map(([id, entry]) => [id, entry.h]);
    pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return hashValue(pairs);
}

/** A database held in memory, for tests and tooling. */
function createMemoryHost({ deviceId, db = {}, now = () => Date.now(), changedAt } = {}) {
    const meta = new Map();
    let chain = Promise.resolve();
    const host = {
        deviceId,
        db,
        now,
        changedAt,
        exclusive(fn) {
            const run = chain.then(fn, fn);
            chain = run.catch(() => {});
            return run;
        },
        async readFullDb() {
            return host.db;
        },
        async replaceFullDb(next) {
            // Round-trip through JSON so stored data shares nothing with the caller.
            host.db = JSON.parse(JSON.stringify(next));
        },
        getMeta: (key) => (meta.has(key) ? JSON.parse(meta.get(key)) : undefined),
        setMeta: (key, value) => void meta.set(key, JSON.stringify(value)),
    };
    return host;
}

module.exports = { SyncStore, createMemoryHost, revOf, isOtherDevicesRows };
