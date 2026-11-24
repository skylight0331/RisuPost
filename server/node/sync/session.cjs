'use strict';
// One sync pass between this device (`local`) and another (`remote`). Both are
// reached through the same small interface (index / entities / apply /
// getBase / setBase), so `remote` can be a SyncStore in tests and an HTTP
// client in the app.

const crypto = require('crypto');
const { reconcile, mergeOrders, findShapeMismatches } = require('./reconcile.cjs');
const decide = require('./decide.cjs');

const MAX_ATTEMPTS = 4;

/**
 * What to do when two devices that never synced both hold data:
 *   adopt-remote   this device takes the other's data (a fresh install joining)
 *   adopt-local    the other device takes this one's data
 *   merge-local    keep everything from both; this device wins where both differ
 *   merge-remote   keep everything from both; the other device wins where both differ
 */
const FIRST_SYNC_MODES = ['adopt-remote', 'adopt-local', 'merge-local', 'merge-remote'];

class FirstSyncChoiceRequired extends Error {
    constructor() {
        super('These devices have never synced; choose how to combine their data.');
        this.code = 'FIRST_SYNC_CHOICE_REQUIRED';
    }
}

/**
 * @param {object} local   this device (must also provide getBase/setBase)
 * @param {object} remote  the other device
 * @param {{ firstSync?: string, copyLabel?: string, deviceNames?: Record<string, string>, now?: () => number,
 *   onProgress?: (phase: 'compare' | 'transfer' | 'apply', done: number, total: number) => void }} [opts]
 *   deviceNames: device id → name, for marking conflict copies (syncConflict.from)
 * Asking (decide.cjs), for devices that synced before:
 *   ask: true        nothing is applied while the two sides differ; the pass
 *                    returns { question } instead (or { quiet: true } when only
 *                    device rows differ). Sides that are equal still settle.
 *   decision         the user's answer to that question ({ signature, choice,
 *                    picks }). Applied only while the data still matches its
 *                    signature; otherwise the pass returns a new { question, stale: true }.
 *   stopped()        checked right before anything is written; true aborts
 *                    the pass with SYNC_PAUSED (this device went to rest).
 * Automatic (0.6.0, both devices on the home or sync screen):
 *   auto: { margin? } nothing is asked; where both changed, the side that
 *                    changed it later wins (decide.changeOrder, by each
 *                    side's `m`); when that cannot be told the older rule
 *                    decides and the conflict says `uncertain`.
 *   ready()          asked on each side right before it writes (this one
 *                    directly, the other through apply's requireReady);
 *                    false aborts with SYNC_NOT_READY. Whatever the other
 *                    side already took stays (the next pass sees it equal).
 *   clock            { offset, uncertainty }: other clock − this clock. `m`
 *                    times travel converted to the receiving side's clock;
 *                    null drops them (unknown there). Absent: same clock.
 */
async function syncOnce(local, remote, opts = {}) {
    for (let attempt = 1; ; attempt++) {
        const result = await attemptSync(local, remote, opts);
        if (result) return { ...result, attempts: attempt };
        if (attempt >= MAX_ATTEMPTS) {
            const error = new Error('Data kept changing during sync; will retry later.');
            error.code = 'SYNC_BUSY';
            throw error;
        }
    }
}

async function attemptSync(local, remote, opts) {
    const progress = opts.onProgress ?? (() => {});
    progress('compare', 0, 1);
    const [li, ri] = await Promise.all([local.index(), remote.index()]);
    let base = local.getBase(ri.deviceId);
    let prefer;
    let decided = {};
    if (base && (opts.ask || opts.decision)) {
        const diff = decide.classify(li.entries, ri.entries, base, findShapeMismatches(li.entries, ri.entries));
        const ask = async (extra = {}) => ({
            peer: ri.deviceId, question: await decide.buildQuestion(diff, li, ri, local, remote), ...extra,
        });
        if (diff.items.length > 0) {
            const decision = opts.decision;
            if (!decision) return ask();
            if (decision.signature !== diff.signature) return ask({ stale: true });
            if (decision.choice === 'merge-local' || decision.choice === 'merge-remote') {
                decided = {
                    prefer: decision.choice === 'merge-local' ? 'local' : 'remote',
                    picks: new Map(Object.entries(decision.picks ?? {})),
                };
            } else if (decision.choice === 'take-remote') {
                base = decide.adoptBase(li.entries, base);
            } else if (decision.choice === 'take-local') {
                base = decide.adoptBase(ri.entries, base);
            } else {
                return ask();
            }
        } else if (diff.quiet.length > 0 && !opts.decision) {
            // Only other devices' "what I had open" rows: not worth changing
            // either side's data (and reloading its screen) for.
            return { peer: ri.deviceId, quiet: true };
        }
    }
    if (!base) {
        const mode = opts.firstSync;
        if (!FIRST_SYNC_MODES.includes(mode)) throw new FirstSyncChoiceRequired();
        // Adopting a side is a merge whose base is the side being replaced:
        // everything then reads as "changed by the other device".
        if (mode === 'adopt-remote') base = liveHashes(li.entries);
        else if (mode === 'adopt-local') base = liveHashes(ri.entries);
        else {
            base = new Map();
            prefer = mode === 'merge-local' ? 'local' : 'remote';
        }
    }

    const side = (name) => (name === 'local' ? li : ri);
    const stamped = (index) => (prefer
        ? new Map([...index.entries].map(([id, entry]) => [id, { ...entry, t: index === side(prefer) ? 1 : 0 }]))
        : index.entries);
    const clock = opts.clock === undefined ? { offset: 0, uncertainty: 0 } : opts.clock;
    const order = opts.auto && !prefer
        ? (id) => decide.changeOrder({ localAt: li.entries.get(id)?.m, remoteAt: ri.entries.get(id)?.m, clock, margin: opts.auto.margin })
        : undefined;
    const plan = reconcile(stamped(li), stamped(ri), base, { localId: li.deviceId, remoteId: ri.deviceId, ...decided, order });

    // Values each side must hand over.
    const needLocal = new Set(plan.toRemote.upsert);
    const needRemote = new Set(plan.toLocal.upsert);
    for (const { id } of plan.merges) {
        needLocal.add(id);
        needRemote.add(id);
    }
    for (const { id, loser } of plan.copies) (loser === 'local' ? needLocal : needRemote).add(id);
    progress('compare', 1, 1);
    const wanted = needLocal.size + needRemote.size;
    progress('transfer', 0, wanted);
    const [localValues, remoteValues] = await Promise.all([
        needLocal.size ? local.entities([...needLocal]) : new Map(),
        needRemote.size ? remote.entities([...needRemote]) : new Map(),
    ]);
    progress('transfer', wanted, wanted);

    const toLocal = new Map();
    const toRemote = new Map();
    const timeOf = (index, id) => index.entries.get(id)?.t;
    // When it really changed, in the receiving side's clock (see opts.clock).
    const changedOf = (index, id) => index.entries.get(id)?.m;
    const inLocalClock = (m) => (clock && Number.isFinite(m) ? Math.round(m - clock.offset) : undefined);
    const inRemoteClock = (m) => (clock && Number.isFinite(m) ? Math.round(m + clock.offset) : undefined);
    const item = (v, t, m) => (m === undefined ? { v, t } : { v, t, m });
    for (const id of plan.toLocal.upsert) {
        if (remoteValues.has(id)) toLocal.set(id, item(remoteValues.get(id), timeOf(ri, id), inLocalClock(changedOf(ri, id))));
    }
    for (const id of plan.toRemote.upsert) {
        if (localValues.has(id)) toRemote.set(id, item(localValues.get(id), timeOf(li, id), inRemoteClock(changedOf(li, id))));
    }
    // Both sides' times, in this device's clock; the later one, or undefined.
    const latest = (...times) => {
        const known = times.filter(Number.isFinite);
        return known.length ? Math.max(...known) : undefined;
    };
    for (const { id, first } of plan.merges) {
        const [a, b] = first === 'local' ? [localValues, remoteValues] : [remoteValues, localValues];
        const v = mergeOrders(a.get(id), b.get(id));
        const t = Math.max(timeOf(li, id) ?? 0, timeOf(ri, id) ?? 0);
        const m = latest(changedOf(li, id), inLocalClock(changedOf(ri, id)));
        toLocal.set(id, item(v, t, m));
        toRemote.set(id, item(v, t, inRemoteClock(m)));
    }
    for (const { id, loser } of plan.copies) {
        const chat = (loser === 'local' ? localValues : remoteValues).get(id);
        if (!chat) continue;
        const copyId = crypto.randomUUID();
        const label = opts.copyLabel ?? '충돌 사본';
        const loserId = side(loser).deviceId;
        const syncConflict = {
            of: id.slice(id.lastIndexOf(':') + 1),
            from: opts.deviceNames?.[loserId] || loserId,
            at: opts.now?.() ?? Date.now(),
        };
        const v = { ...chat, id: copyId, name: `${chat.name ?? ''} (${label})`.trim(), syncConflict };
        const t = timeOf(side(loser), id);
        // The copy holds the loser's version: it last changed when that did.
        const m = loser === 'local' ? changedOf(li, id) : inLocalClock(changedOf(ri, id));
        const entityId = `${id.slice(0, id.lastIndexOf(':'))}:${copyId}`;
        toLocal.set(entityId, item(v, t, m));
        toRemote.set(entityId, item(v, t, inRemoteClock(m)));
    }

    // A character's lastInteraction (left out of its hash) goes along with
    // whatever of that character this pass moves: both sides keep the later.
    const touched = new Set();
    const chaOf = (id) => (id.startsWith('char:') ? id.slice(5) : id.startsWith('chats:') ? id.slice(6)
        : id.startsWith('chat:') ? id.slice(5, id.indexOf(':', 5)) : null);
    for (const id of [...toLocal.keys(), ...toRemote.keys()]) {
        const chaId = chaOf(id);
        if (chaId !== null) touched.add(chaId);
    }
    const lastInteraction = new Map();
    for (const chaId of touched) {
        const times = [li.entries.get(`char:${chaId}`)?.l, ri.entries.get(`char:${chaId}`)?.l].filter(Number.isFinite);
        if (times.length) lastInteraction.set(chaId, Math.max(...times));
    }

    // Each side applies only if the entities being replaced are still what the
    // plan saw. The remote goes first: if it refuses, nothing has been touched.
    const expectation = (index, upserts, removes) => {
        const expect = new Map();
        for (const id of [...upserts.keys(), ...removes]) expect.set(id, index.entries.get(id)?.h ?? null);
        return expect;
    };
    progress('apply', 0, 2);
    const stopIfResting = () => {
        if (!opts.stopped?.()) return;
        const error = new Error('This device is resting.');
        error.code = 'SYNC_PAUSED';
        throw error;
    };
    const notReady = (side) => {
        const error = new Error('Both devices must be on the home or sync screen.');
        error.code = 'SYNC_NOT_READY';
        error.side = side;
        return error;
    };
    stopIfResting();
    if (opts.ready && !opts.ready()) throw notReady('local');
    const remoteResult = await remote.apply({
        expect: expectation(ri, toRemote, plan.toRemote.remove),
        upserts: toRemote,
        removes: plan.toRemote.remove,
        lastInteraction,
        ...(opts.ready ? { requireReady: true } : {}),
    });
    if (remoteResult.refused === 'screen') throw notReady('remote');
    if (!remoteResult.ok) return null;
    progress('apply', 1, 2);
    // What the other side already took stays; the next pass sees it as equal.
    stopIfResting();
    const localResult = await local.apply({
        expect: expectation(li, toLocal, plan.toLocal.remove),
        upserts: toLocal,
        removes: plan.toLocal.remove,
        lastInteraction,
        guard: opts.ready,
    });
    if (localResult.refused === 'screen') throw notReady('local');
    // If this side refuses, the remote already holds what was pushed; the next
    // attempt sees those entities as equal and plans only what is left.
    if (!localResult.ok) return null;
    progress('apply', 2, 2);

    // Only what both sides verifiably hold now becomes the new base.
    const [after, remoteAfter] = await Promise.all([local.index(), remote.index()]);
    const agreed = new Map();
    let diverged = 0;
    const skipped = new Set(plan.skipped);
    for (const [id, entry] of after.entries) {
        if (entry.h === null) continue;
        if (remoteAfter.entries.get(id)?.h === entry.h) agreed.set(id, entry.h);
        else diverged++;
    }
    for (const [id, entry] of remoteAfter.entries) {
        if (entry.h !== null && !after.entries.has(id)) diverged++;
    }
    local.setBase(ri.deviceId, agreed);
    await remote.setBase(li.deviceId, agreed);

    // Names for the history: what was settled which way, in words.
    const names = {};
    for (const conflict of plan.conflicts) {
        const value = (conflict.winner === 'remote' ? remoteValues : localValues).get(conflict.id)
            ?? localValues.get(conflict.id) ?? remoteValues.get(conflict.id);
        const name = value === undefined ? '' : decide.nameOf(conflict.id, value);
        if (name) names[conflict.id] = name;
    }

    return {
        peer: ri.deviceId,
        auto: Boolean(opts.auto),
        names,
        uncertain: plan.conflicts.filter(conflict => conflict.uncertain).length,
        pulled: toLocal.size,
        // Of those, other devices' "what I had open" rows (no reload needed for them).
        rowsPulled: [...toLocal.keys()].filter(id => id.startsWith('device:')).length,
        pushed: toRemote.size,
        removedHere: plan.toLocal.remove.length,
        removedThere: plan.toRemote.remove.length,
        conflicts: plan.conflicts,
        skipped: [...skipped],
        // Entities still different afterwards: skipped groups, or edits made during the pass.
        diverged,
    };
}

function liveHashes(entries) {
    const hashes = new Map();
    for (const [id, entry] of entries) if (entry.h !== null) hashes.set(id, entry.h);
    return hashes;
}

module.exports = { syncOnce, FirstSyncChoiceRequired, FIRST_SYNC_MODES };
