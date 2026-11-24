<script lang="ts" module>
    export type ChatManageMode = 'cleanup' | 'renumber' | 'month'
</script>

<script lang="ts">
    // One dialog for the three bulk chat tools: empty-chat cleanup,
    // renumbering and month folders. Each shows a preview first; applying
    // re-checks against the live list (and, for cleanup, fresh server counts).
    import { LoaderCircleIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import type { character } from 'src/ts/storage/database.svelte'
    import ShDialog from 'src/lib/UI/GUI/ShDialog.svelte'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    import CheckInput from 'src/lib/UI/GUI/CheckInput.svelte'
    import ShInput from 'src/lib/UI/GUI/ShInput.svelte'
    import ChatRowMeta from './ChatRowMeta.svelte'
    import { alertConfirm, alertError, notifyError, notifySuccess } from 'src/ts/alert'
    import {
        chatInfo, DEFAULT_CHAT_PREFIX, lastUsedAt, matchStat, planCleanup, planMonthFolders, planRenumber, type ChatStat,
    } from 'src/ts/chatManage/chatManage'
    import { refreshChatStats } from 'src/ts/chatManage/chatStats.svelte'
    import { applyMonthFolders, applyRenumber, deleteChats, exportChatsBackup } from 'src/ts/chatManage/actions.svelte'

    interface Props {
        chara: character
        mode: ChatManageMode
        onClose: () => void
        onChanged?: () => void
    }
    let { chara, mode, onClose, onChanged = () => {} }: Props = $props()

    // Fresh server counts for this dialog (cleanup and month need them).
    let stats = $state<ChatStat[] | null>(null)
    let loading = $state(false)
    let failed = $state(false)
    let busy = $state(false)

    async function load() {
        loading = true
        failed = false
        const s = await refreshChatStats(chara.chaId, { force: true })
        stats = s
        failed = s === null
        loading = false
    }
    $effect(() => {
        if (mode === 'cleanup' || mode === 'month') void load()
    })

    const pins = $derived(chara.pinnedChats ?? [])

    // ── cleanup ──
    let includeGreeting = $state(false)
    let exportFirst = $state(true)
    let skipped = $state<Set<string>>(new Set())
    const cleanup = $derived(stats ? planCleanup(chara.chats, stats, { includeGreetingOnly: includeGreeting, currentIndex: chara.chatPage, pins }) : null)
    const cleanupPicked = $derived(cleanup ? cleanup.candidates.filter((c) => !skipped.has(c.id)) : [])

    function toggleSkip(id: string) {
        const next = new Set(skipped)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        skipped = next
    }

    function nameList(names: string[]) {
        const shown = names.slice(0, 15).map((n) => `• ${n || '—'}`)
        if (names.length > 15) shown.push(language.chatManage.andMore(names.length - 15))
        return shown.join('\n')
    }

    async function runCleanup() {
        const picked = cleanupPicked
        if (!picked.length || busy) return
        if (!await alertConfirm(language.chatManage.deleteConfirm(picked.length, nameList(picked.map((c) => c.name))))) return
        busy = true
        try {
            // Judge again with fresh numbers right before deleting.
            const fresh = await refreshChatStats(chara.chaId, { force: true })
            if (!fresh) { notifyError(language.chatManage.statsFailed); return }
            stats = fresh
            const again = new Set(planCleanup(chara.chats, fresh, { includeGreetingOnly: includeGreeting, currentIndex: chara.chatPage, pins: chara.pinnedChats }).candidates.map((c) => c.id))
            if (picked.some((c) => !again.has(c.id))) { notifyError(language.chatManage.changedMeanwhile); return }
            const ids = picked.map((c) => c.id)
            if (exportFirst) {
                try {
                    await exportChatsBackup(chara, ids)
                } catch (e) {
                    alertError(`${language.chatManage.exportFailed}\n${e instanceof Error ? e.message : String(e)}`)
                    return
                }
            }
            const n = deleteChats(chara, new Set(ids))
            notifySuccess(language.chatManage.deleted(n))
            void refreshChatStats(chara.chaId, { force: true })
            onChanged()
            onClose()
        } finally {
            busy = false
        }
    }

    // ── renumber ──
    let prefix = $state(DEFAULT_CHAT_PREFIX)
    let from = $state<'bottom' | 'top'>('bottom')
    let renameSkipped = $state<Set<number>>(new Set())
    const renames = $derived(mode === 'renumber' ? planRenumber(chara.chats, { prefix, from }) : [])
    const renamePicked = $derived(renames.filter((r) => !renameSkipped.has(r.index)))

    function runRenumber() {
        const n = applyRenumber(chara, renamePicked)
        notifySuccess(language.chatManage.renamed(n))
        onChanged()
        onClose()
    }

    // ── month folders ──
    let keepFoldered = $state(true)
    const timeOf = (chat: character['chats'][number], i: number) => {
        const info = chatInfo(chat, matchStat(stats, chat, i))
        return lastUsedAt(chat, info) ?? info.firstMessageAt
    }
    const monthPlan = $derived(mode === 'month' && stats ? planMonthFolders(chara.chats, chara.chatFolders, timeOf, { keepFoldered }) : null)

    function runMonth() {
        if (!monthPlan) return
        const n = applyMonthFolders(chara, monthPlan, chara.chats.map((c) => c?.id))
        notifySuccess(language.chatManage.moved(n))
        onChanged()
        onClose()
    }

    const dialogTitle = $derived(mode === 'cleanup' ? language.chatManage.cleanup : mode === 'renumber' ? language.chatManage.renumber : language.chatManage.monthFolders)
</script>

<ShDialog open={true} onOpenChange={(v) => { if (!v && !busy) onClose() }} size="lg" tier="base" contentClass="risu-chat-manage" ariaLabel={dialogTitle}>
    {#snippet title()}{dialogTitle}{/snippet}
    <div class="flex flex-col gap-3">

    {#if mode === 'cleanup'}
        <p class="text-sm text-textcolor2">{language.chatManage.cleanupDesc}</p>
        <CheckInput bind:check={includeGreeting} name={language.chatManage.includeGreeting} margin={false} className="text-sm" />
        {#if loading && !stats}
            <div class="flex items-center gap-2 text-sm text-textcolor2"><LoaderCircleIcon size={16} class="animate-spin" />{language.chatManage.counting}</div>
        {:else if failed || !cleanup}
            <p class="text-sm text-draculared">{language.chatManage.statsFailed}</p>
        {:else}
            {#if cleanup.candidates.length === 0}
                <p class="text-sm">{language.chatManage.cleanupNone}</p>
            {:else}
                <div class="flex items-center gap-2 text-xs text-textcolor2">
                    <button class="underline cursor-pointer hover:text-primary" onclick={() => skipped = new Set()}>{language.chatManage.selectAll}</button>
                    <button class="underline cursor-pointer hover:text-primary" onclick={() => skipped = new Set(cleanup.candidates.map((c) => c.id))}>{language.chatManage.selectNone}</button>
                    <span class="ml-auto tabular-nums">{cleanupPicked.length} / {cleanup.candidates.length}</span>
                </div>
                <div class="flex flex-col max-h-[40vh] overflow-y-auto rounded-md border border-darkborderc" data-chat-manage-list="cleanup">
                    {#each cleanup.candidates as c (c.id)}
                        <label class="flex items-center gap-2 px-2 min-h-10 cursor-pointer hover:bg-selected/50" data-chat-id={c.id}>
                            <input type="checkbox" class="accent-primary shrink-0" checked={!skipped.has(c.id)} onchange={() => toggleSkip(c.id)} />
                            <span class="flex flex-col min-w-0 grow">
                                <span class="truncate text-sm">{c.name || '—'}</span>
                                <ChatRowMeta chat={chara.chats[c.index]} index={c.index} {stats} />
                            </span>
                            <span class="shrink-0 text-xs text-textcolor2">{c.kind === 'empty' ? language.chatManage.kindEmpty : language.chatManage.kindGreeting}</span>
                        </label>
                    {/each}
                </div>
            {/if}
            <p class="text-xs text-textcolor2">{language.chatManage.cleanupKept}{#if cleanup.unknown}{' '}{language.chatManage.cleanupUnknown(cleanup.unknown)}{/if}</p>
            {#if cleanup.candidates.length}
                <CheckInput bind:check={exportFirst} name={language.chatManage.exportFirst} margin={false} className="text-sm" />
                <p class="text-xs text-textcolor2">{language.chatManage.syncNote}</p>
            {/if}
        {/if}
    {:else if mode === 'renumber'}
        <p class="text-sm text-textcolor2">{language.chatManage.renumberDesc}</p>
        <div class="flex flex-wrap items-center gap-2 text-sm">
            <label class="flex items-center gap-2">
                <span class="text-textcolor2">{language.chatManage.prefix}</span>
                <ShInput bind:value={prefix} className="w-40" />
            </label>
            <label class="flex items-center gap-2">
                <span class="text-textcolor2">{language.chatManage.numberFrom}</span>
                <select class="bg-darkbg border border-darkborderc rounded-md px-2 py-1 text-textcolor" bind:value={from}>
                    <option value="bottom">{language.chatManage.fromBottom}</option>
                    <option value="top">{language.chatManage.fromTop}</option>
                </select>
            </label>
        </div>
        {#if renames.length === 0}
            <p class="text-sm">{language.chatManage.renumberNone}</p>
        {:else}
            <div class="flex flex-col max-h-[45vh] overflow-y-auto rounded-md border border-darkborderc" data-chat-manage-list="renumber">
                {#each renames as r (r.index)}
                    <label class="flex items-center gap-2 px-2 min-h-10 cursor-pointer hover:bg-selected/50 text-sm" data-chat-id={r.id}>
                        <input type="checkbox" class="accent-primary shrink-0" checked={!renameSkipped.has(r.index)} onchange={() => {
                            const next = new Set(renameSkipped)
                            if (next.has(r.index)) next.delete(r.index)
                            else next.add(r.index)
                            renameSkipped = next
                        }} />
                        <span class="truncate text-textcolor2 min-w-0 basis-1/2">{r.from || '—'}</span>
                        <span class="shrink-0 text-textcolor2">→</span>
                        <span class="truncate min-w-0 basis-1/2">{r.to}</span>
                    </label>
                {/each}
            </div>
        {/if}
    {:else}
        <p class="text-sm text-textcolor2">{language.chatManage.monthDesc}</p>
        <CheckInput bind:check={keepFoldered} name={language.chatManage.keepFoldered} margin={false} className="text-sm" />
        {#if loading && !stats}
            <div class="flex items-center gap-2 text-sm text-textcolor2"><LoaderCircleIcon size={16} class="animate-spin" />{language.chatManage.counting}</div>
        {:else if failed || !monthPlan}
            <p class="text-sm text-draculared">{language.chatManage.statsFailed}</p>
        {:else}
            {#if monthPlan.months.length === 0 || monthPlan.moves === 0}
                <p class="text-sm">{language.chatManage.monthNone}</p>
            {/if}
            {#if monthPlan.months.length}
                <div class="flex flex-col max-h-[40vh] overflow-y-auto rounded-md border border-darkborderc" data-chat-manage-list="month">
                    {#each monthPlan.months as m (m.key)}
                        <div class="flex items-center gap-2 px-2 min-h-9 text-sm" data-month={m.key}>
                            <span class="tabular-nums">{m.key}</span>
                            {#if !m.folderId}<span class="text-xs rounded px-1 border border-darkborderc text-textcolor2">{language.chatManage.newFolder}</span>{/if}
                            <span class="ml-auto text-textcolor2 tabular-nums">{language.chatManage.monthChats(m.indices.length)}</span>
                        </div>
                    {/each}
                </div>
            {/if}
            {#if monthPlan.noDate}<p class="text-xs text-textcolor2">{language.chatManage.monthNoDate(monthPlan.noDate)}</p>{/if}
            {#if monthPlan.kept}<p class="text-xs text-textcolor2">{language.chatManage.monthKept(monthPlan.kept)}</p>{/if}
        {/if}
    {/if}
    </div>

    {#snippet footer()}
        <div class="flex flex-wrap justify-end gap-2">
            <ShButton variant="outline" onclick={onClose} disabled={busy}>{language.chatManage.close}</ShButton>
            {#if mode === 'cleanup'}
                <ShButton variant="destructive" disabled={busy || !cleanupPicked.length} onclick={runCleanup} data-chat-manage-apply>{language.chatManage.deleteSelected(cleanupPicked.length)}</ShButton>
            {:else if mode === 'renumber'}
                <ShButton disabled={!renamePicked.length} onclick={runRenumber} data-chat-manage-apply>{language.chatManage.renameSelected(renamePicked.length)}</ShButton>
            {:else}
                <ShButton disabled={!monthPlan || monthPlan.moves === 0} onclick={runMonth} data-chat-manage-apply>{language.chatManage.moveSelected(monthPlan?.moves ?? 0)}</ShButton>
            {/if}
        </div>
    {/snippet}
</ShDialog>
