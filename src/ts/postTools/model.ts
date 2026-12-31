import type { ModelModeExtended } from '../process/request/shared'
export type StudioRoute = ModelModeExtended | { staticModel:string } | { staticModelPresetId:string }
import type { ActivityKind } from '../notifications/modelActivity'
import type { Chat, character } from '../storage/databaseTypes'
import { getShownCharacter, getShownChat } from '../storage/database.svelte'
import { withShownScope } from '../process/generationPin'
import { collectStreamingText } from '../process/request/shared'
import { requestChatDataMain } from '../process/request/request'
import { classicModelIdFor, resolveChatModelBinding } from '../process/request/modelPresetBinding'
import { getGenerationModelString } from '../process/models/modelString'
import { getModelInfo } from '../model/modellist'
import type { OpenAIChat } from '../process/index.svelte'

export function isShown(char?: character, chat?: Chat) {
    return char === getShownCharacter() && (!chat || (getShownChat() === chat && !chat._placeholder))
}

/** Match requestChatDataMain's selection without constructing a credential
 * or reading a provider's custom body. The label is only for local display. */
export function studioModel(chat: Chat | undefined, slot: ModelModeExtended = 'submodel') {
    const binding = resolveChatModelBinding(chat, slot)
    if (binding.kind === 'block') return { id: '', label: '' }
    if (binding.kind === 'modelPreset') return { id: 'preset/' + binding.preset.id, label: binding.preset.name }
    const id = classicModelIdFor(binding, slot)
    if (!id) return { id: '', label: '' }
    const label = ['reverse_proxy', 'openrouter', 'nanogpt'].includes(id)
        ? getGenerationModelString(id) : getModelInfo(id).name || id
    return { id: 'classic/' + id, label }
}

export function parseModelJson(result: string): unknown {
    const clean = result.replace(/<(think|thinking|thoughts?|analysis)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
        .trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
    return JSON.parse(clean)
}

// Deliberately dispatch a single auxiliary request. A studio request must
// not run a character's request triggers, chat replacers or MCP actions.
// The configured provider (including a provider plugin) still handles it.
export async function askStudio(char: character | undefined, chat: Chat | undefined, formated: OpenAIChat[],
    signal: AbortSignal, maxTokens = 1600, slot: StudioRoute = 'submodel', kind: ActivityKind = 'illustration') {
    if (signal.aborted || !isShown(char, chat)) throw new DOMException('Cancelled', 'AbortError')
    let response = await withShownScope(() => requestChatDataMain({
        // Only the approved rows may carry names. Even custom Jinja/legacy
        // completions must not infer them from the active chat or persona.
        ...(typeof slot === 'string' ? {} : slot),
        formated, activity: { kind }, promptSpeakers: { user: 'User', char: 'Assistant' }, bias: {}, temperature: .25, maxTokens, tools: [],
        useStreaming: false, noMultiGen: true, extractJson: '',
    }, typeof slot === 'string' ? slot : 'submodel', signal))
    // Provider plugins may stream even for a single, non-streaming tool
    // request. Consume that same response; never replay the prompt.
    if (response.type === 'streaming') {
        if (!isShown(char,chat)) {
            void response.result.cancel().catch(() => {})
            throw new DOMException('Cancelled', 'AbortError')
        }
        response = { type: 'success', result: await collectStreamingText(response.result, signal) }
    }
    if (signal.aborted || !isShown(char, chat)) throw new DOMException('Cancelled', 'AbortError')
    if (response.type === 'fail' && response.result === 'Aborted') throw new DOMException('Cancelled', 'AbortError')
    if (response.type === 'fail') throw new Error(response.result.slice(0, 480))
    if (response.type !== 'success' || !response.result?.trim()) throw new Error('No text response')
    return response.result.trim()
}
