'use strict';
// "Ask every time": before a pass changes either device's data, the user is
// shown what differs and picks how to combine it. This module holds the
// rules; session.cjs runs them, server-sync.cjs keeps the questions and the
// answers and carries them between the two devices.
//
// Each entity that differs between the two devices is classified against the
// base (what both last agreed on): changed only here, only there, or on both.
// The question summarizes those by kind and lists the "both" ones so the user
// can pick a side per item. The answer names the question's signature: if
// the data moved on meanwhile, the signature no longer matches and the user
// is asked again instead of having an answer applied to data they never saw.

const crypto = require('crypto');
const { groupOf } = require('./reconcile.cjs');

/**
 * merge-local    combine; where both changed, this device's version wins
 * merge-remote   combine; where both changed, the other device's version wins
 * take-remote    make this device equal to the other (this device's changes are discarded)
 * take-local     make the other device equal to this one (its changes are discarded)
 * merge-recent   combine; where both changed, the device used more recently
 *                wins. Turned into merge-local or merge-remote when answered
 *                (resolveRecent); never applied as such.
 * later          do nothing now (not a decision; the question stays)
 */
const CHOICES = ['merge-local', 'merge-remote', 'merge-recent', 'take-remote', 'take-local', 'later'];
// Last uses closer than this (after correcting for the clock difference and
// its uncertainty) do not tell which device was used more recently.
const RECENT_MARGIN_MS = 2 * 60 * 1000;
// Changes to one entity closer than this (after the same correction) do not
// tell which device changed it later (changeOrder).
const CHANGE_MARGIN_MS = 5 * 1000;
const PICKS = ['local', 'remote', 'both'];
// At most this many items of the "changed on both" list carry names and
// details; the counts always cover everything.
const MAX_LISTED = 100;

// Kind of a keyed top-level array item, by array key (entities.cjs KEYED_ARRAYS).
const ITEM_KINDS = {
    modules: 'module',
    botPresets: 'preset',
    modelPresets: 'preset',
    personas: 'persona',
    plugins: 'plugin',
    hypaV3Presets: 'memoryPreset',
    setupBundles: 'setupBundle',
};

/** What an entity is, in words the screen can translate. */
function kindOf(id) {
    if (id.startsWith('chat:')) return 'chat';
    if (id.startsWith('char:')) return 'character';
    if (id.startsWith('chats:') || id.startsWith('list:')) return 'order';
    if (id.startsWith('item:')) return ITEM_KINDS[id.slice(5, id.indexOf(':', 5))] ?? 'other';
    if (id.startsWith('plugin:')) return 'pluginData';
    if (id.startsWith('root:')) return 'setting';
    return 'other';
}

/**
 * Rows of other devices' "what I had open" (device:<id>) change on their own
 * all the time and never conflict. They never cause a question; they travel
 * with the next answered pass.
 */
const isQuiet = (id) => id.startsWith('device:');

/**
 * @param {Map<string, {h: string|null, t?: number}>} local
 * @param {Map<string, {h: string|null, t?: number}>} remote
 * @param {Map<string, string>} base
 * @param {Iterable<string>} [skipped]  groups reconcile leaves alone (see reconcile.cjs)
 * @returns {{ items: {id: string, side: 'local'|'remote'|'both', l: string|null, r: string|null}[], quiet: string[], signature: string }}
 */
function classify(local, remote, base, skipped = []) {
    const skip = new Set(skipped);
    const items = [];
    const quiet = [];
    for (const id of new Set([...local.keys(), ...remote.keys()])) {
        if (skip.has(groupOf(id))) continue;
        const l = local.get(id)?.h ?? null;
        const r = remote.get(id)?.h ?? null;
        if (l === r) continue;
        if (isQuiet(id)) {
            quiet.push(id);
            continue;
        }
        const b = base.get(id) ?? null;
        items.push({ id, side: l === b ? 'remote' : r === b ? 'local' : 'both', l, r });
    }
    items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const signature = crypto.createHash('sha256')
        .update(JSON.stringify(items.map(({ id, l, r }) => [id, l, r])))
        .digest('base64url');
    return { items, quiet, signature };
}

/** Counts per side and kind. Order lists only count when nothing else on that side changed. */
function countKinds(items) {
    const kinds = { local: {}, remote: {}, both: {} };
    const counts = { local: 0, remote: 0, both: 0 };
    for (const side of ['local', 'remote', 'both']) {
        const own = items.filter(item => item.side === side);
        const real = own.filter(item => kindOf(item.id) !== 'order');
        for (const item of real.length > 0 ? real : own) {
            const kind = kindOf(item.id);
            kinds[side][kind] = (kinds[side][kind] ?? 0) + 1;
            counts[side]++;
        }
    }
    return { kinds, counts };
}

const text = (value, max = 80) => {
    if (typeof value !== 'string') return '';
    const flat = value.replace(/\s+/g, ' ').trim();
    return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

function nameOf(id, value, values) {
    if (id.startsWith('chat:')) return text(value?.name, 60);
    if (id.startsWith('char:')) return text(value?.body?.name, 60);
    if (id.startsWith('item:')) return text(value?.name ?? value?.title, 60) || id.slice(id.indexOf(':', 5) + 1);
    if (id.startsWith('plugin:')) return id.slice(7);
    if (id.startsWith('root:')) return id.slice(5);
    return id;
}

function sideDetail(id, entry, value) {
    const detail = { at: entry?.t ?? null, deleted: (entry?.h ?? null) === null };
    if (id.startsWith('chat:') && value && Array.isArray(value.message)) {
        detail.messages = value.message.length;
        detail.last = text(value.message.at(-1)?.data);
    }
    return detail;
}

/**
 * The question for one difference, from this (`local`) device's side.
 * Reads entity values only to name things; changes nothing.
 */
async function buildQuestion(diff, li, ri, local, remote) {
    const { kinds, counts } = countKinds(diff.items);
    const both = diff.items.filter(item => item.side === 'both' && kindOf(item.id) !== 'order');
    const listed = both.slice(0, MAX_LISTED);
    const parents = (item) => (item.id.startsWith('chat:') ? [`char:${item.id.split(':')[1]}`] : []);
    const want = (key) => [...new Set(listed.flatMap(item => (item[key] !== null ? [item.id, ...parents(item)] : parents(item))))];
    const [localValues, remoteValues] = await Promise.all([
        listed.length ? local.entities(want('l')) : new Map(),
        listed.length ? remote.entities(want('r')) : new Map(),
    ]);
    const conflicts = listed.map((item) => {
        const lv = localValues.get(item.id);
        const rv = remoteValues.get(item.id);
        const kind = kindOf(item.id);
        const deletedOnOneSide = item.l === null || item.r === null;
        // A deleted character keeps its edited side: its chats hang off it.
        const choices = deletedOnOneSide && kind === 'character' ? []
            : kind === 'chat' && !deletedOnOneSide ? ['local', 'remote', 'both']
            : ['local', 'remote'];
        const entry = {
            id: item.id,
            kind,
            name: nameOf(item.id, lv ?? rv, null) || nameOf(item.id, rv, null),
            local: sideDetail(item.id, li.entries.get(item.id), lv),
            remote: sideDetail(item.id, ri.entries.get(item.id), rv),
            choices,
        };
        if (kind === 'chat') {
            const parent = `char:${item.id.split(':')[1]}`;
            entry.parent = nameOf(parent, localValues.get(parent) ?? remoteValues.get(parent), null);
        }
        return entry;
    });
    return {
        signature: diff.signature,
        counts,
        kinds,
        // How many changes each "make equal" choice throws away.
        discard: { local: counts.local + counts.both, remote: counts.remote + counts.both },
        conflicts,
        conflictsTotal: both.length,
    };
}

/**
 * Which device was used more recently, in this device's clock.
 * @param {{ localAt: number|null, remoteAt: number|null, clock: { offset: number, uncertainty: number }|null, margin?: number }} input
 *   remoteAt is in the other device's clock; clock.offset = other clock − this clock.
 * @returns {{ local: number|null, remote: number|null, offset: number, winner: 'local'|'remote'|null, reason: 'missing'|'close'|null }}
 */
function recentOf({ localAt, remoteAt, clock, margin = RECENT_MARGIN_MS }) {
    const offset = clock?.offset ?? 0;
    const local = Number.isFinite(localAt) ? localAt : null;
    const remote = Number.isFinite(remoteAt) && clock ? remoteAt - offset : null;
    if (local === null || remote === null) return { local, remote, offset, winner: null, reason: 'missing' };
    if (Math.abs(local - remote) < margin + (clock.uncertainty ?? 0)) return { local, remote, offset, winner: null, reason: 'close' };
    return { local, remote, offset, winner: local > remote ? 'local' : 'remote', reason: null };
}

/**
 * "Automatic" (both devices on the home or sync screen): of an entity both
 * devices changed, the side that changed it later, by each side's `m` (when
 * it really changed there; the other side's in its own clock, clock.offset =
 * other clock − this clock). null when that cannot be told: a time is
 * missing (data from before 0.6.0), or the two are closer than `margin`
 * plus the clock's uncertainty.
 * @returns {'local'|'remote'|null}
 */
function changeOrder({ localAt, remoteAt, clock, margin = CHANGE_MARGIN_MS }) {
    if (!clock || !Number.isFinite(localAt) || !Number.isFinite(remoteAt) || !Number.isFinite(clock.offset)) return null;
    const remote = remoteAt - clock.offset;
    if (Math.abs(localAt - remote) < margin + (clock.uncertainty ?? 0)) return null;
    return localAt > remote ? 'local' : 'remote';
}

/**
 * An answer of "recently used first" becomes "this device first" or "the
 * other first", by the question the user saw. Refused when that question
 * could not tell (RECENT_UNCERTAIN), or names another device than the one
 * the screen showed (RECENT_CHANGED). Other answers pass unchanged.
 */
function resolveRecent(raw, question) {
    if (raw?.choice !== 'merge-recent') return raw;
    const winner = question?.recent?.winner ?? null;
    const refuse = (code) => { const error = new Error('It is not certain which device was used more recently.'); error.code = code; throw error; };
    if (!winner) refuse('RECENT_UNCERTAIN');
    if (raw.recentWinner !== undefined && raw.recentWinner !== winner) refuse('RECENT_CHANGED');
    return { ...raw, choice: winner === 'local' ? 'merge-local' : 'merge-remote', via: 'merge-recent' };
}

const swapSide = (side) => (side === 'local' ? 'remote' : side === 'remote' ? 'local' : side);
const SWAPPED_CHOICES = { 'merge-local': 'merge-remote', 'merge-remote': 'merge-local', 'merge-recent': 'merge-recent', 'take-remote': 'take-local', 'take-local': 'take-remote', later: 'later' };

/** The same "which was used more recently", from the other device (its clock, its sides). */
function flipRecent(recent) {
    if (!recent) return recent ?? null;
    const shift = (at) => (at === null || at === undefined ? null : at + recent.offset);
    return { local: shift(recent.remote), remote: shift(recent.local), offset: -recent.offset, winner: swapSide(recent.winner) ?? null, reason: recent.reason };
}

/** The same question as the other device sees it ("here" and "there" swapped). */
function flipQuestion(question) {
    if (!question) return null;
    return {
        ...question,
        counts: { local: question.counts.remote, remote: question.counts.local, both: question.counts.both },
        kinds: { local: question.kinds.remote, remote: question.kinds.local, both: question.kinds.both },
        discard: { local: question.discard.remote, remote: question.discard.local },
        conflicts: question.conflicts.map(conflict => ({ ...conflict, local: conflict.remote, remote: conflict.local })),
        ...('recent' in question ? { recent: flipRecent(question.recent) } : {}),
    };
}

/** An answer given on the other device, turned to this device's side. */
function flipDecision(decision) {
    if (!decision) return null;
    const picks = {};
    for (const [id, pick] of Object.entries(decision.picks ?? {})) picks[id] = swapSide(pick);
    return { ...decision, choice: SWAPPED_CHOICES[decision.choice], picks };
}

/** Only known choices and picks; picks only for items that may be picked that way. */
function sanitizeDecision(raw, question) {
    if (!raw || !CHOICES.includes(raw.choice) || typeof raw.signature !== 'string') return null;
    const picks = {};
    if (raw.choice === 'merge-local' || raw.choice === 'merge-remote') {
        const allowed = new Map((question?.conflicts ?? []).map(conflict => [conflict.id, conflict.choices]));
        for (const [id, pick] of Object.entries(raw.picks ?? {})) {
            if (PICKS.includes(pick) && allowed.get(id)?.includes(pick)) picks[id] = pick;
        }
    }
    const decision = { signature: raw.signature, choice: raw.choice, picks, at: Number.isFinite(raw.at) ? raw.at : Date.now() };
    // Kept so the history shows the user chose "recently used first".
    if (raw.via === 'merge-recent' && (raw.choice === 'merge-local' || raw.choice === 'merge-remote')) decision.via = raw.via;
    return decision;
}

/**
 * The base that turns "make this side equal to the other" into an ordinary
 * merge: everything on the side being replaced reads as unchanged, so every
 * difference flows from the other side. Device rows keep their real base.
 */
function adoptBase(replacedEntries, base) {
    const adopted = new Map();
    for (const [id, entry] of replacedEntries) if (entry.h !== null && !isQuiet(id)) adopted.set(id, entry.h);
    for (const [id, hash] of base) if (isQuiet(id)) adopted.set(id, hash);
    return adopted;
}

module.exports = {
    CHOICES, RECENT_MARGIN_MS, CHANGE_MARGIN_MS, recentOf, changeOrder, nameOf, resolveRecent, flipRecent, kindOf, classify, buildQuestion, flipQuestion, flipDecision, sanitizeDecision, adoptBase, isQuiet,
};
