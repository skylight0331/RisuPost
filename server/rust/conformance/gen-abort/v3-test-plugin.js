//@name gen-test-v3
//@display-name Gen Test V3
//@api 3.0
//@version 0.0.1
(async () => {
  const api = globalThis.risuai || globalThis.Risuai
  const wait = (ms, sig) => new Promise((r, j) => { const t = setTimeout(r, ms); if (sig) sig.addEventListener('abort', () => { clearTimeout(t); j(new Error('aborted')) }, { once: true }) })
  const words = '오늘은 바람이 조금 불고 하늘이 맑아서 우리는 강가를 따라 천천히 걸었습니다 '.split(' ')
  await api.addProvider('v3-stream-honor', async (arg, sig) => ({ success: true, content: new ReadableStream({ async start(c) { try { for (let i = 0; i < 60; i++) { await wait(200, sig); c.enqueue(words[i % words.length] + ' ') } c.close() } catch (e) { try { c.error(e) } catch {} } } }) }))
  await api.addProvider('v3-stream-ignore', async () => ({ success: true, content: new ReadableStream({ async start(c) { for (let i = 0; i < 5; i++) { await wait(200); c.enqueue(words[i] + ' ') } } }) }))
  await api.addProvider('v3-full-ignore', async () => { await new Promise(() => {}) })
  await api.addProvider('v3-full-honor', async (arg, sig) => { await wait(5000, sig); return { success: true, content: words.join(' ') } })
  // Like a provider that streams upstream itself but hands the reply back whole.
  await api.addProvider('[PM] v3-fetch-whole (Local 1)', async (arg, sig) => {
    const r = await api.nativeFetch('http://127.0.0.1:6222/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'slow-sse', stream: true, messages: [] }), signal: sig })
    const text = await r.text()
    let out = ''
    for (const line of text.split('\n')) { if (!line.startsWith('data: ') || line.includes('[DONE]')) continue; try { out += JSON.parse(line.slice(6)).choices?.[0]?.delta?.content ?? '' } catch {} }
    return { success: true, content: out }
  })
  await api.addRisuChatListener('output', async (ev) => {
    if (ev?.chat?.name !== 'DEFER') return
    const chat = await api.getChatFromIndex(ev.characterIndex, ev.chatIndex)
    chat.note = 'written-from-listener'
    await api.setChatToIndex(ev.characterIndex, ev.chatIndex, chat)
  })
})()
