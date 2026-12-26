<script lang="ts">
    // Pairing and status for device sync (server/rust/crates/server/src/sync).
    // Every call goes to this device's own embedded server; that server talks to the others.
    import { onDestroy, onMount } from "svelte";
    import SyncAddress from "./SyncAddress.svelte";
    import SyncRoutes from "./SyncRoutes.svelte";
    import { language } from "src/lang";
    import { flushSaves, requestImmediateSave, trackCharacterForSave } from "src/ts/globalApi.svelte";
    import { alertConfirm, notifyError, notifyWarning } from "src/ts/alert";
    import { isChatIdGenerating } from "src/ts/process/generationState";
    import { changeChar } from "src/ts/characters";
    import { DBState, ReloadGUIPointer, selectedCharID, settingsOpen } from "src/ts/stores.svelte";
    import {
        deviceSyncState,
        formatBytes,
        openQuestions,
        openSyncQuestion,
        refreshDeviceSync,
        standbyReason,
        syncApi,
        type SyncPeer,
        type SyncProgress,
    } from "src/ts/sync/deviceSyncStatus.svelte";
    import {
        defaultFirstSyncMode,
        describeSyncSetupError,
        normalizeSyncAddress,
        type FirstSyncMode,
        type SyncErrorDiagnosis,
    } from "src/ts/sync/syncSetupHelpers";
    import { markSilentReload } from "src/ts/sync/screenPresence.svelte";
    import { suppressUnloadPrompt } from "src/preload";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import ShInput from "src/lib/UI/GUI/ShInput.svelte";
    import ShAlert from "src/lib/UI/GUI/ShAlert.svelte";
    import {
        LoaderCircleIcon,
        InfoIcon,
        TriangleAlertIcon,
        RefreshCwIcon,
        Trash2Icon,
        SearchIcon,
        Undo2Icon,
        CheckCircle2Icon,
        EyeIcon,
        EyeOffIcon,
        RadioTowerIcon,
        WifiIcon,
    } from "@lucide/svelte";

    type Peer = SyncPeer;
    type Found = { deviceId: string; name: string; url: string; paired: boolean };
    type FirstSync = FirstSyncMode;
    type ConflictCopy = { chaId: string; charName: string; chatId: string; chatName: string; at: number | null };
    type HistoryEntry = {
        at: number;
        durationMs: number | null;
        peerId: string;
        peerName?: string;
        direction: "outgoing" | "incoming";
        ok: boolean;
        offline?: boolean;
        error: string | null;
        stoppedAt?: { phase: string; percent: number } | null;
        pulled: number;
        pushed: number;
        removedHere: number;
        removedThere: number;
        files: { pulled: number; pushed: number };
        conflictCount: number;
        conflicts: HistoryConflict[];
        changed: boolean;
        mode?: "auto" | "ask" | "first";
        uncertain?: number;
        standby?: { here: string; there: string };
    };
    type HistoryConflict = { id: string; kind: string; winner?: "local" | "remote"; name?: string; uncertain?: boolean };
    type ProbeState =
        | null
        | { status: "checking"; url: string }
        | { status: "ok"; url: string; name: string; ms: number; compatible: boolean; isSelf: boolean; paired: boolean }
        | { status: "error"; url: string; diagnosis: SyncErrorDiagnosis; ms?: number };

    const text = $derived(language.deviceSync);
    const ko = $derived(DBState.db.language === "ko");
    const firstSyncModes: FirstSync[] = ["adopt-remote", "adopt-local", "merge-local", "merge-remote"];
    const CONFLICT_SUFFIXES = ["(충돌 사본)", "(conflict copy)"];

    let lanLoaded = $state(false);
    const loaded = $derived(lanLoaded && deviceSyncState.status !== null);
    const deviceName = $derived(deviceSyncState.status?.name ?? "");
    const peers = $derived<Peer[]>(deviceSyncState.status?.peers ?? []);
    const undo = $derived(deviceSyncState.status?.undo ?? null);
    let lan = $state<{ enabled: boolean; port: number | null; addresses: { url: string; kind: string }[]; tailscale?: boolean }>({
        enabled: false,
        port: null,
        addresses: [],
    });
    const tailscaleAddresses = $derived(lan.addresses.filter((a) => a.kind === "tailscale"));
    const progress = $derived<SyncProgress | null>(deviceSyncState.status?.progress ?? null);
    const inboundDevices = $derived(deviceSyncState.status?.inboundDevices ?? 0);
    const isSyncingNow = $derived(Boolean(deviceSyncState.status?.syncing));

    let setupTab = $state<"connect" | "host">("connect");
    let setupTabInitialized = false;
    let autoSearched = false;

    let historyOpen = $state(false);
    let historyAll = $state(false);
    let history = $state<HistoryEntry[] | null>(null);
    const shownHistory = $derived((history ?? []).filter((entry) => historyAll || entry.changed));

    let addingFor = $state<string | null>(null);
    let extraAddress = $state("");
    let addressMessage = $state("");
    let askPassword = $state(false);
    let newPassword = $state("");
    let repeatPassword = $state("");
    let showNewPassword = $state(false);
    let undoing = $state(false);
    let serveError = $state("");

    const conflictCopies = $derived.by(() => {
        const copies: ConflictCopy[] = [];
        for (const character of DBState.db.characters ?? []) {
            for (const chat of character?.chats ?? []) {
                const mark = (chat as { syncConflict?: { at?: number } })?.syncConflict;
                const name = chat?.name?.trim() ?? "";
                if (!mark && !CONFLICT_SUFFIXES.some((suffix) => name.endsWith(suffix))) continue;
                copies.push({
                    chaId: character.chaId,
                    charName: character.name,
                    chatId: chat.id,
                    chatName: chat.name,
                    at: mark?.at ?? null,
                });
            }
        }
        return copies;
    });

    let lanBusy = $state(false);
    let syncing = $state(false);
    let searching = $state(false);
    let found = $state<Found[] | null>(null);
    let address = $state("");
    let password = $state("");
    let showPairPassword = $state(false);
    const recommendedFirstSync = $derived<FirstSync>(defaultFirstSyncMode(DBState.db.characters?.length ?? 0));
    let firstSync = $state<FirstSync>(defaultFirstSyncMode(DBState.db.characters?.length ?? 0));
    let userPickedFirstSync = false;
    let pairing = $state(false);
    let probe = $state<ProbeState>(null);
    let message = $state<{ kind: "error" | "info"; title: string; hints?: string[] } | null>(null);

    // Track an async first sync kicked off by `pair()` so we show live progress
    // on the peer card and cleanly reload once local data actually updates.
    let pendingAsyncPair = $state<{ peerId: string; peerName: string; mode: FirstSync; initialEpoch: number } | null>(null);
    let retryingFirstSyncFor = $state<string | null>(null);
    let pendingModeDrafts = $state<Record<string, FirstSync>>({});

    // Track transfer speed during active file sync.
    let speedSample = { peerId: "", bytes: 0, at: 0 };
    let transferBps = $state(0);

    const normalizedAddress = $derived(normalizeSyncAddress(address));

    $effect(() => {
        if (!userPickedFirstSync) {
            firstSync = recommendedFirstSync;
        }
    });

    $effect(() => {
        // Clear stale probe result when address text changes away from the probed URL.
        if (probe && normalizedAddress.url !== probe.url) {
            probe = null;
        }
    });

    $effect(() => {
        // Estimate live throughput for file transfers.
        const p = progress;
        if (!p || p.phase !== "files" || p.total <= 0) {
            speedSample = { peerId: "", bytes: 0, at: 0 };
            transferBps = 0;
            return;
        }
        const now = Date.now();
        if (speedSample.peerId !== p.peerId || p.done < speedSample.bytes || speedSample.at === 0) {
            speedSample = { peerId: p.peerId, bytes: p.done, at: now };
            transferBps = 0;
            return;
        }
        const dt = (now - speedSample.at) / 1000;
        if (dt >= 0.8 && p.done > speedSample.bytes) {
            transferBps = (p.done - speedSample.bytes) / dt;
            speedSample = { peerId: p.peerId, bytes: p.done, at: now };
        }
    });

    $effect(() => {
        // Watch async first sync completion and reload cleanly if local data changed.
        const tracked = pendingAsyncPair;
        const status = deviceSyncState.status;
        if (!tracked || !status) return;
        const peer = status.peers.find((p) => p.id === tracked.peerId);
        if (!peer) {
            pendingAsyncPair = null;
            return;
        }
        if (status.syncing || progress?.peerId === tracked.peerId) return;
        if (!peer.pendingFirstSync && peer.lastSyncAt && peer.state === "idle") {
            const localChanged =
                (typeof status.dataEpoch === "number" && status.dataEpoch > tracked.initialEpoch) ||
                tracked.mode === "adopt-remote";
            pendingAsyncPair = null;
            message = {
                kind: "info",
                title: ko
                    ? `${tracked.peerName || peer.name || peer.url}와(과) 첫 동기화를 완료했습니다.`
                    : `Finished initial sync with ${tracked.peerName || peer.name || peer.url}.`,
            };
            if (localChanged) {
                markSilentReload("sync");
                suppressUnloadPrompt();
                location.reload();
            }
        } else if (peer.state === "error" || peer.state === "offline") {
            pendingAsyncPair = null;
        }
    });

    let timer: ReturnType<typeof setTimeout> | null = null;
    let destroyed = false;

    const api = syncApi;

    function scheduleNextRefresh() {
        if (destroyed) return;
        if (timer) clearTimeout(timer);
        const delay = isSyncingNow || pendingAsyncPair ? 1000 : 5000;
        timer = setTimeout(async () => {
            if (destroyed) return;
            if (document.visibilityState === "visible") {
                await refresh();
            }
            scheduleNextRefresh();
        }, delay);
    }

    async function refresh() {
        const [, lanState] = await Promise.all([refreshDeviceSync(), api("/api/sync/lan").catch(() => null)]);
        if (lanState?.ok) lan = lanState.data;
        lanLoaded = true;
        if (!setupTabInitialized) {
            setupTabInitialized = true;
            // If this device is already hosting with inbound clients and no outbound peers, open Host tab.
            if (lan.enabled && peers.length === 0 && inboundDevices > 0) {
                setupTab = "host";
            }
        }
        if (!autoSearched && peers.length === 0 && setupTab === "connect") {
            autoSearched = true;
            void search();
        }
        if (historyOpen) await loadHistory();
    }

    async function loadHistory() {
        const result = await api("/api/sync/history").catch(() => null);
        if (result?.ok && Array.isArray(result.data.entries)) history = result.data.entries;
    }

    function toggleHistory(event: Event) {
        historyOpen = (event.currentTarget as HTMLDetailsElement).open;
        if (historyOpen) void loadHistory();
    }

    async function addAddress(peer: Peer) {
        addressMessage = "";
        const norm = normalizeSyncAddress(extraAddress);
        if (!norm.url) {
            addressMessage = ko ? "올바른 IP 또는 http(s) 주소를 입력하세요." : "Enter a valid IP or http(s) address.";
            return;
        }
        try {
            const result = await api(`/api/sync/peers/${encodeURIComponent(peer.id)}/urls`, { url: norm.url });
            if (result.ok) {
                extraAddress = "";
                addingFor = null;
                await refresh();
                return;
            }
            if (result.data.code === "OTHER_DEVICE") {
                addressMessage = text.addAddressOther;
            } else {
                const diag = describeSyncSetupError(result.data.code, result.data.error, ko);
                addressMessage = `${text.addAddressFailed}: ${diag.title}`;
            }
        } catch (err) {
            addressMessage = `${text.addAddressFailed}: ${err instanceof Error ? err.message : String(err)}`;
        }
    }

    function describeProgress(p: SyncProgress) {
        const phase = text.phases[p.phase] ?? p.phase;
        if (p.phase === "files" && p.total > 0) {
            const files = p.files ? ` · ${text.progressFiles(p.files.done, p.files.total)}` : "";
            const speed = transferBps > 64 * 1024 ? ` · ${formatBytes(transferBps)}/s` : "";
            return `${phase} ${p.percent}% (${text.progressBytes(formatBytes(p.done), formatBytes(p.total))}${files}${speed})`;
        }
        if (p.total > 1) {
            return `${phase} ${p.percent}% (${Math.round(p.done)} / ${Math.round(p.total)})`;
        }
        return `${phase} ${p.percent}%`;
    }

    function conflictName(id: string, kept?: string) {
        const [kind, chaId, chatId] = id.split(":");
        const character = DBState.db.characters.find((c) => c?.chaId === chaId);
        if (kind === "chat" && character) return `${character.name} · ${character.chats?.find((c) => c?.id === chatId)?.name ?? kept ?? chatId}`;
        if (kind === "char" && character) return character.name;
        return kept || id;
    }

    const needsAttention = (kind: string) => kind === "chat-copy-kept" || kind === "edit-over-delete";

    function describeConflict(conflict: HistoryConflict, entry: HistoryEntry) {
        const label = text.conflictKinds[conflict.kind];
        if (!label) return `${conflictName(conflict.id, conflict.name)} (${conflict.kind})`;
        const [kind, key] = conflict.id.split(":");
        let what: string;
        if (kind === "list" || kind === "root") what = text.conflictTargets[key] ?? key;
        else if (kind === "chats") what = text.conflictChats(DBState.db.characters.find((c) => c?.chaId === key)?.name ?? key);
        else what = conflictName(conflict.id, conflict.name);
        const line =
            entry.mode === "auto" && conflict.kind === "newest-wins" && conflict.winner && !conflict.uncertain
                ? text.conflictSettled(what, conflict.winner)
                : label(what);
        return conflict.uncertain ? `${line} (${text.conflictUncertain})` : line;
    }

    function describeHistory(entry: HistoryEntry) {
        if (!entry.ok) {
            const stopped = entry.stoppedAt ? ` · ${text.historyStopped(text.phases[entry.stoppedAt.phase] ?? entry.stoppedAt.phase, entry.stoppedAt.percent)}` : "";
            if (entry.offline) return text.historyOffline + stopped;
            const diag = describeSyncSetupError(undefined, entry.error ?? undefined, ko);
            return `${text.historyFailed}: ${diag.title}` + stopped;
        }
        const counts = text.historyCounts(
            entry.pulled,
            entry.pushed,
            entry.removedHere + entry.removedThere,
            (entry.files?.pulled ?? 0) + (entry.files?.pushed ?? 0),
        );
        const parts = [counts || text.historyNoChange];
        if (entry.mode === "auto") parts.unshift(text.historyAuto);
        if (entry.standby) parts.unshift(text.historyStandby);
        if (entry.conflictCount) parts.push(text.historyConflicts(entry.conflictCount));
        if (entry.uncertain) parts.push(text.historyUncertain(entry.uncertain));
        if (entry.durationMs !== null && entry.durationMs !== undefined) parts.push(text.historyDuration((entry.durationMs / 1000).toFixed(1)));
        return parts.join(" · ");
    }

    async function setLan(enabled: boolean) {
        lanBusy = true;
        serveError = "";
        try {
            const result = await api("/api/sync/lan", { enabled });
            if (result.ok) {
                lan = result.data;
                askPassword = false;
            } else if (result.data.code === "PASSWORD_REQUIRED") {
                askPassword = true;
            } else {
                serveError = `${text.lanFailed}: ${result.data.error ?? ""}`;
            }
        } catch (err) {
            serveError = `${text.lanFailed}: ${err instanceof Error ? err.message : String(err)}`;
        } finally {
            lanBusy = false;
        }
    }

    async function setPasswordAndServe() {
        if (newPassword !== repeatPassword) {
            serveError = text.passwordMismatch;
            return;
        }
        lanBusy = true;
        serveError = "";
        try {
            const hashed = await fetch("/api/crypto", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ data: newPassword }),
            });
            if (!hashed.ok) throw new Error(`${hashed.status}`);
            const set = await fetch("/api/set_password", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ password: await hashed.text() }),
            });
            if (!set.ok) throw new Error(await set.text().catch(() => `${set.status}`));
        } catch (error) {
            serveError = `${text.passwordFailed}: ${error instanceof Error ? error.message : error}`;
            lanBusy = false;
            return;
        }
        newPassword = "";
        repeatPassword = "";
        await setLan(true);
    }

    function openCopy(copy: ConflictCopy) {
        const index = DBState.db.characters.findIndex((c) => c?.chaId === copy.chaId);
        const character = DBState.db.characters[index];
        const chatIndex = character?.chats.findIndex((c) => c?.id === copy.chatId) ?? -1;
        if (chatIndex < 0) return;
        character.chatPage = chatIndex;
        changeChar(index);
        settingsOpen.set(false);
    }

    async function deleteCopy(copy: ConflictCopy) {
        const index = DBState.db.characters.findIndex((c) => c?.chaId === copy.chaId);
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
        if (!(await alertConfirm(text.deleteCopyConfirm(copy.chatName)))) return;
        const chatIndex = character.chats.findIndex((c) => c?.id === copy.chatId);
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
        if (!(await alertConfirm(text.undoConfirm))) return;
        undoing = true;
        try {
            const result = await api("/api/sync/undo", {});
            if (result.ok) {
                markSilentReload("sync");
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
        try {
            const result = await api("/api/sync/discover", {});
            found = result.ok ? result.data.devices : [];
        } catch {
            found = [];
        } finally {
            searching = false;
        }
    }

    async function probeTarget(targetUrl?: string) {
        const url = targetUrl ?? normalizedAddress.url;
        if (!url) return;
        probe = { status: "checking", url };
        try {
            const result = await api("/api/sync/probe", { url });
            if (normalizedAddress.url !== url && targetUrl === undefined) return;
            if (result.ok && result.data?.ok) {
                probe = {
                    status: "ok",
                    url,
                    name: result.data.name || url,
                    ms: Math.round(Number(result.data.ms ?? 0)),
                    compatible: result.data.compatible !== false,
                    isSelf: Boolean(result.data.isSelf),
                    paired: Boolean(result.data.paired),
                };
            } else {
                probe = {
                    status: "error",
                    url,
                    diagnosis: describeSyncSetupError(result.data?.code, result.data?.error, ko),
                    ms: typeof result.data?.ms === "number" ? Math.round(result.data.ms) : undefined,
                };
            }
        } catch (err) {
            probe = {
                status: "error",
                url,
                diagnosis: describeSyncSetupError(undefined, err instanceof Error ? err.message : String(err), ko),
            };
        }
    }

    function pickDiscovered(device: Found) {
        address = device.url;
        message = null;
        void probeTarget(device.url);
    }

    async function pair() {
        const norm = normalizedAddress;
        if (!norm.url) {
            message = {
                kind: "error",
                title: ko ? "올바른 상대 기기 IP 또는 주소를 입력해 주세요." : "Enter a valid address or IP for the other device.",
            };
            return;
        }
        pairing = true;
        message = null;
        const chosenMode = firstSync;
        const initialEpoch = typeof deviceSyncState.status?.dataEpoch === "number" ? deviceSyncState.status.dataEpoch : 0;
        try {
            // Flush all pending local edits to the server before initial sync so nothing is missed.
            if (!(await flushSaves())) {
                message = {
                    kind: "error",
                    title: ko
                        ? "최근 변경사항 저장을 마치지 못해 동기화를 시작하지 않았어요. 잠시 후 다시 시도해 주세요."
                        : "Could not finish saving recent edits before syncing. Please try again in a moment.",
                };
                return;
            }
            const result = await api("/api/sync/peers", {
                url: norm.url,
                password,
                firstSync: chosenMode,
                asyncFirstSync: true,
            });
            if (result.ok) {
                const peerId: string | undefined = result.data?.peer?.id;
                const peerName: string = result.data?.peer?.name || norm.url;
                password = "";
                address = "";
                probe = null;
                found = null;
                if (result.data?.started && peerId) {
                    pendingAsyncPair = { peerId, peerName, mode: chosenMode, initialEpoch };
                    message = {
                        kind: "info",
                        title: ko
                            ? `${peerName} 등록 완료! 위 「등록된 기기」에서 첫 동기화가 실시간으로 진행 중입니다.`
                            : `Paired with ${peerName}! Initial sync is now running in Paired devices above.`,
                    };
                    await refresh();
                    scheduleNextRefresh();
                    return;
                }
                // Fallback for older servers that don't support asyncFirstSync.
                message = { kind: "info", title: text.paired };
                await refresh();
                const rep = result.data?.report;
                const localChanged =
                    chosenMode === "adopt-remote" ||
                    (chosenMode !== "adopt-local" && (!rep || rep.pulled > 0 || rep.removedHere > 0 || (rep.files?.pulled ?? 0) > 0));
                if (localChanged) {
                    markSilentReload("sync");
                    suppressUnloadPrompt();
                    location.reload();
                }
                return;
            }
            if (result.data?.code === "FIRST_SYNC_FAILED") {
                await refresh();
            }
            const diag = describeSyncSetupError(result.data?.code, result.data?.error, ko);
            message = { kind: "error", title: diag.title, hints: diag.hints };
        } catch (err) {
            const diag = describeSyncSetupError(undefined, err instanceof Error ? err.message : String(err), ko);
            message = { kind: "error", title: diag.title, hints: diag.hints };
        } finally {
            pairing = false;
        }
    }

    async function retryFirstSync(peer: Peer) {
        const mode = pendingModeDrafts[peer.id] ?? peer.pendingFirstSync ?? recommendedFirstSync;
        retryingFirstSyncFor = peer.id;
        const initialEpoch = typeof deviceSyncState.status?.dataEpoch === "number" ? deviceSyncState.status.dataEpoch : 0;
        try {
            if (!(await flushSaves())) {
                notifyWarning(ko
                    ? "최근 변경사항 저장을 마치지 못해 첫 동기화를 시작하지 않았어요. 잠시 후 다시 시도해 주세요."
                    : "Could not finish saving recent edits before starting initial sync.");
                return;
            }
            const result = await api(`/api/sync/peers/${encodeURIComponent(peer.id)}/first-sync`, { firstSync: mode });
            if (!result.ok) {
                const diag = describeSyncSetupError(result.data?.code, result.data?.error, ko);
                notifyError(diag.title);
                return;
            }
            pendingAsyncPair = { peerId: peer.id, peerName: peer.name || peer.url, mode, initialEpoch };
            await refresh();
            scheduleNextRefresh();
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err));
        } finally {
            retryingFirstSyncFor = null;
        }
    }

    async function syncNow() {
        syncing = true;
        try {
            if (!(await flushSaves())) {
                notifyWarning(ko
                    ? "최근 변경사항 저장을 마치지 못해 동기화를 시작하지 않았어요. 잠시 후 다시 시도해 주세요."
                    : "Could not finish saving recent edits before syncing.");
                return;
            }
            const result = await api("/api/sync/run", {});
            await refresh();
            if (result.data?.code === "SYNC_PAUSED") notifyError(text.syncPausedNow);
            else if (openQuestions(deviceSyncState.status).length > 0) openSyncQuestion();
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err));
        } finally {
            syncing = false;
        }
    }

    const paused = $derived(deviceSyncState.status?.paused ?? null);
    const syncMode = $derived(deviceSyncState.status?.mode ?? (deviceSyncState.status?.ask === false ? "auto" : "ask"));
    const waiting = $derived(standbyReason(deviceSyncState.status));
    const restingInbound = $derived((deviceSyncState.status?.inbound ?? []).filter((d) => d.paused).map((d) => d.name || d.id));
    let modeBusy = $state(false);

    async function setMode(mode: "auto" | "ask", relay?: boolean) {
        if (modeBusy) return;
        modeBusy = true;
        try {
            const result = await api("/api/sync/settings", { mode, relay });
            if (!result.ok) throw Error();
            await refresh();
        } catch {
            notifyError(text.relayError);
        } finally {
            modeBusy = false;
        }
    }

    async function remove(peer: Peer) {
        if (!(await alertConfirm(text.removeConfirm(peer.name || peer.url)))) return;
        try {
            await api(`/api/sync/peers/${encodeURIComponent(peer.id)}`, undefined, "DELETE");
            if (pendingAsyncPair?.peerId === peer.id) pendingAsyncPair = null;
            await refresh();
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err));
        }
    }

    function describePeerState(peer: Peer) {
        if (progress?.peerId === peer.id) return describeProgress(progress);
        if (peer.state === "offline") return text.stateOffline;
        if (peer.state === "paused") return text.statePaused;
        if (peer.state === "waiting") return text.stateAsking;
        if (peer.state === "standby") {
            const there = peer.screens?.there ?? "busy";
            return there !== "ready" ? text.standbyShort("there", there === "none" ? "none" : "busy") : text.standbyShort("here", "busy");
        }
        if (peer.state === "error") {
            const diag = describeSyncSetupError(undefined, peer.lastError ?? undefined, ko);
            return `${text.stateError}: ${diag.title}`;
        }
        if (!peer.lastSyncAt) return text.stateWaiting;
        return `${text.stateSynced} ${new Date(peer.lastSyncAt).toLocaleString()}`;
    }

    function peerErrorHints(peer: Peer): string[] {
        if (peer.state !== "error" || !peer.lastError) return [];
        return describeSyncSetupError(undefined, peer.lastError, ko).hints;
    }

    onMount(() => {
        void refresh().finally(scheduleNextRefresh);
    });
    onDestroy(() => {
        destroyed = true;
        if (timer) clearTimeout(timer);
    });
</script>

<div class="flex flex-col gap-5">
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

        {#if peers.length > 0 || inboundDevices > 0 || undo?.available || conflictCopies.length > 0}
            <section class="flex flex-col gap-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h3 class="font-semibold">{text.devices}</h3>
                    {#if peers.length > 0}
                        <ShButton size="sm" onclick={syncNow} disabled={syncing || isSyncingNow || !!paused}>
                            <RefreshCwIcon size={15} class={syncing || isSyncingNow ? "animate-spin" : ""} />
                            {isSyncingNow ? (ko ? "동기화 중…" : "Syncing…") : text.syncNow}
                        </ShButton>
                    {/if}
                </div>

                {#if peers.length === 0}
                    <p class="text-sm text-textcolor2">
                        {inboundDevices > 0
                            ? text.inboundDevices(inboundDevices)
                            : text.noDevices}
                    </p>
                {/if}

                {#each peers as peer (peer.id)}
                    {@const hints = peerErrorHints(peer)}
                    {@const activeProgress = progress?.peerId === peer.id ? progress : null}
                    <div class="flex flex-col gap-2 bg-darkbg rounded-xl p-3.5 border border-darkborderc">
                        <div class="flex flex-wrap items-start gap-2">
                            <div class="flex-1 basis-48 min-w-0">
                                <div class="flex items-center gap-2">
                                    <span
                                        class="inline-block w-2 h-2 rounded-full shrink-0 {activeProgress
                                            ? 'bg-primary animate-pulse'
                                            : peer.state === 'error'
                                              ? 'bg-draculared'
                                              : peer.state === 'offline' || peer.state === 'paused'
                                                ? 'bg-textcolor2/50'
                                                : 'bg-emerald-400'}"
                                    ></span>
                                    <span class="font-medium truncate">{peer.name || peer.url}</span>
                                    {#if peer.pendingFirstSync}
                                        <span class="text-xs px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 shrink-0">
                                            {ko ? "첫 동기화 대기" : "Initial sync pending"}
                                        </span>
                                    {/if}
                                </div>
                                <div class="text-sm mt-0.5 {peer.state === 'error' ? 'text-draculared' : 'text-textcolor2'}">
                                    {describePeerState(peer)}
                                </div>
                                {#if activeProgress}
                                    <div class="mt-2 h-1.5 w-full rounded-full bg-selected overflow-hidden">
                                        <div
                                            class="h-full bg-primary transition-[width] duration-200"
                                            style:width="{Math.max(4, activeProgress.percent)}%"
                                        ></div>
                                    </div>
                                {/if}
                                {#if hints.length > 0 && !activeProgress}
                                    <ul class="mt-1.5 list-disc pl-4 text-xs text-textcolor2 space-y-0.5">
                                        {#each hints as hint}
                                            <li>{hint}</li>
                                        {/each}
                                    </ul>
                                {/if}
                                {#if peer.lastReport?.conflictCount}
                                    <div class="text-sm text-yellow-400 mt-1">{text.conflicts(peer.lastReport.conflictCount)}</div>
                                {/if}
                                {#if peer.lastReport?.diverged}
                                    <div class="text-sm text-draculared mt-1">{text.diverged(peer.lastReport.diverged)}</div>
                                {/if}
                                {#if peer.lastReport?.skipped?.length}
                                    <div class="text-sm text-yellow-400 mt-1">{text.skippedCategories(peer.lastReport.skipped.join(", "))}</div>
                                {/if}
                            </div>
                            <div class="flex items-center gap-1 shrink-0">
                                <ShButton
                                    size="sm"
                                    variant="ghost"
                                    onclick={() => {
                                        addingFor = addingFor === peer.id ? null : peer.id;
                                        addressMessage = "";
                                    }}
                                >
                                    {text.addAddress}
                                </ShButton>
                                <ShButton size="icon" variant="ghost" onclick={() => remove(peer)} aria-label={text.remove}>
                                    <Trash2Icon size={16} />
                                </ShButton>
                            </div>
                        </div>

                        {#if peer.pendingFirstSync && !activeProgress}
                            <div class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 flex flex-col gap-2 text-xs">
                                <div class="font-medium text-amber-200">
                                    {ko
                                        ? "첫 동기화가 아직 끝나지 않았습니다. 병합 방식을 고르고 바로 이어서 진행할 수 있어요."
                                        : "Initial sync has not completed yet. Pick a merge mode and resume right away."}
                                </div>
                                <div class="flex flex-wrap items-center gap-2">
                                    <select
                                        class="flex-1 min-w-44 bg-bgcolor rounded border border-darkborderc px-2 py-1.5 text-xs"
                                        value={pendingModeDrafts[peer.id] ?? peer.pendingFirstSync}
                                        onchange={(e) => {
                                            pendingModeDrafts = { ...pendingModeDrafts, [peer.id]: e.currentTarget.value as FirstSync };
                                        }}
                                    >
                                        {#each firstSyncModes as m (m)}
                                            <option value={m}>{text.firstSyncModes[m]}</option>
                                        {/each}
                                    </select>
                                    <ShButton
                                        size="sm"
                                        disabled={retryingFirstSyncFor === peer.id || isSyncingNow || !!paused}
                                        onclick={() => retryFirstSync(peer)}
                                    >
                                        {#if retryingFirstSyncFor === peer.id}
                                            <LoaderCircleIcon size={14} class="animate-spin" />
                                        {:else}
                                            <RefreshCwIcon size={14} />
                                        {/if}
                                        {ko ? "첫 동기화 다시 시도" : "Retry initial sync"}
                                    </ShButton>
                                </div>
                            </div>
                        {/if}

                        <SyncRoutes {peer} supported={typeof deviceSyncState.status?.relay === "boolean"} />

                        {#if addingFor === peer.id}
                            <div class="mt-1 flex items-center gap-2">
                                <ShInput bind:value={extraAddress} placeholder="100.64.0.2 또는 http://192.168.0.10:16100" />
                                <ShButton size="sm" onclick={() => addAddress(peer)} disabled={!extraAddress.trim()}>{text.addAddress}</ShButton>
                            </div>
                            {#if addressMessage}<div class="text-xs text-draculared">{addressMessage}</div>{/if}
                        {/if}
                    </div>
                {/each}

                {#if paused && peers.length > 0}
                    <p class="text-sm text-textcolor2">{text.syncPausedNow}</p>
                {:else if deviceSyncState.status?.offlineHalted && peers.length > 0}
                    <p class="text-xs text-textcolor2">
                        {ko
                            ? "동기화할 기기를 찾지 못해 불필요한 탐색과 메모리 사용을 줄이려고 자동 탐색을 중단했습니다. 같은 네트워크에 연결된 뒤 「지금 동기화」를 누르면 바로 재개됩니다."
                            : "No paired device was found, so background search stopped to save memory. Connect both devices to the same network and press Sync now to resume."}
                    </p>
                {/if}

                {#if waiting && !paused}
                    <ShAlert variant="info">
                        {#snippet icon()}<InfoIcon />{/snippet}
                        <div data-testid="sync-standby">{text.standbyReason(waiting.peerName, waiting.side, waiting.why)}</div>
                    </ShAlert>
                {/if}

                {#if restingInbound.length > 0}
                    <p class="text-sm text-textcolor2">{text.inboundPaused(restingInbound.join(", "))}</p>
                {/if}

                {#if peers.length > 0 || inboundDevices > 0 || deviceSyncState.status?.otherScreens}
                    <fieldset class="flex flex-col gap-2 text-sm pt-1" data-testid="sync-mode" disabled={modeBusy}>
                        <legend class="mb-1 font-semibold">{text.mode}</legend>
                        <label class="flex items-start gap-2">
                            <input type="radio" name="syncMode" value="auto" checked={syncMode === "auto"} onchange={() => setMode("auto")} class="mt-1" />
                            <span>{text.modeAuto}<span class="block text-textcolor2">{text.modeAutoDesc}</span></span>
                        </label>
                        <label class="flex items-start gap-2">
                            <input type="radio" name="syncMode" value="ask" checked={syncMode === "ask"} onchange={() => setMode("ask")} class="mt-1" />
                            <span>{text.modeAsk}<span class="block text-textcolor2">{text.modeAskDesc}</span></span>
                        </label>
                        {#if typeof deviceSyncState.status?.relay === "boolean"}
                            <label class="flex items-start gap-2 border-t border-darkborderc pt-3 mt-1">
                                <input
                                    type="checkbox"
                                    class="mt-1"
                                    checked={deviceSyncState.status.relay}
                                    onchange={(event) => setMode(syncMode, event.currentTarget.checked)}
                                />
                                <span>{text.relayMode}<span class="block text-textcolor2">{text.relayDesc}</span></span>
                            </label>
                        {/if}
                    </fieldset>
                {/if}

                {#if undo?.available}
                    <div class="flex flex-col gap-1">
                        <ShButton variant="outline" onclick={runUndo} disabled={undoing} className="self-start">
                            {#if undoing}<LoaderCircleIcon class="animate-spin" size={16} />{:else}<Undo2Icon size={16} />{/if}
                            {text.undo}
                        </ShButton>
                        {#if undo.at}
                            <p class="text-xs text-textcolor2">{text.undoDesc(new Date(undo.at).toLocaleString())}</p>
                        {/if}
                    </div>
                {/if}

                <details class="flex flex-col gap-2" ontoggle={toggleHistory}>
                    <summary class="cursor-pointer font-semibold text-sm">{text.history}</summary>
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
                                {#if entry.direction === "incoming"}<span class="text-textcolor2"> · {text.historyIncoming}</span>{/if}
                            </div>
                            <div class="truncate" class:text-textcolor2={entry.ok} class:text-draculared={!entry.ok && !entry.offline}>
                                {describeHistory(entry)}
                            </div>
                            {#each entry.conflicts.slice(0, 5) as conflict (conflict.id)}
                                <div class="text-xs truncate {needsAttention(conflict.kind) ? 'text-yellow-400' : 'text-textcolor2'}">
                                    {describeConflict(conflict, entry)}
                                </div>
                            {/each}
                        </div>
                    {/each}
                </details>
            </section>
        {/if}

        {#if conflictCopies.length > 0}
            <section class="flex flex-col gap-3">
                <h3 class="font-semibold">{text.conflictCopies}</h3>
                <p class="text-sm text-textcolor2">{text.conflictCopiesDesc}</p>
                {#each conflictCopies as copy (copy.chaId + copy.chatId)}
                    <div class="flex items-center gap-3 bg-darkbg rounded-lg p-3 border border-darkborderc">
                        <div class="flex-1 min-w-0">
                            <div class="truncate">{copy.chatName}</div>
                            <div class="text-sm text-textcolor2 truncate">
                                {copy.charName}{copy.at ? ` · ${new Date(copy.at).toLocaleString()}` : ""}
                            </div>
                        </div>
                        <ShButton size="sm" variant="outline" onclick={() => openCopy(copy)}>{text.open}</ShButton>
                        <ShButton size="icon" variant="ghost" onclick={() => deleteCopy(copy)} aria-label={text.deleteCopy}>
                            <Trash2Icon size={16} />
                        </ShButton>
                    </div>
                {/each}
            </section>
        {/if}

        <!-- Guided Two-Device Setup Panel: puts Host & Connect side-by-side instead of burying Host at the bottom -->
        <section class="flex flex-col gap-3 rounded-xl border border-darkborderc bg-darkbg/50 p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="font-semibold">
                    {ko ? "새 기기 연결 설정" : "Connect a New Device"}
                </h3>
                <span class="text-xs text-textcolor2">
                    {ko ? "한쪽에서 「연결 받기」를 켜고, 다른 쪽에서 연결하세요." : "Turn on Host on one device, then connect from the other."}
                </span>
            </div>

            <div class="grid grid-cols-2 gap-2" role="tablist">
                <button
                    type="button"
                    role="tab"
                    aria-selected={setupTab === "connect"}
                    class="flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors {setupTab === 'connect'
                        ? 'border-primary bg-primary/15 text-textcolor'
                        : 'border-darkborderc bg-darkbg text-textcolor2 hover:border-borderc'}"
                    onclick={() => {
                        setupTab = "connect";
                        if (found === null && !searching) void search();
                    }}
                >
                    <SearchIcon size={15} />
                    <span>{ko ? "다른 기기 연결하기" : "Connect to a device"}</span>
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={setupTab === "host"}
                    class="flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors {setupTab === 'host'
                        ? 'border-primary bg-primary/15 text-textcolor'
                        : 'border-darkborderc bg-darkbg text-textcolor2 hover:border-borderc'}"
                    onclick={() => {
                        setupTab = "host";
                    }}
                >
                    <WifiIcon size={15} />
                    <span>{ko ? "이 기기 연결 받기" : "Let devices connect"}</span>
                    {#if lan.enabled}
                        <span class="inline-block w-2 h-2 rounded-full bg-emerald-400" title={ko ? "켜짐" : "On"}></span>
                    {/if}
                </button>
            </div>

            {#if setupTab === "connect"}
                <div class="flex flex-col gap-3 pt-1">
                    <!-- Auto-discovery strip -->
                    <div class="flex flex-col gap-2">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="text-xs font-medium text-textcolor2">
                                {ko ? "같은 Wi-Fi의 기기 (자동 탐색)" : "Devices on this Wi-Fi (auto-discovery)"}
                            </span>
                            <ShButton size="sm" variant="outline" onclick={search} disabled={searching}>
                                {#if searching}<LoaderCircleIcon class="animate-spin" size={14} />{:else}<SearchIcon size={14} />{/if}
                                {searching ? (ko ? "찾는 중…" : "Searching…") : (ko ? "다시 찾기" : text.search)}
                            </ShButton>
                        </div>

                        {#if found !== null}
                            {#if found.length === 0}
                                <div class="rounded-lg border border-darkborderc bg-bgcolor/60 px-3 py-2 text-xs text-textcolor2">
                                    {ko
                                        ? "자동으로 찾은 기기가 없습니다. 상대 기기에서 「이 기기 연결 받기」가 켜져 있는지 확인하거나, 아래에 IP 주소(또는 Tailscale 주소)를 직접 입력하세요."
                                        : text.searchEmpty}
                                </div>
                            {:else}
                                <div class="flex flex-col gap-1.5">
                                    {#each found as device (device.deviceId)}
                                        <button
                                            type="button"
                                            class="text-left bg-bgcolor rounded-lg p-2.5 border transition-colors hover:border-primary/70 {normalizedAddress.url === device.url
                                                ? 'border-primary bg-primary/10'
                                                : 'border-darkborderc'}"
                                            onclick={() => pickDiscovered(device)}
                                        >
                                            <div class="flex items-center justify-between gap-2">
                                                <span class="font-medium text-sm truncate">
                                                    {device.name || device.url}
                                                    {#if device.paired}
                                                        <span class="text-xs text-textcolor2 font-normal"> · {text.alreadyPaired}</span>
                                                    {/if}
                                                </span>
                                                <span class="text-xs text-primary shrink-0">{ko ? "선택" : "Select"}</span>
                                            </div>
                                            <div class="text-xs text-textcolor2 font-mono">{device.url}</div>
                                        </button>
                                    {/each}
                                </div>
                            {/if}
                        {/if}
                    </div>

                    <!-- Address input + normalization preview + pre-flight probe -->
                    <div class="flex flex-col gap-1.5 text-sm">
                        <label for="sync-peer-address" class="font-medium">{text.address}</label>
                        <div class="flex flex-wrap items-center gap-2">
                            <div class="flex-1 min-w-48">
                                <ShInput
                                    id="sync-peer-address"
                                    bind:value={address}
                                    placeholder={ko ? "192.168.0.10 또는 http://192.168.0.10:16100" : "192.168.0.10 or http://192.168.0.10:16100"}
                                />
                            </div>
                            <ShButton
                                size="sm"
                                variant="outline"
                                disabled={!normalizedAddress.url || probe?.status === "checking"}
                                onclick={() => probeTarget()}
                            >
                                {#if probe?.status === "checking"}
                                    <LoaderCircleIcon size={14} class="animate-spin" />
                                {:else}
                                    <RadioTowerIcon size={14} />
                                {/if}
                                {ko ? "연결 확인" : "Test"}
                            </ShButton>
                        </div>

                        {#if normalizedAddress.warning === "browser-server-port" && normalizedAddress.suggestedUrl}
                            <div class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                                <span>
                                    {ko
                                        ? "6137 포트는 「휴대폰 서버」용입니다. 두 기기 동기화는 기본 포트 16100을 사용합니다."
                                        : "Port 6137 is for Phone Server. Two-Device Sync uses port 16100 by default."}
                                </span>
                                <ShButton
                                    size="xs"
                                    variant="outline"
                                    onclick={() => {
                                        if (normalizedAddress.suggestedUrl) {
                                            address = normalizedAddress.suggestedUrl;
                                            void probeTarget(normalizedAddress.suggestedUrl);
                                        }
                                    }}
                                >
                                    {ko ? "16100 포트로 바꾸기" : "Switch to :16100"}
                                </ShButton>
                            </div>
                        {:else if normalizedAddress.changed && normalizedAddress.url}
                            <div class="text-xs text-textcolor2 font-mono">
                                {ko ? "적용될 주소:" : "Resolved URL:"} {normalizedAddress.url}
                            </div>
                        {:else if address.trim() && normalizedAddress.warning === "invalid"}
                            <div class="text-xs text-draculared">
                                {ko ? "주소 형식이 올바르지 않습니다. 예: 192.168.0.10 또는 http://192.168.0.10:16100" : "Invalid address. Example: 192.168.0.10 or http://192.168.0.10:16100"}
                            </div>
                        {/if}

                        {#if probe?.status === "ok"}
                            <div
                                class="rounded-lg border px-3 py-2 text-xs flex items-center gap-2 {probe.isSelf || !probe.compatible
                                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'}"
                            >
                                {#if probe.isSelf || !probe.compatible}
                                    <TriangleAlertIcon size={14} class="shrink-0" />
                                {:else}
                                    <CheckCircle2Icon size={14} class="shrink-0" />
                                {/if}
                                <span>
                                    {#if probe.isSelf}
                                        {ko ? "이 기기 자신의 주소입니다. 상대 기기의 주소를 입력해 주세요." : "This address belongs to this device."}
                                    {:else if !probe.compatible}
                                        {text.errorVersion}
                                    {:else}
                                        {ko
                                            ? `연결 가능 · ${probe.name} (${probe.ms} ms)${probe.paired ? " · 이미 등록됨" : ""}`
                                            : `Reachable · ${probe.name} (${probe.ms} ms)${probe.paired ? " · already paired" : ""}`}
                                    {/if}
                                </span>
                            </div>
                        {:else if probe?.status === "error"}
                            <div class="rounded-lg border border-draculared/40 bg-draculared/10 px-3 py-2 text-xs text-draculared flex flex-col gap-1">
                                <div class="font-medium">
                                    {probe.diagnosis.title}{probe.ms ? ` (${probe.ms} ms)` : ""}
                                </div>
                                {#if probe.diagnosis.hints.length > 0}
                                    <ul class="list-disc pl-4 text-textcolor2 space-y-0.5">
                                        {#each probe.diagnosis.hints as hint}
                                            <li>{hint}</li>
                                        {/each}
                                    </ul>
                                {/if}
                            </div>
                        {/if}
                    </div>

                    <!-- Password input with visibility toggle -->
                    <div class="flex flex-col gap-1 text-sm">
                        <label for="sync-peer-password" class="font-medium">{text.password}</label>
                        <div class="flex items-center gap-1.5">
                            <div class="flex-1">
                                <ShInput
                                    id="sync-peer-password"
                                    type={showPairPassword ? "text" : "password"}
                                    bind:value={password}
                                    autocomplete="off"
                                    onkeydown={(e: KeyboardEvent) => {
                                        if (e.key === "Enter" && !e.isComposing && !pairing && normalizedAddress.url && password) {
                                            e.preventDefault();
                                            void pair();
                                        }
                                    }}
                                />
                            </div>
                            <ShButton
                                size="icon"
                                variant="ghost"
                                onclick={() => {
                                    showPairPassword = !showPairPassword;
                                }}
                                aria-label={showPairPassword ? (ko ? "비밀번호 숨기기" : "Hide password") : (ko ? "비밀번호 보기" : "Show password")}
                            >
                                {#if showPairPassword}<EyeOffIcon size={16} />{:else}<EyeIcon size={16} />{/if}
                            </ShButton>
                        </div>
                    </div>

                    <!-- First sync merge mode cards (safe default: merge-local when device has data) -->
                    <fieldset class="flex flex-col gap-1.5 text-sm">
                        <legend class="mb-1 font-medium">{text.firstSync}</legend>
                        {#each firstSyncModes as mode (mode)}
                            <label
                                class="flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors {firstSync === mode
                                    ? 'border-primary bg-primary/10'
                                    : 'border-darkborderc bg-bgcolor/50 hover:border-borderc'}"
                            >
                                <input
                                    type="radio"
                                    name="firstSync"
                                    value={mode}
                                    checked={firstSync === mode}
                                    onchange={() => {
                                        firstSync = mode;
                                        userPickedFirstSync = true;
                                    }}
                                    class="mt-1 shrink-0"
                                />
                                <span class="text-xs sm:text-sm leading-snug">
                                    {text.firstSyncModes[mode]}
                                    {#if mode === recommendedFirstSync}
                                        <span class="ml-1.5 inline-block rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] text-emerald-300">
                                            {ko ? "권장" : "Recommended"}
                                        </span>
                                    {/if}
                                </span>
                            </label>
                        {/each}
                    </fieldset>

                    {#if firstSync === "adopt-remote" || firstSync === "adopt-local"}
                        <ShAlert variant="destructive">
                            {#snippet icon()}<TriangleAlertIcon />{/snippet}
                            {firstSync === "adopt-remote" ? text.warnAdoptRemote : text.warnAdoptLocal}
                        </ShAlert>
                    {/if}

                    <ShButton
                        onclick={pair}
                        disabled={pairing || !normalizedAddress.url || !password || probe?.status === "ok" && (probe.isSelf || !probe.compatible)}
                        className="self-start"
                    >
                        {#if pairing}<LoaderCircleIcon class="animate-spin" size={16} />{/if}
                        {pairing ? (ko ? "연결 및 등록 중…" : "Pairing…") : text.pair}
                    </ShButton>

                    {#if message}
                        <div
                            class="rounded-lg border p-3 text-sm flex flex-col gap-1 {message.kind === 'error'
                                ? 'border-draculared/40 bg-draculared/10 text-draculared'
                                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'}"
                        >
                            <div class="font-medium">{message.title}</div>
                            {#if message.hints?.length}
                                <ul class="list-disc pl-4 text-xs text-textcolor2 space-y-0.5 mt-0.5">
                                    {#each message.hints as hint}
                                        <li>{hint}</li>
                                    {/each}
                                </ul>
                            {/if}
                        </div>
                    {/if}
                </div>
            {:else}
                <!-- Host Tab: Let other devices connect to this one -->
                <div class="flex flex-col gap-3 pt-1">
                    <p class="text-sm text-textcolor2">{text.serveDesc(deviceName)}</p>
                    {#if lan.enabled}
                        <ShAlert variant="info">
                            {#snippet icon()}<InfoIcon />{/snippet}
                            <div class="font-medium">{text.serveOn}</div>
                            {#each lan.addresses as addr (addr.url)}
                                <SyncAddress url={addr.url} kind={text.addressKinds[addr.kind] ?? addr.kind} />
                            {/each}
                        </ShAlert>
                        <div class="text-xs text-textcolor2">
                            {ko
                                ? "팁: 상대 기기에서 자동 검색이 안 되거나 시간 초과가 뜨면, 두 기기가 같은 Wi-Fi인지와 Windows 방화벽(개인 네트워크·포트 16100) 허용 여부를 확인해 주세요."
                                : "Tip: If another device times out connecting, verify both devices share the same Wi-Fi (or Tailscale) and allow port 16100 in Windows Firewall."}
                        </div>
                        {#if inboundDevices > 0}
                            <p class="text-sm text-textcolor2">{text.inboundDevices(inboundDevices)}</p>
                        {/if}
                        <ShButton variant="outline" onclick={() => setLan(false)} disabled={lanBusy} className="self-start">
                            {text.serveStop}
                        </ShButton>
                    {:else if askPassword}
                        <div class="flex flex-col gap-3 bg-bgcolor rounded-lg p-3 border border-darkborderc">
                            <div class="font-semibold">{text.passwordTitle}</div>
                            <p class="text-sm text-textcolor2">{text.passwordDesc}</p>
                            <div class="flex flex-col gap-1 text-sm">
                                <label for="sync-new-pw">{text.passwordNew}</label>
                                <div class="flex items-center gap-1.5">
                                    <div class="flex-1">
                                        <ShInput id="sync-new-pw" type={showNewPassword ? "text" : "password"} bind:value={newPassword} autocomplete="new-password" />
                                    </div>
                                    <ShButton size="icon" variant="ghost" onclick={() => { showNewPassword = !showNewPassword; }}>
                                        {#if showNewPassword}<EyeOffIcon size={16} />{:else}<EyeIcon size={16} />{/if}
                                    </ShButton>
                                </div>
                            </div>
                            <label class="flex flex-col gap-1 text-sm">
                                {text.passwordRepeat}
                                <ShInput type={showNewPassword ? "text" : "password"} bind:value={repeatPassword} autocomplete="new-password" />
                            </label>
                            <div class="flex flex-wrap gap-2">
                                <ShButton onclick={setPasswordAndServe} disabled={lanBusy || !newPassword || !repeatPassword}>
                                    {#if lanBusy}<LoaderCircleIcon class="animate-spin" size={16} />{/if}
                                    {text.passwordSave}
                                </ShButton>
                                <ShButton
                                    variant="outline"
                                    disabled={lanBusy}
                                    onclick={() => {
                                        askPassword = false;
                                        newPassword = "";
                                        repeatPassword = "";
                                        serveError = "";
                                    }}
                                >
                                    {language.cancel}
                                </ShButton>
                            </div>
                        </div>
                    {:else}
                        <ShButton onclick={() => setLan(true)} disabled={lanBusy} className="self-start">
                            {#if lanBusy}<LoaderCircleIcon class="animate-spin" size={16} />{/if}
                            {text.serveStart}
                        </ShButton>
                    {/if}
                    {#if serveError}
                        <div class="text-sm text-draculared">{serveError}</div>
                    {/if}
                    <div class="flex flex-col gap-1 bg-bgcolor rounded-lg p-3 border border-darkborderc">
                        <div class="font-semibold text-sm">{text.awayTitle}</div>
                        {#if tailscaleAddresses.length > 0}
                            <p class="text-sm text-textcolor2">{text.awayTailscale}</p>
                            {#each tailscaleAddresses as addr (addr.url)}<div class="text-sm font-mono select-all">{addr.url}</div>{/each}
                        {:else if lan.tailscale}
                            <p class="text-sm text-textcolor2">{text.awayTailscaleOff}</p>
                        {:else}
                            <p class="text-sm text-textcolor2">{text.awayNone}</p>
                        {/if}
                    </div>
                </div>
            {/if}
        </section>
    {/if}
</div>
