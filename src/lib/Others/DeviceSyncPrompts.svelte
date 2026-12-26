<script lang="ts">
    // Device sync prompts shared by the classic and the new interface, mounted
    // once in App.svelte:
    //  - the question "how should the two devices' data be combined?", asked
    //    before a sync changes anything (server/node/sync/decide.cjs). It
    //    opens on its own while this page is visible, unless it was put off
    //    with "later"; the home card and the sidebar icon open it on demand.
    //  - the "this screen is resting" screen (src/ts/sync/screenRest).
    import { onDestroy, onMount } from "svelte";
    import { language } from "src/lang";
    import { loadedStore } from "src/ts/stores.svelte";
    import { notifyError, notifyInfo } from "src/ts/alert";
    import ShDialog from "src/lib/UI/GUI/ShDialog.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import {
        deviceSyncState, openQuestions, refreshDeviceSync, startDeviceSyncPolling, syncApi, syncPrompt,
        type SyncChoice, type SyncQuestion, type SyncQuestionItem, type SyncQuestionSide,
    } from "src/ts/sync/deviceSyncStatus.svelte";
    import { screenRest, activateDevice, browseInactive, cancelActivation } from "src/ts/sync/screenRest.svelte";
    import { LoaderCircleIcon, MoonIcon, TriangleAlertIcon } from "@lucide/svelte";
    import { makeAgoText } from "src/ts/util";

    // Read at use: the language is set after this component mounts.
    const text = { get current() { return language.deviceSync; } };
    type Pick = 'local' | 'remote' | 'both';

    let confirmLocal = $state(false)
    let visible = $state(typeof document === 'undefined' || document.visibilityState === 'visible');
    const onVisibility = () => { visible = document.visibilityState === 'visible'; };
    onMount(() => {
        document.addEventListener('visibilitychange', onVisibility);
        startDeviceSyncPolling();
    });
    onDestroy(() => document.removeEventListener('visibilitychange', onVisibility));

    const question = $derived.by<SyncQuestion | null>(() => {
        if ((screenRest.resting && !syncPrompt.forced) || !$loadedStore || !visible) return null;
        const open = openQuestions(deviceSyncState.status);
        if (syncPrompt.forced) return open.find(q => q.signature === syncPrompt.forced) ?? null;
        return open.find(q => !q.snoozed) ?? null;
    });

    let picks = $state<Record<string, Pick>>({});
    let confirming = $state<'take-remote' | 'take-local' | null>(null);
    let busy = $state(false);
    let shownSignature = '';
    $effect(() => {
        const signature = question?.signature ?? '';
        if (signature === shownSignature) return;
        shownSignature = signature;
        picks = {};
        confirming = null;
    });

    function kindsLine(kinds: Record<string, number> | undefined) {
        const parts = Object.entries(kinds ?? {}).map(([kind, count]) => text.current.questionKindCount(text.current.questionKinds[kind] ?? text.current.questionKinds.other, count));
        return parts.length ? parts.join(', ') : text.current.questionNone;
    }

    function sideLine(side: SyncQuestionSide) {
        if (side.deleted) return text.current.questionDeleted;
        const parts: string[] = [];
        if (typeof side.messages === 'number') parts.push(text.current.questionMessages(side.messages));
        if (side.at) parts.push(new Date(side.at).toLocaleString());
        if (side.last) parts.push(`"${side.last}"`);
        return parts.join(' · ');
    }

    const itemName = (item: SyncQuestionItem) => {
        const kind = text.current.questionKinds[item.kind] ?? text.current.questionKinds.other;
        const name = item.parent ? `${item.parent} · ${item.name}` : item.name;
        return `${kind}: ${name || item.id}`;
    };
    const pickLabel: Record<Pick, () => string> = {
        local: () => text.current.questionPickLocal,
        remote: () => text.current.questionPickRemote,
        both: () => text.current.questionPickBoth,
    };

    async function answer(choice: SyncChoice) {
        const q = question;
        if (!q || busy) return;
        if ((choice === 'take-remote' || choice === 'take-local') && confirming !== choice) {
            confirming = choice;
            return;
        }
        busy = true;
        const merging = choice === 'merge-local' || choice === 'merge-remote' || choice === 'merge-recent';
        const result = await syncApi('/api/sync/answer', {
            role: q.role, peerId: q.peerId, signature: q.signature, choice, picks: merging ? picks : {},
            // The device this screen showed as more recently used; the server refuses if that changed.
            ...(choice === 'merge-recent' ? { recentWinner: q.recent?.winner ?? null } : {}),
        }).catch(() => null);
        busy = false;
        confirming = null;
        syncPrompt.forced = null;
        if (!result?.ok) {
            if (result?.data?.code === 'QUESTION_GONE') notifyInfo(text.current.questionGone);
            else if (result?.data?.code === 'RECENT_UNCERTAIN' || result?.data?.code === 'RECENT_CHANGED') notifyInfo(text.current.questionRecentChanged);
            else notifyError(`${text.current.questionFailed}: ${result?.data?.error ?? result?.status ?? ''}`);
            await refreshDeviceSync();
            return;
        }
        const data = result.data;
        if (data.later) { /* badge only from now on */ }
        else if (data.waiting === 'peer') notifyInfo(text.current.questionWaitingPeer(q.peerName));
        else if (data.waiting === 'paused') notifyInfo(text.current.questionHeld);
        else if (data.waiting === 'peer-paused') notifyInfo(text.current.questionPeerPaused(q.peerName));
        else if (data.waiting === 'retry') notifyInfo(text.current.questionRetry);
        else if (data.asked) notifyInfo(text.current.questionAskedAgain);
        // A change to this device's data reaches this page through the usual
        // "changes arrived" handling (globalApi), which keeps unsaved edits safe.
        await refreshDeviceSync();
        if (screenRest.resting && screenRest.ticket && !data.later && !data.asked && (!data.waiting || data.waiting === 'peer')) void activateDevice()
    }

    // "Recently used: Phone · 3 min ago / this device · 2 h ago", and which one wins.
    function recentLine(q: SyncQuestion) {
        const t = text.current;
        const r = q.recent;
        const ago = (at: number | null | undefined) => (typeof at !== 'number' ? t.questionRecentUnknown
            : Date.now() - at < 60_000 ? t.questionRecentJustNow : makeAgoText(at));
        const line = t.questionRecentUsed(q.peerName, ago(r?.remote), ago(r?.local));
        if (!r?.winner) return `${line} · ${r?.reason === 'close' ? t.questionRecentClose : t.questionRecentMissing}`;
        return `${line} · ${t.questionRecentWins(r.winner === 'local' ? t.questionThisDevice : q.peerName)}`;
    }

    function onOpenChange(open: boolean) {
        // Closing without choosing is "later".
        if (!open && question && !busy) void answer('later');
    }
</script>

{#if question}
    {@const q = question}
    <ShDialog open={true} {onOpenChange} tier="alert" size="lg" closeOnOutsideClick={false}>
        {#snippet title()}{text.current.questionTitle(q.peerName)}{/snippet}
        {#snippet description()}{text.current.questionDesc}{/snippet}
        <div class="flex flex-col gap-4 text-sm" data-testid="sync-question">
            <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt class="text-textcolor2">{text.current.questionHere}</dt><dd data-testid="sync-question-here">{kindsLine(q.kinds.local)}</dd>
                <dt class="text-textcolor2">{text.current.questionThere(q.peerName)}</dt><dd data-testid="sync-question-there">{kindsLine(q.kinds.remote)}</dd>
                <dt class="text-textcolor2">{text.current.questionBoth}</dt><dd data-testid="sync-question-both">{kindsLine(q.kinds.both)}</dd>
            </dl>

            {#if q.peerPaused}
                <p class="text-yellow-400">{text.current.questionPeerPaused(q.peerName)}</p>
            {/if}

            {#if q.conflicts.length > 0}
                <details open class="rounded-md border border-darkborderc p-2">
                    <summary class="cursor-pointer font-semibold">{text.current.questionItems}</summary>
                    <p class="text-textcolor2 mt-1">{text.current.questionItemsDesc}</p>
                    <div class="mt-2 flex flex-col gap-2 max-h-64 overflow-y-auto">
                        {#each q.conflicts as item (item.id)}
                            <div class="rounded-md bg-darkbg p-2" data-testid="sync-question-item" data-id={item.id}>
                                <div class="font-medium truncate">{itemName(item)}</div>
                                <div class="text-xs text-textcolor2 truncate">{text.current.questionPickLocal}: {sideLine(item.local)}</div>
                                <div class="text-xs text-textcolor2 truncate">{text.current.questionPickRemote}: {sideLine(item.remote)}</div>
                                {#if item.choices.length === 0}
                                    <div class="text-xs mt-1">{text.current.questionItemFixed}</div>
                                {:else}
                                    <div class="mt-1 flex flex-wrap gap-1" role="radiogroup">
                                        <button type="button" class="rounded px-2 py-0.5 border border-darkborderc"
                                            class:bg-selected={!picks[item.id]} aria-pressed={!picks[item.id]}
                                            onclick={() => { const next = { ...picks }; delete next[item.id]; picks = next; }}>{text.current.questionPickDefault}</button>
                                        {#each item.choices as choice (choice)}
                                            <button type="button" class="rounded px-2 py-0.5 border border-darkborderc"
                                                class:bg-selected={picks[item.id] === choice} aria-pressed={picks[item.id] === choice}
                                                data-pick={choice}
                                                onclick={() => { picks = { ...picks, [item.id]: choice }; }}>{pickLabel[choice]()}</button>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        {/each}
                        {#if q.conflictsTotal > q.conflicts.length}
                            <div class="text-textcolor2">{text.current.questionMore(q.conflictsTotal - q.conflicts.length)}</div>
                        {/if}
                    </div>
                </details>
            {/if}

            {#if confirming}
                <div class="flex flex-col gap-2 rounded-md border border-draculared/60 p-3">
                    <div class="flex items-start gap-2">
                        <TriangleAlertIcon size={18} class="shrink-0 text-draculared" />
                        <span>{confirming === 'take-remote' ? text.current.questionConfirmTakeRemote(q.peerName, q.discard.local) : text.current.questionConfirmTakeLocal(q.peerName, q.discard.remote)}</span>
                    </div>
                    <div class="flex gap-2">
                        <ShButton variant="destructive" disabled={busy} onclick={() => answer(confirming!)} data-testid="sync-question-confirm">
                            {#if busy}<LoaderCircleIcon class="animate-spin" size={16} />{/if}{text.current.questionConfirm}
                        </ShButton>
                        <ShButton variant="outline" disabled={busy} onclick={() => { confirming = null; }}>{language.cancel}</ShButton>
                    </div>
                </div>
            {:else}
                <div class="flex flex-col gap-2">
                    {#each [
                        { choice: 'merge-local', label: text.current.questionMergeLocal, desc: text.current.questionMergeLocalDesc },
                        { choice: 'merge-remote', label: text.current.questionMergeRemote(q.peerName), desc: text.current.questionMergeRemoteDesc(q.peerName) },
                        { choice: 'merge-recent', label: text.current.questionMergeRecent, desc: recentLine(q), unsure: !q.recent?.winner },
                        { choice: 'take-remote', label: text.current.questionTakeRemote(q.peerName), desc: text.current.questionTakeRemoteDesc(q.discard.local) },
                        { choice: 'take-local', label: text.current.questionTakeLocal(q.peerName), desc: text.current.questionTakeLocalDesc(q.peerName, q.discard.remote) },
                        { choice: 'later', label: text.current.questionLater, desc: text.current.questionLaterDesc },
                    ] as option (option.choice)}
                        <button type="button" disabled={busy || ('unsure' in option && option.unsure)} data-choice={option.choice}
                            class="flex flex-col rounded-md border border-darkborderc px-3 py-2 text-left transition-colors hover:border-primary hover:bg-selected disabled:opacity-60"
                            onclick={() => answer(option.choice as SyncChoice)}>
                            <span class="font-medium text-textcolor">{option.label}</span>
                            <span class="text-textcolor2">{option.desc}</span>
                        </button>
                    {/each}
                </div>
            {/if}
        </div>
    </ShDialog>
{/if}

{#if ((screenRest.resting && !screenRest.browsing) || screenRest.switching) && !question}
    <ShDialog open tier="top" size="sm" closable={false} closeOnEscape={false} closeOnOutsideClick={false}
        overlayClass="bg-bgcolor/90 backdrop-blur-sm" ariaLabel={text.current.screenRestTitle}>
        <div class="flex flex-col items-center gap-4 px-2 py-3 text-center" data-testid="screen-resting">
            <div class="rounded-full bg-primary/10 p-4 text-primary">
                {#if screenRest.switching}
                    <LoaderCircleIcon size={28} class="animate-spin" />
                {:else}
                    <MoonIcon size={28} />
                {/if}
            </div>
            <div aria-live="polite" class="space-y-2 w-full">
                <h2 class="text-lg font-semibold text-textcolor">{screenRest.switching ? text.current.handoffTitle : text.current.screenRestTitle}</h2>
                <p class="text-sm leading-relaxed text-textcolor2">
                    {screenRest.switching ? text.current.handoffDesc : screenRest.issue ? text.current[screenRest.issue] : text.current.screenRestDesc}
                </p>
                {#if !screenRest.switching}
                    <p class="text-sm font-medium text-textcolor" role="alert">{text.current.inactiveWarning}</p>
                {/if}
                {#if !screenRest.switching && screenRest.draft}
                    <p class="text-sm text-textcolor">{screenRest.draft === 'sending' ? text.current.draftSending :
                        screenRest.draft === 'offered' ? text.current.draftOffered : text.current.draftFailed}</p>
                {/if}
                {#if screenRest.switching && deviceSyncState.status?.progress}
                    {@const pct = Math.max(0, Math.min(100, Math.round(Number(deviceSyncState.status.progress.percent) || 0)))}
                    <div class="w-full pt-1 space-y-1">
                        <div class="w-full h-2 rounded-full bg-selected/80 overflow-hidden" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct}>
                            <div class="h-full rounded-full bg-primary transition-[width] duration-300" style="width: {pct > 0 ? pct : 6}%"></div>
                        </div>
                        <p class="text-xs text-textcolor2 tabular-nums">{pct}%</p>
                    </div>
                {/if}
            </div>
            {#if screenRest.switching}
                <div class="flex w-full flex-col gap-2">
                    <ShButton variant="outline" onclick={() => { confirmLocal = false; cancelActivation() }}>{language.cancel}</ShButton>
                    {#if screenRest.canOpenLocal}
                        <ShButton variant="ghost" onclick={() => { cancelActivation(); void activateDevice(undefined, true) }}>{text.current.handoffLocal}</ShButton>
                    {/if}
                </div>
            {:else}
                <div class="flex w-full flex-col gap-2">
                    {#if screenRest.issue === 'handoffQuestion' && openQuestions(deviceSyncState.status).length}
                        <ShButton variant="primary" onclick={() => {syncPrompt.forced = openQuestions(deviceSyncState.status)[0]?.signature ?? null}}>{text.current.handoffReview}</ShButton>
                    {:else}
                        <ShButton variant="primary" onclick={() => {confirmLocal = false; void activateDevice()}}>{screenRest.issue ? text.current.handoffRetry : text.current.screenRestUse}</ShButton>
                    {/if}
                    {#if screenRest.issue && screenRest.issue !== 'handoffQuestion'}
                        {#if confirmLocal}
                            <p class="text-sm text-textcolor2">{text.current.handoffLocalWarning}</p>
                            <ShButton variant="outline" onclick={() => {confirmLocal = false; void activateDevice(undefined, true)}}>{text.current.handoffConfirm}</ShButton>
                        {:else}
                            <ShButton variant="ghost" onclick={() => {confirmLocal = true}}>{text.current.handoffLocal}</ShButton>
                        {/if}
                    {/if}
                    <ShButton variant="outline" onclick={() => { confirmLocal = false; browseInactive() }}>{text.current.browseInactive}</ShButton>
                </div>
            {/if}
        </div>
    </ShDialog>
{/if}
