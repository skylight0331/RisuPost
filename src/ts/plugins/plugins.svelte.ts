import { get, writable } from "svelte/store";
import { safeSubscriber } from 'src/ts/safeSubscriber'
import { language } from "../../lang";
import { getCharacterByIndex, getDatabase, setDatabase, setDatabaseLite } from "../storage/database.svelte";
import { pluginCharIndex, pluginWriteCharIndex } from "../process/generationPin";
import { alertConfirm, alertError, notifyInfo } from "../alert";
import { pluginLegacy, pluginNative, type PluginOrigin } from '../notifications/pluginActivity'
import { awaitedProviderGenerations, generationStates } from "../process/generationState";
import { selectMultipleFile, sleep } from "../util";
import { runBatchImport } from "../batchImport";
import type { OpenAIChat } from "../process/index.svelte";
import { fetchNative, globalFetch, readImage, requestImmediateSave, saveAsset, toGetter } from "../globalApi.svelte";
import { downloadFile } from "../storage/fileIO";
import { DBState, hotReloading, pluginAlertModalStore, SafeModeStore } from "../stores.svelte";
import { commitPluginUpdate, compareVersions, keepPluginSettings, runPluginUpdates, type PluginUpgrade, type UpdateProgress, type UpdateReport } from './pluginUpdates'
import type { ScriptMode } from "../process/scripts";
import { checkCodeSafety } from "./pluginSafety";
import { SafeDocument, SafeIdbFactory, SafeLocalStorage } from "./pluginSafeClass";
import { loadV3Plugins, reloadV3Plugin } from "./apiV3/v3.svelte";
import { pluginCodeTranspiler } from "./apiV3/transpiler";
import { mobileShell } from '../native/mobileWork'
import * as pluginStorageStore from "./pluginStorageStore";
import { PLUGIN_CUSTOM_STORAGE_KEY, applyPluginDbKey, installApprovedPlugins, pluginCustomStorageProxy } from "./pluginDbProxy";
import { hydratePluginCharacterSnapshotSync, restorePluginCharacterManifest, restorePluginDbKey } from './pluginCharacterSnapshot';
import { mergePluginCharacterChats, mergePluginCharactersArray, trackPluginCharacterWrite } from './pluginChatAccess.svelte';
import { notePluginCharacterAccess } from '../storage/bootCharacterIds'
import { customProviderStore, pluginV2, type ChatOutputListener, type EditFunction, type PluginV2ProviderArgument, type PluginV2ProviderOptions, type ReplacerFunction } from './pluginRegistry';
import { recordPluginLoadEnd, recordPluginLoadStart } from './profiler.svelte';

export { customProviderStore } from './pluginRegistry';

const withPluginFetchLog = <T extends { logCategory?: unknown, logSource?: unknown } | undefined>(options: T): T => {
    if (options?.logCategory) return options
    return { ...options, logCategory: 'other', logSource: 'plugin' } as T
}

interface ProviderPlugin {
    /** Optional folder membership (see `db.pluginFolders`). Missing means uncategorized. */
    folderId?: string
    name: string
    displayName?: string
    script: string
    arguments: { [key: string]: 'int' | 'string' | string[] }
    realArg: { [key: string]: number | string }
    version?: 1 | 2 | '2.1' | '3.0'
    customLink: ProviderPluginCustomLink[]
    argMeta: { [key: string]: {[key:string]:string} }
    versionOfPlugin?: string
    updateURL?: string
    enabled?: boolean
    allowedIPC?: string[]
    /** V3 only: getDatabase() hands this plugin the whole plugin storage (RisuAI-compatible), even without includeOnly. Off by default; see docs/plugin-storage.md. */
    nodeOnlyFullStorageAccess?: boolean
}
interface ProviderPluginCustomLink {
    link: string
    hoverText?: string
}

export type RisuPlugin = ProviderPlugin

export async function createBlankPlugin(){
    await importPlugin(
`
//@name New Plugin
//@display-name New Plugin Display Name
//@api 3.0
//@arg example_arg string

Risuai.log("Hello from New Plugin!");
`.trim()
    )
}

export { checkPluginUpdate } from './pluginUpdates'

export const pluginUpdateState = $state<{ progress: UpdateProgress | null, report: UpdateReport | null }>({
    progress: null, report: null,
})

export async function updatePlugins(
    installed: readonly RisuPlugin[], confirm: (updates: PluginUpgrade[]) => Promise<boolean>,
): Promise<UpdateReport | undefined> {
    if (pluginUpdateState.progress) return
    pluginUpdateState.report = null
    const reload = new Set<string>()
    let fullReload = false
    try {
        const report = await runPluginUpdates(installed, {
            confirm,
            progress: p => { pluginUpdateState.progress = p },
            async prepare({ target }, code) {
                let candidate: RisuPlugin | undefined
                let error = ''
                const result = await importPlugin(code, {
                    isUpdate: true, originalPluginName: target.name,
                    isTypescript: /\.ts$/i.test(new URL(target.updateURL).pathname),
                    prepareUpdate: p => { candidate = p },
                    onError: reason => { error = reason },
                })
                if (error) throw Error(error)
                if (result === 'skipped') return
                if (!candidate || result !== true) throw Error('Plugin validation failed')
                return candidate
            },
            commit(target, candidate) {
                const plugins = getDatabase().plugins ?? []
                const previous = plugins.find(p => p.name === target.name)
                if (!commitPluginUpdate(plugins, target, candidate)) return false
                if (candidate.enabled) {
                    reload.add(candidate.name)
                    if (previous?.version !== '3.0' || candidate.version !== '3.0') fullReload = true
                }
                return true
            },
            async activate(result) {
                setDatabaseLite(getDatabase())
                void requestImmediateSave()
                if (!reload.size || get(SafeModeStore)) return
                const defer = () => {
                    result.deferred = true
                    void loadPlugins().catch(error => console.error('Deferred plugin reload failed', error))
                }
                if (liveGenerationRunning()) return defer()
                if (fullReload) {
                    try { await loadPlugins() }
                    catch { result.reloadFailed.push(...reload) }
                    return
                }
                for (const name of reload) {
                    if (liveGenerationRunning()) return defer()
                    const current = getDatabase().plugins?.find(p => p.name === name)
                    if (!current?.enabled || current.version !== '3.0') continue
                    try { await reloadV3Plugin(current) }
                    catch { result.reloadFailed.push(name) }
                }
            },
        })
        if (!report.cancelled) pluginUpdateState.report = report
        return report
    } finally {
        pluginUpdateState.progress = null
    }
}

export async function updatePlugin(plugin: RisuPlugin) {
    const report = await updatePlugins([plugin], async () => true)
    if (report?.failed.length) alertError(`Plugin update failed (${plugin.name})\n${report.failed[0].reason}`)
    return report?.updated.includes(plugin.name) ?? false
}

export async function importPlugin(code:string|null = null, argu:{
    isUpdate?: boolean
    originalPluginName?: string
    prepareUpdate?: (plugin: RisuPlugin) => void
    onError?: (reason: string) => void
    isHotReload?: boolean
    isTypescript?: boolean
} = {}) {
    try {
        let jsFile = ''
        let db = getDatabase()
        let isUpdate = argu.isUpdate || false
        let originalPluginName = argu.originalPluginName || ''
        let isTypescript = argu.isTypescript || false
        
        if(!code){
            const files = await selectMultipleFile(['js','ts'])
            if (!files || files.length === 0) {
                return
            }
            await importPluginFiles(files)
            return
        }
        else{
            jsFile = code
        }

        const splitedJs = jsFile.replace(/\r\n?/g, '\n').split('\n')
        let name = ''
        for (const line of splitedJs) {
            if (line.startsWith('//@name')) {
                name = line.slice(7).trim()
                break
            }
        }

        const showError = (msg: string) => {
            if (argu.onError) return argu.onError(msg)
            if(argu.isHotReload){
                console.error(`Hot-reload plugin "${name}" error: ${msg}`)
            }
            else{
                alertError(msg)
            }
        }

        let displayName: string = undefined
        let arg: { [key: string]: 'int' | 'string' | string[] } = {}
        let realArg: { [key: string]: number | string } = {}
        let argMeta: { [key: string]: {[key:string]:string} } = {}
        let customLink: ProviderPluginCustomLink[] = []
        let updateURL: string = ''
        let versionOfPlugin: string = '' //This is the version of the plugin itself, not the API version
        let apiVersion = '2.0'
        let declaredApiVersions: string[] = []
        let ipcList: string[] = []
        for (const line of splitedJs) {
            if (line.startsWith('//@name')) {
                const provied = line.slice(7).trim()
                if (provied === '') {
                    showError('plugin name must be longer than 0, did you put it correctly?')
                    return
                }
                name = provied
            }
            if(line.startsWith('//@api')){
                const proviedVersions = line.slice(6).trim().split(/\s+/).filter(Boolean)
                declaredApiVersions.push(...proviedVersions)
                const supportedVersions = ['2.0','2.1','3.0']
                for(const ver of proviedVersions){
                    if(supportedVersions.includes(ver)){
                        apiVersion = ver
                        break
                    }
                    else{
                        console.warn(`Plugin API version "${ver}" is not supported.`)
                    }
                }
            }
            if (line.startsWith('//@display-name')) {
                const provied = line.slice('//@display-name'.length + 1).trim()
                if (provied === '') {
                    showError('plugin display name must be longer than 0, did you put it correctly?')
                    return
                }
                displayName = provied
            }

            if (line.startsWith('//@link')) {
                const link = (line.split(/\s+/)[1] ?? '').trim()
                if (!link || link === '') {
                    showError('plugin link is empty, did you put it correctly?')
                    return
                }
                if (!link.startsWith('https')) {
                    showError('plugin link must start with https, did you check it?')
                    return
                }
                const hoverText = line.split(' ').slice(2).join(' ').trim()
                if (hoverText === '') {
                    // OK, no hover text. It's fine.
                    customLink.push({
                        link: link,
                        hoverText: undefined
                    });
                }
                else
                    customLink.push({
                        link: link,
                        hoverText: hoverText || undefined
                    });
            }
            if (line.startsWith('//@risu-arg') || line.startsWith('//@arg')) {
                const provied = line.trim().split(' ')
                if (provied.length < 3) {
                    showError('plugin argument is incorrect, did you put space in argument name?')
                    return
                }
                const provKey = provied[1]

                if (provied[2] !== 'int' && provied[2] !== 'string') {
                    showError(`plugin argument type is "${provied[2]}", which is an unknown type.`)
                    return
                }
                if (provied[2] === 'int') {
                    arg[provKey] = 'int'
                    realArg[provKey] = 0
                }
                else if (provied[2] === 'string') {
                    arg[provKey] = 'string'
                    realArg[provKey] = ''
                }

                if(provied.length > 3){
                    const meta: {[key:string]:string} = {}
                    //Compatibility layer for unofficial meta
                    let metaStr = provied.slice(3).join(' ').replace(
                        /{{(.+?)(::?(.+?))?}}/g,
                        (a,g1:string,g2,g3:string) => {
                            console.log(g1,g3)
                            meta[g1] = g3 || '1'
                            return ''
                        }
                    ).trim()

                    if(metaStr){
                        meta['description'] = metaStr
                    }

                    argMeta[provKey] = meta
                }
            }

            if(line.startsWith('//@update-url')){
                updateURL = line.trim().split(/\s+/)[1]

                try {
                    const url = new URL(updateURL)
                    if(url.protocol !== 'https:'){
                        showError('plugin update URL must start with https, did you put it correctly?')
                        return
                    }
                } catch (error) {
                    showError('plugin update URL is not a valid URL, did you put it correctly?')
                    return
                }
            }

            if(line.startsWith('//@version')){
                versionOfPlugin = line.slice('//@version'.length).trim()

                const versionLocation = jsFile.indexOf('//@version')
                const numberOfBytesBefore = new TextEncoder().encode(jsFile.slice(0, versionLocation) + line).length
                if(numberOfBytesBefore > 500){
                    showError('plugin version declaration must be within the first 512 Bytes of the file for proper parsing. move //@version line to the top of the file.')
                    return
                }
            }

            if(line.startsWith('//@allowed-ipc')){
                const provied = line.trim().split(' ')
                if(provied.length < 2){
                    showError('plugin allowed IPC declaration is incorrect, did you put space after //@allowed-ipc?')
                    return
                }

                const allowedIPCList = provied.slice(1)

                ipcList.push(...allowedIPCList)
            }
        }

        if (name.length === 0) {
            showError('plugin name not found, did you put it correctly?')
            return
        }

        if(updateURL && versionOfPlugin.length === 0){
            showError('plugin version not found, did you put it correctly? It is required when update URL is provided.')
            return
        }

        if(versionOfPlugin && compareVersions(versionOfPlugin, '0.0.1') === -1){
            showError('plugin version must be at least 0.0.1')
            return
        }

        
        if(isTypescript){
            try {
                jsFile = await pluginCodeTranspiler(jsFile)                
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error)
                showError('Failed to transpile TypeScript code: ' + detail)
                return
            }
        }

        if (declaredApiVersions.length > 0 && !declaredApiVersions.some(v => ['2.0', '2.1', '3.0'].includes(v))) {
            showError(`Unsupported plugin API version (${declaredApiVersions.join(', ')}). Supported versions: 3.0, 2.1, 2.0.`)
            return
        }

        let apiInternalVersion: 2|'2.1'|'3.0' = '2.1'

        if(apiVersion === '2.1'){
            // Upstream blocks 2.1 installs outright; NodeOnly keeps it behind an
            // opt-in (same policy as allowV2Plugin). Already-installed 2.1 plugins
            // keep running regardless — this only gates new installs/updates.
            if(!DBState.db.allowV21Plugin){
                showError('This plugin requires API version 2.1. Enable "Allow API 2.1 plugins" in Plugin settings, or update the plugin to API 3.0.')
                return
            }
            const safety = await checkCodeSafety(jsFile)
            if(!safety.isSafe){
                pluginAlertModalStore.errors = safety.errors
                pluginAlertModalStore.open = true
                
                //I can use event but lazy
                while(pluginAlertModalStore.open){
                    await sleep(100)
                }

                if(pluginAlertModalStore.errors.length > 0){
                    return 'skipped' as const
                }
            }
            apiInternalVersion = '2.1'
        }
        else if(apiVersion === '2.0'){
            if(!DBState.db.allowV2Plugin){
                showError('This plugin has no //@api header or specifies API version 2.0. Enable "Allow API 2.0 plugins" in Plugin settings, or update the plugin to API 3.0.')
                return
            }
            apiInternalVersion = 2
        }
        else if(apiVersion === '3.0'){
            apiInternalVersion = '3.0'
        }

        if(apiInternalVersion !== '3.0' && argu.isHotReload){
            showError('Only API version 3.0 plugins can be hot-reloaded.')
            return
        }
        
        let pluginData: RisuPlugin = {
            name: name,
            script: jsFile,
            realArg: realArg,
            arguments: arg,
            displayName: displayName,
            version: apiInternalVersion,
            customLink: customLink,
            argMeta: argMeta,
            versionOfPlugin: versionOfPlugin,
            updateURL: updateURL,
            allowedIPC: ipcList,
            enabled: true
        }

        if (argu.prepareUpdate) {
            if (originalPluginName !== pluginData.name) {
                showError('Plugin name changed during update')
                return
            }
            argu.prepareUpdate(pluginData)
            return true
        }
        db.plugins ??= []

        const oldPluginIndex = db.plugins.findIndex((p: RisuPlugin) => p.name === pluginData.name);
        const oldPlugin = oldPluginIndex !== -1 ? db.plugins[oldPluginIndex] : undefined;

        if(originalPluginName && originalPluginName !== pluginData.name){
            showError(`When updating plugin "${originalPluginName}", the plugin name cannot be changed to "${pluginData.name}". Please keep the original name to update.`)
            return
        }


        if(!isUpdate && oldPluginIndex !== -1){
            const c = await alertConfirm(language.duplicatePluginFoundUpdateIt)
            if(!c){
                return 'skipped' as const
            }
        }

        if(oldPluginIndex !== -1){
            keepPluginSettings(oldPlugin, pluginData, isUpdate)
            db.plugins[oldPluginIndex] = pluginData;
        }
        else if(!isUpdate || argu.isHotReload){
            db.plugins.push(pluginData)
        }

        if(argu.isHotReload && !hotReloading.includes(pluginData.name)){
            hotReloading.push(pluginData.name)
        }

        console.log(`Imported plugin: ${pluginData.name} (API v${apiVersion})`)
        setDatabaseLite(db)
        void requestImmediateSave()

        if(isUpdate && oldPlugin?.version === '3.0' && apiInternalVersion === '3.0'){
            await reloadV3Plugin(pluginData)
        }
        else{
            loadPlugins()
        }
        return true

    } catch (error) {
        console.error(error)
        const detail = error instanceof Error ? error.message : String(error)
        if (argu.onError) argu.onError(detail || language.errors.noData)
        else alertError(detail ? `${language.errors.noData}\n${detail}` : language.errors.noData)
    }
}

/**
 * Installs plugin files one by one. Every file goes through importPlugin's
 * full checks (safety review, duplicate confirmation) on its own.
 */
export async function importPluginFiles(files: readonly {name:string, data:Uint8Array}[]){
    return runBatchImport(files, async (f) => {
        //support utf-8 with BOM or without BOM
        const jsFile = Buffer.from(f.data).toString('utf-8').replace(/^﻿/gm, "")
        const result = await importPlugin(jsFile, { isTypescript: f.name.endsWith('.ts') })
        return result === 'skipped' ? 'skipped' : result === true
    })
}

let pluginTranslator = false

let v2PreloadAlertShown = false

// Reloading plugins tears down every running plugin, including a provider or
// hook a reply being generated is waiting on (0.7.2: settings are reachable
// while a reply generates). Such a reload waits for the reply to end.
let deferredPluginLoad: Promise<void> | null = null

function liveGenerationRunning(): boolean {
    for (const entry of get(generationStates).values()) {
        if (entry.kind === 'live') return true
    }
    return false
}

export async function loadPlugins() {
    if (liveGenerationRunning()) {
        if (!deferredPluginLoad) {
            notifyInfo(language.errors.pluginReloadAfterGeneration)
            deferredPluginLoad = new Promise<void>((resolve) => {
                let unsubscribe: (() => void) | null = null
                unsubscribe = generationStates.subscribe(safeSubscriber('plugin-reload-after-generation', () => {
                    if (liveGenerationRunning()) return
                    queueMicrotask(() => unsubscribe?.())
                    deferredPluginLoad = null
                    void loadPlugins().finally(resolve)
                }))
            })
        }
        return deferredPluginLoad
    }
    console.log('Loading plugins...')
    let db = getDatabase()


    const enabledPlugins = db.plugins.filter((p: RisuPlugin) => p.enabled && (
        p.version === '3.0' || p.version === '2.1' || (p.version === 2 && db.allowV2Plugin)
    )).map(p => ({
        ...p,
        arguments: p.arguments ? { ...p.arguments } : p.arguments,
        realArg: p.realArg ? { ...p.realArg } : p.realArg,
    }))
    const pluginV2List = enabledPlugins.filter((a: RisuPlugin) => a.version === 2 || a.version === '2.1')
    const pluginV3 = enabledPlugins.filter((a: RisuPlugin) => a.version === '3.0')

    // No enabled plugins: tear down any previously running plugins without
    // paying a blocking /api/plugin-storage/index round-trip at boot. Callers
    // that read/write plugin storage directly still initialize it on demand.
    if (enabledPlugins.length === 0) {
        v2PreloadAlertShown = false
        await loadV2Plugin([])
        await loadV3Plugins([])
        return
    }

    // Plugin values live on the server, never in db.pluginCustomStorage. V3
    // reads on demand; the V2 API is synchronous, so any enabled V2 plugin
    // forces a full preload into the store's cache.
    let storageReady = true
    try {
        await pluginStorageStore.init()
        if (pluginV2List.length > 0) await pluginStorageStore.preloadAll()
    } catch (e) {
        storageReady = false
        console.error('[pluginStorage] init failed', e)
    }

    if (storageReady || pluginV2List.length === 0) {
        v2PreloadAlertShown = false
        await loadV2Plugin(pluginV2List)
    } else {
        // Never run V2 plugins against an empty store: their sync reads would
        // all return null and a plugin that then writes its defaults overwrites
        // the real data on the server. Tear down any previous V2 state (unload
        // hooks, provider maps) and leave them off until the next loadPlugins().
        // loadPlugins() is re-run by settings toggles and plugin managers;
        // one alert per outage, not one per call.
        if (!v2PreloadAlertShown) {
            v2PreloadAlertShown = true
            alertError(language.pluginStorageV2PreloadFailed)
        }
        await loadV2Plugin([])
    }
    await loadV3Plugins(pluginV3)
}

// Moved to pluginRegistry.ts (0.9.0 R5); re-exported, same objects.
export { pluginV2 } from './pluginRegistry';
export type { PluginV2ProviderArgument, PluginV2ProviderOptions, PluginV2ProviderResult, EditFunction } from './pluginRegistry';

export const allowedDbKeys = [
    'characters',
    'modules',
    'enabledModules',
    'moduleIntergration',
    'pluginV2',
    'personas',
    'plugins',
    'pluginCustomStorage',
    'temperature',
    'maxContext',
    'maxResponse',
    'frequencyPenalty',
    'PresensePenalty',
    'theme',
    'textTheme',
    'lineHeight',
    'seperateModelsForAxModels',
    'seperateModels',
    'customCSS',
    'guiHTML',
    'colorSchemeName',
    'selectedPersona',
    'characterOrder'
]

export const getV2PluginAPIs = (origin: PluginOrigin = { serving: () => awaitedProviderGenerations().length > 0 }) => {
    return {
        risuFetch: (url: string, options?: Parameters<typeof globalFetch>[1]) =>
            pluginLegacy(origin, url, withPluginFetchLog(options), globalFetch),
        nativeFetch: (url: string, options: Parameters<typeof fetchNative>[1]) =>
            pluginNative(origin, url, withPluginFetchLog(options), fetchNative),
        getArg: (arg: string) => {
            const db = getDatabase()
            const [name, realArg] = arg.split('::')
            for (const plugin of db.plugins) {
                if (plugin.name === name) {
                    return plugin.realArg[realArg]
                }
            }
        },
        getChar: () => {
            // Sync API: lazy asset manifests are filled from cache when possible.
            // The generating character inside a hook the send awaits (0.7.2).
            return hydratePluginCharacterSnapshotSync(getCharacterByIndex(pluginCharIndex(), { snapshot: true }))
        },
        setChar: (char: any) => {
            const db = getDatabase()
            // The character the plugin hands back (by chaId), not whatever
            // sits at the current position (generationPin.pluginWriteCharIndex).
            const charid = pluginWriteCharIndex(char?.chaId)
            const stored = db.characters[charid]
            const incoming = restorePluginCharacterManifest(char, stored)
            // Placeholders and unedited filled chats keep the stored chat;
            // edited unopened chats are queued for saving (pluginChatAccess).
            const chatWrites = mergePluginCharacterChats(incoming, stored)
            db.characters[charid] = incoming
            setDatabaseLite(db)
            trackPluginCharacterWrite(db.characters[charid]?.chaId ?? stored?.chaId, chatWrites)
        },
        addProvider: (name: string, func: (arg: PluginV2ProviderArgument, abortSignal?: AbortSignal) => Promise<{ success: boolean, content: string, noRetry?: boolean }>, options?: PluginV2ProviderOptions) => {
            let provs = get(customProviderStore)
            provs.push(name)
            pluginV2.providers.set(name, func)
            pluginV2.providerOptions.set(name, options ?? {})
            customProviderStore.set(provs)
        },
        addRisuScriptHandler: (name: ScriptMode, func: EditFunction) => {
            if (pluginV2['edit' + name]) {
                pluginV2['edit' + name].add(func)
            }
            else {
                throw (`script handler named ${name} not found`)
            }
        },
        removeRisuScriptHandler: (name: ScriptMode, func: EditFunction) => {
            if (pluginV2['edit' + name]) {
                pluginV2['edit' + name].delete(func)
            }
            else {
                throw (`script handler named ${name} not found`)
            }
        },
        addRisuReplacer: (name: string, func: ReplacerFunction) => {
            if (pluginV2['replacer' + name]) {
                pluginV2['replacer' + name].add(func)
            }
            else {
                throw (`replacer handler named ${name} not found`)
            }
        },
        removeRisuReplacer: (name: string, func: ReplacerFunction) => {
            if (pluginV2['replacer' + name]) {
                pluginV2['replacer' + name].delete(func)
            }
            else {
                throw (`replacer handler named ${name} not found`)
            }
        },
        addRisuChatListener: (mode: string, func: ChatOutputListener) => {
            if (mode === 'output') {
                pluginV2.chatOutput.add(func)
            }
            else {
                throw (`chat listener mode ${mode} not found`)
            }
        },
        removeRisuChatListener: (mode: string, func: ChatOutputListener) => {
            if (mode === 'output') {
                pluginV2.chatOutput.delete(func)
            }
            else {
                throw (`chat listener mode ${mode} not found`)
            }
        },
        onUnload: (func: () => void | Promise<void>) => {
            pluginV2.unload.add(func)
        },
        setArg: (arg: string, value: string | number) => {
            const db = getDatabase();
            const [name, realArg] = arg.split("::");
            for (const plugin of db.plugins) {
                if (plugin.name === name) {
                    plugin.realArg[realArg] = value;
                }
            }
        },
        safeGlobalThis: {} as any,
        getSafeGlobalThis: () => {
            if(Object.keys(globalThis.__pluginApis__.safeGlobalThis).length > 0){
                return globalThis.__pluginApis__.safeGlobalThis;
            }
            //safeGlobalThis
            const keys = Object.keys(globalThis);
            const safeGlobal: any = {};
            const allowedKeys = [
                'console',
                'TextEncoder',
                'TextDecoder',
                'URL',
                'URLSearchParams',
                'Blob',
                'File',
            ]
            for (const key of keys) {
                if(allowedKeys.includes(key)){
                    safeGlobal[key] = (globalThis as any)[key];
                }
            }

            //compatibility layer with old unsafe APIs

            //from PBV2
            safeGlobal.showDirectoryPicker = window.showDirectoryPicker
            safeGlobal.showSaveFilePicker = async (options?: { suggestedName?: string; types?: Array<{ accept?: Record<string, string[]> }> }) => {
                const suggested = (options?.suggestedName && options.suggestedName.trim()) || 'download';
                const firstMime = options?.types?.[0]?.accept ? Object.keys(options.types[0].accept)[0] : undefined;
                const mimeType = firstMime || 'application/octet-stream';
                return {
                    kind: 'file',
                    name: suggested,
                    async createWritable() {
                        const chunks: BlobPart[] = [];
                        let closed = false;
                        return {
                            async write(chunk: any) {
                                if (closed) throw new TypeError('Writable stream is closed');
                                if (chunk && typeof chunk === 'object' && 'type' in chunk) {
                                    if (chunk.type === 'write' && 'data' in chunk) chunks.push(chunk.data);
                                    return;
                                }
                                chunks.push(chunk);
                            },
                            async close() {
                                if (closed) return;
                                closed = true;
                                const rawName = typeof suggested === 'string' ? suggested.trim() : '';
                                const safeName = (rawName.replace(/[\r\n\0\\/]+/g, '_').replace(/^\.+$/, '') || 'download').slice(0, 180);
                                await downloadFile(safeName, new Blob(chunks, { type: mimeType }));
                            },
                            async abort() {
                                closed = true;
                                chunks.length = 0;
                            }
                        };
                    }
                };
            };
            safeGlobal.downloadFile = (filename: string, data: Uint8Array | ArrayBuffer | string | Blob, mimeType?: string) =>
                globalThis.__pluginApis__.downloadFile(filename, data, mimeType);

            safeGlobal.DBState = {
                db: toGetter(
                    globalThis.__pluginApis__.getDatabase
                )
            }
            safeGlobal.setInterval = (...args: any[]) => {
                //@ts-expect-error spreading any[] into setInterval params causes type mismatch with TimerHandler signature
                return globalThis.setInterval(...args);
            }
            safeGlobal.setTimeout = (...args: any[]) => {
                //@ts-expect-error spreading any[] into setTimeout params causes type mismatch with TimerHandler signature
                return globalThis.setTimeout(...args);
            }
            safeGlobal.clearInterval = (...args: any[]) => {
                //@ts-expect-error spreading any[] into clearInterval - first arg should be number | undefined
                return globalThis.clearInterval(...args);
            }
            safeGlobal.clearTimeout = (...args: any[]) => {
                //@ts-expect-error spreading any[] into clearTimeout - first arg should be number | undefined
                return globalThis.clearTimeout(...args);
            }
            safeGlobal.alert = globalThis.alert;
            safeGlobal.confirm = globalThis.confirm;
            safeGlobal.prompt = globalThis.prompt;
            safeGlobal.innerWidth = window.innerWidth;
            safeGlobal.innerHeight = window.innerHeight;
            safeGlobal.getComputedStyle = window.getComputedStyle
            safeGlobal.navigator = window.navigator;
            safeGlobal.localStorage = globalThis.__pluginApis__.safeLocalStorage;
            safeGlobal.indexedDB = globalThis.__pluginApis__.safeIdbFactory;
            safeGlobal.__pluginApis__ = globalThis.__pluginApis__
            safeGlobal.Object = Object;
            safeGlobal.Array = Array;
            safeGlobal.String = String;
            safeGlobal.Number = Number;
            safeGlobal.Boolean = Boolean;
            safeGlobal.Math = Math;
            safeGlobal.Date = Date;
            safeGlobal.RegExp = RegExp;
            safeGlobal.Error = Error;
            safeGlobal.Function = globalThis.__pluginApis__.SafeFunction;
            safeGlobal.document = globalThis.__pluginApis__.safeDocument;
            safeGlobal.addEventListener = (...args: any[]) => {
                //@ts-expect-error spreading any[] into addEventListener - expects (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions)
                window.addEventListener(...args);
            }
            safeGlobal.removeEventListener = (...args: any[]) => {
                //@ts-expect-error spreading any[] into removeEventListener - expects (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions)
                window.removeEventListener(...args);
            }
            return safeGlobal;
        },
        safeLocalStorage: new SafeLocalStorage(),
        safeIdbFactory: SafeIdbFactory,
        safeDocument: SafeDocument,
        alertStore: {
            set: (msg: string) => {}
        },
        apiVersion: "2.1",
        apiVersionCompatibleWith: ["2.0","2.1"],
        getDatabase: () => {
            const db = DBState?.db
            if(!db){
                return {}
            }
            return new Proxy(db, {
                get(target, prop) {
                    // Live store view; the real DB field is always {} (see pluginDbProxy).
                    if (prop === PLUGIN_CUSTOM_STORAGE_KEY) {
                        return pluginCustomStorageProxy();
                    }
                    if (typeof prop === 'string' && allowedDbKeys.includes(prop)) {
                        if (prop === 'characters') notePluginCharacterAccess()
                        return (target as any)[prop];
                    }
                    // Custom props map to plugin storage (server-backed, not the DB).
                    console.log('Getting custom db property', prop.toString());
                    return pluginStorageStore.getItemSync(prop.toString()) ?? undefined;
                },
                set(target, prop, value) {
                    if (typeof prop === 'string' && applyPluginDbKey(prop, value)) {
                        return true;
                    }
                    if (typeof prop === 'string' && allowedDbKeys.includes(prop)) {
                        const trackChats = prop === 'characters' ? mergePluginCharactersArray(value) : null;
                        (target as any)[prop] = restorePluginDbKey(prop, value, target as any);
                        trackChats?.();
                        return true;
                    }
                    else{
                        console.log('Setting custom db property', prop.toString(), value);
                        pluginStorageStore.setItemSync(prop.toString(), value);
                        return true;
                    }
                },
                ownKeys(target) {
                    const keys = Reflect.ownKeys(target).filter(key => typeof key === 'string' && allowedDbKeys.includes(key));
                    keys.push(...pluginStorageStore.keys());
                    return keys;
                },
                deleteProperty(target, prop) {
                    console.log('Attempt to delete db.' + String(prop) + ' denied in safe database proxy.');
                    return false;
                },
                getPrototypeOf(target) {
                    return Reflect.getPrototypeOf(target);
                },
            })
        },
        // Sync API over the store's cache; loadPlugins() preloads every key
        // when a V2 plugin is enabled. Values never touch db.pluginCustomStorage.
        pluginStorage: {
            getItem: (key: string) => {
                return pluginStorageStore.getItemSync(key) || null;
            },
            setItem: (key: string, value: string) => {
                pluginStorageStore.setItemSync(key, value);
            },
            removeItem: (key: string) => {
                pluginStorageStore.removeItemSync(key);
            },
            clear: () => {
                pluginStorageStore.clearSync();
            },
            key: (index: number) => {
                return pluginStorageStore.key(index);
            },
            keys: () => {
                return pluginStorageStore.keys();
            },
            length: () => {
                return pluginStorageStore.length();
            }
        },
        setDatabaseLite: (newDb: any) => {
            const db = getDatabase();
            let trackChats: (() => void) | null = null;
            for (const key of Object.keys(newDb)) {
                if (applyPluginDbKey(key, newDb[key])) {
                    continue;
                }
                if (allowedDbKeys.includes(key)) {
                    // characters: merge chats against the stored ones first (pluginChatAccess)
                    if (key === 'characters') trackChats = mergePluginCharactersArray(newDb[key]);
                    (db as any)[key] = restorePluginDbKey(key, newDb[key], db);
                }
                else{
                    pluginStorageStore.setItemSync(key, newDb[key]);
                }
            }
            DBState.db = db;
            trackChats?.();
        },
        setDatabase: async (newDb: any) => {
            const db = getDatabase();
            let trackChats: (() => void) | null = null;
            for (const key of Object.keys(newDb)) {
                if (key === 'plugins') {
                    console.warn('[WARN] Plugin attempted to access plugin directly. this would be blocked in future versions. Instead, use the provided APIs to manage plugins. Attempting to handle plugin installation via plugin for new plugins in the provided database object.')
                    await installApprovedPlugins(newDb.plugins, handlePluginInstallViaPlugin, {
                        get: () => db.plugins ?? [],
                        set: (plugins) => { db.plugins = plugins },
                    })
                    continue
                }
                
                if (applyPluginDbKey(key, newDb[key])) {
                    continue;
                }
                if (allowedDbKeys.includes(key)) {
                    if (key === 'characters') trackChats = mergePluginCharactersArray(newDb[key]);
                    (db as any)[key] = restorePluginDbKey(key, newDb[key], db);
                }
                else{
                    pluginStorageStore.setItemSync(key, newDb[key]);
                }
            }
            setDatabase(db);
            trackChats?.();
        },
        SafeFunction: new Proxy(Function, {
            construct(target, args) {
                return function() {
                    return globalThis.__pluginApis__.getSafeGlobalThis();
                }
            },
            
            //call too
            apply(target, thisArg, args) {
                return function() {
                    return globalThis.__pluginApis__.getSafeGlobalThis();
                }
            }

        }),
        loadPlugins: loadPlugins,
        readImage: (path:string) => {
            if(path.startsWith('assets/')){
                //trim assets/ prefix temporarily
                path = path.slice(7);
            }
            if(path.includes('/') || path.includes('\\')){
                throw new Error("readImage path cannot contain '/' or '\\' for security reasons, except assets/ prefix.");
            }
            //re-add assets/ prefix
            return readImage('assets/' + path);
        },
        saveAsset: (data:Uint8Array) => {
            return saveAsset(data);
        },
        downloadFile: async (filename: string, data: Uint8Array | ArrayBuffer | string | Blob, mimeType?: string) => {
            const rawName = typeof filename === 'string' ? filename.trim() : '';
            const safeName = (rawName.replace(/[\r\n\0\\/]+/g, '_').replace(/^\.+$/, '') || 'download').slice(0, 180);
            if (data instanceof Blob) {
                await downloadFile(safeName, data);
            } else if (typeof data === 'string') {
                await downloadFile(safeName, new Blob([data], { type: mimeType || 'text/plain;charset=utf-8' }));
            } else if (data instanceof ArrayBuffer) {
                await downloadFile(safeName, new Blob([data], { type: mimeType || 'application/octet-stream' }));
            } else if (ArrayBuffer.isView(data)) {
                const copy = new Uint8Array(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
                await downloadFile(safeName, new Blob([copy], { type: mimeType || 'application/octet-stream' }));
            } else {
                throw new Error('Invalid data for downloadFile');
            }
            return true;
        },

    }
}

export async function loadV2Plugin(plugins: RisuPlugin[]) {

    if (pluginV2.loaded) {
        for (const unload of pluginV2.unload) {
            await unload()
        }

        pluginV2.providers.clear()
        pluginV2.editdisplay.clear()
        pluginV2.editoutput.clear()
        pluginV2.editprocess.clear()
        pluginV2.editinput.clear()
        pluginV2.chatOutput.clear()
    }

    pluginV2.loaded = true

    globalThis.__pluginApis__ = getV2PluginAPIs()

    for (const plugin of plugins) {
        if (mobileShell()) await new Promise(resolve => setTimeout(resolve, 16))
        let data = ''
        let version = plugin.version || 2

        const createRealScript = (data:string): string => {
            const tt = (window as unknown as Window & {
                trustedTypes?: {
                    createPolicy: (name: string, rules: { createScript: (input: string) => string }) => { createScript: (input: string) => string }
                }
            }).trustedTypes
            const policyFactory = tt ?? {
                createPolicy: (_name: string, rules: { createScript: (input: string) => string }) => rules // Just return the rules object as the "policy"
            }

            const policy = policyFactory.createPolicy('plugin-policy', {
                createScript: (_input) => {
                    return `(async () => {
                        const risuFetch = globalThis.__pluginApis__.risuFetch
                        const nativeFetch = globalThis.__pluginApis__.nativeFetch
                        const getArg = globalThis.__pluginApis__.getArg
                        const printLog = globalThis.__pluginApis__.printLog
                        const getChar = globalThis.__pluginApis__.getChar
                        const setChar = globalThis.__pluginApis__.setChar
                        const addProvider = globalThis.__pluginApis__.addProvider
                        const addRisuScriptHandler = globalThis.__pluginApis__.addRisuScriptHandler
                        const removeRisuScriptHandler = globalThis.__pluginApis__.removeRisuScriptHandler
                        const addRisuReplacer = globalThis.__pluginApis__.addRisuReplacer
                        const removeRisuReplacer = globalThis.__pluginApis__.removeRisuReplacer
                        const onUnload = globalThis.__pluginApis__.onUnload
                        const setArg = globalThis.__pluginApis__.setArg
                        const saveAsset = globalThis.__pluginApis__.saveAsset
                        const readImage = globalThis.__pluginApis__.readImage
                        ${version === '2.1' ? `
                            const safeGlobalThis = globalThis.__pluginApis__.getSafeGlobalThis()
                            const Risuai = globalThis.__pluginApis__
                            const safeLocalStorage = globalThis.__pluginApis__.safeLocalStorage
                            const safeIdbFactory = globalThis.__pluginApis__.safeIdbFactory
                            const alertStore = globalThis.__pluginApis__.alertStore
                            const safeDocument = globalThis.__pluginApis__.safeDocument
                            const getDatabase = globalThis.__pluginApis__.getDatabase
                            const setDatabaseLite = globalThis.__pluginApis__.setDatabaseLite
                            const setDatabase = globalThis.__pluginApis__.setDatabase
                            const loadPlugins = globalThis.__pluginApis__.loadPlugins
                            const SafeFunction = globalThis.__pluginApis__.SafeFunction
                        ` : ''}

                        ${data}
                    })();`
                }
            });

            return policy.createScript(data);
        }

        if(version === '2.1'){
            const loadStart = recordPluginLoadStart(plugin.name, '2.1', (plugin.script?.length ?? 0) * 2)
            const safety = (await checkCodeSafety(plugin.script))
            data = safety.modifiedCode
            console.log('Loading V2.1 Plugin', plugin.name)

            try {
                new Function(createRealScript(data))()
                recordPluginLoadEnd(plugin.name, loadStart)
            } catch (error) {
                recordPluginLoadEnd(plugin.name, loadStart, error)
                console.error(error)
            }

            console.log('Loaded V2.1 Plugin', plugin.name)
        }
        else{
            data = plugin.script
            console.log('Loading V2.0 Plugin', plugin.name)

            if(DBState.db.allowV2Plugin){
                const loadStart = recordPluginLoadStart(plugin.name, '2.0', (plugin.script?.length ?? 0) * 2)
                try {
                    new Function(createRealScript(data))()
                    recordPluginLoadEnd(plugin.name, loadStart)
                } catch (error) {
                    recordPluginLoadEnd(plugin.name, loadStart, error)
                    console.error(error)
                }

                console.warn(`Plugin 2.0 support is deprecated and disabled by default. Please update plugin "${plugin.name}" to API version 3.0`)
            }
            else{
                console.warn(`Plugin 2.0 is disabled by default. Enable deprecated V2.0 plugin support in advanced settings to run plugin "${plugin.name}", and please update it to API version 3.0`)
            }
        }
    }
}

export async function translatorPlugin(text: string, from: string, to: string) {
    return false
}

// Moved to pluginRegistry.ts (0.9.0 R5); re-exported.
export { pluginProcess } from './pluginRegistry';

export async function handlePluginInstallViaPlugin(plugins: RisuPlugin[]){

    const trimmedPlugins: RisuPlugin[] = []
    for(const plugin of plugins){
        if(!DBState.db.plugins.find((p: RisuPlugin) => p.name === plugin.name && p.script === plugin.script)){

            if(plugin.version !== '3.0'){
                console.warn(`Plugin "${plugin.name}" has version "${plugin.version}", which is not supported for installation via plugin. Only API version 3.0 plugins can be installed via plugin. Skipping installation of this plugin.`)
                continue
            }
            const replacing = DBState.db.plugins.some((p: RisuPlugin) => p.name === plugin.name)
            const message = replacing ? language.confirmReplacePluginViaPlugin : language.confirmInstallPluginViaPlugin
            const confirmation = await alertConfirm(message.replace('{plugin}', plugin.name))
            if(confirmation){
                trimmedPlugins.push(plugin)
            }
        }
        else{
            console.warn(`Plugin "${plugin.name}" already exists, skipping installation via plugin.`)
        }
    }

    return trimmedPlugins
}
