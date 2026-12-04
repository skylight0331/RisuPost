'use strict';

// End to end on a synthetic RisuNest data folder (made up records only):
// one orphan owner head (the condition that breaks RisuNest's own export),
// a valid owner head, messages, reroll variants, plugin values, one inlay.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const Database = require('better-sqlite3');

const { encodeOwnerManifest } = require('../lib/owner-manifest.cjs');
const { inspect } = require('../inspect-bin.cjs');
const { readFrames, readEntryData } = require('../lib/frame-writer.cjs');

const TMP = process.env.R2P_TEST_TMP || path.resolve(__dirname, '..', '..', '..', '.claude', 'import-test', 'unit-tmp');
process.env.R2P_UTILS_CWD = process.env.R2P_UTILS_CWD || path.join(TMP, 'utils-cwd');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function buildFixture(root) {
    fs.rmSync(root, { recursive: true, force: true });
    const objects = path.join(root, 'assets', 'objects');
    fs.mkdirSync(path.join(root, 'persistent'), { recursive: true });
    const put = (bytes) => {
        const h = sha(bytes);
        fs.mkdirSync(path.join(objects, h.slice(0, 2)), { recursive: true });
        fs.writeFileSync(path.join(objects, h.slice(0, 2), h.slice(2)), bytes);
        return h;
    };
    const db = new Database(path.join(root, 'persistent', 'persistent.sqlite'));
    db.exec(`
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE generations (id TEXT PRIMARY KEY, state TEXT NOT NULL);
        CREATE TABLE root (generation TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE characters (generation TEXT, character_id TEXT, configured_index INTEGER, recent_at INTEGER, trashed INTEGER, name TEXT, image TEXT, conversation_count INTEGER, type TEXT, creator_notes TEXT, trash_time INTEGER, detail TEXT, archived_object TEXT);
        CREATE TABLE conversations (generation TEXT, character_id TEXT, conversation_id TEXT, configured_index INTEGER, recent_at INTEGER, name TEXT, message_count INTEGER, detail TEXT);
        CREATE TABLE messages (generation TEXT, character_id TEXT, conversation_id TEXT, message_index INTEGER, message_id TEXT, value TEXT);
        CREATE TABLE bot_presets (generation TEXT, preset_id TEXT, configured_index INTEGER, name TEXT, image TEXT, value TEXT);
        CREATE TABLE plugin_storage (generation TEXT, owner TEXT, storage_key TEXT, byte_size INTEGER, ordinal INTEGER, value TEXT);
        CREATE TABLE asset_aliases (generation TEXT, logical_key TEXT, object_hash TEXT, kind TEXT, size INTEGER, mime TEXT, name TEXT, ext TEXT, inlay_type TEXT, width INTEGER, height INTEGER, metadata TEXT);
        CREATE TABLE asset_objects (object_hash TEXT PRIMARY KEY, byte_size INTEGER, created_at_ms INTEGER);
        CREATE TABLE asset_owner_heads (generation TEXT, owner_kind TEXT, owner_locator TEXT, present INTEGER, manifest_hash TEXT, entry_count INTEGER);
        CREATE TABLE message_page_indexes (generation TEXT, character_id TEXT, conversation_id TEXT, page_start INTEGER, message_count INTEGER, hash TEXT, byte_length INTEGER);
        CREATE TABLE message_page_objects (hash TEXT PRIMARY KEY, body BLOB);
    `);
    const g = 'gen-1';
    db.prepare('INSERT INTO meta VALUES (?,?)').run('activeGeneration', JSON.stringify(g));
    db.prepare('INSERT INTO meta VALUES (?,?)').run('currentRevision', '7');
    db.prepare('INSERT INTO generations VALUES (?,?)').run(g, 'active');
    const png = Buffer.from('synthetic png bytes');
    const extra = Buffer.from('synthetic extra asset');
    const inlay = Buffer.from('synthetic inlay');
    const hPng = put(png); const hExtra = put(extra); const hInlay = put(inlay);
    const alias = db.prepare('INSERT INTO asset_aliases VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    alias.run(g, 'assets/icon.png', hPng, 'asset', png.length, 'image/png', 'icon.png', 'png', null, null, null, '{}');
    alias.run(g, 'assets/extra.webp', hExtra, 'asset', extra.length, 'image/webp', 'Extra', 'webp', null, null, null, '{}');
    alias.run(g, 'inl-1', hInlay, 'inlay', inlay.length, 'image/png', 'pic.png', 'png', 'image', 4, 5, JSON.stringify({ createdAt: 11, charId: 'c1' }));
    for (const [h, b] of [[hPng, png], [hExtra, extra], [hInlay, inlay]]) db.prepare('INSERT INTO asset_objects VALUES (?,?,0)').run(h, b.length);
    const manifestOk = encodeOwnerManifest([{ tuple: ['Extra', 'assets/extra.webp', 'webp'], payloadHash: hExtra }]);
    const manifestOrphan = encodeOwnerManifest([{ tuple: ['Old', 'assets/icon.png', 'png'], payloadHash: hPng }]);
    const hOk = put(manifestOk); const hOrphan = put(manifestOrphan);
    db.prepare('INSERT INTO asset_owner_heads VALUES (?,?,?,?,?,?)').run(g, 'character-additional-assets', 'c1', 1, hOk, 1);
    db.prepare('INSERT INTO asset_owner_heads VALUES (?,?,?,?,?,?)').run(g, 'character-additional-assets', 'deleted-character', 1, hOrphan, 1);
    db.prepare('INSERT INTO root VALUES (?,?)').run(g, JSON.stringify({
        botPresetsId: 'p2', selectedPersona: 'pa', personas: [{ id: 'pa', name: 'Persona A', icon: 'assets/icon.png' }],
        modules: [], characterOrder: ['c1', 'c2'], mainPrompt: 'stale', username: 'old',
    }));
    const character = db.prepare('INSERT INTO characters VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    character.run(g, 'c1', 0, 0, 0, 'Synthetic One', 'assets/icon.png', 1, 'character', null, null, JSON.stringify({
        chaId: 'c1', type: 'character', name: 'Synthetic One', image: 'assets/icon.png', additionalAssets: [['Extra', 'assets/extra.webp', 'webp']], chats: [],
    }), null);
    character.run(g, 'c2', 1, 0, 0, 'Synthetic Two', null, 1, 'character', null, null, JSON.stringify({ chaId: 'c2', type: 'character', name: 'Synthetic Two' }), null);
    const conv = db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?)');
    conv.run(g, 'c1', 'chat-a', 0, 0, 'A', 3, JSON.stringify({ id: 'chat-a', name: 'A', note: '', localLore: [] }));
    conv.run(g, 'c2', 'chat-b', 0, 0, 'B', 0, JSON.stringify({ id: 'chat-b', name: 'B', note: '', localLore: [] }));
    const msgs = [
        { role: 'user', data: 'hello', chatId: 'm1', time: 1 },
        { role: 'char', data: 'reply {{inlay::inl-1}}', chatId: 'm2', time: 2, responseVariants: { selectedId: 's', candidates: [{ id: 'o', messages: [{ role: 'char', data: 'other' }] }, { id: 's', messages: [{ role: 'char', data: 'x' }] }] } },
        { role: 'user', data: 'bye', chatId: 'm3', time: 3 },
    ];
    msgs.forEach((m, i) => db.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?)').run(g, 'c1', 'chat-a', i, m.chatId, JSON.stringify(m)));
    const page = Buffer.from(JSON.stringify({ schema: 'risunest.logical-message-page/v1', messages: msgs }));
    db.prepare('INSERT INTO message_page_objects VALUES (?,?)').run('pagehash', page);
    db.prepare('INSERT INTO message_page_indexes VALUES (?,?,?,?,?,?,?)').run(g, 'c1', 'chat-a', 0, 3, 'pagehash', page.length);
    const preset = db.prepare('INSERT INTO bot_presets VALUES (?,?,?,?,?,?)');
    preset.run(g, 'p1', 0, 'One', null, JSON.stringify({ id: 'p1', name: 'One', mainPrompt: 'one' }));
    preset.run(g, 'p2', 1, 'Two', null, JSON.stringify({ id: 'p2', name: 'Two', mainPrompt: 'two' }));
    const plugin = db.prepare('INSERT INTO plugin_storage VALUES (?,?,?,?,?,?)');
    plugin.run(g, 'plugA', 'k', 1, 0, JSON.stringify({ v: 1 }));
    plugin.run(g, '\u0000unowned', '10', 1, 1, JSON.stringify('ten'));
    plugin.run(g, '\u0000unowned', '2', 1, 2, JSON.stringify(true));
    db.close();
}

test('converter: synthetic RisuNest folder → importable .bin; orphan owner head skipped', async () => {
    const base = path.join(TMP, `e2e-${process.pid}`);
    const source = path.join(base, 'RisuNestData');
    buildFixture(source);
    const out = path.join(base, 'out', 'test.bin');
    execFileSync(process.execPath, [path.join(__dirname, '..', 'convert.cjs'), '--source', source, '--work', path.join(base, 'work'), '--out', out], { stdio: 'pipe' });
    const report = JSON.parse(fs.readFileSync(out.replace(/\.bin$/, '.report.json'), 'utf-8'));
    assert.equal(report.skipped.orphanOwnerHeads.count, 1);
    assert.equal(report.skipped.orphanOwnerHeads.items[0].ownerLocator, 'deleted-character');
    assert.equal(report.written.ownerTuplesPointingAtExistingAliases, 1);
    assert.equal(report.mismatches.messagePagesVsMessageRows.messagesEqual, 3);

    const names = [];
    for await (const e of readFrames(out)) names.push(e.name);
    assert.deepEqual(names, ['extra.webp', 'icon.png', 'inlay/inl-1.png', 'inlay_sidecar/inl-1', 'inlay_meta/inl-1', 'database.risudat']);

    const info = await inspect(out);
    assert.equal(info.database.characters, 2);
    assert.equal(info.database.chats, 2);
    assert.equal(info.database.messages, 3);
    assert.equal(info.database.botPresets, 2);
    assert.equal(info.database.pluginCustomStorageKeys, 3);
    assert.equal(info.assetReferences.missing, 0);
    assert.equal(info.inlayReferences.missing, 0);

    const { decodeRisuSave } = require('../../../test/compat/helpers/risusave.cjs');
    let dbEntry;
    for await (const e of readFrames(out)) if (e.name === 'database.risudat') dbEntry = e;
    const decoded = await decodeRisuSave(await readEntryData(out, dbEntry));
    assert.equal(decoded.botPresetsId, 1);
    assert.equal(decoded.mainPrompt, 'two');
    assert.equal(decoded.selectedPersona, 0);
    assert.equal(decoded.username, 'Persona A');
    assert.deepEqual(Object.keys(decoded.pluginCustomStorage), ['2', '10', 'k']);
    const m2 = decoded.characters[0].chats[0].message[1];
    assert.deepEqual(m2.swipes, ['other', 'reply {{inlay::inl-1}}']);
    assert.equal(m2.swipeId, 1);
    assert.deepEqual(decoded.characters[0].additionalAssets, [['Extra', 'assets/extra.webp', 'webp']]);
    fs.rmSync(base, { recursive: true, force: true });
});
