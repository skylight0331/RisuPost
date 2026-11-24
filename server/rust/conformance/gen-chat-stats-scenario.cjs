#!/usr/bin/env node
// Builds scenarios/52-chat-stats.json (0.5.0 채팅 관리: GET /api/chat-stats):
//   node server/rust/conformance/gen-chat-stats-scenario.cjs
'use strict'
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const auth = { 'risu-auth': '{{T}}' }
const DB = '{{DB}}'
const COLD = 'COLDSTORAGE'
const COLD_ID = '5c1d0a7e-1111-4c4c-8a8a-00000000000c'
const m = (role, data, extra = {}) => ({ role, data, ...extra })
const chat = (id, name, message, extra = {}) => ({ id, name, message, note: '', localLore: [], ...extra })
const coldBody = zlib.gzipSync(Buffer.from(JSON.stringify({ message: [m('user', 'cold one', { time: 1700000000001 }), m('char', 'cold two 😀', { time: 1700000000002 })], hypaV3Data: null }))).toString('base64')
const coldArray = zlib.gzipSync(Buffer.from(JSON.stringify([m('char', 'array form', { time: 7 })]))).toString('base64')
const db = (extraA = []) => ({
    characters: [
        { chaId: 'cha-a', name: 'Alice', chats: [
            chat('a1', 'Chat 1', [m('user', 'hello', { time: 1731000000000 }), m('char', '안녕 😀', { time: 1731000005000 }), m('user', 'x'.repeat(300), { time: 1731000009000.5 })]),
            chat('a2', 'New Chat 2', []),
            chat('a3', 'greeting only', [m('char', 'Hi there, I am Alice.')]),
            chat('a4', 'cold', [m('char', COLD + COLD_ID, { time: 99 })], { lastDate: 1731000000000 }),
            chat('a5', 'cold missing', [m('char', COLD + '5c1d0a7e-2222-4c4c-8a8a-00000000000d')]),
            chat('a6', 'cold array', [m('char', COLD + 'coldstorage/arrayform')]),
            chat('a7', 'odd values', [{ role: 'user', data: 5, time: 'x' }, { data: 'no role', time: -3 }, { role: 'char', time: Infinity }, { role: 'char', data: '', time: 0 }, m('user', 'ok', { time: 12 })]),
            { name: 'no id', message: [m('user', 'a')], note: '', localLore: [] },
            ...extraA,
        ], chatPage: 0 },
        { chaId: 'cha-t', name: 'Trashed', trashTime: 5, chats: [chat('t1', 'T', [m('user', 'x')])] },
        { chaId: 'cha-d', name: 'Dup trashed', trashTime: 9, chats: [chat('d0', 'D0', [m('user', 'trashed copy')])] },
        { chaId: 'cha-d', name: 'Dup live', chats: [chat('d1', 'D1', [m('user', 'live copy'), m('char', 'y')])] },
        { chaId: 'cha-e', name: 'Eve', chats: [chat('e1', 'E', [m('user', 'to be archived')])] },
        { chaId: 'cha-z', name: 'No chats', chats: [] },
    ],
    botPresets: [{ id: 'p1', name: 'P' }], botPresetsId: 0,
})
const st = (name, query, extra = {}) => ({ name, path: `/api/chat-stats${query}`, headers: auth, ...extra })
// The chat without an id gets a random one on write: compare everything else.
const NOID = { compare: { ignore: ['json.chats.7.id'], ignore_headers: ['etag'] } }
const reads = (p) => [
    st(`${p}cha-a`, '?cha=cha-a', NOID),
    st(`${p}trashed`, '?cha=cha-t'),
    st(`${p}duplicate id (trashed first)`, '?cha=cha-d'),
    st(`${p}no chats`, '?cha=cha-z'),
]
const steps = [
    { method: 'POST', path: '/api/set_password', json: { password: '{{PASSWORD}}' } },
    { method: 'POST', path: '/api/login', json: { password: '{{PASSWORD}}' }, capture: { T: 'json.token' } },
    st('before any db', '?cha=cha-a'),
    { name: 'write cold chat', method: 'POST', path: '/api/write', headers: { ...auth, 'file-path': `{{hex:coldstorage/${COLD_ID}}}` }, bin_b64: coldBody },
    { name: 'write cold array chat', method: 'POST', path: '/api/write', headers: { ...auth, 'file-path': '{{hex:coldstorage/arrayform}}' }, bin_b64: coldArray },
    { name: 'write db', method: 'POST', path: '/api/write', headers: { ...auth, 'file-path': DB }, risusave: db(), capture: { H: 'json.serverHash' },
      compare: { ignore: ['json.serverHash', 'json.characterHashes.cha-a', 'json.keyHashes.characters'] } },
    { name: 'no auth', path: '/api/chat-stats?cha=cha-a' },
    { name: 'bad auth', path: '/api/chat-stats?cha=cha-a', headers: { 'risu-auth': 'nope' } },
    st('missing cha', ''),
    st('empty cha', '?cha='),
    st('repeated cha (array)', '?cha=cha-a&cha=cha-t'),
    st('unknown character', '?cha=nobody'),
    st('encoded id', '?cha=cha%2Da', NOID),
    ...reads(''),
    { name: 'open cold chat (restores in store)', path: '/api/chat-content/cha-a/3', headers: { ...auth, 'x-chat-id': 'a4' }, compare: { body: 'risusave', ignore: ['lastDate'] } },
    st('after opening cold chat', '?cha=cha-a', NOID),
    { name: 'open plain chat', path: '/api/chat-content/cha-a/0', headers: { ...auth, 'x-chat-id': 'a1' }, compare: { body: 'risusave' } },
    { name: 'rewrite db with an added chat', method: 'POST', path: '/api/write', headers: { ...auth, 'file-path': DB }, risusave: db([chat('a9', 'added', [m('user', 'new', { time: 1731500000000 })])]),
      compare: { ignore: ['json.serverHash', 'json.characterHashes', 'json.keyHashes'], ignore_headers: ['etag'] } },
    st('after rewrite', '?cha=cha-a', NOID),
    { action: 'sleep', ms: 5600 },
    { action: 'restart' },
    { method: 'POST', path: '/api/login', json: { password: '{{PASSWORD}}' }, capture: { T: 'json.token' } },
    ...reads('restart: '),
    { name: 'archive Eve', method: 'POST', path: '/api/characters/cha-e/archive', headers: auth, json: {}, compare: { ignore: ['json.stub.archivedAt'] } },
    st('archived character', '?cha=cha-e'),
    { action: 'swap' },
    { method: 'POST', path: '/api/login', json: { password: '{{PASSWORD}}' }, capture: { T: 'json.token' } },
    ...reads('swap: '),
    st('swap: archived character', '?cha=cha-e'),
]
const sc = {
    group: '채팅 통계',
    description: 'generated by gen-chat-stats-scenario.cjs — GET /api/chat-stats (counts, UTF-16 chars, times, cold storage incl. missing/array form, unreadable/odd values, auth, 400/404, trashed/duplicate/archived characters, restart, swap)',
    vars: { DB: '64617461626173652f64617461626173652e62696e' },
    steps,
}
fs.writeFileSync(path.join(__dirname, 'scenarios/52-chat-stats.json'), JSON.stringify(sc, null, 1) + '\n')
console.log('wrote scenarios/52-chat-stats.json', steps.length, 'steps')
