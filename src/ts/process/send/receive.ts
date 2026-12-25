// 0.9.0 R3: sendChatPinned's stages — The reply: streamed into its message or written at once, output scripts and triggers, listeners, TTS.
// Moved from src/ts/process/index.svelte.ts (sendChatPinned) without other
// changes: the locals the stages share are ctx.<name> (send/context.ts), a
// stage returns undefined to go on or the value the send returns.
import { clearPendingSend } from "../request/pendingSends";
import { isTruncatedFinishReason } from "../request/request"
import { isDevDebugMode } from "../../devDebugMode.svelte";
import { recordTurnScriptState } from "../../chatTools/rpgStateSnapshots";
import { DBState } from "../../stores.svelte";
import { type StreamingDisplayOptimizationMode, normalizeChat } from "../../storage/database.svelte";
import { setReplyStreaming, raceAbortAfterGrace } from "../generationState";
import { inLane, yieldLane, LaneReleasedError } from "../generationPin";
import { processScriptFull } from "../scripts";
import { trackGenerationChunk, trackGenerationReceived } from "../../notifications/generationTracker.svelte";
import { trimUntilPunctuation } from "../../util";
import { STOP_POSTPROCESS_GRACE_MS, findMessageIndexByChatId, runChatOutputListeners } from "./helpers.svelte";
import { runTrigger } from "../triggers";
import { runInlayScreen } from "../inlayScreen";
import { sayTTS } from "../tts";
import type { SendContext } from "./context";

export async function sendReceive(ctx: SendContext): Promise<boolean | undefined> {
    ctx.result = ''
    ctx.emoChanged = false
    ctx.resendChat = false
    
    if(ctx.abortSignal.aborted === true || !ctx.ownTarget()){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    if(ctx.req.type === 'fail'){
        ctx.throwError(ctx.req.result)
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    else if(ctx.req.type === 'streaming'){
        const r = await receiveStreaming(ctx)
        if (r !== undefined) return r
    }
    else{
        const r = await receiveMessages(ctx)
        if (r !== undefined) return r
    }
}

export async function receiveStreaming(ctx: SendContext): Promise<boolean | undefined> {
    const req = ctx.req as Extract<SendContext['req'], { type: 'streaming' }>
    const reader = req.result.getReader()
    let msgIndex = ctx.target().chat.message.length
    let prefix = ''
    if(ctx.arg.continue){
        msgIndex -= 1
        const outputMessage = ctx.target().chat.message[msgIndex]
        prefix = outputMessage?.data ?? ''
        if(outputMessage){
            outputMessage.generationInfo = ctx.generationInfo
            outputMessage.promptInfo = ctx.promptInfo
        }
    }
    else{
        ctx.target().chat.message.push({
            role: 'char',
            data: "",
            saying: ctx.currentChar.chaId,
            time: Date.now(),
            generationInfo: ctx.generationInfo,
            promptInfo: ctx.promptInfo,
            chatId: ctx.generationId,
        })
    }
    const outputMessageId = ctx.target().chat.message[msgIndex]?.chatId
    // The reply's own message, for the streaming writes below. By index
    // as before, but never a message that is gone (a reroll or delete
    // during the reply: the writes then skip instead of throwing), and
    // when the message at the index is another one while the reply's
    // own (by chatId) is still in the chat, that one: the reply never
    // lands in a different message. Without an id (legacy) or with the
    // id gone, the index is used as before.
    const streamTargetMessage = () => {
        const messages = ctx.peekTarget()?.chat?.message
        if (!Array.isArray(messages)) return null
        const atIndex = messages[msgIndex]
        if (outputMessageId && atIndex?.chatId !== outputMessageId) {
            const own = messages.find((m) => m?.chatId === outputMessageId)
            if (own) return own
        }
        return atIndex ?? null
    }
    const performanceMode: StreamingDisplayOptimizationMode = DBState.db.streamingDisplayOptimizationMode ?? 'balanced'
    ctx.target().chat.isStreaming = true
    setReplyStreaming(ctx.genKey, true)
    ctx.target().chat.activeStreamingDisplayOptimizationMode = performanceMode
    if (!isDevDebugMode()) ctx.target().char.reloadKeys += 1
    let lastResponseChunk:{[key:string]:string} = {}
    let streamAborted:boolean = ctx.abortSignal.aborted
    let receivedStreamingResult = false
    const deferStreamingPostProcessing = performanceMode === 'strong'
    const coalesceStreamingDisplay = performanceMode === 'balanced' || performanceMode === 'strong'
    const streamingDisplayFlushDelay = 125
    let pendingStreamingResult: string | null = null
    let streamingFlushTimer: ReturnType<typeof setTimeout> | null = null
    let streamingFlushFrame: number | null = null
    let streamingFlushPromise: Promise<void> | null = null
    let streamingFlushQueued = false
    let streamingFlushError: unknown = null
    const clearStreamingFlushSchedule = () => {
        if(streamingFlushTimer !== null){
            clearTimeout(streamingFlushTimer)
            streamingFlushTimer = null
        }
        if(streamingFlushFrame !== null){
            cancelAnimationFrame(streamingFlushFrame)
            streamingFlushFrame = null
        }
    }
    const flushStreamingDisplay = async () => {
        clearStreamingFlushSchedule()
        if(streamingFlushPromise){
            streamingFlushQueued = true
            return streamingFlushPromise
        }
        // Runs scripts (editoutput) and reads "the current chat": only in
        // this send's turn at the send lock (the stream itself is read
        // without it, see below).
        streamingFlushPromise = inLane(ctx.hold, async () => {
            do {
                streamingFlushQueued = false
                const nextResult = pendingStreamingResult
                pendingStreamingResult = null
                if(nextResult === null){
                    continue
                }
                if(!ctx.ownTarget()){
                    continue
                }
                if(deferStreamingPostProcessing){
                    const target = streamTargetMessage()
                    if(target) target.data = ctx.reformatContent(prefix + nextResult)
                    if (!isDevDebugMode()) ctx.target().char.reloadKeys += 1
                    continue
                }
                let result2 = await ctx.owned(processScriptFull(ctx.nowChatroom, ctx.reformatContent(prefix + nextResult), 'editoutput', msgIndex, {}, ctx.hold))
                if(!ctx.ownTarget()){
                    continue
                }
                const target = streamTargetMessage()
                if(target) target.data = result2.data
                ctx.emoChanged = result2.emoChanged
                if (!isDevDebugMode()) ctx.target().char.reloadKeys += 1
            } while(streamingFlushQueued || pendingStreamingResult !== null)
        }).finally(() => {
            streamingFlushPromise = null
        })
        return streamingFlushPromise
    }
    const scheduleStreamingDisplayFlush = () => {
        if(streamingFlushTimer !== null || streamingFlushFrame !== null){
            return
        }
        streamingFlushTimer = setTimeout(() => {
            streamingFlushTimer = null
            streamingFlushFrame = requestAnimationFrame(() => {
                streamingFlushFrame = null
                void flushStreamingDisplay().catch((error) => {
                    streamingFlushError ??= error
                    void reader.cancel().catch(() => {})
                })
            })
        }, streamingDisplayFlushDelay)
    }
    const abortReader = () => {
        streamAborted = true
        void reader.cancel().catch(() => {})
    }
    ctx.abortSignal.addEventListener('abort', abortReader, { once: true })
    // Reading the stream is waiting on the network: the send lets the
    // send lock go meanwhile, so another chat's send can prepare and
    // stream too. Only plain bookkeeping runs here; whatever runs
    // scripts or reads "the current chat" takes this send's turn first
    // (inLane). A response may still ask to keep the lock (holdLane);
    // plugin provider streams no longer do (see request.ts).
    const readStream = async () => {
        while(streamAborted === false){
            let readed: ReadableStreamReadResult<{ [key: string]: string }>
            try {
                // Not owned(): read without the lock; what follows until
                // the inLane below is bookkeeping that reads no chat.
                readed = await reader.read()
            }
            catch(error){
                if(ctx.abortSignal.aborted || streamAborted){
                    streamAborted = true
                    break
                }
                throw error
            }
            if(readed.value){
                lastResponseChunk = {
                    ...lastResponseChunk,
                    ...readed.value,
                }
                const firstChunkKey = Object.keys(readed.value).find((key) => !key.startsWith('__'))
                if(firstChunkKey !== undefined){
                    receivedStreamingResult = true
                    ctx.result = readed.value[firstChunkKey] || ''
                    trackGenerationChunk(ctx.generationId, ctx.result)
                    if(DBState.db.removeIncompleteResponse){
                        ctx.result = trimUntilPunctuation(ctx.result)
                    }
                    if(coalesceStreamingDisplay){
                        pendingStreamingResult = ctx.result
                        scheduleStreamingDisplayFlush()
                    }
                    else{
                        const chunkText = ctx.result
                        const keepReading = await ctx.owned(inLane(ctx.hold, async () => {
                            let result2: Awaited<ReturnType<typeof processScriptFull>>
                            try {
                                result2 = await ctx.owned(raceAbortAfterGrace(processScriptFull(ctx.nowChatroom, ctx.reformatContent(prefix + chunkText), 'editoutput', msgIndex, {}, ctx.hold), ctx.abortSignal, STOP_POSTPROCESS_GRACE_MS))
                            } catch(error) {
                                if(ctx.abortSignal.aborted){
                                    streamAborted = true
                                    return false
                                }
                                throw error
                            }
                            if(!ctx.ownTarget()){
                                return false
                            }
                            const target = streamTargetMessage()
                            if(target) target.data = result2.data
                            ctx.emoChanged = result2.emoChanged
                            if (!isDevDebugMode()) ctx.target().char.reloadKeys += 1
                            return true
                        }))
                        if(!keepReading){
                            break
                        }
                    }
                }
            }
            if(readed.done){
                break
            }
        }
    }
    try {
        if(req.holdLane){
            await ctx.owned(readStream())
        }
        else{
            await ctx.owned(yieldLane(ctx.hold, readStream))
        }
    }
    finally {
        ctx.abortSignal.removeEventListener('abort', abortReader)
        try {
            if(coalesceStreamingDisplay){
                try {
                    // After Stop, a plugin output handler that never
                    // returns must not hold the stopped send.
                    // Not owned(): a force-released send was stopped first
                    // (aborted), so whatever this throws is dropped below;
                    // the flush itself runs in this send's turn (inLane).
                    await raceAbortAfterGrace(flushStreamingDisplay(), ctx.abortSignal, STOP_POSTPROCESS_GRACE_MS)
                }
                catch(error){
                    if(!ctx.abortSignal.aborted) streamingFlushError ??= error
                }
            }
            if(streamingFlushError !== null){
                throw streamingFlushError
            }
            // A user Stop still post-processes the partial reply as before;
            // only skip when the target message no longer exists (the
            // character was deactivated elsewhere during a rebase).
            if(deferStreamingPostProcessing && receivedStreamingResult && ctx.ownTarget()?.chat?.message?.[msgIndex]){
                let result2: Awaited<ReturnType<typeof processScriptFull>> | null = null
                try {
                    // In this send's turn: also when the stream ended with
                    // an error before the send took the lock back.
                    result2 = await ctx.owned(raceAbortAfterGrace(inLane(ctx.hold, () => processScriptFull(ctx.nowChatroom, ctx.reformatContent(prefix + ctx.result), 'editoutput', msgIndex, {}, ctx.hold)), ctx.abortSignal, STOP_POSTPROCESS_GRACE_MS))
                } catch(error) {
                    if(!ctx.abortSignal.aborted || error instanceof LaneReleasedError) throw error
                }
                if(result2 && ctx.ownTarget()){
                    const target = streamTargetMessage()
                    if(target) target.data = result2.data
                }
                if(result2) ctx.emoChanged = result2.emoChanged
            }
        }
        finally {
            // Not the streaming mark of a newer send of this chat (started
            // after this one was force-released).
            if(!ctx.superseded()) setReplyStreaming(ctx.genKey, false)
            // Also after a force release (send/writers.ts settleTarget).
            const target = ctx.settleTarget()?.char ?? null
            if(target?.chats?.[ctx.selectedChat]){
                target.chats[ctx.selectedChat].isStreaming = false
                target.chats[ctx.selectedChat].activeStreamingDisplayOptimizationMode = undefined
                if (!isDevDebugMode()) target.reloadKeys += 1
            }
            void reader.cancel().catch(() => {})
        }
    }

    if(streamAborted || ctx.abortSignal.aborted || !ctx.ownTarget()){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    const streamedMsg = streamTargetMessage()
    const targetGenInfo = streamedMsg?.generationInfo ?? ctx.generationInfo
    if(targetGenInfo && lastResponseChunk?.['__finish_reason']){
        targetGenInfo.stopReason = lastResponseChunk['__finish_reason']
        targetGenInfo.truncated = isTruncatedFinishReason(targetGenInfo.stopReason)
        if (!isDevDebugMode()) ctx.target().char.reloadKeys += 1
    }
    trackGenerationReceived(ctx.generationId)

    ctx.target().chat = ctx.runCurrentChatFunction(ctx.target().chat)
    ctx.currentChat = ctx.target().chat        
    const triggerResult = await ctx.owned(runTrigger(ctx.currentChar, 'output', {chat:ctx.currentChat, owner: ctx.hold}))
    if(triggerResult && triggerResult.chat){
        ctx.currentChat = normalizeChat(triggerResult.chat)
    }
    if(triggerResult && triggerResult.sendAIprompt){
        ctx.resendChat = true
    }
    if(!ctx.ownTarget()){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    ctx.target().chat = ctx.currentChat
    ctx.currentChat = ctx.target().chat
    const inlayMessageIndex = findMessageIndexByChatId(ctx.currentChat, outputMessageId)
    const outputMessage = ctx.currentChat.message[inlayMessageIndex]
    if(outputMessage){
        const inlayr = runInlayScreen(ctx.currentChar, outputMessage.data)
        outputMessage.data = inlayr.text
        ctx.target().chat = ctx.currentChat
        if(inlayr.promise){
            const t = await ctx.owned(inlayr.promise)
            if(!ctx.ownTarget()){
                if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                return false
            }
            ctx.currentChat = ctx.target().chat
            const asyncInlayMessageIndex = findMessageIndexByChatId(ctx.currentChat, outputMessageId)
            if(asyncInlayMessageIndex !== -1){
                ctx.currentChat.message[asyncInlayMessageIndex].data = t
                ctx.target().chat = ctx.currentChat
            }
        }
    }
    ctx.currentChat = ctx.target().chat
    const listenerMessageIndex = findMessageIndexByChatId(ctx.currentChat, outputMessageId)
    await ctx.owned(runChatOutputListeners(ctx.currentChar, ctx.currentChat, ctx.selectedChar, ctx.selectedChat, listenerMessageIndex, ctx.abortSignal))
    if(DBState.db.ttsAutoSpeech){
        await ctx.owned(sayTTS(ctx.currentChar, ctx.result))
    }
}

export async function receiveMessages(ctx: SendContext): Promise<boolean | undefined> {
    if(ctx.generationInfo && ctx.req.type === 'success' && ctx.req.finishReason){
        ctx.generationInfo.stopReason = ctx.req.finishReason
        ctx.generationInfo.truncated = isTruncatedFinishReason(ctx.req.finishReason)
    }
    const msgs = (ctx.req.type === 'success') ? [['char',ctx.req.result]] as const 
                : (ctx.req.type === 'multiline') ? ctx.req.result
                : []
    let mrerolls:string[] = []
    let outputMessageIndex = -1
    let outputMessageId: string | undefined
    for(let i=0;i<msgs.length;i++){
        let msg = msgs[i]
        let mess = msg[1]
        let msgIndex = ctx.target().chat.message.length
        let result2 = await ctx.owned(processScriptFull(ctx.nowChatroom, ctx.reformatContent(mess), 'editoutput', msgIndex, {}, ctx.hold))
        if(!ctx.ownTarget()){
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return false
        }
        if(i === 0 && ctx.arg.continue){
            msgIndex -= 1
            let beforeChat = ctx.target().chat.message[msgIndex]
            result2 = await ctx.owned(processScriptFull(ctx.nowChatroom, ctx.reformatContent((beforeChat?.data ?? "") + mess), 'editoutput', msgIndex, {}, ctx.hold))
            if(!ctx.ownTarget()){
                if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                return false
            }
        }
        if(DBState.db.removeIncompleteResponse){
            result2.data = trimUntilPunctuation(result2.data)
        }
        ctx.result = result2.data
        const inlayResult = runInlayScreen(ctx.currentChar, ctx.result)
        ctx.result = inlayResult.text
        ctx.emoChanged = result2.emoChanged
        if(i === 0 && ctx.arg.continue){
            ctx.target().chat.message[msgIndex] = {
                role: 'char',
                data: ctx.result,
                saying: ctx.currentChar.chaId,
                time: Date.now(),
                generationInfo: ctx.generationInfo,
                promptInfo: ctx.promptInfo,
                // Keep the original message identity: older jobs match on it
                // (jobRecovery secondary match) — see the continue restamp note.
                chatId: ctx.target().chat.message[msgIndex]?.chatId ?? ctx.generationId,
            }       
            if(inlayResult.promise){
                const p = await ctx.owned(inlayResult.promise)
                const target = ctx.ownTarget()?.chat?.message?.[msgIndex] ?? null
                if(target) target.data = p
            }
            outputMessageIndex = msgIndex
            outputMessageId = ctx.target().chat.message[msgIndex]?.chatId
        }
        else if(i===0){
            ctx.target().chat.message.push({
                role: msg[0],
                data: ctx.result,
                saying: ctx.currentChar.chaId,
                time: Date.now(),
                generationInfo: ctx.generationInfo,
                promptInfo: ctx.promptInfo,
                chatId: ctx.generationId,
            })
            const ind = ctx.target().chat.message.length - 1
            if(inlayResult.promise){
                const p = await ctx.owned(inlayResult.promise)
                const target = ctx.ownTarget()?.chat?.message?.[ind] ?? null
                if(target) target.data = p
            }
            mrerolls.push(ctx.result)
            outputMessageIndex = ind
            outputMessageId = ctx.target().chat.message[ind]?.chatId
        }
        else{
            mrerolls.push(ctx.result)
        }
        if (!isDevDebugMode()) ctx.target().char.reloadKeys += 1
        if(DBState.db.ttsAutoSpeech){
            await ctx.owned(sayTTS(ctx.currentChar, ctx.result))
        }
    }

    if(!ctx.ownTarget()){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    ctx.target().chat = ctx.runCurrentChatFunction(ctx.target().chat)
    ctx.currentChat = ctx.target().chat

    const triggerResult = await ctx.owned(runTrigger(ctx.currentChar, 'output', {chat:ctx.currentChat, owner: ctx.hold}))
    if(!ctx.ownTarget()){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    if(triggerResult && triggerResult.chat){
        ctx.target().chat = normalizeChat(triggerResult.chat)
    }
    if(triggerResult && triggerResult.sendAIprompt){
        ctx.resendChat = true
    }
    ctx.currentChat = ctx.target().chat
    if(outputMessageId){
        outputMessageIndex = findMessageIndexByChatId(ctx.currentChat, outputMessageId)
        await ctx.owned(runChatOutputListeners(ctx.currentChar, ctx.currentChat, ctx.selectedChar, ctx.selectedChat, outputMessageIndex, ctx.abortSignal))
    }
    if (isDevDebugMode() && ctx.currentChat && !ctx.currentChat._placeholder) {
        const lastIdx = Math.max(0, (ctx.currentChat.message?.length ?? 1) - 1)
        recordTurnScriptState(
            ctx.currentChat.id,
            lastIdx,
            ctx.currentChat.scriptstate as Record<string, string | number | boolean> | undefined,
            ctx.currentChat.message?.[lastIdx]?.chatId,
        )
    }
}
