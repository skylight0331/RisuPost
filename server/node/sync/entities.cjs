'use strict';
// Splits a full (legacy-shape) database object into independently syncable
// entities and puts it back together. Two devices that edited different
// entities while apart can then be merged without either edit being lost.
//
// Entity ids:
//   root:<key>                  a top-level value that is synced as a whole
//   list:<key>                  order of a keyed top-level array (item keys)
//   item:<key>:<itemKey>        one item of a keyed top-level array
//   list:characters             order of characters (chaIds)
//   char:<chaId>                a character without its chats
//   chats:<chaId>               order of a character's chats (chat ids)
//   chat:<chaId>:<chatId>       one chat
//   plugin:<key>                one plugin storage value (see PLUGIN_STORAGE)
//   device:<deviceId>           one device's row of DEVICES
//
// Which top-level arrays are split into items is fixed by KEYED_ARRAYS, so two
// devices always pick the same representation for the same data. If the items
// of such an array turn out not to carry unique identifiers, the array stays a
// single root:<key> entity and nothing is dropped.

const crypto = require('crypto');

// Top-level arrays synced item by item, with the fields that may identify an
// item, in order of preference.
const KEYED_ARRAYS = {
    modules: ['id'],
    botPresets: ['id', 'name'],
    personas: ['id', 'name'],
    plugins: ['name'],
    modelPresets: ['id', 'name'],
    hypaV3Presets: ['id', 'name'],
    setupBundles: ['id'],
};

// Top-level numbers that are positions in a top-level array. They are synced
// as "which item", not "which position", because merging can reorder items.
const INDEX_REFS = { botPresetsId: 'botPresets', selectedPersona: 'personas' };

const REF = '$syncRef';

// Top-level key under which a device lists its plugin storage (kept outside
// the database proper) for syncing. Each value is its own entity, so a key
// changed or removed on one device does not overwrite the others.
const PLUGIN_STORAGE = '$pluginStorage';

// Top-level map of device id -> small per-device record (what it last had
// open, say). Each row is its own entity: a device only writes its own row,
// so two devices never overwrite each other's.
const DEVICES = 'risuPostDevices';

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && !ArrayBuffer.isView(value) && !(value instanceof Date);
}

/** The field that uniquely identifies every item of `array`, or null. */
function keyFieldOf(array, fields) {
    if (!Array.isArray(array) || array.length === 0) return null;
    for (const field of fields) {
        const seen = new Set();
        let ok = true;
        for (const item of array) {
            const key = isPlainObject(item) ? item[field] : undefined;
            // ':' separates the parts of an entity id.
            if (typeof key !== 'string' || key === '' || key.includes(':') || seen.has(key)) {
                ok = false;
                break;
            }
            seen.add(key);
        }
        if (ok) return field;
    }
    return null;
}

/**
 * @param {object} db full database object (chats inline)
 * @returns {Map<string, any>} entity id → value. Values share structure with
 *   `db`; treat them as read-only.
 */
function decompose(db) {
    const entities = new Map();
    if (!isPlainObject(db)) return entities;
    const keyedFields = new Map();

    for (const [key, value] of Object.entries(db)) {
        if (value === undefined) continue;
        if (key === 'characters') {
            if (!decomposeCharacters(value, entities)) entities.set('root:characters', value);
            continue;
        }
        if (key === PLUGIN_STORAGE && isPlainObject(value)) {
            for (const [name, item] of Object.entries(value)) entities.set(`plugin:${name}`, item);
            continue;
        }
        if (key === DEVICES && isPlainObject(value)) {
            for (const [deviceId, row] of Object.entries(value)) if (row !== undefined) entities.set(`device:${deviceId}`, row);
            continue;
        }
        const candidates = Array.isArray(value) ? KEYED_ARRAYS[key] : undefined;
        // An empty array has no items to identify; it is an empty list.
        const field = candidates && value.length > 0 ? keyFieldOf(value, candidates) : null;
        if (!candidates || (value.length > 0 && !field)) {
            entities.set(`root:${key}`, value);
            continue;
        }
        keyedFields.set(key, field);
        entities.set(`list:${key}`, { field, order: value.map(item => item[field]) });
        for (const item of value) entities.set(`item:${key}:${item[field]}`, item);
    }

    for (const [indexKey, arrayKey] of Object.entries(INDEX_REFS)) {
        const field = keyedFields.get(arrayKey);
        const index = db[indexKey];
        if (!field || !Number.isInteger(index)) continue;
        const target = db[arrayKey][index];
        if (target) entities.set(`root:${indexKey}`, { [REF]: target[field] });
    }
    return entities;
}

function decomposeCharacters(characters, entities) {
    if (!Array.isArray(characters)) return false;
    if (characters.length > 0 && keyFieldOf(characters, ['chaId']) !== 'chaId') return false;
    entities.set('list:characters', { field: 'chaId', order: characters.map(c => c.chaId) });
    for (const character of characters) {
        const { chats, chatPage, ...body } = character;
        const chaId = character.chaId;
        const splittable = Array.isArray(chats) && (chats.length === 0 || keyFieldOf(chats, ['id']) === 'id');
        if (!splittable) {
            // Chats without usable ids travel inside the character.
            entities.set(`char:${chaId}`, { body: character, selectedChat: null, inlineChats: true });
            continue;
        }
        const selected = Number.isInteger(chatPage) && chats[chatPage] ? chats[chatPage].id : null;
        entities.set(`char:${chaId}`, { body, selectedChat: selected, inlineChats: false });
        entities.set(`chats:${chaId}`, { field: 'id', order: chats.map(chat => chat.id) });
        for (const chat of chats) entities.set(`chat:${chaId}:${chat.id}`, chat);
    }
    return true;
}

/** Listed keys first, in order; then any others, sorted, so nothing is lost. */
function orderedKeys(order, available) {
    const result = [];
    const used = new Set();
    for (const key of Array.isArray(order) ? order : []) {
        if (available.has(key) && !used.has(key)) {
            result.push(key);
            used.add(key);
        }
    }
    const rest = [...available.keys()].filter(key => !used.has(key)).sort();
    return result.concat(rest);
}

/** Entities grouped under `prefix`, keyed by the rest of their id. */
function group(entities, prefix) {
    const result = new Map();
    for (const [id, value] of entities) {
        if (id.startsWith(prefix)) result.set(id.slice(prefix.length), value);
    }
    return result;
}

/**
 * Inverse of decompose. Entities with no parent (a chat whose character is
 * absent) are left out.
 * @param {Map<string, any>} entities
 * @returns {object} full database object
 */
function compose(entities) {
    const db = {};
    const refs = [];
    const listKeys = new Set();

    for (const [id, value] of entities) {
        if (id.startsWith('root:')) {
            const key = id.slice(5);
            if (isPlainObject(value) && REF in value) refs.push([key, value[REF]]);
            else db[key] = value;
        } else if (id.startsWith('list:')) {
            listKeys.add(id.slice(5));
        } else if (id.startsWith('item:')) {
            listKeys.add(id.slice(5, id.indexOf(':', 5)));
        } else if (id.startsWith('char:')) {
            listKeys.add('characters');
        } else if (id.startsWith('plugin:')) {
            db[PLUGIN_STORAGE] ??= {};
            // defineProperty: a stored "__proto__" key stays an own property.
            Object.defineProperty(db[PLUGIN_STORAGE], id.slice(7), {
                value, enumerable: true, writable: true, configurable: true,
            });
        } else if (id.startsWith('device:')) {
            db[DEVICES] ??= {};
            Object.defineProperty(db[DEVICES], id.slice(7), {
                value, enumerable: true, writable: true, configurable: true,
            });
        }
    }

    const fields = new Map();
    for (const key of listKeys) {
        if (key === 'characters') continue;
        const list = entities.get(`list:${key}`);
        const items = group(entities, `item:${key}:`);
        fields.set(key, list?.field || 'id');
        db[key] = orderedKeys(list?.order, items).map(itemKey => items.get(itemKey));
    }

    if (listKeys.has('characters')) {
        const characters = group(entities, 'char:');
        db.characters = orderedKeys(entities.get('list:characters')?.order, characters)
            .map(chaId => composeCharacter(chaId, characters.get(chaId), entities));
    }

    for (const [indexKey, itemKey] of refs) {
        const arrayKey = INDEX_REFS[indexKey];
        const field = fields.get(arrayKey);
        const index = field && Array.isArray(db[arrayKey])
            ? db[arrayKey].findIndex(item => item[field] === itemKey)
            : -1;
        db[indexKey] = index >= 0 ? index : 0;
    }
    return db;
}

function composeCharacter(chaId, entity, entities) {
    if (entity.inlineChats) return entity.body;
    const chats = group(entities, `chat:${chaId}:`);
    const ordered = orderedKeys(entities.get(`chats:${chaId}`)?.order, chats);
    const selected = ordered.indexOf(entity.selectedChat);
    return {
        ...entity.body,
        chats: ordered.map(id => chats.get(id)),
        chatPage: selected >= 0 ? selected : 0,
    };
}

function feed(hash, value) {
    if (value === null) return void hash.update('n');
    switch (typeof value) {
        case 'undefined': return void hash.update('n');
        case 'boolean': return void hash.update(value ? 't' : 'f');
        case 'number': return void hash.update(`d${Object.is(value, -0) ? 0 : value};`);
        case 'bigint': return void hash.update(`i${value};`);
        case 'string': return void hash.update(`s${Buffer.byteLength(value)}:${value}`);
        case 'object': break;
        default: return void hash.update('n');
    }
    if (ArrayBuffer.isView(value)) {
        hash.update(`b${value.byteLength}:`);
        return void hash.update(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
    if (value instanceof Date) return void hash.update(`D${value.getTime()};`);
    if (Array.isArray(value)) {
        hash.update(`[${value.length}:`);
        for (const item of value) feed(hash, item);
        return void hash.update(']');
    }
    // Key order is irrelevant, and a key holding undefined equals an absent key:
    // serializers disagree on both, and neither is a change the user made.
    const keys = Object.keys(value).filter(key => value[key] !== undefined).sort();
    hash.update(`{${keys.length}:`);
    for (const key of keys) {
        hash.update(`s${Buffer.byteLength(key)}:${key}`);
        feed(hash, value[key]);
    }
    hash.update('}');
}

/** Content hash that is stable across devices and serialization round trips. */
function hashValue(value) {
    const hash = crypto.createHash('sha1');
    feed(hash, value);
    return hash.digest('base64url');
}

const isPlainBody = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
    && !ArrayBuffer.isView(value) && !(value instanceof Date);

/**
 * An entity's content hash. A character's `lastInteraction` (when it was
 * last opened) is left out (0.6.0): opening a chat alone is no difference
 * between devices. The value still travels inside the character, and both
 * sides keep the later one (store.cjs apply, session.cjs).
 */
function entityHash(id, value) {
    if (id.startsWith('char:') && isPlainBody(value) && isPlainBody(value.body) && value.body.lastInteraction !== undefined) {
        return hashValue({ ...value, body: { ...value.body, lastInteraction: undefined } });
    }
    return hashValue(value);
}

/** A character entity's lastInteraction, when it is a finite number. */
function lastInteractionOf(value) {
    const at = isPlainBody(value) && isPlainBody(value.body) ? value.body.lastInteraction : undefined;
    return typeof at === 'number' && Number.isFinite(at) ? at : undefined;
}

/** @returns {Map<string, string>} entity id → content hash */
function hashEntities(entities) {
    const hashes = new Map();
    for (const [id, value] of entities) hashes.set(id, entityHash(id, value));
    return hashes;
}

/** The top-level key an entity belongs to (characters for char/chat ids). */
function rootKeyOf(id) {
    if (id.startsWith('root:')) return id.slice(5);
    if (id.startsWith('list:')) return id.slice(5);
    if (id.startsWith('item:')) return id.slice(5, id.indexOf(':', 5));
    if (id.startsWith('plugin:')) return PLUGIN_STORAGE;
    if (id.startsWith('device:')) return DEVICES;
    return 'characters';
}

module.exports = { decompose, compose, hashValue, hashEntities, entityHash, lastInteractionOf, rootKeyOf, INDEX_REFS, PLUGIN_STORAGE, DEVICES };
