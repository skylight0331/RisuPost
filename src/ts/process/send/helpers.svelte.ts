// 0.9.0 R3: module helpers of the send pipeline, moved verbatim from
// src/ts/process/index.svelte.ts (exported here for the stage modules).
import type { Chat, character } from "../../storage/database.svelte";
import { pluginV2 } from "../../plugins/pluginRegistry";
import { raceAbort, runAwaitedPluginHook } from "../generationState";
import { DBState } from "../../stores.svelte";
import { serializeForCbsScan } from "../../parser/assetListHydration";
import { prebuiltAssetCommand, getPersonaPrompt } from "../../util";
import { getModuleLorebooks, getModuleTriggers } from "../modules";
import type { OpenAIChat } from "../index.svelte";

export function findMessageIndexByChatId(chat: Chat, chatId?: string){
    if(!chatId){
        return -1
    }

    // The reply is almost always last. Avoid materializing every older
    // message proxy on every phase of output processing.
    const last = chat.message.length - 1
    if (chat.message[last]?.chatId === chatId) return last
    return chat.message.findIndex((message) => message.chatId === chatId)
}

// A chat output listener is told about a finished reply; the reply does not
// depend on it. One that never returns must not keep the chat "generating".
export const CHAT_OUTPUT_LISTENER_LIMIT_MS = 60_000

// After Stop, output scripts on the partial reply get this long to finish.
export const STOP_POSTPROCESS_GRACE_MS = 2000

export async function runChatOutputListeners(char: any, chat: any, characterIndex: number, chatIndex: number, messageIndex: number, signal?: AbortSignal){
    if(pluginV2.chatOutput.size === 0){
        return
    }

    const charSnapshot = $state.snapshot(char)
    const chatSnapshot = $state.snapshot(chat)
    for(const listener of pluginV2.chatOutput){
        if(signal?.aborted) return
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
            await Promise.race([
                raceAbort(runAwaitedPluginHook(() => listener({
                    char: charSnapshot,
                    chat: chatSnapshot,
                    characterIndex,
                    chatIndex,
                    messageIndex,
                })), signal),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(() => reject(new Error(`a chat output listener did not return in ${CHAT_OUTPUT_LISTENER_LIMIT_MS / 1000}s; the reply goes on without it`)), CHAT_OUTPUT_LISTENER_LIMIT_MS)
                }),
            ])
        }
        catch(e) {
            if(signal?.aborted) return
            console.error(e)
        }
        finally {
            clearTimeout(timer)
        }
    }
}

// Text that sendChat feeds to the synchronous parser, serialized so one scan
// covers all of it.
export function promptCbsSources(char:character, chat:Chat):string[] {
    const db = DBState.db
    const sources = [serializeForCbsScan([
        db.mainPrompt, db.jailbreak, db.globalNote, db.descriptionPrefix, db.additionalPrompt, db.promptTemplate,
        char.systemPrompt, char.replaceGlobalNote, char.desc, char.personality, char.scenario,
        char.firstMessage, char.alternateGreetings, char.exampleMessage, char.additionalText, char.depth_prompt,
        char.globalLore, char.triggerscript, chat?.note, chat?.localLore,
        // Injected into the prompt when the character opts in (see the
        // customimageinstruction handling below); it carries {{chardisplayasset}}.
        char.prebuiltAssetCommand ? prebuiltAssetCommand : '',
        getPersonaPrompt(), getModuleLorebooks(), getModuleTriggers(),
    ])]
    // Only the active message text reaches the parser. Avoid a JSON copy
    // of old swipes, generation logs and attachments on every send.
    for (const message of chat?.message ?? []) {
        if (message?.data?.includes('{{')) sources.push(message.data)
    }
    return sources
}

export function systemizeChat(chat:OpenAIChat[]){
    for(let i=0;i<chat.length;i++){
        if(chat[i].role === 'user' || chat[i].role === 'assistant'){
            const attr = chat[i].attr ?? []
            if(chat[i].name?.startsWith('example_')){
                chat[i].content = chat[i].name + ': ' + chat[i].content
            }
            else if(!attr.includes('nameAdded')){
                chat[i].content = chat[i].role + ': ' + chat[i].content
            }
            chat[i].role = 'system'
            delete chat[i].memo
            delete chat[i].name
        }
    }
    return chat
}
