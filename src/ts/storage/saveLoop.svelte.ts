import { standaloneWeb } from '../web/standalone'
// The save loop: tracks edits to the database ($effect), and sends them to the
// server — chat bodies (/api/chat-content), then the database as a patch
// (/api/patch) or a full write (/api/write) — with conflict rebase, retries and
// the writer-role handoff between tabs and devices. Moved out of
// globalApi.svelte.ts (0.9.0 R1), which re-exports it.
import { freezeProbe, noteFreezeProbe } from 'src/lib/UI/RenderGuard/freezeWatch.svelte'
import { sleep } from "../util"
import { v4 } from 'uuid';
import { tick } from "svelte";
import { get } from "svelte/store";
import { safeSubscriber } from 'src/ts/safeSubscriber'
import { setDatabase } from "./databaseMigrate";
import { getDatabase, getShownCharacter } from "./databaseAccess.svelte";
import type { Database } from "./database.svelte";
import { selectedCharID, DBState } from "../stores.svelte";
import { recordDbTransferSize } from "../transferSize";
import { newSaveTiming, recordSaveSample, type SaveOutcome, type SaveTiming } from "./saveMetrics";
import { suppressUnloadPrompt } from "../../preload";
import { alertClear, alertConfirmMulti, alertError, alertNormalWait, alertWait, notifyError, notifyInfo } from "../alert";
import { listenForSyncArrivals, SYNC_DATA_ARRIVED_EVENT } from '../sync/dataEpoch'
import { reopeningAfterSync, trackHomeArrival } from '../sync/editorEntry'
import { isScreenResting, pendingScreenSwitch, SCREEN_REST_EVENT } from "../sync/screenRest.svelte";
import { canDecodeRisuSaveOffline, decodeRisuSave, findDangerousChatOps, normalizeJSON, RisuSaveEncoder, RisuSavePatcher, type toSaveType } from "./risuSave";
import { isHydrating, saveChatToServer, chatToStub, stubToPlaceholder, hydrationJustApplied, classifyChat, convertStubsToPlaceholders } from "./chatStorage";
import { ChatEditConflictError } from "./chatDeltaSync";
import { saveImportedChats, type ImportedChat } from "./transferChats";
import { registerMemoryTrimHook } from "../memoryTrim";
import { ConflictError, type PersistWarning } from "./nodeStorage";
import { supportsPatchSync } from "../platform";
import { language } from "src/lang";
import { chatTouch, chunkedTouch, deepTouch } from "../gui/deepTouch.svelte";
import { deselectCharacter } from "../characterBasics";
import { mergeServerDbWithTrackedLocalChanges, withTrackedCharacters, hasAmbiguousCharacterIds } from "./rebaseMerge";
import { bootIdBaseline, bootRootBaseline, idChangesSince, rootChangesSince } from "./bootSaveCheck";
import { generationStates, isAnyGenerating, chatGenKey, notifyDatabaseRebased, abortGeneration } from "../process/generationState";
import { addLog } from '../log'
import { forageStorage } from "./forageStorage";
import { downloadFile } from "./fileIO";

/** A save the server will keep refusing in this state (or one that keeps
 *  conflicting after repeated rebases). Not transient: retrying re-downloads
 *  the whole DB for the same answer, so triggerSave surfaces it at once
 *  instead of feeding it to the generic retry/backoff path. */
export class SaveRejectedError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'SaveRejectedError'
    }
}

let lastBaselineResyncAt = 0
const BASELINE_RESYNC_MIN_INTERVAL_MS = 5 * 60_000

// One line for the system log: counts and flags first, because the message
// is the dedupe key and gets truncated, so the stable discriminator must
// survive the cut ahead of the (possibly long) id lists.
function summarizeHashMismatch(report: ReturnType<RisuSavePatcher['describeHashMismatch']>): string {
    const keySetDiffs = report.roots.onlyLocal.length + report.roots.onlyRemote.length
        + report.characters.onlyLocal.length + report.characters.onlyRemote.length
    const duplicates = report.duplicateCharIds.length + report.serverDuplicateCharIds.length
    return [
        `roots:${report.roots.mismatched.length} chars:${report.characters.mismatched.length} keyset:${keySetDiffs} dup:${duplicates}`,
        report.compositionOnly ? 'composition-only' : '',
        report.roots.mismatched.length ? `[${report.roots.mismatched.join(',')}]` : '',
        report.characters.mismatched.length ? `[${report.characters.mismatched.join(',')}]` : '',
    ].filter(Boolean).join(' ')
}

function errorMessage(error: unknown): string {
    if (error instanceof Error && error.message) return error.message
    if (typeof error === 'string') return error
    try {
        return JSON.stringify(error) ?? String(error)
    } catch {
        return String(error)
    }
}

let lastSave = ''
export let saving = $state({
    state: false
})

/**
 * Saves the current state of the database.
 * 
 * @returns {Promise<void>} - A promise that resolves when the database has been saved.
 */
// Kept for upstream parity (callers still set it). saveDb builds a fresh
// encoder for every full write, so nothing here reads it any more.
export let requiresFullEncoderReload = $state({
    state: false
})

let requestImmediateSaveImpl: ((options?: {
    forceFullWrite?: boolean
}) => Promise<void> | void) = () => {}
let flushSavesImpl: () => Promise<boolean> = async () => false
let flushSavesFullImpl: () => Promise<boolean> = async () => false
let hasUnsavedChangesImpl: () => boolean = () => false
let trackCharacterForSaveImpl: (chaId: string) => void = () => {}
let trackChatForSaveImpl: (chaId: string, chatId: string) => void = () => {}
let trackImportImpl: (owners: Set<string>, chats: [string, string][]) => void
let patchSyncBaseline: Database | null = null
let patchSyncBaselineBytes: Uint8Array | null = null
let patchSyncBootIds: ReturnType<typeof bootIdBaseline> | null = null
let patchSyncBootRoot: Record<string, any> | null = null
// Read by the asset manifest edits in globalApi.svelte.ts (live binding).
export let activeSavePatcher: RisuSavePatcher | null = null

// Reuse the active chat's deep observation for read-only source previews.
// The save effect only publishes this symbol and never reads it.
export const activeMessageRevision = $state({ value: Symbol() })

// Save calls made before saveDb() has its loop running (the app is still
// starting: a plugin's first run, a link import, a click right after the home
// screen shows). They used to do nothing; now they wait here and are made
// again as soon as the loop runs.
// 'failed': saveDb ended with an error before its loop ran; nothing will
// save in this page life, so calls do nothing again (as before this queue).
let saveLoopState: 'pending' | 'running' | 'failed' = 'pending'
let saveLoopRunning = false
let saveDbStarted = false
const callsBeforeSaveLoop = {
    characters: [] as string[],
    chats: [] as [string, string][],
    immediate: null as { forceFullWrite: boolean } | null,
}
// Resolves true when the loop runs, false when saveDb failed before it.
let settleSaveLoop: (running: boolean) => void = () => {}
const saveLoopSettled = new Promise<boolean>((resolve) => { settleSaveLoop = resolve })
// A flushSaves() caller waits this long for a loop that is starting; past it
// (the loop never came up) it gets false, as it did before.
const FLUSH_WAIT_FOR_SAVE_LOOP_MS = 30_000

// Surfaces server-side persist failures (Stage 1 visibility — see issues.md).
// The same failure is re-attached on every patch response until cleared, so we
// dedupe by timestamp to fire one toast per distinct failure event.
let lastShownPersistWarningTs = 0

function showPersistWarningOnce(warning: PersistWarning) {
    if (warning.timestamp <= lastShownPersistWarningTs) return
    lastShownPersistWarningTs = warning.timestamp

    // Stub-flag-loss is the chat-data corruption guard firing at the disk
    // boundary — this means the persist was REFUSED, not that the save was
    // safely re-routed. Show the dedicated "save aborted" toast so the user
    // knows their latest changes may not be on disk yet.
    if (warning.source && warning.source.includes('stub-flag-loss')) {
        showChatGuardPersistAbortToast()
        return
    }

    const sizeStr = warning.attemptedSize != null
        ? ` (${language.errors.persistFailureAttemptedSize} ${(warning.attemptedSize / 1024 / 1024 / 1024).toFixed(2)}GB)`
        : ''
    notifyError(`${language.errors.persistFailureTitle}${sizeStr}`, {
        description: warning.message,
        source: 'persist-failure',
    })
}

// Throttle the client/server-PATCH chat-guard toast — the underlying root
// cause may keep firing every 5s save cycle, and we don't want to spam the
// user. One toast per 5-minute window is enough to surface the situation.
// Guards 2/3 fall through to a safe full-write so the data IS persisted —
// the toast is informational, not actionable.
const CHAT_GUARD_TOAST_INTERVAL_MS = 5 * 60 * 1000
let lastChatGuardToastTs = 0

function showChatGuardToastThrottled(source: 'client' | 'server') {
    const now = Date.now()
    if (now - lastChatGuardToastTs < CHAT_GUARD_TOAST_INTERVAL_MS) return
    lastChatGuardToastTs = now
    notifyError(language.errors.chatGuardTitle, {
        description: `${language.errors.chatGuardDesc} [${source}]`,
        source: 'chat-guard',
    })
}

// Persist-side guard (guard 1) refuses the disk write outright — there is no
// fallback path that recovers this cycle's changes automatically. Use a
// shorter throttle (30s) since this is more severe and actionable: the user
// should be aware before refreshing that their latest changes might not be
// persisted. Each separate persist-failure timestamp on the server gates this
// path via showPersistWarningOnce, so a single corruption won't repeat-toast.
const CHAT_GUARD_PERSIST_TOAST_INTERVAL_MS = 30 * 1000
let lastChatGuardPersistToastTs = 0

// Verbose chat-guard dump is gated behind a localStorage flag so chronic
// root-cause environments (e.g. a still-corrupt v1.4.x install) don't flood
// the console every 5-second save cycle. Toggle with:
//   localStorage.setItem('risu-chat-guard-debug', '1')
const CHAT_GUARD_DEBUG_KEY = 'risu-chat-guard-debug'
function isChatGuardDebugEnabled(): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(CHAT_GUARD_DEBUG_KEY) === '1'
    } catch {
        return false
    }
}

function showChatGuardPersistAbortToast() {
    const now = Date.now()
    if (now - lastChatGuardPersistToastTs < CHAT_GUARD_PERSIST_TOAST_INTERVAL_MS) return
    lastChatGuardPersistToastTs = now
    notifyError(language.errors.chatGuardPersistTitle, {
        description: language.errors.chatGuardPersistDesc,
        source: 'chat-guard-persist',
    })
}

// Dev-only preview helpers — bypass throttling so the dev panel always shows
// the toast immediately. Mirror the production helpers above so any wording
// or source-tag tweak shows up in the preview without extra synchronization.
export function previewChatGuardToast(variant: 'client' | 'server' | 'server-persist') {
    if (variant === 'server-persist') {
        notifyError(language.errors.chatGuardPersistTitle, {
            description: language.errors.chatGuardPersistDesc,
            source: 'chat-guard-persist',
        })
        return
    }
    notifyError(language.errors.chatGuardTitle, {
        description: `${language.errors.chatGuardDesc} [${variant}]`,
        source: 'chat-guard',
    })
}

export function previewPersistFailureToast() {
    notifyError(`${language.errors.persistFailureTitle} (${language.errors.persistFailureAttemptedSize} 2.10GB)`, {
        description: 'preview: simulated kvSet failure (BLOB size > INT_MAX)',
        source: 'persist-failure',
    })
}

export function requestImmediateSave(options?: {
    forceFullWrite?: boolean
}) {
    if (!saveLoopRunning) {
        if (saveLoopState === 'failed') return
        callsBeforeSaveLoop.immediate = {
            forceFullWrite: !!(callsBeforeSaveLoop.immediate?.forceFullWrite || options?.forceFullWrite),
        }
        return
    }
    return requestImmediateSaveImpl(options)
}

/**
 * Resolves true once every change made before the call has reached the
 * server; false when saving keeps failing (the changes stay queued).
 */
export function flushSaves(): Promise<boolean> {
    if (!saveLoopRunning) return flushAfterBoot(false)
    return flushSavesImpl()
}

function flushAfterBoot(full: boolean): Promise<boolean> {
    // No loop can start during an account import or after failed initialization.
    if (!saveDbStarted || saveLoopState === 'failed') return Promise.resolve(false)
    return Promise.race([
        saveLoopSettled.then(running => {
            if (!running) return false
            return full ? flushSavesFullImpl() : flushSavesImpl()
        }),
        sleep(FLUSH_WAIT_FOR_SAVE_LOOP_MS).then(() => false),
    ])
}

/**
 * Like flushSaves, without relying on the edit tracking: first marks
 * everything an edit could have touched — the root settings, presets,
 * modules, plugins, every character, and every loaded chat of the selected
 * character — then saves. For the frozen-screen reload
 * (RenderGuard/freezeWatch.svelte.ts): when the tracking root itself stopped,
 * the edits since then were never marked, and flushSaves would answer
 * "nothing to save". Unchanged parts cost a hash (patch sync) or are written
 * again as they are; chats are uploaded only for the selected character, so
 * an edit to another character's open chat made during a freeze is not
 * covered (flushSaves cannot see it either).
 */
export function flushSavesFull(): Promise<boolean> {
    if (!saveLoopRunning) return flushAfterBoot(true)
    return flushSavesFullImpl()
}

/** True when local edits, a debounce timer, or an in-flight save have not yet landed on the server. */
export function hasUnsavedChanges(): boolean {
    if (!saveLoopRunning) {
        // The Svelte effects already track edits while the initial patch
        // baseline is being decoded. A handoff must not interpret an empty
        // queue of explicit API calls as a clean page during this interval.
        return saveDbStarted || saveLoopState === 'failed'
            || callsBeforeSaveLoop.characters.length > 0
            || callsBeforeSaveLoop.chats.length > 0
            || callsBeforeSaveLoop.immediate !== null
    }
    return hasUnsavedChangesImpl()
}

/** Include this character in the next save even if nothing tracked it. */
export function trackCharacterForSave(chaId: string) {
    if (!saveLoopRunning) {
        if (chaId && saveLoopState !== 'failed') callsBeforeSaveLoop.characters.push(chaId)
        return
    }
    trackCharacterForSaveImpl(chaId)
}

/**
 * Include this chat's body in the next save. Only the chat on screen is
 * tracked automatically, so a write to any other chat needs this; a failed
 * save keeps it queued like any other change.
 */
export function trackChatForSave(chaId: string, chatId: string) {
    if (!saveLoopRunning) {
        if (chaId && chatId && saveLoopState !== 'failed') callsBeforeSaveLoop.chats.push([chaId, chatId])
        return
    }
    trackChatForSaveImpl(chaId, chatId)
}

/** Only for new chat IDs issued by the one-click transfer planner. */
export function trackImportForSave(owners: Set<string>, chats: [string, string][]) {
    if (saveLoopRunning && trackImportImpl) return trackImportImpl(owners, chats)
    for (const id of owners) trackCharacterForSave(id)
    for (const [owner, id] of chats) trackChatForSave(owner, id)
}

export function setPatchSyncBaseline(data: Database | null) {
    patchSyncBaselineBytes = null
    patchSyncBootIds = null
    patchSyncBootRoot = null
    if (!data) {
        patchSyncBaseline = null
        return
    }
    if (!supportsPatchSync) {
        // Without patch sync (e.g. standalone web), only boot id and root
        // checks read the baseline; cloning characters/presets/modules would
        // be discarded immediately.
        patchSyncBaseline = null
        patchSyncBootIds = bootIdBaseline(data)
        patchSyncBootRoot = safeStructuredClone(bootRootBaseline(data))
        return
    }
    patchSyncBaseline = safeStructuredClone(data) as Database
}

/**
 * Seed the boot baseline from the raw database.bin bytes already fetched at
 * boot, deferring the baseline decode until after first paint instead of
 * running a synchronous full-DB structuredClone on the critical boot path.
 */
export function setPatchSyncBaselineBytes(bytes: Uint8Array, decoded: Database) {
    patchSyncBaseline = null
    patchSyncBaselineBytes = null
    patchSyncBootIds = bootIdBaseline(decoded)
    patchSyncBootRoot = null
    if (!supportsPatchSync) {
        patchSyncBootRoot = safeStructuredClone(bootRootBaseline(decoded))
        return
    }
    if (canDecodeRisuSaveOffline(bytes)) {
        patchSyncBaselineBytes = bytes
        return
    }
    patchSyncBaseline = safeStructuredClone(decoded) as Database
}

export async function saveDb(painted?: Promise<void>) {
    saveDbStarted = true
    try {
        await runSaveDb(painted)
    } catch (error) {
        // Ended before its loop ran (patcher.init and the like): nothing
        // will save, so drop the queued calls and answer flushSaves false at
        // once, as before the queue existed. The error goes on as it did.
        if (!saveLoopRunning) {
            saveLoopState = 'failed'
            saveDbStarted = false
            callsBeforeSaveLoop.characters = []
            callsBeforeSaveLoop.chats = []
            callsBeforeSaveLoop.immediate = null
            settleSaveLoop(false)
        }
        throw error
    }
}

// When the previous page life ended in a reload-on-return. Stale again
// soon after one means something keeps saving elsewhere (a tab left open
// on another device): another silent reload would only repeat, so the
// user is asked instead, and confirming takes the lock (claimAndReload).
const RETURN_RELOAD_REPEAT_MS = 60_000
// Device sync changed this device's data (deviceSyncStatus sees the
// server's dataEpoch rise), which also turned this page's session stale.
// Act before the next edit meets a 423: reload through the reload-on-return
// path when nothing would be lost, otherwise only offer the reload. The
// 423 handoff stays the last guard either way.
const SYNC_RELOAD_IDLE_MS = 5000
const MAX_CONSECUTIVE_SAVE_RETRIES = 5

// The save loop's state for this page's life. runSaveDb makes one and every
// step function below takes it; these were locals of runSaveDb before.
interface SaveLoopRun {
    // Ids of the database as the server sent it at boot (bootstrap's
    // setPatchSyncBaseline), to find what changed before the change effects
    // take their first look.
    bootIds: ReturnType<typeof bootIdBaseline> | null
    // The root part of the boot baseline, kept only until runBootRootCheck
    // (after the loop starts).
    bootRoot: Record<string, any> | null
    bootFlushQueued: boolean
    wakeBeforePaint: (() => void) | null
    changed: boolean
    gotChannel: boolean
    sessionID: string
    saveInFlight: Promise<void> | null
    // Serializes concurrent flushSaves() callers so they cannot ping-pong
    // saveInFlight during each other's post-save tick and burn the retry cap.
    flushInFlight: Promise<boolean> | null
    // Cancels the debounced edit timer once triggerSave already took the batch.
    clearSaveTimeout: (() => void) | null
    hasPendingSaveTimeout: boolean
    // Save attempts are numbered as they start; lastSavedSeq is the latest one
    // that ended 'saved'. flushSaves compares the two.
    saveSeq: number
    lastSavedSeq: number
    // Edits are numbered as the change effects see them; savedEditSeq is the
    // highest one a successful save started after. The difference is what a
    // session handoff would lose (the tracker itself always keeps the
    // selected character, so it cannot answer that).
    editSeq: number
    savedEditSeq: number
    // Chats the server already holds, per character: from the boot baseline
    // when there is one, so a chat that appeared during the start still
    // counts as new and gets its body uploaded.
    // Own Set objects: these are updated after saves, bootIds must stay as
    // the server sent it until the check after the loop starts.
    knownChatIdsByCharacter: Map<string, Set<string>>
    importedChats: Map<string, string>
    channel: BroadcastChannel | undefined
    // Every way this tab loses the writer role ends here. Saving stops first
    // (gotChannel); a reload then follows, on its own for a return check
    // with nothing unsaved, otherwise once the user confirmed it, with any
    // unsaved edits downloadable first. Cancel keeps the tab open with saving
    // paused.
    handoffDialogOpen: boolean
    chatEditConflict: boolean
    lastHandoffClosedAt: number
    // "Rest this screen" (sync/screenRest): another screen on this server is
    // in use. This one saves nothing and never reloads, asks or takes the
    // lock back on its own; "use again" claims and reloads.
    screenResting: boolean
    // Reload-on-return: while this tab was hidden, another device may have
    // taken the writer lock and changed data. Check the moment the user comes
    // BACK — right then nothing is in progress, so a refresh costs nothing —
    // instead of at the next write, where a 423 would eat the very change
    // being saved. Only 'stale' reloads (the other device actually wrote);
    // 'fresh' means our copy is still current and the next user action simply
    // takes the lock back with no reload at all.
    lastLockReturnCheck: number
    returnReloadAt: number
    lastInputAt: number
    // A sync reload held back until RETURN_RELOAD_REPEAT_MS has passed since
    // the previous automatic reload: another device editing steadily is not
    // the stuck-holder case that guard asks about, so wait instead of asking.
    syncReloadTimer: ReturnType<typeof setTimeout> | null
    changeTracker: toSaveType
    patcher: RisuSavePatcher
    // Set while the boot root check (after the loop starts) is waiting
    // for an idle moment; flushImmediate runs it early when the page leaves.
    runBootRootCheck: (() => void) | null
    savetrys: number
    // After repeated failures the loop waits until this time before retrying.
    saveRetryAt: number
    consecutiveRetries: number
    waitForChange: (ms: number) => Promise<void>
}

// Same values, in the same order, as the locals runSaveDb used to declare.
// Nothing here waits, so making them all before runSaveDb's first statement
// gives what the old declarations gave.
function createSaveLoopRun(): SaveLoopRun {
    // Not bound to a local of runSaveDb's own: that function never returns,
    // and a local would keep the whole baseline copy alive for the page's life.
    const bootIds = patchSyncBootIds ?? (patchSyncBaseline ? bootIdBaseline(patchSyncBaseline) : null)
    const bootRoot: Record<string, any> | null = patchSyncBootRoot ?? (patchSyncBaseline ? bootRootBaseline(patchSyncBaseline) : null)
    patchSyncBootIds = null
    patchSyncBootRoot = null
    const sessionID = v4()
    const knownChatIdsByCharacter = bootIds
        ? new Map([...bootIds.characters].map(([chaId, ids]) => [chaId, new Set(ids)] as [string, Set<string>]))
        : new Map<string, Set<string>>(
        (getDatabase()?.characters ?? [])
            .filter(character => character?.chaId)
            .map(character => [
                character.chaId,
                new Set((character.chats ?? []).map(chat => chat?.id).filter(Boolean)),
            ])
    )
    const screenResting = isScreenResting()
    const changeTracker: toSaveType = {
        character: [],
        chat: [],
        root: false,
        botPreset: false,
        modules: false,
        plugins: false,
        // Always false: plugin values are in the server kv, not the DB.
        pluginCustomStorage: false
    }
    const patcher = new RisuSavePatcher()
    let changedFlag = false
    let wakeLoop: (() => void) | null = null
    return {
        bootIds,
        bootRoot,
        bootFlushQueued: false,
        wakeBeforePaint: null,
        get changed() { return changedFlag },
        set changed(v: boolean) {
            changedFlag = v
            if (v && wakeLoop) {
                const fn = wakeLoop
                wakeLoop = null
                fn()
            }
        },
        waitForChange(ms: number) {
            return new Promise<void>((resolve) => {
                const done = () => {
                    clearTimeout(timer)
                    if (wakeLoop === done) wakeLoop = null
                    resolve()
                }
                const timer = setTimeout(done, ms)
                wakeLoop = done
            })
        },
        gotChannel: false,
        sessionID,
        saveInFlight: null,
        flushInFlight: null,
        clearSaveTimeout: null,
        hasPendingSaveTimeout: false,
        saveSeq: 0,
        lastSavedSeq: 0,
        editSeq: 0,
        savedEditSeq: 0,
        knownChatIdsByCharacter,
        importedChats: new Map(),
        channel: undefined,
        handoffDialogOpen: false,
        chatEditConflict: false,
        lastHandoffClosedAt: 0,
        screenResting,
        lastLockReturnCheck: 0,
        returnReloadAt: 0,
        lastInputAt: 0,
        syncReloadTimer: null,
        changeTracker,
        patcher,
        runBootRootCheck: null,
        savetrys: 0,
        saveRetryAt: 0,
        consecutiveRetries: 0,
    }
}

let inactiveSnapshot: (() => string) | undefined

/** A local recovery export only. Never replay an inactive tab's edits over
 * the newly activated server. This uses the same blocks as the 423 dialog. */
export async function downloadInactiveEdits() {
    if (!inactiveSnapshot) return false
    const json = inactiveSnapshot()
    if (!json) return false
    await downloadFile('RisuPost-inactive-' + Date.now() + '.json', json)
    return true
}

// Keep the raw bytes and decoded snapshot out of the never-ending save loop.
// A retry or live edit must never become the original server baseline.
async function seedBootPatcher(run: SaveLoopRun) {
    let baseline = patchSyncBaseline
    patchSyncBaseline = null
    if (!baseline && patchSyncBaselineBytes) {
        const decoded = decodeRisuSave(patchSyncBaselineBytes)
        patchSyncBaselineBytes = null
        baseline = await decoded as Database
        if (!baseline || typeof baseline !== 'object' || Array.isArray(baseline)) {
            throw new Error('Invalid initial save baseline')
        }
        run.bootRoot = bootRootBaseline(baseline)
    }
    await run.patcher.init(baseline ?? getDatabase(), baseline ? () => !run.bootFlushQueued : undefined)
    activeSavePatcher = run.patcher
}

async function runSaveDb(painted?: Promise<void>) {
    const run = createSaveLoopRun()

    watchWriterRole(run)
    inactiveSnapshot = () => {
        if (!run.screenResting) return ''
        const composer = document.querySelector<HTMLTextAreaElement>('.text-input-area')?.value
        const translation = document.querySelector<HTMLTextAreaElement>('#messageInputTranslate')?.value
        return buildUnsavedEditsJson(run, { composer, translation })
    }
    // Establish the live baseline before yielding to a frame or hashing
    // the server baseline, otherwise early edits become invisible.
    startChangeTracking(run)
    const hasDeferredBaseline = !!(patchSyncBaseline || patchSyncBaselineBytes)
    if (painted && hasDeferredBaseline && !run.bootFlushQueued) {
        // A departing mobile WebView can stop delivering frames and timers.
        // Start preparing the baseline in the pagehide turn in that case.
        const leaving = new Promise<void>(resolve => { run.wakeBeforePaint = resolve })
        await Promise.race([painted, leaving])
        run.wakeBeforePaint = null
    }
    if (supportsPatchSync) {
        await seedBootPatcher(run)
    } else {
        activeSavePatcher = null
        patchSyncBaseline = null
        patchSyncBaselineBytes = null
    }
    installSaveEntryPoints(run)
    await startBootChecks(run)
    if (!standaloneWeb) {
        registerMemoryTrimHook((level) => {
            // Only dehydrate confirmed-saved inactive characters' chats when
            // there are zero unsaved edits and no active generation.
            if (level < 15) return
            if (run.changed || run.saveInFlight || run.editSeq !== run.savedEditSeq) return
            if (run.changeTracker.chat.length > 0 || get(isAnyGenerating)) return
            const chars = DBState.db?.characters
            if (!Array.isArray(chars) || chars.length === 0) return
            const activeIdx = get(selectedCharID)
            const keys: string[] = []
            for (let i = 0; i < chars.length; i++) {
                if (i === activeIdx) continue
                const cha = chars[i]
                if (!cha?.chaId || !Array.isArray(cha.chats)) continue
                const known = run.knownChatIdsByCharacter.get(cha.chaId)
                if (!known || known.size === 0) continue
                for (let j = 0; j < cha.chats.length; j++) {
                    const chat = cha.chats[j]
                    if (!chat?.id || chat._placeholder || isHydrating(cha.chaId, chat.id)) continue
                    if (!known.has(chat.id)) continue
                    if (!Array.isArray(chat.message) || chat.message.length === 0) continue
                    const key = `${cha.chaId}/${chat.id}`
                    hydrationJustApplied.add(key)
                    keys.push(key)
                    cha.chats[j] = stubToPlaceholder(chatToStub(chat))
                }
            }
            if (keys.length > 0) {
                void tick().then(() => {
                    for (const key of keys) hydrationJustApplied.delete(key)
                })
            }
        })
    }
    await saveLoopForever(run)
}

// Writer role: another tab taking over, screen rest, the return check, the
// sync-arrived reload and input tracking for it.
function watchWriterRole(run: SaveLoopRun) {
    if (!standaloneWeb && window.BroadcastChannel) {
        run.channel = new BroadcastChannel('risu-db')
    }

    if (run.channel) {
        run.channel.onmessage = (ev) => {
            if (ev.data === run.sessionID) {
                return
            }
            handOffSession(run)
        }
    }
    // Cross-device single-writer lock: mirrors BroadcastChannel behavior
    // across devices via server-side session check (423 → deactivate).
    // With reload-on-return below, a write actually reaching 423 means TRUE
    // simultaneous use of two devices, or a tab left open on another device
    // that keeps saving on its own — rare, and the attempted change cannot
    // be saved — so it stays an explicit blocking modal, never an automatic
    // reload that would eat the user's action without a word. Its OK claims
    // the lock for this tab (claimAndReload).
    window.addEventListener('risu-session-deactivated', (event: Event) => handOffSession(run, event))

    if (run.screenResting) run.gotChannel = true
    window.addEventListener(SCREEN_REST_EVENT, () => {
        run.screenResting = true
        run.gotChannel = true
    })

    window.addEventListener('focus', () => checkWriterLockOnReturn(run))
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkWriterLockOnReturn(run)
    })

    // Post-handoff notice from a reload-on-return in the previous page life.
    // Delayed so the toast container is mounted before it fires.
    try {
        const handoffReload = sessionStorage.getItem('risu-session-handoff-reload')
        if (handoffReload) {
            sessionStorage.removeItem('risu-session-handoff-reload')
            run.returnReloadAt = Number(handoffReload) || 0
            setTimeout(() => notifyInfo(language.sessionHandoffReload), 1500)
        }
    } catch { /* storage unavailable — skip the notice */ }

    for (const type of ['keydown', 'pointerdown', 'input', 'wheel', 'touchstart']) {
        window.addEventListener(type, () => {
            run.lastInputAt = Date.now()
            if (run.syncReloadTimer) {
                clearTimeout(run.syncReloadTimer)
                run.syncReloadTimer = null
                void showSyncArrivedToast(run)
            }
        }, { capture: true, passive: true })
    }

    let arrivals = Promise.resolve()
    window.addEventListener(SYNC_DATA_ARRIVED_EVENT, (event) => {
        const epoch = (event as CustomEvent<{ epoch: number }>).detail?.epoch
        arrivals = arrivals.then(() => onSyncDataArrived(run, epoch)).catch(() => { /* the 423 path still guards */ })
        if (!run.screenResting && get(selectedCharID) < 0) trackHomeArrival(arrivals)
    })
    if (standaloneWeb) return
    listenForSyncArrivals()
    void import("../sync/deviceSyncStatus.svelte").then((m) => m.startDeviceSyncPolling()).catch(() => {})
}

// The change effects that mark what to save.
function startChangeTracking(run: SaveLoopRun) {
    $effect.root(() => {

        // The freeze watch checks that this root (edit tracking for saves)
        // still runs its effects (src/lib/UI/RenderGuard/freezeWatch.svelte.ts).
        $effect(() => { noteFreezeProbe('save', freezeProbe.n) })

        let selIdState = $state(0)
        let knownCharacterIds = new Set<string>((getDatabase()?.characters ?? []).map((character) => character?.chaId).filter(Boolean))
        let didInitRootEffect = false
        let didInitBotPresetEffect = false
        let didInitModulesEffect = false
        let didInitPluginsEffect = false
        let didInitGeneralEffect = false
        let trackedActiveChatKey = ''
        // A splice before the selection changes the index, but can leave
        // the exact same objects selected. Track the stable references so
        // metadata and message edits in that same tick are still observed.
        const activeChar = $derived(DBState?.db?.characters?.[selIdState])
        const activeChat = $derived(activeChar?.chats?.[activeChar.chatPage])
        const touchActive = chatTouch(() => activeChat)
        const touchModules = chunkedTouch(() => DBState.db.modules, 4)
        const touchPlugins = chunkedTouch(() => DBState.db.plugins, 4)
        const touchPresets = chunkedTouch(() => DBState.db.botPresets, 4)
        const activeCharacter = () => activeChar
        // reloadKeys, lastInteraction and chat metadata can change each
        // frame. Keep the large, independently editable card fields apart.
        const cardLists = {
            globalLore: chunkedTouch(() => activeCharacter()?.globalLore, 32),
            additionalAssets: chunkedTouch(() => activeCharacter()?.additionalAssets, 128),
            emotionImages: chunkedTouch(() => activeCharacter()?.emotionImages, 64),
            customscript: chunkedTouch(() => activeCharacter()?.customscript, 16),
            triggerscript: chunkedTouch(() => activeCharacter()?.triggerscript, 4),
        }

        const debounceTime = 500; // 500 milliseconds
        let saveTimeout: ReturnType<typeof setTimeout> | null = null;

        selectedCharID.subscribe(safeSubscriber('save-selected-char', (v) => {
            selIdState = v
        }))

        function saveTimeoutExecute() {
            run.editSeq++
            if (saveTimeout) {
                clearTimeout(saveTimeout);
            }
            run.hasPendingSaveTimeout = true
            saveTimeout = setTimeout(() => {
                saveTimeout = null
                run.hasPendingSaveTimeout = false
                run.changed = true;
            }, debounceTime);
        }

        run.clearSaveTimeout = () => {
            if (saveTimeout) {
                clearTimeout(saveTimeout);
                saveTimeout = null;
            }
            run.hasPendingSaveTimeout = false
        }

        // Start a best-effort save immediately when the page is hidden/unloaded.
        function flushImmediate(isUnload: boolean) {
            if (!saveLoopRunning) {
                // Never consume the tracker or upload a chat before the
                // matching patch baseline exists. Visibility and pagehide
                // often arrive together, so request just one deferred flush.
                if (isUnload) void flushServerDbKeepalive()
                if (!run.bootFlushQueued) {
                    run.bootFlushQueued = true
                    run.wakeBeforePaint?.()
                    void saveLoopSettled.then(ready => {
                        if (ready && !run.gotChannel) flushImmediate(false)
                    })
                }
                return
            }
            // Leaving before the boot check ran: do it now, so what changed
            // during the start is part of this save.
            run.runBootRootCheck?.()
            run.clearSaveTimeout?.()
            run.changed = true;
            const savePromise = triggerSave(run, {
                skipBroadcast: true,
            })
            if (isUnload) {
                // pagehide may terminate the document immediately; fire keepalive flush right away.
                void flushServerDbKeepalive()
            } else {
                // On visibilitychange(hidden), flush the server's debounced DB write AFTER
                // the client patch/chat upload finishes so those edits actually reach disk.
                void savePromise.finally(() => {
                    void flushServerDbKeepalive()
                })
            }
        }
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') flushImmediate(false);
        });
        window.addEventListener('pagehide', () => flushImmediate(true));

        $effect(() => {
            for (const key in DBState.db) {
                if (
                    key !== 'characters' && key !== 'botPresets' && key !== 'modules' &&
                    key !== 'plugins' && key !== 'pluginCustomStorage'
                ) {
                    deepTouch(DBState.db[key])
                }
            }
            if (!didInitRootEffect) {
                didInitRootEffect = true
                return
            }
            run.changeTracker.root = true
            saveTimeoutExecute()
        })
        $effect(() => {
            DBState.db.botPresetsId
            try { touchPresets() } catch (e) {
                console.warn('[Save] deepTouch(botPresets) failed:', e)
                return
            }
            if (!didInitBotPresetEffect) {
                didInitBotPresetEffect = true
                return
            }
            run.changeTracker.botPreset = true
            saveTimeoutExecute()
        })
        $effect(() => {
            try { touchModules() } catch (e) {
                console.warn('[Save] deepTouch(modules) failed:', e)
                return
            }
            if (!didInitModulesEffect) {
                didInitModulesEffect = true
                return
            }
            run.changeTracker.modules = true
            saveTimeoutExecute()
        })
        $effect(() => {
            touchPlugins()
            if (!didInitPluginsEffect) {
                didInitPluginsEffect = true
                return
            }
            run.changeTracker.plugins = true
            saveTimeoutExecute()
        })
        // No effect for db.pluginCustomStorage: plugin values live in the
        // server kv (pluginStorageStore) and the DB field stays {} forever, so
        // toSave.pluginCustomStorage is always false.
        $effect(() => {
            const currentCharacterIds = (DBState?.db?.characters ?? []).map((character) => character?.chaId).filter(Boolean)
            deepTouch(currentCharacterIds)

            const currentCharacterIdSet = new Set<string>(currentCharacterIds)
            for (const previousCharacterId of knownCharacterIds) {
                if (!currentCharacterIdSet.has(previousCharacterId)) {
                    run.changeTracker.character = [previousCharacterId, ...run.changeTracker.character.filter((v) => v !== previousCharacterId)]
                }
            }
            // A character added without being opened (an import) must be
            // tracked too: chat bodies are uploaded only for tracked
            // characters, so its chats would otherwise reach the server as
            // bodiless stubs. Appended, so the selected-character slot at the
            // head of the list keeps its meaning.
            for (const currentCharacterId of currentCharacterIdSet) {
                if (!knownCharacterIds.has(currentCharacterId) && !run.changeTracker.character.includes(currentCharacterId)) {
                    run.changeTracker.character.push(currentCharacterId)
                }
            }
            knownCharacterIds = currentCharacterIdSet

            if (DBState?.db?.characters?.[selIdState]) {
                for (const key in DBState.db.characters[selIdState]) {
                    // Exclude chats — chat changes are tracked via chat-specific server save, not database.bin
                    if (Object.hasOwn(cardLists, key)) {
                        cardLists[key]()
                    } else if (key !== 'chats') {
                        deepTouch(DBState.db.characters[selIdState][key])
                    }
                }
                // Track stub metadata and chat ordering for database.bin persistence.
                deepTouch(DBState.db.characters[selIdState].chats.map(c => ({
                    id: c.id,
                    name: c.name,
                    lastDate: c.lastDate,
                    folderId: c.folderId,
                    modules: c.modules,
                })))
                if (run.changeTracker.character[0] !== DBState.db.characters[selIdState]?.chaId) {
                    run.changeTracker.character.unshift(DBState.db.characters[selIdState]?.chaId)
                }
            }
            if (!didInitGeneralEffect) {
                didInitGeneralEffect = true
                run.changeTracker.character = []
                run.changeTracker.chat = []
                return
            }
            saveTimeoutExecute()
        })
        $effect(() => {
            if (activeChat) activeMessageRevision.value = touchActive()

            const activeChaId = activeChar?.chaId ?? ''
            const activeChatId = activeChat?.id ?? ''
            const activeKey = activeChaId && activeChatId ? `${activeChaId}|${activeChatId}` : ''

            if (!activeKey) {
                trackedActiveChatKey = ''
                return
            }

            // Selecting a different chat establishes a new baseline; only later edits are dirty.
            if (trackedActiveChatKey !== activeKey) {
                trackedActiveChatKey = activeKey
                return
            }

            if (isHydrating(activeChaId, activeChatId)) {
                return
            }

            if (
                run.changeTracker.chat[0]?.[0] !== activeChaId ||
                run.changeTracker.chat[0]?.[1] !== activeChatId
            ) {
                run.changeTracker.chat.unshift([activeChaId, activeChatId])
            }
            saveTimeoutExecute()
        })
    })
}

// Points the exported save calls (requestImmediateSave, flushSaves, ...) at this run.
function installSaveEntryPoints(run: SaveLoopRun) {
    requestImmediateSaveImpl = async (options) => {
        await tick()
        if (run.saveInFlight) {
            // A save is already in flight: wake the loop right after it
            // finishes so changes made just before this call are not delayed.
            run.changed = true
            await run.saveInFlight
            if (!options?.forceFullWrite) return
        }
        await triggerSave(run, {
            forceFullWrite: options?.forceFullWrite,
        })
    }

    // A save attempt started after the caller's changes, and it succeeded.
    // triggerSave alone cannot promise that: it hands back a save already in
    // flight (which may predate the changes) and swallows failures.
    const runFlushOnce = async (): Promise<boolean> => {
        // A caller that trusts the answer (an update install, an account
        // import) must not get "nothing to save" while the boot root check is
        // still waiting for its idle moment.
        run.runBootRootCheck?.()
        await tick()
        for (let attempt = 0; attempt < 6; attempt++) {
            if (run.saveInFlight) {
                await run.saveInFlight
                continue
            }
            if (run.gotChannel) return false // this tab no longer saves
            const before = run.saveSeq
            const edits = run.editSeq
            await triggerSave(run)
            // The flush may be followed immediately by releasing the writer
            // lock. Account for edits made while a slower write was in flight.
            await tick()
            if (run.gotChannel) return false
            if (run.editSeq !== edits || run.saveInFlight) continue
            if (run.saveSeq === before) return true // nothing was tracked
            if (run.lastSavedSeq === run.saveSeq) return true
        }
        return false
    }

    flushSavesImpl = async () => {
        // Serialize concurrent callers (e.g. character archiving and
        // screenPresence.checkpointScreen): overlapping loops otherwise take
        // turns starting saves during each other's post-save tick and exhaust
        // their retry budget even though every save succeeded.
        while (run.flushInFlight) {
            await run.flushInFlight.catch(() => {})
        }
        const current = runFlushOnce()
        run.flushInFlight = current
        try {
            return await current
        } finally {
            if (run.flushInFlight === current) run.flushInFlight = null
        }
    }

    flushSavesFullImpl = async () => {
        try {
            const db = getDatabase()
            run.changeTracker.root = true
            run.changeTracker.botPreset = true
            run.changeTracker.modules = true
            run.changeTracker.plugins = true
            for (const character of db?.characters ?? []) {
                if (character?.chaId) trackCharacterForSaveImpl(character.chaId)
            }
            const selected = db?.characters?.[get(selectedCharID)]
            if (selected?.chaId) {
                for (const chat of selected.chats ?? []) {
                    if (!chat?.id || chat._placeholder || isHydrating(selected.chaId, chat.id)) continue
                    trackChatForSaveImpl(selected.chaId, chat.id)
                }
            }
            run.editSeq++
        } catch (e) {
            // Marking failed: what was tracked still saves below.
            console.warn('[Save] Marking everything for a full save failed:', e)
        }
        return flushSavesImpl()
    }

    hasUnsavedChangesImpl = () =>
        run.changed
        || !!run.runBootRootCheck
        || !!run.saveInFlight
        || !!run.flushInFlight
        || run.hasPendingSaveTimeout
        || run.editSeq > run.savedEditSeq

    trackCharacterForSaveImpl = (chaId) => {
        if (chaId && !run.changeTracker.character.includes(chaId)) run.changeTracker.character.push(chaId)
    }
    trackChatForSaveImpl = (chaId, chatId) => {
        if (!chaId || !chatId) return
        // Counted as an unsaved edit even when the chat is already queued, so
        // a writer handoff offers to keep it instead of reloading it away.
        run.editSeq++
        if (run.changeTracker.chat.some(([c, id]) => c === chaId && id === chatId)) return
        run.changeTracker.chat.push([chaId, chatId])
    }
    trackImportImpl = (owners, chats) => {
        const tracker = run.changeTracker
        tracker.character = [...new Set([...tracker.character, ...owners])]
        const queued = new Set(tracker.chat.map(([owner, id]) => owner + '|' + id))
        for (const [owner, id] of chats) {
            const key = owner + '|' + id
            if (queued.has(key)) continue
            queued.add(key)
            tracker.chat.push([owner, id])
            if (!standaloneWeb && !run.knownChatIdsByCharacter.get(owner)?.has(id)) run.importedChats.set(id, owner)
        }
        run.editSeq += chats.length
    }
}

// Changes made before the change effects first looked.
function startBootChecks(run: SaveLoopRun) {
    // Everything that happened before this point - between bootstrap's
    // setDatabase and the change effects' first look - is invisible to them.
    // After that first look (the tick), mark it: calls queued while the loop
    // was starting, and what differs from the database the server sent.
    return (async () => {
        await tick()
        if (run.bootIds) {
            try {
                const ids = idChangesSince(run.bootIds, getDatabase())
                for (const chaId of ids.characters) trackCharacterForSaveImpl(chaId)
                if (ids.modules) run.changeTracker.modules = true
                if (ids.botPreset) run.changeTracker.botPreset = true
                if (ids.characters.length > 0 || ids.modules || ids.botPreset) {
                    run.editSeq++
                    run.changed = true
                }
            } catch (e) {
                // The loop must still start; only this check is lost.
                console.warn('[Save] Boot id check failed:', e)
            }
            run.bootIds = null
        }
        const queued = callsBeforeSaveLoop
        for (const chaId of queued.characters) trackCharacterForSaveImpl(chaId)
        for (const [chaId, chatId] of queued.chats) trackChatForSaveImpl(chaId, chatId)
        if (queued.characters.length || queued.chats.length) {
            if (queued.characters.length) run.editSeq++
            run.changed = true
        }
        const immediate = queued.immediate
        queued.characters = []
        queued.chats = []
        queued.immediate = null
        saveLoopRunning = true
        saveLoopState = 'running'
        settleSaveLoop(true)
        if (immediate) void requestImmediateSaveImpl(immediate)

        // Root settings and plugins (a plugin's setArgument at its start):
        // a whole comparison, so it waits for an idle moment after the first
        // frame. Skipped once any save has started: a patch save diffs the
        // root against the server's copy on its own, and a full write sends
        // all of it.
        if (!run.bootRoot) return
        run.runBootRootCheck = () => {
            run.runBootRootCheck = null
            const baseRoot = run.bootRoot
            run.bootRoot = null
            if (!baseRoot || run.saveSeq > 0) return
            let found: { root: boolean, plugins: boolean }
            try {
                found = rootChangesSince(baseRoot, getDatabase(), normalizeJSON)
            } catch (e) {
                console.warn('[Save] Boot root check failed:', e)
                return
            }
            if (found.root) run.changeTracker.root = true
            if (found.plugins) run.changeTracker.plugins = true
            if (found.root || found.plugins) {
                run.editSeq++
                run.changed = true
            }
        }
        const runCheck = () => run.runBootRootCheck?.()
        if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(runCheck, { timeout: 2000 })
        } else {
            setTimeout(runCheck, 500)
        }
    })()
}

// The save loop itself; never returns.
// Event-driven: wakes immediately when `run.changed = true`, avoiding 5Hz
// idle polling wakeups on battery-powered mobile and laptop devices.
async function saveLoopForever(run: SaveLoopRun) {
    while (true) {
        const now = Date.now()
        if (!run.changed) {
            const idleMs = (typeof document !== 'undefined' && document.visibilityState === 'hidden') ? 30_000 : 5_000
            await run.waitForChange(idleMs)
            continue
        }
        if (run.flushInFlight) {
            await run.flushInFlight.catch(() => {})
            continue
        }
        if (now < run.saveRetryAt) {
            await run.waitForChange(Math.min(5_000, Math.max(50, run.saveRetryAt - now)))
            continue
        }
        run.changed = false
        await triggerSave(run)
        await sleep(100)
    }
}


// The user chose to keep working in this tab: take the writer role back
// before reloading, or a holder that keeps saving on its own (a tab left
// open on another device) turns this one stale again after every reload.
// The screen stays blocked while the claim is under way; an edit that
// still slipped in (a plugin, a finishing reply) would be reloaded away,
// so then it returns false and the caller offers the unsaved-edits choice.
async function claimAndReload(run: SaveLoopRun): Promise<boolean> {
    const seq = run.editSeq
    alertWait(language.loading)
    try {
        await forageStorage.claimWriterLock()
    } catch { /* handled like a refused claim: the reload takes over with its first action */ }
    if (run.editSeq !== seq) {
        alertClear()
        return false
    }
    try { sessionStorage.setItem('risu-sync-reload', '1') } catch { /* unavailable */ }
    location.reload()
    return true
}

async function resolveSessionHandoff(run: SaveLoopRun, kind: 'tab' | 'return', reason: string | null = null) {
    if (run.handoffDialogOpen) return
    run.handoffDialogOpen = true
    try {
        if (!saveLoopRunning && !await saveLoopSettled) return
        await tick()
        run.runBootRootCheck?.()
        // A save cut off by the handoff fails and stays unsaved.
        if (run.saveInFlight) await run.saveInFlight.catch(() => {})
        if (run.editSeq <= run.savedEditSeq) {
            if (kind === 'return') {
                // A reload the user did not ask for never claims. Its
                // mark lets the next page notice a repeat; without
                // storage a repeat would go unnoticed, so ask right away.
                let marked = false
                try {
                    sessionStorage.setItem('risu-session-handoff-reload', String(Date.now()))
                    marked = true
                } catch { /* ask below */ }
                if (marked) {
                    suppressUnloadPrompt()
                    location.reload()
                    return
                }
            }
            // An account import refuses every claim, so none is asked for.
            if (reason === 'ACCOUNT_IMPORT_ACTIVE') {
                await alertNormalWait(language.risuAccountImportActive)
                location.reload()
                return
            }
            // Only the button counts as the user's answer. The dialog
            // also closes without one (cancel, outside click, or other
            // code clearing alerts), and that must not take the lock
            // from a device that may be in use: saving stays paused.
            const choice = await alertConfirmMulti(language.activeTabChange, [language.confirm])
            if (choice !== 0) {
                notifyInfo(language.sessionUnsavedPaused)
                return
            }
            if (await claimAndReload(run)) return
        }
        while (true) {
            const choice = await alertConfirmMulti(run.chatEditConflict ? language.chatEditConflictTitle : language.sessionUnsavedTitle, [
                language.sessionUnsavedDownload,
                { label: language.sessionUnsavedReload, variant: 'destructive' },
            ], language.sessionUnsavedDetail)
            if (choice === 0) {
                try {
                    await downloadFile(`pocketrisu-unsaved-edits-${Date.now()}.json`, buildUnsavedEditsJson(run))
                } catch (error) {
                    notifyError(error, { source: 'session-handoff' })
                }
                continue
            }
            if (choice === 1) {
                if (run.chatEditConflict || reason === 'ACCOUNT_IMPORT_ACTIVE') {
                    location.reload()
                    return
                }
                if (await claimAndReload(run)) return
                continue
            }
            notifyInfo(language.sessionUnsavedPaused)
            return
        }
    } finally {
        run.handoffDialogOpen = false
        run.lastHandoffClosedAt = Date.now()
    }
}

// What the handoff would lose, as readable JSON: the tracked characters
// with their loaded chats, and the root/preset/module blocks when those
// were edited. Not the whole DB: that can exceed the JS string limit, and
// chats that were never opened are only stubs here anyway.
function buildUnsavedEditsJson(run: SaveLoopRun, draft?: {composer?: string, translation?: string}) {
    const db = getDatabase()
    const charIds = new Set([...run.changeTracker.character, ...run.changeTracker.chat.map(([chaId]) => chaId)])
    const characters = (db.characters ?? [])
        .filter((character) => character?.chaId && charIds.has(character.chaId))
        .map((character) => ({
            ...character,
            chats: (character.chats ?? []).filter((chat) => chat && !chat._placeholder && !(chat as { _stub?: boolean })._stub),
        }))
    const out: Record<string, unknown> = { savedAt: new Date().toISOString(), characters, draft }
    if (run.changeTracker.root) {
        const { characters: _c, botPresets: _b, modules: _m, plugins: _p, pluginCustomStorage: _s, ...root } = db
        out.root = root
    }
    if (run.changeTracker.botPreset) out.botPresets = db.botPresets
    if (run.changeTracker.modules) out.modules = db.modules
    // Plugin settings; plugin storage values live in the server kv.
    if (run.changeTracker.plugins) out.plugins = db.plugins
    return JSON.stringify(out, null, 2)
}

function handOffSession(run: SaveLoopRun, event?: Event) {
    const reason = (event as CustomEvent<{ code?: string | null }> | undefined)?.detail?.code ?? null
    if (run.gotChannel) {
        // Explicit user writes hitting 423 after a prior sync handoff/toast still need
        // a visible reload prompt rather than silently failing with opaque errors.
        if (event && !run.handoffDialogOpen && !run.screenResting && Date.now() - run.lastHandoffClosedAt > 2000) {
            void resolveSessionHandoff(run, 'tab', reason)
        }
        return
    }
    run.gotChannel = true
    void resolveSessionHandoff(run, 'tab', reason)
}

function checkWriterLockOnReturn(run: SaveLoopRun) {
if (run.screenResting) return
const nowMs = Date.now()
if (nowMs - run.lastLockReturnCheck < 5000) return
run.lastLockReturnCheck = nowMs
void (async () => {
    // Dynamic import: process/index.svelte imports this module, so a
    // static import here would be circular. Already loaded → instant.
    const { doingChat } = await import("../process/index.svelte")
    if (get(doingChat)) return // never yank a running generation
    // Already handed off (the user kept this tab open): offer the
    // choice again instead of reloading over the unsaved edits.
    if (run.gotChannel) {
        void resolveSessionHandoff(run, 'tab')
        return
    }
    const state = await forageStorage.getWriterLockState()
    // Holding the lock ends a run of stale returns. 'fresh' does not:
    // the other device may simply not have saved again yet.
    if (state === 'active') run.returnReloadAt = 0
    if (state !== 'stale' || run.gotChannel) return
    run.gotChannel = true
    await resolveSessionHandoff(run, Date.now() - run.returnReloadAt < RETURN_RELOAD_REPEAT_MS ? 'tab' : 'return')
})().catch(() => { /* status check failed — do nothing, write path 423 still guards */ })
}

function isTyping() {
const el = document.activeElement as HTMLInputElement | null
if (!el) return false
if (el.isContentEditable) return true
if (el.tagName === 'TEXTAREA') return !!el.value
return el.tagName === 'INPUT' && /^(text|search|url|email|number|password|)$/.test(el.type) && !!el.value
}

async function onSyncDataArrived(run: SaveLoopRun, epoch?: number) {
// An arrival may be delivered synchronously when listenForSyncArrivals()
// attaches. Do not try to update an uninitialized patcher or reload over
// edits still being collected by the first change-tracking tick.
if (!saveLoopRunning && !await saveLoopSettled) return
await tick()
run.runBootRootCheck?.()
if (run.gotChannel) return
const switching = pendingScreenSwitch()
if (switching) {
    await switching
    if (run.gotChannel) return
}
const { doingChat } = await import("../process/index.svelte")
const { isAnyGenerating } = await import("../process/generationState")
const { doingAlert } = await import("../alert")
const { restingScreen, markSilentReload } = await import("../sync/screenPresence.svelte")
if (run.gotChannel) return
if (Number.isSafeInteger(epoch) && supportsPatchSync && run.patcher && restingScreen() && get(selectedCharID) < 0) {
    const db = getDatabase()
    const patcher = run.patcher
    const safe = () => !run.gotChannel && !pendingScreenSwitch() && !isScreenResting() && !!restingScreen()
        && get(selectedCharID) < 0 && getDatabase() === db && run.patcher === patcher && !hasUnsavedChanges()
        && !get(doingChat) && !get(isAnyGenerating) && !doingAlert() && !isTyping()
    try {
        const { updateHome } = await import('../sync/homeUpdate')
        if (await updateHome(db, patcher, epoch, safe)) return
    } catch { /* older server, a concurrent edit or lost receipt: recheck below */ }
    if (run.gotChannel) return
    if (pendingScreenSwitch()) return onSyncDataArrived(run)
}
// Never reload over a reply generating, wherever the screen is.
const generating = get(doingChat) || get(isAnyGenerating)
// On the home screen or the sync page (automatic sync runs only while
// there), show the arrived data at once and quietly: nothing is open
// to lose. Still never with unsaved edits or while typing.
const resting = restingScreen()
if (resting && !generating && !hasUnsavedChanges() && !doingAlert() && !isTyping()) {
    run.gotChannel = true
    markSilentReload(resting)
    reopeningAfterSync()
    try { sessionStorage.setItem('risu-sync-reload', '1') } catch { /* unavailable */ }
    suppressUnloadPrompt()
    location.reload()
    return
}
const idle = !generating && !run.saveInFlight && run.editSeq <= run.savedEditSeq && !doingAlert()
    && Date.now() - run.lastInputAt >= SYNC_RELOAD_IDLE_MS && !isTyping()
if (!idle) {
    await showSyncArrivedToast(run)
    return
}
const wait = RETURN_RELOAD_REPEAT_MS - (Date.now() - run.returnReloadAt)
if (wait > 0) {
    run.syncReloadTimer ??= setTimeout(() => {
        run.syncReloadTimer = null
        onSyncDataArrived(run).catch(() => {})
    }, wait)
    return
}
run.gotChannel = true
await resolveSessionHandoff(run, 'return')
}

async function showSyncArrivedToast(run: SaveLoopRun) {
    if (run.gotChannel) return
    const { toast } = await import("svelte-sonner")
    toast.info(language.deviceSync.changesArrived, {
        id: 'risu-sync-data-arrived',
        duration: Number.POSITIVE_INFINITY,
        action: {
            label: language.deviceSync.reload,
            onClick: () => {
                // Unsaved edits still get the download-or-reload choice.
                const kind = run.gotChannel ? 'tab' : 'return'
                run.gotChannel = true
                void resolveSessionHandoff(run, kind)
            },
        },
    })
}

function hasTrackedChanges(toSave: toSaveType) {
    return !!(
        toSave.botPreset ||
        toSave.modules ||
        toSave.plugins ||
        toSave.root ||
        toSave.character.length > 0 ||
        toSave.chat.length > 0
    )
}

function takeTrackedChanges(run: SaveLoopRun) {
    const toSave = safeStructuredClone(run.changeTracker)
    const activeChar = getDatabase()?.characters?.[get(selectedCharID)]
    const activeChaId = activeChar?.chaId ?? ''
    const activeChatId = activeChar?.chats?.[activeChar.chatPage]?.id ?? ''
    // The local backend commits a whole change set atomically. Keeping a
    // selected pair queued would bump its revision even on a no-op flush
    // and invalidate the preview of a backup the user has just verified.
    // On the server backend, only keep [0] when it still points at the
    // currently selected character/chat — never a deleted or deselected one.
    run.changeTracker.character = !standaloneWeb && activeChaId && run.changeTracker.character[0] === activeChaId
        ? [activeChaId]
        : []
    run.changeTracker.chat = !standaloneWeb && activeChaId && activeChatId
        && run.changeTracker.chat[0]?.[0] === activeChaId
        && run.changeTracker.chat[0]?.[1] === activeChatId
        ? [[activeChaId, activeChatId]]
        : []
    run.changeTracker.root = false
    run.changeTracker.botPreset = false
    run.changeTracker.modules = false
    run.changeTracker.plugins = false
    return toSave
}

async function flushServerDbKeepalive() {
    try {
        if (standaloneWeb) return
        fetch('/api/db/flush', {
            method: 'POST',
            keepalive: true,
            credentials: 'same-origin'
        }).catch(() => {})
    } catch {
        // ignore best-effort flush failures
    }
}

function requeueTrackedChanges(run: SaveLoopRun, toSave: toSaveType) {
    run.changeTracker.character = [...new Set([...toSave.character, ...run.changeTracker.character])]
    const chatSeen = new Set<string>()
    run.changeTracker.chat = [...toSave.chat, ...run.changeTracker.chat].filter((chatPair) => {
        const key = `${chatPair?.[0] ?? ''}|${chatPair?.[1] ?? ''}`
        if (chatSeen.has(key)) {
            return false
        }
        chatSeen.add(key)
        return true
    })
    run.changeTracker.botPreset = run.changeTracker.botPreset || toSave.botPreset
    run.changeTracker.modules = run.changeTracker.modules || toSave.modules
    run.changeTracker.plugins = run.changeTracker.plugins || toSave.plugins
    run.changeTracker.root = run.changeTracker.root || toSave.root
}

function characterLookup(db: Database, count: number) {
    if (count < 8) return (id: string) => db.characters.find(c => c?.chaId === id)
    const index = new Map<string, Database['characters'][number]>()
    for (const c of db.characters) if (c?.chaId && !index.has(c.chaId)) index.set(c.chaId, c)
    return (id: string) => index.get(id)
}

function collectChatsToPersist(run: SaveLoopRun, find: ReturnType<typeof characterLookup>, toSave: toSaveType): [string, string][] {
    const chatsToPersist: [string, string][] = []
    const seen = new Set<string>()
    const pushChat = (chaId: string, chatId: string) => {
        if (!chaId || !chatId) return
        const key = `${chaId}|${chatId}`
        if (seen.has(key)) return
        seen.add(key)
        chatsToPersist.push([chaId, chatId])
    }

    for (const [chaId, chatId] of toSave.chat) {
        pushChat(chaId, chatId)
    }

    for (const chaId of toSave.character) {
        const char = find(chaId)
        if (!char) continue
        const knownChatIds = run.knownChatIdsByCharacter.get(chaId) ?? new Set<string>()
        for (const chat of char.chats ?? []) {
            if (!chat?.id || chat._placeholder) continue
            if (!knownChatIds.has(chat.id)) {
                pushChat(chaId, chat.id)
            }
        }
    }

    return chatsToPersist
}

function updateKnownChatsAfterSuccessfulSave(run: SaveLoopRun, db: Database, toSave: toSaveType) {
    const find = characterLookup(db, toSave.character.length)
    for (const chaId of toSave.character) {
        const char = find(chaId)
        if (!char) {
            run.knownChatIdsByCharacter.delete(chaId)
            continue
        }
        run.knownChatIdsByCharacter.set(
            chaId,
            new Set((char.chats ?? []).map(chat => chat?.id).filter(Boolean))
        )
    }

    for (const [chaId, chatId] of toSave.chat) {
        if (!chaId || !chatId) continue
        run.importedChats.delete(chatId)
        const knownChatIds = run.knownChatIdsByCharacter.get(chaId) ?? new Set<string>()
        knownChatIds.add(chatId)
        run.knownChatIdsByCharacter.set(chaId, knownChatIds)
    }
}

// After a full write the patcher was re-seeded from the bytes we sent,
// while the server holds its own client view of the same data (chats
// stubbed, asset lists as manifest descriptors, normalized). If the two
// differ, every patch from here on 409s and falls back to a full write —
// the "every save uploads the whole database" loop. The write response
// carries the server view's hashes: on a difference, name it in the
// system log and re-seed the patcher from the server view, but only when
// nobody else wrote in between (the read must return the etag we wrote).
async function resyncBaselineAfterFullWrite(run: SaveLoopRun) {
    const diagnostics = forageStorage.realStorage?.takeDbWriteDiagnostics?.()
    if (!diagnostics?.serverHash) return
    let report: ReturnType<RisuSavePatcher['describeHashMismatch']>
    try {
        report = run.patcher.describeHashMismatch(diagnostics)
    } catch (e) {
        console.warn('[Save] Failed to compare baseline after full write:', e)
        return
    }
    if (report.localHash === report.serverHash) return
    console.warn('[Save] Baseline differs from server view after full write:', report)
    addLog({
        level: 'warning',
        source: 'save',
        message: `[Save] Baseline differs from server after full write: ${summarizeHashMismatch(report)}`.slice(0, 300),
        description: JSON.stringify(report),
    })
    const writtenEtag = forageStorage.getDbEtag()
    if (!writtenEtag) return
    // A divergence the re-seed cannot cure would otherwise cost a full
    // download on every full write; one attempt per interval keeps the
    // diagnostic and caps the traffic.
    if (Date.now() - lastBaselineResyncAt < BASELINE_RESYNC_MIN_INTERVAL_MS) {
        console.warn('[Save] Skipped baseline re-seed: one succeeded recently and the divergence persists')
        return
    }
    try {
        const serverBytes = await forageStorage.getItem('database/database.bin') as unknown as Uint8Array
        const readEtag = forageStorage.getDbEtag()
        if (!serverBytes || serverBytes.length === 0 || readEtag !== writtenEtag) {
            // Someone else wrote meanwhile (or the read did not match the
            // write byte for byte). Keep the etag we wrote so the next
            // full write still runs into the conflict path instead of
            // silently overwriting theirs.
            forageStorage.setDbEtag(writtenEtag)
            console.warn('[Save] Skipped baseline re-seed: server etag moved since the full write')
            return
        }
        await run.patcher.init(await decodeRisuSave(serverBytes))
        // Stamped only on success: a transient failure must retry on
        // the next full write, while a divergence the re-seed cannot
        // cure is capped to one download per interval.
        lastBaselineResyncAt = Date.now()
        addLog({ level: 'info', source: 'save', message: '[Save] Baseline re-seeded from the server view after a full write' })
    } catch (e) {
        forageStorage.setDbEtag(writtenEtag)
        console.warn('[Save] Baseline re-seed failed:', e)
    }
}

// chaIds with a generation in flight. Their local chat object holds the
// reply as it streams in; a rebase that rebuilt them from the server's
// stubs would swap in an empty placeholder and strand the partial reply.
function generatingCharacters(db: Database): Map<string, string[]> {
    const live = get(generationStates)
    const byChar = new Map<string, string[]>()
    if (live.size === 0) return byChar
    for (const char of Array.isArray(db.characters) ? db.characters : []) {
        if (!char?.chaId || !Array.isArray(char.chats)) continue
        const keys = char.chats.map((chat: any) => chatGenKey(chat?.id)).filter((key: string) => live.has(key))
        if (keys.length > 0) byChar.set(char.chaId, keys)
    }
    return byChar
}

// Abort the generations under these keys and wait for their entries to
// clear (the send pipeline ends its entry on every exit path), bounded so
// a stuck send cannot block saving. Returns whether all of them ended.
async function abortGenerationsAndWait(keys: string[], timeoutMs: number): Promise<boolean> {
    for (const key of keys) abortGeneration(key)
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
        const live = get(generationStates)
        if (!keys.some((key) => live.has(key))) return true
        await sleep(50)
    }
    return false
}

async function rebaseTrackedLocalChangesOnLatestServerDb(run: SaveLoopRun, 
    conflictEtag: string | null, db: Database, toSave: toSaveType, syncedArchivedIds: ReadonlySet<string>,
    syncedBaselineDb: Database | null,
) {
    const etagBeforeRebase = forageStorage.getDbEtag()
    forageStorage.setDbEtag(conflictEtag ?? null)
    const latestData = await forageStorage.getItem('database/database.bin') as unknown as Uint8Array
    if (latestData && latestData.length > 0) {
        const latestDb = await decodeRisuSave(latestData) as Database
        const localNames = new Map<string, string>(
            (Array.isArray(db.characters) ? db.characters : [])
                .filter((char) => char?.chaId)
                .map((char) => [char.chaId, char.name || char.chaId] as [string, string]),
        )
        // Merges the live DB and tracker as they are at the call. Changes
        // still waiting in the tracker (queued after this save took its
        // batch) are kept too: queued characters whole, queued chats on
        // their own.
        const mergeLatest = () => {
            const generating = generatingCharacters(db)
            toSave = withTrackedCharacters(toSave, [...generating.keys(), ...run.changeTracker.character])
            const merged = mergeServerDbWithTrackedLocalChanges(
                latestDb, db, toSave, safeStructuredClone, convertStubsToPlaceholders, syncedArchivedIds, syncedBaselineDb, normalizeJSON,
                run.changeTracker.chat,
            )
            return { ...merged, generatingSkippedKeys: merged.skippedArchivedCharIds.flatMap((chaId) => generating.get(chaId) ?? []) }
        }
        let merged = mergeLatest()
        // A character deactivated elsewhere while a generation streams into
        // it has no slot in the merged DB. The send pipeline addresses its
        // target by index into DBState.db, so end those generations first
        // and only then swap the database: every write they still make
        // lands in the old object, which is discarded whole.
        while (merged.generatingSkippedKeys.length > 0) {
            console.warn('[Save] Aborting generations for characters deactivated elsewhere before rebase:', merged.skippedArchivedCharIds)
            if (!await abortGenerationsAndWait(merged.generatingSkippedKeys, 5000)) {
                // Swapping now would let the still-running send write
                // through its stale indices into the new database. Give
                // up on this attempt instead: the changes are requeued by
                // triggerSave's error path and the next attempt rebases
                // again once the generation has ended. The patcher's
                // baseline already advanced to this attempt's local state,
                // so restore the pre-rebase etag: the retry's patch then
                // 409s with the server's (foreign) etag and takes this
                // rebase path again, rather than the full-write fallback
                // an equal etag would select.
                forageStorage.setDbEtag(etagBeforeRebase)
                // And the patcher itself: its baseline advanced to this
                // attempt's local state in set(), which would make the
                // retry's rebase read every local root edit as
                // "unchanged since sync" and drop it. Re-seed from the
                // pre-attempt baseline so the retry repeats this attempt.
                if (supportsPatchSync && syncedBaselineDb) {
                    run.patcher = new RisuSavePatcher()
                    await run.patcher.init(syncedBaselineDb)
                    activeSavePatcher = run.patcher
                }
                requeueTrackedChanges(run, toSave)
                throw new Error('Rebase deferred: a generation for a character deactivated elsewhere has not ended yet')
            }
            // Edits made while waiting (a trigger result, a chat switch)
            // are in the live DB and tracker but not in that merge. Merge
            // again; nothing awaits between the last merge and the swap.
            merged = mergeLatest()
        }
        const { mergedDb, skippedArchivedCharIds } = merged
        const selectedChaId = getShownCharacter()?.chaId
        setDatabase(mergedDb)
        // selectedCharID is an index into db.characters; the merged array
        // follows the server's order and may have gained or lost entries,
        // so re-point it at the same character (or clear it if gone).
        if (selectedChaId && !skippedArchivedCharIds.includes(selectedChaId)) {
            const idx = (mergedDb.characters ?? []).findIndex((char) => char?.chaId === selectedChaId)
            if (idx === -1) {
                deselectCharacter()
            } else if (idx !== get(selectedCharID)) {
                selectedCharID.set(idx)
            }
        }
        // A send streaming into the old database object addresses it by
        // captured indices; let it re-resolve them against the new one.
        notifyDatabaseRebased()
        if (skippedArchivedCharIds.length > 0) {
            // Deactivated on another device while this one still held
            // edits for them; the edits were dropped (see rebaseMerge).
            const names = skippedArchivedCharIds.map((chaId) => localNames.get(chaId) ?? chaId).join(', ')
            console.warn('[Save] Dropped local edits to characters deactivated elsewhere:', skippedArchivedCharIds)
            addLog({
                level: 'warning',
                source: 'save',
                message: '[Save] Dropped local edits to characters deactivated on another device',
                description: skippedArchivedCharIds.join(', '),
            })
            notifyError(language.rebaseSkippedArchived(names))
            if (selectedChaId && skippedArchivedCharIds.includes(selectedChaId)) {
                deselectCharacter()
            }
        }

        if (supportsPatchSync) {
            // Seed from the server's view, not the merged result: the
            // retry then sends the overlaid local changes as a patch
            // instead of an empty patch that 409s into a full write.
            run.patcher = new RisuSavePatcher()
            await run.patcher.init(latestDb)
            activeSavePatcher = run.patcher
        }
    }
    requeueTrackedChanges(run, toSave)
    run.changed = true
}

async function persistTrackedChanges(run: SaveLoopRun, 
    toSave: toSaveType,
    timing: SaveTiming,
    options?: {
        forceFullWrite?: boolean
        skipBroadcast?: boolean
    }
): Promise<'saved' | 'retry' | 'noop'> {
    if (run.gotChannel) {
        // Data is saved in another tab.
        await sleep(1000)
        return 'noop'
    }
    if (run.channel && !options?.skipBroadcast) {
        run.channel.postMessage(run.sessionID)
    }

    const db = getDatabase()
    if (!db.characters) {
        await sleep(1000)
        return 'noop'
    }

    if (standaloneWeb) {
        const { webLibrary } = await import('../web/library')
        const start = performance.now()
        await webLibrary.save(db, options?.forceFullWrite ? undefined : toSave)
        timing.fullWriteMs = Math.round(performance.now() - start)
        updateKnownChatsAfterSuccessfulSave(run, db, toSave)
        return 'saved'
    }

    // ── Save changed chat content to server ─────────────────────────
    let stageAt = performance.now()
    const lap = () => {
        const now = performance.now()
        const ms = Math.round(now - stageAt)
        stageAt = now
        return ms
    }
    const failedChats: { chaId: string, chatId: string, message: string }[] = []
    const find = characterLookup(db, toSave.character.length + toSave.chat.length)
    const imports: ImportedChat[] = []
    const indices = new Map<string, Map<string, number>>()
    for (const [chaId, chatId] of collectChatsToPersist(run, find, toSave)) {
        const char = find(chaId)
        if (!char) continue
        if (run.importedChats.get(chatId) === chaId && !run.knownChatIdsByCharacter.get(chaId)?.has(chatId)) {
            let index = indices.get(chaId)
            if (!index) {
                index = new Map(char.chats.map((chat, i) => [chat.id, i]))
                indices.set(chaId, index)
            }
            const i = index.get(chatId)
            const chat = char.chats[i]
            if (chat && !chat._placeholder) imports.push({owner: chaId, id: chatId, index: i, chat})
            continue
        }
        const chatIndex = char.chats.findIndex(c => c.id === chatId)
        if (chatIndex === -1) continue
        const chat = char.chats[chatIndex]
        // Skip placeholders — they have no real data to save
        if (!chat || chat._placeholder) continue
        try {
            await saveChatToServer(chaId, chatIndex, chatId, chat)
        } catch (e) {
            if (e instanceof ChatEditConflictError) throw e
            console.error(`[Save] Failed to save chat ${chaId}/${chatId}:`, e)
            failedChats.push({ chaId, chatId, message: errorMessage(e) })
        }
    }
    if (imports.length) {
        await saveImportedChats(imports,
            (url, init) => forageStorage.authFetch(url, init),
            ({owner, index, id, chat}) => saveChatToServer(owner, index, id, chat))
    }
    if (failedChats.length > 0) {
        throw new Error(
            `Failed to save ${failedChats.length} chat${failedChats.length === 1 ? '' : 's'}: ${failedChats[0].message}`
        )
    }
    timing.chatsMs = lap()

    // set() advances its comparison caches before either request is sent.
    // If the patch and its full-write fallback both fail, a retry must
    // still diff against the last confirmed server view. A successful
    // conflict rebase installs its own patcher and must stay in place.
    const patcher = run.patcher
    const baseline = supportsPatchSync && !options?.forceFullWrite ? patcher.baselineDb() : null
    try {
        return await persistDatabaseChanges(run, db, toSave, timing, lap, options?.forceFullWrite)
    } catch (error) {
        if (baseline && run.patcher === patcher) await patcher.init(baseline)
        throw error
    }
}

async function persistDatabaseChanges(
    run: SaveLoopRun, db: Database, toSave: toSaveType, timing: SaveTiming,
    lap: () => number, forceFullWrite = false,
): Promise<'saved' | 'retry'> {
    let saved = false
    let newEtag: string | undefined
    // Characters the patcher saw change by hash in this attempt, so a
    // rebase overlays every edited character, not only the tracked ones.
    let attemptedChangedCharIds: string[] = []
    // Decided in the same tick as the ids above: rebase attributes edits
    // by chaId, so with a missing or repeated one the pre-existing
    // behaviour (full write, plain rebase) is kept for this save.
    let attemptedIdsAmbiguous = false
    // The deactivated list as of the last sync, read BEFORE set() below
    // advances the patcher's baseline to this attempt's local state; a
    // rebase classifies in-flight (de)activations against it.
    let syncedArchivedIds: ReadonlySet<string> = new Set()
    // Same baseline, whole: a rebase copies a root key from local only
    // when it differs from this. null (non-patch mode) = local wins.
    let syncedBaselineDb: Database | null = null

    if (supportsPatchSync && !forceFullWrite) {
        syncedArchivedIds = run.patcher.baselineArchivedCharacterIds()
        syncedBaselineDb = run.patcher.baselineDb()
        lap()
        const patchData = await run.patcher.set(db, safeStructuredClone(toSave))
        timing.patchSetMs = lap()
        attemptedChangedCharIds = run.patcher.changedCharacterIdsOfLastSet()
        attemptedIdsAmbiguous = hasAmbiguousCharacterIds(db.characters ?? [])
        // Refuse to send patches that would corrupt server-side lazy chats.
        // chatToStub strips chats to metadata before diffing, so the only
        // way these ops appear is a baseline desync. Falling through to a
        // full write rebuilds the server's stub view from scratch and
        // resyncs the patcher baseline. The console.error is the primary
        // breadcrumb for tracking down the unknown root cause.
        const dangerous = findDangerousChatOps(patchData.patch)
        if (dangerous.length > 0) {
            // Always log a one-line summary so production environments
            // see enough to file a bug report. The rich dump below is
            // gated behind a localStorage flag — chronic loops would
            // otherwise dump 5 console.errors every 5s save cycle.
            const sampleOps = dangerous.slice(0, 3).map(d => `${d.op} ${d.path}`).join(', ')
            console.error(
                `[Save] Patcher emitted ${dangerous.length} chat-internal field op(s) — `
                + `falling back to full write. sample: ${sampleOps}`
                + ` (verbose dump: localStorage.setItem('${CHAT_GUARD_DEBUG_KEY}', '1') then reproduce)`
            )
            showChatGuardToastThrottled('client')
            timing.fullWriteReason = 'chat-guard'

            if (isChatGuardDebugEnabled()) {
            // ── Diagnostic dump for unknown root cause ────────────────
            // chatToStub is supposed to strip every chat down to 6
            // metadata fields before the diff. If non-stub fields end
            // up in patch ops, something slipped past it. Dump enough
            // shape info to figure out which side of the diff carries
            // the contraband (baseline vs current) and what flags the
            // chat object has.
            const affectedChats: Record<string, any> = {}
            const seen = new Set<string>()
            const baselineCharsLen = (run.patcher as any).lastSyncedDb?.characters?.length ?? -1
            const currentCharsLen = db.characters?.length ?? -1

            const summarize = (c: any) => {
                if (c == null) return null
                const keys = Object.keys(c)
                // Per-key shape: which fields are strings vs arrays vs objects vs primitives
                const keyShapes: Record<string, string> = {}
                for (const k of keys) {
                    const v = c[k]
                    if (v === null) keyShapes[k] = 'null'
                    else if (Array.isArray(v)) keyShapes[k] = `Array(${v.length})`
                    else if (typeof v === 'object') keyShapes[k] = `Object(${Object.keys(v).length})`
                    else keyShapes[k] = `${typeof v}=${typeof v === 'string' && v.length > 30 ? v.slice(0, 30) + '…' : JSON.stringify(v)}`
                }
                return {
                    keys,                                  // full key list, not just length
                    keyShapes,                             // per-key type/preview
                    classification: classifyChat(c),
                    _stub: c._stub,
                    _placeholder: c._placeholder,
                    hasMessage: Array.isArray(c.message),
                    messageLen: Array.isArray(c.message) ? c.message.length : null,
                    id: c.id,
                    name: c.name,
                    // Type fingerprints help identify Svelte $state proxies
                    // or other wrapper objects that might bypass deep clone.
                    ctor: c?.constructor?.name,
                    isFrozen: Object.isFrozen(c),
                    isProxy: typeof c === 'object' && c !== null && (c as any)?.[Symbol.toStringTag] !== undefined,
                }
            }

            // Re-run chatToStub on the current chat to see what the patcher
            // would have produced. If this still has non-stub fields, the
            // bug is INSIDE chatToStub's isChatStub short-circuit (chat
            // already has `_stub: true` but isn't actually a stub).
            const stubReplay = (c: any) => {
                if (c == null) return null
                try {
                    const result = chatToStub(c)
                    return summarize(result)
                } catch (e) {
                    return { error: String(e) }
                }
            }

            for (const op of dangerous) {
                const m = op.path.match(/^\/characters\/(\d+)\/chats\/(\d+)\//)
                if (!m) continue
                const key = `${m[1]}/${m[2]}`
                if (seen.has(key)) continue
                seen.add(key)
                if (seen.size > 5) break
                const ci = +m[1], chi = +m[2]
                const baselineChar = (run.patcher as any).lastSyncedDb?.characters?.[ci]
                const currentChar = db.characters?.[ci]
                const baselineChat = baselineChar?.chats?.[chi]
                const currentChat = currentChar?.chats?.[chi]
                const opsForThisChat = dangerous.filter(d => d.path.startsWith(`/characters/${ci}/chats/${chi}/`))
                // Reference identity: same object? same chats array? same chat slot?
                const refIdentity = {
                    sameCharacter: baselineChar === currentChar,
                    sameChatsArray: baselineChar?.chats === currentChar?.chats,
                    sameChatSlot: baselineChat === currentChat,
                }
                affectedChats[key] = {
                    characterContext: {
                        baselineChaId: baselineChar?.chaId,
                        currentChaId: currentChar?.chaId,
                        chaIdsMatch: baselineChar?.chaId === currentChar?.chaId,
                        baselineChatsLen: baselineChar?.chats?.length ?? -1,
                        currentChatsLen: currentChar?.chats?.length ?? -1,
                        refIdentity,
                    },
                    baselineChat: summarize(baselineChat),
                    currentChat: summarize(currentChat),
                    // The crucial diagnostic: if this still leaks message etc,
                    // chatToStub's isChatStub fast-path was the offender.
                    currentAfterChatToStub: stubReplay(currentChat),
                    baselineAfterChatToStub: stubReplay(baselineChat),
                    opsForThisChat,
                }
            }

            // Distribution of stub/placeholder flags across the affected
            // characters' chats — useful to spot wholesale corruption
            // (e.g. a plugin replacing the entire chats array with
            // _stub-tagged objects).
            const charsDistribution: Record<string, any> = {}
            for (const k of Array.from(seen).slice(0, 3)) {
                const ci = +k.split('/')[0]
                const baselineChats = (run.patcher as any).lastSyncedDb?.characters?.[ci]?.chats ?? []
                const currentChats = db.characters?.[ci]?.chats ?? []
                const tally = (chats: any[]) => {
                    const t = { total: chats.length, stub: 0, placeholder: 0, hybrid: 0, full: 0, neither: 0 }
                    for (const c of chats) {
                        if (!c) continue
                        const isStub = c._stub === true
                        const isPh = c._placeholder === true
                        const hasMsg = Array.isArray(c.message)
                        if (isStub && hasMsg) t.hybrid++
                        else if (isStub) t.stub++
                        else if (isPh) t.placeholder++
                        else if (hasMsg) t.full++
                        else t.neither++
                    }
                    return t
                }
                charsDistribution[`character[${ci}]`] = {
                    baseline: tally(baselineChats),
                    current: tally(currentChats),
                }
            }

            let activeCharID = -1
            try { selectedCharID.subscribe(v => { activeCharID = v })() } catch {}
            console.error('[Save:guard-debug] context:', {
                baselineCharsLen,
                currentCharsLen,
                selectedCharID: activeCharID,
                totalDangerousOps: dangerous.length,
                uniqueAffectedChats: seen.size,
            })
            console.error('[Save:guard-debug] all dangerous ops:', dangerous)
            console.error('[Save:guard-debug] affected chats (baseline / current / stubReplay):', affectedChats)
            console.error('[Save:guard-debug] chats[] distribution per affected character:', charsDistribution)
            }
            // Leave saved=false so the full-write path below kicks in.
        } else if (patchData.patch.length === 0) {
            // No actual database changes — skip redundant empty /api/patch POST.
            timing.patchRequestMs = 0
            saved = true
        } else {
            // The revision this client last synced against, read before
            // the patch: a 409 returns the server's current etag, which
            // is adopted only on success — adopting it on failure would
            // let the full-write fallback pass x-if-match over another
            // device's write.
            const syncedEtag = forageStorage.getDbEtag()
            const patchResult = await forageStorage.patchItem('database/database.bin', patchData)
            timing.patchRequestMs = lap()
            timing.server = patchResult.serverTimings
            saved = patchResult.success
            if (saved) {
                // No full encode on a patch save: estimate the full-write
                // payload from the patcher's per-entry JSON instead.
                recordDbTransferSize(run.patcher.estimatePayloadBytes(), 'save')
            } else {
                timing.fullWriteReason = 'rejected'
            }
            if (patchResult.success && patchResult.etag) {
                newEtag = patchResult.etag
                forageStorage.setDbEtag(patchResult.etag)
            }
            if (patchResult.persistWarning) {
                showPersistWarningOnce(patchResult.persistWarning)
            }
            // Server's chat-internal-field guard rejected the patch — the
            // client-side guard above missed this case. Surface to user
            // and continue to the conflict handling below (rebase or full write).
            if (patchResult.chatGuardRejected) {
                console.error('[Save] Server rejected patch — chat-internal field ops detected server-side')
                showChatGuardToastThrottled('server')
            }
            // Hash mismatch: name the diverged keys so a repeated
            // conflict (every save falling through to a full write)
            // can be traced from the system log instead of only
            // "expected≠server" on the server console.
            if (!patchResult.success && patchResult.hashDiagnostics) {
                try {
                    const report = run.patcher.describeHashMismatch(patchResult.hashDiagnostics)
                    console.warn('[Save] Patch hash mismatch, diverged keys:', report)
                    addLog({
                        level: 'warning',
                        source: 'save',
                        message: `[Save] Patch hash mismatch: ${summarizeHashMismatch(report)}`.slice(0, 300),
                        description: JSON.stringify(report),
                    })
                } catch (e) {
                    console.warn('[Save] Failed to describe patch hash mismatch:', e)
                }
            } else if (!patchResult.success && patchResult.conflictCode && !patchResult.chatGuardRejected) {
                // Any other server guard (asset manifest, deactivated
                // character): say which, or the fallback below hides it.
                console.warn('[Save] Patch rejected by server:', patchResult.conflictCode, patchResult.conflictError ?? '')
                addLog({
                    level: 'warning',
                    source: 'save',
                    message: `[Save] Patch rejected: ${patchResult.conflictCode}`,
                    description: patchResult.conflictError,
                })
                if (patchResult.conflictCode === 'ARCHIVE_GUARD_REJECTED' && patchResult.etag === syncedEtag) {
                    // Our own revision was refused for an invalid
                    // deactivation state (e.g. a character returned from
                    // the archive without /activate after a server
                    // restart). A full write or rebase would only replay
                    // the same state; surface it through the error path
                    // instead of cycling.
                    throw new SaveRejectedError(patchResult.conflictError ?? 'Save rejected: deactivated-character state is inconsistent')
                }
            }
            if (!patchResult.success && patchResult.etag && patchResult.etag !== syncedEtag && attemptedIdsAmbiguous) {
                // Rebase attributes edits by chaId; with a missing or
                // repeated one the hash-detected widening could misplace
                // an edit, so rebase with the tracked list only (the
                // pre-existing conflict behaviour) and retry.
                console.warn('[Save] Foreign revision conflict with ambiguous character ids, rebasing tracked changes only...')
                await rebaseTrackedLocalChangesOnLatestServerDb(run, patchResult.etag, db, toSave, syncedArchivedIds, syncedBaselineDb)
                await sleep(Math.min(500 * (run.savetrys + 1), 3000))
                return 'retry'
            } else if (!patchResult.success && patchResult.etag && patchResult.etag !== syncedEtag) {
                // The server's revision is not the one this client last
                // synced against: someone else wrote in between. A full
                // write would pass x-if-match with the server's etag and
                // silently overwrite their changes, so merge theirs first
                // (the same path a full-write 409 takes) and retry.
                console.warn('[Save] Patch conflict with a foreign revision, rebasing tracked local changes on latest server DB...')
                await rebaseTrackedLocalChangesOnLatestServerDb(run, 
                    patchResult.etag, db, withTrackedCharacters(toSave, attemptedChangedCharIds), syncedArchivedIds, syncedBaselineDb,
                )
                await sleep(Math.min(500 * (run.savetrys + 1), 3000))
                return 'retry'
            }
        }
    }
    if (!saved) {
        if (supportsPatchSync && !forceFullWrite) {
            console.warn('[Save] Patch conflict, falling through to full write...')
        }
        timing.fullWriteReason ??= forceFullWrite ? 'forced' : 'no-patch-sync'
        // ── database.bin: exclude chat payload (stubs only via encoder) ──
        // Encoded only here, from a fresh encoder: a patch save never
        // needs the whole payload, and a fresh init (then set, which adds
        // the root __directory) cannot carry stale preset/module blocks.
        lap()
        const fullEncoder = new RisuSaveEncoder()
        await fullEncoder.init(db, { compression: false })
        await fullEncoder.set(db, safeStructuredClone(toSave))
        const dbData = new Uint8Array(fullEncoder.encode())
        recordDbTransferSize(dbData.byteLength, 'save')
        timing.fullEncodeMs = lap()
        const currentEtag = forageStorage.getDbEtag()
        try {
            await forageStorage.setItem('database/database.bin', dbData, currentEtag ?? undefined)
        } catch (conflictErr) {
            if (conflictErr instanceof ConflictError) {
                if (conflictErr.code === 'ARCHIVE_GUARD_REJECTED' && currentEtag && conflictErr.currentEtag === currentEtag) {
                    // Our own revision, refused for an inconsistent
                    // deactivation state: a rebase would download the DB
                    // and replay the same state into the same rejection.
                    throw new SaveRejectedError(conflictErr.message)
                }
                console.warn('[Save] Full-write conflict detected, rebasing tracked local changes on latest server DB...')
                await rebaseTrackedLocalChangesOnLatestServerDb(run, 
                    conflictErr.currentEtag ?? null, db,
                    attemptedIdsAmbiguous ? toSave : withTrackedCharacters(toSave, attemptedChangedCharIds),
                    syncedArchivedIds, syncedBaselineDb,
                )
                await sleep(Math.min(500 * (run.savetrys + 1), 3000))
                return 'retry'
            }
            throw conflictErr
        }
        timing.fullWriteMs = lap()

        // Re-init patcher from the data we just wrote so both sides
        // share the same baseline (including setDatabase defaults).
        if (supportsPatchSync) {
            const decodedDb = await decodeRisuSave(dbData)
            await run.patcher.init(decodedDb)
            await resyncBaselineAfterFullWrite(run)
        }
    }

    updateKnownChatsAfterSuccessfulSave(run, db, toSave)

    if (newEtag) {
        forageStorage.setDbEtag(newEtag)
    }

    return 'saved'
}

async function triggerSave(run: SaveLoopRun, options?: {
    forceFullWrite?: boolean
    skipBroadcast?: boolean
}) {
    if (run.saveInFlight) {
        return run.saveInFlight
    }
    // Handed off: leave the tracker as it is. Taking and requeueing it
    // every cycle would hide edits from the unsaved-edits download.
    if (run.gotChannel) {
        return
    }

    run.clearSaveTimeout?.()
    run.changed = false
    const toSave = takeTrackedChanges(run)
    if (!hasTrackedChanges(toSave) && !options?.forceFullWrite) {
        // No-op effects (e.g. deselecting a character without edits) increment editSeq;
        // advance savedEditSeq so hasUnsavedChanges() doesn't stay permanently true.
        if (run.editSeq > run.savedEditSeq) {
            run.savedEditSeq = run.editSeq
        }
        return
    }
    const editSeqAtStart = run.editSeq

    const seq = ++run.saveSeq
    run.saveInFlight = (async () => {
        saving.state = true
        const startedAt = performance.now()
        const timing = newSaveTiming()
        const recordSample = (outcome: SaveOutcome) => recordSaveSample({
            ...timing, at: Date.now(), outcome, totalMs: Math.round(performance.now() - startedAt),
        })
        try {
            const result = await persistTrackedChanges(run, toSave, timing, options)
            if (result === 'saved') recordSample(timing.fullWriteReason ? 'full' : 'patch')
            else if (result === 'retry') recordSample('retry')
            if (result === 'saved') {
                run.lastSavedSeq = seq
                run.savedEditSeq = Math.max(run.savedEditSeq, editSeqAtStart)
                // Presence coalesces completed saves outside this write. A
                // rebase, retry or failed write must never advertise a save.
                window.dispatchEvent(new Event('risu-db-saved'))
                run.savetrys = 0
                run.consecutiveRetries = 0
                // Holding the lock ends a run of stale returns, as in the
                // return check. A save also passes from a fresh page that
                // does not hold it, so ask the server.
                if (run.returnReloadAt) {
                    void forageStorage.getWriterLockState().then((state) => {
                        if (state === 'active') run.returnReloadAt = 0
                    }).catch(() => {})
                }
            } else if (result === 'retry') {
                // A rebase requeued the changes; a conflict that never
                // settles must surface instead of re-downloading forever.
                run.consecutiveRetries += 1
                if (run.consecutiveRetries > MAX_CONSECUTIVE_SAVE_RETRIES) {
                    run.consecutiveRetries = 0
                    throw new SaveRejectedError('Saving keeps conflicting with the server after repeated rebases. Another device may be saving continuously; reload this page to resync, and your unsaved changes are retried on the next edit.')
                }
            } else if (result === 'noop' && hasTrackedChanges(toSave)) {
                requeueTrackedChanges(run, toSave)
                run.changed = true
            }
        } catch (error) {
            recordSample('error')
            requeueTrackedChanges(run, toSave)
            if (error instanceof ChatEditConflictError) {
                // Neither retrying this baseline nor writing the whole DB can
                // resolve an overlapping chat edit. Keep the tracker intact
                // for export, and reload only after an explicit user choice.
                run.gotChannel = true
                run.chatEditConflict = true
                run.editSeq = Math.max(run.editSeq, run.savedEditSeq + 1)
                run.savetrys = run.consecutiveRetries = run.saveRetryAt = 0
                void resolveSessionHandoff(run, 'tab')
                return
            }
            if (error instanceof SaveRejectedError) {
                // Deterministic rejection: the generic backoff below would
                // only repeat the download/replay cycle (up to 30 full
                // downloads before this alert used to appear). Surface it
                // now; the changes stay queued for the next edit.
                console.error(error)
                alertError(error)
                run.savetrys = 0
                return
            }
            run.savetrys += 1
            console.error(error)
            if (run.savetrys < 5) {
                await sleep(Math.min(500 * run.savetrys, 3000))
            } else {
                // Keep retrying: the changes are requeued, but nothing
                // else would start another save until the next edit.
                // The wait runs outside saveInFlight so flushSaves is not
                // held up by it, and the alert shows once per failure run.
                if (run.savetrys === 5) alertError(error)
                run.saveRetryAt = Date.now() + Math.min(5000 * (run.savetrys - 4), 30000)
            }
            run.changed = true
        } finally {
            saving.state = false
            run.saveInFlight = null
        }
    })()

    return run.saveInFlight
}

