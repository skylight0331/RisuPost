<script lang="ts">
    import { HistoryIcon, SaveIcon, RotateCcwIcon, Trash2Icon, XIcon, ChevronDownIcon, ChevronRightIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import { notifySuccess, notifyWarning } from 'src/ts/alert'
    import {
        computeObjectDiffSummary,
        deleteSnapshot,
        listSnapshots,
        saveSnapshot,
        type LocalSnapshot,
        type SnapshotKind,
    } from 'src/ts/localSnapshots'

    interface Props {
        open: boolean
        scopeKey: string
        kind: SnapshotKind
        title: string
        getCurrentData: () => unknown
        onRestore: (data: unknown) => void
    }

    let { open = $bindable(false), scopeKey, kind, title, getCurrentData, onRestore }: Props = $props()

    const isKo = $derived(DBState.db.language === 'ko')
    let labelInput = $state('')
    let revision = $state(0)
    let expandedId = $state<string | null>(null)

    const snapshots = $derived.by(() => {
        void revision
        if (!open || !devDebugMode.enabled) return [] as LocalSnapshot[]
        return listSnapshots(scopeKey)
    })

    function handleSave() {
        const cur = getCurrentData()
        const saved = saveSnapshot(scopeKey, kind, cur, labelInput.trim() || (isKo ? '수동 스냅샷' : 'Manual snapshot'))
        if (!saved) {
            notifyWarning(isKo ? '스냅샷 저장 공간이 부족합니다.' : 'Could not save snapshot (storage full).')
            return
        }
        labelInput = ''
        revision++
        notifySuccess(isKo ? '로컬 스냅샷을 저장했습니다.' : 'Local snapshot saved.')
    }

    function handleRestore(snap: LocalSnapshot) {
        // Save automatic pre-rollback snapshot so rollback is always reversible
        saveSnapshot(scopeKey, kind, getCurrentData(), isKo ? '복원 전 자동 백업' : 'Auto-backup before restore')
        onRestore(JSON.parse(JSON.stringify(snap.data)))
        revision++
        notifySuccess(isKo ? `"${snap.label}" 스냅샷으로 복원했습니다.` : `Restored snapshot "${snap.label}".`)
    }

    function handleDelete(id: string) {
        deleteSnapshot(scopeKey, id)
        if (expandedId === id) expandedId = null
        revision++
    }
</script>

<svelte:window onkeydown={(e) => { if (devDebugMode.enabled && open && e.key === 'Escape') { e.preventDefault(); open = false } }} />

{#if devDebugMode.enabled && open}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="fixed inset-0 z-[125] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
        onkeydown={(e) => { if (e.key === 'Escape') open = false }}
        onclick={(e) => { if (e.target === e.currentTarget) open = false }}
    >
        <div class="w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl border border-darkborderc bg-bgcolor text-textcolor shadow-2xl overflow-hidden text-xs" role="dialog" aria-modal="true" aria-label={title}>
            <div class="flex items-center justify-between gap-2 px-4 py-3 border-b border-darkborderc bg-darkbg/60">
                <div class="flex items-center gap-2 min-w-0">
                    <HistoryIcon size={16} class="text-primary shrink-0" />
                    <h3 class="text-sm font-semibold truncate">{title}</h3>
                </div>
                <button type="button" class="p-1.5 rounded-lg text-textcolor2 hover:text-textcolor hover:bg-darkbg cursor-pointer" onclick={() => { open = false }}>
                    <XIcon size={17} />
                </button>
            </div>

            <div class="p-3 border-b border-darkborderc/60 bg-darkbg/30 flex items-center gap-2">
                <input
                    type="text"
                    bind:value={labelInput}
                    placeholder={isKo ? '스냅샷 메모 (예: 로어북 정리 전)…' : 'Snapshot label (e.g. before refactor)…'}
                    class="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-darkborderc bg-bgcolor outline-hidden focus:border-primary"
                    onkeydown={(e) => { if (e.key === 'Enter') handleSave() }}
                />
                <button
                    type="button"
                    class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white font-semibold hover:opacity-90 shrink-0 cursor-pointer"
                    onclick={handleSave}
                >
                    <SaveIcon size={13} />
                    <span>{isKo ? '스냅샷 저장' : 'Save Snapshot'}</span>
                </button>
            </div>

            <div class="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
                {#each snapshots as snap (snap.id)}
                    {@const expanded = expandedId === snap.id}
                    {@const diffs = expanded ? computeObjectDiffSummary(snap.data, getCurrentData()) : []}
                    <div class="rounded-xl border border-darkborderc bg-darkbg/40 p-2.5 flex flex-col gap-2">
                        <div class="flex items-center justify-between gap-2">
                            <button
                                type="button"
                                class="flex items-center gap-1.5 min-w-0 text-left cursor-pointer"
                                onclick={() => { expandedId = expanded ? null : snap.id }}
                            >
                                {#if expanded}<ChevronDownIcon size={14} class="shrink-0 text-textcolor2" />{:else}<ChevronRightIcon size={14} class="shrink-0 text-textcolor2" />{/if}
                                <span class="font-semibold truncate">{snap.label}</span>
                                <span class="text-[11px] text-textcolor2 shrink-0">{new Date(snap.createdAt).toLocaleString()}</span>
                            </button>
                            <div class="flex items-center gap-1 shrink-0">
                                <button
                                    type="button"
                                    class="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-primary/15 text-primary hover:bg-primary hover:text-white transition-colors cursor-pointer"
                                    onclick={() => handleRestore(snap)}
                                >
                                    <RotateCcwIcon size={12} />
                                    <span>{isKo ? '복원' : 'Restore'}</span>
                                </button>
                                <button
                                    type="button"
                                    class="p-1 rounded-md text-textcolor2 hover:text-red-400 cursor-pointer"
                                    onclick={() => handleDelete(snap.id)}
                                    aria-label="Delete snapshot"
                                >
                                    <Trash2Icon size={13} />
                                </button>
                            </div>
                        </div>

                        {#if expanded}
                            <div class="rounded-lg border border-darkborderc/60 bg-bgcolor/70 p-2 flex flex-col gap-1 max-h-48 overflow-y-auto">
                                {#if diffs.length === 0}
                                    <span class="text-textcolor2">{isKo ? '현재 상태와 차이가 없습니다.' : 'Identical to current state.'}</span>
                                {:else}
                                    {#each diffs as d (d.field + ':' + d.status)}
                                        <div class="flex items-start gap-1.5 text-[11px]">
                                            <span class="px-1 rounded font-mono text-[10px] shrink-0 {d.status === 'added' ? 'bg-emerald-500/20 text-emerald-400' : d.status === 'removed' ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/20 text-amber-400'}">
                                                {d.status === 'added' ? '+' : d.status === 'removed' ? '-' : '~'}
                                            </span>
                                            <span class="font-semibold shrink-0">{d.field}:</span>
                                            <span class="text-textcolor2 break-all">{d.preview}</span>
                                        </div>
                                    {/each}
                                {/if}
                            </div>
                        {/if}
                    </div>
                {:else}
                    <div class="text-center text-textcolor2 py-10">
                        {isKo ? '저장된 로컬 스냅샷이 없습니다. 위에서 [스냅샷 저장]을 눌러 최대 10개까지 버전을 보관할 수 있습니다.' : 'No snapshots yet. Save up to 10 rolling local versions above.'}
                    </div>
                {/each}
            </div>
        </div>
    </div>
{/if}
