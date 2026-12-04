// Prompt option (toggle) state: which toggle keys the active template and
// modules define, and syncing their values with a chat's saved pin.
// Re-exported by database.svelte.ts.
import { parseToggleSyntax } from '../util';
import type { RisuModule } from '../process/modules';
import { getDatabase, getShownCharacter, getShownChat } from './databaseAccess.svelte';
import type { character, Chat, Database } from './databaseTypes';

// ── Prompt Option State (per-chat toggle sync) ──────────────────────

function parseToggleKeysFromTemplate(template:string){
    const keys = new Set<string>()
    for(const rawLine of template.split('\n')){
        const line = rawLine.trim()
        if(!line){
            continue
        }
        const parts = line.split('=')
        const key = parts[0]?.trim()
        const type = parts[2]?.trim()
        if(!key || type === 'group' || type === 'groupEnd' || type === 'divider' || type === 'caption'){
            continue
        }
        keys.add(`toggle_${key}`)
    }
    return Array.from(keys)
}

function getEnabledModuleDefinitions(db:Database, char:character, chat:Chat){
    const ids = [
        ...(db.enabledModules ?? []),
        ...(char.modules ?? []),
        ...(chat.modules ?? []),
        ...(db.moduleIntergration ? db.moduleIntergration.split(',').map((value) => value.trim()).filter(Boolean) : [])
    ]
    const idSet = new Set(ids)
    const seen = new Set<string>()
    const modules:RisuModule[] = []
    for(const module of db.modules ?? []){
        if(!module){
            continue
        }
        if(!idSet.has(module.id) && !(module.namespace && idSet.has(module.namespace))){
            continue
        }
        if(seen.has(module.id)){
            continue
        }
        seen.add(module.id)
        modules.push(module)
    }
    return modules
}


// ─────────────────────────────────────────────────────────────────────
// Toggle Preset
// ─────────────────────────────────────────────────────────────────────


export function getToggleKeys(db:Database = getDatabase(), char:character = getShownCharacter(), chat:Chat = getShownChat()):string[]{
    const moduleToggleTemplate = getEnabledModuleDefinitions(db, char, chat)
        .map((module) => module.customModuleToggle ?? '')
        .filter(Boolean)
        .join('\n')
    return parseToggleKeysFromTemplate(`${db.customPromptTemplateToggle ?? ''}\n${moduleToggleTemplate}`)
}

// For comparing only: a select bound to an unset value writes its first
// option ('0') as soon as it renders, so unset cannot be told apart from '0'
// there. Never written back — CBS reads unset as 'null', not '0'.
export function getToggleUnsetValues(template:string):Record<string, string>{
    const values:Record<string, string> = {}
    for(const toggle of parseToggleSyntax(template)){
        if(toggle.key && toggle.type === 'select'){
            values[`toggle_${toggle.key}`] = '0'
        }
    }
    return values
}

export function snapshotToggleValues(db:Database = getDatabase()):Record<string, string>{
    const values:Record<string, string> = {}
    for(const [key, value] of Object.entries(db.globalChatVariables)){
        if(key.startsWith('toggle_') && value !== undefined){
            values[key] = value
        }
    }
    return values
}

export function snapshotCurrentToggleValues(db:Database = getDatabase()):Record<string, string>{
    const keys = getToggleKeys(db)
    const values:Record<string, string> = {}
    for(const key of keys){
        const value = db.globalChatVariables[key]
        if(value !== undefined){
            values[key] = value
        }
    }
    return values
}

// Toggles the values do not name: a toggle preset is applied as a whole and
// clears them (default). A chat's pin clears only the keys it recorded as
// unset (`unsetKeys`); any other key is a toggle added after the pin (a newly
// imported preset or module) and keeps its value — clearing those on every
// chat entry lost them.
export function applyToggleValues(values:Record<string, string>, db:Database = getDatabase(), { unsetKeys }: { unsetKeys?: readonly string[] } = {}):void{
    const keys = getToggleKeys(db)
    const clear = unsetKeys ? new Set(unsetKeys) : null
    for(const key of keys){
        const value = values[key]
        if(value === undefined){
            if(!clear || clear.has(key)) delete db.globalChatVariables[key]
            continue
        }
        db.globalChatVariables[key] = value
    }
    // Restore orphan toggle values from other presets
    for(const [key, value] of Object.entries(values)){
        if(!keys.includes(key)){
            db.globalChatVariables[key] = value
        }
    }
}

// What a pin (or the default) records: the current toggle values, and the
// current template's keys that are unset so loading the pin can clear them.
export function snapshotToggleBinding(db:Database = getDatabase()):{ values: Record<string, string>, unsetKeys: string[] }{
    const values = snapshotToggleValues(db)
    const unsetKeys = getToggleKeys(db).filter((key) => values[key] === undefined)
    return { values, unsetKeys }
}

export function saveTogglesToChat():void{
    if(getDatabase().disableToggleBinding) return
    const chat = getShownChat()
    if(!chat) return
    const { values, unsetKeys } = snapshotToggleBinding()
    chat.savedToggleValues = values
    chat.savedToggleUnsetKeys = unsetKeys
}

export function loadTogglesFromChat(chat:Chat):void{
    if(getDatabase().disableToggleBinding) return
    if(!chat?.savedToggleValues) return
    applyToggleValues(chat.savedToggleValues, getDatabase(), { unsetKeys: chat.savedToggleUnsetKeys ?? [] })
}
