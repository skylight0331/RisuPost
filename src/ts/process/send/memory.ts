// 0.9.0 R3: sendChatPinned's stages — Memory (HypaV3) or trimming the oldest messages to the context budget.
// Moved from src/ts/process/index.svelte.ts (sendChatPinned) without other
// changes: the locals the stages share are ctx.<name> (send/context.ts), a
// stage returns undefined to go on or the value the send returns.
import { getResolvedMemoryPreset } from "../memory/memoryPresets";
import { DBState } from "../../stores.svelte";
import { setGenerationStage } from "../generationState";
import { hypaMemoryV3 } from "../memory/hypav3";
import { clearPendingSend } from "../request/pendingSends";
import { language } from "../../../lang";
import { recallMode, recallStart } from '../memory/recallProfiles'
import { semanticFor } from '../memory/semantic/client'
import { recordRecall } from '../memory/recallTrace'
import { getModelInfo } from '../../model/modellist'
import type { OpenAIChat } from '../index.svelte'
import type { SendContext } from "./context";

export async function sendMemory(ctx: SendContext): Promise<boolean | undefined> {
    const preset = getResolvedMemoryPreset(DBState.db, ctx.nowChatroom, ctx.currentChat)
    const mode = recallMode(preset)
    const original = ctx.chats
    const costs = ctx.historyCosts ?? []
    const offset = original.length - costs.length
    let dropped = 0
    let keptPrefix = 0
    if (preset?.canon?.source === 'hypaV3') {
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
        if (mode) {
            const first = ctx.chats.find(c => c.memo !== 'supaMemory' && c.memo !== 'hypaMemory')
            if (first) {
                let idx = original.indexOf(first)
                if (idx < 0 && first.memo) idx = original.findIndex(c => c.memo === first.memo && c.role === first.role)
                dropped = Math.max(0, idx)
            } else {
                dropped = 0
            }
        }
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
            if(original.length - dropped <= 1){
                // Spell out the budget: most reports of this error are a stray
                // max-response (e.g. 65535 from an imported prompt preset) or
                // a max-context far below the prompt, which the user can fix.
                ctx.throwError(language.errors.toomuchtoken + "\n\nRequired Tokens: " + ctx.currentTokens + " / Max Context: " + ctx.maxContextTokens + " / Reserved Output: " + ctx.maxResponseTokens + "\nMax context source: " + ctx.maxContextSource)

                if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                return false
            }

            ctx.currentTokens -= costs[dropped - offset] ?? await ctx.owned(ctx.tokenizer.tokenizeChat(original[dropped]))
            dropped++
        }
        const start = mode ? recallStart(costs, mode) : 0
        if (start > Math.max(0, dropped - offset)) {
            // A soft history limit must not discard examples or the greeting.
            for (let i = Math.max(0, dropped - offset); i < start; i++) ctx.currentTokens -= costs[i]
            const prefix = original.slice(dropped, offset)
            keptPrefix = prefix.length
            dropped = offset + start
            ctx.chats = prefix.concat(original.slice(dropped))
        } else if (dropped) ctx.chats = original.slice(dropped)
    }
    if (!mode || !preset) return
    const { planRecall } = await ctx.owned(import('../memory/recallPlan'))
    const history = original.slice(offset)
    const db = DBState.db
    const model = (ctx.mainModel === 'openrouter' ? db.openrouterRequestModel
        : ctx.mainModel === 'reverse_proxy' ? (db.customProxyRequestModel || db.proxyRequestModel)
        : getModelInfo(ctx.mainModel).internalID) || ctx.mainModel
    const memory = (content: string): OpenAIChat => ({ role: 'user', memo: 'hypaMemory', content })
    const started = performance.now()
    const packet = await ctx.owned(planRecall({
        history, costs, model, mode, semantic: semanticFor(ctx.currentChat),
        cut: Math.max(0, dropped - offset),
        remaining: ctx.maxContextTokens - ctx.currentTokens,
        context: ctx.maxContextTokens, inputEstimate: ctx.currentTokens - ctx.maxResponseTokens, marks: ctx.currentChat,
        summary: ctx.chats.find(c => c.memo === 'supaMemory')?.content,
        alive: () => ctx.stillOwned(),
        measure: content => ctx.owned(ctx.tokenizer.tokenizeChat(memory(ctx.supaMemoryCardUsed
            ? content : '<Previous Conversation>' + content + '</Previous Conversation>')))
    }))
    if (packet.content) {
        if (packet.extra) ctx.chats.splice(keptPrefix, packet.extra)
        // Preserve the template's memory slot. Without a slot, keep the changing
        // excerpt near the end for GPT prefix reuse; the latest turn stays last.
        const pos = ctx.supaMemoryCardUsed || packet.profile.family !== 'gpt'
            ? 0 : Math.max(0, ctx.chats.length - 2)
        ctx.chats.splice(pos, 0, memory(packet.content))
        ctx.currentTokens += packet.tokens - packet.freed
    }
    if (ctx.currentChat.id) recordRecall({
        chatId: ctx.currentChat.id, presetId: preset.id, model: packet.profile.label,
        tokens: packet.tokens, cap: packet.profile.cap, budget: packet.budget, intent: packet.intent,
        meaning: packet.meaning, paused: packet.paused, outside: packet.outside, archived: packet.archived,
        sources: packet.selected.filter(r => !r.cardId).map(row => history[row.at].memo!),
        cards: packet.selected.flatMap(r => r.cardId ? [r.cardId] : []),
        candidates: packet.candidates, extra: packet.extra, elapsed: Math.round(performance.now() - started),
        hits: packet.selected.map(r => ({
            ...(r.cardId ? { card: r.cardId } : { source: history[r.at].memo! }),
            marked: r.marked, keys: r.keys.slice(0, 6), reason: r.reason, earlier: r.earlier,
        })),
    })
}
