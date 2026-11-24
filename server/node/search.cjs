'use strict';

// Global chat search: GET /api/search/chats
//
// Scans every message of every chat for a case-insensitive substring match of
// all query terms (AND). The server owns chat bodies (fullChatStore), so the
// scan runs here instead of shipping every chat to the browser.
//
// The scan yields to the event loop every SCAN_BATCH messages so a library of
// tens of thousands of messages never blocks other requests for long. Results
// are paged with an opaque cursor that names where the next page resumes.
//
// server.cjs injects `loadCharacters`, which returns plain records:
//   [{ chaId, name, archived, trashed, chats: [{ id, name, lastDate, index,
//      getMessages: () => Promise<message[]> | message[] }] }]

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const MAX_QUERY_LENGTH = 200;
const MAX_TERMS = 8;
const SCAN_BATCH = 2000;
const SNIPPET_BEFORE = 60;
const SNIPPET_AFTER = 120;

// ─── Pure helpers ────────────────────────────────────────────────────────────

/** Split a query into lowercase terms. "double quotes" keep a phrase together. */
function parseQuery(q) {
    if (typeof q !== 'string') return [];
    const text = q.normalize('NFC').slice(0, MAX_QUERY_LENGTH);
    const terms = [];
    const re = /"([^"]+)"|(\S+)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        const term = (m[1] ?? m[2] ?? '').trim().toLowerCase();
        if (term && !terms.includes(term)) terms.push(term);
        if (terms.length >= MAX_TERMS) break;
    }
    return terms;
}

/**
 * Returns the match ranges of every term in `text`, or null when any term is
 * missing (AND semantics). Ranges are sorted and merged.
 */
function findMatches(text, terms) {
    if (typeof text !== 'string' || !text || terms.length === 0) return null;
    const lower = text.toLowerCase();
    const ranges = [];
    for (const term of terms) {
        let idx = lower.indexOf(term);
        if (idx < 0) return null;
        while (idx >= 0) {
            ranges.push([idx, idx + term.length]);
            idx = lower.indexOf(term, idx + term.length);
        }
    }
    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [];
    for (const r of ranges) {
        const last = merged[merged.length - 1];
        if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
        else merged.push([r[0], r[1]]);
    }
    return merged;
}

/**
 * Snippet around the first match. `highlights` are offsets into `text`.
 * `before`/`after` say whether the message continues past the snippet.
 */
function buildSnippet(text, ranges, { before = SNIPPET_BEFORE, after = SNIPPET_AFTER } = {}) {
    const first = ranges[0];
    let start = Math.max(0, first[0] - before);
    let end = Math.min(text.length, first[1] + after);
    // Do not cut a surrogate pair in half.
    if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start])) start -= 1;
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end += 1;
    const highlights = [];
    for (const [s, e] of ranges) {
        if (e <= start || s >= end) continue;
        highlights.push({ start: Math.max(s, start) - start, end: Math.min(e, end) - start });
    }
    return {
        text: text.slice(start, end),
        highlights,
        before: start > 0,
        after: end < text.length,
    };
}

function encodeCursor(pos) {
    return Buffer.from(JSON.stringify(pos), 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
    if (typeof cursor !== 'string' || !cursor) return null;
    try {
        const pos = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        if (!pos || typeof pos !== 'object') return null;
        if (!Number.isInteger(pos.ci) || !Number.isInteger(pos.hi) || !Number.isInteger(pos.mi)) return null;
        return pos;
    } catch {
        return null;
    }
}

function chatRecency(chat) {
    return typeof chat?.lastDate === 'number' ? chat.lastDate : 0;
}

/** Newest chats first, characters ordered by their newest chat. Stable. */
function orderCharacters(characters) {
    const chars = characters.map((c) => ({
        ...c,
        chats: [...(c.chats || [])].sort((a, b) => chatRecency(b) - chatRecency(a)),
    }));
    const newest = (c) => (c.chats.length ? chatRecency(c.chats[0]) : 0);
    return chars.sort((a, b) => newest(b) - newest(a));
}

const yieldToLoop = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Resolve a cursor against the current (ordered) character list. Ids win over
 * positions so a library edited between pages still resumes in the right
 * chat; positions are the fallback when the chat itself disappeared.
 */
function resolveStart(chars, pos) {
    if (!pos) return { ci: 0, hi: 0, mi: null };
    const ci = chars.findIndex((c) => c.chaId === pos.cha);
    if (ci >= 0) {
        const hi = chars[ci].chats.findIndex((h) => h.id === pos.chat);
        if (hi >= 0) return { ci, hi, mi: pos.mi };
        return { ci, hi: Math.min(pos.hi, chars[ci].chats.length), mi: null };
    }
    return { ci: Math.min(pos.ci, chars.length), hi: 0, mi: null };
}

/**
 * Core scan. Messages are visited newest first within each chat. `mi` in the
 * cursor is the exclusive upper bound of the next message index to examine.
 */
async function searchCharacters(characters, { terms, limit = DEFAULT_LIMIT, cursor = null, batch = SCAN_BATCH } = {}) {
    const lim = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
    const results = [];
    const scanned = { chats: 0, messages: 0 };
    if (!terms || terms.length === 0) return { results, nextCursor: null, scanned };

    const chars = orderCharacters(characters);
    const start = resolveStart(chars, decodeCursor(cursor));
    let sinceYield = 0;

    for (let ci = start.ci; ci < chars.length; ci++) {
        const char = chars[ci];
        for (let hi = ci === start.ci ? start.hi : 0; hi < char.chats.length; hi++) {
            const chat = char.chats[hi];
            let messages;
            try {
                messages = await chat.getMessages();
            } catch {
                messages = null;
            }
            if (!Array.isArray(messages)) continue;
            scanned.chats++;
            const resumeAt = ci === start.ci && hi === start.hi && Number.isInteger(start.mi) ? start.mi : messages.length;
            for (let mi = Math.min(resumeAt, messages.length) - 1; mi >= 0; mi--) {
                if (++sinceYield >= batch) {
                    sinceYield = 0;
                    await yieldToLoop();
                }
                scanned.messages++;
                const msg = messages[mi];
                const text = typeof msg?.data === 'string' ? msg.data : '';
                const ranges = findMatches(text, terms);
                if (!ranges) continue;
                results.push({
                    chaId: char.chaId,
                    characterName: char.name ?? '',
                    chatId: chat.id,
                    chatIndex: chat.index,
                    chatName: chat.name ?? '',
                    messageIndex: mi,
                    role: msg.role === 'user' ? 'user' : 'char',
                    time: typeof msg.time === 'number' ? msg.time : null,
                    archived: !!char.archived,
                    trashed: !!char.trashed,
                    snippet: buildSnippet(text, ranges),
                });
                if (results.length >= lim) {
                    const nextCursor = mi > 0
                        ? encodeCursor({ ci, hi, mi, cha: char.chaId, chat: chat.id })
                        : encodeCursor({ ci, hi: hi + 1, mi: Number.MAX_SAFE_INTEGER, cha: char.chaId, chat: char.chats[hi + 1]?.id ?? null });
                    return { results, nextCursor, scanned };
                }
            }
        }
    }
    return { results, nextCursor: null, scanned };
}

// ─── Install ─────────────────────────────────────────────────────────────────

function install({ app, auth, loadCharacters, logger } = {}) {
    if (!app || typeof loadCharacters !== 'function') throw new Error('search: app and loadCharacters are required');
    const guard = auth ?? (async () => true);

    app.get('/api/search/chats', async (req, res, next) => {
        if (!await guard(req, res)) return;
        try {
            const terms = parseQuery(req.query.q);
            if (terms.length === 0) {
                return res.send({ success: true, results: [], nextCursor: null, scanned: { chats: 0, messages: 0 } });
            }
            const includeArchived = req.query.archived === '1';
            const includeTrash = req.query.trash === '1';
            const characters = await loadCharacters({ includeArchived, includeTrash });
            const out = await searchCharacters(characters, {
                terms,
                limit: req.query.limit,
                cursor: typeof req.query.cursor === 'string' ? req.query.cursor : null,
            });
            res.send({ success: true, terms, ...out });
        } catch (error) {
            logger?.warn?.(`[Search] failed: ${error?.message || error}`);
            next(error);
        }
    });

    return { searchCharacters };
}

module.exports = {
    install,
    parseQuery,
    findMatches,
    buildSnippet,
    encodeCursor,
    decodeCursor,
    searchCharacters,
    DEFAULT_LIMIT,
    MAX_LIMIT,
};
