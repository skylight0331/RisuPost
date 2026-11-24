'use strict';
// Generates crates/server/src/sync/tests/fixtures.json from the Node sync
// modules (server/node/sync/*.cjs), the reference the Rust port must match
// bit for bit:
//   hash      hashValue of many values (carried as msgpackr bytes so
//             Uint8Array / undefined / Date / -0 / NaN survive)
//   db        decompose(db) ids + hashes in Map order, compose(decompose(db))
//             as msgpackr bytes (key order included), revOf
//   reconcile random three-way inputs → reconcile() plan, classify(), mergeOrders
//   decide    flipQuestion / flipDecision / sanitizeDecision / adoptBase / text names
//   recent    recentOf / resolveRecent / flipRecent ("recently used device first")
//   local     createMemoryLocalData readFullDb / replaceFullDb outcomes
//   pass      whole syncOnce runs between in-memory devices (reports, questions, final dbs)
//
//   node server/rust/conformance/gen-sync-fixtures.cjs [--seed N]

const path = require('path');
const fs = require('fs');
const REPO = path.resolve(__dirname, '../../..');
const S = (m) => require(path.join(REPO, 'server/node/sync', m));
const { decompose, compose, hashValue, entityHash } = S('entities.cjs');
const { reconcile, mergeOrders, findShapeMismatches } = S('reconcile.cjs');
const decide = S('decide.cjs');
const { SyncStore, createMemoryHost, revOf } = S('store.cjs');
const { syncOnce } = S('session.cjs');
const { createMemoryLocalData } = S('local-data.cjs');
const { Packr } = require(require.resolve('msgpackr', { paths: [path.join(REPO, 'server/node')] }));
const packr = new Packr({ useRecords: false });
const mp = (v) => Buffer.from(packr.pack(v)).toString('base64');

let seed = Number(process.argv[process.argv.indexOf('--seed') + 1]) || 424242;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (n) => Math.floor(rnd() * n);

// ── hash samples ──
const STR = ['', 'a', 'B', 'abc', '한글 텍스트', '캐릭터', '😀 emoji 𝄞', ' private', '�', 'line\nbreak\t"q"\\', '\u0001\u001f\u007f', 'x'.repeat(300), '0', '10', '2', '01', '-1', '1.5', '__proto_', 'key with space', 'Z', 'z', 'é', 'é', '$syncRef'];
const NUM = [0, -0, 1, -1, 31, 127, 128, 255, 256, 65535, 65536, 2147483647, 2147483648, -2147483648, -2147483649, 4294967295, 4294967296, 1.5, 0.1, 0.2 + 0.1, -2.75, 1e21, 1e-7, 1e-6, 123456789.125, 2 ** 53, -(2 ** 53), 2 ** 53 + 2, 1e300, 5e-324, 3.14159, NaN, Infinity, -Infinity, 100, 1e20, 123e-20];
function genValue(depth) {
    const r = rnd();
    if (depth > 4 || r < 0.35) {
        const t = rnd();
        if (t < 0.3) return pick(STR);
        if (t < 0.6) return pick(NUM);
        if (t < 0.7) return rnd() < 0.5;
        if (t < 0.8) return null;
        if (t < 0.85) return undefined;
        if (t < 0.9) return new Uint8Array(Array.from({ length: int(20) }, () => int(256)));
        if (t < 0.93) return new Date(int(2e12));
        return int(1e6) - 5e5;
    }
    if (r < 0.6) return Array.from({ length: int(6) }, () => genValue(depth + 1));
    const o = {};
    const n = int(7);
    for (let i = 0; i < n; i++) o[rnd() < 0.25 ? String(int(30)) : pick(STR) + (rnd() < 0.5 ? i : '')] = genValue(depth + 1);
    return o;
}
const hashSamples = [];
const fixedValues = [null, true, false, ...NUM, ...STR, [], {}, [[]], [{}], { a: undefined }, { a: 1, b: undefined }, [undefined, null],
    { b: 1, a: 2, 10: 3, 2: 4, Z: 5, z: 6, é: 7, '😀': 8, '': 9 },
    new Uint8Array([1, 2, 3, 250]), new Uint8Array(0), new Date(0), new Date(1700000000123), [new Date(-1)],
    { big: 'x'.repeat(100000) }, Array.from({ length: 1000 }, (_, i) => ({ role: i % 2 ? 'char' : 'user', data: `메시지 ${i}`, chatId: `m${i}`, time: 1700000000000 + i }))];
for (const v of fixedValues) hashSamples.push(v);
for (let i = 0; i < 450; i++) hashSamples.push(genValue(0));

// ── database samples ──
const name = () => pick(['Alice', '앨리스', 'Bob', '😀', '', 'x:y', 'Carol']);
const id = (p) => `${p}${int(5)}${rnd() < 0.05 ? ':bad' : ''}`;
function genChat(i) {
    const c = { id: rnd() < 0.08 ? undefined : (rnd() < 0.04 ? '' : `ch${i}-${int(3)}`), name: `Chat ${i}`, message: Array.from({ length: int(5) }, (_, k) => ({ role: k % 2 ? 'char' : 'user', data: pick(STR), ...(rnd() < 0.3 ? { chatId: `m${k}` } : {}) })), note: '', localLore: [] };
    if (rnd() < 0.2) c.folderId = null;
    if (rnd() < 0.1) c.extra = genValue(2);
    return c;
}
function genCharacter(i) {
    const c = { chaId: rnd() < 0.05 ? undefined : (rnd() < 0.03 ? 7 : `cha${i}${rnd() < 0.03 ? ':x' : ''}`), name: name(), desc: pick(STR), chatPage: pick([0, 1, 2, -1, 1.5, '0', undefined, 99]) };
    if (rnd() < 0.85) c.chats = Array.from({ length: int(4) }, (_, k) => genChat(k));
    else c.chats = pick([undefined, null, 'oops', {}]);
    if (rnd() < 0.3) c.emotionImages = [['joy', 'assets/a.png']];
    if (rnd() < 0.2) c.trashTime = 5;
    return c;
}
function genItem(fields) {
    const o = { name: name() };
    if (rnd() < 0.7) o.id = id('i');
    if (rnd() < 0.3) o.title = pick(STR);
    if (fields && rnd() < 0.1) delete o.name;
    if (rnd() < 0.2) o.data = genValue(2);
    return rnd() < 0.03 ? pick([null, 'str', 3]) : o;
}
function genDb() {
    const db = {};
    const keys = ['temperature', 'formatingOrder', 'characters', 'botPresets', 'botPresetsId', 'modules', 'personas', 'selectedPersona', 'plugins', 'modelPresets', 'hypaV3Presets', 'setupBundles', 'setupBundleActiveId', '$pluginStorage', 'risuPostDevices', '123', 'language', 'zoomsize', 'customKey', 'undefinedKey'];
    for (const k of keys.sort(() => rnd() - 0.5)) {
        if (rnd() < 0.3) continue;
        switch (k) {
            case 'characters': db[k] = rnd() < 0.05 ? 'broken' : Array.from({ length: int(5) }, (_, i) => genCharacter(rnd() < 0.08 ? 0 : i)); break;
            case 'botPresets': case 'modules': case 'personas': case 'plugins': case 'modelPresets': case 'hypaV3Presets': case 'setupBundles':
                db[k] = rnd() < 0.05 ? { not: 'array' } : Array.from({ length: int(4) }, () => genItem(true)); break;
            case 'botPresetsId': case 'selectedPersona': db[k] = pick([0, 1, 2, 5, -1, 1.5, '1', null]); break;
            case '$pluginStorage': db[k] = rnd() < 0.1 ? 'x' : { a: genValue(2), 'with:colon': 'v', __proto_: 1, 3: 'three', u: undefined }; break;
            case 'risuPostDevices': db[k] = { A: { chaId: 'a', at: 1 }, B: undefined, '7': { at: 2 } }; break;
            case 'undefinedKey': db[k] = undefined; break;
            default: db[k] = genValue(2);
        }
    }
    return db;
}
const dbSamples = [];
const fixedDbs = [
    {}, { characters: [] }, { botPresets: [] }, { botPresets: [{ name: 'Same' }, { name: 'Same' }] },
    { temperature: 80, formatingOrder: ['main', 'chats'], botPresetsId: 1, botPresets: [{ name: 'Default', temp: 1 }, { name: 'Creative', temp: 2 }], modules: [{ id: 'm1', name: 'Module one' }],
        characters: [{ chaId: 'alice', name: 'Alice', desc: 'first', chatPage: 1, chats: [{ id: 'a1', name: 'Chat 1', message: [{ role: 'user', data: 'hi' }] }, { id: 'a2', name: 'Chat 2', message: [] }] },
            { chaId: 'bob', name: 'Bob', desc: 'second', chatPage: 0, chats: [{ id: 'b1', name: 'Chat 1', message: [{ role: 'char', data: 'yo' }] }] }] },
    { characters: [{ chaId: '캐릭터', name: '한글', chats: [{ id: '대화', message: [{ data: '안녕하세요 '.repeat(2000) }] }] }] },
    { setupBundles: [{ id: 'b1', name: 'A' }, { id: 'b2', name: 'B' }], setupBundleActiveId: 'b1' },
    { characters: [{ chaId: 'big', chats: [{ id: 'c', message: Array.from({ length: 5000 }, (_, i) => ({ role: i % 2 ? 'char' : 'user', data: `${i} 번째 메시지 😀`, time: 1700000000000 + i })) }] }] },
];
// 0.6.0: lastInteraction is left out of a character's hash (also inline chats, odd values).
fixedDbs.push(
    { characters: [{ chaId: 'li', name: 'L', lastInteraction: 1700000000000, chatPage: 0, chats: [{ id: 'c', message: [] }] }, { chaId: 'li2', name: 'L', chatPage: 0, chats: [{ id: 'c', message: [] }] }] },
    { characters: [{ chaId: 'inl', name: 'I', lastInteraction: 'yesterday', chats: 'oops' }, { chaId: 'nul', lastInteraction: null, chats: [] }] },
);
for (const db of fixedDbs) dbSamples.push(db);
for (let i = 0; i < 150; i++) dbSamples.push(genDb());
const dbOut = [];
for (const db of dbSamples) {
    const e = decompose(db);
    let composed = null;
    let error = null;
    try { composed = mp(compose(e)); } catch (err) { error = String(err.message); }
    const entries = new Map([...e].map(([id, v]) => [id, { h: entityHash(id, v) }]));
    dbOut.push({ db: mp(db), entities: [...e].map(([id, v]) => [id, entityHash(id, v)]), compose: composed, composeError: error, rev: revOf(entries) });
}

// ── reconcile / classify ──
const IDS = ['root:temperature', 'root:characters', 'list:characters', 'char:a', 'chats:a', 'chat:a:1', 'chat:a:2', 'char:b', 'chats:b', 'chat:b:1',
    'list:modules', 'item:modules:m1', 'item:modules:m2', 'root:modules', 'plugin:p', 'device:D1', 'device:D2', 'chat:c:1', 'char:c', 'list:botPresets', 'root:botPresetsId', 'item:hypaV3Presets:h'];
const H = ['h1', 'h2', 'h3', null];
function genIndex() {
    const m = new Map();
    for (const i of IDS) {
        if (rnd() < 0.35) continue;
        const entry = { h: pick(H), t: int(4) };
        if (i.startsWith('list:') || i.startsWith('chats:')) entry.f = pick(['id', 'name', null, 'chaId']);
        m.set(i, entry);
    }
    return new Map([...m].sort(() => rnd() - 0.5));
}
const reconcileCases = [];
for (let i = 0; i < 300; i++) {
    const local = genIndex();
    const remote = genIndex();
    const base = new Map();
    for (const x of IDS) if (rnd() < 0.6) base.set(x, pick(['h1', 'h2', 'h3']));
    const opts = { localId: pick(['A', 'B', '']), remoteId: pick(['A', 'B', 'C']) };
    if (rnd() < 0.3) opts.prefer = pick(['local', 'remote']);
    if (rnd() < 0.4) opts.picks = new Map(IDS.filter(() => rnd() < 0.2).map(x => [x, pick(['local', 'remote', 'both'])]));
    const plan = reconcile(local, remote, base, opts);
    const skipped = findShapeMismatches(local, remote);
    const diff = decide.classify(local, remote, base, skipped);
    const obj = (m) => [...m].map(([k, v]) => [k, v]);
    reconcileCases.push({
        local: obj(local), remote: obj(remote), base: obj(base),
        opts: { ...opts, picks: opts.picks ? obj(opts.picks) : undefined },
        plan, classify: diff,
        adoptLocal: obj(decide.adoptBase(local, base)),
    });
}
const mergeCases = [];
for (let i = 0; i < 60; i++) {
    const order = () => (rnd() < 0.1 ? undefined : { field: pick(['id', null, undefined]), order: Array.from({ length: int(5) }, () => pick(['a', 'b', 'c', 'd', 1, null])) });
    const a = order();
    const b = order();
    mergeCases.push({ a: mp(a ?? null), aUndef: a === undefined, b: mp(b ?? null), bUndef: b === undefined, out: mp(mergeOrders(a, b)) });
}

// ── decide helpers ──
const decideCases = [];
for (let i = 0; i < 80; i++) {
    const q = {
        signature: `s${i}`, counts: { local: int(3), remote: int(3), both: int(3) }, kinds: { local: { chat: 1 }, remote: {}, both: { setting: 2 } },
        discard: { local: int(5), remote: int(5) }, conflicts: [{ id: 'chat:x:1', kind: 'chat', name: 'n', local: { at: 1, deleted: false }, remote: { at: 2, deleted: true }, choices: ['local', 'remote', 'both'] }, { id: 'root:t', choices: ['local', 'remote'] }],
        conflictsTotal: 2, ...(rnd() < 0.5 ? { peerName: 'p', createdAt: 5 } : {}),
    };
    const raw = { signature: rnd() < 0.9 ? `s${i}` : 5, choice: pick([...decide.CHOICES, 'everything', undefined]), picks: { 'chat:x:1': pick(['both', 'local', 'x']), 'root:t': pick(['both', 'remote']), 'root:u': 'local' }, at: pick([5, NaN, 'x', undefined, 1e12]) };
    const s = decide.sanitizeDecision(raw, q);
    if (s && !Number.isFinite(raw.at)) s.at = null;
    decideCases.push({ question: q, flipped: decide.flipQuestion(q), raw: { ...raw, at: Number.isFinite(raw.at) ? raw.at : null }, sanitized: s, flippedDecision: s ? decide.flipDecision(s) : null });
}
// ── "recently used first": recentOf / resolveRecent / flipRecent, and the
// question/answer helpers with `recent` and `via` (own generator, so the
// cases above and below keep their random draws) ──
const recentCases = [];
{
    let seed = 4242;
    const r = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const p = (a) => a[Math.floor(r() * a.length)];
    for (let i = 0; i < 160; i++) {
        const localAt = p([null, 1.7e12 + Math.floor(r() * 1e6), 1.7e12 + Math.floor(r() * 1e6), 0, 5]);
        const remoteAt = p([null, 1.7e12 + Math.floor(r() * 1e6), 1.7e12 + Math.floor(r() * 1e6), 1.7e12, 7]);
        const clock = p([null, { offset: Math.floor(r() * 4e5) - 2e5 + 0.5, uncertainty: Math.floor(r() * 2000) / 2 }, { offset: Math.floor(r() * 4e5) - 2e5, uncertainty: 3 }, { offset: 0, uncertainty: 0 }]);
        const margin = p([decide.RECENT_MARGIN_MS, 3000, 0]);
        const recent = decide.recentOf({ localAt, remoteAt, clock, margin });
        const q = {
            signature: `r${i}`, counts: { local: 1, remote: 1, both: 1 }, kinds: { local: {}, remote: {}, both: { setting: 1 } }, discard: { local: 2, remote: 2 },
            conflicts: [{ id: 'root:t', choices: ['local', 'remote'] }, { id: 'chat:x:1', choices: ['local', 'remote', 'both'] }], conflictsTotal: 2,
            ...(r() < 0.9 ? { recent } : {}), ...(r() < 0.5 ? { peerName: 'p', createdAt: 5 } : {}),
        };
        const raw = {
            signature: `r${i}`, choice: p(['merge-recent', 'merge-recent', 'merge-recent', 'merge-local', 'take-local', 'later']),
            picks: { 'root:t': p(['local', 'remote', 'both']), 'chat:x:1': 'both' }, at: 5,
            ...(r() < 0.5 ? { recentWinner: p(['local', 'remote', null]) } : {}), ...(r() < 0.3 ? { via: p(['merge-recent', 'x']) } : {}),
        };
        let resolved = null;
        let refused = null;
        try { resolved = decide.resolveRecent(raw, q); } catch (e) { refused = e.code; }
        const sanitized = resolved ? decide.sanitizeDecision(resolved, q) : null;
        recentCases.push({
            input: { localAt, remoteAt, clock, margin }, recent, flippedRecent: decide.flipRecent(recent),
            question: q, flipped: decide.flipQuestion(q), raw, refused, resolved, sanitized, flippedDecision: sanitized ? decide.flipDecision(sanitized) : null,
        });
    }
}
// ── 0.6.0 automatic sync: changeOrder, and reconcile deciding by it (own
// generator, so the cases above keep their random draws) ──
const autoCases = [];
const orderCases = [];
{
    let seed = 6060;
    const r = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const p = (a) => a[Math.floor(r() * a.length)];
    const clockOf = () => p([null, { offset: 0, uncertainty: 0 }, { offset: Math.floor(r() * 2e5) - 1e5 + 0.5, uncertainty: Math.floor(r() * 4000) / 2 }, { offset: 50000, uncertainty: 3 }]);
    for (let i = 0; i < 200; i++) {
        const localAt = p([undefined, null, NaN, 1.7e12 + Math.floor(r() * 1e5), 1.7e12 + Math.floor(r() * 1e5), 5]);
        const remoteAt = p([undefined, 1.7e12 + Math.floor(r() * 1e5), 1.7e12 + Math.floor(r() * 1e5), 1.7e12, Infinity]);
        const clock = clockOf();
        const margin = p([decide.CHANGE_MARGIN_MS, 0, 30000]);
        orderCases.push({ input: { localAt: Number.isFinite(localAt) ? localAt : null, remoteAt: Number.isFinite(remoteAt) ? remoteAt : null, clock, margin }, out: decide.changeOrder({ localAt, remoteAt, clock, margin }) });
    }
    const genDated = () => {
        const m = new Map();
        for (const x of IDS) {
            if (r() < 0.35) continue;
            const entry = { h: p(H), t: Math.floor(r() * 4) };
            if (x.startsWith('list:') || x.startsWith('chats:')) entry.f = p(['id', 'name', null, 'chaId']);
            if (r() < 0.8) entry.m = 1.7e12 + Math.floor(r() * 4) * 3000;
            m.set(x, entry);
        }
        return new Map([...m].sort(() => r() - 0.5));
    };
    for (let i = 0; i < 200; i++) {
        const local = genDated();
        const remote = genDated();
        const base = new Map();
        for (const x of IDS) if (r() < 0.6) base.set(x, p(['h1', 'h2', 'h3']));
        const clock = clockOf();
        const margin = p([decide.CHANGE_MARGIN_MS, 0, 2000]);
        const opts = { localId: p(['A', 'B']), remoteId: p(['A', 'B', 'C']) };
        const order = (x) => decide.changeOrder({ localAt: local.get(x)?.m, remoteAt: remote.get(x)?.m, clock, margin });
        const plan = reconcile(local, remote, base, { ...opts, order });
        const obj = (mm) => [...mm].map(([k, v]) => [k, v]);
        autoCases.push({ local: obj(local), remote: obj(remote), base: obj(base), opts, clock, margin, plan });
    }
}
const kindIds = [...IDS, 'item:personas:x', 'item:plugins:y', 'item:setupBundles:z', 'item:other:q', 'item:nocolon', 'weird', 'chats:z', 'plugin:', 'root:'];
const kinds = kindIds.map(x => [x, decide.kindOf(x)]);

// ── local data ──
const localCases = [];
for (let i = 0; i < 40; i++) {
    const host = createMemoryHost({ deviceId: 'L', db: genDb(), now: () => 1000 });
    const data = createMemoryLocalData(host, { now: () => 5000 });
    const db = host.db;
    if (!Array.isArray(db.characters)) db.characters = [];
    db.characters = db.characters.filter(c => c && typeof c === 'object');
    // a few deactivated characters with rows
    db.nodeOnlyArchivedCharacters = [];
    for (let k = 0; k < int(3); k++) {
        const body = { chaId: `arc${k}`, name: `보관 ${k}`, chats: [{ id: `x${k}`, message: [{ data: 'old' }] }], chatPage: 0 };
        const stub = { chaId: body.chaId, name: body.name, archivedAt: 100 + k, bytes: 10, chatIds: [`x${k}`], ...(rnd() < 0.5 ? { trashedAt: 9 } : {}) };
        data.archive.rows.set(`${body.chaId}/${stub.archivedAt}`, body);
        db.nodeOnlyArchivedCharacters.push(stub);
    }
    if (rnd() < 0.3) db.nodeOnlyArchivedCharacters.push({ chaId: 5, archivedAt: 1 });
    for (let k = 0; k < int(3); k++) data.plugins.values.set(`pk${k}`, genValue(2) ?? null);
    const before = { db, plugins: JSON.parse(JSON.stringify([...data.plugins.values])), rows: JSON.parse(JSON.stringify([...data.archive.rows])) };
    localCases.push({ before, readPromise: data.host.readFullDb().catch(e => ({ __error: String(e.message) })), data, host });
}

// ── whole passes between in-memory devices ──
const clone = (v) => JSON.parse(JSON.stringify(v));
function sampleDb() { return clone(fixedDbs[4]); }
async function passes() {
    const out = [];
    const run = async (label, setup) => {
        const clock = { now: 1000 };
        const mk = (idd, db) => { const host = createMemoryHost({ deviceId: idd, db: clone(db), now: () => clock.now }); return { host, store: new SyncStore(host) }; };
        const log = [];
        await setup({ clock, mk, log });
        out.push({ label, log });
    };
    const strip = (r) => JSON.parse(JSON.stringify(r, (k, v) => (k === 'at' && typeof v === 'number' && v > 1e12 ? 'NOW' : v)));
    const scrubDb = (db) => JSON.parse(JSON.stringify(strip(db)).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'UUID'));
    await run('pair-adopt-then-edits', async ({ clock, mk, log }) => {
        const a = mk('A', sampleDb()); const b = mk('B', {});
        log.push(['report', strip(await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' }))]);
        clock.now = 2000;
        a.host.db.characters[0].chats[0].message.push({ role: 'char', data: 'from A' });
        b.host.db.characters[1].desc = 'edited on B';
        b.host.db.botPresets.push({ name: 'Made on B' });
        a.host.db.botPresets.push({ name: 'Made on A' });
        log.push(['report', strip(await syncOnce(b.store, a.store))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
        clock.now = 3000;
        a.host.db.characters[0].chats[0].message.push({ role: 'user', data: 'A again' });
        await a.store.index();
        clock.now = 4000;
        b.host.db.characters[0].chats[0].message.push({ role: 'user', data: 'B again' });
        await b.store.index();
        log.push(['report', strip(await syncOnce(b.store, a.store, { deviceNames: { A: 'Phone' }, now: () => 4242, copyLabel: 'conflict copy' }))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
        clock.now = 5000;
        a.host.db.temperature = 10; await a.store.index();
        clock.now = 6000;
        b.host.db.temperature = 20; b.host.db.modules.push({ id: 'm2', name: 'B mod' }); await b.store.index();
        const q = await syncOnce(a.store, b.store, { ask: true });
        log.push(['question', strip(q)]);
        log.push(['report', strip(await syncOnce(a.store, b.store, { decision: { signature: q.question.signature, choice: 'merge-local', picks: { 'root:temperature': 'remote' } } }))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
    });
    await run('merge-first-sync', async ({ mk, log }) => {
        const a = mk('A', sampleDb());
        const other = sampleDb(); other.temperature = 55; other.characters = [{ chaId: 'carol', name: 'Carol', chatPage: 0, chats: [{ id: 'c1', name: 'Chat 1', message: [] }] }];
        const b = mk('B', other);
        log.push(['report', strip(await syncOnce(a.store, b.store, { firstSync: 'merge-remote' }))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
    });
    // 0.6.0: automatic sync, dated by when each side's storage was written.
    await run('auto-later-wins', async ({ clock, log }) => {
        const written = { A: 1000, B: 1000 };
        const mk = (idd, db) => { const host = createMemoryHost({ deviceId: idd, db: clone(db), now: () => clock.now, changedAt: () => written[idd] }); return { host, store: new SyncStore(host) }; };
        const a = mk('A', sampleDb()); const b = mk('B', {});
        await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' });
        // A changes temperature and a chat first; B later, but B is looked at first.
        written.B = 20000; clock.now = 21000;
        b.host.db.temperature = 2;
        b.host.db.characters[0].chats[0].message.push({ role: 'user', data: 'on B' });
        b.host.db.characters[1].chatPage = 0;
        await b.store.index();
        written.A = 10000; clock.now = 30000;
        a.host.db.temperature = 1;
        a.host.db.characters[0].chats[0].message.push({ role: 'user', data: 'on A' });
        a.host.db.characters[1].desc = 'only on A';
        await a.store.index();
        log.push(['used', a.store.lastUsedAt(), b.store.lastUsedAt()]);
        log.push(['report', strip(await syncOnce(b.store, a.store, { auto: { margin: 5000 }, clock: { offset: 100, uncertainty: 2 }, now: () => 4242, copyLabel: 'conflict copy' }))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
        const ia = await a.store.index(); const ib = await b.store.index();
        const ms = (ix) => [...ix.entries].filter(([, e]) => e.m !== undefined).map(([k, e]) => [k.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'UUID'), e.m]).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
        log.push(['m', ms(ia), ms(ib)]);
        log.push(['used', a.store.lastUsedAt(), b.store.lastUsedAt()]);
        // Too close to tell: kept by the older rule, said so.
        written.A = 40000; written.B = 41000; clock.now = 42000;
        a.host.db.temperature = 3; b.host.db.temperature = 4;
        log.push(['report', strip(await syncOnce(b.store, a.store, { auto: { margin: 5000 }, clock: { offset: 0, uncertainty: 0 } }))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
    });
    // 0.6.0: other devices' open-chat rows kept apart from the database.
    await run('rows-apart', async ({ clock, log }) => {
        const mk = (idd, db) => {
            const host = createMemoryHost({ deviceId: idd, db: clone(db), now: () => clock.now });
            host.rows = {}; host.writes = 0;
            const read = host.readFullDb; const replace = host.replaceFullDb;
            host.readFullDb = async () => { const d = await read(); return Object.keys(host.rows).length ? { ...d, risuPostDevices: { ...(d.risuPostDevices ?? {}), ...host.rows } } : d; };
            host.replaceFullDb = async (next) => {
                host.writes++;
                const { risuPostDevices, ...rest } = next;
                host.rows = Object.fromEntries(Object.entries(risuPostDevices ?? {}).filter(([k]) => k !== idd));
                const own = risuPostDevices?.[idd];
                await replace(own === undefined ? rest : { ...rest, risuPostDevices: { [idd]: own } });
            };
            host.replaceDeviceRows = (rows) => { host.rows = { ...host.rows, ...clone(rows) }; };
            return { host, store: new SyncStore(host) };
        };
        const a = mk('A', sampleDb()); const b = mk('B', {});
        await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' });
        clock.now = 2000;
        a.host.db.risuPostDevices = { A: { chaId: 'alice', chatId: 'a1', at: 2000 } };
        log.push(['report', strip(await syncOnce(b.store, a.store))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
        log.push(['used', a.host.writes, b.host.writes]);
        log.push(['used', a.host.rows, b.host.rows]);
        clock.now = 3000;
        a.host.db.risuPostDevices = { A: { chaId: 'bob', chatId: 'b1', at: 3000 } };
        a.host.db.temperature = 5;
        log.push(['report', strip(await syncOnce(b.store, a.store))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
        log.push(['used', a.host.writes, b.host.writes]);
        log.push(['used', a.host.rows, b.host.rows]);
    });
    // 0.6.0: lastInteraction alone moves nothing; it goes along with its character's chats.
    await run('last-interaction', async ({ clock, mk, log }) => {
        const a = mk('A', sampleDb()); const b = mk('B', {});
        await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' });
        clock.now = 2000;
        a.host.db.characters[0].lastInteraction = 5000;
        log.push(['report', strip(await syncOnce(b.store, a.store))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
        clock.now = 3000;
        b.host.db.characters[1].lastInteraction = 9000;
        a.host.db.characters[1].lastInteraction = 7000;
        a.host.db.characters[0].chats[0].message.push({ role: 'user', data: 'sent on A' });
        a.host.db.characters[1].chats[0].message.push({ role: 'user', data: 'and here' });
        log.push(['report', strip(await syncOnce(b.store, a.store))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
    });
    await run('deletions', async ({ clock, mk, log }) => {
        const a = mk('A', sampleDb()); const b = mk('B', {});
        await syncOnce(b.store, a.store, { firstSync: 'adopt-remote' });
        clock.now = 2000;
        a.host.db.characters = a.host.db.characters.filter(c => c.chaId !== 'alice');
        b.host.db.characters[0].chats[0].message.push({ role: 'user', data: 'still talking' });
        b.host.db.characters = b.host.db.characters.filter(c => c.chaId !== 'bob');
        a.host.db.modules = [];
        log.push(['report', strip(await syncOnce(b.store, a.store))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
        clock.now = 3000;
        b.host.db.risuPostDevices = { B: { chaId: 'x', at: 3 } };
        log.push(['report', strip(await syncOnce(b.store, a.store, { ask: true }))]);
        log.push(['dbs', scrubDb(a.host.db), scrubDb(b.host.db)]);
    });
    return out;
}

(async () => {
    const local = [];
    for (const c of localCases) {
        const read = await c.readPromise;
        let replaced = null;
        if (!read.__error) {
            // Replace with a modified version: archive one character, change a plugin value.
            const next = clone(read);
            if (Array.isArray(next.characters) && next.characters.length > 0 && typeof next.characters[0]?.chaId === 'string' && !next.characters[0].$syncArchived) {
                next.characters[0].$syncArchived = { trashedAt: 3 };
            }
            next.$pluginStorage = { ...(next.$pluginStorage ?? {}), added: { v: 1 } };
            delete next.$pluginStorage.pk0;
            try {
                await c.data.host.replaceFullDb(next);
                replaced = { next: mp(next), db: mp(c.host.db), plugins: [...c.data.plugins.values], rows: [...c.data.archive.rows] };
            } catch (e) { replaced = { next: mp(next), error: String(e.message) }; }
        }
        local.push({ before: { db: mp(c.before.db), plugins: c.before.plugins, rows: c.before.rows }, read: read.__error ? null : mp(read), readError: read.__error ?? null, replaced });
    }
    const dest = path.join(REPO, 'server/rust/crates/server/src/sync/tests/fixtures.json');
    fs.writeFileSync(dest, JSON.stringify({
        hash: hashSamples.map(v => [mp(v), hashValue(v)]),
        db: dbOut,
        reconcile: reconcileCases,
        merge: mergeCases,
        decide: decideCases,
        recent: recentCases,
        auto: autoCases,
        order: orderCases,
        kinds,
        local,
        passes: await passes(),
    }));
    console.log(`wrote ${hashSamples.length} hash, ${dbOut.length} db, ${reconcileCases.length} reconcile, ${local.length} local samples to ${dest}`);
})();
