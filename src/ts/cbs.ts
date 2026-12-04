import type { Database, character, loreBook } from './storage/database.svelte';
import type { CbsConditions } from './parser/parser.svelte';
import type { RisuModule } from './process/modules';
import type { LLMModel } from './model/modellist';
// Not used here since 0.9.0 R4 (the functions moved to cbsFunctions/), kept so
// the modules evaluate in the same order as before.
import { LLMFlags, LLMFormat } from './model/types';
import { get } from 'svelte/store';
import { CurrentTriggerIdStore } from './stores.svelte';
import { getCachedFullAssetManifest } from './storage/assetManifestCache';
import { registerCharacterInfoCBS } from './cbsFunctions/characterInfo';
import { registerPromptCBS } from './cbsFunctions/prompt';
import { registerMessageTimeCBS } from './cbsFunctions/messageTime';
import { registerChatStateCBS } from './cbsFunctions/chatState';
import { registerVariablesCBS } from './cbsFunctions/variables';
import { registerLogicCBS } from './cbsFunctions/logic';
import { registerStringsCBS } from './cbsFunctions/strings';
import { registerMathCBS } from './cbsFunctions/math';
import { registerArraysCBS } from './cbsFunctions/arrays';
import { registerEnvironmentCBS } from './cbsFunctions/environment';
import { registerEscapesCBS } from './cbsFunctions/escapes';
import { registerHistoryAndDateCBS } from './cbsFunctions/historyAndDate';
import { registerModulesCBS } from './cbsFunctions/modules';
import { registerAggregatesCBS } from './cbsFunctions/aggregates';
import { registerNumbersAndEncodingCBS } from './cbsFunctions/numbersAndEncoding';
import { registerMetadataCBS } from './cbsFunctions/metadata';
import { registerCryptAndRandomCBS } from './cbsFunctions/cryptAndRandom';
import { registerTextMarkupCBS } from './cbsFunctions/textMarkup';
import { registerDocOnlyCBS } from './cbsFunctions/docOnly';

export const defaultCBSRegisterArg: CBSRegisterArg = {
    registerFunction: () => { throw new Error('registerFunction not implemented') },
    getDatabase: () => { throw new Error('getDatabase not implemented') },
    getUserName: () => 'placeholder_user',
    getPersonaPrompt: () => 'placeholder_persona',
    risuChatParser: (text: string) => text,
    makeArray: (arr: string[]) => JSON.stringify(arr),
    safeStructuredClone: <T>(obj: T) => JSON.parse(JSON.stringify(obj)),
    parseArray: (str: string) => {
        try { return JSON.parse(str) } 
        catch { return [] }
    },
    parseDict: (str: string) => {
        try { return JSON.parse(str) } 
        catch { return {} }
    },
    getChatVar: () => '',
    setChatVar: () => {},
    getGlobalChatVar: () => '',
    calcString: () => 0,
    dateTimeFormat: (format: string, timestamp?: number) => {
        const date = timestamp ? new Date(timestamp * 1000) : new Date();
        return date.toISOString();
    },
    getModules: () => [],
    getModuleLorebooks: () => [],
    pickHashRand: () => Math.random(),
    getSelectedCharID: () => 0,
    getSelectedChatIndex: (char: { chatPage?: number }) => char?.chatPage ?? 0,
    callInternalFunction: (args: string[]) => {return ''},
    isNodeServer: false,
    isMobile: false,
    appVer: '0.0.0',
    getModelInfo: () => ({
        id: 'placeholder',
        name: 'Placeholder Model',
        shortName: 'Placeholder',
        internalID: 'placeholder',
        format: 0,
        provider: 0,
        tokenizer: 0
    } as LLMModel)
};

export type matcherArg = {
    chatID: number,
    db: Database,
    chara: character | string,
    rmVar: boolean,
    var?: { [key: string]: string }
    tokenizeAccurate?: boolean
    consistantChar?: boolean
    displaying?: boolean
    role?: string
    runVar?: boolean
    funcName?: string
    text?: string,
    recursiveCount?: number
    lowLevelAccess?: boolean
    cbsConditions: CbsConditions
    triggerId?: string
    getNested?: () => string[]
    setNestedRoot?: (val:string) => void
}
"a".toLowerCase().split('::')

export type RegisterCallback = (str: string, matcherArg: matcherArg, args:string[], vars: { [key: string]: string } | null) => {
    text: string,
    var: { [key: string]: string }
} | string | null

export type CBSRegisterArg = {
    registerFunction: (arg:{
        name: string,
        callback: RegisterCallback|'doc_only',
        alias: string[]
        description: string
        deprecated?: {
            message: string,
            since?: string,
            replacement?: string
        }
        internalOnly?: boolean
    }) => void | Promise<void>,
    getDatabase: () => Database,
    getUserName: () => string,
    getPersonaPrompt: () => string,
    risuChatParser: (text: string, arg: matcherArg) => string,
    makeArray: (arr: unknown[]) => string,
    safeStructuredClone: <T>(obj: T) => T,
    parseArray: (str: string) => unknown[],
    parseDict: (str: string) => {[key: string]: unknown},
    getChatVar: (key: string) => string,
    setChatVar: (key: string, value: string) => void,
    getGlobalChatVar: (key: string) => string,
    calcString: (str: string) => number,
    dateTimeFormat: (format: string, timestamp?: number) => string,
    getModules: () => RisuModule[],
    getModuleLorebooks: () => loreBook[],
    pickHashRand: (seed: number, hash: string) => number,
    getSelectedCharID: () => number,
    /**
     * Chat index of the selected character that "the current chat" means
     * (the generating chat while a reply runs, see process/generationPin.ts).
     */
    getSelectedChatIndex?: (char: { chatPage?: number }) => number,
    getModelInfo: (model: string) => LLMModel
    callInternalFunction: (args: string[]) => string,
    isNodeServer: boolean,
    isMobile: boolean,
    appVer: string,
}

export function registerCBS(arg:CBSRegisterArg) {
    // 0.9.0 R4: the functions live in src/ts/cbsFunctions/, one file per
    // contiguous block of the former body. Keep this call order: it is the
    // registration order, and a later registration of the same name wins.
    registerCharacterInfoCBS(arg);
    registerPromptCBS(arg);
    registerMessageTimeCBS(arg);
    registerChatStateCBS(arg);
    registerVariablesCBS(arg);
    registerLogicCBS(arg);
    registerStringsCBS(arg);
    registerMathCBS(arg);
    registerArraysCBS(arg);
    registerEnvironmentCBS(arg);
    registerEscapesCBS(arg);
    registerHistoryAndDateCBS(arg);
    registerModulesCBS(arg);
    registerAggregatesCBS(arg);
    registerNumbersAndEncodingCBS(arg);
    registerMetadataCBS(arg);
    registerCryptAndRandomCBS(arg);
    registerTextMarkupCBS(arg);
    registerDocOnlyCBS(arg);
}
