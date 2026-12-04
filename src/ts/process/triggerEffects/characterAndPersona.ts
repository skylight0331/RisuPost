// runTrigger effects: Character description, persona, global note, author note.
// Moved from the effect switch of runTrigger (src/ts/process/triggers.ts) in
// 0.9.0 R4. Bodies are the old case bodies: runTrigger's locals are read and
// written through `run`, the per-trigger loop state through `ctx`, `break`
// became `return`, and a `return` that ended runTrigger returns TRIGGER_EXIT.
import type { TriggerRun, TriggerEffectCtx, EffectOf } from "./types";
import { risuChatParser } from "../../parser/parser.svelte";
import { getDatabase } from "../../storage/database.svelte";
import type { character } from "../../storage/database.svelte";

// case 'v2GetCharacterDesc'
export function effectV2GetCharacterDesc(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetCharacterDesc'>) {
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.char.desc)
    return
}

// case 'v2SetCharacterDesc'
export function effectV2SetCharacterDesc(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetCharacterDesc'>) {
    let value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    run.char.desc = value
    const selectedCharId = run.ownerCharIndex()
    const db = getDatabase();
    (db.characters[selectedCharId] as character).desc = value
    run.setOwnerCharacter(run.char)
    return
}

// case 'v2GetPersonaDesc'
export function effectV2GetPersonaDesc(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetPersonaDesc'>) {
    const db = getDatabase()
    const currentPersonaPrompt = db.personaPrompt ?? ''
    const savedPersonaPrompt = db.personas[db.selectedPersona]?.personaPrompt ?? ''
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), currentPersonaPrompt || savedPersonaPrompt)
    return
}

// case 'v2SetPersonaDesc'
export function effectV2SetPersonaDesc(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetPersonaDesc'>) {
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    const db = getDatabase()
    if(db.personas[db.selectedPersona]){
        db.personas[db.selectedPersona].personaPrompt = value
        db.personaPrompt = value
    }
    return
}

// case 'v2GetReplaceGlobalNote'
export function effectV2GetReplaceGlobalNote(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetReplaceGlobalNote'>) {
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.char.replaceGlobalNote ?? '')
    return
}

// case 'v2SetReplaceGlobalNote'
export function effectV2SetReplaceGlobalNote(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetReplaceGlobalNote'>) {
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    run.char.replaceGlobalNote = value
    const selectedCharId = run.ownerCharIndex()
    const db = getDatabase();
    (db.characters[selectedCharId] as character).replaceGlobalNote = value
    run.setOwnerCharacter(run.char)
    return
}

// case 'v2GetAuthorNote'
export function effectV2GetAuthorNote(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2GetAuthorNote'>) {
    run.setVar(risuChatParser(effect.outputVar, {chara:run.char}), run.chat.note ?? '')
    return
}

// case 'v2SetAuthorNote'
export function effectV2SetAuthorNote(run: TriggerRun, ctx: TriggerEffectCtx, effect: EffectOf<'v2SetAuthorNote'>) {
    const value = effect.valueType === 'value' ? risuChatParser(effect.value,{chara:run.char}) : run.getVar(risuChatParser(effect.value,{chara:run.char}))
    run.chat.note = value
    
    if(!run.arg.displayMode){
        const target = run.ownerChat()
        if(target) target.note = value
    }
    return
}
