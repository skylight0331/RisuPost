//@name golden-v3-emotion
//@display-name Golden V3 Emotion
//@api 3.0
//@version 0.1.0
//@arg golden_log string
//@arg golden_stream string
//@arg golden_answer string
// Made for the RisuPost golden tests (emotion.golden.ts). A model provider
// that answers the reply and the emotion pick (the request with max_tokens 30:
// a V3 provider sees mode "v3" only). golden_stream = "1": it answers every
// request as a stream, like provider plugins with streaming switched on.
// golden_answer: the emotion pick's answer (default 슬픔).
(async () => {
  const api = globalThis.risuai || globalThis.Risuai
  const log = []
  const save = async (e) => { log.push(e); await api.setArgument('golden_log', JSON.stringify(log)) }
  await api.addProvider('golden-emotion', async (arg) => {
    let stream = ''
    try { stream = String((await api.getArgument('golden_stream')) || '') } catch (e) { stream = '' }
    let answer = ''
    try { answer = String((await api.getArgument('golden_answer')) || '') } catch (e) { answer = '' }
    const emotionPick = arg.max_tokens === 30
    const text = emotionPick ? (answer || '슬픔') : '그녀는 슬프게 웃었다.'
    await save({ step: 'provider-called', emotionPick, stream: stream === '1' })
    if (stream === '1') {
      return { success: true, content: new ReadableStream({ start(c) { c.enqueue(text); c.close() } }) }
    }
    return { success: true, content: text }
  })
  await save({ step: 'init-done' })
})()
