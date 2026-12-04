#!/usr/bin/env node
'use strict';

// Imports a .bin into a running (test) RisuPost server through
// POST /api/backup/import, then streams GET /api/backup/export back and checks
// it against the source file and the converter report. Nothing is saved; only
// counts and identifiers are printed.
//
// Usage: node tools/risunest-to-pocketrisu/verify-import.cjs --url http://127.0.0.1:6150 \
//          --password <test password> --bin imports/risunest-for-risupost.bin [--json out.json]

const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { readFrames } = require('./lib/frame-writer.cjs');

function args(argv) {
    const o = { url: 'http://127.0.0.1:6150', password: null, bin: null, json: null, skipImport: false };
    for (let i = 2; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--url') o.url = argv[++i];
        else if (a === '--password') o.password = argv[++i];
        else if (a === '--bin') o.bin = path.resolve(argv[++i]);
        else if (a === '--json') o.json = path.resolve(argv[++i]);
        else if (a === '--skip-import') o.skipImport = true;
        else throw new Error(`unknown option ${a}`);
    }
    if (!o.password || !o.bin) throw new Error('--password and --bin are required');
    return o;
}

async function login(url, password) {
    const status = await (await fetch(`${url}/api/test_auth`)).json();
    if (status.status === 'unset') {
        const r = await fetch(`${url}/api/set_password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
        if (!r.ok) throw new Error(`set_password ${r.status}`);
    }
    const r = await fetch(`${url}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
    const body = await r.json();
    if (body.status !== 'success') throw new Error(`login failed: ${JSON.stringify(body)}`);
    return body.token;
}

async function importBin(url, token, file) {
    const size = fs.statSync(file).size;
    const headers = { 'risu-auth': token, 'x-session-id': 'r2p-verify', 'x-user-active': '1' };
    const prep = await fetch(`${url}/api/backup/import/prepare`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ size }) });
    const prepBody = await prep.json().catch(() => ({}));
    if (!prep.ok) throw new Error(`prepare ${prep.status} ${JSON.stringify(prepBody)}`);
    const started = Date.now();
    const res = await fetch(`${url}/api/backup/import`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/x-risu-backup', 'content-length': String(size), accept: 'application/x-ndjson' },
        body: Readable.toWeb(fs.createReadStream(file, { highWaterMark: 4 << 20 })),
        duplex: 'half',
    });
    const text = await res.text();
    const events = text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { raw: l }; } });
    const done = events.find((e) => e.type === 'done') || events.find((e) => e.type === 'error') || events[events.length - 1];
    return { httpStatus: res.status, result: done, seconds: Math.round((Date.now() - started) / 1000) };
}

/** Streams the export; returns entry name → size and the database bytes. */
async function exportStream(url, token) {
    const res = await fetch(`${url}/api/backup/export`, { headers: { 'risu-auth': token } });
    if (!res.ok) throw new Error(`export ${res.status}`);
    const sizes = new Map();
    let database = null;
    let pending = Buffer.alloc(0);
    let state = null; // { name, remaining, chunks|null }
    let total = 0;
    for await (const chunk of res.body) {
        total += chunk.length;
        let buf = pending.length ? Buffer.concat([pending, Buffer.from(chunk)]) : Buffer.from(chunk);
        pending = Buffer.alloc(0);
        let offset = 0;
        while (offset < buf.length) {
            if (state) {
                const take = Math.min(state.remaining, buf.length - offset);
                if (state.chunks) state.chunks.push(buf.subarray(offset, offset + take));
                state.remaining -= take;
                offset += take;
                if (state.remaining === 0) {
                    if (state.chunks) database = Buffer.concat(state.chunks);
                    state = null;
                }
                continue;
            }
            if (buf.length - offset < 4) break;
            const nameLength = buf.readUInt32LE(offset);
            if (buf.length - offset < 8 + nameLength) break;
            const name = buf.subarray(offset + 4, offset + 4 + nameLength).toString('utf-8');
            const dataLength = buf.readUInt32LE(offset + 4 + nameLength);
            offset += 8 + nameLength;
            sizes.set(name, dataLength);
            state = { name, remaining: dataLength, chunks: name === 'database.risudat' ? [] : null };
            if (dataLength === 0) { if (state.chunks) database = Buffer.alloc(0); state = null; }
        }
        if (offset < buf.length) pending = Buffer.from(buf.subarray(offset));
        buf = null;
    }
    if (state || pending.length) throw new Error('export ended inside an entry');
    return { sizes, database, totalBytes: total };
}

async function main() {
    const o = args(process.argv);
    const out = { url: o.url, bin: o.bin };
    const token = await login(o.url, o.password);
    if (!o.skipImport) {
        out.import = await importBin(o.url, token, o.bin);
        console.log('import:', JSON.stringify(out.import));
        if (out.import.httpStatus !== 200 || !out.import.result || out.import.result.ok !== true) {
            throw new Error('import did not report ok');
        }
    }
    const source = new Map();
    for await (const e of readFrames(o.bin)) source.set(e.name, e.dataLength);
    const exported = await exportStream(o.url, await login(o.url, o.password));
    const scratch = path.join(__dirname, '..', '..', '.claude', 'import-test', 'work', 'utils-cwd');
    fs.mkdirSync(scratch, { recursive: true });
    const previous = process.cwd();
    process.chdir(scratch);
    // eslint-disable-next-line global-require
    const { decodeRisuSave } = require(path.join(__dirname, '..', '..', 'test', 'compat', 'helpers', 'risusave.cjs'));
    process.chdir(previous);
    const db = await decodeRisuSave(exported.database);
    const chars = db.characters || [];
    let chats = 0; let messages = 0;
    const perCharacter = chars.map((c) => {
        let m = 0;
        for (const chat of c.chats || []) { chats++; m += (chat.message || []).length; }
        messages += m;
        return { chaId: c.chaId, name: c.name, chats: (c.chats || []).length, messages: m };
    });
    const missingAssets = new Map();
    let assetRefs = 0;
    const ref = (owner, v) => {
        if (typeof v === 'string' && v.startsWith('assets/')) {
            assetRefs++;
            if (!exported.sizes.has(v.slice(7))) missingAssets.set(owner, (missingAssets.get(owner) || 0) + 1);
        }
    };
    for (const c of chars) {
        ref(`character:${c.chaId}:image`, c.image);
        for (const t of c.additionalAssets || []) ref(`character:${c.chaId}:additionalAssets`, t?.[1]);
        for (const t of c.emotionImages || []) ref(`character:${c.chaId}:emotionImages`, t?.[1]);
        for (const a of c.ccAssets || []) ref(`character:${c.chaId}:ccAssets`, a?.uri);
    }
    for (const m of db.modules || []) for (const t of m.assets || []) ref(`module:${m.id}:assets`, t?.[1]);
    for (const p of db.personas || []) ref(`persona:${p.id}:icon`, p.icon);
    ref('root:customBackground', db.customBackground);
    let inlayRefs = 0; let inlayMissing = 0;
    for (const c of chars) for (const chat of c.chats || []) for (const msg of chat.message || []) {
        for (const text of [msg.data, ...(Array.isArray(msg.swipes) ? msg.swipes : [])]) {
            for (const m of String(text ?? '').matchAll(/\{\{inlay(?:ed|eddata)?::([^}\n\r]+)\}\}/g)) {
                inlayRefs++;
                if (![...exported.sizes.keys()].some((k) => k.startsWith(`inlay/${m[1]}.`))) inlayMissing++;
            }
        }
    }
    let sourceAssets = 0; let notExported = 0; let sizeDiffers = 0;
    for (const [name, size] of source) {
        if (name === 'database.risudat') continue;
        sourceAssets++;
        if (!exported.sizes.has(name)) notExported++;
        else if (exported.sizes.get(name) !== size) sizeDiffers++;
    }
    out.afterImport = {
        exportBytes: exported.totalBytes,
        exportEntries: exported.sizes.size,
        characters: chars.length,
        chats,
        messages,
        botPresets: (db.botPresets || []).length,
        modules: (db.modules || []).length,
        personas: (db.personas || []).length,
        pluginCustomStorageKeys: Object.keys(db.pluginCustomStorage || {}).length,
        perCharacter,
        sourceAttachmentEntries: sourceAssets,
        sourceEntriesMissingFromServer: notExported,
        sourceEntriesWithDifferentSize: sizeDiffers,
        assetReferencesChecked: assetRefs,
        assetReferencesMissingOnServer: [...missingAssets.values()].reduce((a, b) => a + b, 0),
        assetReferencesMissingByOwner: Object.fromEntries(missingAssets),
        inlayReferences: inlayRefs,
        inlayReferencesMissingOnServer: inlayMissing,
    };
    const text = JSON.stringify(out, null, 2);
    if (o.json) fs.writeFileSync(o.json, `${text}\n`);
    console.log(text);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1); });
