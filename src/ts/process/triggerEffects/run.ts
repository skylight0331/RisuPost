// runTrigger's shared state helpers (0.9.0 R4). These were functions declared
// inside runTrigger; they now read and write the run object instead of its
// locals, so the effect handlers in this folder see the same state.
import type { TriggerRun } from "./types";
import { getDatabase } from "../../storage/database.svelte";
import type { character, Chat } from "../../storage/database.svelte";
import { activeCharIndex, activeChatIndexOf, LaneReleasedError } from "../generationPin";

export function attachTriggerRunHelpers(run: TriggerRun) {
    run.ownerCharIndex = function ownerCharIndex(): number {
        // By chaId first; "the current character" only for a character
        // without one (or no longer in the database).
        if(run.ownerChaId){
            const found = (getDatabase().characters ?? []).findIndex((c) => c?.chaId === run.ownerChaId)
            if(found !== -1) return found
        }
        return activeCharIndex()
    }
    run.ownerChatIndex = function ownerChatIndex(c: character): number {
        if(run.ownerChatId){
            const found = (c?.chats ?? []).findIndex((x) => x?.id === run.ownerChatId)
            if(found !== -1) return found
        }
        return activeChatIndexOf(c)
    }
    run.ownerChat = function ownerChat(): Chat | undefined {
        const c = getDatabase().characters[run.ownerCharIndex()]
        return c?.chats?.[run.ownerChatIndex(c)]
    }
    run.setOwnerCharacter = function setOwnerCharacter(_value: character){
        // 0.9.0 R3: never after the send this trigger runs for was force-released.
        if(run.arg.owner?.lane.dead) throw new LaneReleasedError()
        // 0.9.0 R3 (verify D1 b): this used to put `_value` (run.char, the
        // copy taken when the trigger started) in place of the live
        // character. Every caller has already written the field its effect
        // changes (desc, replaceGlobalNote, globalLore) into the live
        // character, so that only undid what changed meanwhile — the chat's
        // messages (a reply that arrived while an effect waited, the user's
        // message the input step adds right after the input trigger), edits
        // made on screen. The live character now stays as it is.
    }
    run.getLocalVar = function getLocalVar(key: string): string | null {
        if (!run.localVarScopes || run.localVarScopes.length === 0) {
            return null
        }
        const currentScope = run.localVarScopes[run.localVarScopes.length - 1]
        if (!currentScope) {
            return null
        }
        for (let indent = run.currentIndent; indent >= 0; indent--) {
            if (currentScope[indent] && currentScope[indent][key] !== undefined) {
                const value = currentScope[indent][key]
                return value
            }
        }
        return null
    }
    run.setLocalVar = function setLocalVar(key: string, value: string, indent: number): boolean {
        if (!run.localVarScopes || run.localVarScopes.length === 0) {
            run.localVarScopes = [{}]
        }
        const currentScope = run.localVarScopes[run.localVarScopes.length - 1]
        if (!currentScope) {
            return false
        }
        
        const finalValue = (value === null || value === undefined) ? 'null' : value
        
        let foundIndent = -1
        for (let i = indent; i >= 0; i--) {
            if (currentScope[i] && currentScope[i][key] !== undefined) {
                foundIndent = i
                break
            }
        }
        
        const targetIndent = foundIndent !== -1 ? foundIndent : indent
        
        if (!currentScope[targetIndent]) {
            currentScope[targetIndent] = {}
        }

        if(currentScope[targetIndent][key] === finalValue){
            return false
        }
        
        currentScope[targetIndent][key] = finalValue
        return true
    }
    run.declareLocalVar = function declareLocalVar(key: string, value: string, indent: number) {
        run.setLocalVar(key, value, indent)
    }
    run.clearLocalVarsAtIndent = function clearLocalVarsAtIndent(indent: number) {
        if (!run.localVarScopes || run.localVarScopes.length === 0) {
            return
        }
        const currentScope = run.localVarScopes[run.localVarScopes.length - 1]
        if (!currentScope) {
            return
        }
        const indentsToDelete: string[] = []
        for (const scopeIndent in currentScope) {
            if (Number(scopeIndent) >= indent) {
                indentsToDelete.push(scopeIndent)
            }
        }
        indentsToDelete.forEach(indentKey => {
            delete currentScope[indentKey]
        })
    }
    run.getVar = function getVar(key:string){
        const localVar = run.getLocalVar(key)
        if(localVar !== null){
            return localVar
        }
        
        const state = run.chat.scriptstate?.['$' + key]
        if(state === undefined || state === null){
            const findResult = run.defaultVariables.find((f) => {
                return f[0] === key
            })
            if(findResult){
                return findResult[1]
            }
            if(run.arg.displayMode){
                return run.tempVars[key] ?? 'null'
            }
            return 'null'
        }
        return state.toString()
    }
    run.setVar = function setVar(key:string, value:string): boolean {
        if(run.arg.displayMode){
            if(run.tempVars[key] === value){
                return false
            }
            run.tempVars[key] = value
            return true
        }
        
        const localVar = run.getLocalVar(key)
        if(localVar !== null){
            return run.setLocalVar(key, value, run.currentIndent)
        }
        
        run.chat.scriptstate ??= {}
        const stateKey = '$' + key
        if(run.chat.scriptstate[stateKey] === value){
            return false
        }

        // 0.9.0 R3: an effect that waited (input, request) and set its
        // result after the send was force-released writes nothing.
        if(run.arg.owner?.lane.dead) throw new LaneReleasedError()
        run.varChanged = true
        run.chat.scriptstate[stateKey] = value
        if(run.currentChat) run.currentChat.scriptstate = run.chat.scriptstate
        const target = run.ownerChat()
        if(target) target.scriptstate = run.chat.scriptstate
        return true
    }
}
