import { DBState } from '../stores.svelte'
import { activeCharIndex, activeChatIndexOf, currentIsReleased, pinnedToggleValue } from '../process/generationPin'
import type { Chat } from '../storage/database.svelte'
import { parseKeyValue } from '../util'

// "The current chat" here is the generating chat while a reply runs
// (process/generationPin.ts), so a send's variables never land in the chat
// the user opened meanwhile.
export function getChatVar(key:string): string {
    const char = DBState.db.characters[activeCharIndex()]
    if(!char){
        return 'null'
    }
    const chat = char.chats[activeChatIndexOf(char)]
    if(!chat){
        return 'null'
    }
    return getChatVarOf(chat, key, char.defaultVariables)
}

/** getChatVar for a given chat instead of the open one. */
export function getChatVarOf(chat:Chat, key:string, defaultVariables?:string): string {
    chat.scriptstate ??= {}
    const state = (chat.scriptstate['$' + key])
    if(state === undefined || state === null){
        const defaults = parseKeyValue(defaultVariables).concat(parseKeyValue(DBState.db.templateDefaultVariables))
        const findResult = defaults.find((f) => {
            return f[0] === key
        })
        if(findResult){
            return findResult[1]
        }
        return 'null'
    }
    return state.toString()
}

export function setChatVar(key:string, value:string): boolean {
    // "Current" is a send Stop force-released (its late code): no write.
    if(currentIsReleased()){
        return false
    }
    const char = DBState.db.characters[activeCharIndex()]
    const chat = char?.chats?.[activeChatIndexOf(char)]
    if(!chat){
        return false
    }
    return setChatVarOf(chat, key, value)
}

/** setChatVar for a given chat instead of the open one. */
export function setChatVarOf(chat:Chat, key:string, value:string): boolean {
    chat.scriptstate ??= {}

    const stateKey = '$' + key
    if(chat.scriptstate[stateKey] === value){
        return false
    }

    chat.scriptstate[stateKey] = value
    return true
}

export function getGlobalChatVar(key:string): string {
    const pinned = pinnedToggleValue(key)
    if(pinned !== undefined){
        return pinned ?? 'null'
    }
    return DBState.db.globalChatVariables[key] ?? 'null'
}
