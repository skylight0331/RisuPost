import { get } from "svelte/store";
import type { character, MessageGenerationInfo, Chat, MessagePresetInfo, Message, StreamingDisplayOptimizationMode } from "../storage/database.svelte";
import { DBState } from '../stores.svelte';
import { selectedCharID } from "../stores.svelte";
import { language } from "../../lang";
import { notifyInfo } from "../alert";
import { v4 } from "uuid";
import { requestImmediateSave, trackCharacterForSave, trackChatForSave } from "../globalApi.svelte";
import { activeCharIndex, activeChatIndexOf, isLanePinned, LaneReleasedError, lockHeldByAwaitingSend, runPinned, tagLaneGeneration, type LaneHold } from "./generationPin";
import { chatGenKey, generationSlotAvailable, generationStates, isChatGenerating, isStoppedError, otherLiveGeneration, registerAbort, rememberGenerationRef, setGenerationStage, startGeneration } from "./generationState";
import { clearPendingSend, registerPendingSend } from "./request/pendingSends";
import { isTargetShown, locateSendTarget, type SendTargetRef } from "./sendTarget";
import { trackGenerationPrepare } from "../notifications/generationTracker.svelte";
import { sendSetup, sendResolveTarget, sendPrepareChat } from "./send/setup";
import { sendBasePrompts, sendLorebook, sendTokenizeTemplate, sendCollectMessages } from "./send/prompt";
import { sendMemory } from "./send/memory";
import { sendAssemblePrompt, sendTokenBudget } from "./send/assemble";
import { sendRequest } from "./send/request";
import { sendReceive } from "./send/receive";
import { sendAutoContinue, sendIgp, sendResendOrNotify, sendEmotion, sendFinish } from "./send/finish";
import type { SendContext } from "./send/context";
export { CHAT_OUTPUT_LISTENER_LIMIT_MS } from "./send/helpers.svelte";

export interface OpenAIChat{
    role: 'system'|'user'|'assistant'|'function'
    content: string
    memo?:string
    name?:string
    removable?:boolean
    attr?:string[]
    multimodals?: MultiModal[]
    thoughts?: string[]
    cachePoint?: boolean
}

export interface MultiModal{
    type:'image'|'video'|'audio'|'signature'
    base64:string,
    height?:number,
    width?:number
}

export interface requestTokenPart{
    name:string
    tokens:number
}

export { doingChat, chatProcessStage } from "./generationState"

export let requestTokenParts:{[key:string]:requestTokenPart[]} = {}
export let previewFormated:OpenAIChat[] = []
export let previewBody:string = ''

// The send stages (send/*.ts) assign these module lets through ctx.mod:
// an imported binding cannot be assigned.
const pipelineModuleState: SendContext['mod'] = {
    get previewBody() { return previewBody },
    set previewBody(v) { previewBody = v },
    get previewFormated() { return previewFormated },
    set previewFormated(v) { previewFormated = v },
}

export type SendChatArg = {
    chatAdditonalTokens?:number,
    signal?:AbortSignal,
    continue?:boolean,
    usedContinueTokens?:number,
    preview?:boolean
    previewPrompt?:boolean
    responseStartedAt?:number
    /** Auto-continue / resend: the chat the first send wrote to. The screen
     *  also names the chat the user pressed Send in (0.8.5), so a send never
     *  reads the selection after an await. */
    target?:SendTargetRef
    /** Where `target` was when the user pressed Send (legacy chats without ids are found by it). */
    targetIndex?:{ charIndex:number, chatIndex:number }
    /** Prompt toggle values when the user pressed Send (the screen takes
     *  them then: opening another chat meanwhile applies that chat's). */
    toggles?:Record<string, string>
    /** Auto-continue / resend: the hold of the send it continues (generationPin). */
    laneHold?:LaneHold
    /** 0.9.4 auto-continue / resend of a rotating send: that send's model
     *  (and list position), kept without taking another turn. */
    keepRotation?:{ model:string, index:number }
    /** The user started it on screen (Send, reroll, auto-resume): never from
     *  inside a script or plugin hook another send is awaiting. */
    fromUser?:boolean
}

// Prompt toggle values when a send starts: opening another chat mid-reply
// applies that chat's toggles globally, and the running send keeps its own.
export function snapshotPromptToggles():Record<string, string> {
    const out:Record<string, string> = {}
    for(const [key, value] of Object.entries(DBState.db.globalChatVariables ?? {})){
        if(key.startsWith('toggle_') && typeof value === 'string') out[key] = value
    }
    return out
}

/**
 * Runs a send for the chat on screen (or, for auto-continue / resend, the
 * chat the first send wrote to). The user may leave that chat while the
 * reply generates (0.7.2): the send pins its chat (process/generationPin.ts)
 * so every "current chat" read in the pipeline keeps meaning that chat, and
 * the reply reaches the server even when the chat is no longer on screen.
 *
 * 0.8.5: sends for different chats can run at once (up to
 * MAX_CONCURRENT_GENERATIONS). They take turns at the send lock
 * (generationPin.runPinned) and let it go only while waiting on the model,
 * so "the current chat" still means one chat at any moment.
 */
export async function sendChat(chatProcessIndex = -1,arg:SendChatArg = {}):Promise<boolean> {
    const chars = DBState.db.characters ?? []
    let ref:SendTargetRef
    let at:{ charIndex:number, chatIndex:number }
    if(arg.target){
        // A follow-up send continues the chat it started in, on screen or
        // not; it ends quietly when that chat is gone. The screen names the
        // chat Send was pressed in, with where it was then.
        const lastChar = arg.targetIndex?.charIndex ?? activeCharIndex()
        const lastChat = arg.targetIndex?.chatIndex ?? activeChatIndexOf(chars[lastChar])
        const found = locateSendTarget(chars, arg.target, { charIndex: lastChar, chatIndex: lastChat })
        if(!found){
            return false
        }
        ref = arg.target
        at = found
    }
    else{
        const charIndex = get(selectedCharID)
        const shown = chars[charIndex]
        ref = { chaId: shown?.chaId, chatId: shown?.chats?.[shown?.chatPage ?? -1]?.id }
        at = { charIndex, chatIndex: shown?.chatPage ?? -1 }
    }
    const genKey = chatGenKey(ref.chatId)
    // Auto-continue / resend continue the send that started them (they pass
    // its hold) and are not counted again. Nothing else is a follow-up: work
    // that merely holds this chat's turn right now (a suggestion request,
    // the screen's input trigger) is not the send.
    const followUp = !!arg.laneHold
    if(!followUp){
        // Started from code another chat's send is awaiting (a script's
        // /send, a plugin hook): that send holds the lock until the code
        // returns, so waiting for it would hang both.
        if(!arg.fromUser && lockHeldByAwaitingSend(ref, at)){
            notifyInfo(language.errors.otherChatGenerating)
            return false
        }
        // presetChain switches the global preset at the start of a send:
        // beside another send it would change that one's preset mid-way.
        if(DBState.db.presetChain && otherLiveGeneration(genKey)){
            notifyInfo(language.errors.otherChatGenerating)
            return false
        }
        if(!arg.preview && !arg.previewPrompt && !generationSlotAvailable(genKey)){
            notifyInfo(language.errors.tooManyGenerations)
            return false
        }
    }
    // Concurrency guard, per chat: block a new send only when THIS chat is
    // already generating. Keyed by the real chat id (chat.id); legacy chats
    // without an id share one fallback key. See generationState.ts.
    if(isChatGenerating(genKey) && chatProcessIndex === -1){
        return false
    }
    // Registered before waiting for the send lock, so the chat shows as
    // generating (Stop works, a second Send is refused) while it waits.
    // Callers without a signal (multisend, commands, dev tools) get an
    // internal controller that is registered with the generation entry, so
    // abortGeneration() reaches every send, not only UI-initiated ones.
    const internalAbort = arg.signal ? null : new AbortController()
    const abortSignal = arg.signal ?? internalAbort.signal
    // A follow-up of a send Stop force-released, or a send stopped before it
    // started: it must not register a generation (it would replace the entry
    // of a newer send of the same chat, started after the release).
    if(arg.laneHold?.lane.dead || (followUp && abortSignal.aborted)){
        return false
    }
    const generationId = v4()
    if (internalAbort) registerAbort(genKey, internalAbort)
    startGeneration(genKey, generationId)
    setGenerationStage(genKey, 0)
    rememberGenerationRef(generationId, ref)
    if (!arg.preview && !arg.previewPrompt) {
        const shownChar = chars[at.charIndex]
        trackGenerationPrepare({ generationId, chatKey: genKey, chaId: ref.chaId, chatId: ref.chatId, charName: shownChar?.name, chatName: shownChar?.chats?.[at.chatIndex]?.name, abortSignal })
    }
    // Resumable-send tombstone (pendingSends.ts): registered BEFORE the
    // pipeline so a tab death anywhere in it (translate → memory → request)
    // leaves the marker; cleared on every conclude path. Previews never
    // register (they end without a message, which would read as resumable).
    // No-op unless the server-side requests toggle is on.
    if (ref.chatId && !arg.preview && !arg.previewPrompt) {
        registerPendingSend(ref.chatId, generationId)
    }
    const toggles = arg.toggles ?? (arg.target ? undefined : snapshotPromptToggles())
    // Only the chat on screen is saved as it changes. While the user is
    // elsewhere, the reply streaming into this chat is queued for saving
    // every few seconds, so a crash keeps about as much of it as before.
    const pinnedAt = Date.now()
    const keepSaving = (!arg.preview && !arg.previewPrompt && ref.chaId && ref.chatId) ? setInterval(() => {
        try{
            // A send already released (Stop's force release) but still stuck
            // in an await: nothing streams any more, stop saving.
            if(Date.now() - pinnedAt > 10000 && !get(generationStates).has(chatGenKey(ref.chatId))){
                clearInterval(keepSaving)
                return
            }
            if(!isTargetShown(DBState.db.characters ?? [], get(selectedCharID), ref)){
                trackChatForSave(ref.chaId, ref.chatId)
                void requestImmediateSave()
            }
        }
        catch{ /* best effort; the final save below still runs */ }
    }, OFFSCREEN_SAVE_INTERVAL_MS) : null
    // Stop finds this send's lane by its generation (generationPin).
    tagLaneGeneration(ref, at, generationId)
    try{
        return await runPinned(ref, at, toggles, (hold) => sendChatPinned(chatProcessIndex, arg, {
            genKey, generationId, abortSignal, hold, realChatId: ref.chatId,
        }), arg.laneHold, abortSignal)
    }
    catch(error){
        // Stopped while it waited for its turn, or Stop force-released it
        // during a network wait: it is over, nothing more may run for it,
        // and it must not be resumed later either.
        // Or Stop's own abort came back out of an await as an error (a fetch
        // waiting for the response headers rejects with the signal's reason):
        // stopped, not failed, so no error dialog either.
        if(error instanceof LaneReleasedError || isStoppedError(error, abortSignal)){
            if(!(error instanceof LaneReleasedError)) console.warn('[sendChat] stopped:', error)
            if(ref.chatId && !arg.preview && !arg.previewPrompt) clearPendingSend(ref.chatId)
            return false
        }
        throw error
    }
    finally{
        if(keepSaving) clearInterval(keepSaving)
        if(!arg.preview && !arg.previewPrompt){
            settleSentChat(ref, at)
        }
    }
}

const OFFSCREEN_SAVE_INTERVAL_MS = 4000

// After a send: its chat body (and the character's own fields) is saved even
// when it is not the chat on screen (only that one is tracked by itself), and
// the screen re-reads anything it showed from the generating chat meanwhile.
function settleSentChat(ref:SendTargetRef, at:{ charIndex:number, chatIndex:number }){
    try{
        if(ref.chaId){
            trackCharacterForSave(ref.chaId)
            if(ref.chatId) trackChatForSave(ref.chaId, ref.chatId)
            void requestImmediateSave()
        }
        // Once the whole send is over (not after a follow-up it awaited).
        if(!isLanePinned(ref, at)){
            const shownIndex = get(selectedCharID)
            const shown = DBState.db.characters?.[shownIndex]
            if(shown && ref.chaId && !isTargetShown(DBState.db.characters ?? [], shownIndex, ref)){
                shown.reloadKeys = (shown.reloadKeys ?? 0) + 1
            }
        }
    }
    catch(e){
        console.error('[sendChat] settle failed', e)
    }
}

export interface PinnedRun {
    genKey:string
    generationId:string
    abortSignal:AbortSignal
    /** This send's claim on the send lock (generationPin). */
    hold:LaneHold
    /** The REAL chat id (chat.id) of the chat this send writes to. */
    realChatId:string|undefined
}

async function sendChatPinned(chatProcessIndex:number, arg:SendChatArg, run:PinnedRun):Promise<boolean> {
    // 0.9.0 R3: the stages of a send, in order (src/ts/process/send/). The
    // state they share is the send's context (send/context.ts); a stage
    // returns undefined to go on, or what the send returns.
    const ctx = { chatProcessIndex, arg, run, mod: pipelineModuleState } as SendContext
    { const r = sendSetup(ctx); if (r !== undefined) return r }
    { const r = await sendResolveTarget(ctx); if (r !== undefined) return r }
    sendPrepareChat(ctx)
    await sendBasePrompts(ctx)
    await sendLorebook(ctx)
    await sendTokenizeTemplate(ctx)
    { const r = await sendCollectMessages(ctx); if (r !== undefined) return r }
    { const r = await sendMemory(ctx); if (r !== undefined) return r }
    await sendAssemblePrompt(ctx)
    { const r = await sendTokenBudget(ctx); if (r !== undefined) return r }
    { const r = await sendRequest(ctx); if (r !== undefined) return r }
    { const r = await sendReceive(ctx); if (r !== undefined) return r }
    { const r = await sendAutoContinue(ctx); if (r !== undefined) return r }
    await sendIgp(ctx)
    { const r = await sendResendOrNotify(ctx); if (r !== undefined) return r }
    { const r = await sendEmotion(ctx); if (r !== undefined) return r }
    return sendFinish(ctx)
}
