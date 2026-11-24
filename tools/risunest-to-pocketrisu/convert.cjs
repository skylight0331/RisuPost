#!/usr/bin/env node
'use strict';

/*
 * RisuNest → PocketRisu/RisuPost backup (.bin) converter.
 *
 * Reproduces RisuNest app-v1.4.1 "Export for PocketRisu (.bin)"
 * (src-tauri/src/native_file_jobs/legacy_backup/compatible_export.rs) by reading
 * RisuNest's data folder directly, without stopping on the records that make
 * the app's export fail. Everything that is skipped, kept unprojected or not
 * representable is counted in the report (identifiers and counts only).
 *
 * Usage (from G:\risupost):
 *   node tools/risunest-to-pocketrisu/convert.cjs [options]
 *
 * Options:
 *   --source <dir>        RisuNest data folder (default %LOCALAPPDATA%\RisuNestData). Read only.
 *   --work <dir>          scratch folder for the SQLite snapshot and the DB temp file
 *                         (default .claude/import-test/work). Must not be inside --source.
 *   --out <file>          output .bin (default imports/risunest-for-risupost.bin); must not exist
 *   --report <file>       report JSON (default: <out without .bin>.report.json)
 *   --reuse-snapshot      use an existing <work>/persistent.snapshot.sqlite instead of taking a new one
 *   --strict-projection   drop fields and option values PocketRisu's contract does not declare,
 *                         exactly as RisuNest does. Default: keep them (RisuPost is newer than the
 *                         contract and reads several of them, e.g. lorebook bookVersion, type2).
 *   --no-projection       write records as stored (no contract projection at all)
 *   --no-verify           do not SHA-256 asset bodies while copying them
 *   --overwrite           replace an existing output file
 *   --db-only             debugging: write only database.risudat (no attachment files)
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { once } = require('node:events');
const Database = require('better-sqlite3');

const { MsgpackWriter, ChunkSink } = require('./lib/msgpack-writer.cjs');
const { FrameWriter } = require('./lib/frame-writer.cjs');
const { decodeOwnerManifest, ownerManifestIdentity } = require('./lib/owner-manifest.cjs');
const { ContractProjector, RecordProjector, Losses } = require('./lib/projection.cjs');
const T = require('./lib/transform.cjs');
const { planAssets, DATABASE_ENTRY } = require('./lib/assets.cjs');

const COMPRESSED_MAGIC = Buffer.from([0, 0x52, 0x49, 0x53, 0x55, 0x53, 0x41, 0x56, 0x45, 0, 8]); // \0RISUSAVE\0\x08
const APP_ROOT = path.resolve(__dirname, '..', '..');

function parseArgs(argv) {
    const o = {
        source: path.join(process.env.LOCALAPPDATA || '', 'RisuNestData'),
        work: path.join(APP_ROOT, '.claude', 'import-test', 'work'),
        out: path.join(APP_ROOT, 'imports', 'risunest-for-risupost.bin'),
        report: null,
        reuseSnapshot: false,
        keepUnknownFields: true,
        projection: true,
        verify: true,
        overwrite: false,
    };
    for (let i = 2; i < argv.length; i++) {
        const a = argv[i];
        const next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
        if (a === '--source') o.source = next();
        else if (a === '--work') o.work = next();
        else if (a === '--out') o.out = next();
        else if (a === '--report') o.report = next();
        else if (a === '--reuse-snapshot') o.reuseSnapshot = true;
        else if (a === '--strict-projection') o.keepUnknownFields = false;
        else if (a === '--keep-unknown-fields') o.keepUnknownFields = true;
        else if (a === '--no-projection') o.projection = false;
        else if (a === '--no-verify') o.verify = false;
        else if (a === '--overwrite') o.overwrite = true;
        else if (a === '--db-only') o.dbOnly = true;
        else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(__filename, 'utf-8').split('*/')[0]); process.exit(0); }
        else throw new Error(`unknown option ${a}`);
    }
    o.source = path.resolve(o.source);
    o.work = path.resolve(o.work);
    o.out = path.resolve(o.out);
    o.report = path.resolve(o.report || o.out.replace(/\.bin$/i, '') + '.report.json');
    return o;
}

function inside(child, parent) {
    const rel = path.relative(parent, child);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function log(...args) { console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...args); }

async function snapshot(sourceFile, targetFile) {
    const src = new Database(sourceFile, { readonly: true, fileMustExist: true });
    try {
        if (fs.existsSync(targetFile)) fs.rmSync(targetFile);
        await src.backup(targetFile);
    } finally {
        src.close();
    }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const countBy = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
const mapToObject = (m) => Object.fromEntries([...m].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));

/** Streams MessagePack into a gzip file, draining between records. */
class GzipDatabaseFile {
    constructor(file) {
        this.file = file;
        this.out = fs.createWriteStream(file, { flags: 'w' });
        this.out.write(COMPRESSED_MAGIC);
        this.gzip = zlib.createGzip({ level: zlib.constants.Z_DEFAULT_COMPRESSION });
        this.gzip.pipe(this.out);
        this.sink = new ChunkSink();
        this.mp = new MsgpackWriter(this.sink);
        this.decodedBytes = 0;
    }
    async drain() {
        if (!this.sink.length) return;
        const buf = this.sink.take();
        this.decodedBytes += buf.length;
        if (!this.gzip.write(buf)) await once(this.gzip, 'drain');
    }
    async finish() {
        await this.drain();
        const done = once(this.out, 'finish');
        this.gzip.end();
        await done;
        return fs.statSync(this.file).size;
    }
}

async function main() {
    const opt = parseArgs(process.argv);
    const started = Date.now();
    if (inside(opt.work, opt.source) || inside(opt.out, opt.source) || inside(opt.report, opt.source)) {
        throw new Error('work/out/report must not be inside the RisuNest data folder');
    }
    if (fs.existsSync(opt.out) && !opt.overwrite) throw new Error(`${opt.out} exists (use --overwrite)`);
    fs.mkdirSync(opt.work, { recursive: true });
    fs.mkdirSync(path.dirname(opt.out), { recursive: true });

    const objectsDir = path.join(opt.source, 'assets', 'objects');
    const objectPath = (hash) => path.join(objectsDir, hash.slice(0, 2), hash.slice(2));
    const snapshotFile = path.join(opt.work, 'persistent.snapshot.sqlite');
    const deviceSnapshotFile = path.join(opt.work, 'device.snapshot.sqlite');
    if (!opt.reuseSnapshot || !fs.existsSync(snapshotFile)) {
        log('snapshotting persistent.sqlite (read-only source, online backup)…');
        await snapshot(path.join(opt.source, 'persistent', 'persistent.sqlite'), snapshotFile);
        if (fs.existsSync(path.join(opt.source, 'persistent', 'device.sqlite'))) {
            await snapshot(path.join(opt.source, 'persistent', 'device.sqlite'), deviceSnapshotFile);
        }
    }
    const db = new Database(snapshotFile, { readonly: true, fileMustExist: true });

    const report = {
        tool: 'tools/risunest-to-pocketrisu/convert.cjs',
        basedOn: 'RisuNest app-v1.4.1 compatible_export.rs (PocketRisu target)',
        createdAt: new Date().toISOString(),
        options: { keepUnknownFields: opt.keepUnknownFields, projection: opt.projection, verify: opt.verify },
        source: {}, output: {}, written: {}, skipped: {}, notRepresentable: {}, conversions: {}, mismatches: {}, warnings: [],
    };

    const meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
    const generation = JSON.parse(meta.activeGeneration);
    const genState = db.prepare('SELECT state FROM generations WHERE id=?').get(generation)?.state;
    report.source = { revision: Number(meta.currentRevision), generation, generationState: genState };
    if (genState !== 'active') report.warnings.push(`generation state is ${genState}`);

    // ── Source rows ────────────────────────────────────────────────────────
    const characterRows = db.prepare('SELECT character_id, configured_index, trashed, name, archived_object FROM characters WHERE generation=? ORDER BY configured_index ASC').all(generation);
    const characterIds = new Set(characterRows.map((r) => r.character_id));
    const counts = {
        characters: characterRows.length,
        archivedCharacters: characterRows.filter((r) => r.archived_object !== null).length,
        trashedCharacters: characterRows.filter((r) => r.trashed).length,
        conversations: db.prepare('SELECT count(*) n FROM conversations WHERE generation=?').get(generation).n,
        messages: db.prepare('SELECT count(*) n FROM messages WHERE generation=?').get(generation).n,
        botPresets: db.prepare('SELECT count(*) n FROM bot_presets WHERE generation=?').get(generation).n,
        pluginStorageValues: db.prepare('SELECT count(*) n FROM plugin_storage WHERE generation=?').get(generation).n,
        assetAliases: db.prepare("SELECT count(*) n FROM asset_aliases WHERE generation=? AND kind='asset'").get(generation).n,
        inlayAliases: db.prepare("SELECT count(*) n FROM asset_aliases WHERE generation=? AND kind='inlay'").get(generation).n,
        assetObjects: db.prepare('SELECT count(*) n FROM asset_objects').get().n,
        ownerHeads: db.prepare('SELECT count(*) n FROM asset_owner_heads WHERE generation=?').get(generation).n,
    };
    report.source.counts = counts;

    const orphanConversations = db.prepare('SELECT c.character_id, c.conversation_id FROM conversations c LEFT JOIN characters p ON p.generation=c.generation AND p.character_id=c.character_id WHERE c.generation=? AND p.character_id IS NULL').all(generation);
    const orphanMessages = db.prepare('SELECT count(*) n FROM messages m LEFT JOIN conversations c ON c.generation=m.generation AND c.character_id=m.character_id AND c.conversation_id=m.conversation_id WHERE m.generation=? AND c.conversation_id IS NULL').get(generation).n;
    report.skipped.orphanConversations = { count: orphanConversations.length, ids: orphanConversations.map((r) => `${r.character_id}/${r.conversation_id}`) };
    report.skipped.orphanMessages = { count: orphanMessages };

    const rootValue = JSON.parse(db.prepare('SELECT value FROM root WHERE generation=?').get(generation).value);

    // ── Assets: presence on disk ────────────────────────────────────────────
    log('listing asset aliases and checking object files…');
    const aliasRows = db.prepare('SELECT logical_key, object_hash, kind, size, mime, name, ext, inlay_type, width, height, metadata FROM asset_aliases WHERE generation=?').all(generation);
    const aliases = []; const missingObjects = []; const sizeMismatch = [];
    for (const r of aliasRows) {
        const alias = {
            key: r.logical_key, objectHash: r.object_hash, kind: r.kind, size: r.size, mime: r.mime, name: r.name, ext: r.ext,
            inlayType: r.inlay_type, width: r.width, height: r.height, metadata: (() => { try { return JSON.parse(r.metadata); } catch { return {}; } })(),
        };
        if (!alias.objectHash) { missingObjects.push(alias.key); continue; }
        let st = null;
        try { st = fs.statSync(objectPath(alias.objectHash)); } catch { /* missing */ }
        if (!st) { missingObjects.push(alias.key); continue; }
        if (st.size !== alias.size) { sizeMismatch.push(alias.key); alias.size = st.size; }
        aliases.push(alias);
    }
    report.skipped.aliasesWithoutLocalObject = { count: missingObjects.length, keys: missingObjects.slice(0, 200) };
    report.mismatches.aliasSizeDiffersFromFile = { count: sizeMismatch.length, keys: sizeMismatch.slice(0, 200) };

    // ── Owner manifests ─────────────────────────────────────────────────────
    const ownerRows = db.prepare('SELECT owner_kind, owner_locator, present, manifest_hash, entry_count FROM asset_owner_heads WHERE generation=?').all(generation);
    const validOwners = []; const orphanOwners = []; const badOwners = [];
    const characterDetailCache = new Map();
    const loadCharacterDetail = (id) => {
        if (!characterDetailCache.has(id)) {
            const row = db.prepare('SELECT detail FROM characters WHERE generation=? AND character_id=?').get(generation, id);
            characterDetailCache.set(id, row ? JSON.parse(row.detail) : null);
        }
        return characterDetailCache.get(id);
    };
    const findOwnerTarget = (row, rootObject = rootValue) => {
        if (row.owner_kind === 'character-additional-assets') {
            if (!characterIds.has(row.owner_locator)) return null;
            return { holder: loadCharacterDetail(row.owner_locator), property: 'additionalAssets' };
        }
        if (row.owner_kind === 'root-module-assets') {
            const m = (Array.isArray(rootObject.modules) ? rootObject.modules : []).find((x) => x && x.id === row.owner_locator);
            return m ? { holder: m, property: 'assets' } : null;
        }
        if (row.owner_kind === 'persona-embedded-module-assets') {
            const loc = (() => { try { return JSON.parse(row.owner_locator); } catch { return null; } })();
            const personaId = loc?.personaId ?? loc?.persona_id; const moduleId = loc?.moduleId ?? loc?.module_id;
            const p = (Array.isArray(rootObject.personas) ? rootObject.personas : []).find((x) => x && x.id === personaId);
            const m = p?.embeddedModule;
            return m && m.id === moduleId ? { holder: m, property: 'assets' } : null;
        }
        return null;
    };
    for (const row of ownerRows) {
        const ident = { ownerKind: row.owner_kind, ownerLocator: row.owner_locator, entryCount: row.entry_count };
        const target = findOwnerTarget(row);
        if (!target) {
            // The exact condition behind "owner manifest character occurrence does not exist".
            let payloadsAliased = null;
            if (row.present && row.manifest_hash) {
                try {
                    const entries = decodeOwnerManifest(fs.readFileSync(objectPath(row.manifest_hash)));
                    const aliasHash = new Map(aliases.map((a) => [a.key, a.objectHash]));
                    payloadsAliased = entries.filter((e) => aliasHash.get(e.tuple[1]) === e.payloadHash).length;
                } catch { /* reported as null */ }
            }
            orphanOwners.push({ ...ident, payloadsStillExportedAsAliases: payloadsAliased });
            continue;
        }
        if (!row.present) {
            if (Object.prototype.hasOwnProperty.call(target.holder, target.property)) badOwners.push({ ...ident, problem: 'property present but head says absent' });
            continue;
        }
        let entries;
        try {
            const bytes = fs.readFileSync(objectPath(row.manifest_hash));
            if (ownerManifestIdentity(bytes) !== row.manifest_hash) throw new Error('manifest hash mismatch');
            entries = decodeOwnerManifest(bytes);
            if (entries.length !== row.entry_count) throw new Error('entry count mismatch');
        } catch (error) {
            badOwners.push({ ...ident, problem: `manifest unreadable: ${error.message}` });
            continue;
        }
        const tuples = target.holder[target.property];
        const allowTrailing = row.owner_kind !== 'character-additional-assets';
        const matches = Array.isArray(tuples) && tuples.length === entries.length && tuples.every((t, i) => Array.isArray(t)
            && (allowTrailing ? t.length >= 3 : t.length === 3) && t.slice(0, 3).every((v, k) => v === entries[i].tuple[k]));
        if (!matches) { badOwners.push({ ...ident, problem: 'manifest tuples differ from stored tuples; stored tuples kept' }); continue; }
        validOwners.push({ ...ident, entries, target });
    }
    report.skipped.orphanOwnerHeads = {
        count: orphanOwners.length,
        note: 'asset_owner_heads rows whose owner no longer exists (character rows deleted; their ["exists","character",id] LWW keys are retired). RisuNest export stops on the first one with "owner manifest character occurrence does not exist". Skipped here; their payloads stay in the backup only as ordinary asset aliases.',
        items: orphanOwners,
    };
    report.mismatches.ownerHeadsKeptAsStored = { count: badOwners.length, items: badOwners };

    log(`planning ${aliases.length} asset entries, ${validOwners.length} owner manifests…`);
    const plan = planAssets(aliases, validOwners);
    for (const e of plan.entries) {
        if (e.kind === 'owner-asset') {
            try { e.size = fs.statSync(objectPath(e.objectHash)).size; } catch { e.missing = true; }
        }
    }
    plan.entries = plan.entries.filter((e) => !e.missing);
    const inventory = new Set(plan.entries.map((e) => e.name));
    const assetLosses = new Losses();
    for (const [c, n] of plan.losses) assetLosses.add(c, n);
    const ownerKeysFor = (kind, locator) => plan.ownerReplacements.get(`${kind}\0${locator}`);
    const applyOwnerKeys = (holder, property, keys) => {
        if (!keys) return;
        holder[property].forEach((tuple, i) => { tuple[1] = keys[i]; });
    };

    // ── Projection setup ────────────────────────────────────────────────────
    const contract = ContractProjector.load(undefined, { keepUnknownFields: opt.keepUnknownFields });
    const projector = new RecordProjector(contract);
    projector.setPersonas(rootValue);
    const project = (type, value, owner) => (opt.projection ? projector.project(type, value, owner).value : value);
    const recordLosses = projector.losses;

    // Reference bookkeeping (declared asset fields).
    const missingRefs = new Map();
    const checkAssetRefs = (value, owner) => {
        T.visitAssetFields(value, (field, v) => {
            if (typeof v === 'string' && v.startsWith('assets/') && !inventory.has(v.slice(7))) countBy(missingRefs, `${owner} ${field}`);
        });
    };

    // ── Database ────────────────────────────────────────────────────────────
    const dbFile = path.join(opt.work, 'compatible-database.risudat');
    const gz = new GzipDatabaseFile(dbFile);
    const mp = gz.mp;

    const presetRows = db.prepare('SELECT preset_id, configured_index, value FROM bot_presets WHERE generation=? ORDER BY configured_index, preset_id').all(generation);
    const presetValues = presetRows.map((r) => JSON.parse(r.value));
    const toggleNames = new Set(presetValues.map((p) => p?.name).filter((n) => typeof n === 'string'));
    for (const toggle of Array.isArray(rootValue.togglePresets) ? rootValue.togglePresets : []) {
        if (typeof toggle?.promptPresetName === 'string' && toggle.promptPresetName && !toggleNames.has(toggle.promptPresetName)) recordLosses.add('toggle-preset-prompt-name-unmatched', 1);
    }

    const authorNotes = T.authorNotePresetTexts(rootValue);
    let root = structuredClone(rootValue);
    T.deriveIdentityRoot(root, presetValues);
    for (const owner of validOwners) {
        if (owner.ownerKind === 'character-additional-assets') continue;
        const target = findOwnerTarget({ owner_kind: owner.ownerKind, owner_locator: owner.ownerLocator }, root);
        if (target) applyOwnerKeys(target.holder, target.property, ownerKeysFor(owner.ownerKind, owner.ownerLocator));
    }
    const removedRootKeys = [];
    for (const key of ['characters', 'botPresets', 'pluginCustomStorage', 'account', '__directory']) {
        if (Object.prototype.hasOwnProperty.call(root, key)) { removedRootKeys.push(key); delete root[key]; }
    }
    T.rewriteAssets(root, plan.replacements);
    root = project('DataBase', root, 'root');
    checkAssetRefs(root, 'root');
    mp.mapHeader(Object.keys(root).filter((k) => root[k] !== undefined).length + 3);
    mp.pairs(root);
    await gz.drain();

    // characters
    log('writing characters, chats and messages…');
    mp.string('characters');
    mp.arrayHeader(characterRows.length);
    const written = { characters: 0, archivedCharactersIncluded: 0, conversations: 0, messages: 0, botPresets: 0, pluginStorageValues: 0 };
    const pageCheck = { conversationsChecked: 0, messagesEqual: 0, messagesDiffer: [], countDiffers: [] };
    const missingInlays = new Map();
    const perCharacter = [];
    const msgStmt = db.prepare('SELECT message_index, value FROM messages WHERE generation=? AND character_id=? AND conversation_id=? ORDER BY message_index ASC');
    const pageIdx = db.prepare('SELECT page_start, message_count, hash FROM message_page_indexes WHERE generation=? AND character_id=? AND conversation_id=? ORDER BY page_start');
    const pageObj = db.prepare('SELECT body FROM message_page_objects WHERE hash=?');
    for (const row of characterRows) {
        const id = row.character_id;
        let character = structuredClone(loadCharacterDetail(id));
        characterDetailCache.delete(id);
        const keys = ownerKeysFor('character-additional-assets', id);
        if (keys) applyOwnerKeys(character, 'additionalAssets', keys);
        delete character.chats;
        T.rewriteAssets(character, plan.replacements);
        character = project('character', character, `character:${id}`);
        checkAssetRefs(character, `character:${id}`);
        if (row.archived_object !== null) written.archivedCharactersIncluded++;
        const convRows = db.prepare('SELECT conversation_id, detail FROM conversations WHERE generation=? AND character_id=? ORDER BY configured_index ASC').all(generation, id);
        mp.mapHeader(Object.keys(character).filter((k) => character[k] !== undefined).length + 1);
        mp.pairs(character);
        mp.string('chats');
        mp.arrayHeader(convRows.length);
        let charMessages = 0;
        for (const conv of convRows) {
            let chat = JSON.parse(conv.detail);
            if (T.materializeAuthorNote(chat, authorNotes)) recordLosses.add('converted-author-note-preset', 1);
            const recovery = chat.rerollRecovery;
            delete chat.rerollRecovery;
            delete chat.message;
            chat = project('Chat', chat, `chat:${id}/${conv.conversation_id}`);
            const rows = msgStmt.all(generation, id, conv.conversation_id);
            let messages = rows.map((r) => JSON.parse(r.value));
            // Cross-check against the content-addressed message pages.
            const pages = pageIdx.all(generation, id, conv.conversation_id);
            const pageMessages = [];
            for (const p of pages) {
                const body = pageObj.get(p.hash);
                if (!body) { pageCheck.countDiffers.push(`${id}/${conv.conversation_id} (page ${p.hash} missing)`); continue; }
                const parsed = JSON.parse(body.body.toString('utf-8'));
                pageMessages.push(...(Array.isArray(parsed.messages) ? parsed.messages : []));
            }
            pageCheck.conversationsChecked++;
            if (pageMessages.length !== messages.length) {
                pageCheck.countDiffers.push(`${id}/${conv.conversation_id} rows=${messages.length} pages=${pageMessages.length}`);
            } else {
                messages.forEach((m, i) => {
                    if (T.canonicalJson(m) === T.canonicalJson(pageMessages[i])) pageCheck.messagesEqual++;
                    else pageCheck.messagesDiffer.push(`${id}/${conv.conversation_id}#${i}`);
                });
            }
            messages = T.recoverMessages(messages, recovery, recordLosses);
            mp.mapHeader(Object.keys(chat).filter((k) => chat[k] !== undefined).length + 1);
            mp.pairs(chat);
            mp.string('message');
            mp.arrayHeader(messages.length);
            for (let message of messages) {
                T.pocketSwipes(message, recordLosses);
                T.rewriteMessageReferences(message, plan.inlayReplacements);
                for (const key of ['data', 'swipes']) {
                    const texts = typeof message[key] === 'string' ? [message[key]] : Array.isArray(message[key]) ? message[key] : [];
                    for (const t of texts) {
                        if (typeof t !== 'string') continue;
                        for (const ref of T.inlayReferences(t)) {
                            if (!inventory.has(`inlay_sidecar/${ref}`)) countBy(missingInlays, `${id}/${conv.conversation_id}`);
                        }
                    }
                }
                message = project('Message', message, `message:${id}/${conv.conversation_id}`);
                mp.value(message);
                written.messages++;
                charMessages++;
            }
            written.conversations++;
            await gz.drain();
        }
        written.characters++;
        perCharacter.push({ id, name: row.name, conversations: convRows.length, messages: charMessages, archived: row.archived_object !== null, trashed: !!row.trashed });
        await gz.drain();
    }

    // botPresets
    mp.string('botPresets');
    const presetOrdered = db.prepare('SELECT preset_id, value FROM bot_presets WHERE generation=? ORDER BY configured_index ASC').all(generation);
    mp.arrayHeader(presetOrdered.length);
    for (const r of presetOrdered) {
        let value = JSON.parse(r.value);
        T.rewriteAssets(value, plan.replacements);
        value = project('botPreset', value, `preset:${r.preset_id}`);
        checkAssetRefs(value, `preset:${r.preset_id}`);
        mp.value(value);
        written.botPresets++;
    }
    await gz.drain();

    // pluginCustomStorage: one value per key. RisuNest drops every key two
    // owners hold; here the lowest-ordinal value is kept and the rest reported.
    const pluginRows = db.prepare('SELECT owner, storage_key, ordinal, value FROM plugin_storage WHERE generation=? ORDER BY ordinal ASC').all(generation);
    const byKey = new Map();
    const collisions = [];
    for (const r of pluginRows) {
        if (byKey.has(r.storage_key)) { collisions.push({ key: r.storage_key, owner: r.owner, keptOwner: byKey.get(r.storage_key).owner }); continue; }
        byKey.set(r.storage_key, r);
    }
    const isIndexKey = (k) => /^(0|[1-9][0-9]*)$/.test(k) && Number(k) < 4294967295;
    const pluginOrdered = [...byKey.values()].sort((a, b) => {
        const ia = isIndexKey(a.storage_key); const ib = isIndexKey(b.storage_key);
        if (ia !== ib) return ia ? -1 : 1;
        if (ia) return Number(a.storage_key) - Number(b.storage_key);
        return a.ordinal - b.ordinal;
    });
    mp.string('pluginCustomStorage');
    mp.mapHeader(pluginOrdered.length);
    const pluginOwners = new Map();
    for (const r of pluginOrdered) {
        const value = T.rewritePlugin(JSON.parse(r.value), plan.replacements, () => recordLosses.add('opaque-plugin-reference', 1));
        mp.string(r.storage_key);
        mp.value(value);
        written.pluginStorageValues++;
        countBy(pluginOwners, r.owner === '\u0000unowned' ? '(unowned)' : r.owner);
    }
    const dbCompressed = await gz.finish();
    report.output.databaseEntry = { compressedBytes: dbCompressed, decodedBytes: gz.decodedBytes };
    report.conversions.pluginStorageCollisions = { count: collisions.length, items: collisions };
    report.written.pluginStorageByOwner = mapToObject(pluginOwners);

    // ── Archive ─────────────────────────────────────────────────────────────
    log(`writing ${plan.entries.length} attachment entries + database…`);
    if (fs.existsSync(opt.out) && opt.overwrite) fs.rmSync(opt.out);
    const partial = `${opt.out}.part`;
    if (fs.existsSync(partial)) fs.rmSync(partial);
    const frames = FrameWriter.toFile(partial);
    let assetBytes = 0; let assetFiles = 0; let inlayFiles = 0; let sidecars = 0; let metas = 0;
    const hashMismatch = [];
    let progressAt = Date.now();
    for (const e of opt.dbOnly ? [] : plan.entries) {
        if (e.json) {
            await frames.addBuffer(e.name, Buffer.from(JSON.stringify(e.json), 'utf-8'));
            if (e.kind === 'inlay_sidecar') sidecars++; else metas++;
            continue;
        }
        const sha = await frames.addFile(e.name, objectPath(e.objectHash), e.size);
        if (opt.verify && sha !== e.objectHash) hashMismatch.push(e.aliasKey || e.name);
        assetBytes += e.size;
        if (e.kind === 'inlay') inlayFiles++; else assetFiles++;
        if (Date.now() - progressAt > 15000) {
            progressAt = Date.now();
            log(`  ${assetFiles + inlayFiles} files, ${(frames.bytes / 2 ** 30).toFixed(2)} GiB`);
        }
    }
    await frames.addFile(DATABASE_ENTRY, dbFile);
    const result = await frames.close();
    fs.renameSync(partial, opt.out);
    fs.rmSync(dbFile);

    report.output = {
        ...report.output,
        file: opt.out,
        bytes: result.bytes,
        sha256: result.sha256,
        entries: result.entries,
        entryOrder: 'asset files (alias key order), owner-only payloads, then database.risudat last — as RisuNest writes it',
    };
    report.written = {
        ...report.written,
        ...written,
        assetFiles,
        assetBytes,
        inlayFiles,
        inlaySidecars: sidecars,
        inlayMeta: metas,
        ownerTuplesPointingAtExistingAliases: plan.ownerDeduplicated,
        ownerPayloadsAddedAsNewEntries: plan.ownerNewEntries,
        modules: Array.isArray(root.modules) ? root.modules.length : 0,
        personas: Array.isArray(root.personas) ? root.personas.length : 0,
        perCharacter,
    };
    report.mismatches.assetBodyHashMismatch = { count: hashMismatch.length, keys: hashMismatch.slice(0, 200) };
    report.mismatches.messagePagesVsMessageRows = {
        conversationsChecked: pageCheck.conversationsChecked,
        messagesEqual: pageCheck.messagesEqual,
        messagesDiffer: pageCheck.messagesDiffer.length,
        messagesDifferIds: pageCheck.messagesDiffer.slice(0, 100),
        countDiffers: pageCheck.countDiffers,
        note: 'messages rows are what RisuNest exports; pages are its sync encoding. Compared with sorted keys.',
    };
    report.mismatches.assetReferencesWithoutFile = { count: [...missingRefs.values()].reduce((a, b) => a + b, 0), byOwnerAndField: mapToObject(missingRefs) };
    report.mismatches.inlayReferencesWithoutFile = { count: [...missingInlays.values()].reduce((a, b) => a + b, 0), byConversation: mapToObject(missingInlays) };
    report.conversions.recordLosses = recordLosses.toObject();
    report.conversions.attachmentLosses = assetLosses.toObject();
    report.conversions.assetPathsRemapped = plan.replacements.size;
    report.conversions.inlayIdsRemapped = plan.inlayReplacements.size;
    report.conversions.rootKeysRemoved = removedRootKeys;
    report.conversions.projectionRejectionsKeptUnprojected = projector.rejections;
    report.conversions.fieldsNotInPocketContract = {
        action: opt.projection ? (opt.keepUnknownFields ? 'kept (default; --strict-projection drops them like RisuNest)' : 'dropped (--strict-projection, RisuNest behavior)') : 'kept (projection off)',
        byFieldName: mapToObject(projector.losses.fields),
    };

    // ── What a PocketRisu .bin cannot carry ─────────────────────────────────
    if (fs.existsSync(deviceSnapshotFile)) {
        const dv = new Database(deviceSnapshotFile, { readonly: true, fileMustExist: true });
        try {
            const local = dv.prepare('SELECT owner, count(*) n, sum(byte_size) b FROM plugin_device_storage WHERE tombstone=0 GROUP BY owner').all();
            report.notRepresentable.devicePluginStorage = {
                note: 'RisuNest device-local plugin storage (device.sqlite plugin_device_storage). Neither RisuNest export nor the .bin format carries it.',
                byOwner: Object.fromEntries(local.map((r) => [r.owner, { values: r.n, bytes: r.b }])),
            };
            report.notRepresentable.hypaEmbeddingCache = { rows: dv.prepare('SELECT count(*) n FROM hypa_embeddings WHERE tombstone=0').get().n };
        } finally { dv.close(); }
    }
    report.notRepresentable.syncState = 'lww_* / snapshot_* / external_storage_* / server_sync_state tables are RisuNest sync bookkeeping and are not exported.';

    // Unreferenced aliases (informational): any "assets/<name>" substring in any record.
    const referenced = new Set();
    const collect = (text) => { for (const m of text.matchAll(/assets\/[^"'\s\\)<>]+/g)) referenced.add(m[0]); };
    collect(db.prepare('SELECT value FROM root WHERE generation=?').get(generation).value);
    for (const r of db.prepare('SELECT detail FROM characters WHERE generation=?').iterate(generation)) collect(r.detail);
    for (const r of db.prepare('SELECT detail FROM conversations WHERE generation=?').iterate(generation)) collect(r.detail);
    for (const r of db.prepare('SELECT value FROM messages WHERE generation=?').iterate(generation)) collect(r.value);
    for (const r of db.prepare('SELECT value FROM bot_presets WHERE generation=?').iterate(generation)) collect(r.value);
    for (const r of db.prepare('SELECT value FROM plugin_storage WHERE generation=?').iterate(generation)) collect(r.value);
    let unrefCount = 0; let unrefBytes = 0;
    for (const a of aliases) if (a.kind === 'asset' && !referenced.has(a.key)) { unrefCount++; unrefBytes += a.size; }
    report.source.assetAliasesNotReferencedByAnyRecord = {
        count: unrefCount, bytes: unrefBytes,
        note: 'Exported anyway, as RisuNest exports every alias. Mostly assets of deleted characters.',
    };

    report.elapsedSeconds = Math.round((Date.now() - started) / 1000);
    db.close();
    fs.writeFileSync(opt.report, `${JSON.stringify(report, null, 2)}\n`);
    log(`done: ${opt.out} (${result.bytes} bytes, sha256 ${result.sha256})`);
    log(`report: ${opt.report}`);
}

if (require.main === module) {
    main().catch((error) => {
        console.error(error && error.stack ? error.stack : error);
        process.exit(1);
    });
}

module.exports = { parseArgs, GzipDatabaseFile, COMPRESSED_MAGIC };
