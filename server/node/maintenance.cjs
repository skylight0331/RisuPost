'use strict';

// Data care: backup self-test, unused asset/inlay cleanup with a preview, and
// the full cleanup that follows emptying the trash. Server internals are
// passed in by server.cjs (install()); the pure planning helpers are exported
// for maintenance.test.ts.
//
// Device sync never propagates asset deletions — every device clears its own
// unreferenced files — so everything here decides only from this device's
// data and deletes only what this device's data no longer references.

const fs = require('fs/promises');

const SELFTEST_LAST_KEY = 'config/maintenance/backup-selftest-last';
const SELFTEST_SETTINGS_KEY = 'config/maintenance/backup-selftest-settings';
const SELFTEST_DEFAULTS = Object.freeze({ enabled: true, intervalHours: 24 });
const SELFTEST_CHECK_MS = 10 * 60 * 1000;
const SELFTEST_BOOT_DELAY_MS = 3 * 60 * 1000;
// Trash cleanup: files touched this recently may belong to a save that has
// not reached the server yet; they are left for the regular orphan cleanup.
const TRASH_PURGE_GRACE_MS = 10 * 60 * 1000;
const INLAY_REF_RE = /\{\{(?:inlay|inlayed|inlayeddata)::(.+?)\}\}/g;
const ASSET_NAME_RE = /^[\w-]+\.\w+$/;

// ── Pure helpers ────────────────────────────────────────────────────────────

function basename(s) {
    if (!s) return '';
    return String(s).replace(/\\/g, '/').split('/').pop();
}

/** Adds every `{{inlay::id}}`-style id found in any string under `value`. */
function collectInlayRefsDeep(value, out = new Set()) {
    const stack = [value];
    const seen = new Set();
    while (stack.length > 0) {
        const v = stack.pop();
        if (typeof v === 'string') {
            if (!v.includes('{{inlay')) continue;
            INLAY_REF_RE.lastIndex = 0;
            let m;
            while ((m = INLAY_REF_RE.exec(v)) !== null) out.add(m[1]);
        } else if (v && typeof v === 'object') {
            if (seen.has(v)) continue;
            seen.add(v);
            if (ArrayBuffer.isView(v)) continue;
            if (Array.isArray(v)) { for (const item of v) stack.push(item); }
            else { for (const key of Object.keys(v)) stack.push(v[key]); }
        }
    }
    return out;
}

/**
 * Unreferenced asset rows. `assets` = [{ key, size }], `keep` = Set of
 * basenames. Rows touched within `graceMs` are reported as `recent`, never
 * as victims.
 */
function planAssetCleanup({ assets, keep, now = Date.now(), graceMs = 0, getUpdatedAt = () => 0, only = null }) {
    const victims = [];
    const recent = [];
    for (const it of assets) {
        const name = basename(it.key);
        if (keep.has(name)) continue;
        if (only && !only.has(name)) continue;
        if (graceMs > 0 && now - Number(getUpdatedAt(it.key) || 0) <= graceMs) { recent.push(it); continue; }
        victims.push(it);
    }
    return { victims, recent, bytes: sumSize(victims), recentBytes: sumSize(recent) };
}

/** Same as planAssetCleanup for inlay files: [{ id, size, mtimeMs }]. */
function planInlayCleanup({ files, keep, now = Date.now(), graceMs = 0, only = null }) {
    const victims = [];
    const recent = [];
    for (const f of files) {
        if (keep.has(f.id)) continue;
        if (only && !only.has(f.id)) continue;
        if (graceMs > 0 && now - Number(f.mtimeMs || 0) <= graceMs) { recent.push(f); continue; }
        victims.push(f);
    }
    return { victims, recent, bytes: sumSize(victims), recentBytes: sumSize(recent) };
}

// ── Archive index inlay references ──────────────────────────────────────────
// archive-meta `inlayRefs` counts chat messages only (inlay explorer). Data
// care keeps an inlay while anything references it, so a deactivated or
// trashed character needs the same whole-character walk a live one gets:
// `inlayRefsAll` (version 2). Rows written before it are upgraded from their
// payload the first time a cleanup plans (upgradeArchiveMetas).
const ARCHIVE_INLAY_REFS_VERSION = 2;

/** Index fields for one full (legacy-shaped) character, chats included. */
function archiveInlayRefsFields(character) {
    return {
        inlayRefsAll: Array.from(collectInlayRefsDeep(character)).sort(),
        inlayRefsVersion: ARCHIVE_INLAY_REFS_VERSION,
    };
}

function hasFullInlayRefs(meta) {
    return meta?.inlayRefsVersion === ARCHIVE_INLAY_REFS_VERSION && Array.isArray(meta.inlayRefsAll);
}

/** Inlay ids an index row vouches for, or null when it carries none. */
function archiveInlayIds(meta) {
    const ids = new Set();
    const refs = meta?.inlayRefs;
    const hasChatRefs = !!refs && typeof refs === 'object';
    if (hasChatRefs) for (const [id, count] of Object.entries(refs)) if (typeof count === 'number' && count > 0) ids.add(id);
    const hasFull = hasFullInlayRefs(meta);
    if (!hasChatRefs && !hasFull) return null;
    if (hasFull) {
        for (const id of meta.inlayRefsAll) if (typeof id === 'string') ids.add(id);
    }
    return [...ids];
}

/**
 * Brings every index row to version 2 from its payload. A row whose payload
 * does not decode is reported in `unreadable` (its references are unknown, so
 * the caller deletes no inlay this run); a row with no payload is left as is.
 */
async function upgradeArchiveMetas(metas, { decode, writeMeta, assetRefsOf }) {
    const out = [];
    const unreadable = [];
    let upgraded = 0;
    for (const meta of metas) {
        if (hasFullInlayRefs(meta)) { out.push(meta); continue; }
        let decoded;
        try {
            decoded = await decode(meta.chaId, meta.archivedAt);
        } catch (e) {
            unreadable.push({ chaId: meta.chaId, archivedAt: meta.archivedAt, name: meta.name || '', error: e?.message || String(e) });
            out.push(meta);
            continue;
        }
        const character = decoded?.payload?.character;
        if (!character) { out.push(meta); continue; }
        const next = {
            ...meta,
            assetRefs: Array.from(new Set([...(Array.isArray(meta.assetRefs) ? meta.assetRefs : []), ...assetRefsOf(character)])),
            ...archiveInlayRefsFields(character),
        };
        writeMeta(next);
        upgraded++;
        out.push(next);
    }
    return { metas: out, unreadable, upgraded };
}

function sumSize(list) {
    return list.reduce((sum, it) => sum + (Number(it.size) || 0), 0);
}

/**
 * Which of `chaIds` may be purged: only characters that are in the trash
 * (a stub with `trashedAt`, a legacy live character with `trashTime`), or
 * whose stub is already gone while rows remain. Anything active is skipped.
 */
function planTrashTargets({ chaIds, characters, stubs, hasLeftoverRows = () => false }) {
    const targets = [];
    const skipped = [];
    const seen = new Set();
    for (const chaId of Array.isArray(chaIds) ? chaIds : []) {
        if (typeof chaId !== 'string' || !chaId || seen.has(chaId)) continue;
        seen.add(chaId);
        const stub = stubs.find((s) => s?.chaId === chaId);
        const index = characters.findIndex((c) => c?.chaId === chaId);
        const live = index >= 0 ? characters[index] : null;
        if (stub && live) skipped.push({ chaId, reason: 'conflict' });
        else if (stub) {
            if (Number.isFinite(stub.trashedAt) && stub.trashedAt > 0) targets.push({ chaId, kind: 'archived', stub });
            else skipped.push({ chaId, reason: 'not-trashed' });
        } else if (live) {
            if (live.trashTime) targets.push({ chaId, kind: 'live', character: live, index });
            else skipped.push({ chaId, reason: 'not-trashed' });
        } else if (hasLeftoverRows(chaId)) targets.push({ chaId, kind: 'leftover' });
        else skipped.push({ chaId, reason: 'not-found' });
    }
    return { targets, skipped };
}

/** The database as it will look once the targets are gone (indices kept). */
function buildKeepDb(dbObj, targetIds, stubs) {
    return {
        ...dbObj,
        characters: (Array.isArray(dbObj?.characters) ? dbObj.characters : []).map((c) => (c && targetIds.has(c.chaId) ? null : c)),
        nodeOnlyArchivedCharacters: stubs.filter((s) => !targetIds.has(s.chaId)),
    };
}

/**
 * Asset and inlay references of archive index rows, skipping `excludeIds`.
 * Fails closed like addArchivedCharacterRefs: a stub the database still
 * points at must have its index and payload, and every index row must carry
 * inlay counts.
 */
function addArchiveKeepRefs({ metas, stubs, hasArchivePayload, excludeIds = new Set(), assets, inlays }) {
    const referenced = new Set(stubs.filter((s) => !excludeIds.has(s.chaId)).map((s) => `${s.chaId}/${s.archivedAt}`));
    const indexed = new Set();
    for (const meta of metas) {
        if (excludeIds.has(meta.chaId)) continue;
        const rowId = `${meta.chaId}/${meta.archivedAt}`;
        indexed.add(rowId);
        if (referenced.has(rowId) && !hasArchivePayload(meta.chaId, meta.archivedAt)) {
            throw new Error(`deactivated character payload missing: ${meta.name || rowId}`);
        }
        for (const ref of meta.assetRefs || []) {
            const bn = basename(ref);
            if (bn) assets.add(bn);
        }
        if (inlays) {
            const ids = archiveInlayIds(meta);
            if (!ids) throw new Error(`archive index lacks inlay references: ${rowId}`);
            for (const id of ids) inlays.add(id);
        }
    }
    for (const rowId of referenced) {
        if (!indexed.has(rowId)) throw new Error(`deactivated character index missing: ${rowId}`);
    }
}

/** Referenced asset basenames that look like stored files but have no row. */
function findMissingAssetRefs(refs, assetNames) {
    const missing = [];
    for (const name of refs) {
        if (!ASSET_NAME_RE.test(name)) continue;
        if (!assetNames.has(name)) missing.push(name);
    }
    return missing;
}

/** Bytes encodeBackupEntry produces for one entry. */
function backupEntryBytes(name, size) {
    return 8 + Buffer.byteLength(name, 'utf-8') + size;
}

function clampIntervalHours(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return SELFTEST_DEFAULTS.intervalHours;
    return Math.max(1, Math.min(24 * 30, Math.round(n)));
}

// ── Install ─────────────────────────────────────────────────────────────────

function install(deps) {
    const {
        app, checkAuth, checkActiveSession, logger, progress,
        kvGet, kvSet, kvDel, kvList, kvListWithSizes, kvSize, kvGetUpdatedAt, sqliteDb, checkpointWal,
        decodeRisuSave, flushPendingDb, queueStorageOperation, ensureChatStore,
        getFullChatStore, isImportInProgress,
        buildFullExportDbValue, listInlayFiles, getInlaySidecarPath, listColdStorageBackupEntries, encodeBackupEntry,
        buildUncleanableSet, addLiveManifestRefs, addArchivedCharacterRefs, collectPluginStorageAssetRefs,
        archivedStubsOf, listArchiveMetas, hasArchivePayload, listArchivePayloadKeysFor, archiveMetaPrefix,
        decodeArchivePayload,
        listOrphanArchiveRows, purgeOrphanArchiveRows,
        computeAssetSweep, assetGraceMs, deleteInlayFile,
    } = deps;
    const DB_BLOB_KEY = 'database/database.bin';

    async function decodeLiveDb() {
        await flushPendingDb();
        const raw = kvGet(DB_BLOB_KEY);
        if (!raw) throw new Error('No database blob');
        const dbObj = await decodeRisuSave(raw);
        // A new install's `{}` placeholder: only safe while nothing could be
        // mistaken for unreferenced (same rule as isNewSaveWithNothingToSweep).
        if (dbObj && typeof dbObj === 'object' && !Array.isArray(dbObj) && !('characters' in dbObj)
            && kvList('assets/').length === 0 && kvList('archive/').length === 0) {
            return { ...dbObj, characters: [] };
        }
        if (!dbObj || typeof dbObj !== 'object' || !Array.isArray(dbObj.characters)) throw new Error('Database decode failed');
        return dbObj;
    }

    async function listInlayFilesWithStats() {
        const out = [];
        for (const entry of await listInlayFiles()) {
            let size = 0, mtimeMs = 0;
            try { const st = await fs.stat(entry.filePath); size = st.size; mtimeMs = st.mtimeMs; } catch { continue; }
            try { size += (await fs.stat(getInlaySidecarPath(entry.id))).size; } catch { /* no sidecar */ }
            out.push({ id: entry.id, size, mtimeMs });
        }
        return out;
    }

    function draftRefs(excludeIds) {
        const out = new Set();
        for (const key of kvList('drafts/')) {
            const chaId = key.slice('drafts/'.length).split('/')[0];
            if (excludeIds.has(chaId)) continue;
            try { collectInlayRefsDeep(Buffer.from(kvGet(key) || '').toString('utf-8'), out); } catch { /* unreadable draft */ }
        }
        return out;
    }

    // Inlays referenced by anything outside `excludeIds`: the persisted
    // database (chats included), the server chat store, archive index rows
    // and composer drafts.
    async function inlayKeepSet(keepDb, excludeIds, stubs) {
        await ensureChatStore();
        const keep = new Set();
        collectInlayRefsDeep(keepDb, keep);
        const store = getFullChatStore();
        if (store) {
            for (const [chaId, chats] of store) {
                if (excludeIds.has(chaId)) continue;
                collectInlayRefsDeep(Array.from(chats.values()), keep);
            }
        }
        addArchiveKeepRefs({ metas: listArchiveMetas(), stubs, hasArchivePayload, excludeIds, assets: new Set(), inlays: keep });
        for (const id of draftRefs(excludeIds)) keep.add(id);
        return keep;
    }

    function assetKeepSet(keepDb, excludeIds, stubs, assetRowCount) {
        const keep = buildUncleanableSet(keepDb);
        addLiveManifestRefs(keep, keepDb);
        if (excludeIds.size === 0) addArchivedCharacterRefs(keep, keepDb);
        else addArchiveKeepRefs({ metas: listArchiveMetas(), stubs, hasArchivePayload, excludeIds, assets: keep });
        const hasOwners = keepDb.characters.some(Boolean) || keepDb.nodeOnlyArchivedCharacters.length > 0;
        if (keep.size === 0 && assetRowCount > 0 && hasOwners) {
            throw new Error('Reference scan produced no references — refusing to purge');
        }
        for (const bn of collectPluginStorageAssetRefs()) keep.add(bn);
        return keep;
    }

    // Upgrades archive index rows to whole-character inlay references before
    // anything reads them; returns the rows whose payload did not decode.
    async function prepareArchiveMetas() {
        const { unreadable, upgraded } = await upgradeArchiveMetas(listArchiveMetas(), {
            decode: decodeArchivePayload,
            writeMeta: (meta) => kvSet(`${archiveMetaPrefix}${meta.chaId}/${meta.archivedAt}`, Buffer.from(JSON.stringify(meta), 'utf-8')),
            assetRefsOf: (character) => buildUncleanableSet({ characters: [character] }),
        });
        if (upgraded > 0) logger.info(`[DataCare] archive index upgraded: ${upgraded} row(s)`);
        for (const u of unreadable) logger.warn(`[DataCare] archive row unreadable, inlays kept this run: ${u.chaId}/${u.archivedAt}: ${u.error}`);
        return unreadable;
    }

    function blockedSummary(unreadable) {
        return { blocked: unreadable.length, blockedNames: unreadable.slice(0, 5).map((u) => u.name || u.chaId) };
    }

    // ── Unused asset / inlay cleanup ───────────────────────────────────────
    async function planOrphans() {
        const unreadable = await prepareArchiveMetas();
        const dbObj = await decodeLiveDb();
        const stubs = archivedStubsOf(dbObj);
        const keepDb = buildKeepDb(dbObj, new Set(), stubs);
        const assets = kvListWithSizes('assets/');
        const assetPlan = planAssetCleanup({
            assets, keep: assetKeepSet(keepDb, new Set(), stubs, assets.length),
            graceMs: assetGraceMs, getUpdatedAt: kvGetUpdatedAt,
        });
        // No characters at all: nothing can vouch for the chats, so inlays stay.
        // An unreadable archive row: its references are unknown, so inlays stay.
        const inlaysBlocked = unreadable.length > 0;
        const inlayFiles = inlaysBlocked || (dbObj.characters.length === 0 && stubs.length === 0) ? [] : await listInlayFilesWithStats();
        const inlayPlan = planInlayCleanup({
            files: inlayFiles, keep: inlaysBlocked ? new Set() : await inlayKeepSet(keepDb, new Set(), stubs), graceMs: assetGraceMs,
        });
        const archive = listOrphanArchiveRows(dbObj);
        return { dbObj, assetPlan, inlayPlan, archive, unreadable };
    }

    function summarizeOrphans(plan) {
        return {
            assets: { count: plan.assetPlan.victims.length, bytes: plan.assetPlan.bytes, recentCount: plan.assetPlan.recent.length, recentBytes: plan.assetPlan.recentBytes },
            inlays: { count: plan.inlayPlan.victims.length, bytes: plan.inlayPlan.bytes, recentCount: plan.inlayPlan.recent.length, recentBytes: plan.inlayPlan.recentBytes, ...blockedSummary(plan.unreadable) },
            archive: { count: plan.archive.payloads.length, bytes: plan.archive.bytes },
            graceDays: Math.round(assetGraceMs / 86400000),
        };
    }

    async function deleteInlays(ids, job) {
        let deleted = 0;
        for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            try {
                await deleteInlayFile(id);
                kvDel(`inlay_meta/${id}`);
                kvDel(`inlay_info/${id}`);
                deleted++;
            } catch (e) {
                logger.warn(`[DataCare] inlay delete failed ${id}: ${e?.message || e}`);
            }
            job?.update(i + 1);
        }
        return deleted;
    }

    app.get('/api/maintenance/orphans/preview', async (req, res) => {
        if (!await checkAuth(req, res)) return;
        try {
            const plan = await queueStorageOperation(() => planOrphans());
            res.json({ ok: true, ...summarizeOrphans(plan) });
        } catch (err) {
            res.status(400).json({ error: err?.message || String(err) });
        }
    });

    app.post('/api/maintenance/orphans/purge', async (req, res) => {
        if (!await checkAuth(req, res)) return;
        if (!checkActiveSession(req, res)) return;
        const job = progress.start('orphan-purge', { id: req.body?.progressId, phase: 'scan' });
        try {
            const result = await queueStorageOperation(async () => {
                const plan = await planOrphans();
                job.phase('assets', { total: 1 });
                // Deletion goes through the existing sweep so its rules (grace
                // period, fail-closed reference scan) stay the single authority.
                const sweep = await computeAssetSweep({ includeAssets: true, assetGraceMs, checkpointLabel: 'DataCare' });
                if (sweep.error) throw new Error(sweep.error);
                job.phase('inlays', { total: plan.inlayPlan.victims.length });
                const inlaysDeleted = await deleteInlays(plan.inlayPlan.victims.map((f) => f.id), job);
                job.phase('archive', { total: 1 });
                const archive = purgeOrphanArchiveRows(plan.dbObj);
                if (archive.deleted > 0) {
                    try { checkpointWal('TRUNCATE'); } catch { /* best effort */ }
                }
                return {
                    ok: true,
                    assets: { count: sweep.assetsDeleted, bytes: sweep.bytes },
                    inlays: { count: inlaysDeleted, bytes: sumSize(plan.inlayPlan.victims), ...blockedSummary(plan.unreadable) },
                    archive: { count: archive.deleted, bytes: archive.bytes },
                };
            });
            job.finish();
            logger.info(`[DataCare] orphan purge: assets=${result.assets.count}, inlays=${result.inlays.count}, archive=${result.archive.count}`);
            res.json(result);
        } catch (err) {
            job.fail(err);
            res.status(400).json({ error: err?.message || String(err) });
        }
    });

    // ── Trash full cleanup ─────────────────────────────────────────────────
    function archiveRowsFor(chaId) {
        const payloadKeys = listArchivePayloadKeysFor(chaId);
        const metaKeys = kvList(archiveMetaPrefix + chaId + '/');
        let bytes = 0;
        for (const key of payloadKeys) bytes += kvSize(key) || 0;
        return { payloadKeys, metaKeys, bytes };
    }

    async function planTrash(chaIds) {
        const unreadable = await prepareArchiveMetas();
        const inlaysBlocked = unreadable.length > 0;
        const dbObj = await decodeLiveDb();
        await ensureChatStore();
        const stubs = archivedStubsOf(dbObj);
        const { targets, skipped } = planTrashTargets({
            chaIds, characters: dbObj.characters, stubs,
            hasLeftoverRows: (id) => listArchivePayloadKeysFor(id).length > 0 || kvList(archiveMetaPrefix + id + '/').length > 0,
        });
        const targetIds = new Set(targets.map((t) => t.chaId));
        const keepDb = buildKeepDb(dbObj, targetIds, stubs);
        const assets = kvListWithSizes('assets/');
        const keepAssets = assetKeepSet(keepDb, targetIds, stubs, assets.length);
        const keepInlays = inlaysBlocked ? new Set() : await inlayKeepSet(keepDb, targetIds, stubs);

        const targetAssets = new Set();
        const targetInlays = new Set();
        const metas = listArchiveMetas().filter((m) => targetIds.has(m.chaId));
        for (const meta of metas) {
            for (const ref of meta.assetRefs || []) { const bn = basename(ref); if (bn) targetAssets.add(bn); }
            for (const id of archiveInlayIds(meta) || []) targetInlays.add(id);
        }
        let chats = 0;
        const store = getFullChatStore();
        for (const t of targets) {
            if (t.kind === 'archived') {
                const bn = basename(t.stub.image);
                if (bn) targetAssets.add(bn);
                chats += Number(t.stub.chatCount) || 0;
            } else if (t.kind === 'live') {
                const solo = { characters: dbObj.characters.map((c, i) => (i === t.index ? c : null)) };
                for (const bn of buildUncleanableSet(solo)) targetAssets.add(bn);
                addLiveManifestRefs(targetAssets, solo);
                collectInlayRefsDeep(t.character, targetInlays);
                const live = store?.get(t.chaId);
                if (live) collectInlayRefsDeep(Array.from(live.values()), targetInlays);
                chats += Array.isArray(t.character.chats) ? t.character.chats.length : 0;
            }
        }

        const now = Date.now();
        const assetPlan = planAssetCleanup({ assets, keep: keepAssets, only: targetAssets, now, graceMs: TRASH_PURGE_GRACE_MS, getUpdatedAt: kvGetUpdatedAt });
        // An unreadable archive row anywhere: references unknown, no inlay goes.
        const inlayPlan = planInlayCleanup({ files: inlaysBlocked ? [] : await listInlayFilesWithStats(), keep: keepInlays, only: targetInlays, now, graceMs: TRASH_PURGE_GRACE_MS });
        let sharedAssets = 0;
        const stored = new Set(assets.map((a) => basename(a.key)));
        for (const bn of targetAssets) if (keepAssets.has(bn) && stored.has(bn)) sharedAssets++;

        const draftKeys = [];
        const remoteRows = [];
        const archiveRows = { payloadKeys: [], metaKeys: [], bytes: 0 };
        const remotes = kvListWithSizes('remotes/');
        for (const t of targets) {
            draftKeys.push(...kvList(`drafts/${t.chaId}/`));
            for (const r of remotes) if (basename(r.key).startsWith(`${t.chaId}.local.bin`)) remoteRows.push(r);
            const rows = archiveRowsFor(t.chaId);
            archiveRows.payloadKeys.push(...rows.payloadKeys);
            archiveRows.metaKeys.push(...rows.metaKeys);
            archiveRows.bytes += rows.bytes;
        }
        return { targets, skipped, assetPlan, inlayPlan, sharedAssets, draftKeys, remoteRows, archiveRows, chats, unreadable };
    }

    function summarizeTrash(plan) {
        return {
            characters: plan.targets.length,
            skipped: plan.skipped,
            chats: plan.chats,
            archive: { count: plan.archiveRows.payloadKeys.length, bytes: plan.archiveRows.bytes },
            assets: { count: plan.assetPlan.victims.length, bytes: plan.assetPlan.bytes, recentCount: plan.assetPlan.recent.length },
            inlays: { count: plan.inlayPlan.victims.length, bytes: plan.inlayPlan.bytes, recentCount: plan.inlayPlan.recent.length, ...blockedSummary(plan.unreadable) },
            drafts: { count: plan.draftKeys.length },
            remotes: { count: plan.remoteRows.length, bytes: sumSize(plan.remoteRows) },
            sharedAssetsKept: plan.sharedAssets,
        };
    }

    app.post('/api/maintenance/trash/preview', async (req, res) => {
        if (!await checkAuth(req, res)) return;
        try {
            const plan = await queueStorageOperation(() => planTrash(req.body?.chaIds));
            res.json({ ok: true, ...summarizeTrash(plan) });
        } catch (err) {
            res.status(400).json({ error: err?.message || String(err) });
        }
    });

    // Deletes the archive rows, the assets/inlays only these characters used,
    // their drafts and remote caches. The client then drops the stubs (and
    // legacy live trashed characters) from its database and saves.
    app.post('/api/maintenance/trash/purge', async (req, res) => {
        if (!await checkAuth(req, res)) return;
        if (!checkActiveSession(req, res)) return;
        const job = progress.start('trash-purge', { id: req.body?.progressId, phase: 'scan' });
        try {
            const result = await queueStorageOperation(async () => {
                const plan = await planTrash(req.body?.chaIds);
                const summary = summarizeTrash(plan);
                job.phase('rows', { total: 1 });
                sqliteDb.transaction(() => {
                    for (const it of plan.assetPlan.victims) kvDel(it.key);
                    for (const key of plan.draftKeys) kvDel(key);
                    for (const it of plan.remoteRows) kvDel(it.key);
                    for (const key of plan.archiveRows.payloadKeys) kvDel(key);
                    for (const key of plan.archiveRows.metaKeys) kvDel(key);
                })();
                job.phase('inlays', { total: plan.inlayPlan.victims.length });
                summary.inlays.count = await deleteInlays(plan.inlayPlan.victims.map((f) => f.id), job);
                try { checkpointWal('TRUNCATE'); } catch { /* best effort */ }
                return { ok: true, chaIds: plan.targets.map((t) => t.chaId), ...summary };
            });
            job.finish();
            logger.info(`[DataCare] trash purge: chars=${result.characters}, assets=${result.assets.count}, inlays=${result.inlays.count}, rows=${result.archive.count}, drafts=${result.drafts.count}`);
            res.json(result);
        } catch (err) {
            job.fail(err);
            res.status(400).json({ error: err?.message || String(err) });
        }
    });

    // ── Backup self-test ───────────────────────────────────────────────────
    let selfTestRunning = null;

    function readJsonKv(key) {
        try {
            const raw = kvGet(key);
            return raw ? JSON.parse(Buffer.from(raw).toString('utf-8')) : null;
        } catch { return null; }
    }

    function readSettings() {
        const s = readJsonKv(SELFTEST_SETTINGS_KEY) || {};
        return {
            enabled: typeof s.enabled === 'boolean' ? s.enabled : SELFTEST_DEFAULTS.enabled,
            intervalHours: clampIntervalHours(s.intervalHours ?? SELFTEST_DEFAULTS.intervalHours),
        };
    }

    // Walks the same entries /api/backup/export streams (full, nodeonly
    // target) without writing them anywhere.
    async function runSelfTest({ trigger = 'manual', progressId } = {}) {
        const job = progress.start('backup-selftest', { id: progressId, phase: 'prepare' });
        const startedAt = Date.now();
        const result = {
            ok: false, trigger, startedAt, finishedAt: 0, durationMs: 0,
            entries: 0, bytes: 0, expectedBytes: 0, dbBytes: 0, dbDecoded: false,
            characters: 0, unreadableEntries: 0, unreadableSample: [], missingAssets: 0, missingSample: [], error: null,
        };
        try {
            if (isImportInProgress()) throw new Error('A backup import is in progress');
            await flushPendingDb();
            const exportDbValue = await buildFullExportDbValue();
            if (!exportDbValue) throw new Error('database.bin missing');
            const inlayFiles = await listInlayFiles();
            const entries = [];
            for (const entry of inlayFiles) {
                try { entries.push({ kind: 'file', sourcePath: entry.filePath, backupName: `inlay/${entry.id}.${entry.ext}`, size: (await fs.stat(entry.filePath)).size }); }
                catch { result.unreadableEntries++; result.unreadableSample.push(`inlay/${entry.id}`); }
                try { const p = getInlaySidecarPath(entry.id); entries.push({ kind: 'file', sourcePath: p, backupName: `inlay_sidecar/${entry.id}`, size: (await fs.stat(p)).size }); }
                catch { /* sidecar optional, export skips it too */ }
            }
            for (const it of kvListWithSizes('inlay_meta/')) entries.push({ kind: 'kv', key: it.key, backupName: it.key, size: it.size });
            for (const it of kvListWithSizes('assets/')) entries.push({ kind: 'kv', key: it.key, backupName: basename(it.key), size: it.size });
            for (const it of listColdStorageBackupEntries()) entries.push(it);
            result.expectedBytes = entries.reduce((s, e) => s + backupEntryBytes(e.backupName, e.size), 0)
                + backupEntryBytes('database.risudat', exportDbValue.length);

            job.phase('entries', { total: entries.length + 1 });
            for (let i = 0; i < entries.length; i++) {
                const e = entries[i];
                let value = null;
                try {
                    value = e.kind === 'kv' ? kvGet(e.key) : e.kind === 'buffer' ? e.buffer : await fs.readFile(e.sourcePath);
                } catch { value = null; }
                if (!value) {
                    // The export skips such an entry after announcing its
                    // size in content-length: the download comes out short.
                    result.unreadableEntries++;
                    if (result.unreadableSample.length < 10) result.unreadableSample.push(e.backupName);
                } else {
                    result.entries++;
                    result.bytes += backupEntryBytes(e.backupName, value.length);
                }
                if (i % 50 === 0) {
                    job.update(i + 1);
                    await new Promise((r) => setImmediate(r));
                }
            }

            job.phase('database', { done: entries.length, total: entries.length + 1 });
            result.dbBytes = exportDbValue.length;
            result.bytes += encodeBackupEntry('database.risudat', exportDbValue).length;
            result.entries++;
            let decoded = null;
            try { decoded = await decodeRisuSave(exportDbValue); } catch (e) { throw new Error(`Database in the backup does not decode: ${e?.message || e}`); }
            if (!decoded || typeof decoded !== 'object') throw new Error('Database in the backup does not decode');
            result.dbDecoded = true;
            result.characters = Array.isArray(decoded.characters) ? decoded.characters.length : 0;
            const assetNames = new Set(entries.filter((e) => e.kind === 'kv' && e.key.startsWith('assets/')).map((e) => e.backupName));
            const missing = findMissingAssetRefs(buildUncleanableSet(decoded), assetNames);
            result.missingAssets = missing.length;
            result.missingSample = missing.slice(0, 10);

            if (result.unreadableEntries > 0) throw new Error(`${result.unreadableEntries} backup entries could not be read`);
            if (result.bytes !== result.expectedBytes) throw new Error(`Backup size mismatch: ${result.bytes} of ${result.expectedBytes} bytes`);
            result.ok = true;
            job.finish();
        } catch (err) {
            result.error = err?.message || String(err);
            job.fail(err);
        }
        result.finishedAt = Date.now();
        result.durationMs = result.finishedAt - startedAt;
        try { kvSet(SELFTEST_LAST_KEY, Buffer.from(JSON.stringify(result), 'utf-8')); } catch (e) { logger.warn(`[DataCare] self-test result not saved: ${e?.message || e}`); }
        if (result.ok) logger.info(`[DataCare] backup self-test ok: ${result.entries} entries, ${result.bytes} bytes, ${result.missingAssets} missing asset(s)`);
        else logger.warn(`[DataCare] backup self-test FAILED: ${result.error}`);
        return result;
    }

    function startSelfTest(opts) {
        if (!selfTestRunning) {
            selfTestRunning = runSelfTest(opts).finally(() => { selfTestRunning = null; });
        }
        return selfTestRunning;
    }

    function selfTestStatus() {
        const settings = readSettings();
        const last = readJsonKv(SELFTEST_LAST_KEY);
        const nextDueAt = settings.enabled ? (last?.startedAt || 0) + settings.intervalHours * 3600000 : null;
        return { settings, last, running: !!selfTestRunning, nextDueAt };
    }

    app.get('/api/maintenance/backup-selftest', async (req, res) => {
        if (!await checkAuth(req, res)) return;
        res.json(selfTestStatus());
    });

    app.post('/api/maintenance/backup-selftest/run', async (req, res) => {
        if (!await checkAuth(req, res)) return;
        try {
            const result = await startSelfTest({ trigger: 'manual', progressId: req.body?.progressId });
            res.json({ ...selfTestStatus(), result });
        } catch (err) {
            res.status(500).json({ error: err?.message || String(err) });
        }
    });

    app.put('/api/maintenance/backup-selftest/settings', async (req, res) => {
        if (!await checkAuth(req, res)) return;
        const prev = readSettings();
        const next = {
            enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : prev.enabled,
            intervalHours: req.body?.intervalHours != null ? clampIntervalHours(req.body.intervalHours) : prev.intervalHours,
        };
        kvSet(SELFTEST_SETTINGS_KEY, Buffer.from(JSON.stringify(next), 'utf-8'));
        res.json(selfTestStatus());
    });

    function scheduledCheck() {
        try {
            const { settings, last } = selfTestStatus();
            if (!settings.enabled || selfTestRunning || isImportInProgress()) return;
            if (Date.now() - (last?.startedAt || 0) < settings.intervalHours * 3600000) return;
            startSelfTest({ trigger: 'scheduled' }).catch(() => {});
        } catch (e) {
            logger.warn(`[DataCare] self-test schedule check failed: ${e?.message || e}`);
        }
    }
    if (!process.env.VITEST) {
        setTimeout(scheduledCheck, SELFTEST_BOOT_DELAY_MS).unref?.();
        setInterval(scheduledCheck, SELFTEST_CHECK_MS).unref?.();
    }

    return { runSelfTest: startSelfTest, selfTestStatus };
}

/** Reports importBackupFromSource progress to the progress registry. */
function wrapImportWithProgress(progress, importFn) {
    return async function importWithProgress(source, opts = {}) {
        const job = progress.start('backup-import', { id: 'backup-import', total: opts.totalBytes || 0, phase: 'receive' });
        const onProgress = opts.onProgress;
        try {
            const result = await importFn(source, {
                ...opts,
                onProgress: (received, total) => {
                    job.update(received, total > 0 ? total : undefined, total > 0 && received >= total ? 'apply' : undefined);
                    if (onProgress) onProgress(received, total);
                },
            });
            job.finish();
            return result;
        } catch (err) {
            job.fail(err);
            throw err;
        }
    };
}

module.exports = {
    install,
    wrapImportWithProgress,
    archiveInlayRefsFields,
    ARCHIVE_INLAY_REFS_VERSION,
    // pure helpers (tests)
    archiveInlayIds,
    upgradeArchiveMetas,
    collectInlayRefsDeep,
    planAssetCleanup,
    planInlayCleanup,
    planTrashTargets,
    buildKeepDb,
    addArchiveKeepRefs,
    findMissingAssetRefs,
    backupEntryBytes,
};
