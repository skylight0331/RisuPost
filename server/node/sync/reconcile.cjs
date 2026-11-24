'use strict';
// Three-way reconciliation of two entity indexes against the state the two
// devices last agreed on (the base). Works on content hashes only, so it needs
// no clocks or change logs to tell which side changed an entity:
//
//   same on both sides            nothing to do
//   one side still equals base    the other side changed it; copy that change
//   both differ from base         a real conflict (see below)
//
// Conflicts never discard a chat: the newer version keeps the chat's place and
// the older one is kept as a separate copy. An edit beats a deletion. Order
// lists are merged. Everything else is newest-wins.

/**
 * @typedef {{ h: string|null, t?: number, f?: string|null }} IndexEntry
 *   h: content hash, null once deleted. t: when this device saw it change.
 *   f: (list entities) the field that identifies the list's items.
 *
 * @param {Map<string, IndexEntry>} local
 * @param {Map<string, IndexEntry>} remote
 * @param {Map<string, string>} base  entity id → hash both sides had after the last sync
 * @param {{ localId?: string, remoteId?: string, prefer?: 'local'|'remote',
 *   picks?: Map<string, 'local'|'remote'|'both'> }} [opts]
 *   prefer: the side that wins where both changed, instead of the newer one
 *     (a chat still keeps the other version as a copy).
 *   picks: the user's choice for single entities changed on both sides:
 *     that side wins with no copy kept; 'both' keeps a copy (chats). A pick
 *     of the side that deleted an entity deletes it (not for characters).
 *   order: (id) => 'local'|'remote'|null, the side that changed an entity
 *     later (automatic sync, decide.changeOrder), in place of comparing `t`.
 *     null: cannot tell; the `t` rule decides and the conflict is marked
 *     `uncertain: true`.
 */
function reconcile(local, remote, base, opts = {}) {
    const localWinsTies = String(opts.localId ?? '') <= String(opts.remoteId ?? '');
    const pickOf = (id) => opts.picks?.get(id);
    const hashOf = (index, id) => index.get(id)?.h ?? null;
    const skipped = findShapeMismatches(local, remote);

    const toLocal = { upsert: new Set(), remove: new Set() };
    const toRemote = { upsert: new Set(), remove: new Set() };
    const copies = [];
    const merges = [];
    const conflicts = [];

    const uncertain = new Set();
    const newerSide = (id) => {
        if (opts.prefer) return opts.prefer;
        if (opts.order) {
            const side = opts.order(id);
            if (side === 'local' || side === 'remote') return side;
            uncertain.add(id);
        }
        const lt = local.get(id)?.t ?? 0;
        const rt = remote.get(id)?.t ?? 0;
        if (lt !== rt) return lt > rt ? 'local' : 'remote';
        return localWinsTies ? 'local' : 'remote';
    };
    const send = (winner, id) => (winner === 'local' ? toRemote : toLocal).upsert.add(id);

    const ids = new Set([...local.keys(), ...remote.keys()]);
    for (const id of ids) {
        if (skipped.has(groupOf(id))) continue;
        const l = hashOf(local, id);
        const r = hashOf(remote, id);
        if (l === r) continue;
        const b = base.get(id) ?? null;
        if (l === b) {
            if (r === null) toLocal.remove.add(id);
            else toLocal.upsert.add(id);
        } else if (r === b) {
            if (l === null) toRemote.remove.add(id);
            else toRemote.upsert.add(id);
        } else if (l === null || r === null) {
            const deleter = l === null ? 'local' : 'remote';
            if (pickOf(id) === deleter && !id.startsWith('char:')) {
                (deleter === 'local' ? toRemote : toLocal).remove.add(id);
                conflicts.push({ id, kind: 'delete-picked', winner: deleter });
                continue;
            }
            const winner = l === null ? 'remote' : 'local';
            send(winner, id);
            conflicts.push({ id, kind: 'edit-over-delete', winner });
        } else if (id.startsWith('list:') || id.startsWith('chats:')) {
            merges.push({ id, first: newerSide(id) });
            conflicts.push({ id, kind: 'order-merged' });
        } else {
            const pick = pickOf(id);
            const picked = pick === 'local' || pick === 'remote';
            const winner = picked ? pick : newerSide(id);
            send(winner, id);
            if (picked) {
                conflicts.push({ id, kind: 'picked', winner });
            } else if (id.startsWith('chat:')) {
                copies.push({ id, loser: winner === 'local' ? 'remote' : 'local' });
                conflicts.push({ id, kind: 'chat-copy-kept', winner, ...(uncertain.has(id) ? { uncertain: true } : {}) });
            } else {
                conflicts.push({ id, kind: 'newest-wins', winner, ...(uncertain.has(id) ? { uncertain: true } : {}) });
            }
        }
    }

    keepParentsOfSurvivingChats(local, remote, toLocal, toRemote, conflicts);
    keepChatsOfSurvivingCharacters(local, remote, toLocal, toRemote, conflicts);

    return {
        toLocal: { upsert: [...toLocal.upsert], remove: [...toLocal.remove] },
        toRemote: { upsert: [...toRemote.upsert], remove: [...toRemote.remove] },
        copies,
        merges,
        conflicts,
        skipped: [...skipped],
    };
}

/** Entities that only make sense together: a top-level key, or a character. */
function groupOf(id) {
    if (id.startsWith('root:')) return `key:${id.slice(5)}`;
    if (id.startsWith('list:')) return `key:${id.slice(5)}`;
    if (id.startsWith('item:')) return `key:${id.slice(5, id.indexOf(':', 5))}`;
    if (id.startsWith('char:')) return `cha:${id.slice(5)}`;
    if (id.startsWith('chats:')) return `cha:${id.slice(6)}`;
    if (id.startsWith('chat:')) return `cha:${id.slice(5, id.indexOf(':', 5))}`;
    return `key:${id}`;
}

/**
 * The two sides must split the same data into entities the same way, or a
 * missing entity would be mistaken for a deletion. Groups split differently
 * (which takes damaged data, such as duplicate ids) are left untouched.
 */
function findShapeMismatches(local, remote) {
    const skipped = new Set();
    const present = (index, id) => (index.get(id)?.h ?? null) !== null;
    const check = (a, b) => {
        for (const [id, entry] of a) {
            if (entry?.h == null) continue;
            if (id.startsWith('root:')) {
                const key = id.slice(5);
                if (present(b, `list:${key}`)) skipped.add(key === 'characters' ? 'key:characters' : `key:${key}`);
            } else if (id.startsWith('list:')) {
                const other = b.get(id);
                if (other?.h != null && entry.f && other.f && entry.f !== other.f) skipped.add(`key:${id.slice(5)}`);
            } else if (id.startsWith('char:')) {
                const chaId = id.slice(5);
                if (present(b, id) && present(a, `chats:${chaId}`) !== present(b, `chats:${chaId}`)) {
                    skipped.add(`cha:${chaId}`);
                }
            }
        }
    };
    check(local, remote);
    check(remote, local);
    if (skipped.has('key:characters')) {
        for (const index of [local, remote]) {
            for (const id of index.keys()) {
                const group = groupOf(id);
                if (group.startsWith('cha:')) skipped.add(group);
            }
        }
    }
    return skipped;
}

/**
 * A chat that survives (edited on one device) while its character was deleted
 * on the other would have nowhere to live. Keep the character, and the chats
 * the deletion would have taken with it.
 */
function keepParentsOfSurvivingChats(local, remote, toLocal, toRemote, conflicts) {
    const present = (index, id) => (index.get(id)?.h ?? null) !== null;
    const sides = [
        { own: local, other: remote, removals: toLocal.remove, restore: toRemote.upsert, name: 'local' },
        { own: remote, other: local, removals: toRemote.remove, restore: toLocal.upsert, name: 'remote' },
    ];
    for (const { own, other, removals, restore, name } of sides) {
        // Characters this side still has but is about to lose to the other side's deletion.
        const doomed = [...removals].filter(id => id.startsWith('char:')).map(id => id.slice(5));
        for (const chaId of doomed) {
            const prefix = `chat:${chaId}:`;
            const survivor = [...restore].some(id => id.startsWith(prefix));
            if (!survivor) continue;
            for (const id of own.keys()) {
                if (groupOf(id) !== `cha:${chaId}` || !present(own, id)) continue;
                removals.delete(id);
                if (!present(other, id)) restore.add(id);
            }
            conflicts.push({ id: `char:${chaId}`, kind: 'edit-over-delete', winner: name });
        }
    }
}

/**
 * A character changed on one device (edited, or deactivated) while the other
 * deleted it survives; its chats, unchanged on the surviving side, would
 * otherwise still follow the deletion. Keep them with it.
 */
function keepChatsOfSurvivingCharacters(local, remote, toLocal, toRemote, conflicts) {
    const present = (index, id) => (index.get(id)?.h ?? null) !== null;
    const sides = {
        local: { own: local, other: remote, removals: toLocal.remove, restore: toRemote.upsert },
        remote: { own: remote, other: local, removals: toRemote.remove, restore: toLocal.upsert },
    };
    for (const { id, kind, winner } of [...conflicts]) {
        if (kind !== 'edit-over-delete' || !id.startsWith('char:')) continue;
        const { own, other, removals, restore } = sides[winner];
        const group = `cha:${id.slice(5)}`;
        for (const member of own.keys()) {
            if (groupOf(member) !== group || !present(own, member)) continue;
            removals.delete(member);
            if (!present(other, member)) restore.add(member);
        }
    }
}

/**
 * Merged order for a list both sides reordered or extended: the newer side's
 * order, then whatever only the older side lists. Keys of items that no longer
 * exist are harmless; composing skips them.
 */
function mergeOrders(first, second) {
    const order = [];
    const seen = new Set();
    for (const key of [...(first?.order ?? []), ...(second?.order ?? [])]) {
        if (!seen.has(key)) {
            seen.add(key);
            order.push(key);
        }
    }
    return { field: first?.field ?? second?.field ?? null, order };
}

module.exports = { reconcile, mergeOrders, groupOf, findShapeMismatches };
