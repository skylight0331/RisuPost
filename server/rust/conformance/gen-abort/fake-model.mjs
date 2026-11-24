// Local fake OpenAI-compatible endpoint. Behaviour from the requested model name:
//   slow-sse (chunk every 300ms, 40 chunks), fast-sse, full (non-stream after 3s), cut (SSE then socket destroy),
//   error (500), reason (reasoning deltas then content), hang (headers + one chunk, then silence), slowfull (non-stream after 20s)
import http from 'node:http'
const PORT = Number(process.argv[2] || 6222)
const log = []
const words = '안녕하세요 오늘은 날씨가 맑고 바람이 조금 붑니다 우리는 강가를 따라 천천히 걸었습니다 '.split(' ')
const piece = (i) => words[i % words.length] + ' '
const server = http.createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', '*'); res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS')
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end() }
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', async () => {
    if (req.url.startsWith('/log')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(log)) }
    let j = {}; try { j = JSON.parse(body) } catch {}
    const model = String(j.model || 'slow-sse')
    const entry = { t: Date.now(), url: req.url, model, stream: !!j.stream, closed: false }
    log.push(entry)
    req.socket.on('close', () => { entry.closed = Date.now() })
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    if (model === 'error') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'fake upstream failure' } })) }
    const total = model.startsWith('fast') ? 30 : 40
    const gap = model.startsWith('fast') ? 30 : 300
    if (!j.stream || model === 'full' || model === 'slowfull') {
      await sleep(model === 'slowfull' ? 20000 : 3000)
      if (res.destroyed) return
      let text = ''; for (let i = 0; i < total; i++) text += piece(i)
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ id: 'x', object: 'chat.completion', model, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 77, total_tokens: 197 } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    const send = (delta, extra = {}) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model, choices: [{ index: 0, delta, finish_reason: null }], ...extra })}\n\n`)
    if (model === 'hang') { send({ content: '시작 ' }); return }
    if (model === 'reason') { for (let i = 0; i < 10 && !res.destroyed; i++) { send({ reasoning_content: '생각 ' + i + ' ' }); await sleep(250) } }
    for (let i = 0; i < total; i++) {
      if (res.destroyed) return
      if (model === 'cut' && i === 8) { req.socket.destroy(); return }
      send({ content: piece(i) })
      await sleep(gap)
    }
    send({}, { usage: { prompt_tokens: 120, completion_tokens: 77, total_tokens: 197 } })
    res.write('data: [DONE]\n\n'); res.end()
  })
})
server.listen(PORT, '127.0.0.1', () => console.log('fake-model on ' + PORT))
