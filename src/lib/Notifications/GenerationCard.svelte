<script lang="ts">
    // Generation info card: live while a reply is made, then its summary.
    import { onMount } from 'svelte'
    import { SquareIcon, XIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { notificationState } from 'src/ts/notifications/center.svelte'
    import {
        displayModelName, formatBytes, formatCost, formatCount, formatDuration, formatRate, isFinished, summarizeGeneration,
        type GenerationRecord,
    } from 'src/ts/notifications/generationSummary'
    import { dismissGenerationCard, holdGenerationCard, stopGenerationFromCard } from 'src/ts/notifications/generationTracker.svelte'
    import { openNotificationTarget } from 'src/ts/notifications/navigate'

    let { rec }: { rec: GenerationRecord } = $props()
    const t = language.notifications

    let now = $state(Date.now())
    onMount(() => {
        const timer = setInterval(() => { now = Date.now() }, 250)
        return () => clearInterval(timer)
    })

    const finished = $derived(isFinished(rec.phase))
    const detailed = $derived(notificationState.settings.generationDetail === 'detailed')
    const summary = $derived(summarizeGeneration(rec, finished ? (rec.endedAt ?? now) : now))

    const phaseLabel = $derived.by(() => {
        if ((rec.phase === 'preparing' || rec.phase === 'waiting') && rec.stageNote === 'memory') return t.genPrepMemory
        if ((rec.phase === 'preparing' || rec.phase === 'waiting') && rec.stageNote === 'plugins') return t.genPrepPlugins
        if (rec.phase === 'retrying' && rec.retryAttempt) return `${t.genRetrying} ${rec.retryAttempt}`
        return ({
            preparing: t.genPreparing, waiting: t.genWaiting, thinking: t.genThinking, responding: t.genResponding,
            retrying: t.genRetrying, stalled: t.genStalled, finishing: t.genFinishing, silent: t.genSilent,
            done: t.genDone, failed: t.genFailed, aborted: t.genAborted,
        } as Record<string, string>)[rec.phase] ?? ''
    })
    const level = $derived(rec.phase === 'done' ? 'success' : rec.phase === 'failed' ? 'error' : rec.phase === 'aborted' ? 'info' : rec.phase === 'silent' ? 'warning' : 'live')

    // Main name only ("gemini-4-argon"); the full id is in the tooltip.
    const model = $derived(displayModelName(rec.model))
    const tooltip = $derived([rec.model ? t.genModelFull(rec.model) : '', rec.charName, rec.chatName].filter(Boolean).join('\n'))

    // Output tokens: the provider's / status channel's count, else the text estimate (~).
    const tokens = $derived.by(() => {
        if (typeof rec.outputTokens === 'number' && rec.outputTokens > 0) return { n: rec.outputTokens, est: !!rec.outputEstimated }
        if (typeof rec.estimatedTokens === 'number' && rec.estimatedTokens > 0) return { n: rec.estimatedTokens, est: true }
        return null
    })
    const rate = $derived.by(() => {
        if (!finished && typeof rec.liveTokPerSec === 'number') return rec.liveTokPerSec
        if (summary.tokensPerSec) return summary.tokensPerSec
        if (!tokens) return undefined
        const end = finished ? (rec.endedAt ?? now) : now
        const from = rec.firstChunkAt ?? rec.startedAt
        const sec = (end - from) / 1000
        return sec >= 0.5 ? tokens.n / sec : undefined
    })

    const facts = $derived.by(() => {
        const out: { text: string, strong?: boolean }[] = []
        if (tokens) out.push({ text: t.genTokens((tokens.est ? '~' : '') + formatCount(tokens.n)), strong: true })
        if (typeof rec.words === 'number' && rec.words > 0) out.push({ text: t.genWords(formatCount(rec.words)), strong: !tokens })
        else if (!tokens && rec.receivedChars > 0) out.push({ text: t.genReceived(formatCount(rec.receivedChars)), strong: true })
        // Whole-at-the-end provider: no text yet, but data is arriving.
        if (!finished && !tokens && rec.receivedChars === 0 && (rec.receivedBytes ?? 0) > 0) out.push({ text: t.genBytes(formatBytes(rec.receivedBytes!)), strong: true })
        if (typeof rate === 'number' && rate > 0) out.push({ text: t.genRate(formatRate(rate), t.genTokenUnit) })
        if (finished && typeof rec.costUsd === 'number') out.push({ text: t.genCost(formatCost(rec.costUsd)) })
        if (detailed) {
            if (rec.receivedChars > 0 && tokens) out.push({ text: t.genReceived(formatCount(rec.receivedChars)) })
            if (typeof rec.inputTokens === 'number') out.push({ text: t.genTokensIn((rec.inputEstimated ? '~' : '') + formatCount(rec.inputTokens)) })
            if (typeof rec.thinkingTokens === 'number' && rec.thinkingTokens > 0) out.push({ text: `${t.genThinking} ${formatCount(rec.thinkingTokens)}` })
        }
        return out
    })

    async function open() {
        if (!rec.chaId) return
        await openNotificationTarget({ type: 'chat', chaId: rec.chaId, chatId: rec.chatId })
    }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="nt-card nt-gen-card" data-level={level} data-toast="generation" data-generation-phase={rec.phase}
    onpointerenter={() => holdGenerationCard(rec.id, true)} onpointerleave={() => holdGenerationCard(rec.id, false)}
    onfocusin={() => holdGenerationCard(rec.id, true)} onfocusout={() => holdGenerationCard(rec.id, false)}>
    <button type="button" class="nt-card-main" onclick={open} disabled={!rec.chaId} title={tooltip || (rec.chaId ? t.genOpenChat : undefined)}
        aria-live={finished ? 'polite' : 'off'}>
        <span class="nt-card-title">
            {#if !finished}<span class="nt-gen-pulse" aria-hidden="true"></span>{/if}
            <span class="nt-gen-model">{model || rec.charName}</span>
            <span class="nt-phase" data-phase={rec.phase}>{phaseLabel}</span>
            <span class="nt-time">{formatDuration(summary.durationMs)}</span>
        </span>
        {#if facts.length > 0}
            <span class="nt-card-meta">
                {#each facts as f, i (i)}<span class:nt-strong={f.strong}>{f.text}</span>{/each}
            </span>
        {/if}
        {#if rec.phase === 'silent'}
            <span class="nt-card-body">{t.genSilentHint}</span>
        {/if}
        {#if detailed && (rec.charName || rec.chatName)}
            <span class="nt-card-body">{[model ? rec.charName : '', rec.chatName].filter(Boolean).join(' · ')}</span>
        {/if}
        {#if rec.phase === 'failed' && rec.error}
            <span class="nt-card-error">{rec.error}</span>
        {/if}
    </button>
    {#if !finished}
        <button type="button" class="nt-icon-btn" data-gen-stop aria-label={t.genStop} title={t.genStop} onclick={() => stopGenerationFromCard(rec.id)}><SquareIcon size={14} /></button>
    {/if}
    <button type="button" class="nt-icon-btn" data-gen-dismiss aria-label={t.dismiss} title={t.dismiss} onclick={() => dismissGenerationCard(rec.id)}><XIcon size={16} /></button>
</div>
