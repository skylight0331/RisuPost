'use strict';

// Per-chat statistics of one character: GET /api/chat-stats?cha=<chaId>
//
// Chats open lazily on the client: a chat it has not opened yet is a
// placeholder with `message: []`, so the client alone cannot tell an empty
// chat from one it has not loaded. The server owns every chat body
// (fullChatStore, cold storage), so it counts here and only the numbers cross
// the wire. Read-only: cold-storage rows are decoded without restoring or
// migrating anything.
//
// Response (200):
//   { success: true, chaId, chats: [{ id, index, messages, userMessages,
//     chars, firstMessageAt, lastMessageAt }] }
// in the character's stored chat order. A chat whose body cannot be read
// (missing from the store, unreadable cold storage) reports `null` for every
// number: callers must treat it as unknown, never as empty.
// `chars` is the sum of `message.data` lengths in UTF-16 code units (JS
// `.length`). Times are the smallest / largest positive finite `message.time`.
// Errors: 400 when `cha` is missing, 404 when no live (not trashed) character
// has that id. Archived and trashed characters are not served.
//
// server.cjs injects `loadCharacter(chaId)`, which resolves to null or
//   { chaId, chats: [{ id, getMessages: () => message[] | null }] }

function statsOfMessages(messages) {
    if (!Array.isArray(messages)) {
        return { messages: null, userMessages: null, chars: null, firstMessageAt: null, lastMessageAt: null };
    }
    let userMessages = 0;
    let chars = 0;
    let first = null;
    let last = null;
    for (const msg of messages) {
        if (msg?.role === 'user') userMessages++;
        if (typeof msg?.data === 'string') chars += msg.data.length;
        const t = msg?.time;
        if (typeof t === 'number' && Number.isFinite(t) && t > 0) {
            if (first === null || t < first) first = t;
            if (last === null || t > last) last = t;
        }
    }
    return { messages: messages.length, userMessages, chars, firstMessageAt: first, lastMessageAt: last };
}

function chatStats(character) {
    return (character.chats || []).map((chat, index) => {
        let messages = null;
        try {
            messages = chat.getMessages();
        } catch {
            messages = null;
        }
        return { id: typeof chat.id === 'string' ? chat.id : null, index, ...statsOfMessages(messages) };
    });
}

function install({ app, auth, loadCharacter, logger } = {}) {
    if (!app || typeof loadCharacter !== 'function') throw new Error('chat-stats: app and loadCharacter are required');
    const guard = auth ?? (async () => true);

    app.get('/api/chat-stats', async (req, res, next) => {
        if (!await guard(req, res)) return;
        try {
            const chaId = req.query.cha;
            if (typeof chaId !== 'string' || !chaId) {
                return res.status(400).send({ error: 'cha required' });
            }
            const character = await loadCharacter(chaId);
            if (!character) {
                return res.status(404).send({ error: 'Character not found' });
            }
            res.send({ success: true, chaId, chats: chatStats(character) });
        } catch (error) {
            logger?.warn?.(`[ChatStats] failed: ${error?.message || error}`);
            next(error);
        }
    });
}

module.exports = { install, statsOfMessages, chatStats };
