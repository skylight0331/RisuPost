import { asBuffer } from 'src/ts/util';
import { getChatVar, getChatVarOf, getGlobalChatVar, setChatVar, setChatVarOf } from "../parser/chatVar.svelte";
import { type simpleCharacterArgument, risuChatParser } from "../parser/parser.svelte";
import { hasher } from "../hasher";
// Types only: the engine (wasmoon, ~150 KB of JS) is loaded the first time a Lua script runs.
import type { LuaEngine, LuaFactory } from "wasmoon";
// The Lua engine's wasm ships with the app (same file as the installed wasmoon version).
// Without an explicit URL, wasmoon fetches it from unpkg.com, so Lua triggers failed offline.
import luaWasmUrl from "wasmoon/dist/glue.wasm?url";
import { getCurrentCharacter, getCurrentChat, getShownCharacter, getShownChat, getDatabase, setDatabase, type Chat, type character, type triggerscript } from "../storage/database.svelte";
import { get } from "svelte/store";
import { ReloadChatPointer, ReloadGUIPointer } from "../stores.svelte";
import { activeCharIndex, activeChatIndexOf, enterScriptRun, exitScriptRun, type Lane, type LaneHold, LaneReleasedError, withCharacterScope, withChatScope, withSendScope, withShownScope } from "./generationPin";
import { alertSelect, alertError, alertInput, alertNormal, alertConfirm } from "../alert";
import { HypaProcesser } from "./memory/hypamemory";
import { generateAIImage, type ImageGenerationOptions } from "./stableDiff";
import { writeInlayImage, getInlayAsset } from "./files/inlays";
import type { OpenAIChat, MultiModal } from "./index.svelte";
import { requestChatData, type StreamResponseChunk } from "./request/request";
import { v4 } from "uuid";
import { getModuleLorebooks, getModuleTriggers } from "./modules";
import { Mutex } from "../mutex";
import { tokenize } from "../tokenizer";
import { fetchNative, readImage } from "../globalApi.svelte";
import { loadLoreBookV3Prompt } from './lorebook.svelte';
import { getPersonaPrompt, getUserName, getUserIcon } from '../util';
import { registerMemoryTrimHook } from '../memoryTrim';
let luaFactory:LuaFactory
let ScriptingSafeIds = new Set<string>()
let ScriptingEditDisplayIds = new Set<string>()
let ScriptingLowLevelIds = new Set<string>()
let lastRequestResetTime = 0
let lastRequestsCount = 0

// Wasmoon copies plain arrays into one-based Lua tables. Send only public
// fields, never the live messages. Keep the JSON bridge for direct *Main
// callers and for embedded NULs (lua_pushstring would truncate them).
function chatRows(chat: Chat, start = 0, count = Infinity) {
    const length = chat.message.length
    const index = Math.trunc(start) || 0
    const from = index < 0 ? Math.max(0, length + index) : Math.min(index, length)
    const end = Math.min(length, from + Math.max(0, Math.floor(count) || 0))
    const rows: { role: string, data: string, time: number }[] = []
    for (let i = from; i < end; i++) {
        const { role, data, time } = chat.message[i]
        rows.push({ role, data, time: time ?? 0 })
    }
    return rows
}

interface BasicScriptingEngineState {
    character?: character | simpleCharacterArgument
    code?: string;
    mutex: Mutex;
    inUse?: number;
    chat?: Chat;
    setVar?: (key:string, value:string) => boolean|void,
    getVar?: (key:string) => string,
    /**
     * Module that owns the currently running script, for per-module model
     * binding (db.moduleModelBindings). Engines are cached per `mode`, so this
     * is re-assigned on every run alongside chat/setVar/getVar — safe because
     * the whole run is held under `mutex.runExclusive`.
     */
    moduleId?: string,
    /**
     * Character the running script belongs to (re-assigned per run, like
     * chat). The Lua API reads and writes this character, found by id: the
     * screen may show another one meanwhile (0.7.2: a reply keeps generating
     * while the user opens another bot).
     */
    chaId?: string,
}

/** Index of the running script's character; the current one as a fallback. */
function scriptCharIndex(state: BasicScriptingEngineState): number {
    const chars = getDatabase().characters ?? []
    if (state.chaId) {
        const found = chars.findIndex((c) => c?.chaId === state.chaId)
        if (found !== -1) return found
    }
    return activeCharIndex()
}

/**
 * The running script's chat in the database: its character and that chat's
 * index, found by the chat's id (the script may run for a chat that is not
 * "the current" one: a button on screen while a reply generates elsewhere,
 * or the screen's display script).
 */
function scriptChatTarget(state: BasicScriptingEngineState): { charIndex: number, chatIndex: number } | null {
    const chars = getDatabase().characters ?? []
    const charIndex = scriptCharIndex(state)
    const chatId = state.chat?.id
    if (chatId) {
        const own = chars[charIndex]?.chats?.findIndex((c) => c?.id === chatId) ?? -1
        if (own !== -1) return { charIndex, chatIndex: own }
        for (let i = 0; i < chars.length; i++) {
            const j = chars[i]?.chats?.findIndex((c) => c?.id === chatId) ?? -1
            if (j !== -1) return { charIndex: i, chatIndex: j }
        }
        return null
    }
    const c = chars[charIndex]
    return c ? { charIndex, chatIndex: activeChatIndexOf(c) } : null
}

/** Runs synchronous `fn` with "current" meaning the running script's chat. */
function inScriptChat<T>(state: BasicScriptingEngineState, fn: () => T): T {
    const target = scriptChatTarget(state)
    return target ? withCharacterScope(target.charIndex, fn, target.chatIndex) : fn()
}

interface LuaScriptingEngineState extends BasicScriptingEngineState {
    editListeners?: Set<string>;
    engine?: LuaEngine;
    type: 'lua';
}

interface PythonScriptingEngineState extends BasicScriptingEngineState {
    pyodide?: PyodideContext
    type: 'py';
}

type ScriptingEngineState = LuaScriptingEngineState | PythonScriptingEngineState;

// Bounded LRU cache of Lua/Py engines keyed by `(type, mode, codeHash)` so
// characters + multiple enabled modules with Lua triggers no longer destroy
// and recreate each other's Wasmoon WASM VM on every rendered message.
let ScriptingEngines = new Map<string, ScriptingEngineState>()
const MAX_SCRIPTING_ENGINES = 16
// Tracks `(mode, codeHash)` pairs whose Lua code registered no edit listener
// for `mode`, so `runLuaEditTrigger` can skip them in O(1) without touching a VM.
const noEditListenerKeys = new Set<string>()
const MAX_NO_EDIT_LISTENER_KEYS = 256
let luaFactoryPromise: Promise<void> | null = null;
let pendingEngineCreations = new Map<string, Promise<ScriptingEngineState>>();

function fastCodeKey(code: string): string {
    let h1 = 0x811c9dc5
    let h2 = 0x9e3779b9
    for (let i = 0; i < code.length; i++) {
        const c = code.charCodeAt(i)
        h1 = Math.imul(h1 ^ c, 0x01000193)
        h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b)
    }
    return `${code.length}:${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`
}

function closeEngineState(state: ScriptingEngineState) {
    try {
        if (state.type === 'lua') {
            state.engine?.global.close()
            state.engine = undefined
            state.editListeners = undefined
        } else {
            state.pyodide?.close()
            state.pyodide = undefined
        }
        state.code = undefined
    } catch { /* ignore teardown errors */ }
}

function evictIdleEngines(targetMax: number) {
    for (const [k, state] of ScriptingEngines) {
        if (ScriptingEngines.size <= targetMax) break
        if ((state.inUse ?? 0) > 0) continue
        ScriptingEngines.delete(k)
        closeEngineState(state)
    }
}

registerMemoryTrimHook(() => {
    evictIdleEngines(2)
    if (noEditListenerKeys.size > MAX_NO_EDIT_LISTENER_KEYS) {
        noEditListenerKeys.clear()
    }
})

export async function runScripted(code:string, arg:{
    char?:character|simpleCharacterArgument,
    chat?:Chat
    data?: string|OpenAIChat[],
    setVar?: (key:string, value:string) => boolean|void,
    getVar?: (key:string) => string,
    lowLevelAccess?: boolean,
    meta?: object,
    mode?: string,
    type?: 'lua'|'py',
    moduleId?: string,
    /** The send this script runs for (see processScriptFull): its chat, its
     *  variables and its count, whichever send holds the send lock. */
    owner?: LaneHold
}){
    const type: 'lua'|'py' = arg.type ?? 'lua'
    const owner = arg.owner
    const stillOwner = () => { if(owner?.lane.dead) throw new LaneReleasedError() }
    stillOwner()
    const char = arg.char ?? (owner ? withSendScope(owner, () => getCurrentCharacter()) : getCurrentCharacter())
    const data = arg.data ?? ''
    // With an owner, the default variables are that send's chat's, found
    // again by id at each call; none are written once it was force-released.
    const ownedVar = <T>(fn: () => T, fallback: T): T => {
        try { return withSendScope(owner!, fn) }
        catch(e){ if(e instanceof LaneReleasedError) return fallback; throw e }
    }
    const setVar = arg.setVar ?? (owner ? ((key:string, value:string) => ownedVar(() => setChatVar(key, value), false)) : setChatVar)
    const getVar = arg.getVar ?? (owner ? ((key:string) => ownedVar(() => getChatVar(key), 'null')) : getChatVar)
    const meta = arg.meta ?? {}
    const mode = arg.mode ?? 'manual'

    let chat = arg.chat ?? (owner ? withSendScope(owner, () => getCurrentChat()) : getCurrentChat())
    let stopSending = false
    let lowLevelAccess = arg.lowLevelAccess ?? false

    if(type === 'lua'){
        await ensureLuaFactory()
        stillOwner()
    }
    let ScriptingEngineState = await getOrCreateEngineState(mode, type, code);
    stillOwner()

    // Counted while it runs: a send must not let the send lock go meanwhile
    // (generationPin.yieldLane; the engine of this mode is shared).
    ScriptingEngineState.inUse = (ScriptingEngineState.inUse ?? 0) + 1
    const accessKey = v4()
    try {
    return await ScriptingEngineState.mutex.runExclusive(() => countScriptRun(async (lane) => {
        // Waited for the engine: the send may have been force-released meanwhile.
        stillOwner()
        ScriptingEngineState.moduleId = arg.moduleId
        ScriptingEngineState.character = char
        ScriptingEngineState.chat = chat
        ScriptingEngineState.chaId = (char as character)?.chaId
        // A script of a send that Stop force-released may still finish: a
        // variable write through "the current chat" would then land in
        // another chat (generationPin), so it is dropped. The send is the
        // owner the caller names; without one, the send holding the lock
        // when the script started (a caller's own setVar writes where it says).
        ScriptingEngineState.setVar = owner ? ((key: string, value: string) => owner.lane.dead ? false : setVar(key, value))
            : (lane && !arg.setVar) ? ((key: string, value: string) => lane.dead ? false : setVar(key, value))
            : setVar
        ScriptingEngineState.getVar = getVar
        if (code !== ScriptingEngineState.code) {
            let declareAPI:(name: string, func:Function) => void

            if(ScriptingEngineState.type === 'lua'){
                console.log('Creating new Lua engine for mode:', mode)
                ScriptingEngineState.engine?.global.close()
                ScriptingEngineState.code = undefined
                ScriptingEngineState.engine = await luaFactory.createEngine({injectObjects: true, enableProxy: false})
                const luaEngine = ScriptingEngineState.engine
                const editListeners = new Set<string>()
                ScriptingEngineState.editListeners = editListeners
                luaEngine.global.set('__registerEditListener', (eventType: string) => {
                    editListeners.add(eventType)
                })
                declareAPI = (name:string, func:Function) => {
                    luaEngine.global.set(name, func)
                }
            }
            if(ScriptingEngineState.type === 'py'){
                console.log('Creating new Pyodide context for mode:', mode)
                ScriptingEngineState.pyodide?.close()
                ScriptingEngineState.pyodide = new PyodideContext()
                declareAPI = (name:string, func:Function) => {
                    ScriptingEngineState.pyodide?.declareAPI(name, func as any)
                }
            }
            declareAPI('getChatVar', (id:string,key:string) => {
                return ScriptingEngineState.getVar(key)
            })
            declareAPI('setChatVar', (id:string,key:string, value:string) => {
                if(!ScriptingSafeIds.has(id) && !ScriptingEditDisplayIds.has(id)){
                    return
                }
                ScriptingEngineState.setVar(key, value)
            })
            declareAPI('setChatVarChanged', (id:string,key:string, value:string) => {
                if(!ScriptingSafeIds.has(id) && !ScriptingEditDisplayIds.has(id)){
                    return
                }
                if(ScriptingEngineState.setVar(key, value) === true){
                    return true
                }
            })
            declareAPI('getGlobalVar', (id:string, key:string) => {
                return getGlobalChatVar(key)
            })
            declareAPI('stopChat', (id:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                stopSending = true
            })
            declareAPI('alertError', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                alertError(value)
            })
            declareAPI('alertNormal', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                alertNormal(value)
            })
            declareAPI('alertInput', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return alertInput(value)
            })
            declareAPI('alertSelect', (id:string, value:string[]) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return alertSelect(value)
            })
            declareAPI('alertConfirm', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return alertConfirm(value).then(res => res ? true : false)
            })

            declareAPI('getChatMain', (id:string, index:number) => {
                const chat = ScriptingEngineState.chat.message.at(index)
                if(!chat){
                    return JSON.stringify(null)
                }
                const data = {
                    role: chat.role,
                    data: chat.data,
                    time: chat.time ?? 0
                }
                return JSON.stringify(data)
            })

            declareAPI('getChatData', (id:string, index:number) => {
                const chat = ScriptingEngineState.chat.message.at(index)
                return chat?.data ?? ''
            })

            declareAPI('getChatRole', (id:string, index:number) => {
                const chat = ScriptingEngineState.chat.message.at(index)
                return chat?.role ?? ''
            })

            declareAPI('getRecentChatsMain', (id:string, count:number) => {
                const safeCount = Math.max(0, Math.floor(count || 0))
                return JSON.stringify(chatRows(ScriptingEngineState.chat, -safeCount, safeCount))
            })

            if (ScriptingEngineState.type === 'lua') {
                declareAPI('__getChatRows', (_id: string, start?: number, count?: number) => {
                    const rows = chatRows(ScriptingEngineState.chat, start, count)
                    if (rows.some(row => typeof row.data !== 'string' || row.data.includes('\0')
                        || typeof row.role !== 'string' || row.role.includes('\0') || !Number.isFinite(row.time))) {
                        return JSON.stringify(rows)
                    }
                    return rows
                })
            }

            declareAPI('setChat', (id:string, index:number, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const message = ScriptingEngineState.chat.message?.at(index)
                if(message){
                    message.data = value ?? ''
                }
            })
            declareAPI('setChatRole', (id:string, index:number, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const message = ScriptingEngineState.chat.message?.at(index)
                if(message){
                    message.role = value === 'user' ? 'user' : 'char'
                }
            })
            declareAPI('cutChat', (id:string, start:number, end:number) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                ScriptingEngineState.chat.message = ScriptingEngineState.chat.message.slice(start,end)
            })
            declareAPI('removeChat', (id:string, index:number) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                ScriptingEngineState.chat.message.splice(index, 1)
            })
            declareAPI('addChat', (id:string, role:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                let roleData:'user'|'char' = role === 'user' ? 'user' : 'char'
                ScriptingEngineState.chat.message.push({role: roleData, data: value ?? ''})
            })
            declareAPI('insertChat', (id:string, index:number, role:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                let roleData:'user'|'char' = role === 'user' ? 'user' : 'char'
                ScriptingEngineState.chat.message.splice(index, 0, {role: roleData, data: value ?? ''})
            })

            declareAPI('getTokens', async (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return await tokenize(value)
            })

            declareAPI('getChatLength', (id:string) => {
                return ScriptingEngineState.chat.message.length
            })

            declareAPI('getFullChatMain', (id:string) => {
                return JSON.stringify(chatRows(ScriptingEngineState.chat))
            })

            declareAPI('sleep', (id:string, time:number) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return new Promise((resolve) => {
                    setTimeout(() => {
                        resolve(true)
                    }, time)
                })
            })

            declareAPI('cbs', (value) => {
                return inScriptChat(ScriptingEngineState, () => risuChatParser(value, { chara: getDatabase().characters[scriptCharIndex(ScriptingEngineState)] ?? getCurrentCharacter() }))
            })
            
            declareAPI('setFullChatMain', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const realValue = JSON.parse(value)
                const previousMessages = ScriptingEngineState.chat.message

                ScriptingEngineState.chat.message = realValue.map((v, index) => {
                    return {
                        ...previousMessages[index],
                        role: v.role,
                        data: v.data
                    }
                })
            })

            declareAPI('logMain', (value:string) => {
                console.log(JSON.parse(value))
            })

            declareAPI('reloadDisplay', (id:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                ReloadGUIPointer.set(get(ReloadGUIPointer) + 1)
            })

            declareAPI('reloadChat', (id: string, index: number) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                ReloadChatPointer.update((v) => {
                    v[index] = (v[index] ?? 0) + 1
                    return v
                })
            })

            //Low Level Access
            declareAPI('similarity', async (id:string, source:string, value:string[]) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                const processer = new HypaProcesser()
                await processer.addText(value)
                return await processer.similaritySearch(source)
            })

            declareAPI('request', async (id:string, url:string) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }

                if(lastRequestResetTime + 60000 < Date.now()){
                    lastRequestsCount = 0
                    lastRequestResetTime = Date.now()
                }
                
                if(lastRequestsCount > 5){
                    return JSON.stringify({
                        status: 429,
                        data: 'Too many requests. you can request 5 times per minute'
                    })
                }

                lastRequestsCount++

                try {
                    //for security and other reasons, only get request in 120 char is allowed
                    if(url.length > 120){
                        return JSON.stringify({
                            status: 413,
                            data: 'URL to large. max is 120 characters'
                        })
                    }

                    if(!url.startsWith('https://')){
                        return JSON.stringify({
                            status: 400,
                            data: "Only https requests are allowed"
                        })
                    }

                    const bannedURL = [
                        "https://realm.risuai.net",
                        "https://risuai.net",
                        "https://risuai.xyz"
                    ]

                    for(const burl of bannedURL){

                        if(url.startsWith(burl)){
                            return JSON.stringify({
                                status: 400,
                                data: "request to " + url + ' is not allowed'
                            })
                        }
                    }

                    //browser fetch
                    const d = await fetchNative(url, {
                        method: "GET"
                    })
                    const text = await d.text()
                    return JSON.stringify({
                        status: d.status,
                        data: text
                    })

                } catch (error) {
                    return JSON.stringify({
                        status: 400,
                        data: 'internal error'
                    })
                }
            })

            declareAPI('generateImage', async (id:string, value:string, negValue:string = '', options?:ImageGenerationOptions) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                const orientation = options?.orientation
                if(orientation !== undefined && orientation !== 'landscape' && orientation !== 'portrait'){
                    return 'Error: Image orientation must be landscape or portrait, received ' + orientation
                }

                const gen = await generateAIImage(value, ScriptingEngineState.character as character, negValue, 'inlay', options)
                if(!gen){
                    return 'Error: Image generation failed'
                }
                const imgHTML = new Image()
                imgHTML.src = gen
                const inlay = await writeInlayImage(imgHTML)
                return `{{inlay::${inlay}}}`
            })

            declareAPI('getCharacterImageMain', async (id:string) => {
                try {
                    const db = getDatabase()
                    const selectedChar = scriptCharIndex(ScriptingEngineState)

                    if (selectedChar < 0 || selectedChar >= db.characters.length) {
                        return ''
                    }

                    const character = db.characters[selectedChar]
                    
                    if (!character || !character.image) {
                        return ''
                    }
                    
                    const img = await readImage(character.image)
                    const imgObj = new Image()
                    const extention = character.image.split('.').at(-1)

                    const blobUrl = URL.createObjectURL(new Blob([asBuffer(img)], {type: `image/${extention}`}))
                    imgObj.src = blobUrl

                    let imgid: string | null = null
                    try {
                        imgid = await writeInlayImage(imgObj, { name: character.image, ext: extention, id: character.image})
                    } finally {
                        URL.revokeObjectURL(blobUrl)
                    }

                    if (imgid) {
                        return `{{inlayed::${imgid}}}`
                    }
                    console.warn('Failed to create character image inlay')
                    return ''
                } catch (error) {
                    console.error('Error in getCharacterImageMain:', error)
                    return ''
                }
            })

            declareAPI('getPersonaImageMain', async (id:string) => {
                try {
                    const icon = inScriptChat(ScriptingEngineState, () => getUserIcon())

                    if(!icon) {
                        return ''
                    }

                    const img = await readImage(icon)
                    const imgObj = new Image()
                    const extention = icon.split('.').at(-1)

                    const blobUrl = URL.createObjectURL(new Blob([asBuffer(img)], {type: `image/${extention}`}))
                    imgObj.src = blobUrl

                    let imgid: string | null = null
                    try {
                        imgid = await writeInlayImage(imgObj, { name: icon, ext: extention, id: icon})
                    } finally {
                        URL.revokeObjectURL(blobUrl)
                    }

                    if (imgid) {
                        return `{{inlayed::${imgid}}}`
                    }
                    
                    console.warn('Failed to create character image inlay')
                    return ''
                } catch (error) {
                    console.error('Error in getCharacterImageMain:', error)
                    return ''
                }
            })

            declareAPI('hash', async (id:string, value:string) => {
                return await hasher(new TextEncoder().encode(value))
            })

            const parseLuaOptions = (optionsStr?: string) => {
                if (!optionsStr) {
                    return {};
                }
                try {
                    const parsed = JSON.parse(optionsStr);
                    return parsed && typeof parsed === 'object' ? parsed : {};
                } catch {
                    return {};
                }
            };

            const collectLuaStreamText = async (stream: ReadableStream<StreamResponseChunk>) => {
                const reader = stream.getReader();
                let text = '';
                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        if (value && typeof value['0'] === 'string') {
                            text = value['0'];
                        }
                    }
                } finally {
                    reader.releaseLock();
                }
                return text;
            };

            declareAPI('LLMMain', async (id:string, promptStr:string, useMultimodal: boolean = false, optionsStr?: string) => {
                let prompt:{
                    role: string,
                    content: string
                }[] = JSON.parse(promptStr)
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                let promptbody:OpenAIChat[] = prompt.map((dict) => {
                    let role:'system'|'user'|'assistant' = 'assistant'
                    switch(dict['role']){
                        case 'system':
                        case 'sys':
                            role = 'system'
                            break
                        case 'user':
                            role = 'user'
                            break
                        case 'assistant':
                        case 'bot':
                        case 'char':{
                            role = 'assistant'
                            break
                        }
                    }

                    return {
                        content: dict['content'] ?? '',
                        role: role,
                    }
                })

                if(useMultimodal) {
                    for(const msg of promptbody) {
                        const inlays:string[] = []
                        msg.content = msg.content.replace(/{{(inlay|inlayed|inlayeddata)::(.+?)}}/g, (
                            match: string,
                            p1: string,
                            p2: string
                        ) => {
                            if(msg.role === 'assistant') {
                                if(p2 && p1 === 'inlayeddata') {
                                    inlays.push(p2)
                                }
                            }
                            else {
                                if(p2) {
                                    inlays.push(p2)
                                }
                            }
                            return ''
                        })
                        
                        const multimodals: MultiModal[] = []
                        for(const inlay of inlays) {
                            const inlayData = await getInlayAsset(inlay)
                            multimodals.push({
                                type: inlayData?.type,
                                base64: inlayData?.data,
                                width: inlayData?.width,
                                height: inlayData?.height
                            })
                        }

                        msg.multimodals = multimodals.length > 0 ? multimodals : undefined
                    }
                }

                const options = parseLuaOptions(optionsStr) as { streaming?: boolean }
                const result = await requestChatData({
                    formated: promptbody,
                    bias: {},
                    useStreaming: options.streaming === true,
                    forceStreaming: options.streaming === true,
                    noMultiGen: true,
                    moduleId: ScriptingEngineState.moduleId,
                }, 'model')

                if(result.type === 'fail'){
                    return JSON.stringify({
                        success: false,
                        result: 'Error: ' + result.result
                    })
                }

                if(result.type === 'streaming'){
                    try {
                        return JSON.stringify({
                            success: true,
                            result: await collectLuaStreamText(result.result)
                        })
                    } catch (error) {
                        return JSON.stringify({
                            success: false,
                            result: 'Error: ' + error
                        })
                    }
                }

                if(result.type === 'multiline'){
                    return JSON.stringify({
                        success: false,
                        result: result.result
                    })
                }

                return JSON.stringify({
                    success: true,
                    result: result.result
                })
            })

            declareAPI('simpleLLM', async (id:string, prompt:string) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                const result = await requestChatData({
                    formated: [{
                        role: 'user',
                        content: prompt
                    }],
                    bias: {},
                    useStreaming: false,
                    noMultiGen: true,
                    moduleId: ScriptingEngineState.moduleId,
                }, 'model')

                if(result.type === 'fail'){
                    return {
                        success: false,
                        result: 'Error: ' + result.result
                    }
                }

                if(result.type === 'streaming' || result.type === 'multiline'){
                    return {
                        success: false,
                        result: result.result
                    }
                }

                return {
                    success: true,
                    result: result.result
                }
            })
            
            declareAPI('getName', (id:string) => {
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                const char = db.characters[selectedChar]
                return char.name
            })

            declareAPI('setName', (id:string, name:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                if(typeof name !== 'string'){
                    throw('Invalid data type')
                }
                db.characters[selectedChar].name = name
            })

            declareAPI('getDescription', (id:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                const char = db.characters[selectedChar]
                return char.desc
            })

            declareAPI('setDescription', (id:string, desc:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                const char =db.characters[selectedChar]
                if(typeof desc !== 'string'){
                    throw('Invalid data type')
                }
                char.desc = desc
                db.characters[selectedChar] = char
            })

            declareAPI('getCharacterFirstMessage', (id:string, index?:number) => {
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                const char = db.characters[selectedChar]
                // index: -1 for the first message, 0.. for alternate greetings
                if(index === undefined || index === null || index === -1){
                    return char.firstMessage
                }
                return char.alternateGreetings?.[index] ?? ''
            })

            declareAPI('setCharacterFirstMessage', (id:string, data:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                const char = db.characters[selectedChar]
                if(typeof data !== 'string'){
                    return false
                }
                char.firstMessage = data
                db.characters[selectedChar] = char
                return true
            })

            declareAPI('getPersonaName', (id:string) => {
                return inScriptChat(ScriptingEngineState, () => getUserName())
            })

            declareAPI('getPersonaDescription', (id:string) => {
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                const char = db.characters[selectedChar]

                return inScriptChat(ScriptingEngineState, () => risuChatParser(getPersonaPrompt(), { chara: char }))
            })

            declareAPI('getAuthorsNote', (id:string) => {
                return ScriptingEngineState.chat?.note ?? ''
            })

            declareAPI('getBackgroundEmbedding', (id:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                const char = db.characters[selectedChar]
                return char.backgroundHTML
            })

            declareAPI('setBackgroundEmbedding', (id:string, data:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const db = getDatabase()
                const selectedChar = scriptCharIndex(ScriptingEngineState)
                if(typeof data !== 'string'){
                    return false
                }
                db.characters[selectedChar].backgroundHTML = data
                return true
            })

            // Lore books
            declareAPI('getLoreBooksMain', (id:string, search:string) => {
                const db = getDatabase()
                const selectedChar = db.characters[scriptCharIndex(ScriptingEngineState)]
                if (selectedChar.type !== 'character') {
                    return
                }

                const loreSources = [
                    (ScriptingEngineState.chat ?? selectedChar.chats[activeChatIndexOf(selectedChar)])?.localLore ?? [],
                    selectedChar.globalLore,
                    inScriptChat(ScriptingEngineState, () => getModuleLorebooks())
                ]

                const found = []
                for (const source of loreSources) {
                    for (const b of source) {
                        if (b.comment === search) {
                            found.push({ ...b, content: inScriptChat(ScriptingEngineState, () => risuChatParser(b.content, { chara: selectedChar })) })
                        }
                    }
                }

                return JSON.stringify(found)
            })

            type upsertLoreBookOptions = {
                alwaysActive?: boolean
                insertOrder?: number
                key?: string
                secondKey?: string
                regex?: boolean
            }

            declareAPI('upsertLocalLoreBook', (id:string, name:string, content:string, options:upsertLoreBookOptions) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }

                if (char.type !== 'character') {
                    return
                }

                const {
                    alwaysActive = false,
                    insertOrder = 100,
                    key = '',
                    regex = false,
                    secondKey = '',
                } = options

                // The script's own chat in the database (not the screen's).
                const owner = getDatabase().characters[scriptCharIndex(ScriptingEngineState)]
                const runningChatId = ScriptingEngineState.chat?.id
                const currentChat = (runningChatId ? owner?.chats?.find((c) => c?.id === runningChatId) : undefined)
                    ?? owner?.chats?.[activeChatIndexOf(owner)]
                if (!currentChat) {
                    return
                }

                const newLocalLoreBooks = currentChat.localLore.filter((book) => book.comment !== name)
                newLocalLoreBooks.push({
                    alwaysActive,
                    comment: name,
                    content: content,
                    insertorder: insertOrder,
                    mode: 'normal',
                    key,
                    secondkey: secondKey,
                    selective: !!secondKey,
                    useRegex: regex,
                })
                currentChat.localLore = newLocalLoreBooks
            })

            declareAPI('loadLoreBooksMain', async (id:string, reserve:number) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }

                const db = getDatabase()

                const selectedChar = db.characters[scriptCharIndex(ScriptingEngineState)]

                if (selectedChar.type !== 'character') {
                    return
                }

                const fullLoreBooks = (await loadLoreBookV3Prompt(scriptChatTarget(ScriptingEngineState) ?? undefined)).actives
                const maxContext = db.maxContext - reserve
                if (maxContext < 0) {
                    return JSON.stringify([])
                }

                let totalTokens = 0
                const loreBooks = []

                for (const book of fullLoreBooks) {
                    const parsed = inScriptChat(ScriptingEngineState, () => risuChatParser(book.prompt, { chara: selectedChar })).trim()
                    if (parsed.length === 0) {
                        continue
                    }

                    const tokens = await tokenize(parsed)

                    if (totalTokens + tokens > maxContext) {
                        break
                    }
                    totalTokens += tokens
                    loreBooks.push({
                        data: parsed,
                        role: book.role === 'assistant' ? 'char' : book.role,
                    })
                }

                return JSON.stringify(loreBooks)
            })

            declareAPI('axLLMMain', async (id:string, promptStr:string, useMultimodal: boolean = false, optionsStr?: string) => {
                let prompt:{
                    role: string,
                    content: string
                }[] = JSON.parse(promptStr)
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                let promptbody:OpenAIChat[] = prompt.map((dict) => {
                    let role:'system'|'user'|'assistant' = 'assistant'
                    switch(dict['role']){
                        case 'system':
                        case 'sys':
                            role = 'system'
                            break
                        case 'user':
                            role = 'user'
                            break
                        case 'assistant':
                        case 'bot':
                        case 'char':{
                            role = 'assistant'
                            break
                        }
                    }

                    return {
                        content: dict['content'] ?? '',
                        role: role,
                    }
                })

                if(useMultimodal) {
                    for(const msg of promptbody) {
                        const inlays:string[] = []
                        msg.content = msg.content.replace(/{{(inlay|inlayed|inlayeddata)::(.+?)}}/g, (
                            match: string,
                            p1: string,
                            p2: string
                        ) => {
                            if(msg.role === 'assistant') {
                                if(p2 && p1 === 'inlayeddata') {
                                    inlays.push(p2)
                                }
                            }
                            else {
                                if(p2) {
                                    inlays.push(p2)
                                }
                            }
                            return ''
                        })
                        
                        const multimodals: MultiModal[] = []
                        for(const inlay of inlays) {
                            const inlayData = await getInlayAsset(inlay)
                            multimodals.push({
                                type: inlayData?.type,
                                base64: inlayData?.data,
                                width: inlayData?.width,
                                height: inlayData?.height
                            })
                        }

                        msg.multimodals = multimodals.length > 0 ? multimodals : undefined
                    }
                }

                const options = parseLuaOptions(optionsStr) as { mode?: string, streaming?: boolean }
                const modes = new Set(['emotion', 'memory', 'otherAx', 'submodel', 'translate'])
                const mode = options.mode ?? 'otherAx'
                if (!modes.has(mode)) {
                    return JSON.stringify({
                        result: 'Error: Invalid axLLM mode: ' + mode,
                        success: false
                    })
                }
                const result = await requestChatData({
                    formated: promptbody,
                    bias: {},
                    useStreaming: options.streaming === true,
                    forceStreaming: options.streaming === true,
                    noMultiGen: true,
                    moduleId: ScriptingEngineState.moduleId,
                }, mode as 'emotion' | 'memory' | 'otherAx' | 'submodel' | 'translate')

                if(result.type === 'fail'){
                    return JSON.stringify({
                        success: false,
                        result: 'Error: ' + result.result
                    })
                }

                if(result.type === 'streaming'){
                    try {
                        return JSON.stringify({
                            success: true,
                            result: await collectLuaStreamText(result.result)
                        })
                    } catch (error) {
                        return JSON.stringify({
                            success: false,
                            result: 'Error: ' + error
                        })
                    }
                }

                if(result.type === 'multiline'){
                    return JSON.stringify({
                        success: false,
                        result: result.result
                    })
                }

                return JSON.stringify({
                    success: true,
                    result: result.result
                })
            })

            declareAPI('getCharacterLastMessage', (id: string) => {
                const chat = ScriptingEngineState.chat
                if (!chat) {
                    return ''
                }

                const db = getDatabase()
                const selchar = db.characters[scriptCharIndex(ScriptingEngineState)]

                let pointer = chat.message.length - 1
                while (pointer >= 0) {
                    if (chat.message[pointer].role === 'char') {
                        const messageData = chat.message[pointer].data
                        return messageData
                    }
                    pointer--
                }

                const fmIndex = chat.fmIndex ?? -1
                return fmIndex === -1 ? selchar.firstMessage : (selchar.alternateGreetings?.[fmIndex] ?? '')
            })

            declareAPI('getUserLastMessage', (id: string) => {
                const chat = ScriptingEngineState.chat
                if (!chat) {
                    return ''
                }

                let pointer = chat.message.length - 1
                while (pointer >= 0) {
                    if (chat.message[pointer].role === 'user') {
                        const messageData = chat.message[pointer].data
                        return messageData
                    }
                    pointer--
                }

                return ''
            })

            if(ScriptingEngineState.type === 'lua'){
                await ScriptingEngineState.engine?.doString(luaCodeWrapper(code))
                if (
                    (mode === 'editDisplay' || mode === 'editInput' || mode === 'editOutput' || mode === 'editRequest')
                    && !ScriptingEngineState.editListeners?.has(mode)
                ) {
                    if (noEditListenerKeys.size >= MAX_NO_EDIT_LISTENER_KEYS) {
                        noEditListenerKeys.clear()
                    }
                    noEditListenerKeys.add(`${mode}:${fastCodeKey(code)}`)
                }
            }
            if(ScriptingEngineState.type === 'py'){
                await ScriptingEngineState.pyodide?.init(code)
            }
            ScriptingEngineState.code = code
        }
        if(mode === 'editDisplay'){
            ScriptingEditDisplayIds.add(accessKey)
        }
        else{
            ScriptingSafeIds.add(accessKey)
            if(lowLevelAccess){
                ScriptingLowLevelIds.add(accessKey)
            }
        }
        let res:any
        if(ScriptingEngineState.type === 'lua'){
            const luaEngine = ScriptingEngineState.engine
            try {
                switch(mode){
                    case 'input':{
                        const func = luaEngine.global.get('onInput')
                        if(func){
                            res = await func(accessKey)
                        }
                        break
                    }
                    case 'output':{
                        const func = luaEngine.global.get('onOutput')
                        if(func){
                            res = await func(accessKey)
                        }
                        break
                    }
                    case 'start':{
                        const func = luaEngine.global.get('onStart')
                        if(func){
                            res = await func(accessKey)
                        }
                        break
                    }
                    case 'onButtonClick':{
                        const func = luaEngine.global.get('onButtonClick')
                        if(func){
                            res = await func(accessKey, data)
                        }
                        break
                    }
                    case 'onFormSubmit':{
                        const func = luaEngine.global.get('onFormSubmit')
                        if(func){
                            res = await func(accessKey, data, JSON.stringify(meta))
                        }
                        break
                    }
                    case 'editRequest':
                    case 'editDisplay':
                    case 'editInput':
                    case 'editOutput':{
                        if (!ScriptingEngineState.editListeners?.has(mode)) {
                            res = data
                            break
                        }
                        const func = luaEngine.global.get('callListenMain')
                        if(func){
                            // editDisplay receives and returns raw strings.
                            const directString = mode === 'editDisplay'
                            const value = directString ? data : JSON.stringify(data)
                            const serializedMeta = JSON.stringify(meta)

                            res = await func(mode, accessKey, value, serializedMeta)
                            if (!directString) {
                                res = JSON.parse(res)
                            }
                        }
                        break
                    }
                    default:{
                        const func = luaEngine.global.get(mode)
                        if(func){
                            res = await func(accessKey)
                        }
                        break
                    }
                }   
                if(res === false){
                    stopSending = true
                }
            } catch (error) {
                console.error(error)
            }
        }
        if(ScriptingEngineState.type === 'py'){
            switch(mode){
                case 'input':{
                    res = await ScriptingEngineState.pyodide?.python(`onInput('${accessKey}')`)
                    break
                }
                case 'output':{
                    res = await ScriptingEngineState.pyodide?.python(`onOutput('${accessKey}')`)
                    break
                }
                case 'start':{
                    res = await ScriptingEngineState.pyodide?.python(`onStart('${accessKey}')`)
                    break
                }
                case 'onButtonClick':{
                    res = await ScriptingEngineState.pyodide?.python(`onButtonClick('${accessKey}', '${data as string}')`)
                    break
                }
                case 'editRequest':
                case 'editDisplay':
                case 'editInput':
                case 'editOutput':{
                    res = await ScriptingEngineState.pyodide?.python(`callListenMain('${mode}', '${accessKey}', '${JSON.stringify(data)}', '${JSON.stringify(meta)}')`)
                    res = JSON.parse(res)
                    break
                }
                default:{
                    res = await ScriptingEngineState.pyodide?.python(`${mode}('${accessKey}')`)
                    break
                }
            }
        }
        chat = ScriptingEngineState.chat

        return {
            stopSending, chat, res
        }
    }, owner))
    } finally {
        ScriptingEditDisplayIds.delete(accessKey)
        ScriptingSafeIds.delete(accessKey)
        ScriptingLowLevelIds.delete(accessKey)
        ScriptingEngineState.inUse = Math.max(0, (ScriptingEngineState.inUse ?? 1) - 1)
        if (ScriptingEngineState.inUse === 0) {
            // Cached VMs must not retain the previous trigger's cloned
            // conversation and variable closures until LRU eviction.
            ScriptingEngineState.chat = undefined
            ScriptingEngineState.character = undefined
            ScriptingEngineState.getVar = undefined
            ScriptingEngineState.setVar = undefined
        }
    }
}

async function countScriptRun<T>(fn: (lane: Lane | null) => Promise<T>, owner?: LaneHold): Promise<T> {
    // Counted for the send the script runs for (the one holding the lock now
    // when the caller names none): that send does not yield until it ends.
    // A force-released send runs nothing more (and is counted for no one).
    if(owner?.lane.dead) throw new LaneReleasedError()
    const token = enterScriptRun(owner ? owner.lane : undefined)
    try {
        return await fn(token)
    } finally {
        exitScriptRun(token)
    }
}

async function makeLuaFactory(){
    // Under Node (unit tests) wasmoon reads glue.wasm next to its own script from disk,
    // so only hand it the bundled URL in the browser/webview.
    const underNode = typeof (globalThis as any).process?.versions?.node === 'string'
    const { LuaFactory } = await import("wasmoon")
    const _luaFactory = new LuaFactory(underNode ? undefined : luaWasmUrl)
    async function mountFile(name:string){
        let code = ''
        for(let i = 0; i < 3; i++){
            try {
                const res = await fetch('/lua/' + name)
                if(res.status >= 200 && res.status < 300){
                    code = await res.text()
                    break
                }
            } catch (error) {}
        }
        await _luaFactory.mountFile(name,code)
    }

    await mountFile('json.lua')
    luaFactory = _luaFactory
}

async function ensureLuaFactory() {
    if (luaFactory) return;
    
    if (luaFactoryPromise) {
        try {
            await luaFactoryPromise;
        } catch (error) {
            luaFactoryPromise = null;
        }
        // The first caller's attempt failed: fail this call clearly too
        // (it used to go on and hit a TypeError on the missing factory).
        if (!luaFactory) throw new Error('Lua engine failed to start');
        return;
    }

    try {
        luaFactoryPromise = makeLuaFactory();
        await luaFactoryPromise;
    } finally {
        luaFactoryPromise = null;
    }
}

async function getOrCreateEngineState(
    mode: string,
    type: 'lua'|'py',
    code: string,
): Promise<ScriptingEngineState> {
    const cacheKey = `${type}:${mode}:${fastCodeKey(code)}`
    let engineState = ScriptingEngines.get(cacheKey);
    if (engineState) {
        // Refresh LRU position
        ScriptingEngines.delete(cacheKey)
        ScriptingEngines.set(cacheKey, engineState)
        return engineState;
    }

    let pendingCreation = pendingEngineCreations.get(cacheKey);
    if (pendingCreation) {
        return pendingCreation;
    }

    const creationPromise = (() => {
        if (ScriptingEngines.size >= MAX_SCRIPTING_ENGINES) {
            evictIdleEngines(MAX_SCRIPTING_ENGINES - 1)
        }
        const engineState: ScriptingEngineState = {
            mutex: new Mutex(),
            inUse: 0,
            type: type,
        };
        ScriptingEngines.set(cacheKey, engineState);

        pendingEngineCreations.delete(cacheKey);

        return Promise.resolve(engineState);
    })();

    pendingEngineCreations.set(cacheKey, creationPromise);

    return creationPromise;
}

function luaCodeWrapper(code:string){
    return `
json = require 'json'

function getChat(id, index)
    return json.decode(getChatMain(id, index))
end

function getChatRange(id, start, count)
    local rows = __getChatRows(id, start, count)
    if type(rows) == 'string' then return json.decode(rows) end
    return rows
end

function getFullChat(id)
    return getChatRange(id, 0, getChatLength(id))
end

function getRecentChats(id, count)
    local n = math.max(0, math.floor(tonumber(count) or 0))
    return getChatRange(id, -n, n)
end

function setFullChat(id, value)
    setFullChatMain(id, json.encode(value))
end

function log(value)
    logMain(json.encode(value))
end

function getLoreBooks(id, search)
    return json.decode(getLoreBooksMain(id, search))
end


function loadLoreBooks(id)
    return json.decode(loadLoreBooksMain(id):await())
end

function LLM(id, prompt, useMultimodal, options)
    useMultimodal = useMultimodal or false
    options = options or {}
    return json.decode(LLMMain(id, json.encode(prompt), useMultimodal, json.encode(options)):await())
end

function axLLM(id, prompt, useMultimodal, options)
    useMultimodal = useMultimodal or false
    options = options or {}
    return json.decode(axLLMMain(id, json.encode(prompt), useMultimodal, json.encode(options)):await())
end

function getCharacterImage(id)
    return getCharacterImageMain(id):await()
end

function getPersonaImage(id)
    return getPersonaImageMain(id):await()
end

local editRequestFuncs = {}
local editDisplayFuncs = {}
local editInputFuncs = {}
local editOutputFuncs = {}

function listenEdit(type, func)
    if type == 'editRequest' then
        editRequestFuncs[#editRequestFuncs + 1] = func
        __registerEditListener(type)
        return
    end

    if type == 'editDisplay' then
        editDisplayFuncs[#editDisplayFuncs + 1] = func
        __registerEditListener(type)
        return
    end

    if type == 'editInput' then
        editInputFuncs[#editInputFuncs + 1] = func
        __registerEditListener(type)
        return
    end

    if type == 'editOutput' then
        editOutputFuncs[#editOutputFuncs + 1] = func
        __registerEditListener(type)
        return
    end

    throw('Invalid type')
end

function getState(id, name)
    local escapedName = "__"..name
    return json.decode(getChatVar(id, escapedName))
end

function setState(id, name, value)
    local escapedName = "__"..name
    setChatVar(id, escapedName, json.encode(value))
end

function setStateChanged(id, name, value)
    local escapedName = "__"..name
    return setChatVarChanged(id, escapedName, json.encode(value))
end

function async(callback)
    return function(...)
        local co = coroutine.create(callback)
        local safe, result = coroutine.resume(co, ...)

        return Promise.create(function(resolve, reject)
            local checkresult
            local step = function()
                if coroutine.status(co) == "dead" then
                    local send = safe and resolve or reject
                    return send(result)
                end

                safe, result = coroutine.resume(co)
                checkresult()
            end

            checkresult = function()
                if safe and result == Promise.resolve(result) then
                    result:finally(step)
                else
                    step()
                end
            end

            checkresult()
        end)
    end
end

callListenMain = async(function(eventType, id, value, meta)
    local realValue = value
    local realMeta = json.decode(meta)

    if eventType == 'editDisplay' then
        local realValue = value
        for _, func in ipairs(editDisplayFuncs) do
            local output = func(id, realValue, realMeta)
            local outputType = type(output)
            if outputType == 'string' then
                realValue = output
            else
                print('Error: Lua editDisplay must return a string, received ' .. outputType)
            end
        end
        return realValue
    end

    realValue = json.decode(value)

    if eventType == 'editRequest' then
        for _, func in ipairs(editRequestFuncs) do
            realValue = func(id, realValue, realMeta)
        end
    end

    if eventType == 'editInput' then
        for _, func in ipairs(editInputFuncs) do
            realValue = func(id, realValue, realMeta)
        end
    end

    if eventType == 'editOutput' then
        for _, func in ipairs(editOutputFuncs) do
            realValue = func(id, realValue, realMeta)
        end
    end

    return json.encode(realValue)
end)

${code}
`
}

/**
 * `owner`: the send this runs for (sendChatPinned passes its hold). Its
 * scripts then work on that send's chat and variables, found by id, whichever
 * send holds the send lock, and a force-released send runs none of them
 * (throws LaneReleasedError). Without one (the screen), as before.
 */
export async function runLuaEditTrigger<T extends string|OpenAIChat[]>(char:character|simpleCharacterArgument, mode:string, content:T, meta?:object, owner?:LaneHold):Promise<T>{
    switch(mode){
        case 'editinput':
            mode = 'editInput'
            break
        case 'editoutput':
            mode = 'editOutput'
            break
        case 'editdisplay':
            mode = 'editDisplay'
            break
        case 'editprocess':
            return content
    }

    try {
        let data = content
        // editDisplay draws the screen: its scripts read and write the chat on
        // screen, also while a reply generates in another chat ("the current
        // chat" is then the generating one, process/generationPin.ts). The
        // other modes run inside a send and keep using the current chat.
        const display = mode === 'editDisplay'
        const displayChat = display ? getShownChat() : undefined
        const displayDefaults = display ? getShownCharacter()?.defaultVariables : undefined
        const displayVars = displayChat ? {
            chat: displayChat,
            getVar: (key:string) => getChatVarOf(displayChat, key, displayDefaults),
            setVar: (key:string, value:string) => setChatVarOf(displayChat, key, value),
        } : {}

        // Permissions are passed explicitly to runScripted. Never write
        // runtime flags back into the stored character during rendering.
        const triggers = (char.triggerscript ?? []).concat(display ? withShownScope(() => getModuleTriggers()) : owner ? withSendScope(owner, () => getModuleTriggers()) : getModuleTriggers())
    
        for(let trigger of triggers){
            if(trigger?.effect?.[0]?.type === 'triggerlua'){
                const luaCode = trigger.effect[0].code
                if (!luaCode || noEditListenerKeys.has(`${mode}:${fastCodeKey(luaCode)}`)) {
                    continue
                }
                const runResult = await runScripted(luaCode, {
                    char: char,
                    lowLevelAccess: false,
                    mode: mode,
                    data,
                    meta,
                    ...displayVars,
                    ...(display ? {} : { owner }),
                })
                data = runResult.res ?? data
            }
        }
        
    
        return data   
    } catch (error) {
        // A force-released send stops (see owner); any other script error
        // leaves the content as it was.
        if(error instanceof LaneReleasedError) throw error
        return content
    }
}

export async function runLuaInteractionTrigger(type: 'button'|'form', char: character|simpleCharacterArgument, triggerKey: string, meta?: object, chat: Chat = getShownChat()): Promise<any> {
    const mode = type === 'button' ? 'onButtonClick' : 'onFormSubmit'
    // The caller awaits this while the user can open another chat, so every
    // script here works on, and keeps its variables in, the chat it started on.
    const defaultVariables = char.type !== 'simple' ? char.defaultVariables : undefined
    const getVar = (key:string) => getChatVarOf(chat, key, defaultVariables)
    const setVar = (key:string, value:string) => setChatVarOf(chat, key, value)

    let runResult
    try {
        const triggers = char.triggerscript.map<triggerscript>((v) => ({
            ...v,
            lowLevelAccess: char.type !== 'simple' ? char.lowLevelAccess ?? false : false
        })).concat(withChatScope(char as character, chat, () => getModuleTriggers()))

        for(let trigger of triggers){
            if(trigger?.effect?.[0]?.type === 'triggerlua'){
                runResult = await runScripted(trigger.effect[0].code, {
                    char,
                    chat,
                    data: triggerKey,
                    getVar,
                    setVar,
                    lowLevelAccess: trigger.lowLevelAccess,
                    meta,
                    mode,
                    moduleId: trigger.moduleId,
                })
            }
        }
    } catch (error) {
        throw(error)
    }
    return runResult   
}

class PyodideContext{
    worker: Worker;
    apis: Record<string, (...args:any[]) => any> = {};
    inited: boolean = false;
    constructor(){
        this.worker = new Worker(new URL('./pyworker.ts', import.meta.url), {
            type: 'module'
        })
        this.worker.onmessage = (event:MessageEvent) => {
            if(event.data.type === 'call'){
                const { function: func, args, callId } = event.data;
                if(this.apis[func]){
                    this.apis[func](...args).then((result) => {
                        this.worker.postMessage({
                            type: 'functionResult',
                            callId: callId,
                            result: result
                        });
                    }).catch((error) => {
                        this.worker.postMessage({
                            type: 'error',
                            error: error.message,
                            id: callId
                        });
                    });
                } else {
                    this.worker.postMessage({
                        type: 'error',
                        error: `Function ${func} not found`,
                        id: callId
                    });
                }
            }
        }
    }
    declareAPI(name:string, func:(...args:any[]) => any){
        this.apis[name] = func;
    }
    async init(code:string){
        if(this.inited){
            return;
        }
        const id = v4();
        return new Promise<void>((resolve, reject) => {
            this.worker.onmessage = (event:MessageEvent) => {
                if(event.data.id !== id){
                    return
                }

                if(event.data.type === 'init'){
                    this.inited = true;
                    resolve();
                } else if(event.data.type === 'error'){
                    reject(new Error(event.data.error));
                }
            };
            this.worker.postMessage({
                type: 'init',
                code: code,
                id: id,
                moduleFunctions: Object.keys(this.apis)
            });
        });
    }
    async python(call:string){
        const id = v4();
        return new Promise<any>((resolve, reject) => {
            this.worker.onmessage = (event:MessageEvent) => {
                if(event.data.id !== id){
                    return
                }

                if(event.data.type === 'python'){
                    resolve(event.data.call);
                } else if(event.data.type === 'error'){
                    reject(new Error(event.data.error));
                }
            };
            this.worker.postMessage({
                type: 'python',
                call: call,
                id: id
            });
        });
    }
    close(){
        this.worker.terminate();
    }
}
