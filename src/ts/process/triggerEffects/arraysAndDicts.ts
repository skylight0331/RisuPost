// runTrigger effects: Array and dict variables.
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { TRIGGER_EXIT } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";

// case 'v2JoinArrayVar'
export function effectV2JoinArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2JoinArrayVar'>) {
    try {
        let varValue = effect.varType === 'value' ? risuChatParser(effect.var,{chara:run.char}) : run.getVar(risuChatParser(effect.var,{chara:run.char}))
        let arr = JSON.parse(varValue)
        let delimiter = effect.delimiterType === 'value' ? risuChatParser(effect.delimiter,{chara:run.char}) : run.getVar(risuChatParser(effect.delimiter,{chara:run.char}))
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), arr.join(delimiter))
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '')
    }
    return
}

// case 'v2MakeArrayVar'
export function effectV2MakeArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2MakeArrayVar'>) {
    const varName = risuChatParser(effect.var, {chara:run.char})
    if(varName.startsWith('[') && varName.endsWith(']')){
        return TRIGGER_EXIT
    }

    run.setVar(varName, '[]')
    return
}

// case 'v2GetArrayVarLength'
export function effectV2GetArrayVarLength(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetArrayVarLength'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), arr.length.toString())
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '0')
    }
    return
}

// case 'v2GetArrayVar'
export function effectV2GetArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), arr[index] ?? 'null')
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), 'null')
    }
    return
}

// case 'v2PushArrayVar'
export function effectV2PushArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2PushArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
        arr.push(value)
        run.setVar(varName, JSON.stringify(arr))
    } catch (error) {
        const varName = risuChatParser(effect.var, {chara:run.char})
        run.setVar(varName, '[]')
    }
    return
}

// case 'v2PopArrayVar'
export function effectV2PopArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2PopArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), arr.pop() ?? 'null')
        run.setVar(varName, JSON.stringify(arr))
    } catch (error) {
        const varName = risuChatParser(effect.var, {chara:run.char})
        run.setVar(varName, '[]')
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), 'null')
    }
    return
}

// case 'v2ShiftArrayVar'
export function effectV2ShiftArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ShiftArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), arr.shift() ?? 'null')
        run.setVar(varName, JSON.stringify(arr))
    } catch (error) {
        const varName = risuChatParser(effect.var, {chara:run.char})
        run.setVar(varName, '[]')
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), 'null')
    }
    return
}

// case 'v2UnshiftArrayVar'
export function effectV2UnshiftArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2UnshiftArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
        arr.unshift(value)
        run.setVar(varName, JSON.stringify(arr))
    } catch (error) {
        const varName = risuChatParser(effect.var, {chara:run.char})
        run.setVar(varName, '[]')
    }
    return
}

// case 'v2SpliceArrayVar'
export function effectV2SpliceArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SpliceArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        let start = effect.startType === 'value' ? Number(risuChatParser(effect.start,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.start,{chara:run.char})))
        let value = effect.itemType === 'value' ? risuChatParser(effect.item,{chara:run.char}) : run.getVar(risuChatParser(effect.item,{chara:run.char}))
        arr.splice(start, 0, value)
        run.setVar(varName, JSON.stringify(arr))
    } catch (error) {
        const varName = risuChatParser(effect.var, {chara:run.char})
        run.setVar(varName, '[]')
    }
    return
}

// case 'v2SliceArrayVar'
export function effectV2SliceArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SliceArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        let start = effect.startType === 'value' ? Number(risuChatParser(effect.start,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.start,{chara:run.char})))
        let end = effect.endType === 'value' ? Number(risuChatParser(effect.end,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.end,{chara:run.char})))
        
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), JSON.stringify(arr.slice(start,end)))
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '[]')
    }
    return
}

// case 'v2GetIndexOfValueInArrayVar'
export function effectV2GetIndexOfValueInArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetIndexOfValueInArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), arr.indexOf(value).toString())
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '-1')
    }
    return
}

// case 'v2RemoveIndexFromArrayVar'
export function effectV2RemoveIndexFromArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2RemoveIndexFromArrayVar'>) {
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
        arr.splice(index, 1)
        run.setVar(varName, JSON.stringify(arr))
    } catch (error) {
        const varName = risuChatParser(effect.var, {chara:run.char})
        run.setVar(varName, '[]')
    }
    return
}

// case 'v2SetArrayVar'
export function effectV2SetArrayVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetArrayVar'>) {
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    const index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    if(Number.isNaN(index)){
        return
    }
    try {
        const varName = risuChatParser(effect.var, {chara:run.char})
        let varValue = run.getVar(varName)
        let arr = JSON.parse(varValue)
        arr[index] = value
        run.setVar(varName, JSON.stringify(arr))
    } catch (error) {
        
    }
    return
}

// case 'v2MakeDictVar'
export function effectV2MakeDictVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2MakeDictVar'>) {
    if(effect.var.startsWith('{') && effect.var.endsWith('}')){
        return TRIGGER_EXIT
    }

    run.setVar(risuChatParser(effect.var, {chara:run.char}), '{}')
    return
}

// case 'v2GetDictVar'
export function effectV2GetDictVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetDictVar'>) {
    try {
        let varValue = effect.varType === 'value' ? risuChatParser(effect.var,{chara:run.char}) : run.getVar(risuChatParser(effect.var,{chara:run.char}))
        let dict = JSON.parse(varValue)
        let key = effect.keyType === 'value' ? risuChatParser(effect.key,{chara:run.char}) : run.getVar(risuChatParser(effect.key,{chara:run.char}))
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), dict[key] ?? 'null')
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), 'null')
    }
    return
}

// case 'v2SetDictVar'
export function effectV2SetDictVar(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetDictVar'>) {
    try {
        const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
        const key = effect.keyType === 'value' ? risuChatParser(effect.key,{chara:run.char}) : run.getVar(risuChatParser(effect.key,{chara:run.char}))
        
        if(effect.varType === 'value') {
            return
        }
        
        let varValue = run.getVar(risuChatParser(effect.var,{chara:run.char}))
        let dict = JSON.parse(varValue)
        dict[key] = value
        run.setVar(risuChatParser(effect.var, {chara:run.char}), JSON.stringify(dict))
    } catch (error) {
        if(effect.varType === 'var') {
            const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
            const key = effect.keyType === 'value' ? risuChatParser(effect.key,{chara:run.char}) : run.getVar(risuChatParser(effect.key,{chara:run.char}))
            let dict = {}
            dict[key] = value
            run.setVar(risuChatParser(effect.var, {chara:run.char}), JSON.stringify(dict))
        }
    }
    return
}

// case 'v2DeleteDictKey'
export function effectV2DeleteDictKey(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2DeleteDictKey'>) {
    try {
        if(effect.varType === 'value') {
            return
        }
        
        let varValue = run.getVar(risuChatParser(effect.var,{chara:run.char}))
        let dict = JSON.parse(varValue)
        let key = effect.keyType === 'value' ? risuChatParser(effect.key,{chara:run.char}) : run.getVar(risuChatParser(effect.key,{chara:run.char}))
        delete dict[key]
        run.setVar(risuChatParser(effect.var, {chara:run.char}), JSON.stringify(dict))
    } catch (error) {
        if(effect.varType === 'var') {
            run.setVar(risuChatParser(effect.var, {chara:run.char}), '{}')
        }
    }
    return
}

// case 'v2HasDictKey'
export function effectV2HasDictKey(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2HasDictKey'>) {
    try {
        let varValue = effect.varType === 'value' ? risuChatParser(effect.var,{chara:run.char}) : run.getVar(risuChatParser(effect.var,{chara:run.char}))
        let dict = JSON.parse(varValue)
        let key = effect.keyType === 'value' ? risuChatParser(effect.key,{chara:run.char}) : run.getVar(risuChatParser(effect.key,{chara:run.char}))
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), Object.hasOwn(dict, key) ? '1' : '0')
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '0')
    }
    return
}

// case 'v2ClearDict'
export function effectV2ClearDict(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ClearDict'>) {
    if(effect.var.startsWith('{') && effect.var.endsWith('}')){
        return TRIGGER_EXIT
    }
    run.setVar(risuChatParser(effect.var, {chara:run.char}), '{}')
    return
}

// case 'v2GetDictSize'
export function effectV2GetDictSize(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetDictSize'>) {
    try {
        let varValue = effect.varType === 'value' ? risuChatParser(effect.var,{chara:run.char}) : run.getVar(risuChatParser(effect.var,{chara:run.char}))
        let dict = JSON.parse(varValue)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), Object.keys(dict).length.toString())
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '0')
    }
    return
}

// case 'v2GetDictKeys'
export function effectV2GetDictKeys(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetDictKeys'>) {
    try {
        let varValue = effect.varType === 'value' ? risuChatParser(effect.var,{chara:run.char}) : run.getVar(risuChatParser(effect.var,{chara:run.char}))
        let dict = JSON.parse(varValue)
        let keys = Object.keys(dict)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), JSON.stringify(keys))
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '[]')
    }
    return
}

// case 'v2GetDictValues'
export function effectV2GetDictValues(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetDictValues'>) {
    try {
        let varValue = effect.varType === 'value' ? risuChatParser(effect.var,{chara:run.char}) : run.getVar(risuChatParser(effect.var,{chara:run.char}))
        let dict = JSON.parse(varValue)
        let values = Object.values(dict)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), JSON.stringify(values))
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '[]')
    }
    return
}
