'use strict';

// Unit tests on synthetic data only. Run: node --test tools/risunest-to-pocketrisu/test/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Unpackr } = require('msgpackr');

const { MsgpackWriter, ChunkSink } = require('../lib/msgpack-writer.cjs');
const { FrameWriter, readFrames, readEntryData, entryHeader } = require('../lib/frame-writer.cjs');
const { encodeOwnerManifest, decodeOwnerManifest, ownerManifestIdentity } = require('../lib/owner-manifest.cjs');
const { planAssets, safeComponent } = require('../lib/assets.cjs');
const T = require('../lib/transform.cjs');
const { ContractProjector, RecordProjector, Losses } = require('../lib/projection.cjs');

const TMP = process.env.R2P_TEST_TMP || path.resolve(__dirname, '..', '..', '..', '.claude', 'import-test', 'unit-tmp');
fs.mkdirSync(TMP, { recursive: true });
const tmpFile = (name) => path.join(TMP, `${process.pid}-${name}`);

test('msgpack writer uses fixed-width tags and decodes with msgpackr like RisuPost', () => {
    const sink = new ChunkSink();
    const w = new MsgpackWriter(sink);
    const value = { a: null, b: true, c: false, s: '한국어 text', n0: 0, u: 4294967295, neg: -5, big: 9007199254740991, f: 1.25, arr: [1, 'x', [null]], nested: { k: { z: [] } } };
    w.value(value);
    const buf = sink.take();
    assert.equal(buf[0], 0xdf);
    assert.ok(!buf.includes(0xcf) && !buf.includes(0xd3), 'no 64-bit integer tags');
    const decoded = new Unpackr({ useRecords: false }).unpack(buf);
    assert.deepEqual(decoded, value);
});

test('msgpack streaming header + pairs equals a whole-object write', () => {
    const a = new ChunkSink(); const b = new ChunkSink();
    const obj = { x: 1, y: 'two' };
    new MsgpackWriter(a).value({ ...obj, list: [3] });
    const wb = new MsgpackWriter(b);
    wb.mapHeader(3); wb.pairs(obj); wb.string('list'); wb.arrayHeader(1); wb.value(3);
    assert.deepEqual(a.take(), b.take());
});

test('frame writer writes the PocketRisu container that readFrames and parseBackupChunk read', async () => {
    const out = tmpFile('frames.bin');
    const body = tmpFile('body.dat');
    fs.writeFileSync(body, Buffer.alloc(300000, 7));
    if (fs.existsSync(out)) fs.rmSync(out);
    const fw = FrameWriter.toFile(out);
    await fw.addBuffer('a.png', Buffer.from([1, 2, 3]));
    await fw.addBuffer('inlay_sidecar/x', Buffer.from('{}'));
    const sha = await fw.addFile('big.bin', body);
    await fw.addBuffer('database.risudat', Buffer.alloc(0));
    await assert.rejects(fw.addBuffer('a.png', Buffer.alloc(1)), /duplicate/);
    const res = await fw.close();
    assert.equal(sha, require('node:crypto').createHash('sha256').update(fs.readFileSync(body)).digest('hex'));
    assert.equal(res.bytes, fs.statSync(out).size);
    const entries = [];
    for await (const e of readFrames(out)) entries.push(e);
    assert.deepEqual(entries.map((e) => e.name), ['a.png', 'inlay_sidecar/x', 'big.bin', 'database.risudat']);
    assert.deepEqual([...await readEntryData(out, entries[0])], [1, 2, 3]);
    // Same layout as server.cjs encodeBackupEntry.
    const name = Buffer.from('a.png');
    const expected = Buffer.concat([Buffer.from([name.length, 0, 0, 0]), name, Buffer.from([3, 0, 0, 0]), Buffer.from([1, 2, 3])]);
    assert.deepEqual(fs.readFileSync(out).subarray(0, expected.length), expected);
    assert.deepEqual(entryHeader('é', 1), Buffer.from([2, 0, 0, 0, 0xc3, 0xa9, 1, 0, 0, 0]));
    fs.rmSync(out); fs.rmSync(body);
});

test('owner manifest codec round-trips and matches the TypeScript layout', () => {
    const h = 'ab'.repeat(32);
    const entries = [{ tuple: ['Name', 'assets/x.png', 'png'], payloadHash: h }, { tuple: ['', '', ''], payloadHash: null }];
    const bytes = encodeOwnerManifest(entries);
    assert.equal(bytes.subarray(0, 4).toString(), 'ROMF');
    assert.equal(bytes[4], 1);
    assert.equal(bytes.readUInt32LE(5), 2);
    assert.deepEqual(decodeOwnerManifest(bytes), entries);
    assert.equal(ownerManifestIdentity(bytes).length, 64);
    assert.throws(() => decodeOwnerManifest(Buffer.concat([bytes, Buffer.from([0])])), /trailing/);
});

test('asset plan: flat names kept, unsafe names allocated and remapped, reserved names avoided', () => {
    const h = (c) => c.repeat(64);
    const plan = planAssets([
        { key: 'assets/b.png', kind: 'asset', objectHash: h('1'), size: 1, ext: 'png' },
        { key: 'assets/dir/a.webp', kind: 'asset', objectHash: h('2'), size: 1, ext: 'webp' },
        { key: 'assets/database.risudat', kind: 'asset', objectHash: h('3'), size: 1, ext: 'bin' },
        { key: 'assets/CON.png', kind: 'asset', objectHash: h('4'), size: 1, ext: 'png' },
    ]);
    const byKey = Object.fromEntries(plan.entries.map((e) => [e.aliasKey, e.name]));
    assert.equal(byKey['assets/b.png'], 'b.png');
    assert.equal(byKey['assets/dir/a.webp'], 'a.webp');
    assert.match(byKey['assets/database.risudat'], /^asset-[0-9a-f]{64}\.bin$/);
    assert.match(byKey['assets/CON.png'], /^asset-[0-9a-f]{64}\.png$/);
    assert.equal(plan.replacements.get('assets/dir/a.webp'), 'assets/a.webp');
    assert.ok(!plan.replacements.has('assets/b.png'));
    assert.equal(safeComponent('x:y'), false);
});

test('asset plan: owner tuples that name an alias with the same payload keep their key; others get new entries', () => {
    const h = (c) => c.repeat(64);
    const plan = planAssets(
        [{ key: 'assets/k.png', kind: 'asset', objectHash: h('a'), size: 1, ext: 'png' }],
        [{
            ownerKind: 'character-additional-assets', ownerLocator: 'c1',
            entries: [
                { tuple: ['n', 'assets/k.png', 'png'], payloadHash: h('a') },
                { tuple: ['m', 'assets/gone.png', 'png'], payloadHash: h('b') },
                { tuple: ['m2', 'assets/gone2.png', 'png'], payloadHash: h('b') },
            ],
        }],
    );
    const keys = plan.ownerReplacements.get('character-additional-assets\0c1');
    assert.equal(keys[0], 'assets/k.png');
    assert.match(keys[1], /^assets\/asset-[0-9a-f]{64}\.png$/);
    assert.equal(keys[1], keys[2], 'one payload, one entry');
    assert.equal(plan.ownerDeduplicated, 1);
    assert.equal(plan.ownerNewEntries, 1);
    assert.equal(plan.entries.filter((e) => e.kind === 'owner-asset').length, 1);
});

test('asset plan: inlays become inlay/<id>.<ext>, inlay_sidecar/<id> and inlay_meta/<id>', () => {
    const plan = planAssets([{
        key: 'inl1', kind: 'inlay', objectHash: 'c'.repeat(64), size: 5, ext: 'PNG', name: 'pic', inlayType: 'image', width: 2, height: 3,
        metadata: { createdAt: 9, charId: 'ch', chatId: 'cv' },
    }]);
    assert.deepEqual(plan.entries.map((e) => e.name), ['inlay/inl1.png', 'inlay_sidecar/inl1', 'inlay_meta/inl1']);
    assert.deepEqual(plan.entries[1].json, { ext: 'png', name: 'pic', type: 'image', width: 2, height: 3 });
    assert.deepEqual(plan.entries[2].json, { createdAt: 9, charId: 'ch', chatId: 'cv' });
    assert.equal(plan.losses.get('converted-inlay-extension'), 1);
});

test('author note fingerprint matches RisuNest vectors', () => {
    for (const [text, expected] of [['', '0:811c9dc5'], ['a', '1:e40c292c'], ['Hello, 세계', '9:97908cb3'], ['\u{1F600}', '2:cb31c4b8'], ['a\r\nb', '4:c40663db']]) {
        assert.equal(T.authorNoteFingerprint(text), expected);
    }
    const presets = T.authorNotePresetTexts({ authorNotePresets: [{ id: 'p', name: 'P', text: 'current' }] });
    const chat = { note: 'old', authorNotePreset: { id: 'p', fingerprint: T.authorNoteFingerprint('old') } };
    assert.equal(T.materializeAuthorNote(chat, presets), true);
    assert.deepEqual(chat, { note: 'current' });
    const edited = { note: 'edited', authorNotePreset: { id: 'p', fingerprint: T.authorNoteFingerprint('old') } };
    assert.equal(T.materializeAuthorNote(edited, presets), false);
});

test('identity root: id selections become indices and selected preset/persona are mirrored', () => {
    const root = { botPresetsId: 'p2', selectedPersona: 'b', mainPrompt: 'stale', personas: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', icon: 'assets/i.png' }], userNote: 'x', explicitGlobalChatVariables: { v: 1 } };
    T.deriveIdentityRoot(root, [{ id: 'p1', mainPrompt: 'one' }, { id: 'p2', mainPrompt: 'two', regex: [1] }]);
    assert.equal(root.botPresetsId, 1);
    assert.equal(root.mainPrompt, 'two');
    assert.deepEqual(root.presetRegex, [1]);
    assert.equal(root.selectedPersona, 1);
    assert.equal(root.username, 'B');
    assert.equal(root.userIcon, 'assets/i.png');
    assert.ok(!('userNote' in root));
    assert.deepEqual(root.globalChatVariables, { v: 1 });
});

test('responseVariants become swipes with the current text selected', () => {
    const losses = new Losses();
    const msg = {
        role: 'char', data: 'current',
        responseVariants: { selectedId: 's', candidates: [{ id: 'o', messages: [{ role: 'char', data: 'alt' }] }, { id: 's', messages: [{ role: 'char', data: 'stale' }] }, { id: 'm', messages: [{ data: '1' }, { data: '2' }] }] },
    };
    T.pocketSwipes(msg, losses);
    assert.deepEqual(msg.swipes, ['alt', 'current']);
    assert.equal(msg.swipeId, 1);
    assert.equal(losses.map.get('converted-swipes'), 1);
    assert.equal(losses.map.get('unrepresentable-reroll-candidates'), 1);
});

test('interrupted reroll recovery restores the original and keeps independent edits', () => {
    const messages = [
        { role: 'user', data: 'anchor', chatId: 'anchor' },
        { role: 'char', data: 'owned partial', chatId: 'owned' },
        { role: 'char', data: 'plugin edit', chatId: 'edited' },
        { role: 'user', data: 'followup', chatId: 'anchor' },
    ];
    const recovery = { phase: 'generating', startIndex: 1, anchorId: 'anchor', original: [{ role: 'char', data: 'original', chatId: 'original' }], outputs: { owned: messages[1], edited: { role: 'char', data: 'prior output', chatId: 'edited' } } };
    const out = T.recoverMessages(messages, recovery, new Losses());
    assert.deepEqual(out.map((m) => m.data), ['anchor', 'original', 'plugin edit', 'followup']);
    assert.equal(T.recoverMessages(messages, { phase: 'done' }, new Losses()), messages);
});

test('asset rewrites are exact and only in declared fields', () => {
    const r = new Map([['assets/a', 'assets/b']]);
    const v = { image: 'assets/a', note: 'assets/a', additionalAssets: [['n', 'assets/a', 'png']], modules: [{ assets: [['n', 'assets/a', '']] }] };
    T.rewriteAssets(v, r);
    assert.equal(v.image, 'assets/b');
    assert.equal(v.note, 'assets/a');
    assert.equal(v.additionalAssets[0][1], 'assets/b');
    assert.equal(v.modules[0].assets[0][1], 'assets/b');
    let opaque = 0;
    assert.deepEqual(T.rewritePlugin({ x: 'assets/a', y: 'see assets/a' }, r, () => opaque++), { x: 'assets/b', y: 'see assets/a' });
    assert.equal(opaque, 1);
    assert.deepEqual(T.inlayReferences('{{inlay::a}} {{inlayed::b}} {{img::c}} {{inlayeddata::d}}'), ['a', 'b', 'd']);
    assert.deepEqual(T.rewriteMessageReferences({ data: '{{inlay::a}}', swipes: ['{{inlayed::a}}'] }, new Map([['a', 'z']])), { data: '{{inlay::z}}', swipes: ['{{inlayed::z}}'] });
});

test('contract projection: union picks the cheapest branch, unknown fields dropped or kept, rejection reported', () => {
    const schema = {
        types: { Message: 'm', DataBase: 'root', Chat: 'chat', loreBook: 'lore' },
        nodes: {
            root: { kind: 'object', fields: { list: { node: 'arr', optional: true }, n: { node: 'num', optional: false } }, additional: null },
            arr: { kind: 'array', items: 'u' },
            u: { kind: 'union', variants: ['o1', 'o2'] },
            o1: { kind: 'object', fields: { type: { node: 'lit', optional: false } }, additional: null },
            o2: { kind: 'object', fields: { type: { node: 'lit', optional: false }, code: { node: 'str', optional: true } }, additional: null },
            lit: { kind: 'literal', value: 'lua' },
            str: { kind: 'scalar', type: 'string' },
            num: { kind: 'scalar', type: 'number' },
            m: { kind: 'object', fields: {}, additional: null },
            chat: { kind: 'object', fields: { bindedPersona: { node: 'str', optional: true } }, additional: null },
            lore: { kind: 'object', fields: {}, additional: null },
        },
    };
    const strict = new RecordProjector(new ContractProjector(schema, { keepUnknownFields: false }));
    const r1 = strict.project('DataBase', { n: 1, list: [{ type: 'lua', code: 'x' }], extra: 1 }, 'root');
    assert.deepEqual(r1.value, { n: 1, list: [{ type: 'lua', code: 'x' }] });
    assert.equal(strict.losses.map.get('unsupported-structural-field'), 1);
    assert.equal(strict.losses.fields.get('unknown-dropped:extra'), 1);
    assert.equal(strict.losses.fields.size, 1, 'field stats only from the chosen union branch');
    const keep = new RecordProjector(new ContractProjector(schema, { keepUnknownFields: true }));
    assert.deepEqual(keep.project('DataBase', { n: 1, extra: 1 }, 'root').value, { n: 1, extra: 1 });
    const bad = keep.project('DataBase', { n: 'not a number' }, 'root');
    assert.deepEqual(bad.value, { n: 'not a number' });
    assert.equal(bad.rejected.path, 'DataBase.n');
    keep.setPersonas({ personas: [{ id: 'p' }] });
    assert.deepEqual(keep.project('Chat', { bindedPersona: 'gone' }, 'c').value, {});
    assert.equal(keep.losses.map.get('unavailable-persona-binding'), 1);
});
