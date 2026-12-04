// runTrigger effects: Chat messages.
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";
import { ReloadChatPointer } from "../../stores.svelte";

// case 'impersonate'
export function effectImpersonate(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'impersonate'>) {
    const effectValue = risuChatParser(effect.value,{chara:run.char})
    if(effect.role === 'user'){
        run.chat.message.push({role: 'user', data: effectValue})
    }
    else if(effect.role === 'char'){
        run.chat.message.push({role: 'char', data: effectValue})
    }
    return
}

// case 'cutchat'
export function effectCutchat(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'cutchat'>) {
    const start = Number(risuChatParser(effect.start,{chara:run.char}))
    const end = Number(risuChatParser(effect.end,{chara:run.char}))
    run.chat.message = run.chat.message.slice(start,end)
    return
}

// case 'modifychat'
export function effectModifychat(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'modifychat'>) {
    const index = Number(risuChatParser(effect.index,{chara:run.char}))
    const value = risuChatParser(effect.value,{chara:run.char})
    if(run.chat.message[index]){
        run.chat.message[index].data = value
    }
    return
}

// case 'v2CutChat'
export function effectV2CutChat(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2CutChat'>) {
    let start = effect.startType === 'value' ? Number(risuChatParser(effect.start,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.start,{chara:run.char})))
    let end = effect.endType === 'value' ? Number(risuChatParser(effect.end,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.end,{chara:run.char})))
    if(isNaN(start)){
        start = 0
    }
    if(isNaN(end)){
        end = run.chat.message.length
    }
    
    run.chat.message = run.chat.message.slice(start,end)
    return
}

// case 'v2ModifyChat'
export function effectV2ModifyChat(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ModifyChat'>) {
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    if(run.chat.message[index]){
        run.chat.message[index].data = value
    }
    return
}

// case 'v2Impersonate'
export function effectV2Impersonate(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Impersonate'>) {
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    if(effect.role === 'user'){
        run.chat.message.push({role: 'user', data: value})
    }
    else if(effect.role === 'char'){
        run.chat.message.push({role: 'char', data: value})
    }
    return
}

// case 'v2GetLastMessage'
export function effectV2GetLastMessage(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLastMessage'>) {
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.chat.message[run.chat.message.length - 1]?.data ?? 'null')
    return
}

// case 'v2GetMessageAtIndex'
export function effectV2GetMessageAtIndex(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetMessageAtIndex'>) {
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.chat.message[index]?.data ?? 'null')
    return
}

// case 'v2GetMessageCount'
export function effectV2GetMessageCount(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetMessageCount'>) {
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.chat.message.length.toString())
    return
}

// case 'v2GetLastUserMessage'
export function effectV2GetLastUserMessage(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLastUserMessage'>) {
    let lastUserMessage = run.chat.message.slice().reverse().find((v) => v.role === 'user')
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), lastUserMessage?.data ?? 'null')
    return
}

// case 'v2GetLastCharMessage'
export function effectV2GetLastCharMessage(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLastCharMessage'>) {
    let lastCharMessage = run.chat.message.slice().reverse().find((v) => v.role === 'char')
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), lastCharMessage?.data ?? 'null')
    return
}

// case 'v2GetFirstMessage'
export function effectV2GetFirstMessage(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetFirstMessage'>) {
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.chat.fmIndex === -1 ? run.char.firstMessage : run.char.alternateGreetings[run.chat.fmIndex])
    return
}

// case 'v2UpdateChatAt'
export function effectV2UpdateChatAt(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2UpdateChatAt'>) {
    ReloadChatPointer.update((v) => {
        v[effect.index] = (v[effect.index] ?? 0) + 1
        return v
    })
    return
}

// case 'v2QuickSearchChat'
export function effectV2QuickSearchChat(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2QuickSearchChat'>) {
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    const depth = effect.depthType === 'value' ? Number(risuChatParser(effect.depth,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.depth,{chara:run.char})))
    const condition = effect.condition

    if(isNaN(depth)){
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '0')
        return
    }
    let pass = false
    let da =  run.chat.message.slice(0-depth).map((v)=>v.data).join(' ')
    if(condition === 'strict'){
        pass = da.split(' ').includes(value)
    }
    else if(condition === 'loose'){
        pass = da.toLowerCase().includes(value.toLowerCase())
    }
    else if(condition === 'regex'){
        pass = new RegExp(value).test(da)
    }
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), pass ? '1' : '0')
    return
}
