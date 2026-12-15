// @vitest-environment node
import { describe, test, expect } from 'vitest'
import { sourceOf, sourcesCurrent, locateSources } from '../process/memory/memoryBook'
import type { Chat } from '../storage/databaseTypes'
import { packChatCopy, openChatCopy } from './offlineChat'

const bot = {chaId:'c-1', name:'테스트 대상'}
const role = 'user' as const
function sample(): Chat {
    const row = {role, chatId:'m-1', time:111, data:'private 🎈\nline two\n', swipes: ['다른 대사'], swipeId:0}
    return {
        id:'source', name:'private name', note:'메모', message:[row, {role:'char', chatId:'m-2', data:'안녕', disabled:'allBefore'}],
        localLore:[], bookmarks:['m-1'], bookmarkNames:{'m-1':'첫 대사'},
        postMemory:{ cards:[{kind:'person', id:'c1', sources:[sourceOf(row)], keywords:['나'], updated:1,
            state:'pinned', title:'제목', text:'기억'}], reviewed:{...sourceOf(row),offset:0}, excluded:['m-2'] },
        scriptstate:{ secret: 'not-for-copy' },
        modules:['untrusted module'],
    }
}

describe('encrypted offline copy', () => {
    test('preserves independent references, disabled turns and optional draft without executable or request state', async () => {
        const chat = sample()
        const row = chat.message[0]
        Object.assign(row, {generationInfo:{secret:'remove'}, promptInfo:{secret:'remove'}})
        const draft = { m:'내 초안', t:'번역', files:['private-inlay'] }
        const packed = await packChatCopy(bot,chat,draft)
        const bytes = await packed.file.arrayBuffer()
        expect(new TextDecoder().decode(bytes)).not.toMatch(/private|테스트 대상|내 초안/)
        const {chat:copy, bot:author, draft:restored} = await openChatCopy(bytes, packed.code.toLowerCase().replaceAll('-',' '))
        expect(author).toEqual(bot)
        expect(restored).toEqual({m:draft.m,t:draft.t})
        expect(copy.id).not.toBe(chat.id)
        expect(copy.message[0].data).toBe(row.data)
        expect(copy.message[0].swipes).toEqual(row.swipes)
        expect(copy.message[1].disabled).toBe('allBefore')
        expect(copy.message[0].chatId).not.toBe(row.chatId)
        expect(copy.bookmarkNames[copy.message[0].chatId]).toBe('첫 대사')
        expect(copy.bookmarks).toEqual([copy.message[0].chatId])
        expect(copy.postMemory.excluded).toEqual([copy.message[1].chatId])
        expect(copy.postMemory.reviewed.id).toBe(copy.message[0].chatId)
        const isCurrent = () => sourcesCurrent(copy.postMemory.cards[0],
            locateSources(copy.message,copy.postMemory.cards,copy.postMemory.excluded))
        expect(isCurrent()).toBe(false) // still hidden by allBefore
        copy.message[1].disabled = false
        expect(isCurrent()).toBe(true)
        expect(row.chatId).toBe('m-1')
        expect(JSON.stringify(copy)).not.toMatch(/secret|untrusted module|not-for-copy/)
        const again = await openChatCopy(bytes, packed.code)
        expect(again.chat.id).not.toBe(copy.id)
        expect(again.chat.message[0].chatId).not.toBe(copy.message[0].chatId)
    })

    test('authenticates the header, key, IV and payload, uses a new key for every copy', async () => {
        const a = await packChatCopy(bot,sample())
        const b = await packChatCopy(bot,sample())
        expect(a.code).not.toBe(b.code)
        const bytes = await a.file.arrayBuffer()
        await expect(openChatCopy(bytes,b.code)).rejects.toThrow()
        await expect(openChatCopy(bytes,'')).rejects.toThrow()
        await expect(openChatCopy(bytes.slice(0,12),a.code)).rejects.toThrow()
        for (const n of [0,18,55,bytes.byteLength-1]) {
            const damaged = bytes.slice(0)
            new Uint8Array(damaged)[n] ^= 1
            await expect(openChatCopy(damaged, a.code)).rejects.toThrow()
        }
    })

    test('refuses ambiguous sources, unfinished generations and cancelled work', async () => {
        const chat = sample()
        await expect(packChatCopy(bot,{...chat,isStreaming:true})).rejects.toThrow()
        await expect(packChatCopy(bot,chat,undefined,AbortSignal.abort())).rejects.toThrow()
        chat.message[1].chatId = 'm-1'
        await expect(packChatCopy(bot,chat)).rejects.toThrow()
    })

    test('assigns independent ids to older messages without a source id on each import', async () => {
        const chat = sample()
        chat.message.push({role, data:'older'}, {role, data:'oldest'})
        const copy = await packChatCopy(bot, chat)
        const bytes = await copy.file.arrayBuffer()
        const a = await openChatCopy(bytes, copy.code)
        const b = await openChatCopy(bytes, copy.code)
        const ids = [...a.chat.message, ...b.chat.message].map(m => m.chatId)
        expect(ids.every(Boolean)).toBe(true)
        expect(new Set(ids).size).toBe(ids.length)
        expect(a.chat.bookmarks).toEqual([a.chat.message[0].chatId])
        expect(b.chat.bookmarks).toEqual([b.chat.message[0].chatId])
    })

    test('crosses multiple UTF-8 chunks and carries no draft by default', async () => {
        const chat = sample()
        chat.message.push(...Array.from({length:3000}, (_,i)=>({role, data:'여러 문장.\n'.repeat(50)+i,chatId:'other'+i})))
        const {file,code} = await packChatCopy(bot,chat)
        const restored = await openChatCopy(await file.arrayBuffer(),code)
        expect(restored.chat.message.length).toBe(chat.message.length)
        expect(restored.chat.message.at(-1).data).toEqual(chat.message.at(-1).data)
        expect(restored.draft).toBeUndefined()
    })
})
