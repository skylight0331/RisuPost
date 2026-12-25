// 0.9.0 R3: sendChatPinned's stages — Prompt parts: main / description / persona, lorebook, the prompt template's token count, the chat messages.
// Moved from src/ts/process/index.svelte.ts (sendChatPinned) without other
// changes: the locals the stages share are ctx.<name> (send/context.ts), a
// stage returns undefined to go on or the value the send returns.
import { getResolvedMemoryPreset } from '../memory/memoryPresets'
import { recallMode } from '../memory/recallProfiles'
import { historyOrigins } from '../memory/historyOrigins'
import { yieldTask } from '../../gui/yieldTask'
import { setGenerationStage, endGeneration } from "../generationState";
import type { OpenAIChat, MultiModal } from "../index.svelte";
import { DBState } from "../../stores.svelte";
import { risuChatParser, processScript, processScriptFull } from "../scripts";
import { getAuthorNoteDefaultText, getPersonaPrompt, prebuiltAssetCommand, getUserName } from "../../util";
import { additionalInformations } from "../embedding/addinfo";
import { loadLoreBookV3Prompt } from "../lorebook.svelte";
import { parseChatML } from "../../parser/chatML";
import { replaceThoughtBlocks } from "../../parser/thoughts";
import { systemizeChat } from "./helpers.svelte";
import { exampleMessage } from "../exampleMessages";
import { type Chat, type Message, normalizeChat } from "../../storage/database.svelte";
import { runTrigger } from "../triggers";
import { clearPendingSend } from "../request/pendingSends";
import { v4 } from "uuid";
import { getModelInfo, LLMFlags } from "../../model/modellist";
import { getInlayAsset } from "../files/inlays";
import { runImageEmbedding } from "../transformers";
import { getModuleAssets, getModules } from "../modules";
import { readImage, resolvePrioritizedAssetManifestNames } from "../../globalApi.svelte";
import type { SendContext } from "./context";
import { beginPromptTrace } from "../../debug/promptInspector.svelte";

export async function sendBasePrompts(ctx: SendContext): Promise<void> {
    setGenerationStage(ctx.genKey, 1)
    ctx.stageTimings.stage1Start = Date.now()
    beginPromptTrace({
        chaId: ctx.currentChar?.chaId,
        chatId: ctx.realChatId,
        charName: ctx.currentChar?.name,
        isDryRun: !!ctx.arg.preview || !!ctx.arg.previewPrompt,
    })
    ctx.unformated = {
        'main':([] as OpenAIChat[]),
        'jailbreak':([] as OpenAIChat[]),
        'chats':([] as OpenAIChat[]),
        'lorebook':([] as OpenAIChat[]),
        'globalNote':([] as OpenAIChat[]),
        'authorNote':([] as OpenAIChat[]),
        'lastChat':([] as OpenAIChat[]),
        'description':([] as OpenAIChat[]),
        'postEverything':([] as OpenAIChat[]),
        'personaPrompt':([] as OpenAIChat[])
    }

    ctx.promptTemplate = safeStructuredClone(DBState.db.promptTemplate)
    ctx.usingPromptTemplate = !!ctx.promptTemplate
    if(ctx.promptTemplate){
        let hasPostEverything = false
        for(const card of ctx.promptTemplate){
            if(card.type === 'postEverything'){
                hasPostEverything = true
                break
            }
        }

        if(!hasPostEverything){
            ctx.promptTemplate.push({
                type: 'postEverything'
            })
        }
    }
    if(ctx.currentChar.utilityBot && (!(ctx.usingPromptTemplate && DBState.db.promptSettings.utilOverride))){
        ctx.promptTemplate = [
            {
              "type": "plain",
              "text": "",
              "role": "system",
              "type2": "main"
            },
            {
              "type": "description",
            },
            {
              "type": "lorebook",
            },
            {
              "type": "chat",
              "rangeStart": 0,
              "rangeEnd": "end"
            },
            {
              "type": "plain",
              "text": "",
              "role": "system",
              "type2": "globalNote"
            },
            {
                'type': "postEverything"
            }
        ]
    }

    if((!ctx.currentChar.utilityBot) && (!ctx.promptTemplate)){
        const mainp = ctx.currentChar.systemPrompt?.replaceAll('{{original}}', DBState.db.mainPrompt) || DBState.db.mainPrompt


        function formatPrompt(data:string){
            if(!data.startsWith('@@')){
                data = "@@system\n" + data
            }
            const parts = data.split(/@@@?(user|assistant|system)\n/);
  
            // Initialize empty array for the chat objects
            const chatObjects: OpenAIChat[] = [];
            
            // Loop through the parts array two elements at a time
            for (let i = 1; i < parts.length; i += 2) {
              const role = parts[i] as 'user' | 'assistant' | 'system';
              const content = parts[i + 1]?.trim() || '';
              chatObjects.push({ role, content });
            }

            return chatObjects;
        }

        ctx.unformated.main.push(...formatPrompt(risuChatParser(mainp + ((DBState.db.additionalPrompt === '' || (!DBState.db.promptPreprocess)) ? '' : `\n${DBState.db.additionalPrompt}`), {chara: ctx.currentChar})))
    
        if(DBState.db.jailbreakToggle){
            ctx.unformated.jailbreak.push(...formatPrompt(risuChatParser(DBState.db.jailbreak, {chara: ctx.currentChar})))
        }
    
        ctx.unformated.globalNote.push(...formatPrompt(risuChatParser(ctx.currentChar.replaceGlobalNote?.replaceAll('{{original}}', DBState.db.globalNote) || DBState.db.globalNote, {chara:ctx.currentChar})))
    }

    ctx.baseDescriptionPrompt = null
    ctx.beforeDescriptionPrompts = []
    ctx.afterDescriptionPrompts = []

    if(ctx.currentChat.note){
        ctx.unformated.authorNote.push({
            role: 'system',
            content: risuChatParser(ctx.currentChat.note, {chara: ctx.currentChar})
        })
    }
    else if(getAuthorNoteDefaultText() !== ''){
        ctx.unformated.authorNote.push({
            role: 'system',
            content: risuChatParser(getAuthorNoteDefaultText(), {chara: ctx.currentChar})
        })
    }

    if(DBState.db.chainOfThought && (!(ctx.usingPromptTemplate && DBState.db.promptSettings.customChainOfThought))){
        ctx.unformated.postEverything.push({
            role: 'system',
            content: `<instruction> - before respond everything, Think step by step as a ai assistant how would you respond inside <Thoughts> xml tag. this must be less than 5 paragraphs.</instruction>`
        })
    }

    {
        let description = risuChatParser((DBState.db.promptPreprocess ? DBState.db.descriptionPrefix: '') + ctx.currentChar.desc, {chara: ctx.currentChar})

        const additionalInfo = await ctx.owned(additionalInformations(ctx.currentChar, ctx.currentChat))

        if(additionalInfo){
            description += '\n\n' + risuChatParser(additionalInfo, {chara:ctx.currentChar})
        }

        if(ctx.currentChar.personality){
            description += risuChatParser("\n\nDescription of {{char}}: " + ctx.currentChar.personality, {chara: ctx.currentChar})
        }

        if(ctx.currentChar.scenario){
            description += risuChatParser("\n\nCircumstances and context of the dialogue: " + ctx.currentChar.scenario, {chara: ctx.currentChar})
        }

        ctx.baseDescriptionPrompt = {
            role: 'system',
            content: description
        }
        ctx.unformated.description.push(ctx.baseDescriptionPrompt)

    }
}

export async function sendLorebook(ctx: SendContext): Promise<void> {
    ctx.lorepmt = await ctx.owned(loadLoreBookV3Prompt())

    const positionRegex = /{{position::(.+?)}}/g
    const replaceposition = (text:string):{text:string, replaced:boolean} => {
        let replaced = false
        const result = text.replace(positionRegex, (match, p1) => {
            replaced = true
            const posMatch = 'pt_' + p1
            const matchingPrompts: string[] = []
            for (const v of ctx.lorepmt.actives) {
                if (v.pos === posMatch) {
                    matchingPrompts.push(v.prompt)
                }
            }
            return matchingPrompts.join('\n')
        })
        return {text: result, replaced}
    }

    // maxDepth controls how many levels of nesting are resolved. Currently set to 5, adjust if needed.
    ctx.resolvePosition = (text:string, maxDepth:number = 5) => {
        let result = text
        for(let i=0; i<maxDepth;i++) {
            const r = replaceposition(result)
            result = r.text
            if(!r.replaced) break
        }
        result = result.replace(positionRegex, '')
        return result
    }

    const normalActives = ctx.lorepmt.actives.filter(v => {
        return v.pos === '' && v.inject === null
    })
    console.log(normalActives)

    for(const lorebook of normalActives){
        ctx.unformated.lorebook.push({
            role: lorebook.role,
            content: risuChatParser(ctx.resolvePosition(lorebook.prompt), {chara: ctx.currentChar})
        })
    }

    const descActives = ctx.lorepmt.actives.filter(v => {
        return v.pos === 'after_desc' || v.pos === 'before_desc' || v.pos === 'personality' || v.pos === 'scenario'
    })

    for(const lorebook of descActives){
        const c = {
            role: lorebook.role,
            content: risuChatParser(ctx.resolvePosition(lorebook.prompt), {chara: ctx.currentChar})
        }
        if(lorebook.pos === 'before_desc'){
            ctx.beforeDescriptionPrompts.unshift(c)
            ctx.unformated.description.unshift(c)
        }
        else{
            ctx.afterDescriptionPrompts.push(c)
            ctx.unformated.description.push(c)
        }
    }

    const personaPromptText = getPersonaPrompt()
    if(personaPromptText){
        ctx.unformated.personaPrompt.push({
            role: 'system',
            content: risuChatParser(personaPromptText, {chara: ctx.currentChar})
        })
    }
    
    if(ctx.currentChar.inlayViewScreen){
        if(ctx.currentChar.viewScreen === 'emotion'){
            ctx.unformated.postEverything.push({
                role: 'system',
                content: ctx.currentChar.newGenData.emotionInstructions.replaceAll('{{slot}}', ctx.currentChar.emotionImages.map((v) => v[0]).join(', '))
            })
        }
        if(ctx.currentChar.viewScreen === 'imggen'){
            ctx.unformated.postEverything.push({
                role: 'system',
                content: ctx.currentChar.newGenData.instructions
            })
        }
    }

    const postEverythingLorebooks = ctx.lorepmt.actives.filter(v => {
        return v.pos === 'depth' && v.depth === 0 && v.role !== 'assistant'
    })
    for(const lorebook of postEverythingLorebooks){
        ctx.unformated.postEverything.push({
            role: lorebook.role,
            content: risuChatParser(ctx.resolvePosition(lorebook.prompt), {chara: ctx.currentChar})
        })
    }

    //Since assistant needs to be prefill, we need to add assistant lorebooks after user/system lorebooks
    const postEverythingAssistantLorebooks = ctx.lorepmt.actives.filter(v => {
        return v.pos === 'depth' && v.depth === 0 && v.role === 'assistant'
    })

    ctx.injectionLorebooks = ctx.lorepmt.actives.filter(v => {
        return v.inject && !v.inject.lore
    })

    ctx.injectionLorePosSet = new Set<string>()
    for(const lorebook of ctx.injectionLorebooks){
        ctx.injectionLorePosSet.add(lorebook.inject.location)
    }
    
    for(const lorebook of postEverythingAssistantLorebooks){
        ctx.unformated.postEverything.push({
            role: lorebook.role,
            content: risuChatParser(ctx.resolvePosition(lorebook.prompt), {chara: ctx.currentChar})
        })
    }
}

export async function sendTokenizeTemplate(ctx: SendContext): Promise<void> {
    //await tokenize currernt
    ctx.currentTokens = ctx.maxResponseTokens
    ctx.supaMemoryCardUsed = false
    
    //for unexpected error
    ctx.currentTokens += 50
    
    ctx.positionParser = (text:string, loc:string) => {
        console.log(ctx.injectionLorePosSet)
        if(ctx.injectionLorePosSet.has(loc)){
            const matchings = ctx.injectionLorebooks.filter(v => {
                return v.inject.location === loc
            })
            for(const lore of matchings){
                switch(lore.inject.operation){
                    case 'append':{
                        text += ' ' + lore.prompt
                        break
                    }
                    case 'prepend':{
                        text = lore.prompt + ' ' + text
                        break
                    }
                    case 'replace':{
                        text = text.replace(lore.inject.param, lore.prompt)
                        break
                    }
                }
            }
        }

        return ctx.resolvePosition(text)
    }

    ctx.hasCachePoint = false
    ctx.convertPromptRole = {
        "system": "system",
        "user": "user",
        "bot": "assistant",
    } as const

    ctx.applyPromptBlockRole = function applyPromptBlockRole(chats:OpenAIChat[], role?: 'user'|'bot'|'system'){
        console.log("Applying ", chats, role)
        if(!role){
            return
        }
        for(const chat of chats){
            chat.role = ctx.convertPromptRole[role]
        }
    }

    ctx.getDescriptionPrompts = function getDescriptionPrompts(role?: 'user'|'bot'|'system'){
        const pmt = [
            ...safeStructuredClone(ctx.beforeDescriptionPrompts),
            ...(ctx.baseDescriptionPrompt ? [safeStructuredClone(ctx.baseDescriptionPrompt)] : []),
            ...safeStructuredClone(ctx.afterDescriptionPrompts)
        ]
        if(ctx.baseDescriptionPrompt){
            ctx.applyPromptBlockRole([pmt[ctx.beforeDescriptionPrompts.length]], role)
        }
        return pmt
    }

    if(ctx.promptTemplate){
        const template = ctx.promptTemplate

        async function tokenizeChatArray(chats:OpenAIChat[]){
            for(const chat of chats){
                const tokens = await ctx.owned(ctx.tokenizer.tokenizeChat(chat))
                ctx.currentTokens += tokens
            }
        }

        for(const card of template){
            switch(card.type){
                case 'persona':{
                    let pmt = safeStructuredClone(ctx.unformated.personaPrompt)
                    ctx.applyPromptBlockRole(pmt, card.role2)
                    if(card.innerFormat && pmt.length > 0){
                        for(let i=0;i<pmt.length;i++){
                            pmt[i].content = risuChatParser(ctx.positionParser(card.innerFormat,card.type), {chara: ctx.currentChar}).replace('{{slot}}', pmt[i].content)
                        }
                    }

                    await ctx.owned(tokenizeChatArray(pmt))
                    break
                }
                case 'description':{
                    let pmt = ctx.getDescriptionPrompts(card.role2)
                    if(card.innerFormat && pmt.length > 0){
                        for(let i=0;i<pmt.length;i++){
                            pmt[i].content = risuChatParser(ctx.positionParser(card.innerFormat,card.type), {chara: ctx.currentChar}).replace('{{slot}}', pmt[i].content)
                        }
                    }

                    await ctx.owned(tokenizeChatArray(pmt))
                    break
                }
                case 'authornote':{
                    let pmt = safeStructuredClone(ctx.unformated.authorNote)
                    ctx.applyPromptBlockRole(pmt, card.role2)
                    if(card.innerFormat && pmt.length > 0){
                        for(let i=0;i<pmt.length;i++){
                            pmt[i].content = risuChatParser(ctx.positionParser(card.innerFormat,card.type), {chara: ctx.currentChar}).replace('{{slot}}', pmt[i].content || card.defaultText || '')
                        }
                    }

                    await ctx.owned(tokenizeChatArray(pmt))
                    break
                }
                case 'lorebook':{
                    await ctx.owned(tokenizeChatArray(ctx.unformated.lorebook))
                    break
                }
                case 'postEverything':{
                    await ctx.owned(tokenizeChatArray(ctx.unformated.postEverything))
                    if(ctx.usingPromptTemplate && DBState.db.promptSettings.postEndInnerFormat){
                        await ctx.owned(tokenizeChatArray([{
                            role: 'system',
                            content: DBState.db.promptSettings.postEndInnerFormat
                        }]))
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

                    await ctx.owned(tokenizeChatArray([prompt]))
                    break
                }
                case 'chatML':{
                    let prompts = parseChatML(card.text)
                    await ctx.owned(tokenizeChatArray(prompts))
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
                    await ctx.owned(tokenizeChatArray(chats))
                    break
                }
                case 'memory':{
                    ctx.supaMemoryCardUsed = true
                    break
                }
                case 'cache':{
                    ctx.hasCachePoint = true
                    break
                }
            }
        }
    }
    else{
        for(const key in ctx.unformated){
            const chats = ctx.unformated[key] as OpenAIChat[]
            for(const chat of chats){
                ctx.currentTokens += await ctx.owned(ctx.tokenizer.tokenizeChat(chat))
            }
        }
    }
}

export async function sendCollectMessages(ctx: SendContext): Promise<boolean | undefined> {
    const examples = exampleMessage(ctx.currentChar, getUserName())

    for(const example of examples){
        ctx.currentTokens += await ctx.owned(ctx.tokenizer.tokenizeChat(example))
    }

    ctx.chats = examples

    if(!ctx.mainModel.startsWith('novelai') && !DBState.db?.promptSettings?.trimStartNewChat){
        ctx.chats.push({
            role: 'system',
            content: '[Start a new chat]',
            memo: "NewChat"
        })
    }

    
    let msReseted = false
    const makeMs = (currentChat:Chat) => {
        let mss:Message[] = []
        const origins = ctx.historyOrigins = recallMode(getResolvedMemoryPreset(DBState.db, ctx.nowChatroom, currentChat))
            ? historyOrigins() : undefined
        const ids = origins ? new Set<string>() : undefined
        msReseted = false
        for(let i=currentChat.message.length -1;i>=0;i--){
            const d = currentChat.message[i]
            if (origins && d.chatId && d.disabled !== 'allBefore') {
                if (ids.has(d.chatId) || d.isComment) origins.ignored.add(d.chatId)
                ids.add(d.chatId)
            }
            if(d.disabled === true){
                continue
            }
            if(d.disabled === 'allBefore'){
                msReseted = true
                break
            }
            origins?.offsets.push(i)
            mss.push(d)
        }
        origins?.offsets.reverse()
        return mss.reverse()
    }

    let ms:Message[] = makeMs(ctx.currentChat)

    if(!msReseted && !ctx.currentChat.firstMessageDisabled){
        const firstMsg = ctx.currentChat.fmIndex === -1 ? ctx.nowChatroom.firstMessage : ctx.nowChatroom.alternateGreetings[ctx.currentChat.fmIndex]

        const chat:OpenAIChat = {
            role: 'assistant',
            content: await ctx.owned(processScript(ctx.nowChatroom,
                risuChatParser(firstMsg, {chara: ctx.currentChar}),
            'editprocess', {}, ctx.hold))
        }

        if(ctx.usingPromptTemplate && DBState.db.promptSettings.sendName){
            chat.content = `${ctx.currentChar.name}: ${chat.content}`
            chat.attr = ['nameAdded']
        }
        ctx.chats.push(chat)
        ctx.currentTokens += await ctx.owned(ctx.tokenizer.tokenizeChat(chat))
    }
    


    ctx.triggerResult = await ctx.owned(runTrigger(ctx.currentChar, 'start', {chat: ctx.currentChat, owner: ctx.hold}))
    if(ctx.triggerResult){
        // By id, not through "the current chat" (see stillOwned).
        if(!ctx.stillOwned() || !ctx.ownTarget()){
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return false
        }
        ctx.currentChat = ctx.triggerResult.chat
        ctx.target().chat = normalizeChat(ctx.currentChat)
        ms = makeMs(ctx.currentChat)
        ctx.currentTokens += ctx.triggerResult.tokens
        if(ctx.triggerResult.stopSending){
            endGeneration(ctx.genKey, { generationId: ctx.generationId })
            if (ctx.realChatId) clearPendingSend(ctx.realChatId)
            return false
        }
    }

    let index = 0
    ctx.historyCosts = []
    const modelinfo = getModelInfo(ctx.mainModel)
    let yieldAt = performance.now() + 9
    for(const msg of ms){
        // Promise continuations alone starve scrolling, paint and Stop on
        // large histories. Keep the lane check on both sides of a real yield.
        if (index % 16 === 0 && performance.now() >= yieldAt) {
            await ctx.owned(yieldTask())
            yieldAt = performance.now() + 9
        }
        if (ctx.historyOrigins) {
            ctx.historyOrigins.data.push(msg.data)
            ctx.historyOrigins.roles.push(msg.role)
        }
        // risuChatParser here runs right after the previous message's await,
        // which owned() checked; this send holds the lock.
        let formatedChat = (await ctx.owned(processScriptFull(ctx.nowChatroom,risuChatParser(msg.data, {chara: ctx.currentChar, role: msg.role}), 'editprocess', index, {
            chatRole: msg.role,
        }, ctx.hold))).data
        if(!msg.chatId){
            msg.chatId = v4()
        }
        let inlays:string[] = []
        if(msg.role === 'char'){
            formatedChat = formatedChat.replace(/{{(inlay|inlayed|inlayeddata)::(.+?)}}/g, (
                match: string,
                p1: string,
                p2: string
            ) => {
                if(p2 && p1 === 'inlayeddata'){
                    inlays.push(p2)
                }
                return ''
            })
        }
        else{
            const inlayMatch = formatedChat.match(/{{(inlay|inlayed|inlayeddata)::(.+?)}}/g)
            if(inlayMatch){
                for(const inlay of inlayMatch){
                    inlays.push(inlay)
                }
            }
        }

        let multimodal:MultiModal[] = []
        if(inlays.length > 0){
            for(const inlay of inlays){
                const inlayName = inlay.replace('{{inlayed::', '').replace('{{inlay::', '').replace('}}', '').replace('{{inlayeddata::', '')
                const inlayData = await ctx.owned(getInlayAsset(inlayName))
                if(inlayData?.type === 'image'){
                    if(modelinfo.flags.includes(LLMFlags.hasImageInput) || ctx.presetVisionCapable){
                        multimodal.push({
                            type: 'image',
                            base64: inlayData.data,
                            width: inlayData.width,
                            height: inlayData.height
                        })
                    }
                    else{
                        const captionResult = await ctx.owned(runImageEmbedding(inlayData.data))
                        formatedChat += `[${captionResult[0].generated_text}]`
                    }
                }
                if(inlayData?.type === 'video' || inlayData?.type === 'audio'){
                    if(multimodal.length === 0){
                        multimodal.push({
                            type: inlayData.type,
                            base64: inlayData.data
                        })
                    }
                }
                if(inlayData?.type === 'signature'){
                    multimodal.push({
                        type: 'signature',
                        base64: inlayData.data
                    })
                }
                formatedChat = formatedChat.replace(inlay, '')
            }
        }

        let attr:string[] = []
        let role:'user'|'assistant'|'system' = msg.role === 'user' ? 'user' : 'assistant'

        if(ctx.usingPromptTemplate && DBState.db.promptSettings.sendName){
            const form = DBState.db.groupTemplate || `<{{char}}\'s Message>\n{{slot}}\n</{{char}}\'s Message>`
            formatedChat = risuChatParser(form, {chara: ctx.currentChar.name}).replace('{{slot}}', formatedChat)
        }
        let thoughts:string[] = []
        const maxThoughtDepth = DBState.db.promptSettings?.maxThoughtTagDepth ?? -1
        formatedChat = replaceThoughtBlocks(formatedChat, (p1) => {
            if(p1 && (maxThoughtDepth === -1 || (maxThoughtDepth - ms.length) <= index)){
                thoughts.push(p1)
            }
            return ''
        }, { stripTrailingNewlines: true })

        const assetPromises:Promise<void>[] = []
        formatedChat = formatedChat.replace(/\{\{asset_?prompt::(.+?)\}\}/gmsiu, (match, p1) => {
            const moduleAssets = getModuleAssets()
            const assets = (ctx.currentChar.additionalAssets ?? []).concat(moduleAssets)
            const asset = assets.find(v => {
                return v[0] === p1
            })
            // The awaits inside these only fill this message's local
            // multimodal list; the send resumes at owned(Promise.all) below.
            if(asset){
                assetPromises.push((async () => {
                    const assetDataBuf = await readImage(asset[1])
                    multimodal.push({
                        type: "image",
                        base64: `data:image/png;base64,${Buffer.from(assetDataBuf).toString('base64')}`
                    })
                })())
            }
            else {
                const moduleManifests = getModules()
                    .map((module) => module?.assetManifest)
                    .filter((manifest) => !!manifest)
                if (moduleManifests.length > 0 || ctx.currentChar.additionalAssetManifest || p1 === 'icon') {
                    assetPromises.push((async () => {
                        // The legacy array path above matches asset_prompt names
                        // exactly; keep the manifest path at the same strictness.
                        const resolved = await resolvePrioritizedAssetManifestNames(
                            ctx.currentChar.additionalAssetManifest,
                            moduleManifests,
                            [p1],
                            { fuzzy: false },
                        )
                        const path = resolved[p1.toLocaleLowerCase()]?.path
                        const source = path || (p1 === 'icon' ? ctx.currentChar.image ?? '' : '')
                        if (!source) return
                        const assetDataBuf = await readImage(source)
                        multimodal.push({
                            type: "image",
                            base64: `data:image/png;base64,${Buffer.from(assetDataBuf).toString('base64')}`
                        })
                    })())
                }
            }
            return ''          
        })
        if (assetPromises.length) await ctx.owned(Promise.all(assetPromises))

        const chat:OpenAIChat = {
            role: role,
            content: formatedChat,
            memo: msg.chatId,
            attr: attr,
            multimodals: multimodal,
            thoughts: thoughts
        }
        if(chat.multimodals.length === 0){
            delete chat.multimodals
        }
        ctx.chats.push(chat)
        const cost = await ctx.owned(ctx.tokenizer.tokenizeChat(chat))
        ctx.historyCosts.push(cost)
        ctx.currentTokens += cost
        index++
    }


    ctx.depthPrompts = ctx.lorepmt.actives.filter(v => {
        return (v.pos === 'depth' && v.depth > 0) || v.pos === 'reverse_depth'
    })

    for(const depthPrompt of ctx.depthPrompts){
        const chat:OpenAIChat = {
            role: depthPrompt.role,
            content: risuChatParser(ctx.resolvePosition(depthPrompt.prompt), {chara: ctx.currentChar})
        }
        ctx.currentTokens += await ctx.owned(ctx.tokenizer.tokenizeChat(chat))
    }
}
