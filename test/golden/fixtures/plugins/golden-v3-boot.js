//@name golden-v3-boot
//@display-name Golden V3 Boot
//@api 3.0
//@version 1.0.0
//@arg golden_boot_count int
//@arg golden_boot_at int
// Made for the RisuPost golden tests (test/golden/bootsave.golden.ts). On every
// start it counts itself up with setArgument, as early as it can - while the
// app is still loading, before the save loop has started - and stamps the time
// so the test knows this start's run is done.
(async () => {
  const api = globalThis.risuai || globalThis.Risuai
  const n = Number(await api.getArgument('golden_boot_count')) || 0
  await api.setArgument('golden_boot_count', n + 1)
  await api.setArgument('golden_boot_at', Date.now())
})()
