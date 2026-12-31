import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chat, character } from '../storage/databaseTypes'
import type { OpenAIChat } from '../process/index.svelte'
import type { RequestDataArgumentExtended } from '../process/request/request'
import { askStudio } from './model'
import { applyChatTemplate } from '../process/templates/chatTemplate'
import { stringlizeNAIChat } from '../process/models/nai'
import { getStopStrings, stringlizeAINChat, unstringlizeChat } from '../process/stringlize'

const ctx = vi.hoisted(() => ({
    char: { name: 'privateBot' } as character, chat: { id: 'local' } as Chat,
    dispatch: vi.fn<(arg: RequestDataArgumentExtended) => Promise<{ type: string, result: string | ReadableStream<Record<string,string>> }>>(),
    getUserName: vi.fn(() => 'privatePersona'),
    current: vi.fn(() => ({ name: 'privateBot' })),
}))
vi.mock('../storage/database.svelte', () => ({
    getShownCharacter: () => ctx.char, getShownChat: () => ctx.chat,
    getCurrentCharacter: ctx.current,
    getDatabase: () => ({
        username: 'privateProfile', ooba: { formating: { userPrefix: 'privatePrefix' } },
        NAIappendName: true, NAIsettings: { seperator: '\n', starter: '' },
        instructChatTemplate: 'jinja', JinjaTemplate: '{{ risu_char }}|{{ risu_user }}|{{ messages[0].content }}',
    }),
}))
vi.mock('../util', () => ({ getUserName: ctx.getUserName }))
vi.mock('../process/generationPin', () => ({ withShownScope: (fn: () => unknown) => fn() }))
vi.mock('../process/request/request', () => ({ requestChatDataMain: ctx.dispatch }))
vi.mock('../process/request/modelPresetBinding', () => ({}))
vi.mock('../process/models/modelString', () => ({}))
vi.mock('../model/modellist', () => ({}))

describe('auxiliary tool prompt privacy', () => {
    const messages: OpenAIChat[] = [{ role: 'user', content: '"Guide"' }]
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubGlobal('safeStructuredClone', structuredClone)
        ctx.dispatch.mockResolvedValue({ type: 'success', result: 'OK' })
    })
    afterEach(() => { vi.unstubAllGlobals() })

    it('keeps chat selection for routing but does not hand the character or implicit names to completions', async () => {
        const answer = await askStudio(ctx.char, ctx.chat, messages, new AbortController().signal)
        expect(answer).toBe('OK')
        const [args] = ctx.dispatch.mock.calls[0]
        expect(args.currentChar).toBeUndefined()
        expect(args.tools).toEqual([])
        expect(args.formated).toEqual(messages)
        const speakers = args.promptSpeakers!
        expect(applyChatTemplate(messages, { speakers })).toBe('Assistant|User|"Guide"')
        expect(stringlizeNAIChat(messages, speakers.char, false, speakers.user)).toBe('User: "Guide"\nAssistant:')
        expect(stringlizeAINChat(messages, speakers.char, false, speakers.user)).toBe('User 「Guide」\n\nAssistant 「')
        expect(getStopStrings(false, speakers.user).join()).not.toContain('private')
        expect(unstringlizeChat('privatePersona: answer', messages, speakers.char, speakers.user)).toBe('privatePersona: answer')
        expect(ctx.getUserName).not.toHaveBeenCalled()
        expect(ctx.current).not.toHaveBeenCalled()
    })

    it('preserves normal chat templates, prefixes and stopping behavior', () => {
        expect(applyChatTemplate(messages)).toBe('privateBot|privatePersona|"Guide"')
        expect(getStopStrings()).toEqual(expect.arrayContaining(['privatePrefix', 'privateProfile:']))
        expect(stringlizeNAIChat(messages, 'bot', false)).toBe('privatePersona: "Guide"\nbot:')
        expect(unstringlizeChat('first privatePersona: second', messages, 'bot')).toBe('first')
    })

    it('drains a streaming provider once and uses its complete text for tools', async () => {
        const body=new ReadableStream<Record<string,string>>({start(c){
            c.enqueue({__trace:'ignore',answer:'{"sc'})
            c.enqueue({answer:'{"scenes":[]}'})
            c.close()
        }})
        ctx.dispatch.mockResolvedValue({type:'streaming',result:body})
        const answer=await askStudio(ctx.char,ctx.chat,messages,new AbortController().signal,1000,'submodel','vn')
        expect(answer).toBe('{"scenes":[]}')
        expect(ctx.dispatch).toHaveBeenCalledTimes(1)
        expect(ctx.dispatch.mock.calls[0][0].activity).toEqual({kind:'vn'})
        expect(body.locked).toBe(false)
    })

    it('does not send a stale request after changing chats', async () => {
        await expect(askStudio(ctx.char, { ...ctx.chat }, messages, new AbortController().signal)).rejects.toMatchObject({ name: 'AbortError' })
        expect(ctx.dispatch).not.toHaveBeenCalled()
    })
})
