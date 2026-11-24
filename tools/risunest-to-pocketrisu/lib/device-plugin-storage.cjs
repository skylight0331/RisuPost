'use strict';
/**
 * Device-only plugin storage transfer file (".risuplugindata.json").
 *
 * {
 *   "format": "risupost-device-plugin-storage", "version": 1,
 *   "createdBy": { "app": "RisuNest" | "RisuPost", "tool": "...", "createdAt": ISO-8601 },
 *   "plugins": { "<plugin name>": { "local": { key: value }, "string": { key: "text" } } },
 *   "unassigned": { "local": {...}, "string": {...} }        // optional, keys with no known plugin
 * }
 *
 * "local"  = getLocalPluginStorage() values (structured), "string" = safeLocalStorage values.
 * Values are JSON; anything JSON cannot hold is tagged with "$type"
 * (bytes as base64). Keep in sync with src/ts/plugins/deviceStorageTransfer.ts.
 */

const FORMAT = 'risupost-device-plugin-storage';
const VERSION = 1;
const TYPED_ARRAYS = ['Uint8Array', 'Int8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array',
    'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView'];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function bytesOf(view) {
    return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
}

function encodeValue(value, stack = []) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (value === undefined) return { $type: 'undefined' };
    if (typeof value === 'number') {
        if (Number.isFinite(value) && !Object.is(value, -0)) return value;
        return { $type: 'number', value: Object.is(value, -0) ? '-0' : String(value) };
    }
    if (typeof value === 'bigint') return { $type: 'bigint', value: value.toString() };
    if (typeof value !== 'object') throw new Error(`unsupported value type ${typeof value}`);
    if (stack.includes(value)) throw new Error('circular value');
    if (value instanceof ArrayBuffer) return { $type: 'ArrayBuffer', base64: Buffer.from(value).toString('base64') };
    if (ArrayBuffer.isView(value)) {
        const name = value.constructor && value.constructor.name;
        return { $type: TYPED_ARRAYS.includes(name) ? name : 'Uint8Array', base64: bytesOf(value).toString('base64') };
    }
    if (value instanceof Date) return { $type: 'Date', value: Number.isNaN(value.getTime()) ? null : value.toISOString() };
    const next = [...stack, value];
    if (value instanceof Map) return { $type: 'Map', entries: [...value].map(([k, v]) => [encodeValue(k, next), encodeValue(v, next)]) };
    if (value instanceof Set) return { $type: 'Set', values: [...value].map((v) => encodeValue(v, next)) };
    if (Array.isArray(value)) {
        const out = new Array(value.length);
        for (let i = 0; i < value.length; i++) out[i] = encodeValue(value[i], next);
        return out;
    }
    const out = {};
    for (const key of Object.keys(value)) out[key] = encodeValue(value[key], next);
    return Object.prototype.hasOwnProperty.call(value, '$type') ? { $type: 'object', value: out } : out;
}

function decodeValue(value) {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(decodeValue);
    if (typeof value.$type !== 'string') {
        const out = {};
        for (const key of Object.keys(value)) out[key] = decodeValue(value[key]);
        return out;
    }
    switch (value.$type) {
        case 'undefined': return undefined;
        case 'number': return value.value === '-0' ? -0 : Number(value.value);
        case 'bigint': return BigInt(value.value);
        case 'Date': return new Date(value.value === null ? NaN : value.value);
        case 'Map': return new Map(value.entries.map(([k, v]) => [decodeValue(k), decodeValue(v)]));
        case 'Set': return new Set(value.values.map(decodeValue));
        case 'object': {
            const out = {};
            for (const key of Object.keys(value.value)) out[key] = decodeValue(value.value[key]);
            return out;
        }
        case 'ArrayBuffer': {
            const b = Buffer.from(value.base64, 'base64');
            return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        }
        default: {
            if (!TYPED_ARRAYS.includes(value.$type)) throw new Error(`unknown $type ${value.$type}`);
            const b = Buffer.from(value.base64, 'base64');
            const buffer = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
            if (value.$type === 'DataView') return new DataView(buffer);
            const Ctor = globalThis[value.$type];
            return new Ctor(buffer);
        }
    }
}

function createTransferFile(app, tool, createdAt = new Date().toISOString()) {
    return { format: FORMAT, version: VERSION, createdBy: { app, tool, createdAt }, plugins: {} };
}

function addEntry(file, plugin, space, key, value) {
    if (space !== 'local' && space !== 'string') throw new Error(`unknown space ${space}`);
    if (space === 'string' && typeof value !== 'string') throw new Error('string space holds strings only');
    const bucket = plugin === null ? (file.unassigned ??= {}) : (file.plugins[plugin] ??= {});
    (bucket[space] ??= {})[key] = space === 'string' ? value : encodeValue(value);
}

function parseTransferFile(text) {
    const file = typeof text === 'string' ? JSON.parse(text) : text;
    if (!isPlainObject(file) || file.format !== FORMAT) throw new Error('not a device plugin storage file');
    if (file.version !== VERSION) throw new Error(`unsupported version ${file.version}`);
    if (!isPlainObject(file.plugins)) throw new Error('plugins missing');
    const checkBucket = (b) => {
        if (!isPlainObject(b)) throw new Error('bad plugin bucket');
        if (b.local !== undefined && !isPlainObject(b.local)) throw new Error('bad local bucket');
        if (b.string !== undefined && (!isPlainObject(b.string) || Object.values(b.string).some((v) => typeof v !== 'string'))) throw new Error('bad string bucket');
    };
    Object.values(file.plugins).forEach(checkBucket);
    if (file.unassigned !== undefined) checkBucket(file.unassigned);
    return file;
}

// ── RisuNest device.sqlite ("#risunest-structured:1\n" + node graph) ─────────

const STRUCTURED_PREFIX = '#risunest-structured:';

/**
 * Decodes a RisuNest plugin_device_storage json-space value. `readPart(hash)`
 * returns the bytes of a "p:<sha256>" part (device.sqlite message_page_objects).
 */
function decodeRisuNestJsonValue(text, readPart) {
    if (!text.startsWith(STRUCTURED_PREFIX)) return JSON.parse(text);
    const nl = text.indexOf('\n');
    const version = text.slice(STRUCTURED_PREFIX.length, nl);
    if (nl < 0 || version !== '1') throw new Error(`unsupported structured version ${version}`);
    const graph = JSON.parse(text.slice(nl + 1));
    const chunks = (graph.parts || []).map((part) => {
        if (typeof part !== 'string' || !/^p:[0-9a-f]{64}$/.test(part)) throw new Error('unsupported part reference');
        const bytes = readPart(part.slice(2));
        if (!bytes) throw new Error('missing part');
        return Buffer.from(bytes);
    });
    const blob = Buffer.concat(chunks);
    if (typeof graph.bytes === 'number' && graph.bytes !== blob.length) throw new Error('part size mismatch');
    const nodes = graph.nodes;
    const built = new Map();
    const resolve = (v) => (isPlainObject(v) && typeof v.ref === 'number' ? node(v.ref) : v);
    const node = (index) => {
        if (built.has(index)) return built.get(index);
        const n = nodes[index];
        if (!n) throw new Error(`missing node ${index}`);
        let out;
        switch (n.type) {
            case 'Object':
                out = {}; built.set(index, out);
                for (const [k, v] of n.properties) out[k] = resolve(v);
                return out;
            case 'Array':
                out = new Array(n.length); built.set(index, out);
                for (const [k, v] of n.properties) out[Number(k)] = resolve(v);
                return out;
            case 'Primitive':
                if (n.name === 'undefined') out = undefined;
                else if (n.name === 'NaN' || n.name === 'Infinity' || n.name === '-Infinity') out = Number(n.name);
                else if (n.name === '-0') out = -0;
                else if (n.name === 'bigint') out = BigInt(n.value);
                else throw new Error(`unknown primitive ${n.name}`);
                break;
            case 'ArrayBuffer': {
                if (n.offset + n.byteLength > blob.length) throw new Error('buffer out of range');
                const c = blob.subarray(n.offset, n.offset + n.byteLength);
                out = c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength);
                break;
            }
            case 'View': {
                const buffer = node(n.buffer);
                if (!(buffer instanceof ArrayBuffer)) throw new Error('view without buffer');
                if (!TYPED_ARRAYS.includes(n.name)) throw new Error(`unknown view ${n.name}`);
                if (n.name === 'DataView') out = new DataView(buffer, n.byteOffset, n.byteLength);
                else {
                    const Ctor = globalThis[n.name];
                    out = new Ctor(buffer, n.byteOffset, n.byteLength / Ctor.BYTES_PER_ELEMENT);
                }
                break;
            }
            default:
                throw new Error(`unknown node type ${n.type}`);
        }
        built.set(index, out);
        return out;
    };
    return resolve(graph.root);
}

module.exports = {
    FORMAT, VERSION, STRUCTURED_PREFIX,
    encodeValue, decodeValue, createTransferFile, addEntry, parseTransferFile, decodeRisuNestJsonValue,
};
