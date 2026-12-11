// 0.9.0 R3: sendChatPinned's stages — The main model request.
// Moved from src/ts/process/index.svelte.ts (sendChatPinned) without other
// changes: the locals the stages share are ctx.<name> (send/context.ts), a
// stage returns undefined to go on or the value the send returns.
import { setGenerationStage } from "../generationState";
import { clearPendingSend } from "../request/pendingSends";
import { trackGenerationStart, trackGenerationResponse } from "../../notifications/generationTracker.svelte";
import { requestChatData } from "../request/request";
import { DBState } from "../../stores.svelte";
import { getGenerationModelString } from "../models/modelString";
import type { SendContext } from "./context";
import { followRotationTurn, type RotationRequest } from "../request/modelRotation.svelte";
import { setSendMainModel } from "../generationPin";

export async function sendRequest(ctx: SendContext): Promise<boolean | undefined> {
    setGenerationStage(ctx.genKey, 3)
    ctx.stageTimings.stage3Start = Date.now()
    if(ctx.arg.preview){
        ctx.mod.previewFormated = ctx.formated
        return true
    }

    // Stopped while an earlier stage was still running (possibly force-released
    // by stopGeneration): do not fire the main request for a dead send.
    // (Cast keeps TS from narrowing the post-request check below to `false`.)
    if((ctx.abortSignal as AbortSignal).aborted){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }

    if(!ctx.arg.previewPrompt) trackGenerationStart({ generationId: ctx.generationId, chatKey: ctx.genKey, chaId: ctx.currentChar?.chaId, chatId: ctx.realChatId, charName: ctx.currentChar?.name, chatName: ctx.nowChatroom.chats?.[ctx.selectedChat]?.name, model: ctx.generationModel, inputTokens: ctx.inputTokens, abortSignal: ctx.abortSignal })
    // From here Stop is handled where it lands (see owned).
    ctx.stopEndsSend = false
    // 0.9.4 model rotation: the request goes to the model the send picked
    // (its turn was taken when it picked, send/setup.ts). After a 429 the
    // send uses the next model; the turn follows it only when no other send
    // moved the turn meanwhile (followRotationTurn).
    let rotation: RotationRequest | undefined
    if(ctx.rotation){
        const picked = ctx.rotation
        rotation = {
            models: picked.models,
            index: picked.index,
            retryOn429: picked.retryOn429 && !ctx.arg.previewPrompt,
            onSwitch: (_from, to, index) => {
                picked.index = index
                if(picked.turnSet) picked.turnSet = followRotationTurn(picked.turnSet, to, index)
                ctx.mainModel = to
                setSendMainModel(ctx.hold, to)
            },
        }
    }
    ctx.req = await ctx.owned(requestChatData({
        formated: ctx.formated,
        biasString: ctx.biases,
        currentChar: ctx.currentChar,
        useStreaming: true,
        isGroupChat: false,
        bias: {},
        continue: ctx.arg.continue,
        chatId: ctx.generationId,
        realChatId: ctx.realChatId,
        imageResponse: DBState.db.outputImageModal,
        previewBody: ctx.arg.previewPrompt,
        escape: ctx.nowChatroom.type === 'character' && ctx.nowChatroom.escapeOutput,
        rememberToolUsage: DBState.db.rememberToolUsage,
        generationInfo: ctx.generationInfo,
        // Lets the send lock go while the model request waits on the network.
        laneHold: ctx.hold,
        // Only present with rotation (the request arguments stay as they were otherwise).
        ...(rotation ? { rotation } : {}),
    }, 'model', ctx.abortSignal))

    console.log(ctx.req)
    if(ctx.req.model){
        // Preset requests carry a user-facing label; the wire model id then
        // moves to generationInfo.modelId so both survive on the message.
        ctx.generationInfo.model = ctx.req.modelLabel ?? getGenerationModelString(ctx.req.model)
        if(ctx.req.modelLabel) ctx.generationInfo.modelId = ctx.req.model
        console.log(ctx.generationInfo.model, ctx.req.model)
    }
    trackGenerationResponse(ctx.generationId, ctx.req, ctx.generationInfo)

    if(ctx.arg.previewPrompt && ctx.req.type === 'success'){
        ctx.mod.previewBody = ctx.req.result
        return true
    }
}
