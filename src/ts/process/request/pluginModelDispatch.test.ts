import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelPreset } from 'src/ts/preset/types'

const send = vi.hoisted(() => vi.fn(async () => ({ text: 'from saved preset' })))
vi.mock('src/ts/preset/adapter', async importActual => ({
    ...await importActual<typeof import('src/ts/preset/adapter')>(),
    sendChatRequest: send,
}))
vi.mock('../mcp/mcp', () => ({
    getTools: async () => [], callTool: async () => [],
    encodeToolCall: () => '', decodeToolCall: () => null,
}))

// Request logging and other background app services also share this fetch.
const fetchGuard = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response('offline test', { status: 503 }))
afterAll(() => { fetchGuard.mockRestore() })

const { getDatabase, setDatabase } = await import('../../storage/database.svelte')
const { requestChatDataMain } = await import('./request')
const { pluginV2, customV3ProviderMetaStore } = await import('../../plugins/pluginRegistry')
const { getModelList, LLMModels, LLMFormat, LLMProvider, LLMTokenizer, LLMFlags } = await import('../../model/modellist')

const preset: ModelPreset = {
    id: 'saved', name: 'My preset', createdAt: 1, updatedAt: 1,
    inlineCredential: 'fake', userValues: {},
    profileSnapshot: {
        profileId: 'offline', profileVersion: 1, providerBaseId: 'demo', providerBaseVersion: 1,
        adapterKind: 'openai-compatible', modelId: 'wire-id',
        endpoint: { kind: 'static', url: 'https://offline.invalid/v1/chat/completions' },
        auth: { kind: 'bearer', fields: ['apiKey'] }, schema: [], defaults: {},
        uiSchema: { groups: [], fields: [] }, headerTemplate: {}, capabilities: [],
    },
}
const name = '[PM] 번역 (그룹)'
const id = 'pluginmodel:::' + name
const provider = vi.fn(async () => ({ success: true, content: 'from plugin' }))
const messages = () => ({ formated: [{ role: 'user' as const, content: 'hi' }], bias: {} })

beforeEach(() => {
    setDatabase({} as Parameters<typeof setDatabase>[0])
    const db = getDatabase()
    db.modelPresets = [preset]
    db.aiModel = id
    db.useStreaming = false
    pluginV2.providers.set(name, provider)
    customV3ProviderMetaStore.push({
        id, name, shortName: name, fullName: name, internalID: name,
        provider: LLMProvider.AsIs, format: LLMFormat.Plugin, flags: [LLMFlags.hasFullSystemPrompt],
        parameters: [], tokenizer: LLMTokenizer.Unknown,
    })
})
afterEach(() => {
    pluginV2.providers.delete(name)
    const index = customV3ProviderMetaStore.findIndex(item => item.id === id)
    if (index >= 0) customV3ProviderMetaStore.splice(index, 1)
    vi.clearAllMocks()
})

describe('model dispatch from a V3 plugin', () => {
    it('does not change the static registry when listing live providers', () => {
        for (let i = 0; i < 2; i++) {
            expect(getModelList({ groupedByProvider: false }).filter(model => model.id === id)).toHaveLength(1)
        }
        expect(LLMModels.some(model => model.id === id)).toBe(false)
    })
    it('uses a named PM provider only with plugin calls enabled', async () => {
        const blocked = await requestChatDataMain({ ...messages(), staticModel: id, blockPlugins: true }, 'model')
        expect(blocked.type).toBe('fail')
        expect(provider).not.toHaveBeenCalled()
        const response = await requestChatDataMain({ ...messages(), staticModel: id, blockPlugins: false }, 'model')
        expect(response).toMatchObject({ type: 'success', result: 'from plugin' })
        expect(provider).toHaveBeenCalledTimes(1)
    })
    it('uses the explicit saved preset with its host-side credentials and leaves the chat model intact', async () => {
        const response = await requestChatDataMain({ ...messages(), staticModelPresetId: preset.id }, 'model')
        expect(response).toMatchObject({ type: 'success', model: 'wire-id', result: 'from saved preset' })
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: 'saved' }),
            expect.objectContaining({ messages: expect.any(Array) }), { apiKey: 'fake' })
        expect(getDatabase().aiModel).toBe(id)
        expect(provider).not.toHaveBeenCalled()
    })
    it('never falls back or dispatches a conflicting selection', async () => {
        for (const extra of [{ staticModelPresetId: '' }, { staticModelPresetId: 'gone' },
            { staticModelPresetId: 'saved', staticModel: id }]) {
            const response = await requestChatDataMain({ ...messages(), ...extra }, 'model')
            expect(response).toMatchObject({ type: 'fail', noRetry: true })
        }
        expect(send).not.toHaveBeenCalled()
        expect(provider).not.toHaveBeenCalled()
    })
})
