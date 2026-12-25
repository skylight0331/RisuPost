// What plugins register (providers, edit/replacer hooks, V3 provider models),
// read by the model list, request and script code. Its own module since
// 0.9.0 R5 so those readers do not import plugins.svelte.ts / v3.svelte.ts
// (which pull in most of the app). plugins.svelte.ts and apiV3/v3.svelte.ts
// re-export these, so the objects and import paths are unchanged.
import { writable } from "svelte/store";
import { language } from "../../lang";
import type { OpenAIChat } from "../process/index.svelte";
import type { LLMModel } from "../model/types";

export const customProviderStore = writable([] as string[])

export type PluginV2ProviderArgument = {
    prompt_chat: OpenAIChat[]
    frequency_penalty: number
    min_p: number
    presence_penalty: number
    repetition_penalty: number
    top_k: number
    top_p: number
    temperature: number
    mode: string
    max_tokens: number
}

export type PluginV2ProviderOptions = {
    tokenizer?: string
    tokenizerFunc?: (content: string) => number[] | Promise<number[]>
}

export type PluginV2ProviderResult = {
    success: boolean
    content: string | ReadableStream<string>
    // on a failed result, true tells requestChatData not to retry the request
    noRetry?: boolean
}

export type EditFunction = (content: string) => string | null | undefined | Promise<string | null | undefined>
export type ReplacerFunction = (content: OpenAIChat[], type: string) => OpenAIChat[] | Promise<OpenAIChat[]>
export type ChatOutputListenerArg = { char: any, chat: any, characterIndex: number, chatIndex: number, messageIndex: number }
export type ChatOutputListener = (arg: ChatOutputListenerArg) => void | Promise<void>

export const pluginV2 = {
    providers: new Map<string, (arg: PluginV2ProviderArgument, abortSignal?: AbortSignal) => Promise<PluginV2ProviderResult>>(),
    providerOptions: new Map<string, PluginV2ProviderOptions>(),
    editdisplay: new Set<EditFunction>(),
    editoutput: new Set<EditFunction>(),
    editprocess: new Set<EditFunction>(),
    editinput: new Set<EditFunction>(),
    replacerbeforeRequest: new Set<ReplacerFunction>(),
    replacerafterRequest: new Set<(content: string, type: string) => string | Promise<string>>(),
    chatOutput: new Set<ChatOutputListener>(),
    unload: new Set<() => void | Promise<void>>(),
    loaded: false
}

export const customV3ProviderMetaStore:LLMModel[] = []

/** Used by the request code when no V2 provider function is registered: answers "not found". */
export async function pluginProcess(arg: {
    prompt_chat: OpenAIChat,
    temperature: number,
    max_tokens: number,
    presence_penalty: number
    frequency_penalty: number
    bias: { [key: string]: string }
} | {}) {
    return {
        success: false,
        content: language.pluginProviderNotFound
    }
}
