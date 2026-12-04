// runTrigger effects: System prompt, stop/send flags, display and request state.
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { TRIGGER_EXIT } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";
import { ReloadGUIPointer } from "../../stores.svelte";
import { get } from "svelte/store";
import type { OpenAIChat } from "../index.svelte";

// case 'systemprompt'
export function effectSystemprompt(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'systemprompt'>) {
    const effectValue = risuChatParser(effect.value,{chara:run.char})
    run.additonalSysPrompt[effect.location] += effectValue + "\n\n"
    return
}

// case 'stop', 'v2StopPromptSending'
export function effectStop(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'stop' | 'v2StopPromptSending'>) {
    run.stopSending = true
    return
}

// case 'sendAIprompt'
export function effectSendAIprompt(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'sendAIprompt'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }
    run.sendAIprompt = true
    return
}

// case 'v2SystemPrompt'
export function effectV2SystemPrompt(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SystemPrompt'>) {
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    run.additonalSysPrompt[effect.location] += value + "\n\n"
    return
}

// case 'v2SendAIprompt'
export function effectV2SendAIprompt(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SendAIprompt'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }
    run.sendAIprompt = true
    return
}

// case 'v2GetDisplayState'
export function effectV2GetDisplayState(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetDisplayState'>) {
    if(!run.arg.displayMode){
        return TRIGGER_EXIT
    }
    
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.arg.displayData ?? 'null')
    return
}

// case 'v2SetDisplayState'
export function effectV2SetDisplayState(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetDisplayState'>) {
    if(!run.arg.displayMode){
        return TRIGGER_EXIT
    }
    run.arg.displayData = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    return
}

// case 'v2UpdateGUI'
export function effectV2UpdateGUI(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2UpdateGUI'>) {
    ReloadGUIPointer.set(get(ReloadGUIPointer) + 1)
    return
}

// case 'v2GetRequestState'
export function effectV2GetRequestState(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetRequestState'>) {
    if(!run.arg.displayMode){
        return TRIGGER_EXIT
    }
    const json = JSON.parse(run.arg.displayData) as OpenAIChat[]
    const index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    const content = json?.[index]?.content ?? 'null'
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), content)
    return
}

// case 'v2SetRequestState'
export function effectV2SetRequestState(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetRequestState'>) {
    if(!run.arg.displayMode){
        return TRIGGER_EXIT
    }
    const json = JSON.parse(run.arg.displayData) as OpenAIChat[]
    const index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    json[index].content = value
    run.arg.displayData = JSON.stringify(json)
    return
}

// case 'v2GetRequestStateRole'
export function effectV2GetRequestStateRole(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetRequestStateRole'>) {
    if(!run.arg.displayMode){
        return TRIGGER_EXIT
    }
    const json = JSON.parse(run.arg.displayData) as OpenAIChat[]
    const index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    const content = json?.[index]?.role ?? 'null'
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), content)
    return
}

// case 'v2SetRequestStateRole'
export function effectV2SetRequestStateRole(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetRequestStateRole'>) {
    if(!run.arg.displayMode){
        return TRIGGER_EXIT
    }
    const json = JSON.parse(run.arg.displayData) as OpenAIChat[]
    const index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    if(value === 'user' || value === 'assistant' || value === 'system'){
        json[index].role = value
    }
    run.arg.displayData = JSON.stringify(json)
    return
}

// case 'v2GetRequestStateLength'
export function effectV2GetRequestStateLength(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetRequestStateLength'>) {
    if(!run.arg.displayMode){
        return TRIGGER_EXIT
    }
    const json = JSON.parse(run.arg.displayData) as OpenAIChat[]
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), json.length.toString())
    return
}
