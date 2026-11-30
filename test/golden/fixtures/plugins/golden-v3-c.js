//@name golden-v3-c
//@display-name Golden V3 C
//@api 3.0
//@version 0.0.1
//@arg golden_log string
// Pins current behaviour: the plugin code is inlined into a <script> in the
// iframe's srcdoc (plugins/apiV3/factory.ts), so the text below ends that
// script early and nothing of this plugin runs (no init-done in its log).
(async () => {
  const api = globalThis.risuai || globalThis.Risuai
  const html = '<div>panel</div><script>void 0</script>'
  await api.setArgument('golden_log', JSON.stringify([{ step: 'init-done', htmlLength: html.length }]))
})()
