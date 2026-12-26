// 0.9.0 R3: sendChatPinned's stages — Start of a send: its run state, the chat it writes to, the model and the token budget.
// Moved from src/ts/process/index.svelte.ts (sendChatPinned) without other
// changes: the locals the stages share are ctx.<name> (send/context.ts), a
// stage returns undefined to go on or the value the send returns.
import { LaneReleasedError, setSendMainModel, withSendScope } from "../generationPin";
import { type character, type MessageGenerationInfo, type Chat, type Message, changeToPreset, type MessagePresetInfo } from "../../storage/database.svelte";
import { type SendTargetRef, locateSendTarget } from "../sendTarget";
import { DBState } from "../../stores.svelte";
import { abortGeneration, endGeneration, onDatabaseRebased } from "../generationState";
import { findCharacterbyId, parseToggleSyntax } from "../../util";
import { risuChatParser } from "../scripts";
import { alertError, notifyError } from "../../alert";
import { clearPendingSend } from "../request/pendingSends";
import { v4 } from "uuid";
import { getModuleToggles, getModules } from "../modules";
import { resolveClassicModelId, resolveChatModelBinding, resolvePresetMaxOutputTokens, presetSupportsVision } from "../request/modelPresetBinding";
import { hydrateAssetListsForCbs } from "../../parser/assetListHydration";
import { promptCbsSources } from "./helpers.svelte";
import { ChatTokenizer } from "../../tokenizer";
import { resolveModelPresetContextBudget } from "../request/contextBudget";
import type { SendContext } from "./context";
import { captureInitialTurn } from "../../chatTools/rpgStateSnapshots";
import { activeRotationModels, takeRotationTurn } from "../request/modelRotation.svelte";
import { getGenerationModelString } from "../models/modelString";
import { attachChatWriters, characterAt, retargetAfterRebase, sendStartTarget } from "./writers";

export function sendSetup(ctx: SendContext): boolean | undefined {
    // Generation entry, abort controller and pending-send tombstone were
    // registered by sendChat before it waited for the send lock.
    ctx.genKey = ctx.run.genKey
    ctx.generationId = ctx.run.generationId
    ctx.abortSignal = ctx.run.abortSignal
    ctx.hold = ctx.run.hold
    ctx.realChatId = ctx.run.realChatId
    // Whether this send may still write. Stop (and, when the send does not
    // wind down, its force release some seconds later) can land while it
    // waits on an await; once released, "the current chat" may be another
    // chat's (generationPin), so a write that resolves through it must not
    // run. Writes below locate the chat by id (relocateSendTarget) instead.
    ctx.stillOwned = () => !ctx.abortSignal.aborted && !ctx.hold.lane.dead
    // ─── Every await in this function goes through owned() ───────────────
    // Code after an await may run long after Stop force-released this send,
    // while another chat's send holds the send lock: "the current chat" is
    // then that chat (generationPin), and any read or write through it would
    // land there. owned() stops the send there instead (LaneReleasedError;
    // sendChat returns false, the finally blocks below clean up by id). Until
    // the main request goes out, Stop ends the send at the next await too;
    // after it, Stop is handled where it lands (the partial reply is kept and
    // finished), so only the force release stops it. An await left without
    // owned() says why it is safe. Callees that run scripts are given this
    // send's hold (processScriptFull, runLuaEditTrigger), so they work on its
    // own chat whichever send holds the lock.
    ctx.stopEndsSend = true
    ctx.owned = async <T,>(pending: T | PromiseLike<T>): Promise<T> => {
        const value = await pending
        if(ctx.hold.lane.dead || (ctx.stopEndsSend && ctx.abortSignal.aborted)) throw new LaneReleasedError()
        return value
    }
    ctx.responseStartedAt = ctx.arg.responseStartedAt ?? performance.now()
    
    // NOTE: `throwError()` can be called before these are populated (e.g. HypaV3 early validation errors).
    // Keep them declared up-front to avoid TDZ ReferenceErrors in production builds.
    ctx.selectedChar = -1
    ctx.selectedChat = -1
    /* currentChar: SendContext */
    ctx.generationInfo = undefined

    ctx.stageTimings = {
        stage1Start: 0,
        stage2Start: 0,
        stage3Start: 0,
        stage4Start: 0,
        stage1Duration: 0,
        stage2Duration: 0,
        stage3Duration: 0,
        stage4Duration: 0
    }

    // The chat this send writes to, by id (send/writers.ts: relocateSendTarget,
    // ownTarget, target, settleTarget).
    ctx.sendTarget = {}
    attachChatWriters(ctx)

    let isAborted = false
    let findCharCache:{[key:string]:character} = {}
    ctx.findCharacterbyIdwithCache = function findCharacterbyIdwithCache(id:string){
        const d = findCharCache[id]
        if(!!d){
            return d
        }
        else{
            const r = findCharacterbyId(id)
            findCharCache[id] = r
            return r
        }
    }


    // {{setvar}} and the like in the messages write "the current chat": this
    // send's own, whichever send holds the lock (throws if it was released).
    ctx.runCurrentChatFunction = function runCurrentChatFunction(chat:Chat){
        return withSendScope(ctx.hold, () => {
            // Preserve the reactive array and untouched messages. Replacing
            // it used to invalidate every history reader twice per reply.
            for (let i = 0, n = chat.message.length; i < n; i++) {
                const v = chat.message[i]
                const parsed = risuChatParser(v.data, {chara: ctx.currentChar, runVar: true})
                if (parsed !== v.data) v.data = parsed
            }
            return chat
        })
    }

    ctx.reformatContent = function reformatContent(data:string){
        if(ctx.chatProcessIndex === -1){
            return data.trim()
        }
        return data.trim()
    }

    ctx.throwError = function throwError(error:string){
        if(!DBState?.db?.inlayErrorResponse){
            alertError(error)
            return
        }

        try{
            // The send's own chat, found by id (also after a force release:
            // the error card is kept, send/writers.ts settleTarget). Before
            // the target is resolved, the screen's chat as before.
            let chatRoom: Chat | undefined
            if(ctx.selectedChar >= 0){
                chatRoom = ctx.settleTarget({ noAbort: true })?.chat
            }
            else{
                const start = sendStartTarget(ctx)
                const charRoom = characterAt(start.charIndex)
                if(!charRoom){
                    alertError(error)
                    return
                }
                chatRoom = charRoom.chats?.[start.chatIndex]
            }
            if(!chatRoom || !Array.isArray(chatRoom.message)){
                alertError(error)
                return
            }

            const messages = chatRoom.message
            const last = messages[messages.length - 1]
            const suffix = `\n\`\`\`risuerror\n${error}\n\`\`\``

            if(last?.role === 'char'){
                last.data += suffix
                return
            }

            const m:Message = {
                role: 'char',
                data: `\`\`\`risuerror\n${error}\n\`\`\``,
                time: Date.now(),
            }
            if(ctx.currentChar?.chaId){
                m.saying = ctx.currentChar.chaId
            }
            if(ctx.generationInfo){
                m.generationInfo = ctx.generationInfo
            }
            messages.push(m)
            return
        }
        catch(e){
            console.error(e)
            alertError(error)
            return
        }
    }

    // Stopped while it waited for its turn at the send lock.
    if(ctx.abortSignal.aborted){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
}

export async function sendResolveTarget(ctx: SendContext): Promise<boolean | undefined> {
    // Module-scoped result of the last preview: cleared up front so a failed
    // preview cannot hand the previous prompt to the caller as if it were new.
    if (ctx.arg.previewPrompt) {
        ctx.mod.previewBody = ''
    }

    if(ctx.chatProcessIndex === -1 && DBState.db.presetChain){
        const names = DBState.db.presetChain.split(',').map((v) => v.trim())
        const randomSelect = Math.floor(Math.random() * names.length)
        const ele = names[randomSelect]

        const findId = DBState.db.botPresets.findIndex((v) => {
            return v.name === ele
        })

        if(findId === -1){
            notifyError(`Cannot find preset: ${ele}`, { source: 'preset' })
        }
        else{
            changeToPreset(findId, true)
        }
    }

    DBState.db.statics.messages += 1
    // The chat this send writes to: its own pin (send/writers.ts).
    const start = sendStartTarget(ctx)
    ctx.selectedChar = start.charIndex
    ctx.nowChatroom = characterAt(ctx.selectedChar)
    if(!ctx.nowChatroom){
        endGeneration(ctx.genKey, { generationId: ctx.generationId })
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    ctx.nowChatroom.lastInteraction = Date.now()
    ctx.selectedChat = start.chatIndex
    // The indices above address DBState.db for the rest of this send. A save
    // conflict rebase may replace the database (and reorder characters) while
    // streaming, so re-resolve them by id when that happens; the listener is
    // dropped with the generation entry.
    {
        const sendChaId = ctx.nowChatroom.chaId
        const sendChatId = ctx.nowChatroom.chats?.[ctx.selectedChat]?.id
        ctx.sendTarget = { chaId: sendChaId, chatId: sendChatId }
        onDatabaseRebased(ctx.genKey, () => retargetAfterRebase(ctx, sendChaId, sendChatId))
    }
    // Block send if chat is still a placeholder (hydration not complete)
    if (ctx.nowChatroom.chats[ctx.selectedChat]?._placeholder) {
        alertError('Chat is still loading. Please wait a moment.')
        endGeneration(ctx.genKey, { generationId: ctx.generationId })
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    for (const v of ctx.nowChatroom.chats[ctx.selectedChat].message) v.chatId ??= v4()
    
    ctx.promptInfo = {}
    let initialPresetNameForPromptInfo = null
    let initialPromptTogglesForPromptInfo: {
        key: string,
        value: string,
    }[] = []
    if(DBState.db.promptInfoInsideChat){
        initialPresetNameForPromptInfo = DBState.db.botPresets[DBState.db.botPresetsId]?.name ?? ''
        initialPromptTogglesForPromptInfo = parseToggleSyntax(DBState.db.customPromptTemplateToggle + getModuleToggles())
            .flatMap(toggle => {
                const raw = DBState.db.globalChatVariables[`toggle_${toggle.key}`]
                if (toggle.type === 'select' || toggle.type === 'text') {
                    return [{ key: toggle.value, value: toggle.options[raw] }];
                }
                if (raw === '1') {
                    return [{ key: toggle.value, value: 'ON' }];
                }
                return [];
            })

        ctx.promptInfo = {
            promptName: initialPresetNameForPromptInfo,
            promptToggles: initialPromptTogglesForPromptInfo,
        }
    }

    // The classic model the main request goes to (a slot-pinned legacy model
    // included); the global db.aiModel when the main slot is a ModelPreset, as
    // before. Drives the classic prompt-shaping checks below.
    ctx.mainModel = resolveClassicModelId(ctx.nowChatroom.chats[ctx.selectedChat], 'model') ?? DBState.db.aiModel
    sendPickRotation(ctx)
    ctx.caculatedChatTokens = 0
    if(ctx.mainModel.startsWith('gpt')){
        ctx.caculatedChatTokens += 5
    }
    else{
        ctx.caculatedChatTokens += 3
    }

    ctx.currentChar = ctx.nowChatroom

    // Everything below runs the synchronous parser (messages, prompt, lorebook,
    // triggers). Asset-list CBS in any of those sources needs its manifests
    // loaded first — same rule as the display path (#82).
    const modules = getModules()
    if (ctx.currentChar.additionalAssetManifest || modules.some(m => m?.assetManifest)) {
        await ctx.owned(hydrateAssetListsForCbs(ctx.currentChar, promptCbsSources(ctx.currentChar, ctx.nowChatroom.chats[ctx.selectedChat]), modules))
    }
    if(!ctx.stillOwned() || !ctx.ownTarget()){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
}

export function sendPrepareChat(ctx: SendContext): void {
    let chatAdditonalTokens = ctx.arg.chatAdditonalTokens ?? ctx.caculatedChatTokens
    if (!ctx.arg.continue && !ctx.arg.preview && !ctx.arg.previewPrompt) {
        ctx.initialTurn = captureInitialTurn(ctx.target().chat)
    }
    ctx.currentChat = ctx.runCurrentChatFunction(ctx.target().chat)
    ctx.target().chat = ctx.currentChat
    ctx.maxContextTokens = DBState.db.maxContext
    // Output-token reservation for the context budget. Defaults to the legacy
    // global db.maxResponse (the "[채팅 봇]" max response size), overridden below
    // when this chat is bound to a ModelPreset.
    ctx.maxResponseTokens = DBState.db.maxResponse
    ctx.presetVisionCapable = false
    // Where maxContextTokens came from, for the token-limit errors below:
    // users cannot otherwise tell a registry context-window cap from their
    // own settings.
    ctx.maxContextSource = 'global max context setting'
    // When this chat is bound to a ModelPreset, use the preset's own input
    // budget (preset.maxContext, default 65000) instead of the global
    // db.maxContext — clamped to the model's context window when known.
    // Without this, a small global maxContext blocks large-context presets.
    {
        const mainBinding = resolveChatModelBinding(ctx.currentChat, 'model')
        const preset = mainBinding.kind === 'modelPreset' ? mainBinding.preset : undefined
        const tokenizer = preset?.tokenizerOverride || preset?.profileSnapshot?.recommendedTokenizer
        const vision = preset ? presetSupportsVision(preset) : undefined
        ctx.tokenizer = new ChatTokenizer(chatAdditonalTokens, ctx.mainModel.startsWith('gpt') ? 'noName' : 'name',
            ctx.mainModel, tokenizer, vision)
        if (mainBinding.kind === 'modelPreset') {
            const contextBudget = resolveModelPresetContextBudget(
                mainBinding.preset,
                mainBinding.preset.profileSnapshot.limits?.contextWindowTokens,
            )
            ctx.maxContextTokens = contextBudget.maxContextTokens
            ctx.maxContextSource = contextBudget.source
            // Reserve output tokens from the preset's own max-output setting
            // rather than db.maxResponse — the legacy global value can be a
            // stray figure (e.g. 65535 carried over from an imported prompt
            // preset) that would eat the whole context window and make even the
            // first message fail with a false "too much token" error.
            const presetOut = resolvePresetMaxOutputTokens(mainBinding.preset)
            if (presetOut !== undefined) ctx.maxResponseTokens = presetOut
            ctx.presetVisionCapable = !!vision
        }
    }
}

/**
 * 0.9.4 model rotation: the main model of this send from db.modelRotation,
 * when it is on (two or more models) and the chat's main model is the global
 * classic one (not a model preset, not a slot-pinned legacy model). Sets
 * ctx.mainModel (token counting, prompt shape) and ctx.rotation (the request
 * goes to the same model, send/request.ts), and pins it for code that reads
 * "the main model" while the send runs (generationPin.pinnedMainModel).
 * Previews and token counts take the next model without moving the turn;
 * continue keeps the model that wrote the reply (modelRotation.svelte.ts).
 */
export function sendPickRotation(ctx: SendContext): void {
    ctx.rotation = undefined
    const models = activeRotationModels(DBState.db.modelRotation)
    if (models.length < 2) return
    const chat = ctx.nowChatroom?.chats?.[ctx.selectedChat]
    const binding = resolveChatModelBinding(chat, 'model')
    if (binding.kind !== 'classic' || binding.fromSlot) return
    const keep = ctx.arg.keepRotation
    let continueIndex: number | undefined
    if (keep) {
        // Auto-continue / resend of a rotating send: that send's model.
        continueIndex = keep.index >= 0 && keep.index < models.length && models[keep.index] === keep.model
            ? keep.index : models.indexOf(keep.model)
    }
    else if (ctx.arg.continue) {
        continueIndex = -1
        const last = chat?.message?.[chat.message.length - 1]
        const label = last?.role === 'char' ? last.generationInfo?.model : undefined
        if (label) {
            continueIndex = models.findIndex((m) => {
                try { return getGenerationModelString(m) === label } catch { return false }
            })
        }
    }
    // A send that really goes out takes its turn now (two sends started
    // together get different models); previews and continues take none.
    const taken = takeRotationTurn(models, {
        preview: !!(ctx.arg.preview || ctx.arg.previewPrompt),
        continueIndex,
    })
    if (!taken) return
    const pick = taken.pick
    ctx.rotation = {
        models: [...models],
        index: pick.index,
        retryOn429: !!DBState.db.modelRotation?.retryOn429,
        advance: pick.advance,
        turnSet: taken.set,
    }
    ctx.mainModel = pick.model
    setSendMainModel(ctx.hold, pick.model)
}
