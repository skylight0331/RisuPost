import { standaloneWeb } from './web/standalone'
import { afterFirstPaint } from './gui/firstPaint'
import { migrateLegacyTrash } from "./characterArchive";
import { changeFullscreen, checkNullish } from "./util"
import { v4 as uuidv4 } from 'uuid';
import { get } from "svelte/store";
import { prepareDatabase, setDatabase, setDatabaseLite, defaultSdDataFunc, getDatabase, changeToThemePreset } from "./storage/database.svelte";
import { chatDraftKey, sweepOrphanDrafts } from "./storage/chatDraft";
import { checkRisuUpdate } from "./update";
import { MobileGUI, botMakerMode, selectedCharID, loadedStore, DBState, LoadingStatusState, bootBackupPromptStore, accountImportBlocking, newStorageFormatBlocking, SafeModeStore } from "./stores.svelte";
import { isSafeModeBoot } from "./plugins/safeMode";
import { isNewStorageFormatError } from "./storage/newStorageFormat";
import { recordDbTransferSize } from "./transferSize";
import { mobileShell, mobilePluginBoot } from './native/mobileWork'
import { loadPlugins } from "./plugins/plugins.svelte";
import { alertError, alertMd, waitAlert, alertConfirm, alertInput, notifyInfo } from "./alert";
import { autoEnablePlainDisplay } from "./gui/plainDisplay.svelte";
import { characterURLImport } from "./characterCards";
import { defaultJailbreak, defaultMainPrompt, oldJailbreak, oldMainPrompt } from "./storage/defaultPrompts";
import { decodeRisuSave, encodeRisuSaveLegacy } from "./storage/risuSave";
import { updateAnimationSpeed } from "./gui/animation";
import { updateColorScheme, updateTextThemeAndCSS } from "./gui/colorscheme";
import { applyEarlyLanguage, changeLanguage, language } from "src/lang";
import { startObserveDom } from "./observer.svelte";
import { updateGuisize } from "./gui/guisize";
import { isIosSafariBrowser, startIosScrollRest } from "./gui/iosScrollRest";
import { changeChar, updateLorebooks } from "./characters";
import { initMobileGesture } from "./hotkey";
import { moduleUpdate } from "./process/modules";
import { isStoppedError } from "./process/generationState";
import {
    forageStorage,
    saveDb,
    setPatchSyncBaseline,
    getDbBackups,
    checkCharOrder
} from "./globalApi.svelte";
import { registerDevDebugSync } from "./devDebugMode.svelte";
import { registerModelDynamic } from "./model/modellist";
import { initModelJobRecovery } from "./process/request/jobRecovery";
import { convertStubsToPlaceholders } from "./storage/chatStorage";
import { isChatStub, purgeUnsupportedGroupChats } from "./storage/database.svelte";

// Boot timing (0.8.0 measurement). Only performance.mark/measure; never
// throws and changes nothing else. Read with
// performance.getEntriesByType('measure') (names start with "rp:boot:") or
// __risupostTest.bootTimings() in a test-hooks build.
export const BOOT_MARK_PREFIX = 'rp:boot:'
function bootMark(name: string) {
    try { performance.mark(BOOT_MARK_PREFIX + name) } catch { /* timing only */ }
}
function bootMeasure(name: string, start: string, end: string) {
    try {
        if (performance.getEntriesByName(BOOT_MARK_PREFIX + start, 'mark').length === 0) return
        if (performance.getEntriesByName(BOOT_MARK_PREFIX + end, 'mark').length === 0) return
        performance.measure(BOOT_MARK_PREFIX + name, BOOT_MARK_PREFIX + start, BOOT_MARK_PREFIX + end)
    } catch { /* timing only */ }
}
// Evaluated once every static import of this module has run (most of the
// entry graph), before main.ts mounts the app.
bootMark('module-evaluated')

/**
 * Loads the application data.
 */
export async function loadData() {
    const loaded = get(loadedStore)
    if (!loaded) {
        bootMark('start')
        bootMeasure('module-to-start', 'module-evaluated', 'start')
        try {
            applyEarlyLanguage()
            let skipBootReminder = false
            try {
                if (sessionStorage.getItem('risu-sync-reload') === '1') {
                    skipBootReminder = true
                    sessionStorage.removeItem('risu-sync-reload')
                }
            } catch { /* sessionStorage unavailable */ }
            let createdFreshDatabase = false
            if (standaloneWeb) {
                bootMark('import-status')
                await forageStorage.Init()
                const { webLibrary } = await import('./web/library')
                const data = await webLibrary.readDatabase()
                createdFreshDatabase = data === null
                setPatchSyncBaseline(data)
                const prepared = prepareDatabase((data ?? {}) as ReturnType<typeof getDatabase>)
                const normalized = await checkNewFormat(prepared)
                for (const char of normalized.characters) {
                    char.chats = convertStubsToPlaceholders(char.chats)
                }
                setDatabaseLite(normalized)
                checkCharOrder()
                if (normalized.didFirstSetup) characterURLImport()
            } else {
                await forageStorage.Init()
                await forageStorage.createAuth()
                bootMark('storage-init')
                bootMeasure('storage-init', 'start', 'storage-init')

                const bootFlags = forageStorage.getBootFlags()
                if (bootFlags?.accountImportBlocking === true) {
                    accountImportBlocking.set(true)
                    return
                }
                if (bootFlags?.bootBackupReminder === false) {
                    skipBootReminder = true
                }

                LoadingStatusState.text = "Loading Local Save File..."
                let gotStorage: Uint8Array
                if (bootFlags?.accountImportBlocking === false) {
                    bootMark('import-status')
                    try {
                        gotStorage = await forageStorage.getItem('database/database.bin', true) as unknown as Uint8Array
                    } catch (error) {
                        if (isNewStorageFormatError(error)) {
                            newStorageFormatBlocking.set(true)
                            return
                        }
                        throw error
                    }
                } else {
                    // Plain browser / older server: overlap account-import status
                    // check and database.bin fetch, still blocking before mount if
                    // an account import is active.
                    const importPromise = forageStorage.getRisuAccountImportStatus().catch((error) => {
                        console.warn('[bootstrap] account import status failed:', error)
                        return { blocking: false }
                    })
                    const dbPromise: Promise<{ ok: true; value: Uint8Array } | { ok: false; error: unknown }> =
                        forageStorage.getItem('database/database.bin', true)
                            .then((value) => ({ ok: true as const, value: value as unknown as Uint8Array }))
                            .catch((error) => ({ ok: false as const, error }))
                    const [importStatus, dbResult] = await Promise.all([importPromise, dbPromise])
                    bootMark('import-status')
                    bootMeasure('account-import-status', 'storage-init', 'import-status')
                    if (importStatus?.blocking) {
                        accountImportBlocking.set(true)
                        return
                    }
                    if ('error' in dbResult) {
                        // 0.8.6: data in 0.9.0+'s storage format. Stop here: no
                        // fresh database, no save loop, no plugins; only the notice.
                        if (isNewStorageFormatError(dbResult.error)) {
                            newStorageFormatBlocking.set(true)
                            return
                        }
                        throw dbResult.error
                    }
                    gotStorage = dbResult.value
                }
                bootMark('db-fetched')
                bootMeasure('db-fetch', 'storage-init', 'db-fetched')
                try { performance.mark(BOOT_MARK_PREFIX + 'db-bytes', { detail: { bytes: gotStorage?.byteLength ?? 0 } }) } catch { /* timing only */ }
                LoadingStatusState.text = "Decoding Local Save File..."
                if (checkNullish(gotStorage)) {
                    createdFreshDatabase = true
                    gotStorage = encodeRisuSaveLegacy({})
                    await forageStorage.setItem('database/database.bin', gotStorage)
                }
                const installView = async (bytes: Uint8Array) => {
                    bootMark('decode-begin')
                    const decoded = await decodeRisuSave(bytes)
                    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) throw new Error('Invalid database root')
                    bootMark('decoded')
                    bootMeasure('decode', 'decode-begin', 'decoded')
                    // setPatchSyncBaseline owns its defensive clone and must see the
                    // raw decoded shape before format normalization or stub expansion.
                    setPatchSyncBaseline(decoded)
                    bootMark('baseline-set')
                    bootMeasure('patch-baseline', 'decoded', 'baseline-set')
                    // Prepare defaults, normalize format, and convert chat stubs on the plain
                    // object BEFORE setDatabaseLite() so Svelte 5 proxies are built once.
                    const prepared = prepareDatabase(decoded)
                    const normalized = await checkNewFormat(prepared)
                    for (const char of normalized.characters) {
                        char.chats = convertStubsToPlaceholders(char.chats)
                    }
                    setDatabaseLite(normalized)
                    checkCharOrder()
                    bootMark('db-set')
                    bootMeasure('set-database', 'baseline-set', 'db-set')
                }
                try {
                    await installView(gotStorage)
                    forageStorage.confirmBootRead(gotStorage, true)
                    if (!createdFreshDatabase) recordDbTransferSize(gotStorage.byteLength, 'boot')
                } catch (error) {
                    if (forageStorage.confirmBootRead(gotStorage, false)) {
                        // A cache failure cannot authorize a rollback to a backup.
                        // Ask the server for its current bytes first. If they are
                        // unavailable, leave the database untouched.
                        try {
                            gotStorage = await forageStorage.getItem('database/database.bin')
                        } catch (retryError) {
                            if (isNewStorageFormatError(retryError)) {
                                newStorageFormatBlocking.set(true)
                                return
                            }
                            throw retryError
                        }
                        if (!gotStorage?.length) throw error
                        await installView(gotStorage)
                        recordDbTransferSize(gotStorage.byteLength, 'boot')
                    } else {
                        console.error(error)
                        const backups = await getDbBackups()
                        let backupLoaded = false
                        for (const backup of backups) {
                            try {
                                LoadingStatusState.text = `Reading Backup File ${backup}...`
                                const backupData = await forageStorage.getItem(`database/dbbackup-${backup}.bin`)
                                await installView(backupData)
                                backupLoaded = true
                                break
                            } catch { /* try the next backup */ }
                        }
                        if (!backupLoaded) throw new Error('Forage: Your save file is corrupted')
                    }
                }

                if (getDatabase().didFirstSetup) {
                    characterURLImport()
                }
            }
            bootMark('db-ready')
            if (createdFreshDatabase) {
                // Brand-new instance (no save file existed): apply the default
                // theme preset (#0 = PocketRisu Standard) so the active display
                // settings (zoomsize 120, iconsize, line height, etc.) match the
                // standard theme instead of upstream's raw DB defaults. setDatabase
                // creates this preset but never applies it. Gated on
                // createdFreshDatabase, so migrating/updating users (who already
                // have a database.bin) are never touched. savecurrent=false skips
                // saving the default state back over the preset.
                changeToThemePreset(0, false)
                const browserLangShort = navigator.language.split('-')[0]
                const browserLanguageMap: Record<string, string> = {
                    de: 'de',
                    en: 'en',
                    ko: 'ko',
                    cn: 'cn',
                    vi: 'vi',
                    es: 'es',
                    zh: 'zh-Hant'
                }
                const mappedLanguage = browserLanguageMap[browserLangShort]
                if (mappedLanguage) {
                    const db = getDatabase()
                    db.language = mappedLanguage
                    changeLanguage(mappedLanguage)
                }
                // The save loop starts later and ignores changes made before it,
                // so store the preset and language now; otherwise quitting or
                // reloading at the first-run choice brings the next load back
                // to the raw defaults (English).
                try {
                    if (standaloneWeb) {
                        const { webLibrary } = await import('./web/library')
                        await webLibrary.save(getDatabase())
                    } else await forageStorage.setItem('database/database.bin', encodeRisuSaveLegacy(getDatabase()))
                    setPatchSyncBaseline(getDatabase())
                } catch (error) {
                    if (standaloneWeb) throw error
                    console.warn('[bootstrap] initial save failed:', error)
                }
            }
            bootMark('fresh-done')
            bootMeasure('fresh-database-setup', 'db-ready', 'fresh-done')
            LoadingStatusState.text = "Loading Plugins..."
            const safeModeBoot = isSafeModeBoot()
            if (safeModeBoot) {
                SafeModeStore.set(true)
            }
            if (!safeModeBoot && getDatabase().useRapidCbs) {
                void import('./parser/rapidCbs').then(({ ensureRapidCbsReady }) => ensureRapidCbsReady()).catch(() => {})
            }
            let skippedPlugins = false
            if (!safeModeBoot) {
                try {
                    if (mobileShell() && getDatabase().plugins.some(p => p.enabled)) {
                        const { reportMobileWork } = await import('./native/shell')
                        skippedPlugins = !await mobilePluginBoot(loadPlugins, reportMobileWork)
                    } else {
                        await loadPlugins()
                    }
                } catch (error) {
                    console.error('[bootstrap] plugin startup failed', error)
                }
            }
            bootMark('plugins-loaded')
            bootMeasure('load-plugins', 'fresh-done', 'plugins-loaded')
            try {
                //@ts-expect-error navigator.standalone is iOS Safari non-standard property, not in Navigator interface
                const isInStandaloneMode = (window.matchMedia('(display-mode: standalone)').matches) || (window.navigator.standalone) || document.referrer.includes('android-app://');
                if (isInStandaloneMode) {
                    await navigator.storage.persist()
                }
            } catch (error) {

            }
            bootMark('persist-checked')
            bootMeasure('storage-persist', 'plugins-loaded', 'persist-checked')
            bootMark('format-checked')
            bootMark('stubs-converted')

            const db = getDatabase();

            LoadingStatusState.text = "Updating States..."
            if (autoEnablePlainDisplay(db)) {
                // After boot so the toaster is mounted.
                setTimeout(() => notifyInfo(language.plainDisplay.autoEnabled), 1500)
            }
            updateColorScheme()
            updateTextThemeAndCSS()
            updateAnimationSpeed()
            updateHeightMode()
            updateErrorHandling()
            updateGuisize()
            if (!db.didFirstSetup && db.characters.length > 0) {
                // Existing data needs no first-run choice; an empty install
                // keeps the flag unset until FirstRunDialog records one.
                db.didFirstSetup = true
            }
            if (db.botSettingAtStart) {
                botMakerMode.set(true)
            }
            if ((db.betaMobileGUI && window.innerWidth <= 800) || import.meta.env.VITE_RISU_LITE === 'TRUE') {
                initMobileGesture()
                MobileGUI.set(true)
            }
            if (!mobileShell() && isIosSafariBrowser(navigator.userAgent, navigator.maxTouchPoints, (navigator as Navigator & { standalone?: boolean }).standalone === true)) {
                startIosScrollRest(window, document.documentElement)
            }
            bootMark('states-updated')
            bootMeasure('update-states', 'stubs-converted', 'states-updated')
            // Boot-time backup reminder. If the user has enabled it, we block
            // the load briefly to ask whether to back up now. Skipped on
            // post-sync reloads and when shell-login already reported it off.
            try {
                if (!standaloneWeb && !skipBootReminder) await maybeRunBootBackupReminder()
            } catch (err) {
                console.warn('[bootstrap] boot backup reminder failed:', err)
            }
            bootMark('reminder-checked')
            bootMeasure('backup-reminder', 'states-updated', 'reminder-checked')
            loadedStore.set(true)
            bootMark('loaded')
            bootMeasure('loaded-store-set', 'reminder-checked', 'loaded')
            bootMeasure('load-data-total', 'start', 'loaded')
            try {
                // First frame after the home screen was rendered (Svelte
                // flushes on a microtask; the frame paints it).
                requestAnimationFrame(() => setTimeout(() => {
                    bootMark('first-frame')
                    bootMeasure('loaded-to-first-frame', 'loaded', 'first-frame')
                    bootMeasure('start-to-first-frame', 'start', 'first-frame')
                }, 0))
            } catch { /* timing only */ }
            if (skippedPlugins) notifyInfo(getDatabase().language === 'ko'
                ? '이전 플러그인 로딩이 중단되어 이번에는 건너뛰었습니다. 설정에서 문제가 있는 플러그인을 끄거나 앱을 다시 시작하세요.'
                : 'Plugin startup was interrupted. Plugins were skipped this time. Disable problematic plugins in settings or restart to retry.')
            if (!standaloneWeb) {
                registerDevDebugSync(async (enabled) => {
                    try {
                        const headers: Record<string, string> = { 'content-type': 'application/json' }
                        const auth = await forageStorage.createAuth?.(false)
                        if (auth) headers['risu-auth'] = auth
                        await fetch('/api/dev-debug', {
                            method: 'POST',
                            headers,
                            body: JSON.stringify({ enabled }),
                        })
                    } catch { /* best effort */ }
                })
            }
            if (!standaloneWeb) void import('./native/shell').then((m) => m.startAppShell()).catch(() => {})
            if (!standaloneWeb) void import('./native/appUpdate.svelte').then((m) => m.startAppUpdateWatch()).catch(() => {})
            void import('./native/keepAwake.svelte').then((m) => m.initKeepAwake()).catch(() => {})
            void import('./gui/lowSpec.svelte').then((m) => m.initLowSpecMode()).catch(() => {})
            void import('./memoryTrim').then((m) => m.initMemoryTrim()).catch(() => {})
            void import('./telemetry.svelte').then((m) => m.scheduleTelemetryPing(db.language)).catch(() => {})

            selectedCharID.set(-1)

            // Keep PocketRisu's normal clean boot (-1), then restore through
            // the canonical changeChar path so lazy chat hydration, toggles,
            // and chat UI initialization still run normally.
            try {
                const lastChaId = db.nodeOnlyRestoreLastChat
                    ? localStorage.getItem('risu-last-active-character')
                    : null
                const restoreIndex = lastChaId
                    ? DBState.db.characters.findIndex((char) => char?.chaId === lastChaId)
                    : -1

                if (restoreIndex >= 0) {
                    requestAnimationFrame(() => {
                        try {
                            changeChar(restoreIndex)
                        } catch (error) {
                            console.warn('[MobileResume] restore failed:', error)
                        }
                    })
                }
            } catch { /* best effort only */ }

            startObserveDom()
            assignIds()
            registerModelDynamic()
            // Subscribe to edits now, defer the expensive baseline hashing
            // and housekeeping without depending on a visible window.
            const painted = afterFirstPaint()
            void saveDb(painted).catch(alertError)
            void painted.then(() => {
                if (!standaloneWeb) moduleUpdate()
                if (!standaloneWeb) setTimeout(() => { void maintainLibrary().catch(console.error) }, 5_000)
                if (!standaloneWeb) checkRisuUpdate()
                // Server-side model-job recovery (jobRecovery.ts): slot journaled
                // responses from disconnected generations back into their chats.
                // Installs the return triggers (visibility / online) and runs the
                // first pass. Fire-and-forget — never throws, no-op without jobs.
                if (!standaloneWeb) initModelJobRecovery()
                // A reply this page was generating when it was last closed or
                // reloaded (a plugin's request, a direct one) cannot be recovered:
                // say so instead of leaving the user's message unanswered.
                void import('./process/interruptedSends').then((m) => m.initInterruptedSendCheck()).catch(() => {})
            }).catch(alertError)
            bootMark('post-boot-sync')
            bootMeasure('post-boot-sync-work', 'loaded', 'post-boot-sync')
        } catch (error) {
            if (standaloneWeb && !get(loadedStore)) {
                const { webBootProblem } = await import('./web/offline')
                webBootProblem.set(true)
                return
            }
            alertError(error)
        }
    }
}



/**
 * Hard-bounded fetch — the boot path can't tolerate an indefinite hang on a
 * stuck endpoint, since the loading screen blocks the user until we set
 * loadedStore. AbortError is rethrown like any fetch failure; the call site
 * swallows it.
 */
async function fetchWithTimeout(input: RequestInfo, init: RequestInit = {}, ms = 5000): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ms)
    try {
        return await fetch(input, { ...init, signal: controller.signal })
    } finally {
        clearTimeout(timer)
    }
}

/**
 * If the user has enabled the boot-time server-backup reminder, prompt with a
 * confirm dialog before the main UI loads. Confirming runs SaveServerBackup
 * synchronously (its alertWait progress overlays the loading screen).
 */
async function maybeRunBootBackupReminder() {
    let enabled = false
    try {
        const auth = await forageStorage.createAuth()
        const res = await fetchWithTimeout('/api/backup/boot-reminder', { headers: { 'risu-auth': auth } })
        if (!res.ok) return
        const json = await res.json()
        enabled = !!json.enabled
    } catch {
        return  // Non-fatal — skip the prompt if the endpoint is unreachable / slow.
    }
    if (!enabled) return

    // Best-effort stats fetch. The prompt component renders whatever we can
    // supply; missing values just hide their respective lines. Uses
    // backupDisk (actual backup destination) so warnings target the right
    // mount when backupsDir is on a different drive than save/.
    let estimate: number | null = null
    let free: number | null = null
    let total: number | null = null
    try {
        const auth = await forageStorage.createAuth()
        const res = await fetchWithTimeout('/api/db/stats', { headers: { 'risu-auth': auth } })
        if (res.ok) {
            const stats = await res.json()
            if (typeof stats?.estimatedBackupSize === 'number') estimate = stats.estimatedBackupSize
            const d = stats?.backupDisk ?? stats?.disk
            if (typeof d?.free === 'number') free = d.free
            if (typeof d?.total === 'number') total = d.total
        }
    } catch { /* keep nulls */ }

    const insufficient = (estimate != null && free != null && estimate > free)

    const proceed = await new Promise<boolean>((resolve) => {
        bootBackupPromptStore.set({ estimate, free, total, insufficient, resolve })
    })
    if (!proceed) return
    const { SaveServerBackup } = await import('./drive/backuplocal')
    await SaveServerBackup()
}

/**
 * Updates the error handling by adding custom handlers for errors and unhandled promise rejections.
 */
function updateErrorHandling() {
    const errorHandler = (event: ErrorEvent) => {
        console.error(event.error);
        if(!(event.error?.target instanceof Worker)){
            alertError(event.error);
        }
    };
    const rejectHandler = (event: PromiseRejectionEvent) => {
        // An abort nobody awaited any more (Stop's abort left behind by a
        // promise the stopped send dropped) is a stop, not an error: no dialog.
        if (isStoppedError(event.reason)) {
            console.warn('[unhandledrejection] aborted:', event.reason);
            return;
        }
        console.error(event.reason);
        alertError(event.reason);
    };
    window.addEventListener('error', errorHandler);
    window.addEventListener('unhandledrejection', rejectHandler);
}

/**
 * Updates the height mode of the document based on the value stored in the database.
 */
function updateHeightMode() {
    const db = getDatabase()
    const root = document.querySelector(':root') as HTMLElement;
    switch (db.heightMode) {
        case 'auto':
            root.style.setProperty('--risu-height-size', '100%');
            break
        case 'vh':
            root.style.setProperty('--risu-height-size', '100vh');
            break
        case 'dvh':
            root.style.setProperty('--risu-height-size', '100dvh');
            break
        case 'lvh':
            root.style.setProperty('--risu-height-size', '100lvh');
            break
        case 'svh':
            root.style.setProperty('--risu-height-size', '100svh');
            break
        case 'percent':
            root.style.setProperty('--risu-height-size', '100%');
            break
    }
}

/**
 * Checks and updates the database format to the latest version.
 */
async function checkNewFormat(targetDb?: ReturnType<typeof getDatabase>): Promise<ReturnType<typeof getDatabase>> {
    let db = targetDb ?? getDatabase();
    db.characters ??= [];

    // Check data integrity
    db.characters = db.characters.map((v) => {
        if (!v) {
            return null;
        }
        v.chaId ??= uuidv4();
        v.type ??= 'character';
        v.chatPage ??= 0;
        v.chats ??= [];
        v.customscript ??= [];
        v.firstMessage ??= '';
        v.globalLore ??= [];
        v.name ??= '';
        v.viewScreen ??= 'none';
        v.emotionImages = v.emotionImages ?? [];

        if (v.type === 'character') {
            v.bias ??= [];
            v.characterVersion ??= '';
            v.creator ??= '';
            v.desc ??= '';
            v.utilityBot ??= false;
            v.tags ??= [];
            v.systemPrompt ??= '';
            v.scenario ??= '';
        }
        return v;
    }).filter((v) => {
        return v !== null;
    });

    const removedGroupChats = purgeUnsupportedGroupChats(db)
    if (removedGroupChats > 0) {
        console.warn(`[bootstrap] Removed ${removedGroupChats} unsupported group chat entr${removedGroupChats === 1 ? 'y' : 'ies'} from database`)
    }

    db.modules = await Promise.all((db.modules ?? []).map(async (v) => {
        if (v?.lorebook) {
            if (!Array.isArray(v.lorebook)) {
                console.error('Critical: Invalid lorebook format detected in module');
                console.error('Module data:', JSON.stringify(v, null, 2));
                
                // Alert user about corrupted data
                alertError(language.bootstrap.dataCorruptionDetected(v.name || 'Unknown', typeof v.lorebook));
                await waitAlert();
                
                // Ask if user wants to report the issue
                const shouldReport = await alertConfirm(language.bootstrap.reportErrorQuestion);
                
                if (shouldReport) {
                    try {
                        // Collect diagnostic information (without personal data)
                        const diagnosticInfo = {
                            timestamp: new Date().toISOString(),
                            moduleName: v.name || 'Unknown',
                            lorebookType: typeof v.lorebook,
                            lorebookValue: JSON.stringify(v.lorebook).substring(0, 500), // First 500 chars only
                            isArray: Array.isArray(v.lorebook),
                            keys: v.lorebook ? Object.keys(v.lorebook).join(', ') : 'N/A',
                            formatVersion: db.formatversion || 'Unknown'
                        };
                        
                        // Show the diagnostic info and allow user to copy or send
                        const reportData = JSON.stringify(diagnosticInfo, null, 2);
                        await alertMd(language.bootstrap.diagnosticInformation(reportData));
                        await waitAlert();
                        
                        console.log('Diagnostic information for developers:', diagnosticInfo);
                    } catch (reportError) {
                        console.error('Failed to generate diagnostic report:', reportError);
                    }
                }
                
                // Ask if user wants to reset the data
                const shouldReset = await alertConfirm(language.bootstrap.resetLorebookQuestion);
                
                if (shouldReset) {
                    v.lorebook = [];
                    console.log('Lorebook reset to empty array by user choice');
                } else {
                    console.warn('User chose to keep corrupted lorebook data');
                }
            } else {
                v.lorebook = updateLorebooks(v.lorebook);
            }
        }
        return v
    }));
    
    db.modules = db.modules.filter((v) => {
        return v !== null && v !== undefined;
    });

    db.personas = (db.personas ?? []).map((v) => {
        v.id ??= uuidv4()
        return v
    }).filter((v) => {
        return v !== null && v !== undefined;
    });

    if (!db.formatversion) {
        function checkClean(data: string) {

            if (data.startsWith('assets') || (data.length < 3)) {
                return data
            }
            else {
                const d = 'assets/' + (data.replace(/\\/g, '/').split('assets/')[1])
                if (!d) {
                    return data
                }
                return d;
            }
        }

        db.customBackground = checkClean(db.customBackground);
        db.userIcon = checkClean(db.userIcon);

        for (let i = 0; i < db.characters.length; i++) {
            if (db.characters[i].image) {
                db.characters[i].image = checkClean(db.characters[i].image);
            }
            if (db.characters[i].emotionImages) {
                for (let i2 = 0; i2 < db.characters[i].emotionImages.length; i2++) {
                    if (db.characters[i].emotionImages[i2] && db.characters[i].emotionImages[i2].length >= 2) {
                        db.characters[i].emotionImages[i2][1] = checkClean(db.characters[i].emotionImages[i2][1]);
                    }
                }
            }
        }

        db.formatversion = 2;
    }
    if (db.formatversion < 3) {
        for (let i = 0; i < db.characters.length; i++) {
            let cha = db.characters[i];
            if (cha.type === 'character') {
                if (checkNullish(cha.sdData)) {
                    cha.sdData = defaultSdDataFunc();
                }
            }
        }

        db.formatversion = 3;
    }
    if (db.formatversion < 4) {
        //migration removed due to issues
        db.formatversion = 4;
    }
    if (db.formatversion < 5) {
        if (db.loreBookToken < 8000) {
            db.loreBookToken = 8000;
        }
        db.formatversion = 5;
    }
    if (!db.characterOrder) {
        db.characterOrder = [];
    }
    if (db.mainPrompt === oldMainPrompt) {
        db.mainPrompt = defaultMainPrompt;
    }
    if (db.mainPrompt === oldJailbreak) {
        db.mainPrompt = defaultJailbreak;
    }
    // The trash no longer expires: trashed characters are deactivated (kept
    // server-side) and stay until the user deletes them. Legacy live trash
    // (`trashTime` on a character) is migrated to that shape shortly after
    // boot, best effort — see characterArchive.migrateLegacyTrash.
    if (!targetDb) {
        setDatabase(db);
        checkCharOrder();
    }
    return db;
}

/** A delayed cleanup must not reclaim a released lock or use an old
 * screen's copy of the chat list to decide which drafts can be deleted. */
async function maintainLibrary() {
    const [{ currentRole, screenRest }, { deviceSyncState }] = await Promise.all([
        import('./sync/screenRest.svelte'), import('./sync/deviceSyncStatus.svelte'),
    ])
    const db = getDatabase()
    const epoch = deviceSyncState.status?.dataEpoch
    const allowed = () => {
        if (screenRest.resting || screenRest.switching || document.hidden || db !== getDatabase()) return false
        const { status, unreachable } = deviceSyncState
        if (unreachable || !status || status.syncing || status.dataEpoch !== epoch) return false
        const role = currentRole(status)
        return role === 'active' || role === 'unassigned'
    }
    if (!allowed()) return
    const lock = await forageStorage.getWriterLockState()
    if ((lock !== 'active' && lock !== 'free') || !allowed()) return
    await sweepOrphanDrafts(() => liveDraftKeys(db), allowed)
    if (!allowed()) return
    if (db.characters.some(c => c?.trashTime)) await migrateLegacyTrash(allowed)
    if (allowed()) await cleanChunks(allowed)
}

function liveDraftKeys(db: ReturnType<typeof getDatabase>) {
    const validDraftKeys = new Set<string>();
    for (const char of db.characters) {
        if (!char?.chaId) continue;
        for (const chat of char.chats ?? []) {
            if (chat?.id) validDraftKeys.add(chatDraftKey(char.chaId, chat.id));
        }
    }
    // Deactivated characters keep their chats server-side; their drafts stay too.
    for (const stub of db.nodeOnlyArchivedCharacters ?? []) {
        if (!stub?.chaId) continue;
        for (const id of stub.chatIds ?? []) validDraftKeys.add(chatDraftKey(stub.chaId, id));
    }
    return validDraftKeys;
}

/**
 * Purges chunks of data that are not needed.
 */
async function cleanChunks(allowed: () => boolean) {
    const db = getDatabase()
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'risu-auth': await forageStorage.createAuth(),
    }
    const sessionId = await forageStorage.getSessionId()
    if (sessionId) headers['x-session-id'] = sessionId

    if (!allowed()) return
    const response = await fetch('/api/db/assets/auto-sweep', {
        method: 'POST',
        headers,
        body: JSON.stringify({ assets: db.nodeOnlyAutoCleanAssets === true }),
    })
    // A handoff can still win the race after the last local check.
    // The server then refuses the background job. Do not claim or retry.
    if (response.status === 423) return
    if (!response.ok) {
        let message = `auto-sweep failed: ${response.status}`
        try {
            const body = await response.json()
            if (body?.error) message += ` ${body.error}`
        } catch { /* non-json error body */ }
        throw new Error(message)
    }
}


/**
 * Assigns unique IDs to characters and chats.
 */
function assignIds() {
    if (!DBState?.db?.characters) {
        return
    }
    const assignedIds = new Set<string>()
    for (let i = 0; i < DBState.db.characters.length; i++) {
        const cha = DBState.db.characters[i]
        if (!cha.chaId) {
            cha.chaId = uuidv4()
        }
        if (assignedIds.has(cha.chaId)) {
            console.warn(`Duplicate chaId found: ${cha.chaId}. Assigning new ID.`);
            cha.chaId = uuidv4();
        }
        assignedIds.add(cha.chaId)
        for (let i2 = 0; i2 < cha.chats.length; i2++) {
            const chat = cha.chats[i2]
            if (!chat.id) {
                chat.id = uuidv4()
            }
            if (assignedIds.has(chat.id)) {
                console.warn(`Duplicate chat ID found: ${chat.id}. Assigning new ID.`);
                chat.id = uuidv4();
            }
            assignedIds.add(chat.id)
        }
    }
}
