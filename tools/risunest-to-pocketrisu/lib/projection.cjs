'use strict';

// Port of RisuNest app-v1.4.1
// src-tauri/src/native_file_jobs/legacy_backup/compatible_projection.rs
// (Projector::project / project_node / fallback / supported_items).
//
// The contract (contracts/pocket.json, copied unchanged from that tag) is a
// structural type of PocketRisu's database generated from PocketRisu source.
// Differences from RisuNest, on purpose:
//   * A value the contract rejects does not stop the conversion. The record is
//     written unprojected and the rejection path is reported (RisuNest fails
//     the whole export with "unsupported-projection").
//   * With keepUnknownFields, fields the contract does not declare are kept
//     instead of dropped; they are still counted.

const path = require('node:path');

class Losses {
    constructor() { this.map = new Map(); this.fields = new Map(); }
    add(code, count = 1) {
        if (count > 0) this.map.set(code, (this.map.get(code) || 0) + count);
    }
    /** Field names (never values) behind the structural losses, for the report. */
    addField(name, count = 1) { this.fields.set(name, (this.fields.get(name) || 0) + count); }
    merge(other) {
        for (const [c, n] of other.map) this.add(c, n);
        for (const [f, n] of other.fields) this.addField(f, n);
    }
    total() { let t = 0; for (const n of this.map.values()) t += n; return t; }
    toObject() { return Object.fromEntries([...this.map].sort((a, b) => a[0].localeCompare(b[0]))); }
}

class Rejection extends Error {
    constructor(message) { super(message); this.pathSegments = []; }
    at(segment) { this.pathSegments.push(segment); return this; }
    pathString() { return [...this.pathSegments].reverse().join(''); }
}

function isNumber(v) { return typeof v === 'number'; }
function isObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null) return false;
    if (Array.isArray(a)) {
        if (!Array.isArray(b) || a.length !== b.length) return false;
        return a.every((x, i) => deepEqual(x, b[i]));
    }
    if (typeof a === 'object') {
        if (Array.isArray(b)) return false;
        const ka = Object.keys(a); const kb = Object.keys(b);
        if (ka.length !== kb.length) return false;
        return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
    }
    return false;
}

function truthy(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
    if (typeof v === 'string') return v.length > 0;
    return true;
}

class ContractProjector {
    constructor(schema, { keepUnknownFields = false } = {}) {
        this.schema = schema;
        this.keepUnknownFields = keepUnknownFields;
        this.messageNode = schema.types.Message;
        this.loreNode = schema.types.loreBook;
    }

    static load(file = path.join(__dirname, '..', 'contracts', 'pocket.json'), options) {
        // eslint-disable-next-line global-require
        return new ContractProjector(require(file), options);
    }

    node(id) { return this.schema.nodes[id] || {}; }

    arrayItems(id) {
        const node = this.node(id);
        if (node.kind === 'array') return node.items;
        if (node.kind === 'union') {
            for (const variant of node.variants || []) {
                const v = this.node(variant);
                if (v.kind === 'array') return v.items;
            }
        }
        return null;
    }

    fallback(parent, key, id, value, depth) {
        const lore = this.loreNode === parent;
        let replacement; let replaced;
        if (lore && ['key', 'secondkey', 'comment', 'content'].includes(key) && value === null) {
            replacement = ''; replaced = 1;
        } else if (lore && (key === 'alwaysActive' || key === 'selective')) {
            replacement = truthy(value); replaced = 1;
        } else if (lore && key === 'mode') {
            replacement = 'normal'; replaced = 1;
        } else if ((key === 'adaptiveThinkingEffort' || key === 'adaptive_thinking_effort') && value === 'xhigh') {
            replacement = 'high'; replaced = 1;
        } else if (key === 'tokenizer' && isNumber(value)) {
            replacement = value === 14 ? 13 : 0; replaced = 1;
        } else if ((key === 'customFlags' || key === 'flags') && Array.isArray(value)) {
            const item = this.arrayItems(id);
            if (!item) return null;
            const kept = value.filter((flag) => { try { this.projectNode(item, flag, depth + 1); return true; } catch { return false; } });
            replacement = kept; replaced = value.length - kept.length;
        } else {
            return null;
        }
        try {
            const [out, losses] = this.projectNode(id, replacement, depth);
            losses.add('unsupported-option-value', replaced);
            return [out, losses];
        } catch {
            return null;
        }
    }

    supportedItems(id, value, depth) {
        if (!Array.isArray(value)) return null;
        const item = this.arrayItems(id);
        if (!item) return null;
        const kept = value.filter((entry) => { try { this.projectNode(item, entry, depth + 1); return true; } catch { return false; } });
        try {
            const [out, losses] = this.projectNode(id, kept, depth);
            losses.add('unsupported-option-value', value.length - kept.length);
            return [out, losses];
        } catch {
            return null;
        }
    }

    /** @returns {[any, Losses]} */
    projectNode(id, value, depth = 0) {
        if (depth > 256) throw new Rejection('compatibility structure exceeds nesting limit');
        const node = this.node(id);
        const losses = new Losses();
        switch (node.kind) {
        case 'any':
            return [value, losses];
        case 'literal':
            if (deepEqual(node.value, value)) return [value, losses];
            break;
        case 'scalar': {
            const ok = node.type === 'string' ? typeof value === 'string'
                : node.type === 'number' ? isNumber(value)
                    : node.type === 'boolean' ? typeof value === 'boolean'
                        : node.type === 'null' ? value === null : false;
            if (ok) return [value, losses];
            break;
        }
        case 'union': {
            let best = null;
            for (const branch of node.variants || []) {
                try {
                    const candidate = this.projectNode(branch, value, depth + 1);
                    if (!best || candidate[1].total() < best[1].total()) best = candidate;
                } catch { /* next branch */ }
            }
            if (best) return best;
            throw new Rejection('value is not supported by target contract');
        }
        case 'object':
            if (isObject(value)) {
                const out = {};
                const fields = node.fields || {};
                for (const [key, child] of Object.entries(value)) {
                    if (child === undefined) continue;
                    const field = Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : null;
                    const childId = (field && field.node) || node.additional || null;
                    if (childId) {
                        let projected; let rejection = null;
                        try {
                            projected = this.projectNode(childId, child, depth + 1);
                        } catch (error) {
                            if (!(error instanceof Rejection)) throw error;
                            projected = field ? this.fallback(id, key, childId, child, depth + 1) : null;
                            if (!projected) rejection = error;
                        }
                        if (!projected && field && field.optional === true) {
                            projected = this.supportedItems(childId, child, depth + 1);
                            if (!projected) {
                                losses.add('unsupported-option-value', 1);
                                if (this.keepUnknownFields) {
                                    losses.addField(`invalid-value-kept:${key}`);
                                    out[key] = child;
                                } else {
                                    losses.addField(`invalid-value-dropped:${key}`);
                                }
                                continue;
                            }
                        }
                        if (!projected) throw rejection.at(field ? `.${key}` : '.*');
                        out[key] = projected[0];
                        losses.merge(projected[1]);
                    } else if (key.startsWith('__') && id === this.messageNode) {
                        out[key] = child;
                    } else {
                        losses.add('unsupported-structural-field', 1);
                        losses.addField(`${this.keepUnknownFields ? 'unknown-kept' : 'unknown-dropped'}:${key}`);
                        if (this.keepUnknownFields) out[key] = child;
                    }
                }
                return [out, losses];
            }
            break;
        case 'array':
            if (Array.isArray(value)) {
                const out = [];
                value.forEach((item, index) => {
                    let projected;
                    try {
                        projected = this.projectNode(node.items, item, depth + 1);
                    } catch (error) {
                        if (error instanceof Rejection) throw error.at(`[${index}]`);
                        throw error;
                    }
                    losses.merge(projected[1]);
                    out.push(projected[0]);
                });
                return [out, losses];
            }
            break;
        case 'tuple':
            if (Array.isArray(value)) {
                const items = node.items || [];
                const optional = node.optional || [];
                for (let i = value.length; i < items.length; i++) {
                    if (optional[i] !== true) throw new Rejection('tuple length is unsupported by target');
                }
                losses.add('unsupported-tuple-elements', Math.max(0, value.length - items.length));
                const out = [];
                for (let i = 0; i < Math.min(value.length, items.length); i++) {
                    let projected;
                    try {
                        projected = this.projectNode(items[i], value[i], depth + 1);
                    } catch (error) {
                        if (error instanceof Rejection) throw error.at(`[${i}]`);
                        throw error;
                    }
                    losses.merge(projected[1]);
                    out.push(projected[0]);
                }
                return [out, losses];
            }
            break;
        default:
            break;
        }
        throw new Rejection('value is not supported by target contract');
    }
}

/**
 * Projector::project with its record-type pre/post steps.
 * Returns { value, losses, rejected: null | {message, path} }.
 */
class RecordProjector {
    constructor(contract) {
        this.contract = contract;
        this.losses = new Losses();
        this.personaIds = null;
        this.rejections = [];
    }

    setPersonas(root) {
        const ids = new Set();
        for (const persona of Array.isArray(root.personas) ? root.personas : []) {
            if (persona && typeof persona.id === 'string' && persona.id) ids.add(persona.id);
        }
        this.personaIds = ids;
    }

    accepts(fieldNode, value) {
        try { this.contract.projectNode(fieldNode, value, 0); return true; } catch { return false; }
    }

    /**
     * @param {string} typeName contract type (DataBase, character, Chat, Message, botPreset)
     * @param {object} value
     * @param {string} owner identifier for the report (never content)
     */
    project(typeName, value, owner) {
        const nodeId = this.contract.schema.types[typeName];
        if (!nodeId) throw new Error(`missing contract type ${typeName}`);
        let input = value;
        if (typeName === 'Database' || typeName === 'DataBase' || typeName === 'botPreset') {
            input = { ...value };
            for (const [local, upstream] of [['messageNameTemplate', 'groupTemplate'], ['namedMessageRole', 'groupOtherBotRole']]) {
                if (Object.prototype.hasOwnProperty.call(input, local)) {
                    const setting = input[local];
                    delete input[local];
                    input[upstream] = setting;
                }
            }
            const hypaField = this.contract.node(nodeId).fields?.hypaModel?.node;
            if ((typeName !== 'botPreset') && input.hypaModel === 'voyageContext4' && hypaField
                && !this.accepts(hypaField, 'voyageContext4') && this.accepts(hypaField, 'voyageContext3')) {
                input.hypaModel = 'voyageContext3';
                this.losses.add('unsupported-option-value', 1);
            }
            const overrides = input.seperateParameters?.overrides;
            if (isObject(overrides)) {
                const kept = Object.fromEntries(Object.entries(overrides).filter(([, e]) => isObject(e)));
                const removed = Object.keys(overrides).length - Object.keys(kept).length;
                if (removed) {
                    input.seperateParameters = { ...input.seperateParameters, overrides: kept };
                    this.losses.add('unsupported-option-value', removed);
                }
            }
        }
        let projected;
        try {
            projected = this.contract.projectNode(nodeId, input, 0);
        } catch (error) {
            if (!(error.pathSegments)) throw error;
            const rejected = { type: typeName, owner, message: error.message, path: `${typeName}${error.pathString()}` };
            this.rejections.push(rejected);
            this.losses.add('projection-rejected-kept-unprojected', 1);
            return { value: input, rejected };
        }
        const [out, losses] = projected;
        this.losses.merge(losses);
        if (typeName === 'Chat' && this.personaIds && typeof out.bindedPersona === 'string' && out.bindedPersona
            && !this.personaIds.has(out.bindedPersona)) {
            delete out.bindedPersona;
            this.losses.add('unavailable-persona-binding', 1);
        }
        return { value: out, rejected: null };
    }
}

module.exports = { ContractProjector, RecordProjector, Losses, Rejection, deepEqual };
