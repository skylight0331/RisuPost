<script lang="ts">
    import { RefreshCwIcon, XIcon, CheckCircle2Icon, AlertCircleIcon, GitMergeIcon, ExternalLinkIcon, LoaderCircleIcon } from '@lucide/svelte'
    import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import { requestImmediateSave } from 'src/ts/globalApi.svelte'
    import { notifySuccess, notifyWarning } from 'src/ts/alert'
    import { realmUpdateInboxState, closeRealmUpdateInbox } from 'src/ts/realm/realmUpdateInbox.svelte'
    import {
        applySelectiveRealmMerge,
        checkInstalledRealmUpdates,
        type RealmMergeSection,
        type RealmUpdateCheckResult,
    } from 'src/ts/realm/realmUpdateChecker'

    const isKo = $derived(DBState.db.language === 'ko')
    const installedRealmBots = $derived(
        (DBState.db.characters ?? []).filter(c => c && !c.trashTime && c.realmId && c.realmId.trim()),
    )

    let checking = $state(false)
    let progress = $state({ done: 0, total: 0 })
    let results = $state<RealmUpdateCheckResult[]>([])
    let selections = $state<Record<string, Record<RealmMergeSection, boolean>>>({})
    let expandedId = $state<string | null>(null)
    let abortCtrl: AbortController | null = null

    const sectionMeta: { key: RealmMergeSection; ko: string; en: string }[] = [
        { key: 'desc', ko: '설명 · 노트', en: 'Description' },
        { key: 'greetings', ko: '첫 메시지 · 대체 퍼메', en: 'Greetings' },
        { key: 'lorebook', ko: '로어북', en: 'Lorebook' },
        { key: 'regex', ko: '정규식', en: 'Regex' },
        { key: 'assets', ko: '에셋 변경 감지', en: 'Assets (info)' },
    ]

    function close() {
        abortCtrl?.abort()
        abortCtrl = null
        checking = false
        closeRealmUpdateInbox()
    }

    async function runCheck() {
        if (checking) return
        abortCtrl?.abort()
        abortCtrl = new AbortController()
        checking = true
        results = []
        progress = { done: 0, total: installedRealmBots.length }
        try {
            const checked = await checkInstalledRealmUpdates(
                DBState.db.characters ?? [],
                (done, total) => { progress = { done, total } },
                abortCtrl.signal,
            )
            results = checked
            const nextSel: Record<string, Record<RealmMergeSection, boolean>> = {}
            for (const r of checked) {
                nextSel[r.chaId] = {
                    desc: r.sections.desc.changed,
                    greetings: r.sections.greetings.changed,
                    lorebook: r.sections.lorebook.changed,
                    regex: r.sections.regex.changed,
                    assets: false,
                }
            }
            selections = nextSel
        } finally {
            checking = false
        }
    }

    function mergeBot(res: RealmUpdateCheckResult) {
        const chara = DBState.db.characters?.[res.charIndex]
        if (!chara || chara.chaId !== res.chaId || !res.remoteCard) return
        const sel = selections[res.chaId]
        if (!sel) return
        const applied = applySelectiveRealmMerge(chara, res.remoteCard, sel)
        if (applied.length === 0) {
            notifyWarning(isKo ? '병합할 텍스트/로어북/정규식 항목을 하나 이상 선택해 주세요.' : 'Select at least one mergeable section.')
            return
        }
        void requestImmediateSave()
        $ReloadGUIPointer += 1
        // Mark merged sections as up-to-date in UI
        for (const key of applied) {
            res.sections[key].changed = false
        }
        const stillAny = (['desc', 'greetings', 'lorebook', 'regex', 'assets'] as RealmMergeSection[]).some(k => res.sections[k].changed)
        res.status = stillAny ? 'updated' : 'up-to-date'
        results = [...results]
        notifySuccess(isKo ? `${chara.name}: 선택한 ${applied.length}개 섹션을 기존 채팅 유지한 채 병합했습니다.` : `${chara.name}: merged ${applied.length} section(s) while preserving chats.`)
    }
</script>

<svelte:window onkeydown={(e) => { if (devDebugMode.enabled && realmUpdateInboxState.open && e.key === 'Escape') { e.preventDefault(); close() } }} />

{#if devDebugMode.enabled && realmUpdateInboxState.open}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
        onkeydown={(e) => { if (e.key === 'Escape') close() }}
        onclick={(e) => { if (e.target === e.currentTarget) close() }}
    >
        <div class="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-darkborderc bg-bgcolor text-textcolor shadow-2xl overflow-hidden" role="dialog" aria-modal="true" aria-label={isKo ? 'RisuRealm 봇 업데이트 인박스' : 'RisuRealm Bot Update Inbox'}>
            <div class="flex items-center justify-between gap-2 px-4 py-3 border-b border-darkborderc bg-darkbg/60">
                <div class="flex items-center gap-2 min-w-0">
                    <GitMergeIcon size={17} class="text-primary shrink-0" />
                    <div class="min-w-0">
                        <h3 class="text-sm font-semibold truncate">
                            {isKo ? 'RisuRealm 봇 업데이트 인박스 · 선택 병합기' : 'RisuRealm Update Inbox & Selective Merger'}
                        </h3>
                        <p class="text-[11px] text-textcolor2">
                            {isKo ? `설치된 RisuRealm 연동 봇 ${installedRealmBots.length}개 · 대화 내역은 유지하고 원하는 영역만 병합합니다.` : `${installedRealmBots.length} RisuRealm bot(s) installed · merge selected sections while keeping all chats.`}
                        </p>
                    </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        disabled={checking || installedRealmBots.length === 0}
                        onclick={runCheck}
                        class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                        {#if checking}
                            <LoaderCircleIcon size={13} class="animate-spin" />
                            <span>{progress.done}/{progress.total}</span>
                        {:else}
                            <RefreshCwIcon size={13} />
                            <span>{isKo ? '업데이트 확인' : 'Check Updates'}</span>
                        {/if}
                    </button>
                    <button type="button" class="p-1.5 rounded-lg text-textcolor2 hover:text-textcolor hover:bg-darkbg cursor-pointer" onclick={close}>
                        <XIcon size={18} />
                    </button>
                </div>
            </div>

            <div class="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5 text-xs">
                {#if installedRealmBots.length === 0}
                    <div class="text-center text-textcolor2 py-12">
                        {isKo ? 'RisuRealm에서 가져온 캐릭터(realmId 보유)가 아직 없습니다.' : 'No installed characters with a RisuRealm ID were found.'}
                    </div>
                {:else if results.length === 0 && !checking}
                    <div class="text-center text-textcolor2 py-10 flex flex-col items-center gap-2">
                        <p>{isKo ? `총 ${installedRealmBots.length}개의 RisuRealm 봇이 감지되었습니다.` : `Detected ${installedRealmBots.length} RisuRealm bot(s).`}</p>
                        <p class="text-[11px]">{isKo ? '오른쪽 위의 [업데이트 확인]을 눌러 최신 버전과 차이점을 비교해 보세요.' : 'Click "Check Updates" above to compare against the latest RisuRealm versions.'}</p>
                    </div>
                {:else}
                    {#each results as res (res.chaId)}
                        {@const expanded = expandedId === res.chaId}
                        {@const sel = selections[res.chaId]}
                        <div class="rounded-xl border p-3 flex flex-col gap-2 {res.status === 'updated' ? 'border-primary/60 bg-primary/5' : 'border-darkborderc bg-darkbg/40'}">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex items-center gap-2 min-w-0">
                                    {#if res.status === 'updated'}
                                        <span class="px-2 py-0.5 rounded-full bg-primary text-white text-[10px] font-semibold shrink-0">{isKo ? '업데이트 있음' : 'Updated'}</span>
                                    {:else if res.status === 'up-to-date'}
                                        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] shrink-0"><CheckCircle2Icon size={11} />{isKo ? '최신' : 'Up to date'}</span>
                                    {:else}
                                        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 text-[10px] shrink-0"><AlertCircleIcon size={11} />{res.error || 'Error'}</span>
                                    {/if}
                                    <span class="font-semibold truncate">{res.charName}</span>
                                    <a
                                        href={`https://realm.risuai.net/character/${encodeURIComponent(res.realmId)}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        class="text-textcolor2 hover:text-primary shrink-0"
                                        title="RisuRealm"
                                    >
                                        <ExternalLinkIcon size={13} />
                                    </a>
                                </div>
                                {#if res.status === 'updated'}
                                    <button
                                        type="button"
                                        class="text-[11px] text-primary hover:underline cursor-pointer"
                                        onclick={() => { expandedId = expanded ? null : res.chaId }}
                                    >
                                        {expanded ? (isKo ? '접기' : 'Hide diff') : (isKo ? '선택 병합 열기' : 'Select & Merge')}
                                    </button>
                                {/if}
                            </div>

                            {#if res.status !== 'error'}
                                <div class="flex flex-wrap gap-1.5">
                                    {#each sectionMeta as s (s.key)}
                                        {@const info = res.sections[s.key]}
                                        <span class="px-2 py-0.5 rounded-md border text-[10px] {info.changed ? 'border-primary/60 bg-primary/15 text-primary font-semibold' : 'border-darkborderc/60 text-textcolor2'}">
                                            {isKo ? s.ko : s.en}: {info.localSummary} → {info.remoteSummary}
                                        </span>
                                    {/each}
                                </div>
                            {/if}

                            {#if res.status === 'updated' && expanded && sel}
                                <div class="mt-1 pt-2 border-t border-darkborderc/60 flex flex-col gap-2">
                                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                        {#each sectionMeta.filter(s => s.key !== 'assets') as s (s.key)}
                                            <label class="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-darkborderc bg-bgcolor/70 cursor-pointer">
                                                <input type="checkbox" bind:checked={sel[s.key]} />
                                                <span class="truncate">{isKo ? s.ko : s.en}</span>
                                            </label>
                                        {/each}
                                    </div>
                                    {#if res.sections.assets.changed}
                                        <p class="text-[11px] text-amber-400">
                                            {isKo ? '※ 이미지·오디오 바이너리 에셋 개수 변화가 감지되었습니다. 텍스트 항목을 병합한 뒤, 에셋 교체가 필요하면 RisuRealm 링크에서 최신 CharX를 내려받으세요.' : 'Note: Binary asset count changed. Text/lore/regex merge preserves chats directly; download CharX from RisuRealm if you also need new binary assets.'}
                                        </p>
                                    {/if}
                                    <div class="flex justify-end">
                                        <button
                                            type="button"
                                            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
                                            onclick={() => mergeBot(res)}
                                        >
                                            <GitMergeIcon size={13} />
                                            <span>{isKo ? '선택 항목 병합 (대화 유지)' : 'Merge Selected (Keep Chats)'}</span>
                                        </button>
                                    </div>
                                </div>
                            {/if}
                        </div>
                    {/each}
                {/if}
            </div>
        </div>
    </div>
{/if}
