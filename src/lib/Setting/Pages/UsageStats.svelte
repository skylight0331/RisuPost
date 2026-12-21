<script lang="ts">
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    import ShBadge from 'src/lib/UI/GUI/ShBadge.svelte'
    import ShToggle from 'src/lib/UI/GUI/ShToggle.svelte'
    import ShSwitch from 'src/lib/UI/GUI/ShSwitch.svelte'
    import { computeCacheMetrics, estimateGroupCosts, estimateUsageCost, formatCurrency, formatUsd, type CostEstimate, type PriceTable } from 'src/ts/model/usagePricing'
    import { loadUsagePriceTable } from 'src/ts/model/usagePricingCatalog'
    import { Collapsible } from 'bits-ui'
    import { ChevronDownIcon, FilterIcon, RefreshCwIcon, Trash2Icon, ChartColumnIcon } from '@lucide/svelte'
    import { alertConfirm, notifyError } from 'src/ts/alert'
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import {
        fetchUsage, clearRequestLogs,
        type UsageReport, type RequestLogSource,
    } from 'src/ts/requestLog'

    const sourceLabel: Record<string, string> = {
        main: language.requestLogsSourceMain,
        translate: language.requestLogsSourceTranslate,
        memory: language.requestLogsSourceMemory,
        emotion: language.requestLogsSourceEmotion,
        sub: language.requestLogsSourceSub,
        preview: language.requestLogsSourcePreview,
        test: language.requestLogsSourceTest,
        tts: language.requestLogsSourceTts,
        image: language.requestLogsSourceImage,
        plugin: language.requestLogsSourcePlugin,
        other: language.requestLogsSourceOther,
    }

    const PERIODS = [
        { key: '7d', label: language.usagePeriod7d, days: 7 },
        { key: '30d', label: language.usagePeriod30d, days: 30 },
        { key: '90d', label: language.usagePeriod90d, days: 90 },
        { key: 'all', label: language.usagePeriodAll, days: 0 },
    ] as const

    const costText = language.costSummary
    const isKo = $derived(DBState.db.language === 'ko')

    // Currency & budget preferences persisted locally on this device.
    let currency = $state<'USD' | 'KRW'>((typeof localStorage !== 'undefined' && localStorage.getItem('risupost-usage-currency') === 'KRW') ? 'KRW' : 'USD')
    let krwRate = $state<number>(Number(typeof localStorage !== 'undefined' ? localStorage.getItem('risupost-usage-krw-rate') : '') || 1400)
    let budgetUsd = $state<number>(Number(typeof localStorage !== 'undefined' ? localStorage.getItem('risupost-usage-budget-usd') : '') || 0)

    function setCurrency(next: 'USD' | 'KRW') {
        currency = next
        try { localStorage.setItem('risupost-usage-currency', next) } catch { /* ignore */ }
    }
    function saveKrwRate(raw: string) {
        const n = Number(raw)
        if (Number.isFinite(n) && n >= 100 && n <= 100_000) {
            krwRate = Math.round(n)
            try { localStorage.setItem('risupost-usage-krw-rate', String(krwRate)) } catch { /* ignore */ }
        }
    }
    function saveBudgetUsd(raw: string) {
        const n = Number(raw)
        if (Number.isFinite(n) && n >= 0) {
            budgetUsd = n
            try { localStorage.setItem('risupost-usage-budget-usd', String(n)) } catch { /* ignore */ }
        }
    }
    function fmtMoney(usd: number): string {
        return formatCurrency(usd, currency, krwRate)
    }

    let report = $state<UsageReport | null>(null)
    let view = $state<'overview' | 'character'>('overview')
    let expandedChars = $state<Set<string>>(new Set())

    // Names come from the live database: the usage table only stores ids, so
    // a renamed character shows its current name and a deleted one is labeled.
    const characterRows = $derived.by(() => {
        if (!report?.byCharacter) return []
        const names = new Map<string, { name: string, chats: Map<string, string> }>()
        for (const c of DBState.db.characters ?? []) {
            if (!c?.chaId) continue
            names.set(c.chaId, { name: c.name, chats: new Map((c.chats ?? []).map(h => [h.id, h.name])) })
        }
        for (const a of DBState.db.nodeOnlyArchivedCharacters ?? []) {
            if (a?.chaId && !names.has(a.chaId)) names.set(a.chaId, { name: a.name, chats: new Map() })
        }
        return report.byCharacter.map(row => {
            const info = row.chaId ? names.get(row.chaId) : undefined
            const chats = (report.byChat ?? [])
                .filter(c => c.chaId === row.chaId && row.chaId !== null)
                .map(c => ({
                    ...c,
                    label: (c.chatUid && info?.chats.get(c.chatUid)) || (c.chatUid ? costText.deletedChat : costText.unclassified),
                }))
            return {
                ...row,
                key: row.chaId ?? '',
                label: row.chaId === null ? costText.unclassified : (info?.name || costText.deletedCharacter),
                chats,
            }
        })
    })

    // ─── Estimated cost ─────────────────────────────────────────────────────
    // The price list is fetched only while this page is open and the switch
    // is on; without it (off, offline, blocked) the page stays tokens-only.
    let priceTable = $state<PriceTable | null>(null)
    let priceLoading = $state(false)
    const costOn = $derived(DBState.db.usageCostEstimate !== false)
    const pricingActive = $derived(costOn && !!priceTable)

    $effect(() => {
        if (!costOn || priceTable) return
        priceLoading = true
        loadUsagePriceTable()
            .then((t) => { priceTable = t })
            .finally(() => { priceLoading = false })
    })

    // The usage API sums characters across models, but a price is per model,
    // so the character view asks once per recorded model (filtered by model).
    let perModel = $state<{ model: string, report: UsageReport }[] | null>(null)
    let perModelGen = 0
    $effect(() => {
        const r = report
        const q = query
        if (!r || view !== 'character' || !pricingActive) return
        const gen = ++perModelGen
        const models = Array.from(new Set(r.byModel.map(m => m.model).filter((m): m is string => !!m)))
        Promise.all(models.map(async (model) => ({ model, report: await fetchUsage({ ...q, models: [model] }) })))
            .then((list) => {
                if (gen !== perModelGen) return
                perModel = list.filter((e): e is { model: string, report: UsageReport } => !!e.report)
            })
            .catch(() => { if (gen === perModelGen) perModel = null })
    })

    function providerShares(model: string) {
        return (report?.byModel ?? []).filter(m => m.model === model).map(m => ({ provider: m.provider, requests: m.requests }))
    }

    const charCosts = $derived.by(() => {
        if (!pricingActive || !perModel || !report?.byCharacter) return null
        return estimateGroupCosts(
            priceTable,
            perModel.map(e => ({
                model: e.model,
                providers: providerShares(e.model),
                groups: (e.report.byCharacter ?? []).map(g => ({ ...g, key: g.chaId ?? '' })),
            })),
            report.byCharacter.map(g => ({ key: g.chaId ?? '', requests: g.requests })),
        )
    })

    const chatCosts = $derived.by(() => {
        if (!pricingActive || !perModel || !report?.byChat) return null
        const chatKey = (g: { chaId: string | null, chatUid: string | null }) => `${g.chaId ?? ''}|${g.chatUid ?? ''}`
        return estimateGroupCosts(
            priceTable,
            perModel.map(e => ({
                model: e.model,
                providers: providerShares(e.model),
                groups: (e.report.byChat ?? []).map(g => ({ ...g, key: chatKey(g) })),
            })),
            report.byChat.map(g => ({ key: chatKey(g), requests: g.requests })),
        )
    })

    const charTotal = $derived.by((): CostEstimate | null => {
        if (!charCosts) return null
        const sum = { usd: 0, pricedRequests: 0, totalRequests: 0 }
        for (const c of charCosts.values()) {
            sum.usd += c.usd
            sum.pricedRequests += c.pricedRequests
            sum.totalRequests += c.totalRequests
        }
        return sum
    })

    function modelCost(row: { model: string | null, provider: string | null } & UsageReport['total']): number | undefined {
        if (!pricingActive) return undefined
        return estimateUsageCost(priceTable, row.provider, row.model, row)
    }

    const modelTotal = $derived.by((): CostEstimate | null => {
        if (!pricingActive || !report) return null
        const sum = { usd: 0, pricedRequests: 0, totalRequests: 0 }
        for (const row of report.byModel) {
            sum.totalRequests += row.requests
            const usd = modelCost(row)
            if (usd === undefined) continue
            sum.usd += usd
            sum.pricedRequests += row.requests
        }
        return sum
    })

    const cacheMetrics = $derived.by(() => {
        if (!report) return null
        return computeCacheMetrics(pricingActive ? priceTable : null, report.byModel)
    })

    const budgetRatio = $derived(budgetUsd > 0 && modelTotal ? modelTotal.usd / budgetUsd : 0)

    let loading = $state(false)
    let loadError = $state<string | null>(null)

    let period = $state<'7d' | '30d' | '90d' | 'all'>('7d')
    let selectedSources = $state<Set<RequestLogSource>>(new Set())
    let filtersOpen = $state(false)

    function toggleSet<T>(set: Set<T>, key: T): Set<T> {
        const next = new Set(set)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
    }

    const activeFilterCount = $derived(selectedSources.size > 0 ? 1 : 0)

    const since = $derived.by(() => {
        const days = PERIODS.find(p => p.key === period)?.days ?? 0
        if (!days) return undefined
        // Start of the calendar day N-1 days back, so a "7 days" window shows
        // seven whole day columns rather than a rolling 168-hour slice.
        const d = new Date()
        d.setHours(0, 0, 0, 0)
        d.setDate(d.getDate() - (days - 1))
        return d.getTime()
    })

    // Category is fixed: only LLM rows reach the usage table.
    const query = $derived({
        sources: Array.from(selectedSources),
        since,
    })

    let fetchGen = 0

    async function load() {
        const q = query
        const gen = ++fetchGen
        loading = true
        loadError = null
        try {
            const data = await fetchUsage(q)
            if (gen !== fetchGen) return
            if (!data) throw new Error('request failed')
            report = data
        } catch (err) {
            if (gen !== fetchGen) return
            loadError = err instanceof Error ? err.message : String(err)
        } finally {
            if (gen === fetchGen) loading = false
        }
    }

    async function handleClearUsage() {
        if (!await alertConfirm(language.usageClearConfirm)) return
        const ok = await clearRequestLogs(true)
        if (!ok) {
            notifyError(language.usageFailedLoad, { source: 'usage-page' })
            return
        }
        await load()
    }

    // ─── Chart ──────────────────────────────────────────────────────────────
    // Hand-rolled SVG rather than a chart library: a stacked bar plus a line is
    // a few lines of geometry, and the bundle stays as-is.
    const CHART_H = 180
    const BAR_MAX_W = 36

    // Fill in days with no traffic so the x-axis reads as a continuous calendar
    // instead of collapsing gaps.
    const chartDays = $derived.by(() => {
        if (!report) return []
        const buckets = new Map(report.daily.map(d => [d.day, d]))
        if (!since) {
            return report.daily.map(d => ({
                day: d.day,
                input: Math.max(d.inputTokens - d.cachedTokens, 0),
                cached: d.cachedTokens,
                output: d.outputTokens,
                requests: d.requests,
            }))
        }
        const out: { day: string, input: number, cached: number, output: number, requests: number }[] = []
        const cursor = new Date(since)
        const today = new Date()
        today.setHours(0, 0, 0, 0)
        while (cursor.getTime() <= today.getTime()) {
            const pad = (n: number) => String(n).padStart(2, '0')
            const key = `${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`
            const bucket = buckets.get(key)
            out.push({
                day: key,
                // Cached prompt tokens are a subset of the reported input count,
                // so they are drawn as their own segment rather than added on top.
                input: bucket ? Math.max(bucket.inputTokens - bucket.cachedTokens, 0) : 0,
                cached: bucket?.cachedTokens ?? 0,
                output: bucket?.outputTokens ?? 0,
                requests: bucket?.requests ?? 0,
            })
            cursor.setDate(cursor.getDate() + 1)
        }
        return out
    })

    const chartMax = $derived(
        Math.max(1, ...chartDays.map(d => d.input + d.cached + d.output)),
    )

    function barHeight(value: number): number {
        return (value / chartMax) * CHART_H
    }

    function dayTick(day: string): string {
        const [, m, d] = day.split('-')
        return `${Number(m)}/${Number(d)}`
    }

    function formatTokens(n: number): string {
        return n.toLocaleString()
    }

    function formatDuration(ms: number | null): string {
        if (ms === null) return '—'
        return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(2)}s`
    }

    $effect(() => {
        void query
        load()
    })
</script>

{#snippet costCell(c: CostEstimate | undefined | null)}
    {#if !c || c.pricedRequests === 0}
        <span class="text-textcolor2">{costText.noPrice}</span>
    {:else}
        <span title={c.pricedRequests < c.totalRequests ? costText.partialTotal : costText.costNote}>~{fmtMoney(c.usd)}</span>
        {#if c.pricedRequests < c.totalRequests}<span class="text-textcolor2"> ({costText.partialMark})</span>{/if}
    {/if}
{/snippet}

<p class="text-textcolor2 text-sm mb-4">{language.usageDesc}</p>

<div class="flex items-center justify-between gap-3 mb-3">
    <div class="flex flex-col gap-0.5 min-w-0">
        <span class="text-sm text-textcolor">{costText.costToggle}</span>
        <span class="text-xs text-textcolor2">{costText.costToggleDesc}</span>
    </div>
    <div class="shrink-0">
        <ShSwitch checked={costOn} onCheckedChange={(v) => { DBState.db.usageCostEstimate = v }} />
    </div>
</div>

{#if costOn}
    <div class="flex flex-wrap items-center gap-3 mb-4 p-3 rounded-md border border-darkborderc bg-darkbg/20 text-xs">
        <div class="flex items-center gap-1">
            <span class="text-textcolor2 mr-1">{isKo ? '표시 통화' : 'Currency'}</span>
            <ShButton size="xs" variant={currency === 'USD' ? 'default' : 'outline'} onclick={() => setCurrency('USD')}>USD ($)</ShButton>
            <ShButton size="xs" variant={currency === 'KRW' ? 'default' : 'outline'} onclick={() => setCurrency('KRW')}>KRW (₩)</ShButton>
        </div>
        {#if currency === 'KRW'}
            <label class="flex items-center gap-1.5 text-textcolor2">
                <span>{isKo ? '환율 (₩/$)' : 'KRW/USD'}</span>
                <input
                    type="number"
                    min="500"
                    max="5000"
                    step="10"
                    value={krwRate}
                    onchange={(e) => saveKrwRate((e.currentTarget as HTMLInputElement).value)}
                    class="w-20 px-2 py-0.5 rounded border border-darkborderc bg-darkbg text-textcolor tabular-nums"
                />
            </label>
        {/if}
        <label class="flex items-center gap-1.5 text-textcolor2 ml-auto">
            <span>{isKo ? '기간 예산 알림 ($)' : 'Period budget ($)'}</span>
            <input
                type="number"
                min="0"
                step="1"
                value={budgetUsd || ''}
                placeholder="0"
                onchange={(e) => saveBudgetUsd((e.currentTarget as HTMLInputElement).value)}
                class="w-20 px-2 py-0.5 rounded border border-darkborderc bg-darkbg text-textcolor tabular-nums"
            />
        </label>
    </div>
{/if}

{#if pricingActive && modelTotal && budgetUsd > 0}
    <div class="mb-4 p-3 rounded-md border {budgetRatio >= 1 ? 'border-red-500/70 bg-red-500/10' : budgetRatio >= 0.8 ? 'border-amber-500/70 bg-amber-500/10' : 'border-darkborderc bg-darkbg/30'}">
        <div class="flex items-center justify-between text-xs mb-1.5">
            <span class="font-medium text-textcolor">
                {budgetRatio >= 1
                    ? (isKo ? '설정 예산을 초과했어요!' : 'Budget limit exceeded!')
                    : budgetRatio >= 0.8
                        ? (isKo ? '설정 예산의 80%를 넘었어요' : 'Over 80% of budget used')
                        : (isKo ? '기간 예산 사용량' : 'Period budget usage')}
            </span>
            <span class="tabular-nums text-textcolor">
                {fmtMoney(modelTotal.usd)} / {fmtMoney(budgetUsd)} ({Math.round(budgetRatio * 100)}%)
            </span>
        </div>
        <div class="w-full h-2 rounded-full bg-darkbg overflow-hidden">
            <div
                class="h-full transition-all {budgetRatio >= 1 ? 'bg-red-500' : budgetRatio >= 0.8 ? 'bg-amber-500' : 'bg-primary'}"
                style:width="{Math.min(100, Math.round(budgetRatio * 100))}%"
            ></div>
        </div>
    </div>
{/if}

<div class="flex flex-col gap-3 mb-4">
    <div class="flex flex-wrap gap-1">
        <ShButton size="xs" variant={view === 'overview' ? 'default' : 'outline'} onclick={() => view = 'overview'}>{costText.viewOverview}</ShButton>
        <ShButton size="xs" variant={view === 'character' ? 'default' : 'outline'} onclick={() => view = 'character'}>{costText.viewByCharacter}</ShButton>
    </div>
    <div class="flex gap-2 items-stretch flex-wrap">
        <div class="flex flex-wrap gap-1 flex-1">
            <!-- ShButton, not ShToggle: the period is single-select, and
                 ShToggle's `pressed` is $bindable — re-clicking the active chip
                 un-presses it internally while the parent re-assigns the same
                 value, so the prop never changes and the selection would render
                 as cleared. A variant swap has no internal state to desync. -->
            {#each PERIODS as p (p.key)}
                <ShButton
                    size="xs"
                    variant={period === p.key ? 'default' : 'outline'}
                    onclick={() => period = p.key}
                >
                    {p.label}
                </ShButton>
            {/each}
        </div>
        <ShButton variant="outline" size="default" onclick={load}>
            <RefreshCwIcon size={16} />
            <span class="hidden sm:inline">{language.requestLogsRefresh}</span>
        </ShButton>
        <ShButton variant="destructive" size="default" onclick={handleClearUsage}>
            <Trash2Icon size={16} />
            <span class="hidden sm:inline">{language.usageClearAll}</span>
        </ShButton>
    </div>

    <Collapsible.Root bind:open={filtersOpen}>
        <Collapsible.Trigger class="flex items-center gap-1 text-textcolor2 hover:text-textcolor text-sm transition-colors group">
            <FilterIcon size={14} />
            <span>{language.requestLogsFilters}</span>
            {#if activeFilterCount > 0}
                <ShBadge variant="secondary" className="ml-1">{language.requestLogsFilterActive(activeFilterCount)}</ShBadge>
            {/if}
            <ChevronDownIcon size={14} class="transition-transform group-data-[state=closed]:-rotate-90" />
        </Collapsible.Trigger>
        <Collapsible.Content>
            <div class="flex flex-col gap-2 py-3 border-b border-darkborderc/50">
                {#if report && report.dimensions.sources.length > 0}
                    <div class="flex items-start gap-2">
                        <span class="text-textcolor2 text-xs shrink-0 w-16 pt-1">{language.requestLogsFilterSource}</span>
                        <div class="flex flex-wrap gap-1">
                            {#each report.dimensions.sources as src (src)}
                                <ShToggle size="xs" pressed={selectedSources.has(src as RequestLogSource)}
                                    onPressedChange={() => selectedSources = toggleSet(selectedSources, src as RequestLogSource)}>
                                    {sourceLabel[src] ?? src}
                                </ShToggle>
                            {/each}
                        </div>
                    </div>
                {/if}
            </div>
        </Collapsible.Content>
    </Collapsible.Root>
</div>

{#if loading && !report}
    <div class="text-textcolor2 text-sm py-8 text-center">{language.usageLoading}</div>
{:else if loadError}
    <div class="text-draculared text-sm py-8 text-center">{language.usageFailedLoad}: {loadError}</div>
{:else if report && report.total.requests === 0}
    <div class="flex flex-col items-center justify-center text-center py-16 border border-darkborderc rounded-md bg-darkbg/30">
        <ChartColumnIcon size={48} class="text-textcolor2 mb-3 opacity-50" />
        <div class="text-textcolor font-medium mb-1">{language.usageEmpty}</div>
        <div class="text-textcolor2 text-sm">{language.usageEmptyDesc}</div>
    </div>
{:else if report && view === 'character'}
    <div class="border border-darkborderc rounded-md bg-darkbg/30 overflow-hidden">
        <div class="px-3 py-2 border-b border-darkborderc/50 text-textcolor text-sm font-semibold">{costText.title}</div>
        {#if pricingActive}
            <div class="px-3 py-2 text-textcolor2 text-xs border-b border-darkborderc/50 flex flex-wrap gap-x-3 gap-y-1 justify-between">
                <span>{costText.costNote}</span>
                {#if charTotal}
                    <span class="text-textcolor">{costText.total}: {@render costCell(charTotal)}</span>
                {/if}
            </div>
        {:else}
            <div class="px-3 py-2 text-textcolor2 text-xs border-b border-darkborderc/50">{costOn && priceLoading ? costText.costLoading : costText.tokensOnly}</div>
        {/if}
        {#if characterRows.length === 0}
            <div class="text-textcolor2 text-sm py-8 text-center">{costText.empty}</div>
        {:else}
            <div class="overflow-x-auto">
                <table class="w-full text-xs">
                    <thead class="text-textcolor2">
                        <tr class="border-b border-darkborderc/50">
                            <th class="text-left font-normal px-3 py-2">{costText.character}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageRequests}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageInputTokens}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageOutputTokens}</th>
                            <th class="text-right font-normal px-3 py-2 hidden sm:table-cell">{language.usageCachedTokens}</th>
                            {#if pricingActive}<th class="text-right font-normal px-3 py-2">{costText.costColumn}</th>{/if}
                        </tr>
                    </thead>
                    <tbody class="text-textcolor">
                        {#each characterRows as row (row.key)}
                            {@const open = expandedChars.has(row.key)}
                            <tr class="border-b border-darkborderc/30 last:border-0">
                                <td class="px-3 py-2">
                                    {#if row.chats.length > 0}
                                        <button type="button" class="flex items-center gap-1 text-left hover:text-textcolor2" onclick={() => expandedChars = toggleSet(expandedChars, row.key)}>
                                            <ChevronDownIcon size={12} class="shrink-0 transition-transform {open ? '' : '-rotate-90'}" />
                                            <span class="truncate">{row.label}</span>
                                            <span class="text-textcolor2 shrink-0">({costText.chatCount(row.chats.length)})</span>
                                        </button>
                                    {:else}
                                        <span title={row.chaId === null ? costText.unclassifiedDesc : undefined} class:text-textcolor2={row.chaId === null}>{row.label}</span>
                                    {/if}
                                </td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.requests)}</td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.inputTokens)}</td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.outputTokens)}</td>
                                <td class="px-3 py-2 text-right tabular-nums hidden sm:table-cell">{formatTokens(row.cachedTokens)}</td>
                                {#if pricingActive}<td class="px-3 py-2 text-right tabular-nums whitespace-nowrap">{#if charCosts}{@render costCell(charCosts.get(row.key))}{:else}<span class="text-textcolor2">…</span>{/if}</td>{/if}
                            </tr>
                            {#if open}
                                {#each row.chats as c (`${c.chatUid}`)}
                                    <tr class="border-b border-darkborderc/30 text-textcolor2">
                                        <td class="pl-8 pr-3 py-1.5 truncate max-w-48">{c.label}</td>
                                        <td class="px-3 py-1.5 text-right tabular-nums">{formatTokens(c.requests)}</td>
                                        <td class="px-3 py-1.5 text-right tabular-nums">{formatTokens(c.inputTokens)}</td>
                                        <td class="px-3 py-1.5 text-right tabular-nums">{formatTokens(c.outputTokens)}</td>
                                        <td class="px-3 py-1.5 text-right tabular-nums hidden sm:table-cell">{formatTokens(c.cachedTokens)}</td>
                                        {#if pricingActive}<td class="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{#if chatCosts}{@render costCell(chatCosts.get(`${c.chaId ?? ''}|${c.chatUid ?? ''}`))}{:else}<span class="text-textcolor2">…</span>{/if}</td>{/if}
                                    </tr>
                                {/each}
                            {/if}
                        {/each}
                    </tbody>
                </table>
            </div>
        {/if}
    </div>
{:else if report}
    <!-- Summary cards -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div class="border border-darkborderc rounded-md bg-darkbg/30 p-3">
            <div class="text-textcolor2 text-xs mb-1">{language.usageRequests}</div>
            <div class="text-textcolor text-2xl font-semibold tabular-nums">{formatTokens(report.total.requests)}</div>
            {#if report.total.failed > 0}
                <div class="text-draculared text-xs mt-1">{language.usageFailed} {report.total.failed}</div>
            {/if}
        </div>
        <div class="border border-darkborderc rounded-md bg-darkbg/30 p-3">
            <div class="text-textcolor2 text-xs mb-1">{language.usageInputTokens}</div>
            <div class="text-textcolor text-2xl font-semibold tabular-nums">{formatTokens(report.total.inputTokens)}</div>
        </div>
        <div class="border border-darkborderc rounded-md bg-darkbg/30 p-3">
            <div class="text-textcolor2 text-xs mb-1">{language.usageOutputTokens}</div>
            <div class="text-textcolor text-2xl font-semibold tabular-nums">{formatTokens(report.total.outputTokens)}</div>
        </div>
        <div class="border border-darkborderc rounded-md bg-darkbg/30 p-3">
            <div class="text-textcolor2 text-xs mb-1">{language.usageCachedTokens}</div>
            <div class="text-textcolor text-2xl font-semibold tabular-nums">{formatTokens(report.total.cachedTokens)}</div>
            {#if cacheMetrics && cacheMetrics.totalInputTokens > 0}
                <div class="text-emerald-400 text-xs mt-1 tabular-nums">
                    {isKo ? '적중률' : 'Hit rate'} {(cacheMetrics.hitRate * 100).toFixed(1)}%
                    {#if pricingActive && cacheMetrics.savedUsd > 0}
                        · {isKo ? '절약' : 'Saved'} ~{fmtMoney(cacheMetrics.savedUsd)}
                    {/if}
                </div>
            {/if}
        </div>
    </div>

    {#if pricingActive && modelTotal}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            <div class="border border-darkborderc rounded-md bg-darkbg/30 p-3 flex items-center justify-between">
                <div>
                    <div class="text-textcolor2 text-xs">{isKo ? '선택 기간 예상 총 비용' : 'Estimated Total Cost'}</div>
                    <div class="text-textcolor text-xl font-semibold tabular-nums mt-0.5">~{fmtMoney(modelTotal.usd)}</div>
                </div>
                {#if currency === 'KRW'}
                    <span class="text-xs text-textcolor2 tabular-nums">({formatUsd(modelTotal.usd)})</span>
                {/if}
            </div>
            {#if cacheMetrics}
                <div class="border border-darkborderc rounded-md bg-darkbg/30 p-3 flex items-center justify-between">
                    <div>
                        <div class="text-textcolor2 text-xs">{isKo ? '프롬프트 캐시 절약액' : 'Prompt Cache Savings'}</div>
                        <div class="text-emerald-400 text-xl font-semibold tabular-nums mt-0.5">
                            {cacheMetrics.savedUsd > 0 ? `~${fmtMoney(cacheMetrics.savedUsd)}` : '—'}
                        </div>
                    </div>
                    <span class="text-xs text-textcolor2 tabular-nums">
                        {isKo ? '캐시 적중' : 'Cache hit'} {(cacheMetrics.hitRate * 100).toFixed(1)}%
                    </span>
                </div>
            {/if}
        </div>
    {/if}

    <!-- Daily stacked bars -->
    {#if chartDays.length > 0}
        <div class="border border-darkborderc rounded-md bg-darkbg/30 p-4 mb-4">
            <div class="flex items-center justify-between mb-3 flex-wrap gap-2">
                <span class="text-textcolor text-sm font-semibold">{language.usageChartTitle}</span>
                <div class="flex items-center gap-3 text-xs text-textcolor2">
                    <span class="flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full inline-block bg-[oklch(0.63_0.19_295)]"></span>{language.usageInputTokens}
                    </span>
                    <span class="flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full inline-block bg-[oklch(0.66_0.13_265)]"></span>{language.usageCachedTokens}
                    </span>
                    <span class="flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full inline-block bg-[oklch(0.80_0.15_85)]"></span>{language.usageOutputTokens}
                    </span>
                </div>
            </div>
            <div class="overflow-x-auto">
                <div class="flex items-end gap-2 min-w-fit" style:height="{CHART_H + 24}px">
                    {#each chartDays as d (d.day)}
                        {@const total = d.input + d.cached + d.output}
                        <div class="flex flex-col items-center justify-end gap-1 flex-1" style:min-width="28px" style:max-width="{BAR_MAX_W}px">
                            <div
                                class="w-full flex flex-col justify-end rounded-sm overflow-hidden"
                                style:height="{CHART_H}px"
                                title="{d.day} · {language.usageRequests} {d.requests} · {formatTokens(total)}"
                            >
                                <div class="w-full bg-[oklch(0.80_0.15_85)]" style:height="{barHeight(d.output)}px"></div>
                                <div class="w-full bg-[oklch(0.66_0.13_265)]" style:height="{barHeight(d.cached)}px"></div>
                                <div class="w-full bg-[oklch(0.63_0.19_295)]" style:height="{barHeight(d.input)}px"></div>
                            </div>
                            <span class="text-textcolor2 text-[10px] tabular-nums">{dayTick(d.day)}</span>
                        </div>
                    {/each}
                </div>
            </div>
        </div>
    {/if}

    <!-- Per-model breakdown -->
    {#if report.byModel.length > 0}
        <div class="border border-darkborderc rounded-md bg-darkbg/30 mb-4 overflow-hidden">
            <div class="px-3 py-2 border-b border-darkborderc/50 text-textcolor text-sm font-semibold">
                {language.usageByModel}
            </div>
            {#if pricingActive && modelTotal}
                <div class="px-3 py-2 text-textcolor2 text-xs border-b border-darkborderc/50 flex flex-wrap gap-x-3 gap-y-1 justify-between">
                    <span>{costText.costNote}</span>
                    <span class="text-textcolor">{costText.total}: {@render costCell(modelTotal)}</span>
                </div>
            {/if}
            <div class="overflow-x-auto">
                <table class="w-full text-xs">
                    <thead class="text-textcolor2">
                        <tr class="border-b border-darkborderc/50">
                            <th class="text-left font-normal px-3 py-2">{language.usageModel}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageRequests}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageInputTokens}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageOutputTokens}</th>
                            <th class="text-right font-normal px-3 py-2 hidden sm:table-cell">{language.usageCachedTokens}</th>
                            <th class="text-right font-normal px-3 py-2 hidden sm:table-cell">{isKo ? '캐시율' : 'Cache %'}</th>
                            <th class="text-right font-normal px-3 py-2 hidden md:table-cell">{language.usageAvgDuration}</th>
                            {#if pricingActive}<th class="text-right font-normal px-3 py-2">{costText.costColumn}</th>{/if}
                        </tr>
                    </thead>
                    <tbody class="text-textcolor">
                        {#each report.byModel as row (`${row.model}-${row.provider}`)}
                            <tr class="border-b border-darkborderc/30 last:border-0">
                                <td class="px-3 py-2 font-mono">
                                    {row.model ?? '—'}
                                    {#if row.provider}
                                        <span class="text-textcolor2 ml-1">({row.provider})</span>
                                    {/if}
                                </td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.requests)}</td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.inputTokens)}</td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.outputTokens)}</td>
                                <td class="px-3 py-2 text-right tabular-nums hidden sm:table-cell">{formatTokens(row.cachedTokens)}</td>
                                <td class="px-3 py-2 text-right tabular-nums hidden sm:table-cell text-emerald-400">
                                    {row.inputTokens > 0 ? `${((row.cachedTokens / row.inputTokens) * 100).toFixed(0)}%` : '—'}
                                </td>
                                <td class="px-3 py-2 text-right tabular-nums hidden md:table-cell">{formatDuration(row.avgDurationMs)}</td>
                                {#if pricingActive}
                                    {@const usd = modelCost(row)}
                                    <td class="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                                        {@render costCell(usd === undefined ? null : { usd, pricedRequests: row.requests || 1, totalRequests: row.requests || 1 })}
                                    </td>
                                {/if}
                            </tr>
                        {/each}
                    </tbody>
                </table>
            </div>
        </div>
    {/if}

    <!-- Per-source breakdown -->
    {#if report.bySource.length > 1}
        <div class="border border-darkborderc rounded-md bg-darkbg/30 overflow-hidden">
            <div class="px-3 py-2 border-b border-darkborderc/50 text-textcolor text-sm font-semibold">
                {language.usageBySource}
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-xs">
                    <thead class="text-textcolor2">
                        <tr class="border-b border-darkborderc/50">
                            <th class="text-left font-normal px-3 py-2">{language.requestLogsFilterSource}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageRequests}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageInputTokens}</th>
                            <th class="text-right font-normal px-3 py-2">{language.usageOutputTokens}</th>
                        </tr>
                    </thead>
                    <tbody class="text-textcolor">
                        {#each report.bySource as row (row.source)}
                            <tr class="border-b border-darkborderc/30 last:border-0">
                                <td class="px-3 py-2">{sourceLabel[row.source] ?? row.source}</td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.requests)}</td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.inputTokens)}</td>
                                <td class="px-3 py-2 text-right tabular-nums">{formatTokens(row.outputTokens)}</td>
                            </tr>
                        {/each}
                    </tbody>
                </table>
            </div>
        </div>
    {/if}
{/if}
