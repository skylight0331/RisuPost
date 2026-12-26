<script lang="ts">
    // Native app shell settings (src-tauri, android): data folder, notifications,
    // file types. The menu entry only shows when /api/app/info answers.
    import { onMount } from "svelte";
    import { replyAlerts } from "src/ts/native/replyNotifications";
    import { language } from "src/lang";
    import SettingPage from "src/lib/UI/GUI/SettingPage.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import ShInput from "src/lib/UI/GUI/ShInput.svelte";
    import ShAlert from "src/lib/UI/GUI/ShAlert.svelte";
    import { LoaderCircleIcon, FolderOpenIcon, HistoryIcon, DownloadIcon, ExternalLinkIcon, RefreshCwIcon, ChevronDownIcon, ChevronUpIcon } from "@lucide/svelte";
    import { DBState } from "src/ts/stores.svelte";
    import { openURL } from "src/ts/globalApi.svelte";
    import { renderMarkdown } from "src/lib/Region/markdown";
    import {
        appApi, fetchAppInfo, fetchDesktopPrefs, saveDesktopPrefs, appShellKind, androidNotificationPermission,
        requestAndroidNotificationPermission, type AppInfo, type DesktopPrefs,
    } from "src/ts/native/shell";
    import ShSwitch from "src/lib/UI/GUI/ShSwitch.svelte";
    import {
        appUpdate, appUpdateSupported, checkForAppUpdate, fetchReleaseVersions, openAppUpdateDialog,
        refreshUpdateStatus, setAutoUpdateCheck, startVersionSwitch,
    } from "src/ts/native/appUpdate.svelte";
    import { compareSemver, progressPercent, type ReleaseVersionEntry } from "src/ts/native/appUpdateModel";

    const text = language.appShell;
    const kind = appShellKind();

    let info = $state<AppInfo | null>(null);
    let loading = $state(true);
    let target = $state('');
    let busy = $state(false);
    let error = $state('');
    let existingAt = $state<string | null>(null);
    let permission = $state<string | null>(androidNotificationPermission());
    let desktopPrefs = $state<DesktopPrefs | null>(null);
    let prefsSaving = $state(false);
    let prefsError = $state('');
    const isDesktopShell = kind === 'windows' || kind === 'linux' || kind === 'macos';
    const isKo = $derived(DBState.db.language === 'ko');

    async function updateDesktopPref(patch: Partial<DesktopPrefs>) {
        if (!desktopPrefs || prefsSaving) return;
        prefsSaving = true;
        prefsError = '';
        try {
            const res = await saveDesktopPrefs(patch);
            if (res.ok && res.data) {
                desktopPrefs = res.data;
            } else {
                prefsError = res.error ?? 'Failed to save desktop preferences';
            }
        } finally {
            prefsSaving = false;
        }
    }

    function formatBytes(bytes: number | null | undefined) {
        if (bytes === null || bytes === undefined) return '?';
        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        let value = bytes;
        let unit = 0;
        while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
        return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
    }

    async function refresh() {
        info = await fetchAppInfo();
        if (isDesktopShell) {
            desktopPrefs = await fetchDesktopPrefs();
        }
        loading = false;
    }

    async function pick() {
        busy = true;
        try {
            const result = await appApi('/api/app/pick-folder', { title: text.dataLocation });
            if (result.ok && result.data.path) target = result.data.path;
        } finally {
            busy = false;
        }
    }

    async function request(path: string, mode: 'move' | 'use-existing' = 'move') {
        busy = true;
        error = '';
        existingAt = null;
        try {
            const result = await appApi('/api/app/data-location', { path, mode });
            if (result.ok) {
                target = '';
            } else if (result.data.code === 'HAS_DATA') {
                existingAt = result.data.path ?? path;
            } else {
                const code = result.data.code as keyof typeof text.errors;
                error = text.errors[code] ?? result.data.error ?? String(result.status);
            }
            await refresh();
        } finally {
            busy = false;
        }
    }

    async function cancelScheduled() {
        busy = true;
        try {
            await appApi('/api/app/data-location', { cancel: true });
            await refresh();
        } finally {
            busy = false;
        }
    }

    function allowNotifications() {
        requestAndroidNotificationPermission();
        setTimeout(() => { permission = androidNotificationPermission(); }, 1500);
    }

    onMount(refresh);

    const u = language.appUpdate;
    const vs = u.versionSwitch;
    const canUpdate = appUpdateSupported();
    let releaseFilter = $state('');
    let expandedReleaseTag = $state<string | null>(null);
    const activePhase = $derived(appUpdate.status?.phase ?? 'idle');
    const switchRunning = $derived(
        Boolean(appUpdate.switchingVersion) || (Boolean(appUpdate.status?.targetVersion)
        && (activePhase === 'checking' || activePhase === 'confirming' || activePhase === 'downloading' || activePhase === 'verifying' || activePhase === 'installing'))
    );
    const switchPercent = $derived(progressPercent(appUpdate.status?.progress ?? null));
    const currentAppVer = $derived(appUpdate.status?.current ?? appUpdate.releases?.current ?? '');
    const filteredReleases = $derived.by(() => {
        const list = appUpdate.releases?.releases ?? [];
        const q = releaseFilter.trim().toLowerCase().replace(/^v/, '');
        if (!q) return list;
        return list.filter((r) => r.version.toLowerCase().includes(q) || r.tag.toLowerCase().includes(q));
    });
    const switchBlockedText = $derived.by(() => {
        const b = appUpdate.switchBlocked;
        if (!b) return '';
        if (b === 'same') return vs.sameVersion;
        if (b === 'unsupported') return vs.unsupportedVersion;
        return (u.blocked as Record<string, string>)[b] ?? '';
    });

    function releaseRelation(version: string): 'current' | 'older' | 'newer' {
        if (!currentAppVer) return 'older';
        const cmp = compareSemver(version, currentAppVer);
        if (cmp === 0) return 'current';
        return cmp !== null && cmp > 0 ? 'newer' : 'older';
    }

    function formatReleaseDate(iso: string | null): string {
        if (!iso) return '';
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString();
    }

    function platformDownloads(r: ReleaseVersionEntry): { label: string; url: string }[] {
        const a = r.assets;
        if (kind === 'windows') {
            return a.windowsSetup ? [{ label: 'Windows (.exe)', url: a.windowsSetup }] : [];
        }
        if (kind === 'android') {
            const out: { label: string; url: string }[] = [];
            if (a.androidArm64) out.push({ label: 'Android arm64 (.apk)', url: a.androidArm64 });
            if (a.androidUniversal) out.push({ label: 'Android universal (.apk)', url: a.androidUniversal });
            return out;
        }
        if (kind === 'macos') {
            return a.macosDmg ? [{ label: 'macOS (.dmg)', url: a.macosDmg }] : [];
        }
        if (kind === 'linux') {
            const out: { label: string; url: string }[] = [];
            if (a.linuxAppImage) out.push({ label: 'Linux (.AppImage)', url: a.linuxAppImage });
            if (a.linuxDeb) out.push({ label: 'Linux (.deb)', url: a.linuxDeb });
            return out;
        }
        if (kind === 'ios') {
            return a.iosIpa ? [{ label: 'iOS (.ipa)', url: a.iosIpa }] : [];
        }
        return [];
    }

    onMount(() => { if (canUpdate) void refreshUpdateStatus(); });
</script>

<SettingPage title={text.title}>
    <div class="flex flex-col gap-6">
        <p class="text-sm text-textcolor2">{text.desc}</p>
        {#if loading}
            <div class="flex items-center justify-center py-8 text-textcolor2">
                <LoaderCircleIcon class="animate-spin" size={28} />
            </div>
        {:else if info}
            <section class="flex flex-col gap-3">
                <h3 class="font-semibold">{text.dataLocation}</h3>
                <p class="text-sm text-textcolor2">{text.dataLocationDesc}</p>
                <div class="bg-darkbg rounded-lg p-3 border border-darkborderc flex flex-col gap-1">
                    <div class="break-all">{info.dataDir}{info.isDefault ? ` (${text.defaultLabel})` : ''}</div>
                    <div class="text-sm text-textcolor2">{text.dataSize(formatBytes(info.dataBytes), info.dataFiles)}</div>
                    <div class="text-sm text-textcolor2">{text.freeSpace(formatBytes(info.freeBytes))}</div>
                </div>
                {#if info.lastResult && !info.lastResult.ok}
                    <ShAlert variant="destructive">{info.lastResult.code === 'INTERRUPTED' ? text.lastMoveInterrupted : text.lastMoveFailed}: {info.lastResult.message}</ShAlert>
                {:else if info.lastResult?.warning}
                    <ShAlert variant="warning">{text.lastMoveWarning}: {info.lastResult.warning}</ShAlert>
                {/if}
                {#if info.pending}
                    <ShAlert variant="info">
                        {info.pending.mode === 'use-existing' ? text.scheduledUse(info.pending.target) : text.scheduledMove(info.pending.target)}
                    </ShAlert>
                    <ShButton variant="outline" onclick={cancelScheduled} disabled={busy} className="self-start">{text.cancelScheduled}</ShButton>
                {:else if info.canMove}
                    <h4 class="text-sm font-semibold mt-2">{text.changeLocation}</h4>
                    <p class="text-sm text-textcolor2">{text.backupPathNote}</p>
                    <div class="flex gap-2 items-center">
                        <div class="flex-1 min-w-0">
                            <ShInput bind:value={target} placeholder={text.pathPlaceholder} />
                        </div>
                        {#if info.canPickFolder}
                            <ShButton variant="outline" onclick={pick} disabled={busy}>
                                <FolderOpenIcon size={16} />{text.browse}
                            </ShButton>
                        {/if}
                    </div>
                    <div class="flex gap-2 flex-wrap">
                        <ShButton onclick={() => request(target)} disabled={busy || !target.trim()}>{text.moveHere}</ShButton>
                        {#if !info.isDefault && info.defaultDataDir}
                            <ShButton variant="outline" onclick={() => request(info!.defaultDataDir!)} disabled={busy}>{text.moveToDefault}</ShButton>
                        {/if}
                    </div>
                    {#if existingAt}
                        <ShAlert variant="warning">{text.existingData}</ShAlert>
                        <div class="flex gap-2">
                            <ShButton onclick={() => request(existingAt!, 'use-existing')} disabled={busy}>{text.useExisting}</ShButton>
                            <ShButton variant="outline" onclick={() => { existingAt = null }} disabled={busy}>{text.cancel}</ShButton>
                        </div>
                    {/if}
                    {#if error}
                        <ShAlert variant="destructive">{error}</ShAlert>
                    {/if}
                {/if}
            </section>

            {#if isDesktopShell && desktopPrefs}
                <section class="flex flex-col gap-3">
                    <h3 class="font-semibold">{isKo ? '트레이 상주 & 시작 프로그램' : 'System Tray & Autostart'}</h3>
                    <p class="text-sm text-textcolor2">
                        {isKo
                            ? '창을 닫아도 RisuPost 서버를 백그라운드에 유지해 폰·태블릿 연결, 자동 백업, Web Push 알림이 끊기지 않게 합니다.'
                            : 'Keep the RisuPost server running quietly in the system tray so mobile sync, auto-backup, and Web Push stay available.'}
                    </p>
                    <label class="flex items-center justify-between gap-3">
                        <span class="flex flex-col">
                            <span>{isKo ? '창 닫을 때 시스템 트레이로 최소화' : 'Minimize to system tray on close'}</span>
                            <span class="text-sm text-textcolor2">
                                {isKo ? '닫기(X) 버튼을 눌러도 종료하지 않고 트레이에 상주합니다. 완전 종료는 트레이 메뉴에서 가능합니다.' : 'Closing the window hides it to the tray instead of stopping the server. Quit from the tray menu.'}
                            </span>
                        </span>
                        <ShSwitch checked={desktopPrefs.closeToTray} disabled={prefsSaving} onCheckedChange={(v) => void updateDesktopPref({ closeToTray: v })} />
                    </label>
                    <label class="flex items-center justify-between gap-3">
                        <span class="flex flex-col">
                            <span>{isKo ? '트레이에 숨긴 상태로 시작' : 'Start minimized to tray'}</span>
                            <span class="text-sm text-textcolor2">
                                {isKo ? '실행 시 창을 띄우지 않고 백그라운드 서버만 조용히 시작합니다.' : 'Launch silently into the tray without opening the main window.'}
                            </span>
                        </span>
                        <ShSwitch checked={desktopPrefs.startMinimized} disabled={prefsSaving} onCheckedChange={(v) => void updateDesktopPref({ startMinimized: v })} />
                    </label>
                    <label class="flex items-center justify-between gap-3">
                        <span class="flex flex-col">
                            <span>{isKo ? 'PC 시작 시 자동 실행' : 'Launch automatically at login'}</span>
                            <span class="text-sm text-textcolor2">
                                {isKo ? '로그인하면 RisuPost가 트레이 모드로 자동 실행됩니다.' : 'Start RisuPost automatically in the tray when you sign in.'}
                            </span>
                        </span>
                        <ShSwitch checked={desktopPrefs.autostart} disabled={prefsSaving} onCheckedChange={(v) => void updateDesktopPref({ autostart: v })} />
                    </label>
                    {#if prefsError}
                        <ShAlert variant="destructive">{prefsError}</ShAlert>
                    {/if}
                </section>
            {/if}

            {#if canUpdate}
                <section class="flex flex-col gap-3" data-app-update-settings>
                    <h3 class="font-semibold">{u.sectionTitle}</h3>
                    {#if appUpdate.status}
                        <p class="text-sm">{u.currentVersion(appUpdate.status.current)}{#if appUpdate.status.testBuild} ({u.testBuild}){/if}</p>
                    {/if}
                    <label class="flex items-center justify-between gap-3">
                        <span class="flex flex-col">
                            <span>{u.autoCheck}</span>
                            <span class="text-sm text-textcolor2">{u.autoCheckDesc}</span>
                        </span>
                        <ShSwitch checked={appUpdate.auto} onCheckedChange={(v) => setAutoUpdateCheck(v)} />
                    </label>
                    <div class="flex gap-2 items-center flex-wrap">
                        <ShButton variant="outline" onclick={() => void checkForAppUpdate(true)} disabled={appUpdate.manualCheck || appUpdate.status?.phase === 'checking'}>
                            {#if appUpdate.manualCheck || appUpdate.status?.phase === 'checking'}<LoaderCircleIcon class="animate-spin" size={16} />{u.checking}{:else}{u.checkNow}{/if}
                        </ShButton>
                        {#if appUpdate.status?.available}
                            <span class="text-sm text-green-400">{u.availableLine(appUpdate.status.available.version)}</span>
                            <ShButton onclick={openAppUpdateDialog}>{u.showDetails}</ShButton>
                        {:else if appUpdate.status?.phase === 'upToDate'}
                            <span class="text-sm text-textcolor2">{u.upToDate}</span>
                        {:else if appUpdate.status?.error && !appUpdate.manualCheck}
                            <span class="text-sm text-red-400">{(u.errors as Record<string, string>)[appUpdate.status.error.code] ?? u.errorUnknown}</span>
                        {/if}
                    </div>
                    {#if appUpdate.status?.checkedAt}
                        <p class="text-xs text-textcolor2">{u.lastChecked(new Date(appUpdate.status.checkedAt).toLocaleString())}</p>
                    {/if}
                </section>
            {/if}
            <section class="flex flex-col gap-3" data-version-switch-settings>
                <div class="flex items-center justify-between gap-2 flex-wrap">
                    <h3 class="font-semibold inline-flex items-center gap-2">
                        <HistoryIcon size={17} />
                        <span>{vs.title}</span>
                    </h3>
                    <ShButton
                        variant="outline"
                        size="sm"
                        onclick={() => void fetchReleaseVersions(Boolean(appUpdate.releases))}
                        disabled={appUpdate.loadingReleases || switchRunning}
                    >
                        {#if appUpdate.loadingReleases}
                            <LoaderCircleIcon class="animate-spin" size={14} />{vs.loading}
                        {:else if appUpdate.releases}
                            <RefreshCwIcon size={14} />{vs.refreshList}
                        {:else}
                            <HistoryIcon size={14} />{vs.loadList}
                        {/if}
                    </ShButton>
                </div>
                <p class="text-sm text-textcolor2">{vs.desc}</p>
                {#if kind === 'windows'}
                    <p class="text-xs text-textcolor2">{vs.windowsNote}</p>
                {:else if kind === 'android'}
                    <ShAlert variant="warning">{vs.androidWarning}</ShAlert>
                {:else if kind === 'macos'}
                    <p class="text-xs text-textcolor2">{vs.macosNote}</p>
                {:else if kind === 'linux'}
                    <p class="text-xs text-textcolor2">{vs.linuxNote}</p>
                {:else if kind === 'ios'}
                    <p class="text-xs text-textcolor2">{vs.iosNote}</p>
                {/if}

                {#if switchRunning}
                    {@const targetVer = appUpdate.status?.targetVersion ?? appUpdate.switchingVersion ?? ''}
                    {@const isDown = appUpdate.status?.targetIsDowngrade ?? (currentAppVer ? (compareSemver(targetVer, currentAppVer) ?? 0) < 0 : false)}
                    <div class="rounded-lg border border-darkborderc bg-darkbg p-3 flex flex-col gap-2">
                        <div class="flex items-center gap-2 text-sm font-medium">
                            <LoaderCircleIcon class="animate-spin shrink-0" size={16} />
                            <span>{vs.switchingTo(targetVer, isDown)}</span>
                        </div>
                        {#if activePhase === 'confirming'}
                            <p class="text-xs text-textcolor2">{u.confirming}</p>
                        {:else if activePhase === 'downloading'}
                            <p class="text-xs text-textcolor2">
                                {u.downloading}
                                {#if appUpdate.status?.progress}
                                    ({(appUpdate.status.progress.received / 1048576).toFixed(1)}{#if appUpdate.status.progress.total} / {(appUpdate.status.progress.total / 1048576).toFixed(1)}{/if} MB)
                                {/if}
                            </p>
                            <div class="w-full bg-selected rounded-full h-2 overflow-hidden" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={switchPercent ?? undefined}>
                                <div class="h-full bg-primary rounded-full transition-all duration-300" style="width: {switchPercent ?? 8}%"></div>
                            </div>
                        {:else if activePhase === 'installing'}
                            <p class="text-xs text-textcolor2">{u.installingWindows}</p>
                        {/if}
                    </div>
                {/if}

                {#if switchBlockedText}
                    <ShAlert variant="warning">{switchBlockedText}</ShAlert>
                {/if}
                {#if appUpdate.switchNotice}
                    <ShAlert variant="destructive">{appUpdate.switchNotice}</ShAlert>
                {/if}
                {#if appUpdate.releasesError}
                    <ShAlert variant="destructive">{appUpdate.releasesError}</ShAlert>
                {/if}

                {#if appUpdate.releases}
                    <div class="flex flex-col gap-2">
                        {#if appUpdate.releases.releases.length > 5}
                            <ShInput bind:value={releaseFilter} placeholder={vs.searchPlaceholder} />
                        {/if}
                        {#if filteredReleases.length === 0}
                            <p class="text-sm text-textcolor2 py-2">{vs.empty}</p>
                        {:else}
                            <div class="flex flex-col gap-2 max-h-96 overflow-y-auto pr-1">
                                {#each filteredReleases as rel, idx (rel.tag)}
                                    {@const relation = releaseRelation(rel.version)}
                                    {@const isLatest = idx === 0 && !releaseFilter.trim()}
                                    {@const dls = platformDownloads(rel)}
                                    {@const expanded = expandedReleaseTag === rel.tag}
                                    <div class="rounded-lg border border-darkborderc bg-darkbg p-3 flex flex-col gap-2">
                                        <div class="flex items-center justify-between gap-2 flex-wrap">
                                            <div class="flex items-center gap-2 flex-wrap min-w-0">
                                                <span class="font-semibold text-sm">v{rel.version}</span>
                                                {#if relation === 'current'}
                                                    <span class="text-xs px-2 py-0.5 rounded-full bg-primary/20 text-primary font-medium">{vs.currentBadge}</span>
                                                {:else if relation === 'newer'}
                                                    <span class="text-xs px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 font-medium">{vs.upgradeBadge}</span>
                                                {:else}
                                                    <span class="text-xs px-2 py-0.5 rounded-full bg-selected text-textcolor2 font-medium">{vs.downgradeBadge}</span>
                                                {/if}
                                                {#if isLatest}
                                                    <span class="text-xs px-2 py-0.5 rounded-full border border-darkborderc text-textcolor2">{vs.latestBadge}</span>
                                                {/if}
                                                {#if rel.publishedAt}
                                                    <span class="text-xs text-textcolor2">{formatReleaseDate(rel.publishedAt)}</span>
                                                {/if}
                                            </div>
                                            <div class="flex items-center gap-1.5 flex-wrap">
                                                {#if rel.notes.trim()}
                                                    <ShButton
                                                        variant="ghost"
                                                        size="sm"
                                                        onclick={() => { expandedReleaseTag = expanded ? null : rel.tag }}
                                                    >
                                                        {#if expanded}<ChevronUpIcon size={14} />{vs.hideNotes}{:else}<ChevronDownIcon size={14} />{vs.showNotes}{/if}
                                                    </ShButton>
                                                {/if}
                                                {#if kind === 'windows' && appUpdate.releases.canAutoSwitch}
                                                    {#if relation !== 'current' && rel.hasUpdaterManifest}
                                                        <ShButton
                                                            variant={relation === 'older' ? 'outline' : 'primary'}
                                                            size="sm"
                                                            disabled={switchRunning}
                                                            onclick={() => void startVersionSwitch(rel.version)}
                                                        >
                                                            <DownloadIcon size={14} />
                                                            {relation === 'older' ? vs.downgradeBtn : vs.installBtn}
                                                        </ShButton>
                                                    {:else if relation !== 'current' && !rel.hasUpdaterManifest}
                                                        {#each dls as dl (dl.url)}
                                                            <ShButton variant="outline" size="sm" onclick={() => openURL(dl.url)}>
                                                                <DownloadIcon size={14} />{dl.label}
                                                            </ShButton>
                                                        {/each}
                                                    {/if}
                                                {:else}
                                                    {#each dls as dl (dl.url)}
                                                        <ShButton variant="outline" size="sm" onclick={() => openURL(dl.url)}>
                                                            <DownloadIcon size={14} />{dl.label}
                                                        </ShButton>
                                                    {/each}
                                                {/if}
                                                {#if rel.url}
                                                    <ShButton variant="ghost" size="sm" onclick={() => openURL(rel.url)} title={vs.openRelease}>
                                                        <ExternalLinkIcon size={14} />
                                                    </ShButton>
                                                {/if}
                                            </div>
                                        </div>
                                        {#if expanded && rel.notes.trim()}
                                            <div class="border-t border-darkborderc pt-2 text-xs text-textcolor2 leading-relaxed max-h-48 overflow-y-auto">
                                                {@html renderMarkdown(rel.notes)}
                                            </div>
                                        {/if}
                                    </div>
                                {/each}
                            </div>
                        {/if}
                    </div>
                {/if}
            </section>

            <section class="flex flex-col gap-3">
                <h3 class="font-semibold">{text.notifications}</h3>
                <p class="text-sm text-textcolor2">{text.notificationsDesc}</p>
                {#if !replyAlerts(DBState.db)}
                    <ShAlert variant="info">{text.notificationsOff}</ShAlert>
                {/if}
                {#if kind === 'android' && permission === 'denied'}
                    <ShAlert variant="warning">{text.notificationsBlocked}</ShAlert>
                    <ShButton variant="outline" onclick={allowNotifications} className="self-start">{text.allowNotifications}</ShButton>
                {/if}
            </section>

            <section class="flex flex-col gap-3">
                <h3 class="font-semibold">{text.fileTypes}</h3>
                <p class="text-sm text-textcolor2">{kind === 'android' ? text.fileTypesDescAndroid : kind === 'ios' ? text.fileTypesDescIOS :
                    kind === 'macos' ? (DBState.db.language === 'ko' ? 'Finder에서 RisuPost로 열거나 앱으로 파일을 끌어오세요. 업데이트할 때는 릴리스에서 새 DMG를 받아 응용 프로그램 폴더의 RisuPost를 교체하세요.' :
                    'Open files with RisuPost in Finder or drag them into the app. To update, download the new DMG and replace RisuPost in Applications.') :
                    kind === 'linux' ? (DBState.db.language === 'ko' ? '파일 관리자에서 RisuPost로 열거나 앱으로 파일을 끌어오세요. Linux 업데이트는 릴리즈에서 새 패키지를 설치하세요.' :
                    'Open with RisuPost from your file manager or drop files in the app. Install updates from the Linux release packages.') : text.fileTypesDescWindows}</p>
            </section>
        {/if}
    </div>
</SettingPage>
