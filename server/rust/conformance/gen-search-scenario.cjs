#!/usr/bin/env node
// Builds scenarios/51-search.json (묶음 I 일부: /api/search/chats, /api/inlays/references,
// /api/progress, /api/patch on a non-DB key):  node server/rust/conformance/gen-search-scenario.cjs
'use strict'
const fs = require('fs')
const path = require('path')
const cur = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const auth = { 'risu-auth': '{{T}}' }
const DB = '{{DB}}'
const q = (name, query, extra = {}) => ({ name, path: `/api/search/chats?${query}`, headers: auth, ...extra })
const m = (role, data, extra = {}) => ({ role, data, ...extra })
const db = {
    characters: [
        { chaId: 'cha-a', name: 'Alice', chats: [
            { id: 'a1', name: 'A one', lastDate: 300, message: [
                m('user', 'Hello apple pie', { time: 11 }), m('char', 'I love APPLE juice'), m('user', 'banana {{inlay::img1}} {{inlay::img1}}'),
                m('char', '안녕하세요 사과 좋아요'), m('user', 'x'.repeat(100) + 'needle' + 'y'.repeat(200)), m('char', '😀😀 apple 😀'),
                m('user', 'İstanbul İİİ apple tail'), m('char', 'ΟΔΟΣ apple Σ'), m('user', 'aaaa apple pie apple'),
            ] },
            { id: 'a2', name: 'A two', lastDate: 100, message: [m('user', 'apple again'), m('char', 'no match')] },
        ] },
        { chaId: 'cha-b', name: 'Bob', trashTime: 5, chats: [{ id: 'b1', name: 'B', lastDate: 500, message: [m('user', 'apple trashed')] }] },
        { chaId: 'cha-c', name: 'Carol', chats: [
            { id: 'c1', name: 'C one', message: [m('user', 'apple c'), m('char', '{{inlayed::img2}} apple')] },
            { id: 'c2', name: 'C two', lastDate: 'x', message: [m('user', 'apple string date')] },
        ] },
        { chaId: 'cha-d', chats: [{ id: 'd1', lastDate: 50, message: [{ data: 'apple d', time: 't' }, { data: 5 }, { role: 'user' }, m('user', '{{inlayeddata::img3}}')] }] },
        { chaId: 'cha-e', name: 'Eve', chats: [{ id: 'e1', name: 'E', lastDate: 400, message: [m('user', 'apple archived'), m('char', '{{inlay::img1}} {{inlay::img3}}')] }] },
        { chaId: 'cha-f', name: 'Empty', chats: [] },
    ],
    botPresets: [{ id: 'p1', name: 'P' }], botPresetsId: 0,
}
const searches = (p) => [
    q(`${p}apple`, 'q=apple'),
    q(`${p}apple trash`, 'q=apple&trash=1'),
    q(`${p}apple archived`, 'q=apple&archived=1'),
    q(`${p}apple archived+trash`, 'q=apple&archived=1&trash=1'),
]
const doc = (k) => ({ ...auth, 'file-path': `{{hex:${k}}}` })
const steps = [
    { method: 'POST', path: '/api/set_password', json: { password: '{{PASSWORD}}' } },
    { method: 'POST', path: '/api/login', json: { password: '{{PASSWORD}}' }, capture: { T: 'json.token' } },
    { name: 'search before any db', path: '/api/search/chats?q=apple', headers: auth },
    { name: 'references before any db', path: '/api/inlays/references', headers: auth, compare: { ignore: ['json.scannedAt'] } },
    { name: 'write db', method: 'POST', path: '/api/write', headers: { ...auth, 'file-path': DB }, risusave: db, capture: { H: 'json.serverHash' } },
    { name: 'search no auth', path: '/api/search/chats?q=apple' },
    q('empty query', 'q='),
    q('blank query', 'q=%20%20'),
    q('no q', 'x=1'),
    q('repeated q (array)', 'q=apple&q=pie'),
    ...searches(''),
    q('AND', 'q=APPLE%20pie'),
    q('phrase', 'q=%22apple%20pie%22'),
    q('open quote', 'q=%22apple'),
    q('korean', 'q=%EC%82%AC%EA%B3%BC'),
    q('korean NFD', 'q=%E1%84%89%E1%85%A1'),
    q('needle snippet', 'q=needle'),
    q('emoji neighbours', 'q=apple%20%F0%9F%98%80'),
    q('dotted I (length-changing lowercase)', 'q=tail'),
    q('final sigma', 'q=%CE%BF%CE%B4%CE%BF%CF%82'),
    q('nine terms', 'q=a%20b%20c%20d%20e%20f%20g%20h%20i'),
    q('page 1', 'q=apple&limit=2', { capture: { N1: 'json.nextCursor' } }),
    q('page 2', 'q=apple&limit=2&cursor={{N1}}', { capture: { N2: 'json.nextCursor' } }),
    q('page 3', 'q=apple&limit=3&cursor={{N2}}', { capture: { N3: 'json.nextCursor' } }),
    q('page 4', 'q=apple&limit=200&cursor={{N3}}'),
    q('limit at end of chat', 'q=apple&limit=1&cursor=' + cur({ ci: 0, hi: 0, mi: 1, cha: 'cha-a', chat: 'a1' })),
    q('cursor for vanished chat', 'q=apple&cursor=' + cur({ ci: 0, hi: 1, mi: 3, cha: 'cha-a', chat: 'gone' })),
    q('cursor for vanished character', 'q=apple&cursor=' + cur({ ci: 2, hi: 1, mi: 3, cha: 'gone', chat: 'gone' })),
    q('cursor past the end', 'q=apple&cursor=' + cur({ ci: 99, hi: 0, mi: 0 })),
    q('cursor negative hi', 'q=apple&cursor=' + cur({ ci: 0, hi: -3, mi: 0, cha: 'cha-a', chat: 'gone' })),
    q('cursor negative ci (TypeError 500)', 'q=apple&cursor=' + cur({ ci: -1, hi: 0, mi: 0 })),
    q('cursor non-integer', 'q=apple&cursor=' + cur({ ci: 1.5, hi: 0, mi: 0 })),
    q('cursor garbage', 'q=apple&cursor=%25%25%25'),
    q('cursor array', 'q=apple&cursor=' + cur([1, 2])),
    q('limit 1.5', 'q=apple&limit=1.5'),
    q('limit 0', 'q=apple&limit=0'),
    q('limit -4', 'q=apple&limit=-4'),
    q('limit abc', 'q=apple&limit=abc'),
    q('limit 1000', 'q=apple&limit=1000'),
    { name: 'references', path: '/api/inlays/references', headers: auth, compare: { ignore: ['json.scannedAt'] } },
    { name: 'references no auth', path: '/api/inlays/references' },
    // archive Eve
    { name: 'archive', method: 'POST', path: '/api/characters/cha-e/archive', headers: auth, json: {},
      capture: { STUB: 'json.stub' }, compare: { ignore: ['json.stub.archivedAt'] } },
    { name: 'client moves it to the stub list', method: 'POST', path: '/api/patch', headers: { ...auth, 'file-path': DB },
      json: { expectedHash: '{{H}}', patch: [{ op: 'remove', path: '/characters/4' }, { op: 'add', path: '/nodeOnlyArchivedCharacters', value: ['{{json:STUB}}'] }] },
      compare: { ignore: ['json.timings'] } },
    ...searches('archived: '),
    q('archived: page through', 'q=apple&archived=1&limit=4', { capture: { A1: 'json.nextCursor' } }),
    q('archived: page 2', 'q=apple&archived=1&limit=4&cursor={{A1}}'),
    { name: 'references with archive', path: '/api/inlays/references', headers: auth, compare: { ignore: ['json.scannedAt'] } },
    // progress
    { name: 'progress no auth', path: '/api/progress' },
    { name: 'progress list', path: '/api/progress', headers: auth },
    { name: 'progress kind', path: '/api/progress?kind=backup-import', headers: auth },
    { name: 'progress unknown id', path: '/api/progress?id=nope', headers: auth },
    { name: 'progress repeated id (not a string)', path: '/api/progress?id=a&id=b', headers: auth },
    // /api/patch on a non-database key
    { name: 'write doc', method: 'POST', path: '/api/write', headers: doc('config/doc.bin'), risusave: { a: 1, list: [1, 2] } },
    { name: 'patch doc hash mismatch', method: 'POST', path: '/api/patch', headers: doc('config/doc.bin'), json: { expectedHash: 'nope', patch: [] }, capture: { DH: 'json.serverHash' } },
    { name: 'patch doc empty', method: 'POST', path: '/api/patch', headers: doc('config/doc.bin'), json: { expectedHash: '{{DH}}', patch: [] } },
    { name: 'patch doc', method: 'POST', path: '/api/patch', headers: doc('config/doc.bin'), json: { expectedHash: '{{DH}}', patch: [{ op: 'add', path: '/b', value: 'x' }, { op: 'remove', path: '/list/0' }] }, compare: { ignore: ['json.timings'] } },
    { name: 'patch missing key to primitive 400', method: 'POST', path: '/api/patch', headers: doc('config/missing.bin'), json: { expectedHash: '0', patch: [{ op: 'replace', path: '', value: 5 }] } },
    { name: 'patch missing key hash', method: 'POST', path: '/api/patch', headers: doc('config/missing.bin'), json: { expectedHash: 'nope', patch: [] } },
    { name: 'patch bad op 500', method: 'POST', path: '/api/patch', headers: doc('config/other.bin'), json: { expectedHash: '0', patch: [{ op: 'remove', path: '/nope' }] }, compare: { ignore: ['json.error'], ignore_headers: ['etag'] } },
    { name: 'write text', method: 'POST', path: '/api/write', headers: doc('config/text'), text: 'not a risusave' },
    // risusave::decode accepts trailing bytes after a msgpack value (Node: 500 'invalid block type') — 12절 request to 1번; not compared until fixed
    { name: 'patch non-risusave value', method: 'POST', path: '/api/patch', headers: doc('config/text'), json: { expectedHash: '0', patch: [] } },
    { action: 'sleep', ms: 5600 },
    { name: 'read patched doc (after Node debounce)', path: '/api/read', headers: doc('config/doc.bin'), compare: { body: 'risusave' } },
    { action: 'restart' },
    { method: 'POST', path: '/api/login', json: { password: '{{PASSWORD}}' }, capture: { T: 'json.token' } },
    ...searches('restart: '),
    { action: 'swap' },
    { method: 'POST', path: '/api/login', json: { password: '{{PASSWORD}}' }, capture: { T: 'json.token' } },
    ...searches('swap: '),
    { name: 'swap: references', path: '/api/inlays/references', headers: auth, compare: { ignore: ['json.scannedAt'] } },
]
const sc = {
    group: '검색·진행률',
    description: 'generated by gen-search-scenario.cjs — /api/search/chats (order, AND/phrase, UTF-16 snippets, paging cursor, archived/trash), /api/inlays/references, /api/progress, /api/patch on a non-DB key',
    vars: { DB: '64617461626173652f64617461626173652e62696e' },
    steps,
}
fs.writeFileSync(path.join(__dirname, 'scenarios/51-search.json'), JSON.stringify(sc, null, 1) + '\n')
console.log('wrote scenarios/51-search.json', steps.length, 'steps')
