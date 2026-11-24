'use strict';
// Wires device sync into the server: the routes another device calls, the
// routes this device's own UI calls, and the background loop that syncs with
// every paired device whenever both are reachable. A device that is offline
// is simply tried again later; changes made meanwhile are merged then.

const crypto = require('crypto');
const os = require('os');
const { Packr, Unpackr } = require('msgpackr');
const { SyncStore, isOtherDevicesRows } = require('./store.cjs');
const { syncOnce, FIRST_SYNC_MODES } = require('./session.cjs');
const { createBlobStore, syncBlobs } = require('./blobs.cjs');
const { createLan, DEFAULT_SYNC_PORT } = require('./lan.cjs');
const { createLocalData } = require('./local-data.cjs');
const decide = require('./decide.cjs');

// 2: plugin storage and deactivated characters are part of the synced data.
// 3: per-device settings (device-settings.cjs) are left out. A device on 2
//    would read their absence as a deletion and drop its own settings.
// 4: risuPostDevices travels as one entity per device row (device:<id>). A
//    device on 3 cannot put those rows back together and would read them as
//    deleted, so they would never stay on either side.
// 5: asking before applying (decide.cjs) and resting devices. /version
//    answers { paused } for a resting device and carries the other side's
//    answer and ask setting; /question carries the question across. A device
//    on 4 would apply without asking and read "resting" as an error.
// 6: automatic sync while both devices are on the home or sync screen.
//    /version carries { mode, screen }, index entries and applied values
//    carry `m` (when an entity really changed), apply takes requireReady.
//    A device on 5 would apply while the other is in a chat, and ask where
//    this one no longer does.
const PROTOCOL = 6;
const APP_TAG = 'risupost-sync';
const TOKEN_HEADER = 'x-sync-token';
const REQUEST_TIMEOUT_MS = 120_000;
const DEFAULT_INTERVAL_MS = 30_000;
// How often an unreachable device is looked for again on the local network.
const DEFAULT_RELOCATE_INTERVAL_MS = 60_000;
// The first request of a pass only checks that an address answers; a dead
// address should not hold up the next one for the full request timeout.
const PROBE_TIMEOUT_MS = 10_000;
// While a question waits for an answer, how often the device that asked looks
// for an answer given on the other device.
const DEFAULT_QUESTION_POLL_MS = 3_000;
// A screen counts as open while it keeps reading the sync status (every 10 s while visible).
const SCREEN_SEEN_MS = 25_000;
// A screen's report of where it is (/api/sync/presence, every 10 s while
// visible) holds this long; a hidden or closed screen stops reporting.
const DEFAULT_PRESENCE_TTL_MS = 25_000;
// Screens that count as "not in the middle of something": automatic sync
// changes data only while every screen of both devices is on one of these.
const RESTING_SCREENS = new Set(['home', 'sync']);
const SCREEN_KINDS = new Set(['home', 'sync', 'other', 'hidden']);
// After a screen moved, changes made before are dated this soon (see notice()).
const NOTICE_DELAY_MS = 1_500;
const MAX_PEER_URLS = 8;
const HISTORY_LIMIT = 200;
// Name suffix of a conflict copy, in this device's interface language.
const COPY_LABELS = { ko: '충돌 사본', en: 'conflict copy' };

const packr = new Packr({ useRecords: false });
const unpackr = new Unpackr({ int64AsType: 'number', useRecords: false });

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const toObject = (map) => Object.fromEntries(map);
const toMap = (object) => new Map(Object.entries(object ?? {}));
const isOffline = (error) => error?.name === 'TimeoutError' || error?.cause?.code !== undefined || error?.name === 'TypeError';
const unique = (urls) => [...new Set(urls.filter(url => typeof url === 'string' && /^https?:\/\//.test(url)))].slice(0, MAX_PEER_URLS);
/** Every address a paired device is known by, the one that last worked first. */
const urlsOf = (peer) => unique([peer.url, ...(Array.isArray(peer.urls) ? peer.urls : [])]);

/**
 * @param {object} deps
 *   app, checkAuth, logger            the Express app and its auth check
 *   deviceId                          stable id of this installation
 *   kvGet, kvSet, kvListWithSizes, kvGetUpdatedAt   persistent key/value storage
 *   inlayDir                          directory holding inlay image files
 *   exclusive(fn)                     the server's storage operation queue
 *   readFullDb(), replaceFullDb(db)   whole-database access (see store.cjs)
 *   pluginStorage                     plugin-storage-store.cjs
 *   archive                           deactivated character rows (see local-data.cjs)
 *   dataVersion()                     cheap value that changes when database.bin does
 *   onDataReplaced()                  called after sync changed this device's data
 *   undo: { save(), exists(), restore(), drop() }   the one snapshot taken
 *                                     before sync changes this device's data;
 *                                     save/restore run inside exclusive()
 *   hasPassword()                     whether this server has a password set
 */
function install(deps) {
    const { app, checkAuth, logger } = deps;
    const deviceName = process.env.POCKETRISU_DEVICE_NAME || os.hostname();

    const getMeta = (key) => {
        const raw = deps.kvGet(`sync/meta/${key}`);
        return raw ? JSON.parse(Buffer.from(raw).toString('utf-8')) : undefined;
    };
    const setMeta = (key, value) => deps.kvSet(`sync/meta/${key}`, Buffer.from(JSON.stringify(value), 'utf-8'));

    const data = createLocalData({
        readFullDb: deps.readFullDb,
        replaceFullDb: deps.replaceFullDb,
        plugins: deps.pluginStorage,
        archive: deps.archive,
    });
    // Counts every change sync made to this device's data, so pages can tell
    // that what they show is out of date.
    const bumpEpoch = () => setMeta('epoch', (getMeta('epoch') ?? 0) + 1);

    // ── Other devices' "what I had open" rows (risuPostDevices) ─────────────
    // Kept in the sync metadata, apart from the database: when only they
    // change, nothing is written to the database, no open screen goes stale
    // or reloads, and the "continue from another device" card reads them
    // from /api/sync/status (devices, devicesEpoch). The database keeps this
    // device's own row only; rows still in it from before are overridden.
    const DEVICES_KEY = 'risuPostDevices';
    const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
    const otherRows = () => {
        const rows = getMeta('devices');
        return isObject(rows) ? rows : {};
    };
    const bumpDevicesEpoch = () => setMeta('devicesEpoch', (getMeta('devicesEpoch') ?? 0) + 1);
    function withOtherRows(db) {
        const others = otherRows();
        if (Object.keys(others).length === 0) return db;
        const rows = isObject(db[DEVICES_KEY]) ? { ...db[DEVICES_KEY] } : {};
        for (const [id, row] of Object.entries(others)) if (id !== deps.deviceId) rows[id] = row;
        return { ...db, [DEVICES_KEY]: rows };
    }
    function ownRowOnly(next) {
        const rows = isObject(next[DEVICES_KEY]) ? next[DEVICES_KEY] : {};
        const others = {};
        for (const [id, row] of Object.entries(rows)) if (id !== deps.deviceId && row !== undefined) others[id] = row;
        if (JSON.stringify(others) !== JSON.stringify(otherRows())) {
            setMeta('devices', others);
            bumpDevicesEpoch();
        }
        const db = { ...next };
        if (rows[deps.deviceId] !== undefined) db[DEVICES_KEY] = { [deps.deviceId]: rows[deps.deviceId] };
        else delete db[DEVICES_KEY];
        return db;
    }

    // The undo point is the data from before sync changed it. Further sync
    // changes with no other change in between keep that point: the data they
    // start from is sync's own work (a retried pass, the next device).
    function keepUndoPoint() {
        const undo = getMeta('undo');
        if (undo && undo.version === dataVersion() && deps.undo.exists()) return;
        if (deps.undo.save()) setMeta('undo', { at: Date.now(), version: null });
        else if (undo) setMeta('undo', null);
    }

    const store = new SyncStore({
        deviceId: deps.deviceId,
        now: () => Date.now(),
        exclusive: deps.exclusive,
        getMeta,
        setMeta,
        readFullDb: async () => withOtherRows(await data.readFullDb()),
        replaceDeviceRows(rows) {
            setMeta('devices', { ...otherRows(), ...rows });
            bumpDevicesEpoch();
        },
        // When the storage holding an entity was last written: the plugin
        // storage row for plugin values, database.bin for the rest (a save
        // not written yet is being made now). Dates the changes the user
        // made here (store.cjs #refresh); sync's own writes are never dated
        // by it.
        changedAt(id) {
            const { pluginStorage } = deps;
            if (id.startsWith('plugin:')) {
                return deps.kvGetUpdatedAt(pluginStorage.PREFIX + pluginStorage.encodeKey(id.slice(7))) ?? Date.now();
            }
            const raw = deps.dataVersion();
            return raw.startsWith('pending:') ? Date.now() : (Number(raw) || Date.now());
        },
        async replaceFullDb(next) {
            keepUndoPoint();
            try {
                await data.replaceFullDb(ownRowOnly(next));
            } finally {
                bumpEpoch();
                const undo = getMeta('undo');
                if (undo) setMeta('undo', { ...undo, version: dataVersion() });
                // Pages loaded before hold the old data. Revoked right here,
                // inside the storage queue, so no save of theirs lands in
                // between (one finishing a deactivation, say). Also after a
                // failure, which may come after part of the data was written.
                deps.onDataReplaced();
            }
        },
    });

    // Plugin storage rows are written apart from database.bin, so the
    // database's version alone would miss their changes.
    function dataVersion() {
        const { pluginStorage } = deps;
        const rows = pluginStorage.list()
            .map(({ key, size }) => [key, size, deps.kvGetUpdatedAt(pluginStorage.PREFIX + pluginStorage.encodeKey(key))]);
        return `${deps.dataVersion()}|${sha256(JSON.stringify(rows))}`;
    }

    // ── When this device was last used ("recently used device first", decide.cjs)
    // The latest time the user really changed this device's synced data: an
    // entity's content hash changed by something other than sync (store.cjs
    // #refresh, dated by the storage write). Opening the app, moving between
    // screens, re-saving the same content and per-device settings do not
    // count. Kept with the index, so it survives restarts.
    const lastUsedAt = () => store.lastUsedAt();

    // ── Where this device's screens are (automatic sync) ────────────────────
    // screen (session id) → { screen: home|sync|other|hidden, at }
    const presence = new Map();
    const presenceTtl = () => Number(process.env.POCKETRISU_SYNC_PRESENCE_TTL_MS) || DEFAULT_PRESENCE_TTL_MS;
    const liveScreens = () => {
        const now = Date.now();
        for (const [id, seen] of presence) if (now - seen.at > presenceTtl() || seen.screen === 'hidden') presence.delete(id);
        return [...presence.values()];
    };
    /**
     * ready: at least one screen, and every one on the home or sync screen.
     * busy: some screen is elsewhere (a chat, other settings).
     * none: no screen open (the app in the background, or closed).
     */
    function screenState() {
        const screens = liveScreens();
        if (screens.length === 0) return 'none';
        return screens.every(seen => RESTING_SCREENS.has(seen.screen)) ? 'ready' : 'busy';
    }
    const changeMargin = () => (process.env.POCKETRISU_SYNC_CHANGE_MARGIN_MS !== undefined
        ? Number(process.env.POCKETRISU_SYNC_CHANGE_MARGIN_MS) : decide.CHANGE_MARGIN_MS);

    // ── Noticing changes soon after they are made ────────────────────────────
    // A change is dated when the index next looks (store.cjs). Passes look,
    // but only while the other device answers; so this device also looks on
    // its own once data changed, whenever none of its screens is in the
    // middle of something (reading the whole database there would hold up
    // the chat's saves), and shortly after a screen moved on.
    let noticedVersion = null;
    let noticing = null;
    let noticeTimer = null;
    function hasPartners() {
        return Object.keys(getPeers()).length > 0 || Object.keys(getMeta('tokens') ?? {}).length > 0;
    }
    function notice({ evenIfBusy = false } = {}) {
        if (noticing || running || !hasPartners() || pausedSince() !== null) return noticing;
        if (!evenIfBusy && screenState() === 'busy') return null;
        const version = dataVersion();
        if (version === noticedVersion) return null;
        noticing = store.notice()
            .then(() => { noticedVersion = dataVersion(); })
            .catch(error => logger.warn(`[Sync] Could not look for changes: ${error?.message || error}`))
            .finally(() => { noticing = null; });
        return noticing;
    }
    function noticeSoon() {
        if (noticeTimer) clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => { noticeTimer = null; void notice({ evenIfBusy: true }); }, NOTICE_DELAY_MS);
        noticeTimer.unref?.();
    }

    const undoState = () => {
        const undo = getMeta('undo');
        return undo && deps.undo.exists() ? { available: true, at: undo.at } : { available: false, at: null };
    };

    const blobs = createBlobStore(deps);
    const lan = createLan({ app, deviceId: deps.deviceId, name: deviceName, logger, appTag: APP_TAG });
    const ownAddresses = () => lan.state().addresses.map(address => address.url);
    const copyLabel = () => {
        const language = data.language();
        // Unknown language: the label this app always used.
        return COPY_LABELS[language] ?? (language ? COPY_LABELS.en : COPY_LABELS.ko);
    };

    // ── History of sync passes ───────────────────────────────────────────────

    const recordHistory = (entry) => {
        const history = getMeta('history') ?? [];
        history.unshift(entry);
        setMeta('history', history.slice(0, HISTORY_LIMIT));
    };
    const inboundSeen = new Map(); // device id -> when it last called here
    const inboundFiles = new Map(); // device id -> files it stored here since its last applied change

    // ── Asking and resting (decide.cjs) ──────────────────────────────────────
    // Both are this device's own settings, kept with the sync metadata, never synced.
    // auto (the default since 0.6.0): devices sync on their own while both
    // are on the home or sync screen. ask: every difference is asked about
    // first (0.4.0's default; its stored `ask` is not carried over, so every
    // device moves to the new default once).
    const syncMode = () => (getMeta('settings')?.mode === 'ask' ? 'ask' : 'auto');
    const askEveryTime = () => syncMode() === 'ask';
    // Tests shorten it; two real devices keep the default (decide.cjs).
    const recentMargin = () => (process.env.POCKETRISU_SYNC_RECENT_MARGIN_MS !== undefined
        ? Number(process.env.POCKETRISU_SYNC_RECENT_MARGIN_MS) : decide.RECENT_MARGIN_MS);
    const pausedSince = () => getMeta('paused')?.at ?? null;
    // Questions this device asked about the devices it syncs with (peer id →
    // question), and answers given here that are not applied yet.
    const questions = new Map();
    const decisions = new Map();
    // Questions devices that sync with this one asked (device id → question,
    // from this side), and answers given here for them to collect.
    const inboundQuestions = new Map();
    const inboundDecisions = new Map();
    const inboundPaused = new Map(); // device id → true while it rests
    // device id → { here, there } (from this side) while it waits for both
    // devices' screens (automatic sync), so this side can show it too.
    const inboundStandby = new Map();
    // "Later": question key → the signature it was given for. The badge stays,
    // the dialog does not come back until the difference or the user's mind changes.
    const snoozed = new Map();
    const screens = new Map(); // screen (session id) → when it last read the status
    const pausedRefusal = (res) => {
        if (pausedSince() === null) return false;
        res.status(409).json({ error: 'This device is resting.', code: 'SYNC_PAUSED' });
        return true;
    };

    // ── Routes other devices call ────────────────────────────────────────────

    const authorizeDevice = (req, res) => {
        const token = req.headers[TOKEN_HEADER];
        const tokens = getMeta('tokens') ?? {};
        const device = typeof token === 'string' && token ? tokens[sha256(token)] : undefined;
        if (!device) {
            res.status(401).json({ error: 'Unknown sync token', code: 'SYNC_UNAUTHORIZED' });
            return null;
        }
        inboundSeen.set(device.deviceId, Date.now());
        return device;
    };
    const sendPacked = (res, value) => res.type('application/octet-stream').send(Buffer.from(packr.pack(value)));
    const readPacked = (req) => unpackr.unpack(req.body);

    app.get('/api/sync/hello', (req, res) => {
        res.json({ app: APP_TAG, protocol: PROTOCOL, deviceId: deps.deviceId, name: deviceName });
    });

    // A device proves it knows this server's password (ordinary login), then
    // trades that for a token of its own that can be revoked separately.
    app.post('/api/sync/pair', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const peerId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
            if (!peerId) return res.status(400).json({ error: 'deviceId is required' });
            const token = crypto.randomBytes(32).toString('hex');
            const tokens = getMeta('tokens') ?? {};
            for (const [hash, device] of Object.entries(tokens)) if (device.deviceId === peerId) delete tokens[hash];
            tokens[sha256(token)] = { deviceId: peerId, name: String(req.body?.name ?? ''), pairedAt: Date.now() };
            setMeta('tokens', tokens);
            res.json({ token, deviceId: deps.deviceId, name: deviceName, addresses: ownAddresses() });
        } catch (error) { next(error); }
    });

    app.get('/api/sync/version', (req, res) => {
        const device = authorizeDevice(req, res);
        if (!device) return;
        // addresses: lets a device paired at home learn this one's other
        // addresses (Tailscale) and try them when away.
        if (pausedSince() !== null) return res.json({ protocol: PROTOCOL, paused: true, addresses: ownAddresses() });
        res.json({
            version: dataVersion(), protocol: PROTOCOL, addresses: ownAddresses(),
            ask: askEveryTime(),
            mode: syncMode(),
            // Whether every screen of this device is on the home or sync screen.
            screen: screenState(),
            // When this device was last used, and its clock now (the asking
            // device estimates the clock difference from it).
            lastUsedAt: lastUsedAt(),
            now: Date.now(),
            // An answer given here to that device's question, already turned to its side.
            decision: inboundDecisions.get(device.deviceId) ?? null,
            // Which of its questions this device holds, so a lost one is sent again.
            question: inboundQuestions.get(device.deviceId)?.signature ?? null,
        });
    });

    // The device that syncs with this one tells it what it is asking (or that
    // the question is gone), and whether it rests. Changes no data.
    app.post('/api/sync/question', (req, res) => {
        const device = authorizeDevice(req, res);
        if (!device) return;
        const body = req.body ?? {};
        if ('standby' in body) {
            const standby = body.standby;
            const valid = (s) => ['ready', 'busy', 'none'].includes(s);
            if (standby && valid(standby.here) && valid(standby.there)) inboundStandby.set(device.deviceId, { here: standby.here, there: standby.there });
            else inboundStandby.delete(device.deviceId);
        }
        if (typeof body.paused === 'boolean') {
            if (body.paused) inboundPaused.set(device.deviceId, true);
            else inboundPaused.delete(device.deviceId);
        }
        if ('question' in body) {
            const question = body.question && typeof body.question.signature === 'string' ? body.question : null;
            if (question) inboundQuestions.set(device.deviceId, question);
            else inboundQuestions.delete(device.deviceId);
            // An answer to an earlier question no longer applies.
            if (inboundDecisions.get(device.deviceId)?.signature !== question?.signature) inboundDecisions.delete(device.deviceId);
        }
        res.json({ ok: true });
    });

    app.get('/api/sync/index', async (req, res, next) => {
        try {
            if (!authorizeDevice(req, res) || pausedRefusal(res)) return;
            const index = await store.index();
            sendPacked(res, { deviceId: index.deviceId, rev: index.rev, entries: toObject(index.entries) });
        } catch (error) { next(error); }
    });

    app.post('/api/sync/entities', async (req, res, next) => {
        try {
            if (!authorizeDevice(req, res) || pausedRefusal(res)) return;
            const { ids } = readPacked(req);
            sendPacked(res, { values: toObject(await store.entities(Array.isArray(ids) ? ids : [])) });
        } catch (error) { next(error); }
    });

    app.post('/api/sync/apply', async (req, res, next) => {
        try {
            const device = authorizeDevice(req, res);
            if (!device || pausedRefusal(res)) return;
            const body = readPacked(req);
            const upserts = toMap(body.upserts);
            const removes = Array.isArray(body.removes) ? body.removes : [];
            // Automatic sync: written only while this device's screens all
            // still are on the home or sync screen, checked with no save in between.
            const guard = body.requireReady === true ? () => screenState() === 'ready' : undefined;
            const lastInteraction = new Map(Object.entries(body.lastInteraction ?? {}).filter(([, at]) => typeof at === 'number' && Number.isFinite(at)));
            const result = await store.apply({ expect: toMap(body.expect), upserts, removes, guard, lastInteraction });
            // Only other devices' open-chat rows: nothing on screen changed here.
            const rowsOnly = removes.length === 0 && isOtherDevicesRows(upserts.keys(), deps.deviceId);
            if (result.ok && (upserts.size > 0 || removes.length > 0)) {
                const files = inboundFiles.get(device.deviceId) ?? 0;
                inboundFiles.delete(device.deviceId);
                recordHistory({
                    at: Date.now(), durationMs: null, peerId: device.deviceId, peerName: device.name, direction: 'incoming',
                    ok: true, error: null, pulled: upserts.size, pushed: 0, removedHere: removes.length, removedThere: 0,
                    files: { pulled: files, pushed: 0 }, conflictCount: 0, conflicts: [], changed: !rowsOnly || files > 0,
                });
            }
            res.json(result);
        } catch (error) { next(error); }
    });

    app.get('/api/sync/blobs', async (req, res, next) => {
        try {
            if (!authorizeDevice(req, res) || pausedRefusal(res)) return;
            sendPacked(res, await blobs.list());
        } catch (error) { next(error); }
    });

    app.post('/api/sync/blobs/read', async (req, res, next) => {
        try {
            if (!authorizeDevice(req, res) || pausedRefusal(res)) return;
            sendPacked(res, await blobs.read(readPacked(req)));
        } catch (error) { next(error); }
    });

    app.post('/api/sync/blobs/write', async (req, res, next) => {
        try {
            const device = authorizeDevice(req, res);
            if (!device || pausedRefusal(res)) return;
            const written = await blobs.write(readPacked(req));
            if (written) inboundFiles.set(device.deviceId, (inboundFiles.get(device.deviceId) ?? 0) + written);
            res.json({ written });
        } catch (error) { next(error); }
    });

    app.post('/api/sync/base', (req, res) => {
        const device = authorizeDevice(req, res);
        // Not refused while resting: it records what a pass already applied
        // here, and changes no data.
        if (!device) return;
        store.setBase(device.deviceId, toMap(req.body?.base));
        res.json({ ok: true });
    });

    // ── The other device, as seen from here ──────────────────────────────────

    function remotePeer(peer) {
        const call = async (path, { method = 'GET', packed, json, timeoutMs = REQUEST_TIMEOUT_MS } = {}) => {
            const headers = { [TOKEN_HEADER]: peer.token };
            let body;
            if (packed !== undefined) {
                headers['content-type'] = 'application/octet-stream';
                body = Buffer.from(packr.pack(packed));
            } else if (json !== undefined) {
                headers['content-type'] = 'application/json';
                body = JSON.stringify(json);
            }
            const response = await fetch(peer.url + path, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
            if (!response.ok) {
                const error = new Error(`${path} answered ${response.status}`);
                error.status = response.status;
                // SYNC_PAUSED: the other device went to rest during the pass.
                const code = (await response.json().catch(() => null))?.code;
                if (typeof code === 'string') error.code = code;
                throw error;
            }
            const type = response.headers.get('content-type') ?? '';
            return type.includes('application/octet-stream')
                ? unpackr.unpack(Buffer.from(await response.arrayBuffer()))
                : response.json();
        };
        return {
            deviceId: peer.id,
            async version(timeoutMs) {
                const sentAt = Date.now();
                const answer = await call('/api/sync/version', { timeoutMs });
                const receivedAt = Date.now();
                // A device on another protocol would store data it cannot read.
                if (answer.protocol !== PROTOCOL) throw coded('The other device runs an incompatible version.', 'PROTOCOL_MISMATCH');
                return {
                    version: answer.version,
                    addresses: unique(Array.isArray(answer.addresses) ? answer.addresses : []),
                    paused: answer.paused === true,
                    ask: answer.ask === true,
                    mode: answer.mode === 'ask' ? 'ask' : 'auto',
                    screen: ['ready', 'busy', 'none'].includes(answer.screen) ? answer.screen : 'none',
                    decision: answer.decision ?? null,
                    question: typeof answer.question === 'string' ? answer.question : null,
                    lastUsedAt: Number.isFinite(answer.lastUsedAt) ? answer.lastUsedAt : null,
                    // The other clock minus this one, give or take `uncertainty` (half the round trip).
                    clock: Number.isFinite(answer.now)
                        ? { offset: answer.now - (sentAt + receivedAt) / 2, uncertainty: (receivedAt - sentAt) / 2 }
                        : null,
                };
            },
            question: (body) => call('/api/sync/question', { method: 'POST', json: body, timeoutMs: PROBE_TIMEOUT_MS }),
            async index() {
                const index = await call('/api/sync/index');
                return { deviceId: index.deviceId, rev: index.rev, entries: toMap(index.entries) };
            },
            entities: async (ids) => toMap((await call('/api/sync/entities', { method: 'POST', packed: { ids } })).values),
            apply: ({ expect, upserts, removes, requireReady, lastInteraction }) => call('/api/sync/apply', {
                method: 'POST',
                packed: {
                    expect: toObject(expect), upserts: toObject(upserts), removes,
                    ...(lastInteraction?.size ? { lastInteraction: toObject(lastInteraction) } : {}),
                    ...(requireReady ? { requireReady: true } : {}),
                },
            }),
            setBase: (peerId, base) => call('/api/sync/base', { method: 'POST', json: { base: toObject(base) } }),
            blobs: {
                list: () => call('/api/sync/blobs'),
                read: (names) => call('/api/sync/blobs/read', { method: 'POST', packed: names }),
                write: async (payload) => (await call('/api/sync/blobs/write', { method: 'POST', packed: payload })).written,
            },
        };
    }

    // ── Paired devices and the background loop ───────────────────────────────

    const getPeers = () => getMeta('peers') ?? {};
    const savePeer = (peer) => setMeta('peers', { ...getPeers(), [peer.id]: peer });
    // For changes found during a pass: a device removed meanwhile stays removed.
    const updatePeer = (peer) => { if (peer.id in getPeers()) savePeer(peer); };
    const status = new Map(); // peer id → { state, lastSyncAt, lastError, lastReport }
    // The pass under way: which step, and how far along (bytes for files).
    let progress = null;
    const setProgress = (peerId, phase, done, total, extra = {}) => {
        progress = {
            peerId, phase, done, total,
            percent: total > 0 ? Math.min(100, Math.floor((done * 100) / total)) : 0,
            unit: phase === 'files' ? 'bytes' : 'items',
            ...extra,
        };
    };
    const settled = new Map(); // peer id → data versions of both sides after the last complete pass
    // peer id → data versions when files were last exchanged while waiting for the screens
    const filesSettled = new Map();
    const relocatedAt = new Map(); // peer id -> when it was last looked for on the network
    let running = null;

    /**
     * A device that stopped answering may only have a new address (routers
     * hand them out anew). Ask the network where it is now.
     */
    async function relocate(peer) {
        const interval = Number(process.env.POCKETRISU_SYNC_RELOCATE_INTERVAL_MS ?? DEFAULT_RELOCATE_INTERVAL_MS);
        if (Date.now() - (relocatedAt.get(peer.id) ?? 0) < interval) return null;
        relocatedAt.set(peer.id, Date.now());
        const found = (await lan.discover()).find(device => device.deviceId === peer.id);
        // A known address was tried just now.
        if (!found || urlsOf(peer).includes(found.url)) return null;
        const moved = { ...peer, url: found.url, urls: unique([found.url, ...urlsOf(peer)]) };
        updatePeer(moved);
        logger.info(`[Sync] ${peer.name || peer.id} is now at ${found.url}`);
        return moved;
    }

    /**
     * Tries each address the device is known by (home network, Tailscale...)
     * and keeps the one that answered first in line for next time.
     */
    async function connect(peer) {
        const known = urlsOf(peer);
        let lastError = new TypeError('No address to reach this device at');
        for (const url of known) {
            const remote = remotePeer({ ...peer, url });
            let answer;
            try {
                answer = await remote.version(PROBE_TIMEOUT_MS);
            } catch (error) {
                if (!isOffline(error)) throw error;
                lastError = error;
                continue;
            }
            const urls = unique([url, ...known, ...answer.addresses]);
            let reached = peer;
            if (url !== peer.url || JSON.stringify(urls) !== JSON.stringify(known)) {
                reached = { ...peer, url, urls };
                updatePeer(reached);
                if (url !== peer.url) logger.info(`[Sync] ${peer.name || peer.id} answered at ${url}`);
            }
            return { peer: reached, remote, version: answer.version, answer };
        }
        throw lastError;
    }

    // The answer to apply for a peer: one given here or on the other device,
    // whichever came first. Neither applies to another question.
    function decisionFor(peerId, fromRemote) {
        const question = questions.get(peerId);
        const candidates = [decisions.get(peerId), fromRemote]
            .filter(decision => decision && decision.choice !== 'later' && decision.signature === question?.signature);
        // Answer times are clock milliseconds, each from the device it was
        // given on: answers within the same millisecond (or the clocks' skew)
        // count as given at once, and the one given here goes first. Either
        // way exactly one answer is applied, whole.
        candidates.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
        return candidates[0] ?? null;
    }

    // What the other device was last told about waiting for the screens.
    const toldStandby = new Map();
    /** Lets the other device show that (and why) both wait for the screens. Best effort. */
    async function tellStandby(remote, peerId, screens) {
        const key = screens ? `${screens.here}|${screens.there}` : null;
        if ((toldStandby.get(peerId) ?? null) === key) return;
        toldStandby.set(peerId, key);
        // From the other side, "here" and "there" swap.
        await remote.question({ standby: screens ? { here: screens.there, there: screens.here } : null }).catch(() => toldStandby.delete(peerId));
    }

    /** Keeps the other device's copy of this device's question in line. */
    async function publishQuestion(remote, peerId, held) {
        const question = questions.get(peerId) ?? null;
        if ((question?.signature ?? null) === held) return;
        await remote.question({ question: decide.flipQuestion(question) }).catch(() => {});
    }

    function setQuestion(peer, question) {
        const previous = questions.get(peer.id);
        questions.set(peer.id, {
            ...question,
            peerName: peer.name,
            createdAt: previous?.signature === question.signature ? previous.createdAt : Date.now(),
        });
        if (decisions.get(peer.id)?.signature !== question.signature) decisions.delete(peer.id);
    }

    async function syncPeer(peer, relocated = false) {
        const before = status.get(peer.id) ?? {};
        const startedAt = Date.now();
        let reached = peer;
        try {
            const connection = await connect(peer);
            reached = connection.peer;
            const { remote, answer } = connection;
            if (answer.paused) {
                // Resting over there: nothing is exchanged, answers wait.
                status.set(peer.id, { ...before, state: 'paused', lastError: null });
                return null;
            }
            const versions = `${dataVersion()}|${connection.version}`;
            // Either side asking is enough: neither device's data changes unasked.
            const asking = !reached.firstSync && (askEveryTime() || answer.ask);
            if (!asking && questions.has(peer.id)) {
                questions.delete(peer.id);
                decisions.delete(peer.id);
                // Held back for the question; the data is to be merged now.
                settled.delete(peer.id);
                // The other device stops showing it too.
                await publishQuestion(remote, peer.id, answer.question);
            }
            let decision = asking ? decisionFor(peer.id, answer.decision) : null;
            // An answer given here after the other device's state was read
            // may be later than one given there meanwhile: read it again, so
            // the first answer wins. Whichever wins is applied whole; the
            // other no longer matches an open question and is dropped.
            if (decision && decision === decisions.get(peer.id) && decision.at >= startedAt) {
                const fresh = await remote.version(PROBE_TIMEOUT_MS);
                if (fresh.paused) {
                    status.set(peer.id, { ...before, state: 'paused', lastError: null });
                    return null;
                }
                decision = decisionFor(peer.id, fresh.decision);
            }
            const answeredHere = Boolean(decision) && decision === decisions.get(peer.id);
            if (asking) await publishQuestion(remote, peer.id, answer.question);
            if (settled.get(peer.id) === versions && !decision) {
                status.set(peer.id, { ...before, state: questions.has(peer.id) ? 'waiting' : 'idle', lastError: null });
                await tellStandby(remote, peer.id, null);
                return null;
            }
            // Files first, so data that arrives next never points at a file
            // this device does not have yet.
            const syncFiles = () => {
                setProgress(peer.id, 'files', 0, 0);
                return syncBlobs(blobs, remote.blobs, (p) => setProgress(peer.id, 'files', p.bytes, p.totalBytes, {
                    files: { done: p.files, total: p.totalFiles },
                }));
            };
            // Automatic: data changes only while both devices' screens are
            // all on the home or sync screen. Until then only files (added,
            // never removed, nothing on screen changes) go across.
            const auto = !reached.firstSync && !asking;
            const screens = { here: screenState(), there: answer.screen };
            if (auto && (screens.here !== 'ready' || screens.there !== 'ready')) {
                let files = { pulled: 0, pushed: 0 };
                if (filesSettled.get(peer.id) !== versions) {
                    files = await syncFiles();
                    filesSettled.set(peer.id, versions);
                    if (files.pulled || files.pushed) {
                        recordHistory({
                            at: startedAt, durationMs: Date.now() - startedAt, peerId: peer.id, peerName: reached.name, direction: 'outgoing',
                            url: reached.url, ok: true, error: null, pulled: 0, pushed: 0, removedHere: 0, removedThere: 0,
                            files, conflictCount: 0, conflicts: [], changed: true, standby: screens,
                        });
                    }
                }
                status.set(peer.id, { ...before, state: 'standby', screens, lastError: null });
                await tellStandby(remote, peer.id, screens);
                return { standby: true, screens, files };
            }
            const files = await syncFiles();
            const deviceNames = { [deps.deviceId]: deviceName, [peer.id]: reached.name };
            const result = await syncOnce(store, remote, {
                firstSync: reached.firstSync,
                deviceNames,
                // Read when a copy is made: by then the pass has read this device's data.
                get copyLabel() { return copyLabel(); },
                onProgress: (phase, done, total) => setProgress(peer.id, phase, done, total),
                ask: asking,
                decision,
                stopped: () => pausedSince() !== null,
                clock: answer.clock,
                auto: auto ? { margin: changeMargin() } : undefined,
                ready: auto ? () => screenState() === 'ready' : undefined,
            });
            if (result.question || result.quiet) {
                // Nothing was applied. Until either side's data changes or an
                // answer comes, the next ticks only look for that answer.
                if (result.question) {
                    // Read again: the other device dated its latest changes
                    // only when this pass read its index.
                    const fresh = await remote.version(PROBE_TIMEOUT_MS).catch(() => answer);
                    setQuestion(reached, {
                        ...result.question,
                        // Which device was used more recently, for "recently used first".
                        recent: decide.recentOf({ localAt: lastUsedAt(), remoteAt: fresh.lastUsedAt, clock: fresh.clock ?? answer.clock, margin: recentMargin() }),
                    });
                }
                else {
                    questions.delete(peer.id);
                    decisions.delete(peer.id);
                }
                if (decision) decisions.delete(peer.id);
                settled.set(peer.id, versions);
                await publishQuestion(remote, peer.id, decision || result.question ? undefined : answer.question);
                status.set(peer.id, { ...before, state: result.question ? 'waiting' : 'idle', lastError: null });
                await tellStandby(remote, peer.id, null);
                if (files.pulled || files.pushed) {
                    recordHistory({
                        at: startedAt, durationMs: Date.now() - startedAt, peerId: peer.id, peerName: reached.name, direction: 'outgoing',
                        url: reached.url, ok: true, error: null, pulled: 0, pushed: 0, removedHere: 0, removedThere: 0,
                        files, conflictCount: 0, conflicts: [], changed: true, waiting: Boolean(result.question),
                    });
                }
                return result.question ? { question: true, stale: Boolean(result.stale), files } : null;
            }
            const report = { ...result, files };
            const wasAsked = questions.has(peer.id);
            questions.delete(peer.id);
            decisions.delete(peer.id);
            snoozed.delete(`out:${peer.id}`);
            if (wasAsked || decision) await publishQuestion(remote, peer.id, answer.question);
            if (reached.firstSync) updatePeer({ ...reached, firstSync: undefined });
            filesSettled.delete(peer.id);
            // Applying changes bumps the versions; read them again so the next
            // tick does not mistake this pass's own writes for new changes.
            if (report.diverged === 0) settled.set(peer.id, `${dataVersion()}|${(await remote.version()).version}`);
            else settled.delete(peer.id);
            status.set(peer.id, { state: 'idle', lastSyncAt: Date.now(), lastError: null, lastReport: summarize(report) });
            await tellStandby(remote, peer.id, null);
            // What this pass wrote is not a change to notice again.
            noticedVersion = dataVersion();
            const changed = Boolean(report.pulled || report.pushed || report.removedHere || report.removedThere || files.pulled || files.pushed);
            if (changed) {
                logger.info(`[Sync] ${peer.name || peer.id}: pulled ${report.pulled}, pushed ${report.pushed}, removed ${report.removedHere}/${report.removedThere}, conflicts ${report.conflicts.length}, files ${files.pulled}/${files.pushed}`);
            }
            recordHistory({
                at: startedAt, durationMs: Date.now() - startedAt, peerId: peer.id, peerName: reached.name, direction: 'outgoing',
                url: reached.url, ok: true, error: null,
                pulled: report.pulled, pushed: report.pushed, removedHere: report.removedHere, removedThere: report.removedThere,
                files, conflictCount: attentionCount(report.conflicts),
                // Which side each item both devices changed was settled on, by name.
                conflicts: report.conflicts.slice(0, 20).map(conflict => historyConflict(conflict, report.names)),
                mode: reached.firstSync ? 'first' : auto ? 'auto' : 'ask',
                uncertain: report.uncertain ?? 0,
                // The answer this pass applied, and on which device it was given.
                answer: decision ? { choice: decision.choice, via: decision.via ?? null, at: decision.at, here: answeredHere } : null,
                changed: changed || report.conflicts.length > 0,
            });
            return report;
        } catch (error) {
            if (error?.code === 'SYNC_NOT_READY') {
                // A screen moved away from home just before the write; nothing
                // was written on the side that refused. The next pass goes on.
                settled.delete(peer.id);
                const screens = { here: screenState(), there: error.side === 'remote' ? 'busy' : 'ready' };
                status.set(peer.id, { ...before, state: 'standby', screens, lastError: null });
                return { standby: true, screens, files: { pulled: 0, pushed: 0 } };
            }
            if (error?.code === 'SYNC_PAUSED') {
                // This device or the other one went to rest during the pass,
                // before anything was written. Not a failure.
                settled.delete(peer.id);
                status.set(peer.id, { ...before, state: pausedSince() !== null ? (before.state ?? 'idle') : 'paused', lastError: null });
                return null;
            }
            const offline = isOffline(error);
            if (offline && !relocated) {
                const moved = await relocate(reached).catch(() => null);
                if (moved) return syncPeer(moved, true);
            }
            status.set(peer.id, {
                ...before,
                state: offline ? 'offline' : 'error',
                lastError: offline ? null : String(error?.message || error),
            });
            if (!offline) logger.warn(`[Sync] ${peer.name || peer.id}: ${error?.message || error}`);
            // A device that stays unreachable is written down once, not every tick.
            if (!offline || before.state !== 'offline') {
                recordHistory({
                    at: startedAt, durationMs: Date.now() - startedAt, peerId: peer.id, peerName: reached.name, direction: 'outgoing',
                    url: reached.url, ok: false, offline, error: offline ? null : String(error?.message || error),
                    // Where a cut-off pass stopped; files copied before that stay copied.
                    stoppedAt: progress?.peerId === peer.id ? { phase: progress.phase, percent: progress.percent } : null,
                    pulled: 0, pushed: 0, removedHere: 0, removedThere: 0, files: { pulled: 0, pushed: 0 },
                    conflictCount: 0, conflicts: [], changed: true,
                });
            }
            throw error;
        } finally {
            if (progress?.peerId === peer.id) progress = null;
        }
    }

    /** One pass over every paired device; never rejects. */
    function syncAll() {
        if (running) return running;
        // Resting: this device starts nothing (see /api/sync/pause).
        if (pausedSince() !== null) return Promise.resolve({});
        running = (async () => {
            const reports = {};
            for (const peer of Object.values(getPeers())) {
                try { reports[peer.id] = await syncPeer(peer); } catch { reports[peer.id] = null; }
            }
            return reports;
        })().finally(() => { running = null; });
        return running;
    }

    // ── Routes this device's own UI calls ────────────────────────────────────

    app.get('/api/sync/status', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const screen = req.headers['x-session-id'];
            const now = Date.now();
            if (typeof screen === 'string' && screen) screens.set(screen, now);
            for (const [id, seen] of screens) if (now - seen > SCREEN_SEEN_MS) screens.delete(id);
            res.json({
                deviceId: deps.deviceId,
                name: deviceName,
                syncing: running !== null,
                ask: askEveryTime(),
                mode: syncMode(),
                // This device's screens: ready (all on home or sync), busy, none.
                screen: screenState(),
                lastUsedAt: lastUsedAt(),
                paused: pausedSince() === null ? null : { at: pausedSince() },
                // Other screens using this server right now (a phone connected
                // to this PC, say). The screen asking is not counted.
                otherScreens: [...screens.keys()].filter(id => id !== screen).length,
                questions: questionList(),
                progress,
                dataEpoch: getMeta('epoch') ?? 0,
                // Other devices' "what I had open" rows, and a count of their changes.
                devices: otherRows(),
                devicesEpoch: getMeta('devicesEpoch') ?? 0,
                undo: undoState(),
                passwordSet: Boolean(deps.hasPassword()),
                peers: Object.values(getPeers()).map(peer => ({
                    id: peer.id,
                    name: peer.name,
                    url: peer.url,
                    urls: urlsOf(peer),
                    ...(status.get(peer.id) ?? { state: 'idle' }),
                })),
                // Devices that paired with this one (they sync from their side).
                inboundDevices: Object.keys(getMeta('tokens') ?? {}).length,
                inbound: Object.values(getMeta('tokens') ?? {}).map(device => ({
                    id: device.deviceId, name: device.name, pairedAt: device.pairedAt, lastSeenAt: inboundSeen.get(device.deviceId) ?? null,
                    paused: inboundPaused.get(device.deviceId) === true,
                    // Waiting for both devices' screens; only while that device keeps calling.
                    standby: Date.now() - (inboundSeen.get(device.deviceId) ?? 0) < 60_000 ? inboundStandby.get(device.deviceId) ?? null : null,
                })),
            });
        } catch (error) { next(error); }
    });

    // Pair with another device: its address and its password, plus how to
    // combine the two devices' existing data (see FIRST_SYNC_MODES).
    app.post('/api/sync/peers', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const url = String(req.body?.url ?? '').trim().replace(/\/+$/, '');
            const firstSync = req.body?.firstSync;
            if (!/^https?:\/\//.test(url)) return res.status(400).json({ error: 'url must start with http:// or https://' });
            if (!FIRST_SYNC_MODES.includes(firstSync)) return res.status(400).json({ error: 'firstSync is required', modes: FIRST_SYNC_MODES });

            let peer;
            try {
                peer = await pairWith(url, String(req.body?.password ?? ''));
            } catch (error) {
                return res.status(502).json({ error: String(error?.message || error), code: error?.code ?? 'PAIR_FAILED' });
            }
            if (peer.id === deps.deviceId) return res.status(400).json({ error: 'That address is this device.' });
            const { addresses, ...paired } = peer;
            const existing = getPeers()[peer.id];
            // Pairing again (at another address, say) keeps what the two
            // devices already agreed on; firstSync applies to a new pair only.
            const saved = existing
                ? { ...existing, name: paired.name, token: paired.token, url: paired.url, urls: unique([paired.url, ...urlsOf(existing), ...addresses]) }
                : { ...paired, urls: unique([paired.url, ...addresses]), firstSync };
            savePeer(saved);
            try {
                const report = await syncPeer(saved);
                res.json({ ok: true, peer: { id: peer.id, name: peer.name, url: peer.url }, report: report && summarize(report) });
            } catch (error) {
                res.status(502).json({ error: String(error?.message || error), code: 'FIRST_SYNC_FAILED', peer: { id: peer.id } });
            }
        } catch (error) { next(error); }
    });

    app.delete('/api/sync/peers/:id', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const peers = getPeers();
            delete peers[req.params.id];
            setMeta('peers', peers);
            status.delete(req.params.id);
            settled.delete(req.params.id);
            questions.delete(req.params.id);
            decisions.delete(req.params.id);
            res.json({ ok: true });
        } catch (error) { next(error); }
    });

    // Another address for a paired device (its Tailscale address, say).
    app.post('/api/sync/peers/:id/urls', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const peer = getPeers()[req.params.id];
            if (!peer) return res.status(404).json({ error: 'Unknown device' });
            const url = String(req.body?.url ?? '').trim().replace(/\/+$/, '');
            if (!/^https?:\/\//.test(url)) return res.status(400).json({ error: 'url must start with http:// or https://' });
            let hello;
            try {
                const response = await fetch(`${url}/api/sync/hello`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
                hello = await response.json();
            } catch (error) {
                return res.status(502).json({ error: String(error?.message || error), code: 'UNREACHABLE' });
            }
            if (hello?.app !== APP_TAG || hello.deviceId !== peer.id) {
                return res.status(409).json({ error: 'Another device answered at that address.', code: 'OTHER_DEVICE' });
            }
            const saved = { ...peer, urls: unique([...urlsOf(peer), url]) };
            savePeer(saved);
            res.json({ ok: true, urls: urlsOf(saved) });
        } catch (error) { next(error); }
    });

    app.get('/api/sync/history', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            res.json({ entries: getMeta('history') ?? [] });
        } catch (error) { next(error); }
    });

    app.post('/api/sync/run', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            if (pausedSince() !== null) return res.status(409).json({ error: 'This device is resting.', code: 'SYNC_PAUSED' });
            // Asked for by hand: questions put off with "later" come back.
            snoozed.clear();
            const reports = await syncAll();
            res.json({ ok: true, reports: Object.fromEntries(Object.entries(reports).map(([id, r]) => [id, r && summarize(r)])) });
        } catch (error) { next(error); }
    });

    /** Every open question, from this device's side, for the screen. */
    function questionList() {
        const peers = getPeers();
        const tokens = Object.values(getMeta('tokens') ?? {});
        const outgoing = [...questions].filter(([peerId]) => peerId in peers).map(([peerId, question]) => ({
            ...question,
            role: 'outgoing',
            peerId,
            peerName: peers[peerId].name || question.peerName || peerId,
            snoozed: snoozed.get(`out:${peerId}`) === question.signature,
            answered: decisions.get(peerId)?.signature === question.signature ? decisions.get(peerId).choice : null,
            peerPaused: status.get(peerId)?.state === 'paused',
        }));
        const incoming = [...inboundQuestions].map(([deviceId, question]) => ({
            ...question,
            role: 'incoming',
            peerId: deviceId,
            peerName: tokens.find(device => device.deviceId === deviceId)?.name || deviceId,
            snoozed: snoozed.get(`in:${deviceId}`) === question.signature,
            // Turned back to this side for the screen.
            answered: inboundDecisions.has(deviceId) ? decide.flipDecision(inboundDecisions.get(deviceId)).choice : null,
            peerPaused: inboundPaused.get(deviceId) === true,
        }));
        return [...outgoing, ...incoming];
    }

    // The user's answer to a question: { role, peerId, signature, choice, picks }.
    app.post('/api/sync/answer', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const { role, peerId } = req.body ?? {};
            const outgoing = role === 'outgoing';
            const question = outgoing ? questions.get(peerId) : inboundQuestions.get(peerId);
            // Answered on the other device already, or the data moved on.
            if (!question || question.signature !== req.body?.signature) {
                if (!decide.CHOICES.includes(req.body?.choice)) return res.status(400).json({ error: 'Unknown answer', choices: decide.CHOICES });
                return res.status(409).json({ error: 'That question is no longer open.', code: 'QUESTION_GONE' });
            }
            // "Recently used first" becomes "this device first" or "the other
            // first" here, by the question as this device sees it.
            let resolved;
            try {
                resolved = decide.resolveRecent(req.body, question);
            } catch (error) {
                return res.status(409).json({ error: error.message, code: error.code });
            }
            const decision = decide.sanitizeDecision({ ...resolved, at: Date.now() }, question);
            if (!decision) return res.status(400).json({ error: 'Unknown answer', choices: decide.CHOICES });
            if (decision.choice === 'later') {
                snoozed.set(`${outgoing ? 'out' : 'in'}:${peerId}`, question.signature);
                return res.json({ ok: true, later: true });
            }
            snoozed.delete(`${outgoing ? 'out' : 'in'}:${peerId}`);
            if (!outgoing) {
                // The device that asked applies it with its next look (seconds).
                inboundDecisions.set(peerId, decide.flipDecision(decision));
                return res.json({ ok: true, waiting: 'peer', choice: decision.choice, via: decision.via ?? null });
            }
            decisions.set(peerId, decision);
            if (pausedSince() !== null) return res.json({ ok: true, waiting: 'paused' });
            // A pass already under way read the state before this answer.
            await syncAll();
            if (decisions.has(peerId)) await syncAll();
            const open = questions.get(peerId);
            res.json({
                ok: true,
                choice: decision.choice,
                via: decision.via ?? null,
                applied: !open,
                // Changed meanwhile: asked again about what is there now.
                asked: open ? open.signature !== decision.signature : false,
                waiting: open && decisions.has(peerId) ? (status.get(peerId)?.state === 'paused' ? 'peer-paused' : 'retry') : null,
            });
        } catch (error) { next(error); }
    });

    // How this device syncs: { mode: 'auto' | 'ask' }. The older { ask } is
    // still understood (true: ask, false: auto).
    app.post('/api/sync/settings', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const mode = req.body?.mode === 'auto' || req.body?.mode === 'ask' ? req.body.mode
                : typeof req.body?.ask === 'boolean' ? (req.body.ask ? 'ask' : 'auto') : null;
            if (!mode) return res.status(400).json({ error: 'mode must be auto or ask' });
            const { ask: _old, ...kept } = getMeta('settings') ?? {};
            setMeta('settings', { ...kept, mode });
            settled.clear();
            filesSettled.clear();
            res.json({ ok: true, mode: syncMode(), ask: askEveryTime() });
        } catch (error) { next(error); }
    });

    // A screen of this device tells where it is: home, sync (the device sync
    // settings page), other (a chat, other settings...) or hidden (put away).
    // Repeated every few seconds while shown; a screen that stops is gone
    // after the presence TTL. Moving to home or sync starts a pass soon.
    app.post('/api/sync/presence', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const id = req.headers['x-session-id'];
            const screen = req.body?.screen;
            if (typeof id !== 'string' || !id) return res.status(400).json({ error: 'x-session-id is required' });
            if (!SCREEN_KINDS.has(screen)) return res.status(400).json({ error: 'screen must be home, sync, other or hidden' });
            const before = screenState();
            const moved = presence.get(id)?.screen !== screen;
            if (screen === 'hidden') presence.delete(id);
            else presence.set(id, { screen, at: Date.now() });
            const now = screenState();
            // Arrived on home or sync with every screen: catch up within
            // seconds (the pass dates what changed). Otherwise, date what was
            // changed on the screen just left.
            const arrived = now === 'ready' && before !== 'ready' && pausedSince() === null;
            if (arrived && Object.keys(getPeers()).length > 0) setTimeout(() => { void syncAll(); }, NOTICE_DELAY_MS).unref?.();
            else if (moved) noticeSoon();
            res.json({ ok: true, screen: now, dataEpoch: getMeta('epoch') ?? 0, devicesEpoch: getMeta('devicesEpoch') ?? 0, syncing: running !== null });
        } catch (error) { next(error); }
    });

    // Rest: this device neither starts passes nor answers other devices'
    // until it is resumed; nothing comes in, nothing goes out, files included.
    // Kept across restarts.
    app.post('/api/sync/pause', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            if (typeof req.body?.paused !== 'boolean') return res.status(400).json({ error: 'paused must be true or false' });
            const paused = req.body.paused;
            if (paused && pausedSince() === null) setMeta('paused', { at: Date.now() });
            if (!paused) setMeta('paused', null);
            // Let the devices this one syncs with show it as resting. Best effort.
            for (const peer of Object.values(getPeers())) {
                void (async () => {
                    for (const url of urlsOf(peer)) {
                        try {
                            await remotePeer({ ...peer, url }).question({ paused });
                            return;
                        } catch { /* next address */ }
                    }
                })();
            }
            if (!paused) {
                // What piled up meanwhile is asked about now.
                snoozed.clear();
                settled.clear();
                void syncAll();
            }
            res.json({ ok: true, paused: pausedSince() === null ? null : { at: pausedSince() } });
        } catch (error) { next(error); }
    });

    app.get('/api/sync/lan', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            res.json(lan.state());
        } catch (error) { next(error); }
    });

    // Whether devices on the local network may sync with this one.
    app.post('/api/sync/lan', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const enabled = req.body?.enabled === true;
            const port = Number.isInteger(req.body?.port) ? req.body.port : DEFAULT_SYNC_PORT;
            // Pairing proves knowledge of the password; without one, any
            // device on the network could pair.
            if (enabled && !deps.hasPassword()) {
                return res.status(409).json({ error: 'Set a password before accepting devices on the local network.', code: 'PASSWORD_REQUIRED' });
            }
            try {
                const state = enabled ? await lan.enable(port) : (await lan.disable(), lan.state());
                // Keep the port actually bound, so a restart comes back on it.
                setMeta('lan', { enabled, port: state.port ?? port });
                res.json(state);
            } catch (error) {
                res.status(409).json({ error: String(error?.message || error), code: error?.code ?? 'LAN_FAILED' });
            }
        } catch (error) { next(error); }
    });

    // Puts back the data from before sync last changed it. The next pass
    // sees the restored data as this device's own new edits and passes it on.
    app.post('/api/sync/undo', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const restored = await deps.exclusive(async () => {
                if (!undoState().available) return false;
                try {
                    await deps.undo.restore();
                } finally {
                    bumpEpoch();
                    deps.onDataReplaced();
                }
                setMeta('undo', null);
                deps.undo.drop();
                return true;
            });
            if (!restored) return res.status(409).json({ error: 'Nothing to undo.', code: 'NOTHING_TO_UNDO' });
            res.json({ ok: true, dataEpoch: getMeta('epoch') ?? 0 });
        } catch (error) { next(error); }
    });

    app.post('/api/sync/discover', async (req, res, next) => {
        try {
            if (!await checkAuth(req, res)) return;
            const paired = getPeers();
            const devices = (await lan.discover()).map(device => ({ ...device, paired: device.deviceId in paired }));
            res.json({ devices });
        } catch (error) { next(error); }
    });

    async function pairWith(url, password) {
        const request = async (path, init) => {
            const response = await fetch(url + path, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
            return { response, body: await response.json().catch(() => ({})) };
        };
        const post = (path, body, headers = {}) => request(path, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...headers },
            body: JSON.stringify(body),
        });
        const hello = await request('/api/sync/hello');
        if (!hello.response.ok || hello.body.app !== APP_TAG) throw coded('That address is not a compatible device.', 'NOT_A_DEVICE');
        if (hello.body.protocol !== PROTOCOL) throw coded('The other device runs an incompatible version.', 'PROTOCOL_MISMATCH');
        // The server compares against the hash its own /api/crypto produces.
        const login = await post('/api/login', { password: sha256(password) });
        if (!login.response.ok || !login.body.token) throw coded('The password was not accepted.', 'BAD_PASSWORD');
        const paired = await post('/api/sync/pair', { deviceId: deps.deviceId, name: deviceName }, { 'risu-auth': login.body.token });
        if (!paired.response.ok || !paired.body.token) throw coded('Pairing was refused.', 'PAIR_REFUSED');
        return {
            id: paired.body.deviceId, name: paired.body.name, url, token: paired.body.token,
            addresses: Array.isArray(paired.body.addresses) ? paired.body.addresses : [],
        };
    }

    let timer = null;
    let questionTimer = null;
    return {
        store,
        syncAll,
        start() {
            const interval = Number(process.env.POCKETRISU_SYNC_INTERVAL_MS) || DEFAULT_INTERVAL_MS;
            timer = setInterval(() => { void syncAll().then(() => notice()); }, interval);
            timer.unref();
            // An answer given on the other device is picked up within seconds.
            // Each look is one small request while nothing changed.
            const questionPoll = Number(process.env.POCKETRISU_SYNC_QUESTION_POLL_MS) || DEFAULT_QUESTION_POLL_MS;
            // Likewise, while this device waits on the home or sync screen for
            // the other one to get there: one small request per look.
            const waitingForOther = () => screenState() === 'ready' && [...status.values()].some(s => s.state === 'standby');
            questionTimer = setInterval(() => { if (questions.size > 0 || waitingForOther()) syncAll(); }, questionPoll);
            questionTimer.unref();
            const saved = getMeta('lan');
            if (saved?.enabled) {
                lan.enable(saved.port).catch(error => logger.warn(`[Sync] Cannot accept devices on the local network: ${error?.message || error}`));
            }
            syncAll();
        },
        async stop() {
            if (timer) clearInterval(timer);
            if (questionTimer) clearInterval(questionTimer);
            if (noticeTimer) clearTimeout(noticeTimer);
            timer = null;
            questionTimer = null;
            await lan.disable();
        },
    };
}

function coded(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
}

/** What the UI needs from a report; the conflict list is kept short. */
function summarize(report) {
    // Stopped at a question: nothing applied yet.
    if (report.question) return { question: true, stale: Boolean(report.stale), files: report.files };
    // Waiting for both devices to be on the home or sync screen.
    if (report.standby) return { standby: true, screens: report.screens, files: report.files };
    return {
        pulled: report.pulled,
        rowsPulled: report.rowsPulled ?? 0,
        pushed: report.pushed,
        removedHere: report.removedHere,
        removedThere: report.removedThere,
        diverged: report.diverged,
        skipped: report.skipped,
        files: report.files,
        conflicts: report.conflicts.slice(0, 50),
        conflictCount: attentionCount(report.conflicts),
        auto: Boolean(report.auto),
        uncertain: report.uncertain ?? 0,
    };
}

/** A conflict as the history keeps it: what, which side it was settled on, and its name. */
function historyConflict({ id, kind, winner, uncertain }, names = {}) {
    const entry = { id, kind };
    if (winner) entry.winner = winner;
    if (names[id]) entry.name = names[id];
    if (uncertain) entry.uncertain = true;
    return entry;
}

// Conflicts the user should look at: a chat kept as a copy, or an item
// deleted on one side that came back because the other side edited it.
// Merged list orders and newest-wins picks resolve themselves and are only
// listed in the history, not counted as problems.
const ATTENTION_KINDS = new Set(['chat-copy-kept', 'edit-over-delete']);
function attentionCount(conflicts) {
    return conflicts.filter(conflict => ATTENTION_KINDS.has(conflict.kind)).length;
}

module.exports = { install, PROTOCOL };
