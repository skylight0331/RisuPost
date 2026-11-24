'use strict';
// Routes for the native app shells (src-tauri, android). Installed only when
// the shell started this server with POCKETRISU_SHELL_TOKEN, so a plain server
// has none of them.
//
//  Page side (server JWT):
//    GET  /api/app/info                 data folder, free space, platform
//    POST /api/app/data-location        { path, mode?: 'move'|'use-existing', cancel? }
//    POST /api/app/pick-folder          native folder dialog, via the shell
//    POST /api/app/notify               { title, body } OS notification, via the shell
//    GET  /api/app/page-events          long poll: [{ type: 'open-file', ... }]
//    GET  /api/app/open-files/:id       bytes of a file the shell was asked to open (once)
//  Shell side (x-risupost-shell header):
//    GET  /api/app/shell-events         long poll: [{ id, type: 'notify'|'pick-folder', ... }]
//    POST /api/app/shell-events/reply   { id, path }
//    POST /api/app/open-files           { paths: [...] }
//
// A data folder move is only recorded here (data-location.json in the default
// data folder); the shell performs it at its next start, before this server runs.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const nodeCrypto = require('crypto');

const CONFIG_FILE = 'data-location.json';
const LONG_POLL_MS = 25_000;
const PICK_TIMEOUT_MS = 10 * 60_000;
const EVENT_TTL_MS = 10 * 60_000;
const SHELL_SEEN_MS = 60_000;
const SIZE_CACHE_MS = 60_000;
const MAX_OPEN_FILE_BYTES = 2 * 1024 * 1024 * 1024;
const OPEN_KINDS = { '.charx': 'character', '.risum': 'module', '.risup': 'preset' };
// Entries of the data folder the move leaves behind (see src-tauri/src/main.rs).
const NOT_MOVED = new Set([CONFIG_FILE, `${CONFIG_FILE}.tmp`, 'dev']);
// Left in the new folder by a move that was cut off (MOVING_MARKER in
// src-tauri/src/data_location.rs); lists the top-level entries it copied.
const MOVING_MARKER = '.risupost-moving';
const NEVER_CLEARED = new Set([...NOT_MOVED, MOVING_MARKER].map((n) => n.toLowerCase()));

/** Entries an interrupted move left in `dir`, or null when it has no marker. */
function readMovingMarker(dir) {
    let text;
    try { text = fs.readFileSync(path.join(dir, MOVING_MARKER), 'utf-8'); } catch { return null; }
    let entries = [];
    try { entries = JSON.parse(text)?.entries; } catch { /* unreadable: clear nothing */ }
    if (!Array.isArray(entries)) entries = [];
    // Plain top-level names only, never app config.
    return entries.filter((n) => typeof n === 'string' && n && n !== '.' && n !== '..' &&
        !/[\\/:\0]/.test(n) && !NEVER_CLEARED.has(n.toLowerCase()));
}

/** Removes what an interrupted move copied into `dir` (only the entries its marker lists), then the marker. */
async function clearInterruptedMove(dir) {
    const entries = readMovingMarker(dir);
    if (!entries) return;
    for (const name of entries) {
        await fsp.rm(path.join(dir, name), { recursive: true, force: true });
    }
    await fsp.unlink(path.join(dir, MOVING_MARKER));
}

function digest(text) {
    return nodeCrypto.createHash('sha256').update(String(text)).digest();
}

function isLoopback(req) {
    const addr = String(req.socket?.remoteAddress || '');
    return !req.headers['x-forwarded-for'] &&
        (addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1');
}

function createShellTokenCheck(shellToken) {
    const expected = digest(shellToken);
    return (req) => {
        const given = req.headers['x-risupost-shell'];
        if (!shellToken || typeof given !== 'string' || !given || !isLoopback(req)) return false;
        return nodeCrypto.timingSafeEqual(digest(given), expected);
    };
}

function normalizeForCompare(p, win) {
    let text = path.resolve(p);
    if (win) text = text.replace(/\//g, '\\').toLowerCase();
    return text.replace(/[\\/]+$/, '');
}

function samePath(a, b, win = process.platform === 'win32') {
    return normalizeForCompare(a, win) === normalizeForCompare(b, win);
}

function isInside(child, parent, win = process.platform === 'win32') {
    const c = normalizeForCompare(child, win);
    const p = normalizeForCompare(parent, win);
    const sep = win ? '\\' : '/';
    return c !== p && c.startsWith(p.endsWith(sep) ? p : p + sep);
}

function hasRisuPostData(dir) {
    try { return fs.statSync(path.join(dir, 'save')).isDirectory(); } catch { return false; }
}

function listEntries(dir) {
    try { return fs.readdirSync(dir); } catch { return []; }
}

/**
 * Checks a folder chosen as the new data folder. Synchronous file checks only;
 * free space is checked by the caller. Returns { ok, path } or { ok: false, code, error }.
 */
function validateTarget(raw, { currentDir, defaultDir, win = process.platform === 'win32' }) {
    if (typeof raw !== 'string' || !raw.trim()) return { ok: false, code: 'INVALID', error: 'No folder given' };
    const given = raw.trim();
    const absolute = win ? path.win32.isAbsolute(given) && /^[a-zA-Z]:[\\/]/.test(given) : path.isAbsolute(given);
    if (!absolute) return { ok: false, code: 'INVALID', error: 'Use a full path such as D:\\RisuPost' };
    if (given.includes('\0')) return { ok: false, code: 'INVALID', error: 'Invalid path' };
    const target = path.resolve(given);
    if (samePath(target, currentDir, win)) return { ok: false, code: 'SAME', error: 'This is the current data folder', path: target };
    if (isInside(target, currentDir, win) || isInside(currentDir, target, win)) {
        return { ok: false, code: 'NESTED', error: 'The folder must not be inside the current data folder or contain it', path: target };
    }
    if (defaultDir && !samePath(target, defaultDir, win) && isInside(target, defaultDir, win)) {
        return { ok: false, code: 'NESTED', error: 'The folder must not be inside the default data folder', path: target };
    }
    let stat = null;
    try { stat = fs.statSync(target); } catch { /* created at the move */ }
    if (stat && !stat.isDirectory()) return { ok: false, code: 'NOT_DIR', error: 'That path is a file', path: target };
    // A half copy from a move that was cut off: not RisuPost data. A new move
    // clears what that move copied; anything else in the folder is checked below.
    const leftover = stat ? readMovingMarker(target) : null;
    const fold = (n) => win ? n.toLowerCase() : n;
    const leftoverNames = new Set((leftover || []).map(fold));
    if (stat) {
        if (!leftover && hasRisuPostData(target) && !samePath(target, defaultDir || '', win)) {
            return { ok: false, code: 'HAS_DATA', error: 'The folder already has RisuPost data', path: target };
        }
        const existing = new Set(listEntries(target).filter((n) => n !== MOVING_MARKER && !leftoverNames.has(fold(n))).map(fold));
        const clash = listEntries(currentDir)
            .filter((n) => !NOT_MOVED.has(n) && n !== MOVING_MARKER)
            .find((n) => existing.has(win ? n.toLowerCase() : n));
        if (clash) return { ok: false, code: 'CONFLICT', error: `The folder already contains "${clash}"`, path: target };
        // Everything in the data folder moves with it next time (and the
        // original is deleted), so unrelated files must not live there.
        const other = listEntries(target).find((n) => !NOT_MOVED.has(n) && n !== MOVING_MARKER &&
            !leftoverNames.has(fold(n)) && !/^(desktop\.ini|thumbs\.db)$/i.test(n));
        if (other) return { ok: false, code: 'NOT_EMPTY', error: `The folder is not empty ("${other}")`, path: target };
    }
    if (leftover) return { ok: true, path: target, interrupted: true };
    return { ok: true, path: target };
}

/** Proves the folder (or its nearest existing parent) is writable, leaving nothing behind. */
async function probeWritable(target) {
    let created = null;
    try {
        if (!fs.existsSync(target)) {
            created = await fsp.mkdir(target, { recursive: true });
        }
        const probe = path.join(target, `.risupost-probe-${process.pid}-${Date.now()}`);
        await fsp.writeFile(probe, 'probe');
        await fsp.unlink(probe);
        return null;
    } catch (error) {
        return String(error?.message || error);
    } finally {
        if (created) await fsp.rm(created, { recursive: true, force: true }).catch(() => {});
    }
}

async function freeBytes(dir) {
    let probe = path.resolve(dir);
    while (true) {
        try {
            const stat = await fsp.statfs(probe);
            return Number(stat.bavail) * Number(stat.bsize);
        } catch {
            const parent = path.dirname(probe);
            if (parent === probe) return null;
            probe = parent;
        }
    }
}

async function folderSize(dir) {
    let total = 0;
    let files = 0;
    const stack = [dir];
    while (stack.length) {
        const current = stack.pop();
        let items;
        try { items = await fsp.readdir(current, { withFileTypes: true }); } catch { continue; }
        for (const item of items) {
            const full = path.join(current, item.name);
            if (current === dir && NOT_MOVED.has(item.name)) continue;
            if (item.isDirectory()) stack.push(full);
            else if (item.isFile()) {
                try { total += (await fsp.stat(full)).size; files++; } catch { /* vanished */ }
            }
        }
    }
    return { bytes: total, files };
}

function readConfig(defaultDir) {
    try { return JSON.parse(fs.readFileSync(path.join(defaultDir, CONFIG_FILE), 'utf-8')) || {}; } catch { return {}; }
}

function writeConfig(defaultDir, config) {
    const file = path.join(defaultDir, CONFIG_FILE);
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(config, null, 2));
    fs.renameSync(temp, file);
}

/** A queue read by one long-polling reader at a time; events are delivered once. */
function createEventQueue() {
    let items = [];
    const waiters = new Set();
    function prune() {
        const now = Date.now();
        items = items.filter((e) => e.expires > now);
    }
    function flush() {
        prune();
        if (!items.length) return;
        const waiter = waiters.values().next().value;
        if (!waiter) return;
        waiters.delete(waiter);
        const out = items.map(({ expires, ...event }) => event);
        items = [];
        waiter(out);
    }
    return {
        push(event) {
            items.push({ id: nodeCrypto.randomBytes(8).toString('hex'), ...event, expires: Date.now() + EVENT_TTL_MS });
            flush();
        },
        wait(req, res, timeoutMs = LONG_POLL_MS) {
            let done = false;
            const finish = (events) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                waiters.delete(finish);
                if (!res.headersSent) res.json({ events });
            };
            const timer = setTimeout(() => finish([]), timeoutMs);
            waiters.add(finish);
            req.on('close', () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                waiters.delete(finish);
            });
            flush();
        },
        size: () => (prune(), items.length),
    };
}

function install({ app, checkAuth, shellToken, dataDir = process.cwd(), defaultDataDir = process.env.RISUPOST_DEFAULT_DATA_DIR || '', platform = process.env.RISUPOST_SHELL_PLATFORM || '', logger = console }) {
    if (!shellToken) return null;
    const isShell = createShellTokenCheck(shellToken);
    const shellEvents = createEventQueue();
    const pageEvents = createEventQueue();
    const pendingPicks = new Map();
    const openFiles = new Map();
    let lastShellPoll = 0;
    let sizeCache = null;
    const canMove = !!defaultDataDir && platform === 'windows';
    const currentDir = path.resolve(dataDir);

    async function dataSize() {
        if (sizeCache && Date.now() - sizeCache.at < SIZE_CACHE_MS) return sizeCache.value;
        const value = await folderSize(currentDir);
        sizeCache = { at: Date.now(), value };
        return value;
    }

    const shellOnly = (handler) => async (req, res) => {
        if (!isShell(req)) { res.status(403).send({ error: 'Shell only' }); return; }
        await handler(req, res);
    };
    const pageAuth = (handler, { loopback = false } = {}) => async (req, res) => {
        if (!await checkAuth(req, res)) return;
        if (loopback && !isLoopback(req)) { res.status(403).send({ error: 'Only the app window can do this' }); return; }
        await handler(req, res);
    };
    const shellConnected = () => Date.now() - lastShellPoll < SHELL_SEEN_MS;

    app.get('/api/app/info', pageAuth(async (req, res) => {
        const config = defaultDataDir ? readConfig(defaultDataDir) : {};
        const size = await dataSize();
        res.json({
            platform: platform || process.platform,
            dataDir: currentDir,
            defaultDataDir: defaultDataDir || null,
            isDefault: !defaultDataDir || samePath(currentDir, defaultDataDir),
            freeBytes: await freeBytes(currentDir),
            dataBytes: size.bytes,
            dataFiles: size.files,
            canMove,
            canPickFolder: canMove && shellConnected(),
            pending: config.pending || null,
            lastResult: config.lastResult || null,
        });
    }));

    app.post('/api/app/data-location', pageAuth(async (req, res) => {
        if (!canMove) { res.status(404).send({ error: 'Not supported here' }); return; }
        const config = readConfig(defaultDataDir);
        if (req.body?.cancel) {
            config.pending = null;
            writeConfig(defaultDataDir, config);
            res.json({ status: 'cancelled' });
            return;
        }
        const mode = req.body?.mode === 'use-existing' ? 'use-existing' : 'move';
        const checked = validateTarget(req.body?.path, { currentDir, defaultDir: defaultDataDir });
        if (!checked.ok) {
            const usable = checked.code === 'HAS_DATA' && mode === 'use-existing';
            if (checked.code === 'SAME') {
                config.pending = null;
                writeConfig(defaultDataDir, config);
                res.json({ status: 'unchanged', path: checked.path });
                return;
            }
            if (!usable) { res.status(409).send({ code: checked.code, error: checked.error, path: checked.path }); return; }
        }
        const target = checked.path;
        if (mode === 'use-existing' && checked.interrupted) {
            res.status(409).send({ code: 'INTERRUPTED', error: 'The folder holds an unfinished copy from an interrupted move, not usable data', path: target });
            return;
        }
        if (mode === 'move' && checked.interrupted) {
            try {
                await clearInterruptedMove(target);
            } catch (error) {
                res.status(409).send({ code: 'NOT_WRITABLE', error: `Cannot clear the unfinished copy: ${error?.message || error}`, path: target });
                return;
            }
            logger.log?.(`[AppShell] Cleared the unfinished copy of an interrupted move in ${target}`);
        }
        if (mode === 'use-existing' && !hasRisuPostData(target)) {
            res.status(409).send({ code: 'NO_DATA', error: 'The folder has no RisuPost data', path: target });
            return;
        }
        if (mode === 'move') {
            const writeError = await probeWritable(target);
            if (writeError) { res.status(409).send({ code: 'NOT_WRITABLE', error: writeError, path: target }); return; }
            const [free, size] = await Promise.all([freeBytes(target), dataSize()]);
            const needed = Math.ceil(size.bytes * 1.1) + 64 * 1024 * 1024;
            if (free !== null && free < needed) {
                res.status(409).send({ code: 'NO_SPACE', error: 'Not enough free space', path: target, freeBytes: free, neededBytes: needed });
                return;
            }
        }
        config.pending = { target, mode, requestedAt: Date.now() };
        writeConfig(defaultDataDir, config);
        logger.log?.(`[AppShell] Data folder ${mode} to ${target} scheduled for the next start`);
        res.json({ status: 'scheduled', path: target, mode });
    }, { loopback: true }));

    app.post('/api/app/pick-folder', pageAuth(async (req, res) => {
        if (!canMove || !shellConnected()) { res.status(503).send({ error: 'The app shell is not connected' }); return; }
        const id = nodeCrypto.randomBytes(8).toString('hex');
        const result = await new Promise((resolve) => {
            const timer = setTimeout(() => { pendingPicks.delete(id); resolve(null); }, PICK_TIMEOUT_MS);
            pendingPicks.set(id, (picked) => { clearTimeout(timer); pendingPicks.delete(id); resolve(picked); });
            shellEvents.push({ id, type: 'pick-folder', title: String(req.body?.title || ''), start: currentDir });
        });
        res.json({ path: typeof result === 'string' && result ? result : null });
    }, { loopback: true }));

    app.post('/api/app/notify', pageAuth(async (req, res) => {
        if (!shellConnected()) { res.status(503).send({ error: 'The app shell is not connected' }); return; }
        const title = String(req.body?.title || 'RisuPost').slice(0, 200);
        const body = String(req.body?.body || '').slice(0, 500);
        shellEvents.push({ type: 'notify', title, body });
        res.json({ status: 'queued' });
    }, { loopback: true }));

    app.get('/api/app/page-events', pageAuth(async (req, res) => {
        pageEvents.wait(req, res);
    }, { loopback: true }));

    app.get('/api/app/open-files/:id', pageAuth(async (req, res) => {
        const entry = openFiles.get(String(req.params.id));
        if (!entry || entry.expires < Date.now()) { res.status(404).send({ error: 'Gone' }); return; }
        openFiles.delete(entry.id);
        res.setHeader('content-type', 'application/octet-stream');
        res.setHeader('content-length', String(entry.size));
        const stream = fs.createReadStream(entry.path);
        stream.on('error', (error) => {
            logger.error?.('[AppShell] Reading an opened file failed:', error);
            if (!res.headersSent) res.status(500).end(); else res.destroy();
        });
        stream.pipe(res);
    }, { loopback: true }));

    app.get('/api/app/shell-events', shellOnly(async (req, res) => {
        lastShellPoll = Date.now();
        const keepAlive = setInterval(() => { lastShellPoll = Date.now(); }, 5_000);
        res.on('close', () => { clearInterval(keepAlive); lastShellPoll = Date.now(); });
        shellEvents.wait(req, res);
    }));

    app.post('/api/app/shell-events/reply', shellOnly(async (req, res) => {
        const resolve = pendingPicks.get(String(req.body?.id || ''));
        if (resolve) resolve(typeof req.body?.path === 'string' ? req.body.path : null);
        res.json({ status: 'ok' });
    }));

    app.post('/api/app/open-files', shellOnly(async (req, res) => {
        const paths = Array.isArray(req.body?.paths) ? req.body.paths : [];
        let accepted = 0;
        const now = Date.now();
        for (const [id, entry] of openFiles) if (entry.expires < now) openFiles.delete(id);
        for (const raw of paths.slice(0, 50)) {
            if (typeof raw !== 'string' || !path.isAbsolute(raw)) continue;
            const kind = OPEN_KINDS[path.extname(raw).toLowerCase()];
            if (!kind) continue;
            let stat;
            try { stat = await fsp.stat(raw); } catch { continue; }
            if (!stat.isFile() || stat.size > MAX_OPEN_FILE_BYTES) continue;
            const id = nodeCrypto.randomBytes(16).toString('hex');
            const name = path.basename(raw);
            openFiles.set(id, { id, path: raw, name, kind, size: stat.size, expires: now + EVENT_TTL_MS });
            pageEvents.push({ type: 'open-file', name, kind, size: stat.size, url: `/api/app/open-files/${id}` });
            accepted++;
        }
        res.json({ accepted });
    }));

    return { pageEvents, shellEvents };
}

module.exports = { install, validateTarget, createShellTokenCheck, createEventQueue, samePath, isInside, CONFIG_FILE, MOVING_MARKER, clearInterruptedMove };
