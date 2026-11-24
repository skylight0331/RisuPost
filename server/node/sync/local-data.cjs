'use strict';
// Data a device keeps outside its database object but syncs like the rest:
// plugin storage values and deactivated characters, both in kv rows of their
// own. They are folded into the database the sync sees and split back out
// when sync replaces it, so entities.cjs and reconcile.cjs treat them like
// any other part of the database.
//
// A deactivated character travels as an ordinary character marked with
// ARCHIVED: body and chats come from this device's archive row, the marker
// holds the stub's own fields (the trash marker and the like). Which row
// holds the body (archivedAt) and the row's size are storage details of each
// device and do not travel; a device that receives a deactivated character
// stores a row of its own.

const { decompose, compose, hashValue, PLUGIN_STORAGE } = require('./entities.cjs');
const { DEVICE_SETTINGS } = require('./device-settings.cjs');

const ARCHIVED = '$syncArchived';
const STUBS = 'nodeOnlyArchivedCharacters';
// Stub fields the server derives from the archived body or from its row
// (buildArchivedCharacterStub in server.cjs). Every other field is the stub's own.
const DERIVED_STUB_FIELDS = new Set([
    'chaId', 'name', 'image', 'tags', 'lastInteraction', 'archivedAt', 'bytes',
    'chatCount', 'chatIds', 'nickname', 'creation_date',
]);
// Top-level keys that describe this device's own storage, never synced as is.
const LOCAL_ONLY_KEYS = [STUBS, 'pluginCustomStorage'];
// Kept from this device's database whatever the synced data holds.
const KEPT_KEYS = ['pluginCustomStorage', ...DEVICE_SETTINGS];

const pick = (object, keep) => Object.fromEntries(Object.entries(object).filter(([key]) => keep(key)));
const markerOf = (stub) => pick(stub, key => !DERIVED_STUB_FIELDS.has(key));
const derivedOf = (stub) => pick(stub, key => DERIVED_STUB_FIELDS.has(key));
const isArchived = (character) => character !== null && typeof character === 'object'
    && character[ARCHIVED] !== null && typeof character[ARCHIVED] === 'object';

/** A character the way sync would store it, so equal content hashes equal. */
function canonicalHash(character) {
    return hashValue(compose(decompose({ characters: [character] })).characters);
}

/**
 * @param {object} deps
 *   readFullDb(), replaceFullDb(db)       the stored database object
 *   plugins: { readAll(), set(key, value), remove(key) }
 *   archive: { stubsOf(db), read(stub) → character, write(character) → stub }
 *     read throws when the row is missing or unreadable; write stores a new
 *     verified row and returns the stub that points at it.
 */
function createLocalData({ readFullDb, replaceFullDb, plugins, archive }) {
    async function readArchived(db, active) {
        const taken = new Set(active.map(character => character?.chaId));
        const result = [];
        for (const stub of archive.stubsOf(db)) {
            // A chaId is active or deactivated, never both (the server's
            // archive guard); should that break, the active one is the truth.
            if (taken.has(stub.chaId)) continue;
            taken.add(stub.chaId);
            // Fails the whole pass when a row is unreadable: leaving the
            // character out would read as a deletion on the other device.
            const body = await archive.read(stub);
            result.push({ ...body, [ARCHIVED]: markerOf(stub) });
        }
        return result;
    }

    /** The stub fields of a row holding `body`: the current one if it does, else a new row. */
    async function rowFor(body, current) {
        if (current) {
            const stored = await archive.read(current).catch(() => null);
            if (stored && canonicalHash(stored) === canonicalHash(body)) return derivedOf(current);
        }
        return derivedOf(await archive.write(body));
    }

    // Interface language of this device, as of the last read (it is a device
    // setting, so the data sync sees no longer holds it).
    let language;

    return {
        language: () => language,

        async readFullDb() {
            const db = (await readFullDb()) ?? {};
            language = typeof db.language === 'string' ? db.language : undefined;
            const shared = { ...db };
            for (const key of [...LOCAL_ONLY_KEYS, ...DEVICE_SETTINGS]) delete shared[key];
            const active = Array.isArray(db.characters) ? db.characters : [];
            const archived = await readArchived(db, active);
            if (archived.length > 0) {
                if (db.characters !== undefined && !Array.isArray(db.characters)) {
                    throw new Error('The character list is damaged; deactivated characters cannot be synced.');
                }
                shared.characters = [...active, ...archived];
            }
            const values = plugins.readAll();
            if (Object.keys(values).length > 0) shared[PLUGIN_STORAGE] = values;
            return shared;
        },

        async replaceFullDb(next) {
            const { [PLUGIN_STORAGE]: pluginValues = {}, ...rest } = next;
            const current = (await readFullDb()) ?? {};
            const merged = { ...rest };
            for (const key of KEPT_KEYS) {
                if (key in current) merged[key] = current[key];
                else delete merged[key];
            }

            const currentStubs = archive.stubsOf(current);
            // Stubs the server cannot use (no row named) are kept as they were.
            const unusable = (Array.isArray(current[STUBS]) ? current[STUBS] : []).filter(stub => !currentStubs.includes(stub));
            if (Array.isArray(rest.characters)) {
                const byId = new Map(currentStubs.map(stub => [stub.chaId, stub]));
                const active = [];
                const stubs = [];
                // Rows first: a stub must never point at a row not written yet.
                for (const character of rest.characters) {
                    if (!isArchived(character)) {
                        active.push(character);
                        continue;
                    }
                    const { [ARCHIVED]: marker, ...body } = character;
                    stubs.push({ ...await rowFor(body, byId.get(body.chaId)), ...markerOf(marker) });
                }
                merged.characters = active;
                if (stubs.length > 0 || unusable.length > 0 || STUBS in current) merged[STUBS] = [...stubs, ...unusable];
            } else if (STUBS in current) {
                merged[STUBS] = current[STUBS];
            }
            await replaceFullDb(merged);

            const have = plugins.readAll();
            for (const key of Object.keys(have)) {
                if (!Object.hasOwn(pluginValues, key)) plugins.remove(key);
            }
            for (const [key, value] of Object.entries(pluginValues)) {
                if (!Object.hasOwn(have, key) || hashValue(have[key]) !== hashValue(value)) plugins.set(key, value);
            }
        },
    };
}

/** Plugin storage and archive rows held in memory, for tests. */
function createMemoryLocalData(host, { now = () => Date.now() } = {}) {
    const pluginValues = new Map();
    const rows = new Map();
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const plugins = {
        values: pluginValues,
        readAll: () => Object.fromEntries([...pluginValues].map(([key, value]) => [key, clone(value)])),
        set: (key, value) => void pluginValues.set(key, clone(value)),
        remove: (key) => void pluginValues.delete(key),
    };
    const archive = {
        rows,
        stubsOf: (db) => (Array.isArray(db?.[STUBS]) ? db[STUBS] : [])
            .filter(stub => stub && typeof stub.chaId === 'string' && Number.isInteger(stub.archivedAt)),
        async read(stub) {
            const row = rows.get(`${stub.chaId}/${stub.archivedAt}`);
            if (!row) throw new Error(`archive row missing: ${stub.chaId}/${stub.archivedAt}`);
            return clone(row);
        },
        async write(character) {
            let archivedAt = now();
            while (rows.has(`${character.chaId}/${archivedAt}`)) archivedAt++;
            rows.set(`${character.chaId}/${archivedAt}`, clone(character));
            return {
                chaId: character.chaId, name: character.name ?? '', archivedAt, bytes: JSON.stringify(character).length,
                chatIds: (character.chats ?? []).map(chat => chat.id),
            };
        },
    };
    const data = createLocalData({
        readFullDb: () => host.readFullDb(),
        replaceFullDb: (db) => host.replaceFullDb(db),
        plugins,
        archive,
    });
    return { plugins, archive, host: { ...host, readFullDb: data.readFullDb, replaceFullDb: data.replaceFullDb } };
}

module.exports = { createLocalData, createMemoryLocalData };
