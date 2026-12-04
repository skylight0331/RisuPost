// runTrigger effects: Strings and regular expressions.
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";

// case 'extractRegex'
export function effectExtractRegex(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'extractRegex'>) {
    if(!ctx.trigger.lowLevelAccess){
        return
    }

    const effectValue = risuChatParser(effect.value,{chara:run.char})
    const regex = new RegExp(effect.regex, effect.flags)
    const regexResult = regex.exec(effectValue)
    const result = effect.result.replace(/\$[0-9]+/g, (match) => {
        const index = Number(match.slice(1))
        return regexResult[index]
    }).replace(/\$&/g, regexResult[0]).replace(/\$\$/g, '$')

    run.setVar(effect.inputVar, result)
    return
}

// case 'v2ExtractRegex'
export function effectV2ExtractRegex(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ExtractRegex'>) {
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    let regexValue = effect.regexType === 'value' ? risuChatParser(effect.regex,{chara:run.char}) : run.getVar(risuChatParser(effect.regex,{chara:run.char}))
    let flagsValue = effect.flagsType === 'value' ? risuChatParser(effect.flags,{chara:run.char}) : run.getVar(risuChatParser(effect.flags,{chara:run.char}))
    let regex = new RegExp(regexValue, flagsValue)
    let regexResult = regex.exec(value)
    let resultValue = effect.resultType === 'value' ? risuChatParser(effect.result,{chara:run.char}) : run.getVar(risuChatParser(effect.result,{chara:run.char}))
    
    let result = ''
    if (regexResult !== null) {
        result = resultValue.replace(/\$[0-9]+/g, (match) => {
            let index = Number(match.slice(1))
            return regexResult[index] || ''
        }).replace(/\$&/g, regexResult[0] || '').replace(/\$\$/g, '$')
    } else {
        result = resultValue.replace(/\$[0-9]+/g, '').replace(/\$&/g, '').replace(/\$\$/g, '$')
    }

    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), result)
    return
}

// case 'v2GetCharAt'
export function effectV2GetCharAt(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetCharAt'>) {
    let source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), source[index] ?? 'null')
    return
}

// case 'v2GetCharCount'
export function effectV2GetCharCount(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetCharCount'>) {
    let source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), source.length.toString())
    return
}

// case 'v2ToLowerCase'
export function effectV2ToLowerCase(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ToLowerCase'>) {
    let source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), source.toLowerCase())
    return
}

// case 'v2ToUpperCase'
export function effectV2ToUpperCase(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ToUpperCase'>) {
    let source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), source.toUpperCase())
    return
}

// case 'v2SetCharAt'
export function effectV2SetCharAt(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetCharAt'>) {
    let source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    const source2 = [...source]
    source2[index] = value
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), source2.join(''))
    return
}

// case 'v2SplitString'
export function effectV2SplitString(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SplitString'>) {
    let source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
    let delimiter: string
    
    if (effect.delimiterType === 'value') {
        delimiter = risuChatParser(effect.delimiter,{chara:run.char})
    } else if (effect.delimiterType === 'var') {
        delimiter = run.getVar(risuChatParser(effect.delimiter,{chara:run.char}))
    } else {
        delimiter = risuChatParser(effect.delimiter,{chara:run.char})
    }
    
    let result: string[]
    if (effect.delimiterType === 'regex') {
        try {
            const regexMatch = delimiter.match(/^\/(.+)\/([gimuy]*)$/)
            if (regexMatch) {
                const [, pattern, flags] = regexMatch
                const regex = new RegExp(pattern, flags)
                result = source.split(regex)
            } else {
                const regex = new RegExp(delimiter)
                result = source.split(regex)
            }
        } catch (error) {
            result = [source]
        }
    } else {
        result = source.split(delimiter)
    }
    
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), JSON.stringify(result))
    return
}

// case 'v2ConcatString'
export function effectV2ConcatString(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ConcatString'>) {
    let source1 = effect.source1Type === 'value' ? risuChatParser(effect.source1,{chara:run.char}) : run.getVar(risuChatParser(effect.source1,{chara:run.char}))
    let source2 = effect.source2Type === 'value' ? risuChatParser(effect.source2,{chara:run.char}) : run.getVar(risuChatParser(effect.source2,{chara:run.char}))
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), source1 + source2)
    return
}

// case 'v2RegexTest'
export function effectV2RegexTest(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2RegexTest'>) {
    try {
        const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
        const regexPattern = effect.regexType === 'value' ? risuChatParser(effect.regex,{chara:run.char}) : run.getVar(risuChatParser(effect.regex,{chara:run.char}))
        const flags = effect.flagsType === 'value' ? risuChatParser(effect.flags,{chara:run.char}) : run.getVar(risuChatParser(effect.flags,{chara:run.char}))
        const regex = new RegExp(regexPattern, flags)
        const result = regex.test(value)
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), result ? '1' : '0')
    } catch (error) {
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), '0')
    }
    return
}

// case 'v2ReplaceString'
export function effectV2ReplaceString(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ReplaceString'>) {
    try {
        const source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
        const regexPattern = effect.regexType === 'value' ? risuChatParser(effect.regex,{chara:run.char}) : run.getVar(risuChatParser(effect.regex,{chara:run.char}))
        const resultFormat = effect.resultType === 'value' ? risuChatParser(effect.result,{chara:run.char}) : run.getVar(risuChatParser(effect.result,{chara:run.char}))
        const replacement = effect.replacementType === 'value' ? risuChatParser(effect.replacement,{chara:run.char}) : run.getVar(risuChatParser(effect.replacement,{chara:run.char}))
        const flags = effect.flagsType === 'value' ? risuChatParser(effect.flags,{chara:run.char}) : run.getVar(risuChatParser(effect.flags,{chara:run.char}))
        
        const regex = new RegExp(regexPattern, flags)
        const result = source.replace(regex, (...args) => {
            const match = args[0]
            const groups = args.slice(1, -2)
            
            const targetGroupMatch = resultFormat.match(/^\$(\d+)$/)
            if (targetGroupMatch) {
                const targetIndex = Number(targetGroupMatch[1])
                if (targetIndex === 0) {
                    return replacement
                } else {
                    const targetGroup = groups[targetIndex - 1]
                    if (targetGroup) {
                        return match.replace(targetGroup, replacement)
                    }
                }
            }
            
            return resultFormat.replace(/\$[0-9]+/g, (placeholder) => {
                const index = Number(placeholder.slice(1))
                return index === 0 ? match : (groups[index - 1] || '')
            }).replace(/\$&/g, match).replace(/\$\$/g, '$')
        })
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), result)
    } catch (error) {
        const source = effect.sourceType === 'value' ? risuChatParser(effect.source,{chara:run.char}) : run.getVar(risuChatParser(effect.source,{chara:run.char}))
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), source)
    }
    return
}
