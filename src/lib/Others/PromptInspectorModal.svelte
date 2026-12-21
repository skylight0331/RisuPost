<script lang="ts">
    import { XIcon, PlayIcon, LoaderCircleIcon, CopyIcon, CheckIcon, BookOpenIcon, LayersIcon, FileCode2Icon, MessageSquareTextIcon } from '@lucide/svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import {
        closePromptInspector,
        promptInspectorState,
        runPromptDryRun,
        summarizeRegexChange,
    } from 'src/ts/debug/promptInspector.svelte'

    type Tab = 'tokens' | 'lorebook' | 'regex' | 'prompt'
    let tab = $state<Tab>('tokens')
    let loreFilter = $state<'all' | 'included' | 'evicted'>('all')
    let promptQuery = $state('')
    let copied = $state(false)

    const isKo = $derived(DBState.db.language === 'ko')
    const trace = $derived(promptInspectorState.lastTrace)
    const hasActiveChat = $derived($selectedCharID >= 0 && !!DBState.db.characters[$selectedCharID])

    const filteredLorebooks = $derived.by(() => {
        if (!trace) return []
        if (loreFilter === 'all') return trace.lorebooks
        return trace.lorebooks.filter(l => l.status === loreFilter)
    })

    const filteredMessages = $derived.by(() => {
        if (!trace) return []
        const q = promptQuery.trim().toLowerCase()
        if (!q) return trace.messages
        return trace.messages.filter(m =>
            m.content.toLowerCase().includes(q)
            || m.role.toLowerCase().includes(q)
            || (m.memo ?? '').toLowerCase().includes(q),
        )
    })

    const totalSectionTokens = $derived(
        (trace?.sections ?? []).reduce((acc, s) => acc + s.tokens, 0) || 1,
    )

    function copyFullPrompt() {
        if (!trace) return
        const text = trace.messages
            .map(m => `[${m.index + 1}] <${m.role}${m.cachePoint ? ' CACHE_POINT' : ''}>\n${m.content}`)
            .join('\n\n---\n\n')
        void navigator.clipboard?.writeText(text).then(() => {
            copied = true
            setTimeout(() => { copied = false }, 1800)
        })
    }

    function layerLabel(layer: 'character' | 'chat' | 'module'): string {
        if (!isKo) return layer
        return layer === 'character' ? '캐릭터' : layer === 'chat' ? '채팅' : '모듈'
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
    class="fixed inset-0 z-[180] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
    onclick={(e) => { if (e.target === e.currentTarget) closePromptInspector() }}
>
    <div class="w-full max-w-4xl max-h-[88vh] bg-bgcolor text-textcolor border border-darkborderc rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <!-- Header -->
        <div class="flex items-center justify-between gap-3 px-4 py-3 border-b border-darkborderc bg-darkbg/40">
            <div class="min-w-0">
                <h2 class="text-base font-semibold truncate">
                    {isKo ? '프롬프트 · 로어북 · 정규식 디버거' : 'Prompt · Lorebook · Regex Inspector'}
                </h2>
                {#if trace}
                    <p class="text-xs text-textcolor2 truncate">
                        {trace.charName || '—'} · {trace.model || '—'} · {trace.totalInputTokens.toLocaleString()} / {trace.maxContext.toLocaleString()} tok
                        ({trace.isDryRun ? (isKo ? '드라이런' : 'Dry-Run') : (isKo ? '실제 전송' : 'Live')}, {new Date(trace.timestamp).toLocaleTimeString()})
                    </p>
                {/if}
            </div>
            <div class="flex items-center gap-2 shrink-0">
                <button
                    class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-medium hover:bg-primary/90 disabled:opacity-50"
                    disabled={!hasActiveChat || promptInspectorState.dryRunBusy}
                    onclick={() => void runPromptDryRun()}
                >
                    {#if promptInspectorState.dryRunBusy}
                        <LoaderCircleIcon size={14} class="animate-spin" />
                        <span>{isKo ? '검사 중…' : 'Running…'}</span>
                    {:else}
                        <PlayIcon size={14} />
                        <span>{isKo ? '드라이런 검사' : 'Dry-Run Inspect'}</span>
                    {/if}
                </button>
                <button
                    class="p-1.5 rounded-lg text-textcolor2 hover:text-textcolor hover:bg-darkbg"
                    aria-label="Close"
                    onclick={closePromptInspector}
                >
                    <XIcon size={18} />
                </button>
            </div>
        </div>

        <!-- Tabs -->
        <div class="flex items-center gap-1 px-4 py-2 border-b border-darkborderc/60 bg-darkbg/20 overflow-x-auto text-xs">
            <button
                class="flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors {tab === 'tokens' ? 'bg-primary text-white' : 'text-textcolor2 hover:text-textcolor hover:bg-darkbg'}"
                onclick={() => tab = 'tokens'}
            >
                <LayersIcon size={14} />{isKo ? '토큰 분포' : 'Tokens'}
            </button>
            <button
                class="flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors {tab === 'lorebook' ? 'bg-primary text-white' : 'text-textcolor2 hover:text-textcolor hover:bg-darkbg'}"
                onclick={() => tab = 'lorebook'}
            >
                <BookOpenIcon size={14} />{isKo ? '로어북' : 'Lorebooks'}
                {#if trace?.lorebookBudget}
                    <span class="px-1.5 py-0.2 rounded-full bg-black/20 text-[10px]">
                        {trace.lorebookBudget.includedCount}/{trace.lorebookBudget.totalMatched}
                    </span>
                {/if}
            </button>
            <button
                class="flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors {tab === 'regex' ? 'bg-primary text-white' : 'text-textcolor2 hover:text-textcolor hover:bg-darkbg'}"
                onclick={() => tab = 'regex'}
            >
                <FileCode2Icon size={14} />{isKo ? '정규식 Diff' : 'Regex Diff'}
                {#if trace && trace.regexDiffs.length > 0}
                    <span class="px-1.5 py-0.2 rounded-full bg-black/20 text-[10px]">{trace.regexDiffs.length}</span>
                {/if}
            </button>
            <button
                class="flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors {tab === 'prompt' ? 'bg-primary text-white' : 'text-textcolor2 hover:text-textcolor hover:bg-darkbg'}"
                onclick={() => tab = 'prompt'}
            >
                <MessageSquareTextIcon size={14} />{isKo ? '최종 프롬프트' : 'Final Prompt'}
                {#if trace}
                    <span class="px-1.5 py-0.2 rounded-full bg-black/20 text-[10px]">{trace.messages.length}</span>
                {/if}
            </button>
        </div>

        <!-- Body -->
        <div class="flex-1 overflow-y-auto p-4">
            {#if promptInspectorState.dryRunError}
                <div class="mb-3 p-3 rounded-lg border border-red-500/60 bg-red-500/10 text-xs text-red-300">
                    {promptInspectorState.dryRunError}
                </div>
            {/if}

            {#if !trace}
                <div class="py-16 text-center flex flex-col items-center gap-3 text-textcolor2">
                    <p class="text-sm">
                        {isKo
                            ? '아직 수집된 프롬프트 기록이 없습니다. 상단의 [드라이런 검사] 버튼을 누르면 API 비용 없이 현재 채팅의 로어북·정규식·토큰 구성을 즉시 분석합니다.'
                            : 'No prompt trace yet. Click [Dry-Run Inspect] above to inspect lorebooks, regex diffs, and tokens without making an API call.'}
                    </p>
                </div>
            {:else if tab === 'tokens'}
                {@const pct = trace.maxContext > 0 ? Math.min(100, (trace.totalInputTokens / trace.maxContext) * 100) : 0}
                <div class="mb-4 p-3 rounded-lg border border-darkborderc bg-darkbg/30">
                    <div class="flex items-center justify-between text-xs mb-1.5">
                        <span class="font-medium">{isKo ? '컨텍스트 사용률' : 'Context Usage'}</span>
                        <span class="tabular-nums">{trace.totalInputTokens.toLocaleString()} / {trace.maxContext.toLocaleString()} ({pct.toFixed(1)}%)</span>
                    </div>
                    <div class="w-full h-3 rounded-full bg-darkbg overflow-hidden flex">
                        {#each trace.sections as sec (sec.key)}
                            <div
                                style:width="{(sec.tokens / totalSectionTokens) * 100}%"
                                style:background={sec.color}
                                title="{isKo ? sec.labelKo : sec.labelEn}: {sec.tokens.toLocaleString()} tok"
                            ></div>
                        {/each}
                    </div>
                </div>

                <div class="border border-darkborderc rounded-lg overflow-hidden">
                    <table class="w-full text-xs">
                        <thead class="bg-darkbg/40 text-textcolor2">
                            <tr class="border-b border-darkborderc/60">
                                <th class="text-left px-3 py-2 font-medium">{isKo ? '섹션' : 'Section'}</th>
                                <th class="text-right px-3 py-2 font-medium">{isKo ? '블록 수' : 'Blocks'}</th>
                                <th class="text-right px-3 py-2 font-medium">{isKo ? '글자 수' : 'Chars'}</th>
                                <th class="text-right px-3 py-2 font-medium">{isKo ? '토큰' : 'Tokens'}</th>
                                <th class="text-right px-3 py-2 font-medium">{isKo ? '비중' : 'Share'}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {#each trace.sections as sec (sec.key)}
                                <tr class="border-b border-darkborderc/30 last:border-0">
                                    <td class="px-3 py-2 flex items-center gap-2">
                                        <span class="w-2.5 h-2.5 rounded-full shrink-0" style:background={sec.color}></span>
                                        <span>{isKo ? sec.labelKo : sec.labelEn}</span>
                                    </td>
                                    <td class="px-3 py-2 text-right tabular-nums text-textcolor2">{sec.messageCount}</td>
                                    <td class="px-3 py-2 text-right tabular-nums text-textcolor2">{sec.chars.toLocaleString()}</td>
                                    <td class="px-3 py-2 text-right tabular-nums font-medium">{sec.tokens.toLocaleString()}</td>
                                    <td class="px-3 py-2 text-right tabular-nums text-textcolor2">{((sec.tokens / totalSectionTokens) * 100).toFixed(1)}%</td>
                                </tr>
                            {/each}
                        </tbody>
                    </table>
                </div>
            {:else if tab === 'lorebook'}
                {#if trace.lorebookBudget}
                    {@const b = trace.lorebookBudget}
                    <div class="mb-3 p-3 rounded-lg border border-darkborderc bg-darkbg/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                            <span class="font-medium">{isKo ? '로어북 토큰 예산' : 'Lorebook Budget'}:</span>
                            <span class="ml-1 tabular-nums">{b.used.toLocaleString()} / {b.limit.toLocaleString()} tok</span>
                            <span class="ml-2 text-emerald-400">{isKo ? `포함 ${b.includedCount}개` : `${b.includedCount} included`}</span>
                            {#if b.evictedCount > 0}
                                <span class="ml-2 text-amber-400">{isKo ? `예산 초과 제외 ${b.evictedCount}개` : `${b.evictedCount} evicted`}</span>
                            {/if}
                        </div>
                        <div class="flex gap-1">
                            <button class="px-2 py-1 rounded border border-darkborderc {loreFilter === 'all' ? 'bg-primary text-white border-primary' : ''}" onclick={() => loreFilter = 'all'}>{isKo ? '전체' : 'All'}</button>
                            <button class="px-2 py-1 rounded border border-darkborderc {loreFilter === 'included' ? 'bg-primary text-white border-primary' : ''}" onclick={() => loreFilter = 'included'}>{isKo ? '포함됨' : 'Included'}</button>
                            <button class="px-2 py-1 rounded border border-darkborderc {loreFilter === 'evicted' ? 'bg-primary text-white border-primary' : ''}" onclick={() => loreFilter = 'evicted'}>{isKo ? '제외됨' : 'Evicted'}</button>
                        </div>
                    </div>
                {/if}
                {#if filteredLorebooks.length === 0}
                    <div class="py-10 text-center text-xs text-textcolor2">
                        {isKo ? '조건에 해당하는 활성 로어북 항목이 없습니다.' : 'No lorebook entries match this filter.'}
                    </div>
                {:else}
                    <div class="flex flex-col gap-2">
                        {#each filteredLorebooks as item, idx (idx)}
                            <details class="rounded-lg border {item.status === 'evicted' ? 'border-amber-500/50 bg-amber-500/5' : 'border-darkborderc bg-darkbg/30'} p-3 text-xs">
                                <summary class="cursor-pointer flex flex-wrap items-center gap-2 select-none">
                                    <span class="px-1.5 py-0.5 rounded text-[10px] font-medium {item.status === 'included' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}">
                                        {item.status === 'included' ? (isKo ? '포함' : 'IN') : (isKo ? '예산 초과' : 'EVICTED')}
                                    </span>
                                    <span class="px-1.5 py-0.5 rounded bg-darkbg border border-darkborderc text-[10px] text-textcolor2">
                                        {layerLabel(item.layer)}
                                    </span>
                                    <span class="font-semibold text-textcolor">{item.source}</span>
                                    {#if item.alwaysActive}
                                        <span class="text-[10px] text-sky-400">{isKo ? '항상 활성' : 'Always'}</span>
                                    {/if}
                                    {#if item.matchedKeys.length > 0}
                                        <span class="text-textcolor2">
                                            {isKo ? '키워드:' : 'Keys:'} <code class="text-primary">{item.matchedKeys.join(', ')}</code>
                                        </span>
                                    {/if}
                                    <span class="ml-auto tabular-nums text-textcolor2">
                                        {item.tokens} tok · P:{item.priority} · O:{item.order}
                                    </span>
                                </summary>
                                <div class="mt-2 pt-2 border-t border-darkborderc/40 space-y-1.5">
                                    {#if item.matchedFrom.length > 0}
                                        <div class="text-[11px] text-textcolor2">
                                            {isKo ? '트리거 위치' : 'Matched in'}: {item.matchedFrom.join(', ')}
                                        </div>
                                    {/if}
                                    <pre class="whitespace-pre-wrap break-words font-mono text-[11px] text-textcolor/90 bg-darkbg/60 p-2 rounded max-h-48 overflow-y-auto">{item.contentPreview}</pre>
                                </div>
                            </details>
                        {/each}
                    </div>
                {/if}
            {:else if tab === 'regex'}
                {#if trace.regexDiffs.length === 0}
                    <div class="py-10 text-center text-xs text-textcolor2">
                        {isKo
                            ? '텍스트를 변경한 정규식 규칙이 없었습니다. (정규식 Diff는 드라이런 검사 또는 디버거를 연 상태에서 전송할 때 기록됩니다.)'
                            : 'No regex scripts modified text in this trace. Run Dry-Run Inspect or keep the inspector open while sending.'}
                    </div>
                {:else}
                    <div class="flex flex-col gap-2">
                        {#each trace.regexDiffs as diff, i (i)}
                            {@const summary = summarizeRegexChange(diff.before, diff.after)}
                            <details class="rounded-lg border border-darkborderc bg-darkbg/30 p-3 text-xs" open={i < 5}>
                                <summary class="cursor-pointer flex flex-wrap items-center gap-2 select-none">
                                    <span class="px-1.5 py-0.5 rounded bg-primary/20 text-primary text-[10px] font-mono">{diff.mode}</span>
                                    <span class="font-semibold">{diff.comment}</span>
                                    <code class="text-[11px] text-textcolor2 truncate max-w-xs">/{diff.pattern}/</code>
                                    <span class="ml-auto text-[11px] tabular-nums text-textcolor2">
                                        {summary.charDelta >= 0 ? `+${summary.charDelta}` : summary.charDelta} chars
                                    </span>
                                </summary>
                                <div class="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-darkborderc/40">
                                    <div>
                                        <div class="text-[10px] text-red-400 mb-1">Before</div>
                                        <pre class="whitespace-pre-wrap break-words font-mono text-[11px] bg-red-500/10 border border-red-500/20 p-2 rounded max-h-44 overflow-y-auto">{diff.before}</pre>
                                    </div>
                                    <div>
                                        <div class="text-[10px] text-emerald-400 mb-1">After</div>
                                        <pre class="whitespace-pre-wrap break-words font-mono text-[11px] bg-emerald-500/10 border border-emerald-500/20 p-2 rounded max-h-44 overflow-y-auto">{diff.after}</pre>
                                    </div>
                                </div>
                            </details>
                        {/each}
                    </div>
                {/if}
            {:else}
                <div class="flex items-center gap-2 mb-3">
                    <input
                        type="search"
                        bind:value={promptQuery}
                        placeholder={isKo ? '최종 프롬프트 내용 검색…' : 'Filter prompt messages…'}
                        class="flex-1 px-3 py-1.5 rounded-lg border border-darkborderc bg-darkbg text-xs text-textcolor"
                    />
                    <button
                        class="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-darkborderc text-xs hover:bg-darkbg"
                        onclick={copyFullPrompt}
                    >
                        {#if copied}<CheckIcon size={14} class="text-emerald-400" />{:else}<CopyIcon size={14} />{/if}
                        <span>{copied ? (isKo ? '복사됨' : 'Copied') : (isKo ? '전체 복사' : 'Copy all')}</span>
                    </button>
                </div>
                <div class="flex flex-col gap-2">
                    {#each filteredMessages as msg (msg.index)}
                        <details class="rounded-lg border border-darkborderc bg-darkbg/30 p-3 text-xs" open={filteredMessages.length <= 12}>
                            <summary class="cursor-pointer flex items-center gap-2 select-none">
                                <span class="text-textcolor2 tabular-nums">#{msg.index + 1}</span>
                                <span class="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase {msg.role === 'system' ? 'bg-indigo-500/20 text-indigo-300' : msg.role === 'user' ? 'bg-sky-500/20 text-sky-300' : 'bg-emerald-500/20 text-emerald-300'}">
                                    {msg.role}
                                </span>
                                {#if msg.memo}
                                    <span class="text-[10px] text-textcolor2">({msg.memo})</span>
                                {/if}
                                {#if msg.cachePoint}
                                    <span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-medium">CACHE POINT</span>
                                {/if}
                                <span class="ml-auto tabular-nums text-textcolor2">{msg.tokens.toLocaleString()} tok · {msg.chars.toLocaleString()} ch</span>
                            </summary>
                            <pre class="mt-2 pt-2 border-t border-darkborderc/40 whitespace-pre-wrap break-words font-mono text-[11px] text-textcolor/90 max-h-72 overflow-y-auto">{msg.content}</pre>
                        </details>
                    {/each}
                </div>
            {/if}
        </div>
    </div>
</div>
