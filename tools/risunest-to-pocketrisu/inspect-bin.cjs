#!/usr/bin/env node
'use strict';

// Reads a PocketRisu .bin: entry counts by kind, then decodes database.risudat
// with RisuPost's own decodeRisuSave and prints record counts (no content).
// Usage: node tools/risunest-to-pocketrisu/inspect-bin.cjs <file.bin> [--json out.json]

const path = require('node:path');
const fs = require('node:fs');
const { readFrames, readEntryData } = require('./lib/frame-writer.cjs');

async function inspect(file) {
    const kinds = { asset: 0, inlay: 0, inlay_sidecar: 0, inlay_meta: 0, other: 0 };
    let assetBytes = 0;
    let database = null;
    const names = new Set();
    let duplicates = 0;
    for await (const entry of readFrames(file)) {
        if (names.has(entry.name)) duplicates++;
        names.add(entry.name);
        if (entry.name === 'database.risudat') database = entry;
        else if (entry.name.startsWith('inlay/')) kinds.inlay++;
        else if (entry.name.startsWith('inlay_sidecar/')) kinds.inlay_sidecar++;
        else if (entry.name.startsWith('inlay_meta/')) kinds.inlay_meta++;
        else if (!entry.name.includes('/')) { kinds.asset++; assetBytes += entry.dataLength; } else kinds.other++;
    }
    if (!database) throw new Error('no database.risudat');
    // RisuSave decoding: the frozen copy of the former server/node/utils.cjs
    // (removed in 0.9.0). Loaded from a scratch cwd as the original had to be.
    const scratch = process.env.R2P_UTILS_CWD || path.join(__dirname, '..', '..', '.claude', 'import-test', 'work', 'utils-cwd');
    fs.mkdirSync(scratch, { recursive: true });
    const previous = process.cwd();
    process.chdir(scratch);
    let decodeRisuSave;
    try {
        // eslint-disable-next-line global-require
        ({ decodeRisuSave } = require(path.join(__dirname, '..', '..', 'test', 'compat', 'helpers', 'risusave.cjs')));
    } finally {
        process.chdir(previous);
    }
    const db = await decodeRisuSave(await readEntryData(file, database));
    const chars = Array.isArray(db.characters) ? db.characters : [];
    let chats = 0; let messages = 0;
    for (const c of chars) for (const chat of c.chats || []) { chats++; messages += (chat.message || []).length; }
    const missing = [];
    const exists = (p) => typeof p === 'string' && p.startsWith('assets/') && names.has(p.slice(7));
    let refs = 0;
    const visit = (owner, v) => {
        if (typeof v === 'string' && v.startsWith('assets/')) { refs++; if (!exists(v)) missing.push(owner); }
    };
    for (const c of chars) {
        visit(`character:${c.chaId}:image`, c.image);
        for (const t of c.additionalAssets || []) visit(`character:${c.chaId}:additionalAssets`, t[1]);
        for (const t of c.emotionImages || []) visit(`character:${c.chaId}:emotionImages`, t[1]);
    }
    for (const m of db.modules || []) for (const t of m.assets || []) visit(`module:${m.id}:assets`, t[1]);
    for (const p of db.personas || []) visit(`persona:${p.id}:icon`, p.icon);
    const inlayRefs = [];
    for (const c of chars) for (const chat of c.chats || []) for (const msg of chat.message || []) {
        for (const m of String(msg.data ?? '').matchAll(/\{\{inlay(?:ed|eddata)?::([^}\n\r]+)\}\}/g)) inlayRefs.push({ id: m[1], present: names.has(`inlay_sidecar/${m[1]}`) });
    }
    return {
        file, bytes: fs.statSync(file).size, entries: names.size, duplicates, kinds, assetBytes,
        database: {
            entryBytes: database.dataLength,
            characters: chars.length,
            chats, messages,
            botPresets: (db.botPresets || []).length,
            modules: (db.modules || []).length,
            personas: (db.personas || []).length,
            pluginCustomStorageKeys: Object.keys(db.pluginCustomStorage || {}).length,
            botPresetsId: db.botPresetsId,
            selectedPersona: db.selectedPersona,
        },
        assetReferences: { checked: refs, missing: missing.length, missingOwners: [...new Set(missing)] },
        inlayReferences: { total: inlayRefs.length, missing: inlayRefs.filter((r) => !r.present).length },
    };
}

if (require.main === module) {
    const file = process.argv[2];
    const jsonAt = process.argv.indexOf('--json');
    inspect(file).then((r) => {
        const text = JSON.stringify(r, null, 2);
        if (jsonAt > 0) fs.writeFileSync(process.argv[jsonAt + 1], `${text}\n`);
        console.log(text);
        process.exit(0);
    }).catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { inspect };
