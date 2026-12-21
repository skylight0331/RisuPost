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
    import { LoaderCircleIcon, FolderOpenIcon } from "@lucide/svelte";
    import { DBState } from "src/ts/stores.svelte";
    import {
        appApi, fetchAppInfo, fetchDesktopPrefs, saveDesktopPrefs, appShellKind, androidNotificationPermission,
        requestAndroidNotificationPermission, type AppInfo, type DesktopPrefs,
    } from "src/ts/native/shell";
    import ShSwitch from "src/lib/UI/GUI/ShSwitch.svelte";
    import {
        appUpdate, appUpdateSupported, checkForAppUpdate, openAppUpdateDialog, refreshUpdateStatus, setAutoUpdateCheck,
    } from "src/ts/native/appUpdate.svelte";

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
    const canUpdate = appUpdateSupported();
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
