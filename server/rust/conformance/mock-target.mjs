// Local fake upstream for the proxy / model-jobs / proxy-stream scenarios.
// Stateless: every behaviour is selected by path + query, so the Node and the
// Rust server see identical answers. Never talks to the outside world.
//
//   /echo            -> JSON {method, path, headers (lower-case, sorted), body, bodyLength}
//   /sse?n=&delay=   -> text/event-stream, n events, delay ms apart
//   /enc/<gzip|br|deflate|zstd>  -> "hello <enc> " x 200, compressed, content-length set
//   /big?kb=&len=1   -> kb KiB of deterministic bytes (len=1 adds content-length)
//   /status?code=&ct=&body=      -> that status
//   /redirect?code=&to=          -> redirect (relative or absolute `to`)
//   /headers         -> headers the proxy must strip / keep
//   /cut?n=&delay=   -> n chunks then a socket reset (no terminating chunk)
//   /hang?ms=        -> wait ms before sending headers, then "late"
//   /stall           -> headers + one chunk, then silence (until the client leaves)
import http from 'node:http'
import zlib from 'node:zlib'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function bigChunk(i) {
    const b = Buffer.alloc(1024)
    for (let j = 0; j < 1024; j++) b[j] = (i * 31 + j * 7) & 0xff
    return b
}

export function mockHandler(req, res) {
    const url = new URL(req.url, 'http://mock')
    const q = (k, d) => url.searchParams.get(k) ?? d
    const parts = []
    req.on('data', (c) => parts.push(c))
    req.on('end', async () => {
        const body = Buffer.concat(parts)
        const p = url.pathname
        try {
            if (p === '/echo') {
                const headers = Object.fromEntries(Object.keys(req.headers).sort().map((k) => [k, req.headers[k]]))
                const out = JSON.stringify({ method: req.method, path: req.url, headers, body: body.toString('utf-8'), bodyLength: body.length })
                res.writeHead(Number(q('code', '200')), { 'content-type': 'application/json' })
                res.end(out)
            } else if (p === '/sse') {
                res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
                const n = Number(q('n', '5')), delay = Number(q('delay', '10'))
                for (let i = 0; i < n; i++) {
                    res.write(`data: {"i":${i},"text":"chunk-${i}"}\n\n`)
                    await sleep(delay)
                }
                res.end('data: [DONE]\n\n')
            } else if (p.startsWith('/enc/')) {
                const enc = p.slice(5)
                const raw = Buffer.from(`hello ${enc} `.repeat(200))
                const z = enc === 'gzip' ? zlib.gzipSync(raw) : enc === 'br' ? zlib.brotliCompressSync(raw)
                    : enc === 'deflate' ? zlib.deflateSync(raw) : enc === 'zstd' ? zlib.zstdCompressSync(raw) : raw
                res.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': enc, 'content-length': z.length })
                res.end(z)
            } else if (p === '/big') {
                const kb = Number(q('kb', '1024'))
                const ck = Number(q('ck', '1')) // KiB per write
                const h = { 'content-type': 'application/octet-stream' }
                if (q('len')) h['content-length'] = kb * 1024
                res.writeHead(200, h)
                const block = ck > 1 ? Buffer.concat(Array.from({ length: ck }, (_, i) => bigChunk(i))) : null
                for (let i = 0; i < kb; i += ck) {
                    const part = block ? (kb - i >= ck ? block : block.subarray(0, (kb - i) * 1024)) : bigChunk(i)
                    if (!res.write(part)) await new Promise((r) => res.once('drain', r))
                }
                res.end()
            } else if (p === '/status') {
                const code = Number(q('code', '500'))
                const h = {}
                if (q('ct')) h['content-type'] = q('ct')
                res.writeHead(code, h)
                res.end(code === 204 || code === 304 ? undefined : q('body', ''))
            } else if (p === '/redirect') {
                res.writeHead(Number(q('code', '302')), { location: q('to', '/echo') })
                res.end()
            } else if (p === '/headers') {
                res.setHeader('content-type', q('ct', 'text/plain'))
                res.setHeader('content-security-policy', "default-src 'none'")
                res.setHeader('content-security-policy-report-only', "default-src 'none'")
                res.setHeader('clear-site-data', '"cache"')
                res.setHeader('expires', 'Thu, 01 Jan 2099 00:00:00 GMT')
                res.setHeader('cdn-cache-control', 'max-age=60')
                res.setHeader('cloudflare-cdn-cache-control', 'max-age=60')
                res.setHeader('surrogate-control', 'max-age=60')
                res.setHeader('edge-control', 'cache-maxage=60')
                res.setHeader('x-accel-expires', '60')
                res.setHeader('cache-control', 'public, max-age=3600')
                res.setHeader('set-cookie', ['a=1; Path=/', 'b=2; Path=/'])
                res.setHeader('x-custom', 'kept')
                res.setHeader('x-multi', ['one', 'two'])
                res.setHeader('etag', '"upstream-etag"')
                res.end('headers body')
            } else if (p === '/cut') {
                res.writeHead(200, { 'content-type': 'text/event-stream' })
                const n = Number(q('n', '3')), delay = Number(q('delay', '10'))
                for (let i = 0; i < n; i++) {
                    res.write(`data: part-${i}\n\n`)
                    await sleep(delay)
                }
                req.socket.destroy()
            } else if (p === '/hang') {
                await sleep(Number(q('ms', '1000')))
                if (res.destroyed || req.socket.destroyed) return
                res.writeHead(200, { 'content-type': 'text/plain' })
                res.end('late')
            } else if (p === '/stall') {
                res.writeHead(200, { 'content-type': 'text/plain' })
                res.write('first;')
                // never ends; the socket closes when the client goes away
            } else if (p === '/check') {
                // update worker: echo what the server sent (instance id only by shape)
                const sp = url.searchParams
                res.writeHead(200, { 'content-type': 'application/json' })
                res.end(JSON.stringify({ hasUpdate: true, latestVersion: '9.9.9', severity: 'minor', got: { v: sp.get('v'), d: sp.get('d'), os: sp.get('os'), l: sp.get('l'), idOk: /^[0-9a-f-]{36}$/.test(sp.get('id') || '') } }))
            } else if (p === '/api/public-stats') {
                res.writeHead(200, { 'content-type': 'application/json' })
                res.end(JSON.stringify({ users: 3, b: [1, 2], z: null }))
            } else if (p === '/supporters') {
                res.writeHead(200, { 'content-type': 'application/json' })
                res.end(JSON.stringify({ supporters: [{ name: 'a' }], tiers: [] }))
            } else {
                res.writeHead(404, { 'content-type': 'text/plain' })
                res.end('mock: no route')
            }
        } catch (e) {
            try { res.destroy(e) } catch { /* ignore */ }
        }
    })
}

export function startMock(port, host = '127.0.0.1') {
    const server = http.createServer(mockHandler)
    server.keepAliveTimeout = 5000
    return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => resolve(server))
    })
}

// Stand-alone: node mock-target.mjs <port>
if (process.argv[1] && process.argv[1].endsWith('mock-target.mjs')) {
    const port = Number(process.argv[2] || 6217)
    startMock(port).then(() => console.log(`[mock] http://127.0.0.1:${port}/`))
}
