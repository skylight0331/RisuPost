// runTrigger effects: Chat / local variables, random, calculate.
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";
import { calcString } from "../infunctions";

// case 'setvar'
export function effectSetvar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'setvar'>) {
    const effectValue = risuChatParser(effect.value,{chara:run.char})
    const varKey  = risuChatParser(effect.var,{chara:run.char})
    let originalVar = Number(run.getVar(varKey))
    if(Number.isNaN(originalVar)){
        originalVar = 0
    }
    let resultValue = ''
    switch(effect.operator){
        case '=':{
            resultValue = effectValue
            break
        }
        case '+=':{
            resultValue = (originalVar + Number(effectValue)).toString()
            break
        }
        case '-=':{
            resultValue = (originalVar - Number(effectValue)).toString()
            break
        }
        case '*=':{
            resultValue = (originalVar * Number(effectValue)).toString()
            break
        }
        case '/=':{
            resultValue = (originalVar / Number(effectValue)).toString()
            break
        }
    }
    run.setVar(varKey, resultValue)
    return
}

// case 'v2SetVar'
export function effectV2SetVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetVar'>) {
    const effectValue = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    const varKey  = risuChatParser(effect.var,{chara:run.char})
    let originalVar = Number(run.getVar(varKey))
    if(Number.isNaN(originalVar)){
        originalVar = 0
    }
    let resultValue = ''
    switch(effect.operator){
        case '=':{
            resultValue = effectValue
            break
        }
        case '+=':{
            resultValue = (originalVar + Number(effectValue)).toString()
            break
        }
        case '-=':{
            resultValue = (originalVar - Number(effectValue)).toString()
            break
        }
        case '*=':{
            resultValue = (originalVar * Number(effectValue)).toString()
            break
        }
        case '/=':{
            resultValue = (originalVar / Number(effectValue)).toString()
            break
        }
        case '%=':{
            resultValue = (originalVar % Number(effectValue)).toString()
            break
        }
    }
    run.setVar(varKey, resultValue)
    return
}

// case 'v2DeclareLocalVar'
export function effectV2DeclareLocalVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2DeclareLocalVar'>) {
    const effectValue = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    const varKey = risuChatParser(effect.var,{chara:run.char})
    const finalValue = (effectValue === null || effectValue === undefined) ? 'null' : effectValue
    run.declareLocalVar(varKey, finalValue, effect.indent)
    return
}

// case 'v2Random'
export function effectV2Random(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Random'>) {
    let min = effect.minType === 'value' ? Number(risuChatParser(effect.min,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.min,{chara:run.char})))
    let max = effect.maxType === 'value' ? Number(risuChatParser(effect.max,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.max,{chara:run.char})))

    let output = Math.floor(Math.random() * (max - min + 1) + min)
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), output.toString())
    return
}

// case 'v2Calculate'
export function effectV2Calculate(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2Calculate'>) {
    try {
        let expression = effect.expressionType === 'value' ? risuChatParser(effect.expression,{chara:run.char}) : run.getVar(risuChatParser(effect.expression,{chara:run.char}))
        expression = expression.replace(/\$([a-zA-Z0-9_]+)/g, (_, varName) => {
            const varValue = run.getVar(varName)
            const parsed = parseFloat(varValue)
            return isNaN(parsed) ? '0' : parsed.toString()
        })
        
        const result = calcString(expression)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), result.toString())
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '0')
    }
    return
}
