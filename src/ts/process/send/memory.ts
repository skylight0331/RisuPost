// 0.9.0 R3: sendChatPinned's stages — Memory (HypaV3) or trimming the oldest messages to the context budget.
// Moved from src/ts/process/index.svelte.ts (sendChatPinned) without other
// changes: the locals the stages share are ctx.<name> (send/context.ts), a
// stage returns undefined to go on or the value the send returns.
import { getActiveHypaV3Preset } from "../memory/memoryPresets";
import { DBState } from "../../stores.svelte";
import { setGenerationStage } from "../generationState";
import { hypaMemoryV3 } from "../memory/hypav3";
import { clearPendingSend } from "../request/pendingSends";
import { language } from "../../../lang";
import type { SendContext } from "./context";

export async function sendMemory(ctx: SendContext): Promise<boolean | undefined> {
    if(getActiveHypaV3Preset(DBState.db, ctx.nowChatroom, ctx.currentChat)){
        ctx.stageTimings.stage1Duration = Date.now() - ctx.stageTimings.stage1Start
        setGenerationStage(ctx.genKey, 2)
        ctx.stageTimings.stage2Start = Date.now()
        console.log("Current chat's hypaV3 Data: ", ctx.currentChat.hypaV3Data)
        // Not owned(): the summary is written by id (it cost a request), also
        // after Stop; only that runs before the check below.
        const sp = await hypaMemoryV3(ctx.chats, ctx.currentTokens, ctx.maxContextTokens, ctx.currentChat, ctx.nowChatroom, ctx.tokenizer, ctx.hold)
        // Also after a force release (send/writers.ts settleTarget).
        const memoryTarget = ctx.settleTarget()
        if(!memoryTarget){
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return false
        }
        if(sp.error){
            // Save new summary
            if (sp.memory) {
                ctx.currentChat.hypaV3Data = sp.memory
                memoryTarget.chat.hypaV3Data = ctx.currentChat.hypaV3Data
            }
            console.log(sp)
            ctx.throwError(sp.error + "\n\nMax context source: " + ctx.maxContextSource)
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return false
        }
        ctx.chats = sp.chats
        ctx.currentTokens = sp.currentTokens
        ctx.currentChat.hypaV3Data = sp.memory ?? ctx.currentChat.hypaV3Data
        memoryTarget.chat.hypaV3Data = ctx.currentChat.hypaV3Data
        if(!ctx.stillOwned()){
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return false
        }

        ctx.currentChat = ctx.target().chat;
        console.log("[Expected to be updated] chat's HypaV3Data: ", ctx.currentChat.hypaV3Data)
        ctx.stageTimings.stage2Duration = Date.now() - ctx.stageTimings.stage2Start
        setGenerationStage(ctx.genKey, 1)
    }
    else{
        ctx.stageTimings.stage1Duration = Date.now() - ctx.stageTimings.stage1Start
        while(ctx.currentTokens > ctx.maxContextTokens){
            if(ctx.chats.length <= 1){
                // Spell out the budget: most reports of this error are a stray
                // max-response (e.g. 65535 from an imported prompt preset) or
                // a max-context far below the prompt, which the user can fix.
                ctx.throwError(language.errors.toomuchtoken + "\n\nRequired Tokens: " + ctx.currentTokens + " / Max Context: " + ctx.maxContextTokens + " / Reserved Output: " + ctx.maxResponseTokens + "\nMax context source: " + ctx.maxContextSource)

                if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                return false
            }

            ctx.currentTokens -= await ctx.owned(ctx.tokenizer.tokenizeChat(ctx.chats[0]))
            ctx.chats.splice(0, 1)
        }
    }
}
