// runTrigger effects: Lorebook (the five older effects keep their behaviour as pinned by G10).
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";
import { getDatabase } from "../../storage/database.svelte";

// case 'v2ModifyLorebook'
export function effectV2ModifyLorebook(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ModifyLorebook'>) {
    run.char.globalLore = run.char.globalLore ?? []
    const target = effect.targetType === 'value' ? risuChatParser(effect.target,{chara:run.char}) : run.getVar(risuChatParser(effect.target,{chara:run.char}))
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))

    const index = run.char.globalLore.findIndex((v) => v[0] === target)
    if(index !== -1){
        run.char.globalLore[index][1] = value
    }

    const db = getDatabase()
    const selectedCharId = run.ownerCharIndex()
    db.characters[selectedCharId].globalLore = run.char.globalLore
    run.setOwnerCharacter(db.characters[selectedCharId])
    return
}

// case 'v2GetLorebook'
export function effectV2GetLorebook(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLorebook'>) {
    run.char.globalLore = run.char.globalLore ?? []
    const target = effect.targetType === 'value' ? risuChatParser(effect.target,{chara:run.char}) : run.getVar(risuChatParser(effect.target,{chara:run.char}))
    const index = run.char.globalLore.findIndex((v) => v[0] === target)
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), index === -1 ? 'null' : run.char.globalLore[index][1])
    return
}

// case 'v2GetLorebookCount'
export function effectV2GetLorebookCount(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLorebookCount'>) {
    run.char.globalLore = run.char.globalLore ?? []
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.char.globalLore.length.toString())
    return
}

// case 'v2GetLorebookEntry'
export function effectV2GetLorebookEntry(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLorebookEntry'>) {
    run.char.globalLore = run.char.globalLore ?? []
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    if(Number.isNaN(index)){
        index = 0
    }
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.char.globalLore[index]?.[1] ?? 'null')
    return
}

// case 'v2SetLorebookActivation'
export function effectV2SetLorebookActivation(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetLorebookActivation'>) {
    run.char.globalLore = run.char.globalLore ?? []
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    let value = effect.value
    run.char.globalLore[index][2] = value

    const selectedCharId = run.ownerCharIndex()
    const db = getDatabase()
    db.characters[selectedCharId].globalLore = run.char.globalLore
    run.setOwnerCharacter(run.char)

    return
}

// case 'v2GetLorebookIndexViaName'
export function effectV2GetLorebookIndexViaName(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLorebookIndexViaName'>) {
    run.char.globalLore = run.char.globalLore ?? []
    let name = effect.nameType === 'value' ? risuChatParser(effect.name,{chara:run.char}) : run.getVar(risuChatParser(effect.name,{chara:run.char}))
    let index = run.char.globalLore.findIndex((v) => v[0] === name)
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), index.toString())
    return
}

// case 'v2GetAllLorebooks'
export function effectV2GetAllLorebooks(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetAllLorebooks'>) {
    run.char.globalLore = run.char.globalLore ?? []
    const allPrompts: string[] = []
    for (const lore of run.char.globalLore) {
        if (lore && lore.content !== undefined) {
            allPrompts.push(lore.content)
        }
    }
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), JSON.stringify(allPrompts))
    return
}

// case 'v2GetLorebookByName'
export function effectV2GetLorebookByName(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLorebookByName'>) {
    run.char.globalLore = run.char.globalLore ?? []
    const name = effect.nameType === 'value' ? risuChatParser(effect.name,{chara:run.char}) : run.getVar(risuChatParser(effect.name,{chara:run.char}))
    const regex = new RegExp(name, 'i')
    const matchingIndices: number[] = []
    for (let i = 0; i < run.char.globalLore.length; i++) {
        const lore = run.char.globalLore[i]
        if (lore && lore.comment !== undefined && regex.test(lore.comment)) {
            matchingIndices.push(i)
        }
    }
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), JSON.stringify(matchingIndices))
    return
}

// case 'v2GetLorebookByIndex'
export function effectV2GetLorebookByIndex(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLorebookByIndex'>) {
    run.char.globalLore = run.char.globalLore ?? []
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    if(Number.isNaN(index) || index < 0 || index >= run.char.globalLore.length){
        run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), 'null')
    } else {
        const loreEntry = run.char.globalLore[index]
        if(loreEntry && loreEntry.content !== undefined){
            run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), loreEntry.content)
        } else {
            run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), 'null')
        }
    }
    return
}

// case 'v2CreateLorebook'
export function effectV2CreateLorebook(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2CreateLorebook'>) {
    run.char.globalLore = run.char.globalLore ?? []
    const name = effect.nameType === 'value' ? risuChatParser(effect.name,{chara:run.char}) : run.getVar(risuChatParser(effect.name,{chara:run.char}))
    const key = effect.keyType === 'value' ? risuChatParser(effect.key,{chara:run.char}) : run.getVar(risuChatParser(effect.key,{chara:run.char}))
    const content = effect.contentType === 'value' ? risuChatParser(effect.content,{chara:run.char}) : run.getVar(risuChatParser(effect.content,{chara:run.char}))
    const insertOrder = effect.insertOrderType === 'value' ? Number(risuChatParser(effect.insertOrder,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.insertOrder,{chara:run.char})))
    
    run.char.globalLore.push({
        key: key,
        comment: name,
        content: content,
        mode: 'normal',
        insertorder: Number.isNaN(insertOrder) ? 100 : insertOrder,
        alwaysActive: false,
        secondkey: "",
        selective: false
    })

    const selectedCharId = run.ownerCharIndex()
    const db = getDatabase()
    db.characters[selectedCharId].globalLore = run.char.globalLore
    run.setOwnerCharacter(run.char)
    return
}

// case 'v2ModifyLorebookByIndex'
export function effectV2ModifyLorebookByIndex(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2ModifyLorebookByIndex'>) {
    run.char.globalLore = run.char.globalLore ?? []
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    
    if(Number.isNaN(index) || index < 0 || index >= run.char.globalLore.length || !run.char.globalLore[index]){
        return
    }

    const currentLore = run.char.globalLore[index]
    
    let name = effect.nameType === 'value' ? risuChatParser(effect.name,{chara:run.char}) : run.getVar(risuChatParser(effect.name,{chara:run.char}))
    name = name.replace(/{{slot}}/g, currentLore.comment || '')
    run.char.globalLore[index].comment = name
    
    let key = effect.keyType === 'value' ? risuChatParser(effect.key,{chara:run.char}) : run.getVar(risuChatParser(effect.key,{chara:run.char}))
    key = key.replace(/{{slot}}/g, currentLore.key || '')
    run.char.globalLore[index].key = key
    
    let content = effect.contentType === 'value' ? risuChatParser(effect.content,{chara:run.char}) : run.getVar(risuChatParser(effect.content,{chara:run.char}))
    content = content.replace(/{{slot}}/g, currentLore.content || '')
    run.char.globalLore[index].content = content
    
    let insertOrder = effect.insertOrderType === 'value' ? risuChatParser(effect.insertOrder,{chara:run.char}) : run.getVar(risuChatParser(effect.insertOrder,{chara:run.char}))
    insertOrder = insertOrder.replace(/{{slot}}/g, (currentLore.insertorder || 100).toString())
    const insertOrderNum = Number(insertOrder)
    if(!Number.isNaN(insertOrderNum)){
        run.char.globalLore[index].insertorder = insertOrderNum
    }

    const selectedCharId = run.ownerCharIndex()
    const db = getDatabase()
    db.characters[selectedCharId].globalLore = run.char.globalLore
    run.setOwnerCharacter(run.char)
    return
}

// case 'v2DeleteLorebookByIndex'
export function effectV2DeleteLorebookByIndex(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2DeleteLorebookByIndex'>) {
    run.char.globalLore = run.char.globalLore ?? []
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    
    if(Number.isNaN(index) || index < 0 || index >= run.char.globalLore.length || !run.char.globalLore[index]){
        return
    }

    run.char.globalLore.splice(index, 1)

    const selectedCharId = run.ownerCharIndex()
    const db = getDatabase()
    db.characters[selectedCharId].globalLore = run.char.globalLore
    run.setOwnerCharacter(run.char)
    return
}

// case 'v2GetLorebookCountNew'
export function effectV2GetLorebookCountNew(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetLorebookCountNew'>) {
    run.char.globalLore = run.char.globalLore ?? []
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.char.globalLore.length.toString())
    return
}

// case 'v2SetLorebookAlwaysActive'
export function effectV2SetLorebookAlwaysActive(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetLorebookAlwaysActive'>) {
    run.char.globalLore = run.char.globalLore ?? []
    let index = effect.indexType === 'value' ? Number(risuChatParser(effect.index,{chara:run.char})) : Number(run.getVar(risuChatParser(effect.index,{chara:run.char})))
    
    if(Number.isNaN(index) || index < 0 || index >= run.char.globalLore.length || !run.char.globalLore[index]){
        return
    }

    run.char.globalLore[index].alwaysActive = effect.value

    const selectedCharId = run.ownerCharIndex()
    const db = getDatabase()
    db.characters[selectedCharId].globalLore = run.char.globalLore
    run.setOwnerCharacter(run.char)
    return
}
