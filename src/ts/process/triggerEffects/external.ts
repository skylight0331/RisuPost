// runTrigger effects: Effects that reach outside: commands, alerts, LLM, similarity, image, Lua, tokenizer.
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { TRIGGER_EXIT } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";
import { processMultiCommand } from "../command";
import { alertNormal, alertError, alertInput, alertSelect } from "../../alert";
import type { OpenAIChat } from "../index.svelte";
import { parseChatML } from "../../parser/chatML";
import { requestChatData } from "../request/request";
import { HypaProcesser } from "../memory/hypamemory";
import { generateAIImage } from "../stableDiff";
import { writeInlayImage } from "../files/inlays";
import { runScripted } from "../scriptings";
import { collectStreamingText } from "../request/shared";
import { tokenize } from "../../tokenizer";

// case 'command'
export async function effectCommand(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'command'>) {
    const effectValue = risuChatParser(effect.value,{chara:run.char})
    await processMultiCommand(effectValue, run.arg.owner)
    return
}

// low level access only
// case 'showAlert'
export async function effectShowAlert(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'showAlert'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }

    if(run.arg.displayMode){
        return TRIGGER_EXIT
    }

    const effectValue = risuChatParser(effect.value,{chara:run.char})
    const inputVar = risuChatParser(effect.inputVar,{chara:run.char})

    switch(effect.alertType){
        case 'normal':{
            alertNormal(effectValue)
            break
        }
        case 'error':{
            alertError(effectValue)
            break
        }
        case 'input':{
            const val = await alertInput(effectValue)
            run.setVar(inputVar, val)
            break;
        }
        case 'select':{
            const val = await alertSelect(effectValue.split('§'))
            run.setVar(inputVar, val)
        }
    }
    return
}

// case 'runLLM'
export async function effectRunLLM(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'runLLM'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }
    const effectValue = risuChatParser(effect.value,{chara:run.char})
    const varName = effect.inputVar
    let promptbody:OpenAIChat[] = parseChatML(effectValue)
    if(!promptbody){
        promptbody = [{role:'user', content:effectValue}]
    }
    const result = await requestChatData({
        formated: promptbody,
        bias: {},
        useStreaming: false,
        noMultiGen: true,
        moduleId: ctx.trigger.moduleId,
        // 0.9.0 R3: the send's hold: no request after its force release.
        laneHold: run.arg.owner,
    }, 'model')

    if(result.type === 'fail' || result.type === 'streaming' || result.type === 'multiline'){
        run.setVar(varName, 'Error: ' + result.result)
    }
    else{
        run.setVar(varName, result.result)
    }

    return
}

// case 'checkSimilarity'
export async function effectCheckSimilarity(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'checkSimilarity'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }

    const processer = new HypaProcesser()
    const effectValue = risuChatParser(effect.value,{chara:run.char})
    const source = risuChatParser(effect.source,{chara:run.char})
    await processer.addText(effectValue.split('§'))
    const val = await processer.similaritySearch(source)
    run.setVar(effect.inputVar, val.join('§'))
    return
}

// case 'runImgGen'
export async function effectRunImgGen(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'runImgGen'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }

    const effectValue = risuChatParser(effect.value,{chara:run.char})
    const negValue = risuChatParser(effect.negValue,{chara:run.char})
    const gen = await generateAIImage(effectValue, run.char, negValue, 'inlay')
    if(!gen){
        run.setVar(effect.inputVar, 'Error: Image generation failed')
        return
    }
    const imgHTML = new Image()
    imgHTML.src = gen
    const inlay = await writeInlayImage(imgHTML)
    const res = `{{inlay::${inlay}}}`
    run.setVar(effect.inputVar, res)
    return
}

// case 'triggerlua'
export async function effectTriggerlua(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'triggerlua'>) {
    const triggerCodeResult = await runScripted(effect.code,{
        owner: run.arg.owner,
        lowLevelAccess: ctx.trigger.lowLevelAccess,
        mode: run.mode === 'manual' ? run.arg.manualName : run.mode,
        setVar: run.setVar,
        getVar: run.getVar,
        char: run.char,
        chat: run.chat,
        moduleId: ctx.trigger.moduleId,
    })

    if(triggerCodeResult.stopSending){
        run.stopSending = true
    }
    run.chat = triggerCodeResult.chat
    return
}

// case 'v2Command'
export async function effectV2Command(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Command'>) {
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    await processMultiCommand(value, run.arg.owner)
    return
}

// case 'v2ImgGen'
export async function effectV2ImgGen(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ImgGen'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    let negValue = effect.negValueType === 'value' ? risuChatParser(effect.negValue,{chara:run.char}) : run.getVar(risuChatParser(effect.negValue,{chara:run.char}))
    let gen = await generateAIImage(value, run.char, negValue, 'inlay')
    if(!gen){
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), 'null')
        return
    }
    let imgHTML = new Image()
    imgHTML.src = gen
    let inlay = await writeInlayImage(imgHTML)
    let res = `{{inlay::${inlay}}}`
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), res)
    return
}

// case 'v2CheckSimilarity'
export async function effectV2CheckSimilarity(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2CheckSimilarity'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }
    let source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    let processer = new HypaProcesser()
    await processer.addText(value.split('§'))
    let val = await processer.similaritySearch(source)
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), val.join('§'))
    return
}

// case 'v2RunLLM'
export async function effectV2RunLLM(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2RunLLM'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    let promptbody = parseChatML(value)
    if(!promptbody){
        promptbody = [{role:'user', content:value}]
    }
    let result = await requestChatData({
        formated: promptbody,
        bias: {},
        useStreaming: effect.streaming ?? false,
        noMultiGen: true,
        moduleId: ctx.trigger.moduleId,
        laneHold: run.arg.owner,
    }, effect.model)

    if(result.type === 'fail' || result.type === 'multiline'){
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), 'null')
    }
    else if(result.type === 'streaming'){
        const text = await collectStreamingText(result.result)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), text)
    }
    else{
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), result.result)
    }
    return
}

// case 'v2ShowAlert'
export function effectV2ShowAlert(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ShowAlert'>) {
    if(run.arg.displayMode){
        return TRIGGER_EXIT
    }
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    alertNormal(value)
    return
}

// case 'v2GetAlertInput'
export async function effectV2GetAlertInput(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetAlertInput'>) {
    if(run.arg.displayMode){
        return TRIGGER_EXIT
    }
    let value = await alertInput(
        effect.displayType === 'value' ? risuChatParser(effect.display,{chara:run.char}) : run.getVar(risuChatParser(effect.display,{chara:run.char}))
    )
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), value)
    return
}

// case 'v2GetAlertSelect'
export async function effectV2GetAlertSelect(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetAlertSelect'>) {
    if(run.arg.displayMode){
        return TRIGGER_EXIT
    }
    const display = effect.displayType === 'value' ? risuChatParser(effect.display,{chara:run.char}) : run.getVar(risuChatParser(effect.display,{chara:run.char}))
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    const options = value.split('|')
    let result = await alertSelect(options, display)
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), result)
    return
}

// case 'v2Tokenize'
export async function effectV2Tokenize(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Tokenize'>) {
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), (await tokenize(value)).toString())
    return
}
