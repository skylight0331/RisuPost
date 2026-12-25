// Opt-in Rust/WASM CBS template engine (@panpka/rapidcbs) adapter for RisuPost.
// Loaded lazily only when `DBState.db.useRapidCbs` is enabled; falls back cleanly
// to the built-in JS parser while loading, when disabled, or on any runtime error.
import type { RCBSArgs, RCBSHost } from '@panpka/rapidcbs'
import { get } from 'svelte/store'
import { publicResource } from '../web/standalone'
import { appVer, type Chat, type Database, type character } from '../storage/database.svelte'
import { CurrentTriggerIdStore, DBState } from '../stores.svelte'
import { getCachedFullAssetManifest } from '../storage/assetManifestCache'
import { isNodeServer } from '../platform'
import { getChatVar, getChatVarOf, setChatVar, setChatVarOf } from './chatVar.svelte'
import { activeCharIndex, activeChatIndexOf, currentIsReleased, pinnedMainModel, pinnedToggleValue } from '../process/generationPin'
import { getPersonaPrompt, getUserName } from '../util'
import { getModuleLorebooks, getModules } from '../process/modules'
import type { RisuModule } from '../process/modules'
import { getModelInfo } from '../model/modellist'
import { LLMFlags, LLMFormat } from '../model/types'
import type { CbsConditions } from './parser.svelte'

type RapidCbsModule = typeof import('@panpka/rapidcbs')

export interface RapidCbsRenderArgs extends RCBSArgs {
    db: Database
    chara: character | string | null
    chatID: number
    role?: string
    consistantChar?: boolean
    cbsConditions?: CbsConditions
    // Per-render lazy caches so repeated list/context reads stay O(1).
    _selchar?: character | null
    _achara?: character | null
    _chat?: Chat | null
    _messagesJson?: (string | undefined)[]
    _assets?: readonly (readonly string[])[] | null
    _displays?: string[] | null
    _charLore?: string[]
    _chatLore?: string[]
    _modLore?: string[]
    _modules?: RisuModule[]
}

let rcbsModule: RapidCbsModule | null = null
let initPromise: Promise<boolean> | null = null
let ready = false
let warnedLoadFailure = false
let warnedRenderFailure = false
let consecutiveErrors = 0
let pausedUntilMs = 0
const RAPIDCBS_ERROR_THRESHOLD = 3
const RAPIDCBS_COOLDOWN_MS = 30_000

const RISU_TAG_RE = /\{\{\s*risu(?:\s*(?:::|:|\}\}))/i

function getSelChar(args: RapidCbsRenderArgs): character | undefined {
    if (args._selchar === undefined) {
        args._selchar = args.db?.characters?.[activeCharIndex()] ?? null
    }
    return args._selchar ?? undefined
}

function getAChara(args: RapidCbsRenderArgs): character | undefined {
    if (args._achara === undefined) {
        const argChara = args.chara
        args._achara = (argChara && typeof argChara !== 'string') ? argChara : (getSelChar(args) ?? null)
    }
    return args._achara ?? undefined
}

function getChat(args: RapidCbsRenderArgs): Chat | undefined {
    if (args._chat === undefined) {
        const selchar = getSelChar(args)
        args._chat = selchar?.chats?.[activeChatIndexOf(selchar)] ?? null
    }
    return args._chat ?? undefined
}

function getCharAssets(args: RapidCbsRenderArgs): readonly (readonly string[])[] | undefined {
    if (args._assets === undefined) {
        const selchar = getSelChar(args)
        args._assets = selchar
            ? ((selchar.additionalAssets ?? getCachedFullAssetManifest(selchar.additionalAssetManifest?.id)) ?? null)
            : null
    }
    return args._assets ?? undefined
}

function getCharDisplays(args: RapidCbsRenderArgs): string[] | undefined {
    if (args._displays === undefined) {
        const selchar = getSelChar(args)
        if (!selchar) {
            args._displays = null
        } else if (!selchar.prebuiltAssetCommand) {
            args._displays = []
        } else {
            const excludes = selchar.prebuiltAssetExclude ?? []
            const assets = getCharAssets(args) ?? []
            args._displays = assets.filter((f) => !excludes.includes(f[1])).map((f) => f[0])
        }
    }
    return args._displays ?? undefined
}

function getCachedModules(args: RapidCbsRenderArgs): RisuModule[] {
    if (args._modules === undefined) {
        args._modules = getModules() ?? []
    }
    return args._modules
}

function getLoreStrings(args: RapidCbsRenderArgs, kind: 'charLorebooks' | 'chatLorebooks' | 'moduleLorebooks'): string[] {
    if (kind === 'charLorebooks') {
        args._charLore ??= (getAChara(args)?.globalLore ?? []).map((v) => JSON.stringify(v))
        return args._charLore
    }
    if (kind === 'chatLorebooks') {
        args._chatLore ??= (getChat(args)?.localLore ?? []).map((v) => JSON.stringify(v))
        return args._chatLore
    }
    args._modLore ??= (getModuleLorebooks() ?? []).map((v) => JSON.stringify(v))
    return args._modLore
}

function resolveModelInfo(args: RapidCbsRenderArgs) {
    return getModelInfo(pinnedMainModel() ?? args.db.aiModel)
}

const host: RCBSHost<RapidCbsRenderArgs> = {
    getText(key, args) {
        switch (key) {
            case 'userName':
                return args.consistantChar ? 'username' : getUserName()
            case 'persona':
                return getPersonaPrompt()
            case 'charName': {
                if (args.consistantChar) return 'botname'
                const currentChar = getSelChar(args)
                if (currentChar) return currentChar.nickname || currentChar.name
                if (args.chara) return typeof args.chara === 'string' ? args.chara : args.chara.name
                return undefined
            }
            case 'charId':
                return getAChara(args)?.chaId
            case 'personality':
                return getAChara(args)?.personality
            case 'description':
                return getAChara(args)?.desc
            case 'scenario':
                return getAChara(args)?.scenario
            case 'exampleMsg':
                return getAChara(args)?.exampleMessage
            case 'chatId':
                return getChat(args)?.id
            case 'authorNote': {
                const chat = getChat(args)
                if (chat?.note) return chat.note
                const template = args.db?.promptTemplate
                if (template) {
                    for (const v of template) {
                        if (v.type === 'authornote' && v.defaultText) return v.defaultText
                    }
                }
                return ''
            }
            case 'currentRole':
                return args.cbsConditions?.chatRole || undefined
            case 'defaultRole':
                return args.role
            case 'greeting': {
                const selchar = getSelChar(args)
                const chat = getChat(args)
                if (!selchar || !chat) return undefined
                return chat.fmIndex === -1 ? selchar.firstMessage : selchar.alternateGreetings?.[chat.fmIndex]
            }
            case 'greetingIndex': {
                const chat = getChat(args)
                return chat?.fmIndex !== undefined ? String(chat.fmIndex) : undefined
            }
            case 'mainPrompt':
                return args.db?.mainPrompt
            case 'jailbreak':
                return args.db?.jailbreak
            case 'globalNote':
                return args.db?.globalNote
            case 'triggerId':
                return get(CurrentTriggerIdStore) ?? undefined
            case 'version':
                return appVer
            case 'platform':
                return isNodeServer ? 'node' : 'web'
            case 'hostLanguage':
                return args.db?.language
            case 'browserLanguage':
                return typeof navigator !== 'undefined' ? navigator.language : ''
            case 'screenWidth':
                return typeof window !== 'undefined' ? window.innerWidth.toString() : undefined
            case 'screenHeight':
                return typeof window !== 'undefined' ? window.innerHeight.toString() : undefined
            case 'maxContext':
                return args.db?.maxContext !== undefined ? args.db.maxContext.toString() : undefined
            case 'mainModel':
                return pinnedMainModel() ?? args.db?.aiModel
            case 'auxModel':
                return args.db?.subModel
            case 'modelFullName': {
                const m = resolveModelInfo(args)
                return m.name ?? m.id
            }
            case 'modelShortName': {
                const m = resolveModelInfo(args)
                return m.shortName ?? m.name ?? m.id
            }
            case 'modelInternalId': {
                const m = resolveModelInfo(args)
                return m.internalID ?? m.id
            }
            case 'modelFormat': {
                const m = resolveModelInfo(args)
                return m.format !== undefined ? m.format.toString() : undefined
            }
            case 'modelProvider': {
                const m = resolveModelInfo(args)
                return m.provider !== undefined ? m.provider.toString() : undefined
            }
            case 'modelTokenizer': {
                const m = resolveModelInfo(args)
                return m.tokenizer !== undefined ? m.tokenizer.toString() : undefined
            }
            default:
                return undefined
        }
    },

    getBool(key, args) {
        switch (key) {
            case 'isGroup':
                return (getSelChar(args) as { type?: string } | undefined)?.type === 'group'
            case 'isCharGroup':
                return (getAChara(args) as { type?: string } | undefined)?.type === 'group'
            case 'isGreeting':
                return !!args.cbsConditions?.firstmsg
            case 'jailbreakOn':
                return !!args.db?.jailbreakToggle
            case 'canPrefill': {
                const mainModel = pinnedMainModel() ?? args.db?.aiModel ?? ''
                const modelInfo = getModelInfo(mainModel)
                if (modelInfo.format === LLMFormat.Anthropic || modelInfo.format === LLMFormat.AnthropicLegacy) {
                    return modelInfo.flags.includes(LLMFlags.hasPrefill)
                }
                return mainModel.startsWith('claude')
            }
            default:
                return false
        }
    },

    getListLen(key, args) {
        switch (key) {
            case 'messages':
            case 'messageTexts':
            case 'messageRoles':
                return getChat(args)?.message?.length
            case 'emotions':
                return getSelChar(args)?.emotionImages?.length
            case 'assets':
                return getCharAssets(args)?.length
            case 'displays':
                return getCharDisplays(args)?.length
            case 'charLorebooks':
            case 'chatLorebooks':
            case 'moduleLorebooks':
                return getLoreStrings(args, key).length
            default:
                return undefined
        }
    },

    getListItem(key, at, args) {
        switch (key) {
            case 'messages': {
                const msgs = getChat(args)?.message
                if (!msgs || at < 0 || at >= msgs.length) return undefined
                args._messagesJson ??= new Array(msgs.length)
                let cached = args._messagesJson[at]
                if (cached === undefined) {
                    cached = JSON.stringify(msgs[at])
                    args._messagesJson[at] = cached
                }
                return cached
            }
            case 'messageTexts':
                return getChat(args)?.message?.[at]?.data
            case 'messageRoles':
                return getChat(args)?.message?.[at]?.role
            case 'emotions':
                return getSelChar(args)?.emotionImages?.[at]?.[0]
            case 'assets':
                return getCharAssets(args)?.[at]?.[0]
            case 'displays':
                return getCharDisplays(args)?.[at]
            case 'charLorebooks':
            case 'chatLorebooks':
            case 'moduleLorebooks':
                return getLoreStrings(args, key)[at]
            default:
                return undefined
        }
    },

    setChatVar(key, value, args) {
        if (currentIsReleased()) return
        const chat = getChat(args)
        if (chat) {
            setChatVarOf(chat, key, value as string)
            return
        }
        setChatVar(key, value as string)
    },

    getChatVar(key, args) {
        const selchar = getSelChar(args)
        const chat = getChat(args)
        if (selchar && chat) {
            return getChatVarOf(chat, key, selchar.defaultVariables)
        }
        return getChatVar(key)
    },

    getGlobalVar(key, args) {
        const pinned = pinnedToggleValue(key)
        if (pinned !== undefined) {
            return pinned ?? undefined
        }
        const globals = args.db?.globalChatVariables
        if (globals && Object.hasOwn(globals, key)) {
            return globals[key]
        }
        return undefined
    },

    getCurrIndex(args) {
        return args.chatID !== -1 ? args.chatID : undefined
    },

    getLastMsg(role, end, args) {
        const msgs = getChat(args)?.message
        if (!msgs) return undefined
        const limit = Math.min(end, msgs.length)
        for (let i = limit - 1; i >= 0; i--) {
            if (msgs[i]?.role === role) return i
        }
        return undefined
    },

    getMsgTime(at, args) {
        const msgs = getChat(args)?.message
        if (!msgs || at < 0 || at >= msgs.length) return undefined
        const time = msgs[at]?.time
        return time ? Number(time) : null
    },

    isModuleEnabled(name, args) {
        return getCachedModules(args).some((m) => m.namespace === name)
    },

    getModuleAssetLen(name, args) {
        const mod = getCachedModules(args).find((m) => m.namespace === name)
        if (!mod) return undefined
        const assets = mod.assets ?? getCachedFullAssetManifest(mod.assetManifest?.id)
        return assets?.length
    },

    getModuleAsset(name, at, args) {
        const mod = getCachedModules(args).find((m) => m.namespace === name)
        if (!mod) return undefined
        const assets = mod.assets ?? getCachedFullAssetManifest(mod.assetManifest?.id)
        return assets?.[at]?.[0]
    },

    toLocaleTime(time) {
        return new Date(time).toLocaleTimeString()
    },

    toLocaleDate(time) {
        return new Date(time).toLocaleDateString()
    },

    now() {
        return Date.now()
    },

    random() {
        return Math.random()
    },
}

export function isRapidCbsEnabled(db?: Database): boolean {
    return !!(db ?? DBState.db)?.useRapidCbs
}

export function isRapidCbsReady(): boolean {
    return ready && rcbsModule !== null
}

/**
 * Lazily loads and initializes the @panpka/rapidcbs WASM module.
 * Safe to call repeatedly; returns `true` when ready or `false` if unavailable.
 */
export function ensureRapidCbsReady(
    wasmOverride?: string | URL | BufferSource | WebAssembly.Module,
): Promise<boolean> {
    if (ready && rcbsModule) return Promise.resolve(true)
    if (initPromise) return initPromise
    initPromise = (async () => {
        try {
            const [mod, wasmMod] = await Promise.all([
                import('@panpka/rapidcbs'),
                wasmOverride !== undefined
                    ? Promise.resolve(null)
                    : import('@panpka/rapidcbs/rcbs.wasm?url'),
            ])
            const src = wasmOverride !== undefined ? wasmOverride : wasmMod!.default
            await mod.initPanpkaRcbs(src, host)
            rcbsModule = mod
            ready = true
            warnedLoadFailure = false
            return true
        } catch (err) {
            ready = false
            if (!warnedLoadFailure) {
                warnedLoadFailure = true
                console.warn('[RapidCBS] Failed to initialize WASM engine; falling back to built-in parser:', err)
            }
            return false
        } finally {
            initPromise = null
        }
    })()
    return initPromise
}

/**
 * Enables or disables the RapidCBS WASM engine.
 * Disabling unloads the WASM instance and frees its linear memory.
 */
export async function syncRapidCbsState(enabled: boolean): Promise<boolean> {
    consecutiveErrors = 0
    pausedUntilMs = 0
    if (enabled) {
        return ensureRapidCbsReady()
    }
    if (rcbsModule) {
        const dropped = rcbsModule.dropPanpkaRcbs()
        if (dropped) {
            ready = false
        }
    } else {
        ready = false
    }
    return false
}

/**
 * Attempts to render a CBS template with RapidCBS.
 * Returns `null` if RapidCBS is not ready or fails, signaling the caller to fall
 * back to the built-in JS parser.
 */
export function tryRenderRapidCbs(text: string, args: RapidCbsRenderArgs): string | null {
    if (!ready || !rcbsModule) return null
    if (pausedUntilMs > 0 && Date.now() < pausedUntilMs) return null
    try {
        let out = rcbsModule.rcbsChatParser(text, {
            ...args,
            compat: 'compat',
        })
        consecutiveErrors = 0
        pausedUntilMs = 0
        // RisuPost serves the legacy Risu logo at `legacy-logo.png` (and
        // base-prefixed on standalone web) instead of upstream's `/logo2.png`.
        if (RISU_TAG_RE.test(text) && !text.includes('<img src="/logo2.png"')) {
            out = out.replaceAll('<img src="/logo2.png"', `<img src="${publicResource('legacy-logo.png')}"`)
        }
        return out
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        if (msg.includes('depth budget')) {
            console.error('[RapidCBS] Depth budget exceeded:', err)
            return 'ERROR: Call stack limit reached'
        }
        if (msg.includes('alloc budget')) {
            console.error('[RapidCBS] Allocation budget exceeded:', err)
            return 'ERROR: Allocation limit reached'
        }
        // @panpka/rapidcbs synchronously re-instantiates the WASM module after
        // any non-reentrant error. Back off briefly after repeated failures so
        // an incompatible bot cannot stall rendering on every message.
        consecutiveErrors++
        if (consecutiveErrors >= RAPIDCBS_ERROR_THRESHOLD) {
            pausedUntilMs = Date.now() + RAPIDCBS_COOLDOWN_MS
        }
        if (!warnedRenderFailure) {
            warnedRenderFailure = true
            console.warn('[RapidCBS] Render failed; falling back to built-in parser:', err)
        }
        return null
    }
}
