'use strict';

// Backup entry names for RisuNest asset aliases, ported from RisuNest
// app-v1.4.1 legacy_backup/compatible_assets.rs (prepare) for the PocketRisu
// target:
//   asset  alias "assets/<name>"  → entry "<name>" (flat, Windows-safe), else
//                                    "asset-<sha256(key:i)>.<ext>" and a path remap
//   inlay  alias "<id>"           → "inlay/<id>.<ext>", "inlay_sidecar/<id>",
//                                    optional "inlay_meta/<id>"
// Owner manifests (asset_owner_heads) re-point owner tuples to their payload
// hashes. RisuNest always gives those payloads new duplicate entries; here a
// tuple whose key already names an alias with the same payload keeps that key,
// and only a payload no alias carries gets a new entry.

const crypto = require('node:crypto');

const DATABASE_ENTRY = 'database.risudat';
const ENCRYPTION_ENTRY = 'encryption.risudat';

function safeComponent(value) {
    if (!value || [...value].reduce((n, c) => n + (c.codePointAt(0) > 0xffff ? 2 : 1), 0) > 255
        || value.endsWith('.') || value.endsWith(' ')
        // eslint-disable-next-line no-control-regex
        || /[\u0000-\u001f\u007f-\u009f/\\<>:"|?*]/u.test(value)) {
        return false;
    }
    const stem = value.split('.')[0].replace(/ +$/, '').toUpperCase();
    if (['CON', 'PRN', 'AUX', 'NUL', 'CONIN$', 'CONOUT$'].includes(stem)) return false;
    for (const prefix of ['COM', 'LPT']) {
        if (stem.startsWith(prefix) && ['1', '2', '3', '4', '5', '6', '7', '8', '9', '¹', '²', '³'].includes(stem.slice(prefix.length))) return false;
    }
    return true;
}

const nameIdentity = (value) => value.toUpperCase();
const stableId = (value) => crypto.createHash('sha256').update(value, 'utf-8').digest('hex');

function normalizedExtension(value) {
    const v = String(value ?? '').trim().toLowerCase().replace(/^\.+/, '').replace(/[/\\\0]/g, '');
    return v || 'bin';
}

function inlayExtension(value) {
    const n = normalizedExtension(value);
    if (n.includes('.') || !safeComponent(`${'a'.repeat(64)}.${n}`)) return 'bin';
    return n;
}

function safeOwnerExtension(ext) {
    return ext && ext.length <= 16 && /^[A-Za-z0-9]+$/.test(ext) ? ext.toLowerCase() : 'bin';
}

function assetName(key) {
    if (!key.startsWith('assets/')) return null;
    const name = key.slice('assets/'.length);
    const lower = name.toLowerCase();
    if (!safeComponent(name) || lower === DATABASE_ENTRY || lower === ENCRYPTION_ENTRY
        || lower.startsWith('coldstorage_') || lower.startsWith('inlay_')) return null;
    return name;
}

function allocateAssetName(key, extension, used) {
    for (let index = 0; ; index++) {
        const name = `asset-${stableId(`${key}:${index}`)}.${extension}`;
        if (!used.has(nameIdentity(name))) {
            used.add(nameIdentity(name));
            return name;
        }
    }
}

function safeInlayId(value) {
    return safeComponent(value) && safeComponent(`${value}.meta.json`) && !value.startsWith('..');
}

function reserveInlayFiles(id, ext, used) {
    const payload = `${id}.${ext}`;
    const sidecar = `${id}.meta.json`;
    if (!safeComponent(payload) || !safeComponent(sidecar)) return false;
    const p = nameIdentity(payload); const s = nameIdentity(sidecar);
    if (p === s || used.has(p) || used.has(s)) return false;
    used.add(p); used.add(s);
    return true;
}

function provenance(alias) {
    const metadata = alias.metadata && typeof alias.metadata === 'object' ? alias.metadata : {};
    const pocket = metadata.pocketRisu && typeof metadata.pocketRisu === 'object' ? metadata.pocketRisu : {};
    const result = {};
    for (const key of ['createdAt', 'charId', 'chatId']) {
        const valid = (v) => (key === 'createdAt' ? typeof v === 'number' && v > 0 : typeof v === 'string');
        if (valid(metadata[key])) result[key] = metadata[key];
        else if (valid(pocket[key])) result[key] = pocket[key];
    }
    if (!('createdAt' in result) && pocket.createdAt === 0) result.createdAt = 0;
    if (typeof pocket.updatedAt === 'number' && pocket.updatedAt >= 0) result.updatedAt = pocket.updatedAt;
    return Object.keys(result).length ? result : null;
}

/**
 * @param {Array<{key,kind,objectHash,size,mime,name,ext,inlayType,width,height,metadata}>} aliases
 * @param {Array<{ownerKind, ownerLocator, entries:[{tuple,payloadHash}]}>} owners valid (non-orphan) owner manifests
 * @returns plan: { entries: [{name, objectHash, size, kind, aliasKey?, json?}], replacements, inlayReplacements, ownerReplacements, losses }
 */
function planAssets(aliases, owners = []) {
    const entries = [];
    const replacements = new Map();
    const inlayReplacements = new Map();
    const losses = new Map();
    const loss = (code, n = 1) => losses.set(code, (losses.get(code) || 0) + n);
    const names = new Set([nameIdentity(DATABASE_ENTRY), nameIdentity(ENCRYPTION_ENTRY)]);

    const sorted = [...aliases].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
    const originalAssetNames = new Map();
    for (const alias of sorted) {
        if (alias.kind !== 'asset') continue;
        const name = assetName(alias.key);
        if (name && !names.has(nameIdentity(name))) {
            names.add(nameIdentity(name));
            originalAssetNames.set(alias.key, name);
        }
    }
    const originalInlayIds = new Set();
    const inlayFiles = new Set();
    for (const alias of sorted) {
        if (alias.kind !== 'inlay') continue;
        if (safeInlayId(alias.key) && reserveInlayFiles(alias.key, inlayExtension(alias.ext), inlayFiles)) originalInlayIds.add(alias.key);
    }
    const seen = new Set();
    const assetKeyHash = new Map();
    for (const alias of sorted) {
        const identity = `${alias.kind}\0${alias.key}`;
        if (seen.has(identity)) { loss('duplicate-alias-skipped'); continue; }
        seen.add(identity);
        if (!alias.objectHash) { loss('alias-without-payload-skipped'); continue; }
        if (alias.kind === 'inlay') {
            const ext = inlayExtension(alias.ext);
            if (ext !== alias.ext) loss('converted-inlay-extension');
            let id = alias.key;
            if (!originalInlayIds.has(alias.key)) {
                for (let i = 0; ; i++) {
                    const candidate = stableId(`inlay:${alias.key}:${i}`);
                    if (reserveInlayFiles(candidate, ext, inlayFiles)) { id = candidate; break; }
                }
                inlayReplacements.set(alias.key, id);
            }
            const type = ['image', 'audio', 'video', 'signature'].includes(alias.inlayType) ? alias.inlayType : null;
            if (!type) { loss('inlay-unsupported-type-skipped'); continue; }
            entries.push({ name: `inlay/${id}.${ext}`, objectHash: alias.objectHash, size: alias.size, kind: 'inlay', aliasKey: alias.key });
            const sidecar = { ext, name: alias.name, type };
            if (alias.width !== null && alias.width !== undefined) sidecar.width = alias.width;
            if (alias.height !== null && alias.height !== undefined) sidecar.height = alias.height;
            entries.push({ name: `inlay_sidecar/${id}`, json: sidecar, kind: 'inlay_sidecar', aliasKey: alias.key });
            const meta = provenance(alias);
            if (meta) entries.push({ name: `inlay_meta/${id}`, json: meta, kind: 'inlay_meta', aliasKey: alias.key });
        } else if (alias.kind === 'asset') {
            let name = originalAssetNames.get(alias.key);
            if (!name) {
                const basename = alias.key.startsWith('assets/') ? alias.key.slice(7).split(/[/\\]/).pop() : null;
                const candidate = basename ? assetName(`assets/${basename}`) : null;
                if (candidate && !names.has(nameIdentity(candidate))) {
                    names.add(nameIdentity(candidate));
                    name = candidate;
                } else {
                    name = allocateAssetName(alias.key, safeOwnerExtension(alias.ext), names);
                }
            }
            const replacement = `assets/${name}`;
            if (replacement !== alias.key) replacements.set(alias.key, replacement);
            entries.push({ name, objectHash: alias.objectHash, size: alias.size, kind: 'asset', aliasKey: alias.key });
            assetKeyHash.set(alias.key, alias.objectHash);
        } else {
            loss('unknown-alias-kind-skipped');
        }
    }

    // Owner manifests. ownerReplacements: owner → array of exported keys per tuple.
    const ownerReplacements = new Map();
    const payloadKeys = new Map();
    let ownerDeduplicated = 0; let ownerNewEntries = 0;
    for (const owner of owners) {
        const keys = [];
        for (const entry of owner.entries) {
            const original = entry.tuple[1];
            if (!entry.payloadHash) { keys.push(original); loss('owner-entry-without-payload-kept'); continue; }
            if (assetKeyHash.get(original) === entry.payloadHash) {
                keys.push(replacements.get(original) ?? original);
                ownerDeduplicated++;
                continue;
            }
            const ext = safeOwnerExtension(entry.tuple[2]);
            const identity = `${entry.payloadHash}\0${ext}`;
            let key = payloadKeys.get(identity);
            if (!key) {
                const name = allocateAssetName(`owner:${entry.payloadHash}`, ext, names);
                entries.push({ name, objectHash: entry.payloadHash, size: null, kind: 'owner-asset' });
                key = `assets/${name}`;
                payloadKeys.set(identity, key);
                ownerNewEntries++;
            }
            keys.push(key);
        }
        ownerReplacements.set(`${owner.ownerKind}\0${owner.ownerLocator}`, keys);
    }
    return { entries, replacements, inlayReplacements, ownerReplacements, losses, ownerDeduplicated, ownerNewEntries };
}

module.exports = {
    DATABASE_ENTRY, safeComponent, assetName, allocateAssetName, inlayExtension, safeOwnerExtension, planAssets, provenance,
};
