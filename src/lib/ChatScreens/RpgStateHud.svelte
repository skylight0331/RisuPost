<script lang="ts">
    import { SlidersIcon, PinIcon, HistoryIcon, PlusIcon, Trash2Icon, XIcon, RotateCcwIcon, SearchIcon } from '@lucide/svelte'
    import { DBState, ReloadGUIPointer, selectedCharID } from 'src/ts/stores.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import { notifySuccess } from 'src/ts/alert'
    import {
        cloneVars,
        getPinnedVarKeys,
        getTurnSnapshots,
        togglePinnedVarKey,
        type TurnVarSnapshot,
    } from 'src/ts/chatTools/rpgStateSnapshots'

    interface Props {
        open: boolean
        hidePinned?: boolean
    }
    let { open = $bindable(false), hidePinned = false }: Props = $props()

    const isKo = $derived(DBState.db.language === 'ko')
    const chara = $derived(DBState.db.characters[$selectedCharID])
    const chat = $derived(chara?.chats?.[chara.chatPage])

    let tab = $state<'vars' | 'history'>('vars')
    let search = $state('')
    let showInternal = $state(false)
    let newKey = $state('')
    let newVal = $state('')
    let pinRevision = $state(0)
    let snapRevision = $state(0)

    const pinnedKeys = $derived.by(() => {
        void pinRevision
        return getPinnedVarKeys(chara?.chaId)
    })
    const pinnedSet = $derived(new Set(pinnedKeys))

    const rawVars = $derived((chat?.scriptstate ?? {}) as Record<string, string | number | boolean>)

    const pinnedEntries = $derived.by(() => {
        if (!devDebugMode.enabled || !chat) return [] as [string, string | number | boolean][]
        return pinnedKeys
            .filter(k => k in rawVars)
            .map(k => [k, rawVars[k]] as [string, string | number | boolean])
    })

    const visibleEntries = $derived.by(() => {
        const q = search.trim().toLocaleLowerCase()
        const entries = Object.entries(rawVars).filter(([k]) => {
            if (!showInternal && k.startsWith('__internal_')) return false
            if (!q) return true
            return k.toLocaleLowerCase().includes(q) || String(rawVars[k] ?? '').toLocaleLowerCase().includes(q)
        })
        entries.sort(([a], [b]) => {
            const ap = pinnedSet.has(a) ? 0 : 1
            const bp = pinnedSet.has(b) ? 0 : 1
            if (ap !== bp) return ap - bp
            return a.localeCompare(b)
        })
        return entries
    })

    const snapshots = $derived.by(() => {
        void snapRevision
        void chat?.message?.length
        return getTurnSnapshots(chat?.id).reverse()
    })

    function setVar(key: string, value: string) {
        if (!chat) return
        chat.scriptstate ??= {}
        chat.scriptstate[key] = value
        $ReloadGUIPointer += 1
    }

    function removeVar(key: string) {
        if (!chat?.scriptstate) return
        delete chat.scriptstate[key]
        chat.scriptstate = { ...chat.scriptstate }
        $ReloadGUIPointer += 1
    }

    function addVar() {
        const k = newKey.trim()
        if (!k || !chat) return
        setVar(k, newVal)
        newKey = ''
        newVal = ''
    }

    function onTogglePin(key: string) {
        togglePinnedVarKey(chara?.chaId, key)
        pinRevision++
    }

    function restoreSnapshot(snap: TurnVarSnapshot) {
        if (!chat) return
        chat.scriptstate = cloneVars(snap.vars)
        $ReloadGUIPointer += 1
        snapRevision++
        notifySuccess(isKo ? `턴 #${snap.turnIndex + 1} 시점 변수 상태로 복원했습니다.` : `Restored variables from turn #${snap.turnIndex + 1}.`)
    }
</script>

<svelte:window onkeydown={(e) => { if (devDebugMode.enabled && open && e.key === 'Escape') { e.preventDefault(); open = false } }} />

{#if devDebugMode.enabled && chat}
    {#if pinnedEntries.length > 0 && !open && !hidePinned}
        <button
            type="button"
            class="absolute top-2 left-3 z-30 max-w-[calc(100%-5rem)] inline-flex items-center gap-2 px-2.5 py-1 rounded-full border border-darkborderc/80 bg-bgcolor/85 backdrop-blur text-[11px] text-textcolor shadow-md hover:border-primary/70 cursor-pointer overflow-x-auto no-scrollbar"
            onclick={() => { open = true }}
            title={isKo ? 'RPG 상태 변수 HUD 열기' : 'Open RPG Variable HUD'}
        >
            <SlidersIcon size={12} class="text-primary shrink-0" />
            {#each pinnedEntries as [k, v], i (k)}
                {#if i > 0}<span class="text-textcolor2/50">·</span>{/if}
                <span class="whitespace-nowrap"><span class="text-textcolor2">{k}:</span> <strong class="font-semibold">{String(v)}</strong></span>
            {/each}
        </button>
    {/if}

    {#if open}
        <div class="absolute top-2 right-3 z-50 w-[min(92vw,24rem)] max-h-[72%] flex flex-col rounded-2xl border border-darkborderc bg-bgcolor/95 backdrop-blur shadow-2xl overflow-hidden text-xs text-textcolor">
            <div class="flex items-center justify-between gap-2 px-3 py-2 border-b border-darkborderc bg-darkbg/60">
                <div class="flex items-center gap-1.5 font-semibold">
                    <SlidersIcon size={14} class="text-primary" />
                    <span>{isKo ? 'RPG 상태 HUD · 변수 스냅샷' : 'RPG State HUD & Snapshots'}</span>
                </div>
                <button type="button" class="p-1 rounded hover:bg-darkbg text-textcolor2 hover:text-textcolor cursor-pointer" onclick={() => { open = false }}>
                    <XIcon size={15} />
                </button>
            </div>

            <div class="flex border-b border-darkborderc/60 text-[11px]">
                <button
                    type="button"
                    class="flex-1 py-1.5 font-medium cursor-pointer transition-colors {tab === 'vars' ? 'bg-primary/15 text-primary border-b-2 border-primary' : 'text-textcolor2 hover:text-textcolor'}"
                    onclick={() => { tab = 'vars' }}
                >
                    {isKo ? `변수 (${visibleEntries.length})` : `Variables (${visibleEntries.length})`}
                </button>
                <button
                    type="button"
                    class="flex-1 py-1.5 font-medium cursor-pointer transition-colors inline-flex items-center justify-center gap-1 {tab === 'history' ? 'bg-primary/15 text-primary border-b-2 border-primary' : 'text-textcolor2 hover:text-textcolor'}"
                    onclick={() => { tab = 'history'; snapRevision++ }}
                >
                    <HistoryIcon size={12} />
                    <span>{isKo ? `턴 스냅샷 (${snapshots.length})` : `Snapshots (${snapshots.length})`}</span>
                </button>
            </div>

            {#if tab === 'vars'}
                <div class="p-2.5 flex flex-col gap-2 border-b border-darkborderc/50">
                    <div class="flex items-center gap-1.5 px-2 py-1 rounded-md border border-darkborderc bg-darkbg">
                        <SearchIcon size={13} class="text-textcolor2 shrink-0" />
                        <input type="text" bind:value={search} placeholder={isKo ? '변수 이름/값 필터…' : 'Filter keys or values…'} class="flex-1 bg-transparent outline-hidden text-xs" />
                        <label class="inline-flex items-center gap-1 text-[10px] text-textcolor2 shrink-0 cursor-pointer">
                            <input type="checkbox" bind:checked={showInternal} />
                            <span>{isKo ? '내부' : 'Int'}</span>
                        </label>
                    </div>
                    <div class="flex items-center gap-1">
                        <input type="text" bind:value={newKey} placeholder={isKo ? '새 키' : 'Key'} class="w-28 px-2 py-1 rounded-md border border-darkborderc bg-darkbg outline-hidden" />
                        <input type="text" bind:value={newVal} placeholder={isKo ? '값' : 'Value'} class="flex-1 min-w-0 px-2 py-1 rounded-md border border-darkborderc bg-darkbg outline-hidden" onkeydown={(e) => { if (e.key === 'Enter') addVar() }} />
                        <button type="button" class="p-1.5 rounded-md bg-primary text-white disabled:opacity-50 cursor-pointer" disabled={!newKey.trim()} onclick={addVar} title={isKo ? '추가' : 'Add'}>
                            <PlusIcon size={13} />
                        </button>
                    </div>
                </div>

                <div class="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5">
                    {#each visibleEntries as [k, v] (k)}
                        {@const pinned = pinnedSet.has(k)}
                        <div class="flex items-center gap-1.5 p-1.5 rounded-lg border {pinned ? 'border-primary/50 bg-primary/5' : 'border-darkborderc/60 bg-darkbg/40'}">
                            <button
                                type="button"
                                class="p-1 rounded cursor-pointer shrink-0 {pinned ? 'text-primary' : 'text-textcolor2 hover:text-textcolor'}"
                                title={pinned ? (isKo ? 'HUD 고정 해제' : 'Unpin') : (isKo ? '상단 HUD에 고정' : 'Pin to top HUD')}
                                onclick={() => onTogglePin(k)}
                            >
                                <PinIcon size={12} />
                            </button>
                            <span class="font-mono text-[11px] text-textcolor2 truncate w-24 shrink-0" title={k}>{k}</span>
                            <input
                                type="text"
                                value={String(v ?? '')}
                                onchange={(e) => setVar(k, (e.currentTarget as HTMLInputElement).value)}
                                class="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-darkborderc/70 bg-bgcolor text-xs outline-hidden focus:border-primary"
                            />
                            <button type="button" class="p-1 text-textcolor2 hover:text-red-400 cursor-pointer shrink-0" onclick={() => removeVar(k)} aria-label="Delete">
                                <Trash2Icon size={12} />
                            </button>
                        </div>
                    {:else}
                        <div class="text-center text-textcolor2 py-6">
                            {isKo ? '현재 채팅에 기록된 RPG/스크립트 변수가 없습니다.' : 'No chat variables recorded yet.'}
                        </div>
                    {/each}
                </div>
            {:else}
                <div class="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2">
                    <p class="text-[11px] text-textcolor2">
                        {isKo ? '매 AI 응답마다 변수 스냅샷이 자동 기록되며, 메시지 삭제·되돌리기 시 해당 턴의 변수도 자동 복구됩니다.' : 'Variable snapshots are recorded each turn and automatically restored on message delete/undo.'}
                    </p>
                    {#each snapshots as snap (snap.turnIndex + ':' + snap.at)}
                        {@const varCount = Object.keys(snap.vars).length}
                        <div class="rounded-lg border border-darkborderc/70 bg-darkbg/50 p-2 flex flex-col gap-1">
                            <div class="flex items-center justify-between gap-2">
                                <span class="font-semibold text-[11px]">
                                    {isKo ? `턴 #${snap.turnIndex + 1}` : `Turn #${snap.turnIndex + 1}`}
                                    <span class="text-textcolor2 font-normal ml-1">· {new Date(snap.at).toLocaleTimeString()} · {varCount}{isKo ? '개 변수' : ' vars'}</span>
                                </span>
                                <button
                                    type="button"
                                    class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/15 text-primary hover:bg-primary hover:text-white transition-colors cursor-pointer text-[11px]"
                                    onclick={() => restoreSnapshot(snap)}
                                >
                                    <RotateCcwIcon size={11} />
                                    <span>{isKo ? '복원' : 'Restore'}</span>
                                </button>
                            </div>
                            {#if varCount > 0}
                                <div class="text-[10px] text-textcolor2 font-mono truncate">
                                    {Object.entries(snap.vars).filter(([k]) => !k.startsWith('__internal_')).slice(0, 5).map(([k, v]) => `${k}=${v}`).join(', ')}
                                </div>
                            {/if}
                        </div>
                    {:else}
                        <div class="text-center text-textcolor2 py-6">
                            {isKo ? '아직 저장된 턴 스냅샷이 없습니다. 응답을 한 턴 생성하면 자동 기록됩니다.' : 'No snapshots yet. Complete a turn to record.'}
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    {/if}
{/if}
