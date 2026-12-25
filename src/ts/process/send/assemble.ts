// 0.9.0 R3: sendChatPinned's stages — The request's prompt in order (prompt template or the old order), Lua editRequest, the token recheck.
// Moved from src/ts/process/index.svelte.ts (sendChatPinned) without other
// changes: the locals the stages share are ctx.<name> (send/context.ts), a
// stage returns undefined to go on or the value the send returns.
import { DBState } from "../../stores.svelte";
import { risuChatParser } from "../scripts";
import type { OpenAIChat } from "../index.svelte";
import { prebuiltAssetCommand } from "../../util";
import { parseChatML } from "../../parser/chatML";
import { systemizeChat } from "./helpers.svelte";
import { runLuaEditTrigger } from "../scriptings";
import { language } from "../../../lang";
import { clearPendingSend } from "../request/pendingSends";
import { getGenerationModelString } from "../models/modelString";
import type { SendContext } from "./context";
import { finishPromptTrace, isPromptTraceDetailed, type PromptSectionBreakdown } from "../../debug/promptInspector.svelte";
import { isMobile } from "../../platform";

export async function sendAssemblePrompt(ctx: SendContext): Promise<void> {
    ctx.biases = DBState.db.bias.concat(ctx.currentChar.bias).map((v) => {
        return [risuChatParser(v[0].replaceAll("\\n","\n").replaceAll("\\r","\r").replaceAll("\\\\","\\"), {chara: ctx.currentChar}),v[1]]
    })

    let memories:OpenAIChat[] = []



    if(!ctx.promptTemplate){
        ctx.unformated.lastChat.push(ctx.chats[ctx.chats.length - 1])
        ctx.chats.splice(ctx.chats.length - 1, 1)
    }

    ctx.unformated.chats = ctx.chats.map((v) => {
        if(v.memo !== 'supaMemory' && v.memo !== 'hypaMemory'){
            v.removable = true
        }
        else if(ctx.supaMemoryCardUsed){
            memories.push(v)
            return {
                role: 'system',
                content: '',
            } as OpenAIChat
        }
        else{
            v.content = `<Previous Conversation>${v.content}</Previous Conversation>`
        }
        return v
    }).filter((v) => {
        return v.content.trim() !== '' || (v.multimodals && v.multimodals.length > 0)
    })

    for(const depthPrompt of ctx.depthPrompts){
        const chat:OpenAIChat = {
            role: depthPrompt.role,
            content: risuChatParser(ctx.resolvePosition(depthPrompt.prompt), {chara: ctx.currentChar})
        }
        const depth = depthPrompt.pos === 'depth' ? (depthPrompt.depth) : (ctx.unformated.chats.length - depthPrompt.depth)
        ctx.unformated.chats.splice(depth,0,chat)
    }

    if(ctx.triggerResult){
        if(ctx.triggerResult.additonalSysPrompt.promptend){
            ctx.unformated.postEverything.push({
                role: 'system',
                content: ctx.triggerResult.additonalSysPrompt.promptend
            })
        }
        if(ctx.triggerResult.additonalSysPrompt.historyend){
            ctx.unformated.lastChat.push({
                role: 'system',
                content: ctx.triggerResult.additonalSysPrompt.historyend
            })
        }
        if(ctx.triggerResult.additonalSysPrompt.start){
            ctx.unformated.lastChat.unshift({
                role: 'system',
                content: ctx.triggerResult.additonalSysPrompt.start
            })
        }
    }

    
    //make into one

    ctx.formated = []
    const formatOrder = safeStructuredClone(DBState.db.formatingOrder)
    if(formatOrder){
        formatOrder.push('postEverything')
    }

    //continue chat model
    if(ctx.arg.continue && (ctx.mainModel.startsWith('claude') || ctx.mainModel.startsWith('gpt') || ctx.mainModel.startsWith('openrouter') || ctx.mainModel.startsWith('reverse_proxy'))){
        ctx.unformated.postEverything.push({
            role: 'system',
            content: '[Continue the last response]'
        })
    }

    function pushPrompts(cha:OpenAIChat[]){
        for(const chat of cha){
            if(!chat.content.trim() && !(chat.multimodals && chat.multimodals.length > 0)){
                continue
            }
            if(!(ctx.mainModel.startsWith('gpt') || ctx.mainModel.startsWith('claude') || ctx.mainModel === 'openrouter' || ctx.mainModel === 'reverse_proxy')){
                ctx.formated.push(chat)
                continue
            }
            if(chat.role === 'system'){
                const endf = ctx.formated.at(-1)
                if(endf && endf.role === 'system' && endf.memo === chat.memo && endf.name === chat.name){
                    ctx.formated[ctx.formated.length - 1].content += '\n\n' + chat.content
                }
                else{
                    ctx.formated.push(chat)
                }
                ctx.formated.at(-1).content += ''
            }
            else{
                ctx.formated.push(chat)
            }
        }
    }

    let promptBodyformatedForChatStore: OpenAIChat[] = []
    function pushPromptInfoBody(role: "function" | "system" | "user" | "assistant", fmt: string, promptBody: OpenAIChat[]) {
        if(!fmt.trim()){
            return
        }
        promptBody.push({
            role: role,
            content: risuChatParser(fmt),
        })
    }

    if(ctx.promptTemplate){
        const template = ctx.promptTemplate

        for(const card of template){
            switch(card.type){
                case 'persona':{
                    let pmt = safeStructuredClone(ctx.unformated.personaPrompt)
                    ctx.applyPromptBlockRole(pmt, card.role2)
                    if(card.innerFormat && pmt.length > 0){
                        for(let i=0;i<pmt.length;i++){
                            pmt[i].content = risuChatParser(ctx.positionParser(card.innerFormat,card.type), {chara: ctx.currentChar}).replace('{{slot}}', pmt[i].content)

                            if(DBState.db.promptInfoInsideChat && DBState.db.promptTextInfoInsideChat){
                                pushPromptInfoBody(pmt[i].role, card.innerFormat, promptBodyformatedForChatStore)
                            }
                        }
                    }

                    pushPrompts(pmt)
                    break
                }
                case 'description':{
                    let pmt = ctx.getDescriptionPrompts(card.role2)
                    if(card.innerFormat && pmt.length > 0){
                        for(let i=0;i<pmt.length;i++){
                            pmt[i].content = risuChatParser(ctx.positionParser(card.innerFormat,card.type), {chara: ctx.currentChar}).replace('{{slot}}', pmt[i].content)
                            
                            if(DBState.db.promptInfoInsideChat && DBState.db.promptTextInfoInsideChat){
                                pushPromptInfoBody(pmt[i].role, card.innerFormat, promptBodyformatedForChatStore)
                            }
                        }
                    }

                    pushPrompts(pmt)
                    break
                }
                case 'authornote':{
                    let pmt = safeStructuredClone(ctx.unformated.authorNote)
                    ctx.applyPromptBlockRole(pmt, card.role2)
                    if(card.innerFormat && pmt.length > 0){
                        for(let i=0;i<pmt.length;i++){
                            pmt[i].content = risuChatParser(ctx.positionParser(card.innerFormat,card.type), {chara: ctx.currentChar}).replace('{{slot}}', pmt[i].content || card.defaultText || '')
                            
                            if(DBState.db.promptInfoInsideChat && DBState.db.promptTextInfoInsideChat){
                                pushPromptInfoBody(pmt[i].role, card.innerFormat, promptBodyformatedForChatStore)
                            }
                        }
                    }

                    pushPrompts(pmt)
                    break
                }
                case 'lorebook':{
                    pushPrompts(ctx.unformated.lorebook)
                    break
                }
                case 'postEverything':{
                    pushPrompts(ctx.unformated.postEverything)
                    if(ctx.usingPromptTemplate && DBState.db.promptSettings.postEndInnerFormat){
                        pushPrompts([{
                            role: 'system',
                            content: DBState.db.promptSettings.postEndInnerFormat
                        }])
                    }
                    break
                }
                case 'plain':
                case 'jailbreak':
                case 'cot':{
                    if((!DBState.db.jailbreakToggle) && (card.type === 'jailbreak')){
                        continue
                    }
                    if((!DBState.db.chainOfThought) && (card.type === 'cot')){
                        continue
                    }

                    const posType = card.type === 'plain' ? card.type2 : card.type
                    let content = ctx.positionParser(card.text, posType)

                    if(card.type2 === 'globalNote'){
                        if(ctx.currentChar.replaceGlobalNote){
                            content = ctx.positionParser(ctx.currentChar.replaceGlobalNote, posType).replaceAll('{{original}}', content)
                        }
                        if(ctx.currentChar.prebuiltAssetCommand && !card.text.includes('{{//@customimageinstruction}}')){
                            content += prebuiltAssetCommand
                        }
                        content = (risuChatParser(content, {chara: ctx.currentChar, role: card.role}))
                    }
                    else if(card.type2 === 'main'){
                        content = (risuChatParser(content, {chara: ctx.currentChar, role: card.role}))
                    }
                    else{
                        content = risuChatParser(content, {chara: ctx.currentChar, role: card.role})
                    }

                    const prompt:OpenAIChat ={
                        role: ctx.convertPromptRole[card.role],
                        content: content
                    }

                    if(DBState.db.promptInfoInsideChat && DBState.db.promptTextInfoInsideChat && card.type2 !== 'globalNote'){
                        pushPromptInfoBody(prompt.role, prompt.content, promptBodyformatedForChatStore)
                    }

                    pushPrompts([prompt])
                    break
                }
                case 'chatML':{
                    let prompts = parseChatML(card.text)
                    pushPrompts(prompts)
                    break
                }
                case 'chat':{
                    let start = card.rangeStart
                    let end = (card.rangeEnd === 'end') ? ctx.unformated.chats.length : card.rangeEnd
                    if(start === -1000){
                        start = 0
                        end = ctx.unformated.chats.length
                    }
                    if(start < 0){
                        start = ctx.unformated.chats.length + start
                        if(start < 0){
                            start = 0
                        }
                    }
                    if(end < 0){
                        end = ctx.unformated.chats.length + end
                        if(end < 0){
                            end = 0
                        }
                    }
                    
                    if(start >= end){
                        break
                    }

                    let chats = ctx.unformated.chats.slice(start, end)
                    if(ctx.usingPromptTemplate && DBState.db.promptSettings.sendChatAsSystem && (!card.chatAsOriginalOnSystem)){
                        chats = systemizeChat(chats)
                    }
                    pushPrompts(chats)

                    if(DBState.db.automaticCachePoint && !ctx.hasCachePoint){
                        let pointer = ctx.formated.length - 1
                        let depthRemaining = 3
                        while(pointer >= 0){
                            if(depthRemaining === 0){
                                break
                            }
                            if(ctx.formated[pointer].role === 'user'){
                                ctx.formated[pointer].cachePoint = true
                                depthRemaining--
                            }
                            pointer--
                        }
                    }
                    break
                }
                case 'memory':{
                    let pmt = safeStructuredClone(memories)
                    ctx.applyPromptBlockRole(pmt, card.role2)
                    if(card.innerFormat && pmt.length > 0){
                        for(let i=0;i<pmt.length;i++){
                            pmt[i].content = risuChatParser(card.innerFormat, {chara: ctx.currentChar}).replace('{{slot}}', pmt[i].content)

                            if(DBState.db.promptInfoInsideChat && DBState.db.promptTextInfoInsideChat){
                                pushPromptInfoBody(pmt[i].role, card.innerFormat, promptBodyformatedForChatStore)
                            }
                        }
                    }

                    pushPrompts(pmt)
                    break
                }
                case 'cache':{
                    let pointer = ctx.formated.length - 1
                    let depthRemaining = card.depth
                    while(pointer >= 0){
                        if(depthRemaining === 0){
                            break
                        }
                        if(ctx.formated[pointer].role === card.role || card.role === 'all'){
                            ctx.formated[pointer].cachePoint = true
                            depthRemaining--
                        }
                        pointer--
                    }
                    break
                }
            }
        }
    }
    else{
        for(let i=0;i<formatOrder.length;i++){
            const cha = ctx.unformated[formatOrder[i]]
            pushPrompts(cha)
        }
    }


    ctx.formated = ctx.formated.map((v) => {
        v.content = v.content.trim()
        return v
    })

    if(DBState.db.promptInfoInsideChat && DBState.db.promptTextInfoInsideChat){
        promptBodyformatedForChatStore = promptBodyformatedForChatStore.map((v) => {
            v.content = v.content.trim()
            return v
        })
    }


    if(ctx.currentChar.depth_prompt && ctx.currentChar.depth_prompt.prompt && ctx.currentChar.depth_prompt.prompt.length > 0){
        //depth_prompt
        const depthPrompt = ctx.currentChar.depth_prompt
        ctx.formated.splice(ctx.formated.length - depthPrompt.depth, 0, {
            role: 'system',
            content: risuChatParser(depthPrompt.prompt, {chara: ctx.currentChar})
        })
    }

    ctx.formated = await ctx.owned(runLuaEditTrigger(ctx.currentChar, 'editRequest', ctx.formated, undefined, ctx.hold))

    if(DBState.db.promptInfoInsideChat && DBState.db.promptTextInfoInsideChat){
        promptBodyformatedForChatStore = await ctx.owned(runLuaEditTrigger(ctx.currentChar, 'editRequest', promptBodyformatedForChatStore, undefined, ctx.hold))
        ctx.promptInfo.promptText = promptBodyformatedForChatStore
    }
}

export async function sendTokenBudget(ctx: SendContext): Promise<boolean | undefined> {
    //token rechecking
    ctx.inputTokens = 0
    const msgTokenCounts: number[] = []

    for(const chat of ctx.formated){
        const t = await ctx.owned(ctx.tokenizer.tokenizeChat(chat))
        msgTokenCounts.push(t)
        ctx.inputTokens += t
    }

    if(ctx.inputTokens > ctx.maxContextTokens){
        let pointer = 0
        while(ctx.inputTokens > ctx.maxContextTokens){
            if(pointer >= ctx.formated.length){
                ctx.throwError(language.errors.toomuchtoken + "\n\nAt token rechecking. Required Tokens: " + ctx.inputTokens + " / Max Context: " + ctx.maxContextTokens + " / Reserved Output: " + ctx.maxResponseTokens + "\nMax context source: " + ctx.maxContextSource)
                if (ctx.realChatId) clearPendingSend(ctx.realChatId)
                return false
            }
            if(ctx.formated[pointer].removable){
                ctx.inputTokens -= msgTokenCounts[pointer] ?? await ctx.owned(ctx.tokenizer.tokenizeChat(ctx.formated[pointer]))
                ctx.formated[pointer].content = ''
                msgTokenCounts[pointer] = 0
            }
            pointer++
        }
        const keptFormated: OpenAIChat[] = []
        const keptTokens: number[] = []
        for (let i = 0; i < ctx.formated.length; i++) {
            const v = ctx.formated[i]
            if (v.content !== '' || (v.multimodals && v.multimodals.length > 0)) {
                keptFormated.push(v)
                keptTokens.push(msgTokenCounts[i] ?? 0)
            }
        }
        ctx.formated = keptFormated
        msgTokenCounts.length = 0
        msgTokenCounts.push(...keptTokens)
    }

    //estimate tokens
    let outputTokens = ctx.maxResponseTokens
    if(ctx.inputTokens + outputTokens > ctx.maxContextTokens){
        outputTokens = ctx.maxContextTokens - ctx.inputTokens
    }
    // generationId minted at the top of sendChat (registered in the
    // generation-state map alongside the real chat id).
    // A rotated send names the model it picked (send/setup.ts sendPickRotation).
    ctx.generationModel = ctx.rotation ? getGenerationModelString(ctx.mainModel) : getGenerationModelString()

    // Record section & formatted-message telemetry for the Prompt Inspector.
    // When the inspector is closed (normal sends, especially on phones), skip redundant
    // second-pass re-tokenization and cap stored message snippets to avoid retaining
    // multi-MB prompt copies in WebView RAM across turns.
    try {
        const detailed = isPromptTraceDetailed()
        const maxContentChars = detailed ? Number.POSITIVE_INFINITY : (isMobile ? 1200 : 4000)
        const sectionDefs: Array<{ key: keyof typeof ctx.unformated; labelKo: string; labelEn: string; color: string }> = [
            { key: 'main', labelKo: '시스템 / 메인', labelEn: 'Main / System', color: '#6366f1' },
            { key: 'description', labelKo: '캐릭터 설명', labelEn: 'Character Desc', color: '#ec4899' },
            { key: 'personaPrompt', labelKo: '페르소나', labelEn: 'Persona', color: '#14b8a6' },
            { key: 'lorebook', labelKo: '로어북', labelEn: 'Lorebook', color: '#a855f7' },
            { key: 'authorNote', labelKo: '작가 노트', labelEn: 'Author Note', color: '#f59e0b' },
            { key: 'globalNote', labelKo: '글로벌 노트', labelEn: 'Global Note', color: '#f97316' },
            { key: 'chats', labelKo: '대화 히스토리', labelEn: 'Chat History', color: '#3b82f6' },
            { key: 'lastChat', labelKo: '최근 대화', labelEn: 'Last Chat', color: '#0ea5e9' },
            { key: 'postEverything', labelKo: '후처리 / 기타', labelEn: 'Post / Other', color: '#64748b' },
        ]
        const sections: PromptSectionBreakdown[] = []
        for (const def of sectionDefs) {
            const list = ctx.unformated[def.key] ?? []
            if (list.length === 0) continue
            let chars = 0
            let tokens = 0
            for (const item of list) {
                const len = item.content?.length ?? 0
                chars += len
                tokens += detailed
                    ? await ctx.owned(ctx.tokenizer.tokenizeChat(item))
                    : Math.ceil(len / 3.2)
            }
            if (tokens > 0 || chars > 0) {
                sections.push({
                    key: def.key,
                    labelKo: def.labelKo,
                    labelEn: def.labelEn,
                    tokens,
                    chars,
                    messageCount: list.length,
                    color: def.color,
                })
            }
        }
        finishPromptTrace({
            model: ctx.generationModel,
            maxContext: ctx.maxContextTokens,
            totalInputTokens: ctx.inputTokens,
            sections,
            messages: ctx.formated.map((m, index) => {
                const raw = m.content ?? ''
                const clipped = raw.length > maxContentChars
                    ? raw.slice(0, maxContentChars) + `\n… (+${raw.length - maxContentChars} chars; 드라이런에서 전체 보기)`
                    : raw
                return {
                    index,
                    role: m.role,
                    memo: m.memo,
                    name: m.name,
                    cachePoint: m.cachePoint,
                    tokens: msgTokenCounts[index] ?? 0,
                    chars: raw.length,
                    content: clipped,
                }
            }),
        })
    } catch { /* telemetry must never fail a send */ }

    ctx.generationInfo = {
        model: ctx.generationModel,
        generationId: ctx.generationId,
        inputTokens: ctx.inputTokens,
        outputTokens: outputTokens,
        maxContext: ctx.maxContextTokens,
        stageTiming: {
            stage1: ctx.stageTimings.stage1Duration,
            stage2: ctx.stageTimings.stage2Duration,
            stage3: 0,
            stage4: 0
        }
    }

    // Continue writes into the previous reply: stamp it with THIS
    // generation's id up front so recovery attributes a mid-continue death to
    // the continued message (fill/skip) instead of inserting a duplicate.
    if(!ctx.ownTarget()){
        if (ctx.realChatId) clearPendingSend(ctx.realChatId)
        return false
    }
    if(ctx.arg.continue && !ctx.arg.preview && !ctx.arg.previewPrompt){
        const contMsgs =ctx.target().chat.message
        if(contMsgs.length > 0){
            contMsgs[contMsgs.length - 1].generationInfo = ctx.generationInfo
        }
    }
}
