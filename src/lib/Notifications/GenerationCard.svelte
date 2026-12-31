<script lang="ts">
    // Generation info card: live while a reply is made, then its summary.
    import { ChevronsDownUpIcon, GripVerticalIcon, SquareIcon, XIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { notificationState } from 'src/ts/notifications/center.svelte'
    import {
        displayModelName, formatBytes, formatCost, formatCount, formatDuration, formatRate, isFinished, summarizeGeneration,
        type GenerationRecord,
    } from 'src/ts/notifications/generationSummary'
    import { dismissGenerationCard, holdGenerationCard, stopGenerationFromCard } from 'src/ts/notifications/generationTracker.svelte'
    import { openNotificationTarget } from 'src/ts/notifications/navigate'
    import { focusHolds, pillText, pointerHolds } from 'src/ts/notifications/genCardPlacement'
    import { contextMenu } from 'src/lib/UI/ContextMenu/contextMenuAction'
    import { generationCardMenuEntries } from 'src/ts/contextMenus/entries'

    // collapsed / ontogglecollapse: the stack's fold (GenerationStack.svelte).
    let { rec, collapsed = false, ontogglecollapse }: { rec: GenerationRecord, collapsed?: boolean, ontogglecollapse?: () => void } = $props()
    const t = language.notifications

    const finished = $derived(isFinished(rec.phase))
    let now = $state(Date.now())
    $effect(() => {
        if (finished) return
        now = Date.now()
        const timer = setInterval(() => {
            if (document.visibilityState === 'hidden') return
            now = Date.now()
        }, 250)
        return () => clearInterval(timer)
    })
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
    const title = $derived(rec.activity ? [rec.charName, model].filter(Boolean).join(' · ') : model || rec.charName)
    const tooltip = $derived([rec.model ? t.genModelFull(rec.model) : '', rec.charName, rec.chatName].filter(Boolean).join('\n'))

    // Output tokens, secondary: only a count the provider / status channel (or,
    // after the end, the tokenizer) gave. No guess from the text length.
    const tokens = $derived.by(() => {
        if (typeof rec.outputTokens === 'number' && rec.outputTokens > 0) return { n: rec.outputTokens, est: !!rec.outputEstimated }
        return null
    })
    const words = $derived(typeof rec.words === 'number' ? rec.words : 0)
    const thinkingWords = $derived(typeof rec.thinkingWords === 'number' ? rec.thinkingWords : 0)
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
        const out: { text: string, strong?: boolean, kind?: string }[] = []
        // Main number: words of the answer (thinking words apart). While only
        // thinking arrives, the thinking words lead.
        const thinkingLeads = rec.phase === 'thinking' && words === 0
        if (thinkingLeads && thinkingWords > 0) out.push({ text: t.genThinkingWords(formatCount(thinkingWords)), strong: true, kind: 'thinking-words' })
        if (words > 0 || (rec.receivedChars > 0 && thinkingWords === 0 && rec.phase !== 'thinking')) {
            out.push({ text: t.genWords(formatCount(words)), strong: true, kind: 'words' })
        }
        if (!thinkingLeads && thinkingWords > 0) out.push({ text: t.genThinkingWords(formatCount(thinkingWords)), kind: 'thinking-words' })
        if (tokens) out.push({ text: t.genTokens((tokens.est ? '~' : '') + formatCount(tokens.n)), kind: 'tokens' })
        // No words to count (the response a plugin receives is not in a shape
        // we can read): only the measured bytes, no word guess.
        if (!finished && words === 0 && thinkingWords === 0 && rec.receivedChars === 0 && (rec.receivedBytes ?? 0) > 0) out.push({ text: t.genBytes(formatBytes(rec.receivedBytes!)), kind: 'bytes' })
        if (typeof rate === 'number' && rate > 0) out.push({ text: t.genRate(formatRate(rate), t.genTokenUnit) })
        if (finished && typeof rec.costUsd === 'number') out.push({ text: t.genCost(formatCost(rec.costUsd)) })
        if (detailed) {
            if (rec.receivedChars > 0 && tokens) out.push({ text: t.genReceived(formatCount(rec.receivedChars)) })
            if (typeof rec.inputTokens === 'number') out.push({ text: t.genTokensIn((rec.inputEstimated ? '~' : '') + formatCount(rec.inputTokens)) })
            if (typeof rec.thinkingTokens === 'number' && rec.thinkingTokens > 0) out.push({ text: `${t.genThinking} ${formatCount(rec.thinkingTokens)}` })
        }
        return out
    })

    // Folded: the main count (or the phase), and the end once it came.
    const pill = $derived(pillText({
        finished, phaseLabel, words, thinkingWords,
        wordsText: n => t.genWords(formatCount(n)), thinkingText: n => t.genThinkingWords(formatCount(n)),
    }))

    // Right-click: the card's own buttons as a menu.
    const cardMenu = () => generationCardMenuEntries({ finished, hasChat: !!rec.chaId, collapsed }, {
        open: () => { void open() },
        stop: () => stopGenerationFromCard(rec.id),
        toggleCollapse: () => ontogglecollapse?.(),
        dismiss: () => dismissGenerationCard(rec.id),
    })

    async function open() {
        if (!rec.chaId) return
        await openNotificationTarget({ type: 'chat', chaId: rec.chaId, chatId: rec.chatId })
    }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
{#if collapsed}
<div class="nt-gen-pill-wrap" use:contextMenu={{ items: cardMenu, label: language.contextMenu.generationMenu }} data-gen-draggable data-level={level} data-toast="generation" data-activity={rec.activity} data-generation-phase={rec.phase} data-collapsed="true"
    onpointerenter={(e) => { if (pointerHolds(e.pointerType)) holdGenerationCard(rec.id, true) }} onpointerleave={() => holdGenerationCard(rec.id, false)}
    onfocusin={(e) => { if (focusHolds(e.target)) holdGenerationCard(rec.id, true) }} onfocusout={() => holdGenerationCard(rec.id, false)}>
    <button type="button" class="nt-gen-pill" data-gen-pill aria-expanded="false" onclick={() => ontogglecollapse?.()}
        aria-label={`${t.genExpand}: ${[title, phaseLabel, pill === phaseLabel ? '' : pill].filter(Boolean).join(' · ')}`}
        title={[t.genExpand, tooltip].filter(Boolean).join('\n')} aria-live={finished ? 'polite' : 'off'}>
        <span class="nt-gen-dot" data-live={!finished} aria-hidden="true"></span>
        <span class="nt-gen-pill-text">{rec.activity ? rec.charName + ' · ' : ''}{pill}</span>
    </button>
</div>
{:else}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="nt-card nt-gen-card" use:contextMenu={{ items: cardMenu, label: language.contextMenu.generationMenu }} data-gen-draggable data-level={level} data-toast="generation" data-activity={rec.activity} data-generation-phase={rec.phase}
    onpointerenter={(e) => { if (pointerHolds(e.pointerType)) holdGenerationCard(rec.id, true) }} onpointerleave={() => holdGenerationCard(rec.id, false)}
    onfocusin={(e) => { if (focusHolds(e.target)) holdGenerationCard(rec.id, true) }} onfocusout={() => holdGenerationCard(rec.id, false)}>
    <button type="button" class="nt-gen-grip" data-drag-handle aria-label={`${t.genMoveHandle} — ${t.genMoveHint}`} title={t.genMoveHint}>
        <GripVerticalIcon size={14} />
    </button>
    <button type="button" class="nt-card-main" onclick={open} disabled={!rec.chaId} title={tooltip || (rec.chaId ? t.genOpenChat : undefined)}
        aria-live={finished ? 'polite' : 'off'}>
        <span class="nt-card-title">
            {#if !finished}<span class="nt-gen-pulse" aria-hidden="true"></span>{/if}
            <span class="nt-gen-model">{title}</span>
            <span class="nt-phase" data-phase={rec.phase}>{phaseLabel}</span>
            <span class="nt-time">{formatDuration(summary.durationMs)}</span>
        </span>
        {#if facts.length > 0}
            <span class="nt-card-meta">
                {#each facts as f, i (i)}<span class:nt-strong={f.strong} data-fact={f.kind}>{f.text}</span>{/each}
            </span>
        {/if}
        {#if rec.phase === 'silent'}
            <span class="nt-card-body">{t.genSilentHint}</span>
        {/if}
        {#if detailed && !rec.activity && (rec.charName || rec.chatName)}
            <span class="nt-card-body">{[model ? rec.charName : '', rec.chatName].filter(Boolean).join(' · ')}</span>
        {/if}
        {#if rec.phase === 'failed' && rec.error}
            <span class="nt-card-error">{rec.error}</span>
        {/if}
    </button>
    {#if !finished}
        <button type="button" class="nt-icon-btn" data-gen-stop data-no-drag aria-label={t.genStop} title={t.genStop} onclick={() => stopGenerationFromCard(rec.id)}><SquareIcon size={14} /></button>
    {/if}
    <button type="button" class="nt-icon-btn" data-gen-collapse data-no-drag aria-expanded="true" aria-label={t.genCollapse} title={t.genCollapse} onclick={() => ontogglecollapse?.()}><ChevronsDownUpIcon size={15} /></button>
    <button type="button" class="nt-icon-btn" data-gen-dismiss data-no-drag aria-label={t.dismiss} title={t.dismiss} onclick={() => dismissGenerationCard(rec.id)}><XIcon size={16} /></button>
</div>
{/if}
