// runTrigger effects: Control flow: run another trigger, if/else, loops, stop, log, wait, comment.
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";
import { runTrigger } from "../triggers";
import type { triggerEffectV2 } from "../triggers";
import { sleep } from "../../util";

// case 'runtrigger'
export async function effectRuntrigger(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'runtrigger'>) {
    if(run.arg.recursiveCount < 10 || ctx.trigger.lowLevelAccess){
        run.arg.recursiveCount++
        const r = await runTrigger(run.char,'manual',{
            chat: run.chat,
            recursiveCount: run.arg.recursiveCount,
            additonalSysPrompt: run.additonalSysPrompt,
            stopSending: run.stopSending,
            manualName: effect.value,
            owner: run.arg.owner,
        })
        if(r){
            run.additonalSysPrompt = r.additonalSysPrompt
            run.chat = r.chat
            run.stopSending = r.stopSending
        }
    }
    return
}

//V2 triggers
// case 'v2Header'
export function effectV2Header(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Header'>) {
    //Header for V2 triggers to identify the start of a new trigger
    return
}

// case 'v2If', 'v2IfAdvanced'
export function effectV2If(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2If' | 'v2IfAdvanced'>) {
    const sourceValue = (effect.type === 'v2If' || effect.sourceType === 'var') ? run.getVar(risuChatParser(effect.source,{chara:run.char})) : risuChatParser(effect.source,{chara:run.char})
    const targetValue = effect.targetType === 'value' ? risuChatParser(effect.target,{chara:run.char}) : run.getVar(risuChatParser(effect.target,{chara:run.char}))
    let pass = false
    switch(effect.condition){
        case '=':{                            
            if(!isNaN(Number(sourceValue)) && !isNaN(Number(targetValue))){ //to check like 1.0 = 1
                pass = Number(sourceValue) === Number(targetValue)
            }
            else{
                pass = sourceValue === targetValue
            }
            break
        }
        case '!=':{
            if(!isNaN(Number(sourceValue)) && !isNaN(Number(targetValue))){ //to check like 1.0 = 1
                pass = Number(sourceValue) !== Number(targetValue)
            }
            else{
                pass = sourceValue !== targetValue
            }
            break
        }
        case '>':{
            pass = Number(sourceValue) > Number(targetValue)
            break
        }
        case '<':{
            pass = Number(sourceValue) < Number(targetValue)
            break
        }
        case '>=':{
            pass = Number(sourceValue) >= Number(targetValue)
            break
        }
        case '<=':{
            pass = Number(sourceValue) <= Number(targetValue)
            break
        }
        case '∈':{
            try {
                pass = JSON.parse(targetValue).includes(sourceValue)
            } catch (error) {
                pass = false
            }
            break
        }
        case '∋':{
            try {
                pass = JSON.parse(sourceValue).includes(targetValue)
            } catch (error) {
                pass = false
            }
            break
        }
        case '∉':{
            try {
                pass = !JSON.parse(targetValue).includes(sourceValue)
            } catch (error) {
                pass = true
            }
            break
        }
        case '∌':{
            try {
                pass = !JSON.parse(sourceValue).includes(targetValue)
            } catch (error) {
                pass = true
            }
            break
        }
        case '≒':{
            const num1 = Number(sourceValue)
            const num2 = Number(targetValue)
            if(Number.isNaN(num1) || Number.isNaN(num2)){
                pass = sourceValue.toLocaleLowerCase().replace(/ /g,'') === targetValue.toLocaleLowerCase().replace(/ /g,'')
            }
            else{
                pass = Math.abs(num1 - num2) < 0.0001
            }
            break
        }
        case '≡':{
            if(targetValue === 'true'){
                pass = sourceValue === 'true' || sourceValue === '1'
            }
            else if(targetValue === 'false'){
                pass = !(sourceValue === 'true' || sourceValue === '1')
            }
            else{
                pass = sourceValue === targetValue
            }
        }
    }


    if(!pass){
        let indent = effect.indent + 1
        for(; ctx.index < ctx.trigger.effect.length; ctx.index++){
            const ef = ctx.trigger.effect[ctx.index] as triggerEffectV2
            if(ef.type === 'v2EndIndent' && indent === ef.indent){
                const nextEf = ctx.trigger.effect[ctx.index + 1] as triggerEffectV2
                indent--
                if(nextEf?.type === 'v2Else' && nextEf?.indent === indent){
                    ctx.index++
                }

                break
            }
        }
    }
    return
}

// case 'v2Else'
export function effectV2Else(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Else'>) {
    //since if handles the else if the if is false, we can skip the else
    const indent = effect.indent + 1
    for(; ctx.index < ctx.trigger.effect.length; ctx.index++){
        const ef = ctx.trigger.effect[ctx.index] as triggerEffectV2
        if(ef.type === 'v2EndIndent' && indent === ef.indent){
            break
        }
    }
    return
}

// case 'v2EndIndent'
export async function effectV2EndIndent(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2EndIndent'>) {
    if(effect.endOfLoop){
        const indent = effect.indent - 1
        const originalIndex = ctx.index
        for(; ctx.index >= 0; ctx.index--){
            const ef = ctx.trigger.effect[ctx.index] as triggerEffectV2
            if((ef.type === 'v2Loop' || ef.type === 'v2LoopNTimes') && indent === ef.indent){
                
                if(ef.type === 'v2LoopNTimes'){
                    let value = ef.valueType === 'value' ? risuChatParser(ef.value,{chara:run.char}) : run.getVar(risuChatParser(ef.value,{chara:run.char}))
                    let valueNum = Number(value)
                    if(Number.isNaN(valueNum)){
                        valueNum = 0
                    }
                    ctx.tempVars[ctx.index + 'LoopNTimes'] = (ctx.tempVars[ctx.index + 'LoopNTimes'] ?? 0) + 1
                    if(ctx.tempVars[ctx.index + 'LoopNTimes'] >= valueNum){
                        ctx.index = originalIndex
                    }
                    else{
                        break
                    }
                }

                break
            }
        }
        
        //this is for preventing lagging
        ctx.tempVars['loopTimes'] = (ctx.tempVars['loopTimes'] ?? 0) + 1
        if(ctx.tempVars['loopTimes'] > 100){
            await sleep(1)
            ctx.tempVars['loopTimes'] = 0
        }
    }
    
    run.clearLocalVarsAtIndent(effect.indent)
    
    return
}

// case 'v2Loop', 'v2LoopNTimes'
export function effectV2Loop(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Loop' | 'v2LoopNTimes'>) {
    //Looping is handled by the v2EndIndent
    return
}

// case 'v2BreakLoop'
export function effectV2BreakLoop(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2BreakLoop'>) {
    for(; ctx.index < ctx.trigger.effect.length; ctx.index++){
        const ef = ctx.trigger.effect[ctx.index] as triggerEffectV2
        if(ef.type === 'v2EndIndent' && ef.endOfLoop){
            break
        }
    }
    return
}

// case 'v2RunTrigger'
export async function effectV2RunTrigger(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2RunTrigger'>) {
    if(run.arg.recursiveCount < 10 || ctx.trigger.lowLevelAccess){
        run.arg.recursiveCount++
        const r = await runTrigger(run.char,'manual',{
            chat: run.chat,
            recursiveCount: run.arg.recursiveCount,
            additonalSysPrompt: run.additonalSysPrompt,
            stopSending: run.stopSending,
            manualName: effect.target,
            owner: run.arg.owner,
        })
        if(r){
            run.additonalSysPrompt = r.additonalSysPrompt
            run.chat = r.chat
            run.stopSending = r.stopSending
        }
    }
    return
}

// case 'v2ConsoleLog'
export function effectV2ConsoleLog(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ConsoleLog'>) {
    const sourceValue = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
    console.log(sourceValue)
    return
}

// case 'v2StopTrigger'
export function effectV2StopTrigger(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2StopTrigger'>) {
    ctx.index = ctx.trigger.effect.length
    return
}

// case 'v2Wait'
export async function effectV2Wait(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Wait'>) {
    let value = effect.valueType === 'value' ? Number(risuChatParser(effect.value,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.value,{chara:run.char})))
    await sleep(value * 1000)
    return
}

// case 'v2Comment'
export function effectV2Comment(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Comment'>) {
    return
}
