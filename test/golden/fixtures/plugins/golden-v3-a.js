//@name golden-v3-a
//@display-name Golden V3 A
//@api 3.0
//@version 1.0.0
//@arg golden_setting string 골든 설정 값
//@arg golden_count int
//@arg golden_log string
// Made for the RisuPost golden tests (test/golden/plugins.golden.ts). Writes what
// it did into its own `golden_log` argument (JSON), which the test reads back.
(async () => {
  const api = globalThis.risuai || globalThis.Risuai
  const log = []
  const save = async (e) => { log.push(e); await api.setArgument('golden_log', JSON.stringify(log)) }

  // settings: arguments + local plugin storage
  await save({ step: 'initial-args', golden_setting: await api.getArgument('golden_setting'), golden_count: await api.getArgument('golden_count') })
  await api.setArgument('golden_setting', '플러그인이 저장한 값')
  await api.setArgument('golden_count', 7)
  await save({ step: 'args-after-set', golden_setting: await api.getArgument('golden_setting'), golden_count: await api.getArgument('golden_count') })
  const store = await api.getLocalPluginStorage()
  await store.setItem('golden-key', { a: 1, 한글: '값', list: [1, 2, 3] })
  await save({ step: 'local-storage', value: await store.getItem('golden-key'), keys: (await store.keys()).sort() })

  // request interception
  await api.addRisuReplacer('beforeRequest', async (messages, type) => {
    const out = messages.map((m) => ({ ...m }))
    out.push({ role: 'system', content: '[plugin A beforeRequest] type=' + type })
    return out
  })
  await api.addRisuReplacer('afterRequest', async (content, type) => content + ' [plugin A afterRequest ' + type + ']')

  // chat read / write after each reply
  await api.addRisuChatListener('output', async (ev) => {
    const chat = await api.getChatFromIndex(ev.characterIndex, ev.chatIndex)
    const last = chat.message[chat.message.length - 1]
    chat.note = 'A가 쓴 노트: 마지막 메시지 길이 ' + (last?.data?.length ?? 0)
    await api.setChatToIndex(ev.characterIndex, ev.chatIndex, chat)
    await save({ step: 'output-listener', messages: chat.message.length, lastRole: last?.role, lastData: last?.data })
  })

  // UI parts: chat panel, settings entry, button
  await api.setChatPanel('<b>골든 패널</b> <span class="x">A</span><img src="x" onerror="alert(1)">', { id: 'golden-panel', className: 'golden-panel-class' })
  await api.registerSetting('골든 설정', async () => {}, '', 'none', 'golden-setting-entry')
  await api.registerButton({ name: '골든 버튼', icon: '', iconType: 'none', location: 'chat', id: 'golden-button' }, async () => {})

  // container: show then hide
  await api.showContainer('fullscreen')
  await save({ step: 'container-shown' })
  await api.hideContainer()
  await save({ step: 'init-done' })
})()
