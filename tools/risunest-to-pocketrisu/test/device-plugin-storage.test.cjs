'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const D = require('../lib/device-plugin-storage.cjs');
const { exportDevicePluginStorage } = require('../export-device-plugin-storage.cjs');

test('encode/decode round trip keeps non-JSON values', () => {
    const value = { a: 1, u: undefined, n: NaN, z: -0, big: 5n, bytes: new Uint8Array([1, 2, 255]), arr: [1, undefined], $type: 'mine',
        m: new Map([['k', 1]]), s: new Set([1]), d: new Date('2020-01-01T00:00:00.000Z'), ab: new Uint16Array([1, 2]).buffer };
    const back = D.decodeValue(JSON.parse(JSON.stringify(D.encodeValue(value))));
    assert.equal(back.a, 1);
    assert.ok('u' in back && back.u === undefined);
    assert.ok(Number.isNaN(back.n));
    assert.ok(Object.is(back.z, -0));
    assert.equal(back.big, 5n);
    assert.deepEqual([...back.bytes], [1, 2, 255]);
    assert.ok(back.bytes instanceof Uint8Array);
    assert.equal(back.$type, 'mine');
    assert.equal(back.m.get('k'), 1);
    assert.ok(back.s.has(1));
    assert.equal(back.d.toISOString(), '2020-01-01T00:00:00.000Z');
    assert.deepEqual([...new Uint16Array(back.ab)], [1, 2]);
});

test('encode rejects circular values', () => {
    const a = {}; a.self = a;
    assert.throws(() => D.encodeValue(a), /circular/);
});

test('parseTransferFile validates format', () => {
    assert.throws(() => D.parseTransferFile('{"format":"x"}'));
    assert.throws(() => D.parseTransferFile({ format: D.FORMAT, version: 2, plugins: {} }));
    assert.throws(() => D.parseTransferFile({ format: D.FORMAT, version: 1, plugins: { p: { string: { k: 1 } } } }));
    const f = D.createTransferFile('test', 'unit');
    D.addEntry(f, 'p', 'local', 'k', { x: 1 });
    D.addEntry(f, 'p', 'string', 's', 'text');
    D.addEntry(f, null, 'local', 'orphan', 2);
    assert.deepEqual(D.parseTransferFile(JSON.stringify(f)).plugins.p.local.k, { x: 1 });
    assert.equal(f.unassigned.local.orphan, 2);
});

test('decodes RisuNest structured values with parts', () => {
    const body = Buffer.from([9, 8, 7, 6]);
    const hash = crypto.createHash('sha256').update(body).digest('hex');
    const graph = { parts: [`p:${hash}`], bytes: 4, root: { ref: 0 }, nodes: [
        { type: 'Object', properties: [['name', 'x'], ['audio', { ref: 1 }], ['gone', { ref: 3 }], ['list', { ref: 4 }]] },
        { type: 'View', name: 'Uint8Array', buffer: 2, byteOffset: 1, byteLength: 2 },
        { type: 'ArrayBuffer', offset: 0, byteLength: 4 },
        { type: 'Primitive', name: 'undefined', value: 'undefined' },
        { type: 'Array', length: 2, properties: [['0', 1], ['1', { ref: 3 }]] },
    ] };
    const text = `${D.STRUCTURED_PREFIX}1\n${JSON.stringify(graph)}`;
    const v = D.decodeRisuNestJsonValue(text, (h) => (h === hash ? body : null));
    assert.equal(v.name, 'x');
    assert.deepEqual([...v.audio], [8, 7]);
    assert.ok('gone' in v && v.gone === undefined);
    assert.deepEqual(v.list, [1, undefined]);
    assert.throws(() => D.decodeRisuNestJsonValue(text, () => null), /missing part/);
    assert.deepEqual(D.decodeRisuNestJsonValue('{"a":[1]}', () => null), { a: [1] });
});

test('exports a synthetic device.sqlite', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rn-dev-'));
    const file = path.join(dir, 'device.sqlite');
    const db = new Database(file);
    db.exec(`CREATE TABLE plugin_device_storage(owner TEXT, space TEXT, key TEXT, value TEXT, byte_size INTEGER, tombstone INTEGER);
             CREATE TABLE message_page_objects(hash TEXT PRIMARY KEY, body BLOB)`);
    const ins = db.prepare('INSERT INTO plugin_device_storage VALUES (?,?,?,?,?,?)');
    ins.run('a', 'json', 'k1', '{"x":1}', 7, 0);
    ins.run('a', 'json', 'dead', '1', 1, 1);
    ins.run('b', 'string', 's', 'plain', 5, 0);
    ins.run('b', 'json', 'bad', '#risunest-structured:9\n{}', 1, 0);
    db.close();
    const { file: out, stats, failed } = exportDevicePluginStorage(file, '2020-01-01T00:00:00.000Z');
    assert.deepEqual(out.plugins.a.local, { k1: { x: 1 } });
    assert.equal(out.plugins.b.string.s, 'plain');
    assert.equal(stats.a.values, 1);
    assert.equal(stats.b.failed, 1);
    assert.equal(failed.length, 1);
    fs.rmSync(dir, { recursive: true, force: true });
});
