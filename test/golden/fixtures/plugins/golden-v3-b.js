//@name golden-v3-b
//@display-name Golden V3 B
//@api 3.0
//@version 0.2.0
//@arg golden_log string
// Made for the RisuPost golden tests. A model provider and read-only DOM access.
(async () => {
  const api = globalThis.risuai || globalThis.Risuai
  const log = []
  const save = async (e) => { log.push(e); await api.setArgument('golden_log', JSON.stringify(log)) }

  await api.addProvider('golden-provider', async (arg) => {
    const msgs = arg.prompt_chat || []
    const last = msgs[msgs.length - 1]
    await save({ step: 'provider-called', mode: arg.mode, count: msgs.length, roles: msgs.map((m) => m.role), last: last && last.content, temperature: arg.temperature, maxTokens: arg.max_tokens })
    return { success: true, content: '제공자 답: 메시지 ' + msgs.length + '개 받음' }
  })

  await api.addRisuChatListener('output', async (ev) => {
    const doc = await api.getRootDocument()
    const els = doc ? await doc.querySelectorAll('.chattext') : null
    const n = els ? await els.length() : -1
    const idx = await api.getCurrentCharacterIndex()
    const ch = await api.getCharacter()
    await save({ step: 'dom-read', chattextCount: n, currentIndex: idx === ev.characterIndex, characterName: ch && ch.name })
  })
  await save({ step: 'init-done' })
})()
