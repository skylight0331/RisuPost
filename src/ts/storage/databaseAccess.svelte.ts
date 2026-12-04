// The live database and "current / shown" character and chat accessors, plus
// the model defaults a new chat is born with. Re-exported by database.svelte.ts.
import { get } from 'svelte/store';
import { DBState, selectedCharID } from '../stores.svelte';
import { activeCharIndex, activeChatIndexOf, currentIsReleased } from '../process/generationPin';
import { MEMORY_PRESET_DEFAULT } from '../process/memory/memoryPresets'
import { emptyModelBinding } from '../preset/types';
import { normalizeChat } from './databaseDefaults';
import type { character, Chat, Database } from './databaseTypes';

export function setDatabaseLite(data:Database){
    DBState.db = data
}

interface getDatabaseOptions{
    snapshot?:boolean
}

export function getDatabase(options:getDatabaseOptions = {}):Database{
    if(options.snapshot){
        return $state.snapshot(DBState.db) as Database
    }
    return DBState.db as Database
}

/**
 * "The current character": while a reply is generating, the character the
 * send started in (process/generationPin.ts) even when the screen moved on;
 * otherwise the one on screen. Screen code uses getShownCharacter.
 */
export function getCurrentCharacter(options:getDatabaseOptions = {}):character{
    return getCharacterByIndex(activeCharIndex(), options)
}

export function setCurrentCharacter(char:character){
    // "Current" is a send Stop force-released (its late code): no write.
    if(currentIsReleased()) return
    if(!DBState.db.characters){
        DBState.db.characters = []
    }
    const idx = activeCharIndex()
    if(idx < 0) return
    DBState.db.characters[idx] = char
}

/** The character on screen, whatever is generating. */
export function getShownCharacter(options:getDatabaseOptions = {}):character{
    return getCharacterByIndex(get(selectedCharID), options)
}

/** The chat on screen, whatever is generating. */
export function getShownChat(){
    const char = getShownCharacter()
    return char?.chats[char.chatPage]
}

export function getCharacterByIndex(index:number,options:getDatabaseOptions = {}):character{
    if(!DBState.db.characters){
        DBState.db.characters = []
    }
    const char = DBState.db.characters[index]
    // snapshot only the requested character instead of the whole database
    return options.snapshot ? $state.snapshot(char) as character : char
}

export function setCharacterByIndex(index:number,char:character){
    if(!DBState.db.characters){
        DBState.db.characters = []
    }
    DBState.db.characters[index] = char
}

export function getCurrentChat(){
    const char = getCurrentCharacter()
    return char?.chats[activeChatIndexOf(char)]
}

export function setCurrentChat(chat:Chat){
    if(currentIsReleased()) return
    const char = getCurrentCharacter()
    char.chats[activeChatIndexOf(char)] = normalizeChat(chat)
    setCurrentCharacter(char)
}

/**
 * Model-mode fields seeded into a freshly created (empty) chat so the
 * "default model mode for new chats" preference (useModelPresetByDefault)
 * applies AT BIRTH — a snapshot, not a runtime fallback. A runtime fallback
 * would retroactively flip every existing chat that never chose a mode, and
 * couple un-opened chats live to db.defaultModelBinding. Snapshotting here keeps
 * each chat independent. Returns {} when the default is legacy (leave the field
 * absent → classic), so existing chats are unaffected. Spread into new Chat
 * literals. Do NOT call for hydration placeholders or chats being restored with
 * their own mode.
 */
export function newChatModelDefaults(): Partial<Pick<Chat, 'useModelPreset' | 'modelBinding' | 'memoryPresetId' | 'savedToggleValues' | 'savedToggleUnsetKeys'>> {
    const db = getDatabase()
    // New chats follow the character / global memory preset; chats without a
    // value are legacy and resolve from `supaMemory` instead (memoryPresets.ts).
    // A saved toggle default starts the chat pinned to those values.
    const memory: Partial<Pick<Chat, 'memoryPresetId' | 'savedToggleValues' | 'savedToggleUnsetKeys'>> = { memoryPresetId: MEMORY_PRESET_DEFAULT }
    if (db.defaultToggleValues && !db.disableToggleBinding) {
        memory.savedToggleValues = structuredClone($state.snapshot(db.defaultToggleValues))
        if (db.defaultToggleUnsetKeys) memory.savedToggleUnsetKeys = [...db.defaultToggleUnsetKeys]
    }
    if (!db.useModelPresetByDefault) return memory
    const def = db.defaultModelBinding
    return {
        ...memory,
        useModelPreset: true,
        modelBinding: def ? structuredClone($state.snapshot(def)) : emptyModelBinding(),
    }
}
