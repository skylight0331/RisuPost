// 0.9.0 R3: sendChatPinned's stages — After the reply: auto-continue, IGP, resend, notification, emotion / image, the final stamp.
// Moved from src/ts/process/index.svelte.ts (sendChatPinned) without other
// changes: the locals the stages share are ctx.<name> (send/context.ts), a
// stage returns undefined to go on or the value the send returns.
import { collectReply } from "../memory/memorySuggestions";
import { v4 } from "uuid";
import { tokenize, tokenizeNum } from "../../tokenizer";
import { DBState, CharEmotion } from "../../stores.svelte";
import { isLastCharPunctuation } from "../../util";
import { clearPendingSend } from "../request/pendingSends";
import { endGeneration, raceAbort, setGenerationStage } from "../generationState";
import { sendChat, type OpenAIChat } from "../index.svelte";
import { risuChatParser } from "../scripts";
import { parseChatML } from "../../parser/chatML";
import { requestChatData } from "../request/request";
import { collectStreamingText } from "../request/shared";
import { LaneReleasedError } from "../generationPin";
import { systemNoticeBody } from "../../notifications/generationTracker.svelte";
import { mobileShell } from "../../native/mobileWork";
import { notifyMobileReply, replyAlerts } from "../../native/replyNotifications";
import { forageStorage } from "../../globalApi.svelte";
import { get } from "svelte/store";
import { HypaProcesser } from "../memory/hypamemory";
import { pickEmotionIndex } from "../emotionPick";
import { language } from "../../../lang";
import { stableDiff } from "../stableDiff";
import type { SendContext } from "./context";

// 403 (not loopback) and 503 (not a Termux environment) cannot change within
// a session, so remember the verdict instead of probing on every response.
let termuxNotifyUnavailable = false

export async function sendAutoContinue(ctx: SendContext): Promise<boolean | undefined> {
    let needsAutoContinue = false
    let resultTokens = ctx.arg.usedContinueTokens || 0
    if (DBState.db.autoContinueMinTokens > 0) {
        resultTokens += await ctx.owned(tokenize(ctx.result))
        if (resultTokens < DBState.db.autoContinueMinTokens) {
            needsAutoContinue = true
        }
    }

    if(DBState.db.autoContinueChat && (!isLastCharPunctuation(ctx.result))){
        //if result doesn't end with punctuation or special characters, auto continue
        needsAutoContinue = true
    }

    if(needsAutoContinue){
        // Stopped meanwhile: no follow-up (it would start a new generation).
        if(!ctx.stillOwned()){
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return false
        }
        endGeneration(ctx.genKey, { keepPendingAbort: true, generationId: ctx.generationId })
        // Not owned(): the follow-up is the rest of this send; nothing runs after it.
        return await sendChat(ctx.chatProcessIndex, {
            responseStartedAt: ctx.responseStartedAt,
            chatAdditonalTokens: ctx.arg.chatAdditonalTokens,
            continue: true,
            signal: ctx.abortSignal,
            usedContinueTokens: resultTokens,
            target: ctx.sendTarget,
            laneHold: ctx.hold,
            // 0.9.4: the follow-up keeps this send's rotated model (no new turn).
            ...(ctx.rotation ? { keepRotation: { model: ctx.mainModel, index: ctx.rotation.index } } : {}),
        })
    }
}

export async function sendIgp(ctx: SendContext): Promise<void> {
    const igp = risuChatParser(DBState.db.igpPrompt ?? "")

    // Stop can land while the output triggers above were still running.
    if(igp && !ctx.abortSignal.aborted){
        const igpFormated = parseChatML(igp)
        let rq = await ctx.owned(requestChatData({
            formated: igpFormated,
            bias: {},
            laneHold: ctx.hold,
        },'emotion', ctx.abortSignal))
        if(rq.type === 'streaming'){
            try {
                rq = { type: 'success', result: await ctx.owned(raceAbort(collectStreamingText(rq.result), ctx.abortSignal)) }
            } catch (error) {
                if(error instanceof LaneReleasedError) throw error
                rq = { type: 'fail', result: `${error}` }
            }
        }

        // The reply's text (it used to append the response object itself,
        // "[object Object]"); a failure is reported, not appended.
        if(!ctx.abortSignal.aborted && ctx.ownTarget()){
            if(rq.type === 'success'){
                const igpMessages = ctx.target().chat.message
                const lastIgp = igpMessages[igpMessages.length - 1]
                if(lastIgp) lastIgp.data += rq.result
            }
            else if(rq.type === 'fail'){
                ctx.throwError(rq.result)
            }
        }
    }
}

export async function sendResendOrNotify(ctx: SendContext): Promise<boolean | undefined> {
    ctx.stageTimings.stage3Duration = Date.now() - ctx.stageTimings.stage3Start

    if(ctx.generationInfo.stageTiming) {
        ctx.generationInfo.stageTiming.stage3 = ctx.stageTimings.stage3Duration
    }
    setGenerationStage(ctx.genKey, 4)
    ctx.stageTimings.stage4Start = Date.now()

    if(ctx.resendChat){
        ctx.stageTimings.stage4Duration = Date.now() - ctx.stageTimings.stage4Start
        
        if(ctx.generationInfo.stageTiming) {
            ctx.generationInfo.stageTiming.stage1 = ctx.stageTimings.stage1Duration
            ctx.generationInfo.stageTiming.stage2 = ctx.stageTimings.stage2Duration
            ctx.generationInfo.stageTiming.stage3 = ctx.stageTimings.stage3Duration
            ctx.generationInfo.stageTiming.stage4 = ctx.stageTimings.stage4Duration
        }
        
        if(!ctx.stillOwned() || !ctx.ownTarget()){
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return false
        }
        const lastMessageIndex = ctx.target().chat.message.length - 1
        if(lastMessageIndex >= 0 && ctx.target().chat.message[lastMessageIndex]?.generationInfo) {
            ctx.target().chat.message[lastMessageIndex].generationInfo = ctx.generationInfo
        }

        endGeneration(ctx.genKey, { keepPendingAbort: true, generationId: ctx.generationId })
        // Not owned(): the resend is the rest of this send; nothing runs after it.
        return await sendChat(ctx.chatProcessIndex, {
            responseStartedAt: ctx.responseStartedAt,
            signal: ctx.abortSignal,
            target: ctx.sendTarget,
            laneHold: ctx.hold,
            // 0.9.4: the follow-up keeps this send's rotated model (no new turn).
            ...(ctx.rotation ? { keepRotation: { model: ctx.mainModel, index: ctx.rotation.index } } : {}),
        })
    }

    if(DBState.db.notification && !mobileShell()){
        // "model · done · N words", then the reply (0.6.3).
        const noticeText = systemNoticeBody(ctx.generationId, String(ctx.result ?? ''))
        // Fire-and-forget Web Push to any subscribed browser/iOS Safari PWA devices.
        void import('../../notifications/webPush')
            .then(m => m.notifyWebPush(ctx.currentChar?.name || 'RisuPost', noticeText, ctx.realChatId))
            .catch(() => {})
        // Not owned(): detached, and it only shows a notice (its text and the
        // character name were taken above).
        void (async () => {
            // Native app shell (Windows/Android) first; false means a plain browser.
            try {
                const { notifyGenerationDone } = await import('../../native/shell')
                if(await notifyGenerationDone(ctx.currentChar?.name || 'RisuPost', noticeText)){
                    return
                }
            } catch {}

            let termuxNotified = false

            if(!termuxNotifyUnavailable){
                try {
                    const elapsedMs = performance.now() - ctx.responseStartedAt
                    const response = await fetch('/api/termux-notify', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'risu-auth': await forageStorage.createAuth()
                        },
                        body: JSON.stringify({
                            elapsedMs,
                            character: ctx.currentChar?.name ?? ''
                        })
                    })

                    if(response.status === 403 || response.status === 503){
                        termuxNotifyUnavailable = true
                    }
                    termuxNotified = response.ok
                } catch {}
            }

            if(termuxNotified){
                return
            }

            try {
                const permission = await Notification.requestPermission()
                if(permission === 'granted'){
                    const noti = new Notification('RisuPost', {
                        body: noticeText
                    })
                    noti.onclick = () => {
                        window.focus()
                    }
                }
            } catch (error) {

            }
        })()
    }
}

export async function sendEmotion(ctx: SendContext): Promise<boolean | undefined> {
    if(ctx.req.special){
        if(ctx.req.special.emotion){
            let charemotions = get(CharEmotion)
            let currentEmotion = ctx.currentChar.emotionImages

            let tempEmotion = charemotions[ctx.currentChar.chaId]
            if(!tempEmotion){
                tempEmotion = []
            }
            if(tempEmotion.length > 4){
                tempEmotion.splice(0, 1)
            }

            for(const emo of currentEmotion){
                if(emo[0] === ctx.req.special.emotion){
                    const emos:[string, string,number] = [emo[0], emo[1], Date.now()]
                    tempEmotion.push(emos)
                    charemotions[ctx.currentChar.chaId] = tempEmotion
                    CharEmotion.set(charemotions)
                    ctx.emoChanged = true
                    break
                }
            }
        }
    }

    if(!ctx.currentChar.inlayViewScreen){
        if(ctx.currentChar.viewScreen === 'emotion' && (!ctx.emoChanged) && (ctx.abortSignal.aborted === false)){

            let currentEmotion = ctx.currentChar.emotionImages
            let emotionList = currentEmotion.map((a) => {
                return a[0]
            })
            let charemotions = get(CharEmotion)

            let tempEmotion = charemotions[ctx.currentChar.chaId]
            if(!tempEmotion){
                tempEmotion = []
            }
            if(tempEmotion.length > 4){
                tempEmotion.splice(0, 1)
            }

            if(DBState.db.emotionProcesser === 'embedding'){
                const hypaProcesser = new HypaProcesser()
                await ctx.owned(hypaProcesser.addText(emotionList.map((v) => 'emotion:' + v)))
                let searched = (await ctx.owned(hypaProcesser.similaritySearchScored(ctx.result))).map((v) => {
                    v[0] = v[0].replace("emotion:",'')
                    return v
                })

                //give panaltys
                for(let i =0;i<tempEmotion.length;i++){
                    const emo = tempEmotion[i]
                    //give panalty index
                    const index = searched.findIndex((v) => {
                        return v[0] === emo[0]
                    })

                    const modifier = ((5 - ((tempEmotion.length - (i + 1))))) / 200

                    if(index !== -1){
                        searched[index][1] -= modifier
                    }
                }

                //make a sorted array by score
                const emoresult = searched.sort((a,b) => {
                    return b[1] - a[1]
                }).map((v) => {
                    return v[0]
                })

                for(const emo of currentEmotion){
                    if(emo[0] === emoresult[0]){
                        const emos:[string, string,number] = [emo[0], emo[1], Date.now()]
                        tempEmotion.push(emos)
                        charemotions[ctx.currentChar.chaId] = tempEmotion
                        CharEmotion.set(charemotions)
                        break
                    }
                }

                

                if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                return true
            }

            function shuffleArray(array:string[]) {
                for (let i = array.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [array[i], array[j]] = [array[j], array[i]];
                }
                return array
            }

            let emobias:{[key:number]:number} = {}

            for(const emo of emotionList){
                const tokens = await ctx.owned(tokenizeNum(emo))
                for(const token of tokens){
                    emobias[token] = 10
                }
            }

            for(let i =0;i<tempEmotion.length;i++){
                const emo = tempEmotion[i]

                const tokens = await ctx.owned(tokenizeNum(emo[0]))
                const modifier = 20 - ((tempEmotion.length - (i + 1)) * (20/4))

                for(const token of tokens){
                    emobias[token] -= modifier
                    if(emobias[token] < -100){
                        emobias[token] = -100
                    }
                }
            }        

            const promptbody:OpenAIChat[] = [
                {
                    role:'system',
                    content: `${DBState.db.emotionPrompt2 || "From the list below, choose a word that best represents a character's outfit description, action, or emotion in their dialogue. Prioritize selecting words related to outfit first, then action, and lastly emotion. Print out the chosen word."}\n\n list: ${shuffleArray(emotionList).join(', ')} \noutput only one word.`
                },
                {
                    role: 'user',
                    content: `"Good morning, Master! Is there anything I can do for you today?"`
                },
                {
                    role: 'assistant',
                    content: 'happy'
                },
                {
                    role: 'user',
                    content: ctx.result
                },
            ]

            let rq = await ctx.owned(requestChatData({
                formated: promptbody,
                bias: emobias,
                currentChar: ctx.currentChar,
                maxTokens: 30,
                laneHold: ctx.hold,
            }, 'emotion', ctx.abortSignal))

            // A streaming provider plugin (it streams whatever the request) or
            // a model preset with streaming on answers with a stream: read it
            // to the end instead of failing with "Unexpected response type".
            // Stop ends the wait even when the provider keeps its stream open.
            if(rq.type === 'streaming'){
                try {
                    rq = { type: 'success', result: await ctx.owned(raceAbort(collectStreamingText(rq.result), ctx.abortSignal)) }
                } catch (error) {
                    if(error instanceof LaneReleasedError) throw error
                    rq = { type: 'fail', result: `${error}` }
                }
                // stopped while the stream was read, even if it then closed normally: no emotion
                if(ctx.abortSignal.aborted){
                    if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                    return true
                }
            }

            if(rq.type === 'fail'){
                if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                if(ctx.abortSignal.aborted){
                    return true
                }
                ctx.throwError(rq.result)
                return true
            }
            if(rq.type === 'multiline'){
                if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                if(ctx.abortSignal.aborted){
                    return true
                }
                ctx.throwError('Unexpected response type')
                return true
            }
            else{
                emotionList = currentEmotion.map((a) => {
                    return a[0]
                })
                try {
                    // Exact name, then the same name ignoring case and spaces,
                    // then a name the answer contains, then "neutral" (emotionPick.ts).
                    const picked = pickEmotionIndex(rq.result, emotionList)
                    if(picked !== -1){
                        const emo = currentEmotion[picked]
                        const emos:[string, string,number] = [emo[0], emo[1], Date.now()]
                        tempEmotion.push(emos)
                        charemotions[ctx.currentChar.chaId] = tempEmotion
                        CharEmotion.set(charemotions)
                    }
                } catch (error) {
                    ctx.throwError(language.errors.httpError + `${error}`)
                    if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                    return true
                }
            }
            
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return true


        }
        else if(ctx.currentChar.viewScreen === 'imggen'){
            const msgs = ctx.target().chat.message
            let msgStr = ''
            for(let i = (msgs.length - 1);i>=0;i--){
                if(msgs[i].role === 'char'){
                    msgStr = `character: ${msgs[i].data.replace(/\n/g, ' ')} \n` + msgStr
                }
                else{
                    msgStr = `user: ${msgs[i].data.replace(/\n/g, ' ')} \n` + msgStr
                    break
                }
            }


            await ctx.owned(stableDiff(ctx.currentChar, msgStr))
        }
    }
}

export function sendFinish(ctx: SendContext): boolean {
    ctx.stageTimings.stage4Duration = Date.now() - ctx.stageTimings.stage4Start
    
    if(ctx.generationInfo.stageTiming) {
        ctx.generationInfo.stageTiming.stage1 = ctx.stageTimings.stage1Duration
        ctx.generationInfo.stageTiming.stage2 = ctx.stageTimings.stage2Duration
        ctx.generationInfo.stageTiming.stage3 = ctx.stageTimings.stage3Duration
        ctx.generationInfo.stageTiming.stage4 = ctx.stageTimings.stage4Duration
    }
    
    if(!ctx.ownTarget()){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    const lastMessageIndex = ctx.target().chat.message.length - 1
    if(lastMessageIndex >= 0 && ctx.target().chat.message[lastMessageIndex]?.generationInfo) {
        ctx.target().chat.message[lastMessageIndex].generationInfo = ctx.generationInfo
    }

    if (ctx.realChatId) clearPendingSend(ctx.realChatId)
    const chat = ctx.target().chat
    if (ctx.realChatId && chat.id === ctx.realChatId && !ctx.abortSignal?.aborted && chat.postMemory?.collectLocal === true) {
        // Optional notes must never turn a completed reply into a failed send.
        try { collectReply(chat, v4, DBState.db, ctx.nowChatroom) } catch { /* Malformed imported notebook. */ }
    }
    if (mobileShell() && replyAlerts(DBState.db) && !ctx.abortSignal?.aborted) {
        const endedAt = Date.now()
        const reply = ctx.target().chat.message[lastMessageIndex]?.data ?? String(ctx.result ?? '')
        notifyMobileReply({
            phase: 'done', charName: ctx.currentChar?.name, receivedChars: reply.length, endedAt,
            startedAt: endedAt - Math.max(0, performance.now() - ctx.responseStartedAt),
        }, DBState.db, DBState.db.replyPreview ? reply : undefined)
    }
    return true
}
