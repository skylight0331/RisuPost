'use strict';
// Files the database refers to but does not contain: assets (kv rows named
// after their content) and inlay images (files in save/inlays). They are
// never edited in place, so syncing them is a union: each side fetches what
// it lacks. Nothing is deleted here; each device clears out files it no longer
// references on its own, and a file removed by mistake simply comes back.

const fsp = require('fs/promises');
const path = require('path');

const ASSET_PREFIX = 'assets/';
const MAX_BATCH_BYTES = 24 * 1024 * 1024;
const MAX_BATCH_ITEMS = 64;

// Inlay data and its metadata sidecar; never thumbnails, markers or paths.
const isInlayName = (name) => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
const isAssetKey = (key) => typeof key === 'string' && key.startsWith(ASSET_PREFIX) && key.length > ASSET_PREFIX.length;

/**
 * @param {{ kvGet: Function, kvSet: Function, kvListWithSizes: Function, inlayDir: string }} deps
 */
function createBlobStore({ kvGet, kvSet, kvListWithSizes, inlayDir }) {
    async function listInlays() {
        let entries;
        try {
            entries = await fsp.readdir(inlayDir, { withFileTypes: true });
        } catch (error) {
            if (error.code === 'ENOENT') return [];
            throw error;
        }
        const files = entries.filter(entry => entry.isFile() && isInlayName(entry.name));
        return Promise.all(files.map(async entry => [entry.name, (await fsp.stat(path.join(inlayDir, entry.name))).size]));
    }

    return {
        /** @returns {Promise<{ assets: [string, number][], inlays: [string, number][] }>} names with sizes */
        async list() {
            return {
                assets: kvListWithSizes(ASSET_PREFIX).map(({ key, size }) => [key, size]),
                inlays: await listInlays(),
            };
        },

        async read({ assets = [], inlays = [] }) {
            const result = { assets: {}, inlays: {} };
            for (const key of assets.filter(isAssetKey)) {
                const value = kvGet(key);
                if (value) result.assets[key] = Buffer.from(value);
            }
            for (const name of inlays.filter(isInlayName)) {
                try {
                    result.inlays[name] = await fsp.readFile(path.join(inlayDir, name));
                } catch (error) {
                    if (error.code !== 'ENOENT') throw error;
                }
            }
            return result;
        },

        /** Stores what is missing; never replaces a file this device already has. */
        async write({ assets = {}, inlays = {} }) {
            let written = 0;
            for (const [key, value] of Object.entries(assets)) {
                if (!isAssetKey(key) || kvGet(key)) continue;
                kvSet(key, Buffer.from(value));
                written++;
            }
            const names = Object.keys(inlays).filter(isInlayName);
            if (names.length > 0) await fsp.mkdir(inlayDir, { recursive: true });
            for (const name of names) {
                const target = path.join(inlayDir, name);
                if (await exists(target)) continue;
                // Written under a name listInlays skips, then renamed: a write
                // cut off midway must not leave a short file that, being
                // present, would never be fetched again.
                const partial = path.join(inlayDir, `.partial-${process.pid}-${name}`);
                try {
                    await fsp.writeFile(partial, Buffer.from(inlays[name]));
                    if (await exists(target)) continue;
                    await fsp.rename(partial, target);
                    written++;
                } finally {
                    await fsp.rm(partial, { force: true }).catch(() => {});
                }
            }
            return written;
        },
    };
}

async function exists(file) {
    try {
        await fsp.access(file);
        return true;
    } catch {
        return false;
    }
}

/** Splits [name, size] pairs into groups small enough for one request. */
function batches(items) {
    const result = [];
    let current = [];
    let bytes = 0;
    for (const [name, size] of items) {
        if (current.length > 0 && (bytes + size > MAX_BATCH_BYTES || current.length >= MAX_BATCH_ITEMS)) {
            result.push(current);
            current = [];
            bytes = 0;
        }
        current.push(name);
        bytes += size;
    }
    if (current.length > 0) result.push(current);
    return result;
}

/**
 * Copies to each side the files only the other has. Each batch is stored as
 * soon as it arrives, so a pass cut off midway leaves the files already
 * copied in place, and the next pass asks only for the rest.
 * @param {(progress: { bytes: number, totalBytes: number, files: number, totalFiles: number }) => void} [onProgress]
 * @returns {Promise<{ pulled: number, pushed: number }>}
 */
async function syncBlobs(local, remote, onProgress = () => {}) {
    const [here, there] = await Promise.all([local.list(), remote.list()]);
    const counts = { pulled: 0, pushed: 0 };
    const missing = (fromList, toList, kind) => {
        const have = new Set(toList[kind].map(([name]) => name));
        return fromList[kind].filter(([name]) => !have.has(name));
    };
    const plan = [];
    for (const [from, to, fromList, toList, counter] of [[remote, local, there, here, 'pulled'], [local, remote, here, there, 'pushed']]) {
        for (const kind of ['assets', 'inlays']) {
            const items = missing(fromList, toList, kind);
            if (items.length > 0) plan.push({ from, to, kind, items, counter });
        }
    }
    const sizes = new Map();
    const progress = { bytes: 0, totalBytes: 0, files: 0, totalFiles: 0 };
    for (const { kind, items } of plan) {
        for (const [name, size] of items) {
            sizes.set(`${kind}/${name}`, size);
            progress.totalBytes += size;
            progress.totalFiles++;
        }
    }
    onProgress({ ...progress });
    for (const { from, to, kind, items, counter } of plan) {
        for (const names of batches(items)) {
            const payload = await from.read({ [kind]: names });
            counts[counter] += await to.write({ [kind]: payload[kind] });
            for (const name of names) progress.bytes += sizes.get(`${kind}/${name}`) ?? 0;
            progress.files += names.length;
            onProgress({ ...progress });
        }
    }
    return counts;
}

module.exports = { createBlobStore, syncBlobs, batches };
