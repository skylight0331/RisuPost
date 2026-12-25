<script lang="ts">
    // Pairing and status for device sync (server/node/sync). Every call goes
    // to this device's own embedded server; that server talks to the others.
    import { onDestroy, onMount } from "svelte";
    import SyncAddress from "./SyncAddress.svelte";
    import SyncRoutes from "./SyncRoutes.svelte";
    import { language } from "src/lang";
    import { requestImmediateSave, trackCharacterForSave } from "src/ts/globalApi.svelte";
    import { alertConfirm, notifyError, notifyWarning } from "src/ts/alert";
    import { isChatIdGenerating } from "src/ts/process/generationState";
    import { changeChar } from "src/ts/characters";
    import { DBState, ReloadGUIPointer, selectedCharID, settingsOpen } from "src/ts/stores.svelte";
    import { deviceSyncState, formatBytes, openQuestions, openSyncQuestion, refreshDeviceSync, standbyReason, syncApi, type SyncPeer, type SyncProgress } from "src/ts/sync/deviceSyncStatus.svelte";
    import { markSilentReload } from "src/ts/sync/screenPresence.svelte";
    import { suppressUnloadPrompt } from "src/preload";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import ShInput from "src/lib/UI/GUI/ShInput.svelte";
    import ShAlert from "src/lib/UI/GUI/ShAlert.svelte";
    import { LoaderCircleIcon, InfoIcon, TriangleAlertIcon, RefreshCwIcon, Trash2Icon, SearchIcon, Undo2Icon } from "@lucide/svelte";

    type Peer = SyncPeer;
    type Found = { deviceId: string, name: string, url: string, paired: boolean };
    type FirstSync = 'adopt-remote' | 'adopt-local' | 'merge-local' | 'merge-remote';
    type ConflictCopy = { chaId: string, charName: string, chatId: string, chatName: string, at: number | null };
    type HistoryEntry = {
        at: number, durationMs: number | null, peerId: string, peerName?: string, direction: 'outgoing' | 'incoming',
        ok: boolean, offline?: boolean, error: string | null, stoppedAt?: { phase: string, percent: number } | null,
        pulled: number, pushed: number, removedHere: number, removedThere: number,
        files: { pulled: number, pushed: number }, conflictCount: number, conflicts: HistoryConflict[], changed: boolean,
        // 0.6.0: how the pass ran, items it could not order, and a wait for the screens.
        mode?: 'auto' | 'ask' | 'first', uncertain?: number, standby?: { here: string, there: string },
    };
    type HistoryConflict = { id: string, kind: string, winner?: 'local' | 'remote', name?: string, uncertain?: boolean };

    const text = $derived(language.deviceSync);
    const firstSyncModes: FirstSync[] = ['adopt-remote', 'adopt-local', 'merge-local', 'merge-remote'];
    // Suffix the sync server adds to a conflict copy's name (server/node/sync/session.cjs).
    // Chat stubs keep only a few fields, so the name is what survives lazy loading.
    const CONFLICT_SUFFIXES = ['(충돌 사본)', '(conflict copy)'];

    let lanLoaded = $state(false);
    const loaded = $derived(lanLoaded && deviceSyncState.status !== null);
    const deviceName = $derived(deviceSyncState.status?.name ?? '');
    const peers = $derived<Peer[]>(deviceSyncState.status?.peers ?? []);
    const undo = $derived(deviceSyncState.status?.undo ?? null);
    let lan = $state<{ enabled: boolean, port: number | null, addresses: { url: string, kind: string }[], tailscale?: boolean }>({ enabled: false, port: null, addresses: [] });
    const tailscaleAddresses = $derived(lan.addresses.filter(address => address.kind === 'tailscale'));
    const progress = $derived<SyncProgress | null>(deviceSyncState.status?.progress ?? null);
    const inboundDevices = $derived(deviceSyncState.status?.inboundDevices ?? 0);
    let historyOpen = $state(false);
    let historyAll = $state(false);
    let history = $state<HistoryEntry[] | null>(null);
    const shownHistory = $derived((history ?? []).filter(entry => historyAll || entry.changed));
    let addingFor = $state<string | null>(null);
    let extraAddress = $state('');
    let addressMessage = $state('');
    let askPassword = $state(false);
    let newPassword = $state('');
    let repeatPassword = $state('');
    let undoing = $state(false);
    let serveError = $state('');

    const conflictCopies = $derived.by(() => {
        const copies: ConflictCopy[] = [];
        for (const character of DBState.db.characters ?? []) {
            for (const chat of character?.chats ?? []) {
                const mark = (chat as { syncConflict?: { at?: number } })?.syncConflict;
                const name = chat?.name?.trim() ?? '';
                if (!mark && !CONFLICT_SUFFIXES.some(suffix => name.endsWith(suffix))) continue;
                copies.push({ chaId: character.chaId, charName: character.name, chatId: chat.id, chatName: chat.name, at: mark?.at ?? null });
            }
        }
        return copies;
    });
    let lanBusy = $state(false);
    let syncing = $state(false);
    let searching = $state(false);
    let found = $state<Found[] | null>(null);
    let address = $state('');
    let password = $state('');
    let firstSync = $state<FirstSync>('adopt-remote');
    let pairing = $state(false);
    let message = $state<{ kind: 'error' | 'info', text: string } | null>(null);
    let timer: ReturnType<typeof setInterval> | null = null;

    const api = syncApi;

    async function refresh() {
        const [, lanState] = await Promise.all([refreshDeviceSync(), api('/api/sync/lan').catch(() => null)]);
        if (lanState?.ok) lan = lanState.data;
        lanLoaded = true;
        if (historyOpen) await loadHistory();
    }

    async function loadHistory() {
        const result = await api('/api/sync/history').catch(() => null);
        if (result?.ok && Array.isArray(result.data.entries)) history = result.data.entries;
    }

    function toggleHistory(event: Event) {
        historyOpen = (event.currentTarget as HTMLDetailsElement).open;
        if (historyOpen) void loadHistory();
    }

    async function addAddress(peer: Peer) {
        addressMessage = '';
        try {
            const result = await api(`/api/sync/peers/${encodeURIComponent(peer.id)}/urls`, { url: extraAddress.trim() });
            if (result.ok) {
                extraAddress = '';
                addingFor = null;
                await refresh();
                return;
            }
            addressMessage = result.data.code === 'OTHER_DEVICE' ? text.addAddressOther : `${text.addAddressFailed}: ${result.data.error ?? result.status}`;
        } catch (err) {
            addressMessage = `${text.addAddressFailed}: ${err instanceof Error ? err.message : String(err)}`;
        }
    }

    function describeProgress(p: SyncProgress) {
        const phase = text.phases[p.phase] ?? p.phase;
        if (p.phase === 'files' && p.total > 0) {
            const files = p.files ? ` · ${text.progressFiles(p.files.done, p.files.total)}` : '';
            return `${phase} ${p.percent}% (${text.progressBytes(formatBytes(p.done), formatBytes(p.total))}${files})`;
        }
        return `${phase} ${p.percent}%`;
    }

    // chat:<chaId>:<chatId> / char:<chaId> -> names, where this device has them.
    // The name the history kept is used when this device no longer has the item.
    function conflictName(id: string, kept?: string) {
        const [kind, chaId, chatId] = id.split(':');
        const character = DBState.db.characters.find(c => c?.chaId === chaId);
        if (kind === 'chat' && character) return `${character.name} · ${character.chats?.find(c => c?.id === chatId)?.name ?? kept ?? chatId}`;
        if (kind === 'char' && character) return character.name;
        return kept || id;
    }

    // Same kinds the server counts as conflicts (server/node/sync/server-sync.cjs ATTENTION_KINDS).
    const needsAttention = (kind: string) => kind === 'chat-copy-kept' || kind === 'edit-over-delete';

    // A readable line for one history conflict; unknown kinds keep the raw id and kind.
    function describeConflict(conflict: HistoryConflict, entry: HistoryEntry) {
        const label = text.conflictKinds[conflict.kind];
        if (!label) return `${conflictName(conflict.id, conflict.name)} (${conflict.kind})`;
        const [kind, key] = conflict.id.split(':');
        let what: string;
        if (kind === 'list' || kind === 'root') what = text.conflictTargets[key] ?? key;
        else if (kind === 'chats') what = text.conflictChats(DBState.db.characters.find(c => c?.chaId === key)?.name ?? key);
        else what = conflictName(conflict.id, conflict.name);
        // Automatic: which device's version it was settled on.
        const line = entry.mode === 'auto' && conflict.kind === 'newest-wins' && conflict.winner && !conflict.uncertain
            ? text.conflictSettled(what, conflict.winner)
            : label(what);
        return conflict.uncertain ? `${line} (${text.conflictUncertain})` : line;
    }

    function describeHistory(entry: HistoryEntry) {
        if (!entry.ok) {
            const stopped = entry.stoppedAt ? ` · ${text.historyStopped(text.phases[entry.stoppedAt.phase] ?? entry.stoppedAt.phase, entry.stoppedAt.percent)}` : '';
            return (entry.offline ? text.historyOffline : `${text.historyFailed}: ${entry.error ?? ''}`) + stopped;
        }
        const counts = text.historyCounts(entry.pulled, entry.pushed, entry.removedHere + entry.removedThere, (entry.files?.pulled ?? 0) + (entry.files?.pushed ?? 0));
        const parts = [counts || text.historyNoChange];
        if (entry.mode === 'auto') parts.unshift(text.historyAuto);
        if (entry.standby) parts.unshift(text.historyStandby);
        if (entry.conflictCount) parts.push(text.historyConflicts(entry.conflictCount));
        if (entry.uncertain) parts.push(text.historyUncertain(entry.uncertain));
        if (entry.durationMs !== null && entry.durationMs !== undefined) parts.push(text.historyDuration((entry.durationMs / 1000).toFixed(1)));
        return parts.join(' · ');
    }

    async function setLan(enabled: boolean) {
        lanBusy = true;
        serveError = '';
        try {
            const result = await api('/api/sync/lan', { enabled });
            if (result.ok) {
                lan = result.data;
                askPassword = false;
            } else if (result.data.code === 'PASSWORD_REQUIRED') {
                askPassword = true;
            } else {
                serveError = `${text.lanFailed}: ${result.data.error ?? ''}`;
            }
        } catch (err) {
            serveError = `${text.lanFailed}: ${err instanceof Error ? err.message : String(err)}`;
        } finally {
            lanBusy = false;
        }
    }

    // Same hashing and endpoint as the first-run password prompt
    // (nodeStorage runAuthCheck), so /api/login accepts it afterwards.
    async function setPasswordAndServe() {
        if (newPassword !== repeatPassword) {
            serveError = text.passwordMismatch;
            return;
        }
        lanBusy = true;
        serveError = '';
        try {
            const hashed = await fetch('/api/crypto', {
                method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: newPassword }),
            });
            if (!hashed.ok) throw new Error(`${hashed.status}`);
            const set = await fetch('/api/set_password', {
                method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: await hashed.text() }),
            });
            if (!set.ok) throw new Error(await set.text().catch(() => `${set.status}`));
        } catch (error) {
            serveError = `${text.passwordFailed}: ${error instanceof Error ? error.message : error}`;
            lanBusy = false;
            return;
        }
        newPassword = '';
        repeatPassword = '';
        await setLan(true);
    }

    function openCopy(copy: ConflictCopy) {
        const index = DBState.db.characters.findIndex(c => c?.chaId === copy.chaId);
        const character = DBState.db.characters[index];
        const chatIndex = character?.chats.findIndex(c => c?.id === copy.chatId) ?? -1;
        if (chatIndex < 0) return;
        character.chatPage = chatIndex;
        changeChar(index);
        settingsOpen.set(false);
    }

    async function deleteCopy(copy: ConflictCopy) {
        const index = DBState.db.characters.findIndex(c => c?.chaId === copy.chaId);
        const character = DBState.db.characters[index];
        if (!character) return;
        if (character.chats.length === 1) {
            notifyError(language.errors.onlyOneChat);
            return;
        }
        if (isChatIdGenerating(copy.chatId)) {
            notifyWarning(language.errors.deleteChatWhileGenerating);
            return;
        }
        if (!await alertConfirm(text.deleteCopyConfirm(copy.chatName))) return;
        const chatIndex = character.chats.findIndex(c => c?.id === copy.chatId);
        if (chatIndex < 0) return;
        const page = character.chatPage ?? 0;
        if (page === chatIndex) character.chatPage = 0;
        else if (page > chatIndex) character.chatPage = page - 1;
        character.chats.splice(chatIndex, 1);
        character.chats = character.chats;
        if (index === $selectedCharID) $ReloadGUIPointer += 1;
        trackCharacterForSave(character.chaId);
        void requestImmediateSave();
    }

    async function runUndo() {
        if (!await alertConfirm(text.undoConfirm)) return;
        undoing = true;
        try {
            const result = await api('/api/sync/undo', {});
            if (result.ok) {
                markSilentReload('sync');
                suppressUnloadPrompt();
                location.reload();
                return;
            }
            notifyError(`${text.undoFailed}: ${result.data.error ?? result.status}`);
        } catch (err) {
            notifyError(`${text.undoFailed}: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            undoing = false;
        }
    }

    async function search() {
        searching = true;
        message = null;
        try {
            const result = await api('/api/sync/discover', {});
            found = result.ok ? result.data.devices : [];
        } catch {
            found = [];
        } finally {
            searching = false;
        }
    }

    async function pair() {
        pairing = true;
        message = null;
        try {
            const result = await api('/api/sync/peers', { url: address.trim(), password, firstSync });
            if (result.ok) {
                password = '';
                address = '';
                found = null;
                message = { kind: 'info', text: text.paired };
                await refresh();
                // Reload only if this device's data was actually updated by the first sync.
                const rep = result.data?.report;
                const localChanged = firstSync === 'adopt-remote'
                    || (firstSync !== 'adopt-local' && (!rep || rep.pulled > 0 || rep.removedHere > 0 || (rep.files?.pulled ?? 0) > 0));
                if (localChanged) {
                    markSilentReload('sync');
                    suppressUnloadPrompt();
                    location.reload();
                }
                return;
            }
            if (result.data?.code === 'FIRST_SYNC_FAILED') {
                await refresh();
            }
            const reasons: Record<string, string> = {
                BAD_PASSWORD: text.errorPassword,
                NOT_A_DEVICE: text.errorNotDevice,
                PROTOCOL_MISMATCH: text.errorVersion,
            };
            message = { kind: 'error', text: reasons[result.data?.code] ?? `${text.errorPair}: ${result.data?.error ?? ''}` };
        } catch (err) {
            message = { kind: 'error', text: `${text.errorPair}: ${err instanceof Error ? err.message : String(err)}` };
        } finally {
            pairing = false;
        }
    }

    async function syncNow() {
        syncing = true;
        try {
            const result = await api('/api/sync/run', {});
            await refresh();
            if (result.data?.code === 'SYNC_PAUSED') notifyError(text.syncPausedNow);
            // A wait for the screens shows its reason under the button (waiting).
            // A sync by hand brings back a question put off with "later".
            else if (openQuestions(deviceSyncState.status).length > 0) openSyncQuestion();
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err));
        } finally {
            syncing = false;
        }
    }

    const paused = $derived(deviceSyncState.status?.paused ?? null);
    // Older servers report only `ask`.
    const syncMode = $derived(deviceSyncState.status?.mode ?? (deviceSyncState.status?.ask === false ? 'auto' : 'ask'));
    const waiting = $derived(standbyReason(deviceSyncState.status));
    const restingInbound = $derived((deviceSyncState.status?.inbound ?? []).filter(device => device.paused).map(device => device.name || device.id));
    let modeBusy = $state(false);
    async function setMode(mode: 'auto' | 'ask', relay?: boolean) {
        if (modeBusy) return;
        modeBusy = true;
        try {
            const result = await api('/api/sync/settings', { mode, relay });
            if (!result.ok) throw Error();
            await refresh();
        } catch { notifyError(text.relayError); }
        finally { modeBusy = false; }
    }

    async function remove(peer: Peer) {
        if (!await alertConfirm(text.removeConfirm(peer.name || peer.url))) return;
        try {
            await api(`/api/sync/peers/${encodeURIComponent(peer.id)}`, undefined, 'DELETE');
            await refresh();
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err));
        }
    }

    function describe(peer: Peer) {
        if (peer.state === 'offline') return text.stateOffline;
        if (peer.state === 'paused') return text.statePaused;
        if (peer.state === 'waiting') return text.stateAsking;
        if (peer.state === 'standby') {
            const there = peer.screens?.there ?? 'busy';
            return there !== 'ready' ? text.standbyShort('there', there === 'none' ? 'none' : 'busy') : text.standbyShort('here', 'busy');
        }
        if (peer.state === 'error') return `${text.stateError}: ${peer.lastError ?? ''}`;
        if (!peer.lastSyncAt) return text.stateWaiting;
        return `${text.stateSynced} ${new Date(peer.lastSyncAt).toLocaleString()}`;
    }

    onMount(() => {
        void refresh();
        timer = setInterval(() => {
            if (document.visibilityState === 'visible') void refresh();
        }, 5000);
    });
    onDestroy(() => {
        if (timer) clearInterval(timer);
    });
</script>


<div class="flex flex-col gap-6">
    <p class="text-sm text-textcolor2">{text.desc}</p>

    {#if !loaded}
        <div class="flex items-center justify-center py-8 text-textcolor2">
            <LoaderCircleIcon class="animate-spin" size={28} />
        </div>
    {:else}
        {#if paused}
            <ShAlert variant="info">
                {#snippet icon()}<InfoIcon />{/snippet}
                <div class="font-semibold">{text.pausedTitle}</div>
                <div>{text.pausedDesc} {text.pausedSince(new Date(paused.at).toLocaleString())}</div>
            </ShAlert>
        {/if}
        {#if openQuestions(deviceSyncState.status).length > 0}
            <ShButton variant="outline" className="self-start" onclick={() => openSyncQuestion()}>{text.questionBadge}</ShButton>
        {/if}

        <section class="flex flex-col gap-3">
            <h3 class="font-semibold">{text.devices}</h3>
            {#if peers.length === 0}
                <p class="text-sm text-textcolor2">{text.noDevices}</p>
            {/if}
            {#each peers as peer (peer.id)}
                <div class="flex flex-wrap items-center gap-2 bg-darkbg rounded-lg p-3 border border-darkborderc">
                    <div class="flex-1 basis-48 min-w-0">
                        <div class="truncate">{peer.name || peer.url}</div>
                        <div class="text-sm truncate {peer.state === 'error' ? 'text-draculared' : 'text-textcolor2'}">{describe(peer)}</div>
                        {#if progress?.peerId === peer.id}
                            <div class="text-sm text-textcolor2 truncate">{describeProgress(progress)}</div>
                            <div class="mt-1 h-1 w-full rounded bg-selected overflow-hidden">
                                <div class="h-full bg-primary" style:width="{progress.percent}%"></div>
                            </div>
                        {/if}
                        {#if peer.lastReport?.conflictCount}
                            <div class="text-sm text-yellow-400">{text.conflicts(peer.lastReport.conflictCount)}</div>
                        {/if}
                        {#if peer.lastReport?.diverged}
                            <div class="text-sm text-draculared">{text.diverged(peer.lastReport.diverged)}</div>
                        {/if}
                        {#if peer.lastReport?.skipped?.length}
                            <div class="text-sm text-yellow-400">{text.skippedCategories(peer.lastReport.skipped.join(', '))}</div>
                        {/if}
                        <SyncRoutes {peer} supported={typeof deviceSyncState.status?.relay === 'boolean'} />
                        {#if addingFor === peer.id}
                            <div class="mt-2 flex items-center gap-2">
                                <ShInput bind:value={extraAddress} placeholder="http://100.64.0.2:16100" />
                                <ShButton size="sm" onclick={() => addAddress(peer)} disabled={!extraAddress.trim()}>{text.addAddress}</ShButton>
                            </div>
                            {#if addressMessage}<div class="text-sm text-draculared">{addressMessage}</div>{/if}
                        {/if}
                    </div>
                    <ShButton size="sm" variant="ghost" onclick={() => { addingFor = addingFor === peer.id ? null : peer.id; addressMessage = ''; }}>{text.addAddress}</ShButton>
                    <ShButton size="icon" variant="ghost" onclick={() => remove(peer)} aria-label={text.remove}>
                        <Trash2Icon size={16} />
                    </ShButton>
                </div>
            {/each}
            {#if peers.length > 0}
                <ShButton onclick={syncNow} disabled={syncing || !!paused} className="self-start">
                    <RefreshCwIcon size={16} class={syncing ? 'animate-spin' : ''} />
                    {text.syncNow}
                </ShButton>
                {#if paused}
                    <p class="text-sm text-textcolor2">{text.syncPausedNow}</p>
                {:else if deviceSyncState.status?.offlineHalted}
                    <p class="text-xs text-textcolor2">
                        {DBState.db.language === 'ko'
                            ? '동기화할 기기를 찾지 못해 불필요한 탐색과 메모리 사용을 줄이려고 자동 탐색을 중단했습니다. 같은 네트워크에 연결된 뒤 「지금 동기화」를 누르면 바로 재개됩니다.'
                            : 'No paired device was found, so background search stopped to save memory. Connect both devices to the same network and press Sync now to resume.'}
                    </p>
                {/if}
            {/if}
            {#if waiting && !paused}
                <ShAlert variant="info">
                    {#snippet icon()}<InfoIcon />{/snippet}
                    <div data-testid="sync-standby">{text.standbyReason(waiting.peerName, waiting.side, waiting.why)}</div>
                </ShAlert>
            {/if}
            {#if restingInbound.length > 0}
                <p class="text-sm text-textcolor2">{text.inboundPaused(restingInbound.join(', '))}</p>
            {/if}
            {#if peers.length > 0 || inboundDevices > 0 || deviceSyncState.status?.otherScreens}
                <fieldset class="flex flex-col gap-2 text-sm" data-testid="sync-mode" disabled={modeBusy}>
                    <legend class="mb-1 font-semibold">{text.mode}</legend>
                    <label class="flex items-start gap-2">
                        <input type="radio" name="syncMode" value="auto" checked={syncMode === 'auto'} onchange={() => setMode('auto')} class="mt-1" />
                        <span>{text.modeAuto}<span class="block text-textcolor2">{text.modeAutoDesc}</span></span>
                    </label>
                    <label class="flex items-start gap-2">
                        <input type="radio" name="syncMode" value="ask" checked={syncMode === 'ask'} onchange={() => setMode('ask')} class="mt-1" />
                        <span>{text.modeAsk}<span class="block text-textcolor2">{text.modeAskDesc}</span></span>
                    </label>
                    {#if typeof deviceSyncState.status?.relay === 'boolean'}
                        <label class="flex items-start gap-2 border-t border-darkborderc pt-3 mt-1">
                            <input type="checkbox" class="mt-1" checked={deviceSyncState.status.relay}
                                onchange={event => setMode(syncMode, event.currentTarget.checked)} />
                            <span>{text.relayMode}<span class="block text-textcolor2">{text.relayDesc}</span></span>
                        </label>
                    {/if}
                </fieldset>
            {/if}
            {#if undo?.available}
                <ShButton variant="outline" onclick={runUndo} disabled={undoing} className="self-start">
                    {#if undoing}<LoaderCircleIcon class="animate-spin" size={16} />{:else}<Undo2Icon size={16} />{/if}
                    {text.undo}
                </ShButton>
                {#if undo.at}
                    <p class="text-sm text-textcolor2">{text.undoDesc(new Date(undo.at).toLocaleString())}</p>
                {/if}
            {/if}
            <details class="flex flex-col gap-2" ontoggle={toggleHistory}>
                <summary class="cursor-pointer font-semibold">{text.history}</summary>
                <label class="flex items-center gap-2 text-sm mt-2">
                    <input type="checkbox" bind:checked={historyAll} />
                    {text.historyShowAll}
                </label>
                {#if history !== null && shownHistory.length === 0}
                    <p class="text-sm text-textcolor2">{text.historyEmpty}</p>
                {/if}
                {#each shownHistory as entry, i (i)}
                    <div class="bg-darkbg rounded-lg p-2 border border-darkborderc text-sm mt-1">
                        <div class="truncate">
                            {new Date(entry.at).toLocaleString()} · {entry.peerName || entry.peerId}
                            {#if entry.direction === 'incoming'}<span class="text-textcolor2"> · {text.historyIncoming}</span>{/if}
                        </div>
                        <div class="truncate" class:text-textcolor2={entry.ok} class:text-draculared={!entry.ok && !entry.offline}>{describeHistory(entry)}</div>
                        {#each entry.conflicts.slice(0, 5) as conflict (conflict.id)}
                            <div class="text-xs truncate {needsAttention(conflict.kind) ? 'text-yellow-400' : 'text-textcolor2'}">{describeConflict(conflict, entry)}</div>
                        {/each}
                    </div>
                {/each}
            </details>
        </section>

        {#if conflictCopies.length > 0}
            <section class="flex flex-col gap-3">
                <h3 class="font-semibold">{text.conflictCopies}</h3>
                <p class="text-sm text-textcolor2">{text.conflictCopiesDesc}</p>
                {#each conflictCopies as copy (copy.chaId + copy.chatId)}
                    <div class="flex items-center gap-3 bg-darkbg rounded-lg p-3 border border-darkborderc">
                        <div class="flex-1 min-w-0">
                            <div class="truncate">{copy.chatName}</div>
                            <div class="text-sm text-textcolor2 truncate">{copy.charName}{copy.at ? ` · ${new Date(copy.at).toLocaleString()}` : ''}</div>
                        </div>
                        <ShButton size="sm" variant="outline" onclick={() => openCopy(copy)}>{text.open}</ShButton>
                        <ShButton size="icon" variant="ghost" onclick={() => deleteCopy(copy)} aria-label={text.deleteCopy}>
                            <Trash2Icon size={16} />
                        </ShButton>
                    </div>
                {/each}
            </section>
        {/if}

        <section class="flex flex-col gap-3">
            <h3 class="font-semibold">{text.add}</h3>
            <ShButton variant="outline" onclick={search} disabled={searching} className="self-start">
                {#if searching}<LoaderCircleIcon class="animate-spin" size={16} />{:else}<SearchIcon size={16} />{/if}
                {text.search}
            </ShButton>
            {#if found !== null}
                {#if found.length === 0}
                    <p class="text-sm text-textcolor2">{text.searchEmpty}</p>
                {/if}
                {#each found as device (device.deviceId)}
                    <button class="text-left bg-darkbg rounded-lg p-3 border border-darkborderc hover:border-borderc"
                        class:border-selected={address === device.url}
                        onclick={() => { address = device.url }}>
                        <div>{device.name || device.url}{device.paired ? ` · ${text.alreadyPaired}` : ''}</div>
                        <div class="text-sm text-textcolor2">{device.url}</div>
                    </button>
                {/each}
            {/if}
            <label class="flex flex-col gap-1 text-sm">
                {text.address}
                <ShInput bind:value={address} placeholder="http://192.168.0.10:16100" />
            </label>
            <label class="flex flex-col gap-1 text-sm">
                {text.password}
                <ShInput type="password" bind:value={password} autocomplete="off" />
            </label>
            <fieldset class="flex flex-col gap-2 text-sm">
                <legend class="mb-1">{text.firstSync}</legend>
                {#each firstSyncModes as mode (mode)}
                    <label class="flex items-start gap-2">
                        <input type="radio" name="firstSync" value={mode} bind:group={firstSync} class="mt-1" />
                        <span>{text.firstSyncModes[mode]}</span>
                    </label>
                {/each}
            </fieldset>
            {#if firstSync === 'adopt-remote' || firstSync === 'adopt-local'}
                <ShAlert variant="destructive">
                    {#snippet icon()}<TriangleAlertIcon />{/snippet}
                    {firstSync === 'adopt-remote' ? text.warnAdoptRemote : text.warnAdoptLocal}
                </ShAlert>
            {/if}
            <ShButton onclick={pair} disabled={pairing || !address.trim() || !password} className="self-start">
                {#if pairing}<LoaderCircleIcon class="animate-spin" size={16} />{/if}
                {text.pair}
            </ShButton>
            {#if message}
                <div class="text-sm" class:text-draculared={message.kind === 'error'} class:text-green-400={message.kind === 'info'}>{message.text}</div>
            {/if}
        </section>

        <section class="flex flex-col gap-3">
            <h3 class="font-semibold">{text.serve}</h3>
            <p class="text-sm text-textcolor2">{text.serveDesc(deviceName)}</p>
            {#if lan.enabled}
                <ShAlert variant="info">
                    {#snippet icon()}<InfoIcon />{/snippet}
                    {text.serveOn}
                    {#each lan.addresses as address (address.url)}
                        <SyncAddress url={address.url} kind={text.addressKinds[address.kind] ?? address.kind} />
                    {/each}
                </ShAlert>
                {#if inboundDevices > 0}
                    <p class="text-sm text-textcolor2">{text.inboundDevices(inboundDevices)}</p>
                {/if}
                <ShButton variant="outline" onclick={() => setLan(false)} disabled={lanBusy} className="self-start">{text.serveStop}</ShButton>
            {:else if askPassword}
                <div class="flex flex-col gap-3 bg-darkbg rounded-lg p-3 border border-darkborderc">
                    <div class="font-semibold">{text.passwordTitle}</div>
                    <p class="text-sm text-textcolor2">{text.passwordDesc}</p>
                    <label class="flex flex-col gap-1 text-sm">
                        {text.passwordNew}
                        <ShInput type="password" bind:value={newPassword} autocomplete="new-password" />
                    </label>
                    <label class="flex flex-col gap-1 text-sm">
                        {text.passwordRepeat}
                        <ShInput type="password" bind:value={repeatPassword} autocomplete="new-password" />
                    </label>
                    <div class="flex flex-wrap gap-2">
                        <ShButton onclick={setPasswordAndServe} disabled={lanBusy || !newPassword || !repeatPassword}>
                            {#if lanBusy}<LoaderCircleIcon class="animate-spin" size={16} />{/if}
                            {text.passwordSave}
                        </ShButton>
                        <ShButton variant="outline" disabled={lanBusy} onclick={() => { askPassword = false; newPassword = ''; repeatPassword = ''; serveError = ''; }}>
                            {language.cancel}
                        </ShButton>
                    </div>
                </div>
            {:else}
                <ShButton onclick={() => setLan(true)} disabled={lanBusy} className="self-start">{text.serveStart}</ShButton>
            {/if}
            {#if serveError}
                <div class="text-sm text-draculared">{serveError}</div>
            {/if}
            <div class="flex flex-col gap-1 bg-darkbg rounded-lg p-3 border border-darkborderc">
                <div class="font-semibold text-sm">{text.awayTitle}</div>
                {#if tailscaleAddresses.length > 0}
                    <p class="text-sm text-textcolor2">{text.awayTailscale}</p>
                    {#each tailscaleAddresses as address (address.url)}<div class="text-sm select-all">{address.url}</div>{/each}
                {:else if lan.tailscale}
                    <p class="text-sm text-textcolor2">{text.awayTailscaleOff}</p>
                {:else}
                    <p class="text-sm text-textcolor2">{text.awayNone}</p>
                {/if}
            </div>
        </section>
    {/if}
</div>
