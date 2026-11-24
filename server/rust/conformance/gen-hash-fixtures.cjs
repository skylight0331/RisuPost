'use strict';
// Generates crates/server/src/jshash/fixtures.json from the Node reference
// implementation: for each sample value (carried as msgpackr bytes so
// Uint8Array/undefined/Date survive) the expected calculateHash, the hash and
// JSON.stringify of normalizeJSON(value), and the chat message fingerprint.
//
//   node server/rust/conformance/gen-hash-fixtures.cjs   (run from any cwd;
//   utils.cjs opens save/logs.db in the cwd, so it switches to a temp dir)

const path = require('path');
const fs = require('fs');
const os = require('os');
const REPO = path.resolve(__dirname, '../../..');
const tmp = fs.mkdtempSync(path.join(process.env.RISUPOST_FIXTURE_TMP || os.tmpdir(), 'hashfix-'));
process.chdir(tmp);
const { calculateHash, normalizeJSON } = require(path.join(REPO, 'server/node/utils.cjs'));
const { messageFingerprint, prefixFingerprint, messageFingerprints } = require(path.join(REPO, 'server/node/chatFingerprint.cjs'));
const { Packr } = require(require.resolve('msgpackr', { paths: [path.join(REPO, 'server/node')] }));
const packr = new Packr({ useRecords: false });

let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const STR = ['', 'a', 'abc', '한글 텍스트', '😀 emoji 𝄞', 'line\nbreak\t"q"\\', '\u0001\u001f\u007f', 'x'.repeat(300), '0', '10', '__proto_', 'key with space'];
const NUM = [0, -0, 1, -1, 31, 127, 128, 255, 256, 65535, 65536, 2147483647, 2147483648, -2147483648, -2147483649, 4294967295, 4294967296, 1.5, 0.1, -2.75, 1e21, 1e-7, 123456789.125, 2 ** 53, -(2 ** 53), 1e300, 5e-324, 3.14159];
function gen(depth) {
    const r = rnd();
    if (depth > 4 || r < 0.35) {
        const t = rnd();
        if (t < 0.3) return pick(STR);
        if (t < 0.6) return pick(NUM);
        if (t < 0.7) return rnd() < 0.5;
        if (t < 0.8) return null;
        if (t < 0.85) return undefined;
        if (t < 0.92) return new Uint8Array(Array.from({ length: Math.floor(rnd() * 20) }, () => Math.floor(rnd() * 256)));
        return Math.floor(rnd() * 1e6) - 5e5;
    }
    if (r < 0.6) return Array.from({ length: Math.floor(rnd() * 6) }, () => gen(depth + 1));
    const o = {};
    const n = Math.floor(rnd() * 7);
    for (let i = 0; i < n; i++) o[rnd() < 0.2 ? String(Math.floor(rnd() * 30)) : pick(STR) + i] = gen(depth + 1);
    return o;
}

const samples = [];
const fixed = [
    null, true, false, ...NUM, ...STR, [], {}, [1, [2, [3]]], { a: 1, b: { c: [1, 2, 'x'] } },
    new Uint8Array([1, 2, 3, 250]), { buf: new Uint8Array(1000).map((_, i) => i & 255) },
    { characters: [{ chaId: 'c1', name: '캐릭터', chats: [{ id: 'x', name: 'Chat 1', _stub: true, lastDate: 1700000000000 }] }], botPresetsId: 0 },
    new Date(1700000000123), { d: new Date(0) },
    { message: [{ role: 'user', data: '안녕', chatId: 'm1', time: 1700000000000, saying: null }, { role: 'char', data: 'hi', undef: undefined }] },
];
for (const v of fixed) samples.push(v);
for (let i = 0; i < 400; i++) samples.push(gen(0));

const out = samples.map((v) => {
    const norm = normalizeJSON(v);
    return {
        msgpack: Buffer.from(packr.pack(v)).toString('base64'),
        hash: calculateHash(v).toString(16),
        normHash: calculateHash(norm).toString(16),
        normJson: norm === undefined ? null : JSON.stringify(norm),
        fp: messageFingerprint(v),
    };
});
const msgs = [{ role: 'user', data: 'a' }, { role: 'char', data: '한글', chatId: 'z' }, { x: new Uint8Array([1, 2]) }];
const prefix = [1, 2, 3].map((k) => ({ count: k, fp: prefixFingerprint(messageFingerprints(msgs.slice(0, k)), k) }));
const dest = path.join(REPO, 'server/rust/crates/server/src/jshash/fixtures.json');
fs.writeFileSync(dest, JSON.stringify({
    samples: out,
    prefix: { messages: Buffer.from(packr.pack(msgs)).toString('base64'), cases: prefix },
}));
console.log(`wrote ${out.length} samples to ${dest}`);
process.chdir(REPO);
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
process.exit(0);
