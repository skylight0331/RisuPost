'use strict';

// Record transforms RisuNest app-v1.4.1 applies before writing a compatible
// database. Sources:
//   persistent_store/export.rs        derive_identity_root, PRESET_MIRRORS
//   persistent_store/author_note.rs   fingerprint, preset_texts, materialize
//   legacy_backup/compatible_projection.rs  rewrite_assets, rewrite_plugin, pocket_swipes
//   legacy_backup/compatible_export.rs      rewrite_references, write_messages (reroll recovery)

const PRESET_MIRRORS = [
    ['apiType', 'apiType'], ['localNetworkMode', 'localNetworkMode'], ['localNetworkTimeoutSec', 'localNetworkTimeoutSec'],
    ['mainPrompt', 'mainPrompt'], ['jailbreak', 'jailbreak'], ['globalNote', 'globalNote'], ['temperature', 'temperature'],
    ['maxContext', 'maxContext'], ['maxResponse', 'maxResponse'], ['frequencyPenalty', 'frequencyPenalty'],
    ['PresensePenalty', 'PresensePenalty'], ['formatingOrder', 'formatingOrder'], ['aiModel', 'aiModel'], ['subModel', 'subModel'],
    ['currentPluginProvider', 'currentPluginProvider'], ['textgenWebUIStreamURL', 'textgenWebUIStreamURL'],
    ['textgenWebUIBlockingURL', 'textgenWebUIBlockingURL'], ['forceReplaceUrl', 'forceReplaceUrl'],
    ['promptPreprocess', 'promptPreprocess'], ['bias', 'bias'], ['koboldURL', 'koboldURL'], ['proxyKey', 'proxyKey'],
    ['ooba', 'ooba'], ['ainconfig', 'ainconfig'], ['proxyRequestModel', 'proxyRequestModel'],
    ['openrouterRequestModel', 'openrouterRequestModel'], ['promptTemplate', 'promptTemplate'], ['NAIadventure', 'NAIadventure'],
    ['NAIappendName', 'NAIappendName'], ['localStopStrings', 'localStopStrings'], ['autoSuggestPrompt', 'autoSuggestPrompt'],
    ['autoSuggestPrefix', 'autoSuggestPrefix'], ['autoSuggestClean', 'autoSuggestClean'],
    ['customProxyRequestModel', 'customProxyRequestModel'], ['reverseProxyOobaArgs', 'reverseProxyOobaArgs'], ['top_p', 'top_p'],
    ['promptSettings', 'promptSettings'], ['repetition_penalty', 'repetition_penalty'], ['min_p', 'min_p'], ['top_a', 'top_a'],
    ['openrouterProvider', 'openrouterProvider'], ['useInstructPrompt', 'useInstructPrompt'],
    ['customPromptTemplateToggle', 'customPromptTemplateToggle'], ['templateDefaultVariables', 'templateDefaultVariables'],
    ['moduleIntergration', 'moduleIntergration'], ['top_k', 'top_k'], ['instructChatTemplate', 'instructChatTemplate'],
    ['JinjaTemplate', 'JinjaTemplate'], ['jsonSchemaEnabled', 'jsonSchemaEnabled'], ['jsonSchema', 'jsonSchema'],
    ['strictJsonSchema', 'strictJsonSchema'], ['extractJson', 'extractJson'], ['namedMessageRole', 'namedMessageRole'],
    ['messageNameTemplate', 'messageNameTemplate'], ['seperateParametersEnabled', 'seperateParametersEnabled'],
    ['seperateParameters', 'seperateParameters'], ['customAPIFormat', 'customAPIFormat'],
    ['systemContentReplacement', 'systemContentReplacement'], ['systemRoleReplacement', 'systemRoleReplacement'],
    ['customFlags', 'customFlags'], ['enableCustomFlags', 'enableCustomFlags'], ['thinkingTokens', 'thinkingTokens'],
    ['thinkingType', 'thinkingType'], ['deepseekThinkingType', 'deepseekThinkingType'],
    ['adaptiveThinkingEffort', 'adaptiveThinkingEffort'], ['deepseekReasoningEffort', 'deepseekReasoningEffort'],
    ['outputImageModal', 'outputImageModal'], ['seperateModelsForAxModels', 'seperateModelsForAxModels'],
    ['seperateModels', 'seperateModels'], ['modelTools', 'modelTools'], ['fallbackModels', 'fallbackModels'],
    ['fallbackWhenBlankResponse', 'fallbackWhenBlankResponse'], ['verbosity', 'verbosity'], ['dynamicOutput', 'dynamicOutput'],
    ['NAIsettings', 'NAISettings'], ['presetRegex', 'regex'], ['reasoningEffort', 'reasonEffort'],
];

function protectedPresetFlag(key) {
    if (key === 'seperateModelsForAxModels' || key === 'seperateModels') return 'doNotChangeSeperateModels';
    if (key === 'fallbackModels' || key === 'fallbackWhenBlankResponse') return 'doNotChangeFallbackModels';
    if (key === 'seperateParameters') return 'disableSeperateParameterChangeOnPresetChange';
    return null;
}

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Converts RisuNest's id-based selections to the index-based legacy ones and
 * mirrors the selected preset/persona into the root, like derive_identity_root.
 * `presets` must be in configured_index, preset_id order.
 */
function deriveIdentityRoot(root, presets) {
    let selected = 0;
    if (typeof root.botPresetsId === 'string') {
        const i = presets.findIndex((p) => p && p.id === root.botPresetsId);
        selected = i >= 0 ? i : 0;
    } else if (Number.isInteger(root.botPresetsId) && root.botPresetsId >= 0) {
        selected = root.botPresetsId;
    }
    if (has(root, 'botPresetsId')) root.botPresetsId = selected;
    const preset = presets[selected];
    if (preset) {
        for (const [key, field] of PRESET_MIRRORS) {
            const flag = protectedPresetFlag(key);
            const isProtected = flag ? root[flag] === true : false;
            const value = isProtected
                ? (isObject(root.protectedPresetValues) ? root.protectedPresetValues[key] : undefined)
                : preset[field];
            if (value !== undefined) root[key] = value;
            else delete root[key];
        }
    }
    const personas = Array.isArray(root.personas) ? root.personas : null;
    let persona = 0;
    if (typeof root.selectedPersona === 'string') {
        const i = personas ? personas.findIndex((p) => p && p.id === root.selectedPersona) : -1;
        persona = i >= 0 ? i : 0;
    } else if (Number.isInteger(root.selectedPersona) && root.selectedPersona >= 0) {
        persona = root.selectedPersona;
    }
    const chosen = personas ? personas[persona] : undefined;
    if (has(root, 'selectedPersona')) root.selectedPersona = persona;
    if (chosen) {
        for (const [key, field] of [['username', 'name'], ['userIcon', 'icon'], ['personaPrompt', 'personaPrompt'], ['userNote', 'note']]) {
            if (has(chosen, field)) root[key] = chosen[field];
            else delete root[key];
        }
    }
    if (has(root, 'explicitGlobalChatVariables')) root.globalChatVariables = root.explicitGlobalChatVariables;
    return root;
}

/** Length and FNV-1a over UTF-16 code units (author_note.rs fingerprint). */
function authorNoteFingerprint(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return `${text.length}:${hash.toString(16).padStart(8, '0')}`;
}

function authorNotePresetTexts(root) {
    const out = new Map();
    for (const preset of Array.isArray(root.authorNotePresets) ? root.authorNotePresets : []) {
        if (!preset || typeof preset.name !== 'string') continue;
        if (typeof preset.id === 'string' && typeof preset.text === 'string') out.set(preset.id, preset.text);
    }
    return out;
}

/** Returns true when the conversation read its note from a preset. */
function materializeAuthorNote(chat, presets) {
    const link = chat.authorNotePreset;
    if (!isObject(link) || typeof link.id !== 'string' || typeof link.fingerprint !== 'string') return false;
    const note = typeof chat.note === 'string' ? chat.note : '';
    if (authorNoteFingerprint(note) !== link.fingerprint) return false;
    chat.note = presets.get(link.id) ?? '';
    delete chat.authorNotePreset;
    return true;
}

function mapped(value, replacements) {
    return typeof value === 'string' && replacements.has(value) ? replacements.get(value) : value;
}

/** Exact replacement in declared asset fields only (rewrite_assets). */
function rewriteAssets(value, replacements) {
    if (!replacements.size) return value;
    if (Array.isArray(value)) {
        for (const item of value) rewriteAssets(item, replacements);
    } else if (isObject(value)) {
        for (const key of Object.keys(value)) {
            const item = value[key];
            switch (key) {
            case 'image': case 'icon': case 'customBackground': case 'userIcon': case 'imgFile': case 'img':
                value[key] = mapped(item, replacements);
                break;
            case 'additionalAssets': case 'emotionImages': case 'assets':
                if (Array.isArray(item)) for (const tuple of item) if (Array.isArray(tuple) && tuple.length > 1) tuple[1] = mapped(tuple[1], replacements);
                break;
            case 'ccAssets':
                if (Array.isArray(item)) for (const asset of item) if (isObject(asset) && has(asset, 'uri')) asset.uri = mapped(asset.uri, replacements);
                break;
            case 'vits':
                if (isObject(item) && isObject(item.files)) for (const k of Object.keys(item.files)) item.files[k] = mapped(item.files[k], replacements);
                break;
            case 'modules': case 'personas': case 'embeddedModule': case 'characterOrder':
                rewriteAssets(item, replacements);
                break;
            default:
                break;
            }
        }
    }
    return value;
}

/** Visits each asset reference in declared asset fields (visit_asset_fields). */
function visitAssetFields(value, visit) {
    if (Array.isArray(value)) {
        for (const item of value) visitAssetFields(item, visit);
    } else if (isObject(value)) {
        for (const [key, item] of Object.entries(value)) {
            switch (key) {
            case 'image': case 'icon': case 'customBackground': case 'userIcon': case 'imgFile': case 'img':
                visit(key, item);
                break;
            case 'additionalAssets': case 'emotionImages': case 'assets':
                if (Array.isArray(item)) for (const tuple of item) if (Array.isArray(tuple) && tuple.length > 1) visit(key, tuple[1]);
                break;
            case 'ccAssets':
                if (Array.isArray(item)) for (const a of item) if (isObject(a) && has(a, 'uri')) visit(key, a.uri);
                break;
            case 'vits':
                if (isObject(item) && isObject(item.files)) for (const f of Object.values(item.files)) visit(key, f);
                break;
            case 'modules': case 'personas': case 'embeddedModule': case 'characterOrder':
                visitAssetFields(item, visit);
                break;
            default:
                break;
            }
        }
    }
}

/** Plugin storage values: exact string replacement anywhere (rewrite_plugin). */
function rewritePlugin(value, replacements, onOpaque) {
    if (!replacements.size) return value;
    if (typeof value === 'string') {
        if (replacements.has(value)) return replacements.get(value);
        for (const key of replacements.keys()) if (value.includes(key)) { onOpaque(); break; }
        return value;
    }
    if (Array.isArray(value)) return value.map((v) => rewritePlugin(v, replacements, onOpaque));
    if (isObject(value)) {
        for (const k of Object.keys(value)) value[k] = rewritePlugin(value[k], replacements, onOpaque);
    }
    return value;
}

/** Inlay ids referenced by `{{inlay::id}}`, `{{inlayed::id}}`, `{{inlayeddata::id}}`. */
const LINE_BREAK = new RegExp('[' + String.fromCharCode(0x0a, 0x0d, 0x2028, 0x2029) + ']');

function inlayReferences(text) {
    const refs = [];
    let cursor = 0;
    for (;;) {
        const open = text.indexOf('{{', cursor);
        if (open < 0) break;
        const after = open + 2;
        const prefix = ['inlay::', 'inlayed::', 'inlayeddata::'].find((p) => text.startsWith(p, after));
        if (!prefix) { cursor = after; continue; }
        const keyStart = after + prefix.length;
        const end = text.indexOf('}}', keyStart);
        if (end < 0) { cursor = after; continue; }
        const key = text.slice(keyStart, end);
        if (key && !LINE_BREAK.test(key)) {
            refs.push(key);
            cursor = end + 2;
        } else {
            cursor = after;
        }
    }
    return refs;
}

function rewriteMessageText(value, inlays) {
    if (!inlays.size) return value;
    if (typeof value === 'string') {
        let text = value;
        for (const [oldId, newId] of inlays) {
            for (const kind of ['inlay', 'inlayed', 'inlayeddata']) {
                text = text.split(`{{${kind}::${oldId}}}`).join(`{{${kind}::${newId}}}`);
            }
        }
        return text;
    }
    if (Array.isArray(value)) return value.map((v) => rewriteMessageText(v, inlays));
    return value;
}

function rewriteMessageReferences(message, inlays) {
    for (const key of ['data', 'swipes']) {
        if (has(message, key)) message[key] = rewriteMessageText(message[key], inlays);
    }
    return message;
}

/** RisuNest responseVariants → PocketRisu swipes/swipeId (pocket_swipes). */
function pocketSwipes(message, losses) {
    const variants = message.responseVariants;
    if (variants === undefined) {
        if (has(message, 'swipes') || has(message, 'swipeId')) {
            const index = Number.isInteger(message.swipeId) && message.swipeId >= 0 ? message.swipeId : null;
            const items = message.swipes;
            const valid = Array.isArray(items) && items.length > 1 && items.every((s) => typeof s === 'string')
                && index !== null && index < items.length;
            if (valid && typeof message.data === 'string') {
                items[index] = message.data;
            } else {
                delete message.swipes;
                delete message.swipeId;
                losses.add('unrepresentable-reroll-candidates', 1);
            }
        }
        return;
    }
    delete message.swipes;
    delete message.swipeId;
    const candidates = isObject(variants) ? variants.candidates : undefined;
    if (!Array.isArray(candidates)) { losses.add('invalid-reroll-candidates', 1); return; }
    const selected = typeof variants.selectedId === 'string' ? variants.selectedId : null;
    if (selected === null || candidates.filter((c) => c && c.id === selected).length !== 1) {
        losses.add('invalid-reroll-candidates', 1);
        return;
    }
    const current = candidates.find((c) => c && c.id === selected);
    if (!Array.isArray(current.messages) || current.messages.length !== 1) {
        losses.add('unrepresentable-reroll-candidates', candidates.length);
        return;
    }
    const swipes = [];
    let index = null;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const candidate of candidates) {
        const isSelected = candidate && candidate.id === selected;
        const snapshots = candidate && Array.isArray(candidate.messages) ? candidate.messages : null;
        const representable = !!snapshots && snapshots.length === 1
            && ['role', 'saying', 'disabled', 'isComment', 'name', 'otherUser'].every((k) => same(snapshots[0]?.[k], message[k]));
        if (!isSelected && !representable) { losses.add('unrepresentable-reroll-candidates', 1); continue; }
        let text;
        if (isSelected) { index = swipes.length; text = message.data; } else { text = snapshots[0].data; }
        if (typeof text !== 'string') { losses.add('unrepresentable-reroll-candidates', 1); continue; }
        swipes.push(text);
        if (isObject(snapshots[0]) && ['generationInfo', 'promptInfo', 'time'].some((k) => !same(snapshots[0][k], message[k]))) {
            losses.add('reroll-candidate-metadata', 1);
        }
    }
    if (swipes.length > 1 && index !== null) {
        message.swipes = swipes;
        message.swipeId = index;
        losses.add('converted-swipes', 1);
    }
}

/**
 * The message list a chat exports. A chat whose rerollRecovery is still in the
 * "generating" phase gets its original messages back (write_messages).
 * `messages` is the array in message_index order.
 */
function recoverMessages(messages, recovery, losses) {
    if (!isObject(recovery) || recovery.phase !== 'generating') return messages;
    let anchor = null;
    if (typeof recovery.anchorId === 'string' && recovery.anchorId) {
        const i = messages.findIndex((m) => m && m.chatId === recovery.anchorId);
        if (i >= 0) anchor = i;
    }
    const length = messages.length;
    const start = Math.min(anchor !== null ? anchor + 1 : (Number.isInteger(recovery.startIndex) ? recovery.startIndex : 0), length);
    const original = recovery.original;
    if (!Array.isArray(original)) {
        losses.add('invalid-reroll-recovery-kept-as-is', 1);
        return messages;
    }
    const outputs = isObject(recovery.outputs) ? recovery.outputs : {};
    const keep = (index, value) => {
        if (index < start) return true;
        const owned = typeof value?.chatId === 'string' ? outputs[value.chatId] : undefined;
        return !(owned !== undefined && JSON.stringify(owned) === JSON.stringify(value));
    };
    const out = [];
    messages.forEach((value, index) => {
        if (index === start) out.push(...original.map((m) => structuredClone(m)));
        if (keep(index, value)) out.push(value);
    });
    if (start === length) out.push(...original.map((m) => structuredClone(m)));
    losses.add('converted-interrupted-reroll', 1);
    return out;
}

/** Canonical JSON with sorted keys, for comparing two encodings of one record. */
function canonicalJson(value) {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    if (isObject(value)) return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
    return JSON.stringify(value);
}

module.exports = {
    PRESET_MIRRORS,
    deriveIdentityRoot,
    authorNoteFingerprint,
    authorNotePresetTexts,
    materializeAuthorNote,
    rewriteAssets,
    visitAssetFields,
    rewritePlugin,
    inlayReferences,
    rewriteMessageReferences,
    pocketSwipes,
    recoverMessages,
    canonicalJson,
};
