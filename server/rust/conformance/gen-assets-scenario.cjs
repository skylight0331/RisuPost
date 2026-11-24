#!/usr/bin/env node
// Builds scenarios/50-assets.json (묶음 E: kv assets, inlay files, thumbnails,
// WebP re-compression, swap). Test images are drawn with wasm-vips so the
// scenario is reproducible:  node server/rust/conformance/gen-assets-scenario.cjs
'use strict'
const fs = require('fs')
const path = require('path')
const { createRequire } = require('module')
const req = createRequire(path.resolve(__dirname, '../../node/server.cjs'))

;(async () => {
    const vips = await req('wasm-vips')()
    const gradient = (w, h) => {
        const x = vips.Image.xyz(w, h)
        const a = x.extractBand(0).multiply(255 / w).cast('uchar')
        const b = x.extractBand(1).multiply(255 / h).cast('uchar')
        return vips.Image.bandjoin([a, b, a.flip('horizontal')])
    }
    const b64 = (buf) => Buffer.from(buf).toString('base64')
    const img = {}
    img.p1 = gradient(641, 480).writeToBuffer('.png')
    {
        const g = gradient(1000, 333)
        const alpha = vips.Image.xyz(1000, 333).extractBand(0).multiply(255 / 1000).cast('uchar')
        img.p2 = vips.Image.bandjoin([g, alpha]).writeToBuffer('.png')
    }
    img.j1 = gradient(333, 1000).writeToBuffer('.jpg', { Q: 98 })
    {
        const j = gradient(641, 480).copy()
        j.setInt('orientation', 6)
        img.j2 = j.writeToBuffer('.jpg', { Q: 98 })
    }
    img.g1 = gradient(200, 100).writeToBuffer('.gif')
    img.w1 = gradient(400, 400).writeToBuffer('.webp', { Q: 90 })
    const uri = (mime, buf) => `data:${mime};base64,${b64(buf)}`
    const inlay = (data, ext, extra = {}) => JSON.stringify({ data, ext, name: `n-${ext}`, type: 'image', ...extra })
    const rnd = Buffer.alloc(4096)
    for (let i = 0; i < rnd.length; i++) rnd[i] = (i * 2654435761) >>> 24

    const A = (k) => `/api/asset/{{hex:${k}}}`
    const auth = { 'risu-auth': '{{T}}' }
    const ck = { cookie: 'risu-session={{C}}' }
    const ckz = { cookie: 'risu-session={{C}}', 'accept-encoding': 'gzip, br' }
    const fp = (k) => ({ 'risu-auth': '{{T}}', 'file-path': `{{hex:${k}}}` })
    const write = (name, key, text) => ({ name, method: 'POST', path: '/api/write', headers: fp(key), text })
    const thumb = (id) => ({ name: `thumb ${id}`, path: A(`inlay_thumb/${id}`), headers: ck, compare: { body: 'image' } })
    const steps = [
        { method: 'POST', path: '/api/set_password', json: { password: '{{PASSWORD}}' } },
        { method: 'POST', path: '/api/login', json: { password: '{{PASSWORD}}' }, capture: { T: 'json.token' } },
        { method: 'POST', path: '/api/session', headers: auth, capture: { C: 'cookie.risu-session' } },
        // ── kv assets ──
        { name: 'write asset png', method: 'POST', path: '/api/write', headers: fp('assets/a.png'), bin_b64: b64(img.p1) },
        { name: 'asset without cookie 401', path: A('assets/a.png') },
        { name: 'asset with JWT only 401', path: A('assets/a.png'), headers: auth },
        { name: 'asset png', path: A('assets/a.png'), headers: ck, capture: { E: 'rawheader.etag' } },
        { name: 'asset 304 exact etag', path: A('assets/a.png'), headers: { ...ck, 'if-none-match': '{{E}}' }, expect: { status: 304 } },
        { name: 'asset 304 star (send freshness)', path: A('assets/a.png'), headers: { ...ck, 'if-none-match': '*' }, expect: { status: 304 } },
        { name: 'asset 304 weak etag', path: A('assets/a.png'), headers: { ...ck, 'if-none-match': 'W/{{E}}' }, expect: { status: 304 } },
        { name: 'asset 200 no-cache', path: A('assets/a.png'), headers: { ...ck, 'if-none-match': '*', 'cache-control': 'no-cache' }, expect: { status: 200 } },
        { name: 'asset HEAD', method: 'HEAD', path: A('assets/a.png'), headers: ck, compare: { headers: ['content-length'] } },
        { name: 'asset missing 404', path: A('assets/none.png'), headers: ck },
        { name: 'asset non-hex 404', path: '/api/asset/zz', headers: ck },
        { name: 'asset odd hex', path: '/api/asset/6173736574732f612e706e67f', headers: ck },
        { name: 'asset magic sniff', method: 'POST', path: '/api/assets/bulk-write', headers: auth, json: [{ key: 'assets/noext', value: b64(img.p1.subarray(0, 64)) }, { key: 'assets/vid', value: b64(Buffer.concat([Buffer.from('000000186674797069736f6d', 'hex'), Buffer.alloc(20)])) }] },
        { name: 'asset sniffed png', path: A('assets/noext'), headers: ck },
        { name: 'asset sniffed mp4', path: A('assets/vid'), headers: ck },
        { name: 'write big mp4 (streamed)', method: 'POST', path: '/api/write', headers: fp('assets/big.mp4'), bin_b64: '{{repeat:1048576,QUJD}}' },
        { name: 'asset big mp4', path: A('assets/big.mp4'), headers: ck, compare: { headers: ['content-length'] } },
        { name: 'asset big mp4 304', path: A('assets/big.mp4'), headers: { ...ck, 'if-none-match': '*' }, expect: { status: 304 } },
        { name: 'write big octet (compressible)', method: 'POST', path: '/api/write', headers: fp('assets/bigbin'), bin_b64: '{{repeat:1048576,QUJD}}' },
        { name: 'asset big octet br', path: A('assets/bigbin'), headers: ckz },
        { name: 'asset text row', ...write('t', 'assets/t.txt', 'hello text asset'), name: 'write text row' },
        { name: 'asset text row', path: A('assets/t.txt'), headers: ck },
        { name: 'asset text row no ext', ...write('t', 'assets/tt', 'plain text value here'), name: 'write text row 2' },
        { name: 'asset text row no ext read', path: A('assets/tt'), headers: ck },
        { name: 'asset config key', path: A('assets/a.png'), headers: { cookie: 'risu-session=deadbeef' } },
        // ── inlay files ──
        write('inlay png', 'inlay/i1', inlay(uri('image/png', img.p1), 'png', { width: 641, height: 480 })),
        write('inlay png alpha', 'inlay/i2', inlay(uri('image/png', img.p2), 'PNG')),
        write('inlay jpg', 'inlay/i3', inlay(uri('image/jpeg', img.j1), 'jpg', { height: 0 })),
        write('inlay jpeg exif', 'inlay/i4', inlay(uri('image/jpeg', img.j2), '.jpeg')),
        write('inlay gif', 'inlay/i5', inlay(uri('image/gif', img.g1), 'gif')),
        write('inlay webp', 'inlay/i6', inlay(uri('image/webp', img.w1), 'webp')),
        write('inlay signature', 'inlay/isig', JSON.stringify({ data: 'signature text ✓', ext: 'txt', type: 'signature' })),
        write('inlay bin', 'inlay/ibin', inlay(uri('application/octet-stream', rnd), 'bin', { name: '' })),
        write('inlay bmp (not decodable)', 'inlay/ibmp', inlay(uri('image/bmp', Buffer.concat([Buffer.from('BM'), rnd])), 'bmp')),
        { name: 'read inlay payload', path: '/api/read', headers: fp('inlay/i1') },
        { name: 'read inlay payload upper ext', path: '/api/read', headers: fp('inlay/i2') },
        { name: 'read inlay payload height 0', path: '/api/read', headers: fp('inlay/i3') },
        { name: 'read inlay signature', path: '/api/read', headers: fp('inlay/isig') },
        { name: 'read inlay bin (empty name → id)', path: '/api/read', headers: fp('inlay/ibin') },
        { name: 'read inlay_info', path: '/api/read', headers: fp('inlay_info/i1') },
        { name: 'read inlay_info missing', path: '/api/read', headers: fp('inlay_info/nope') },
        { name: 'read inlay missing', path: '/api/read', headers: fp('inlay/nope') },
        { name: 'read inlay dotdot', path: '/api/read', headers: fp('inlay/..') },
        { name: 'list inlays', path: '/api/list', headers: { ...auth, 'key-prefix': 'inlay/' } },
        { name: 'bulk-read inlay_info json', method: 'POST', path: '/api/assets/bulk-read', headers: auth, json: ['inlay_info/i1', 'inlay_info/nope', 'inlay_info/isig', 'assets/noext'] },
        { name: 'bulk-read inlay_info binary', method: 'POST', path: '/api/assets/bulk-read', headers: { ...auth, accept: 'application/octet-stream' }, json: ['inlay_info/i2', 'assets/noext'] },
        { name: 'asset inlay png', path: A('inlay/i1'), headers: ck, capture: { IE: 'rawheader.etag' } },
        { name: 'asset inlay 304', path: A('inlay/i1'), headers: { ...ck, 'if-none-match': '{{IE}}' }, expect: { status: 304 } },
        { name: 'asset inlay 304 star', path: A('inlay/i1'), headers: { ...ck, 'if-none-match': '*' }, expect: { status: 304 } },
        { name: 'asset inlay jpeg', path: A('inlay/i4'), headers: ck },
        { name: 'asset inlay bin (octet, br)', path: A('inlay/ibin'), headers: ckz },
        { name: 'asset inlay signature', path: A('inlay/isig'), headers: ck },
        { name: 'asset inlay missing', path: A('inlay/nope'), headers: ck },
        thumb('i1'), thumb('i2'), thumb('i3'), thumb('i4'), thumb('i5'), thumb('i6'),
        { name: 'thumb cached', path: A('inlay_thumb/i1'), headers: ck, compare: { body: 'image' }, capture: { TE: 'rawheader.etag' } },
        { name: 'thumb 304', path: A('inlay_thumb/i1'), headers: { ...ck, 'if-none-match': '{{TE}}' }, expect: { status: 304 } },
        { name: 'thumb signature 404', path: A('inlay_thumb/isig'), headers: ck },
        { name: 'thumb bin 404', path: A('inlay_thumb/ibin'), headers: ck },
        { name: 'thumb no sidecar 404', path: A('inlay_thumb/nope'), headers: ck },
        { name: 'thumb bmp 404', path: A('inlay_thumb/ibmp'), headers: ck },
        { name: 'sidecar only', method: 'POST', path: '/api/write', headers: fp('inlay_info/i7'), text: JSON.stringify({ ext: 'png', name: 'only', type: 'image', width: 'x' }) },
        { name: 'read sidecar only', path: '/api/read', headers: fp('inlay_info/i7') },
        { name: 'read inlay of sidecar only', path: '/api/read', headers: fp('inlay/i7') },
        { name: 'thumb without file 404 no-store', path: A('inlay_thumb/i7'), headers: ck },
        { name: 'remove inlay_info', path: '/api/remove', headers: fp('inlay_info/i7') },
        { name: 'read removed sidecar', path: '/api/read', headers: fp('inlay_info/i7') },
        { name: 'write inlay unsafe id', ...write('x', 'inlay/a\\b', inlay(uri('image/png', img.p1.subarray(0, 32)), 'png')), name: 'write inlay unsafe id' },
        { name: 'write inlay empty id', ...write('x', 'inlay/', inlay(uri('image/png', img.p1.subarray(0, 32)), 'png')), name: 'write inlay empty id' },
        { name: 'write inlay_info unsafe id', ...write('x', 'inlay_info/..', '{}'), name: 'write inlay_info unsafe id' },
        { name: 'remove inlay unsafe id', path: '/api/remove', headers: fp('inlay/a/b') },
        { name: 'remove inlay_info unsafe id', path: '/api/remove', headers: fp('inlay_info/') },
        write('write inlay invalid data uri', 'inlay/bad1', JSON.stringify({ data: 'nope', ext: 'png' })),
        write('write inlay malformed data uri', 'inlay/bad2', JSON.stringify({ data: 'data:abc', ext: 'png' })),
        { ...write('x', 'inlay/bad3', '{not json'), name: 'write inlay bad json', compare: { ignore: ['json.error'], ignore_headers: ['etag'] } },
        { name: 'write inlay json body 500', method: 'POST', path: '/api/write', headers: fp('inlay/bad4'), json: { data: 'x' } },
        { name: 'legacy kv inlay row', method: 'POST', path: '/api/assets/bulk-write', headers: auth, json: [{ key: 'inlay/legacy1', value: b64(inlay(uri('image/png', img.p1.subarray(0, 40)), 'png')) }] },
        { name: 'list inlays with kv row', path: '/api/list', headers: { ...auth, 'key-prefix': 'inlay/' } },
        { name: 'read legacy kv inlay (raw row)', path: '/api/read', headers: fp('inlay/legacy1') },
        { name: 'remove inlay', path: '/api/remove', headers: fp('inlay/i6') },
        { name: 'asset removed inlay 404', path: A('inlay/i6'), headers: ck },
        { name: 'read removed inlay', path: '/api/read', headers: fp('inlay/i6') },
        { name: 'list after remove', path: '/api/list', headers: { ...auth, 'key-prefix': 'inlay/' } },
        { name: 'replace inlay with other ext', ...write('x', 'inlay/i5', inlay(uri('image/png', img.p1), 'png')), name: 'replace inlay with other ext' },
        { name: 'list after replace', path: '/api/list', headers: { ...auth, 'key-prefix': 'inlay/' } },
        thumb('i5'),
        // ── WebP re-compression (SSE) ──
        { name: 'compress without cookie 401', method: 'POST', path: '/api/inlays/compress', json: {} },
        { name: 'compress', method: 'POST', path: '/api/inlays/compress', headers: { ...ck, 'x-session-id': 's1' }, json: { quality: 80 }, compare: { body: 'sse', sse_drop: ['totalSaved'] } },
        { name: 'list after compress', path: '/api/list', headers: { ...auth, 'key-prefix': 'inlay/' } },
        { name: 'sidecar after compress', path: '/api/read', headers: fp('inlay_info/i1') },
        { name: 'sidecar after compress keeps width', path: '/api/read', headers: fp('inlay_info/i3') },
        { name: 'asset compressed inlay', path: A('inlay/i1'), headers: ck, compare: { body: 'image' } },
        { name: 'asset compressed alpha inlay', path: A('inlay/i2'), headers: ck, compare: { body: 'image' } },
        thumb('i1'), thumb('i2'), thumb('i3'), thumb('i4'),
        { name: 'compress again (all webp now)', method: 'POST', path: '/api/inlays/compress', headers: { ...ck, 'x-session-id': 's1' }, json: {}, compare: { body: 'sse', sse_drop: ['totalSaved'] } },
        // ── Node ↔ Rust folders ──
        { action: 'swap' },
        { method: 'POST', path: '/api/login', json: { password: '{{PASSWORD}}' }, capture: { T: 'json.token' } },
        { method: 'POST', path: '/api/session', headers: auth, capture: { C: 'cookie.risu-session' } },
        { name: 'swap: asset png', path: A('assets/a.png'), headers: ck },
        { name: 'swap: asset big mp4', path: A('assets/big.mp4'), headers: ck },
        { name: 'swap: list inlays', path: '/api/list', headers: { ...auth, 'key-prefix': 'inlay/' } },
        { name: 'swap: sidecar', path: '/api/read', headers: fp('inlay_info/i2') },
        { name: 'swap: inlay signature', path: '/api/read', headers: fp('inlay/isig') },
        { name: 'swap: compressed inlay', path: A('inlay/i1'), headers: ck, compare: { body: 'image' } },
        { name: 'swap: cached thumb of the other server', path: A('inlay_thumb/i2'), headers: ck, compare: { body: 'image' } },
        { name: 'swap: thumb', path: A('inlay_thumb/i5'), headers: ck, compare: { body: 'image' } },
        { name: 'swap: remove inlay', path: '/api/remove', headers: fp('inlay/i3') },
        { name: 'swap: list after remove', path: '/api/list', headers: { ...auth, 'key-prefix': 'inlay/' } },
        write('swap: write inlay', 'inlay/i9', inlay(uri('image/gif', img.g1), 'gif')),
        thumb('i9'),
    ]
    const sc = {
        group: '에셋·인레이',
        description: 'generated by gen-assets-scenario.cjs — /api/asset (kv, inlay, inlay_thumb), inlay/ & inlay_info/ branches of read/write/remove/list/bulk-read, /api/inlays/compress, swap',
        steps,
    }
    fs.writeFileSync(path.join(__dirname, 'scenarios/50-assets.json'), JSON.stringify(sc, null, 1) + '\n')
    console.log('wrote scenarios/50-assets.json', steps.length, 'steps', Object.fromEntries(Object.entries(img).map(([k, v]) => [k, v.length])))
    process.exit(0)
})()
