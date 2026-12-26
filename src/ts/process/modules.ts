import { language } from "src/lang"
import { alertClear, alertConfirm, alertError, alertModuleSelect, alertNormal, alertWaitIfTransitional, notifySuccess } from "../alert"
import { getCurrentCharacter, getCurrentChat, getShownCharacter, getShownChat, getDatabase, type customscript, type loreBook, type triggerscript } from "../storage/database.svelte";
import { AppendableBuffer, downloadFile, loadAssetManifestItems, LocalWriter, readImage, saveAsset } from "../globalApi.svelte";
import { checkPersonaBinded, selectFileByDom, sleep } from "../util"
import { runBatchImport } from "../batchImport"
import { v4 } from "uuid"
import { convertExternalLorebook } from "./lorebook.svelte"
import { compressImage } from '../media'
import type { AssetManifestDescriptor } from '../storage/nodeStorage'
import { decodeRPack, encodeRPack } from "../rpack/rpack_js"
import { alertStore, DBState, HideIconStore, moduleBackgroundEmbedding, ReloadGUIPointer } from "../stores.svelte"
import { setModuleUpdateHandler } from "../storeHooks"
import {get} from "svelte/store"
import { withShownScope } from "./generationPin"
import { convertCharacterToModule, convertModuleToCharacter } from "../interchangeability"
import { compressionPassesThrough, ContainerExport, ContainerServerError, noteContainerFallback, serverAssetInfo, serverContainersAvailable, serverImport, type ServerModulePart } from "./containerServer"

export interface MCPModule{
    url: string
}

export interface RisuModule{
    name: string
    description: string
    /** Optional folder membership (see `db.moduleFolders`). Missing means uncategorized. */
    folderId?: string
    lorebook?: loreBook[]
    regex?: customscript[]
    cjs?: string
    trigger?: triggerscript[]
    id: string
    lowLevelAccess?: boolean
    hideIcon?: boolean
    backgroundEmbedding?:string
    assets?:[string,string,string][]
    assetManifest?:AssetManifestDescriptor
    namespace?:string
    customModuleToggle?:string
    mcp?:MCPModule
    icon?:string
}

export async function hydrateModuleAssets(module: RisuModule): Promise<RisuModule> {
    if (Array.isArray(module.assets) || !module.assetManifest) return module
    const hydrated = safeStructuredClone(module)
    hydrated.assets = await loadAssetManifestItems(module.assetManifest) as [string, string, string][]
    delete hydrated.assetManifest
    return hydrated
}

export async function exportModule(module:RisuModule, arg:{
    alertEnd?:boolean
} = {}){
    module = await hydrateModuleAssets(module)
    const alertEnd = arg.alertEnd ?? true
    // CHARX uses the card converter. Keep it off the module processing path
    // so loading modules cannot pull character management back into the core.
    const { exportCharacterCard } = await import("../characterCards")

    const char = convertModuleToCharacter(module)
    if(!char.image){
        const res = await fetch('/none.webp')
        const data = new Uint8Array(await res.arrayBuffer())
        char.image = await saveAsset(data)
        char.extentions ??= {}
        char.extentions['moduleNoneImage'] = true
    }
    if(await serverContainersAvailable()){
        // the server assembles the file and hands it out by URL (no LocalWriter)
        await exportCharacterCard(char, 'charx', {
            spec: 'v3',
            fileName: module.name + '.module.charx',
            quiet: true,
        })
    }
    else{
        const writer = new LocalWriter()
        await writer.init(module.name + '.module', ['charx'])
        await exportCharacterCard(char, 'charx', {
            spec: 'v3',
            writer
        })
    }
    if(alertEnd){
        alertNormal(language.successExport)
    }
}

/** The .risum main JSON exportModuleLegacy writes (asset paths blanked). */
function moduleLegacyMainJson(module:RisuModule){
    module = safeStructuredClone(module)
    module.assets ??= []
    module.assets = module.assets.map((asset) => {
        return [asset[0], '', asset[2]] as [string,string,string]
    })
    return JSON.stringify({
        module: module,
        type: 'risuModule'
    }, null, 2)
}

/**
 * exportModuleLegacy with the file assembled on the server: compressImage
 * still runs here for each image it would change; other assets are copied by
 * the server from storage. Returns false when the server path is not usable
 * (nothing was downloaded).
 */
async function exportModuleLegacyServer(module:RisuModule): Promise<boolean>{
    if(!(await serverContainersAvailable())){
        return false
    }
    const assets = module.assets ?? []
    let session: ContainerExport | null = null
    try {
        session = await ContainerExport.start('risum', module.name + '.risum')
        await session.part('main', Buffer.from(moduleLegacyMainJson(module), 'utf-8'))
        const info = await serverAssetInfo(assets.map((a) => a[1]))
        for(let i=0;i<assets.length;i++){
            const asset = assets[i]
            alertWaitIfTransitional(`Loading... (Adding Assets ${i} / ${assets.length})`)
            const inf = info.get(asset[1])
            if(compressionPassesThrough(inf, !!DBState.db.imageCompression)){
                await session.part('asset', { asset: asset[1] })
                continue
            }
            let rData = await readImage(asset[1])
            if(!rData){
                rData = new Uint8Array(0) //blank buffer
            }
            await session.part('asset', Buffer.from(await compressImage(rData)))
        }
        const done = await session.finish()
        await session.deliver(done.url)
        return true
    } catch (error) {
        await session?.abort()
        if(error instanceof ContainerServerError){
            noteContainerFallback('export risum', error)
            return false
        }
        throw error
    }
}

export async function exportModuleLegacy(module:RisuModule, arg:{
    alertEnd?:boolean
    saveData?:boolean
} = {}){
    module = await hydrateModuleAssets(module)
    const alertEnd = arg.alertEnd ?? true
    const saveData = arg.saveData ?? true
    if(saveData && await exportModuleLegacyServer(module)){
        // downloaded from the server; the bytes never were in this page
        if(alertEnd){
            notifySuccess(language.successExport)
        }
        return new Uint8Array(0)
    }
    const apb = new AppendableBuffer()
    const writeLength = (len:number) => {
        const lenbuf = Buffer.alloc(4)
        lenbuf.writeUInt32LE(len, 0)
        apb.append(lenbuf)
    }
    const writeByte = (byte:number) => {
        //byte is 0-255
        const buf = Buffer.alloc(1)
        buf.writeUInt8(byte, 0)
        apb.append(buf)
    }

    const assets = module.assets ?? []
    const mainbuf = await encodeRPack(Buffer.from(moduleLegacyMainJson(module), 'utf-8'))

    writeByte(111) //magic number
    writeByte(0) //version
    writeLength(mainbuf.length)
    apb.append(mainbuf)

    for(let i=0;i<assets.length;i++){
        const asset = assets[i]
        writeByte(1) //mark as asset
        alertWaitIfTransitional(`Loading... (Adding Assets ${i} / ${assets.length})`)
        let rData = await readImage(asset[1])
        if(!rData){
            rData = new Uint8Array(0) //blank buffer
        }
        let encoded = await encodeRPack(Buffer.from(await compressImage(rData)))
        writeLength(encoded.length)
        apb.append(encoded)
    }

    writeByte(0) //end of file

    if(saveData){
        await downloadFile(module.name + '.risum', apb.buffer)
    }
    if(alertEnd){
        notifySuccess(language.successExport)
    }

    return apb.buffer
}

/**
 * Reads a .risum. On a RisuPost server the server unpacks it (rpack + assets
 * straight into storage); otherwise, or when the server hands the file back,
 * readModuleLegacy does it here.
 */
export async function readModule(buf:Uint8Array|Blob):Promise<RisuModule> {
    const r = await serverImport('risum', buf)
    if(r && r.kind === 'risum'){
        return await moduleFromParts(r.main, r.typeOk, r.assets)
    }
    const b = buf instanceof Uint8Array ? Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength) : Buffer.from(await buf.arrayBuffer())
    return await readModuleLegacy(b)
}

/** A module.risum the server unpacked (inside a charx). */
export async function readModuleFromServerPart(part: ServerModulePart):Promise<RisuModule> {
    if('raw' in part){
        return await readModuleLegacy(Buffer.from(part.raw.buffer, part.raw.byteOffset, part.raw.byteLength))
    }
    return await moduleFromParts(part.main, part.typeOk, part.assets)
}

function clearModuleProgress() {
    const type = get(alertStore)?.type
    if (type === 'wait' || type === 'progress') alertClear()
}

/**
 * The rest of readModule once the server has decoded the main JSON and saved
 * the assets: `assets[i]` is the saved path of blob i (null where the module
 * had no metadata for it — readModule's "Missing asset metadata" failure).
 */
async function moduleFromParts(mainBytes:Uint8Array, typeOk:boolean, assets:(string|null)[]):Promise<RisuModule> {
    const main:{
        type:'risuModule'
        module:RisuModule
    } = JSON.parse(Buffer.from(mainBytes.buffer, mainBytes.byteOffset, mainBytes.byteLength).toString())

    if(main.type !== 'risuModule'){
        console.error("Invalid module type")
        alertError(language.errors.noData)
        return
    }
    let module = main.module
    let failed = 0
    try {
        for(let i=0;i<assets.length;i++){
            try {
                if (!module.assets?.[i] || assets[i] == null) {
                    throw new Error(`Missing asset metadata for index ${i}`)
                }
                module.assets[i][1] = assets[i]
            } catch {
                failed += 1
            }
        }
        if (failed > 0) {
            throw new Error(`Failed to save ${failed} assets`)
        }
    } finally {
        clearModuleProgress()
    }
    void typeOk
    module.id = v4()
    delete module.mcp
    return module
}

export async function readModuleLegacy(buf:Buffer):Promise<RisuModule> {
    let pos = 0

    const readLength = () => {
        const len = buf.readUInt32LE(pos)
        pos += 4
        return len
    }
    const readByte = () => {
        const byte = buf.readUInt8(pos)
        pos += 1
        return byte
    }
    const readData = (len:number) => {
        const data = buf.subarray(pos, pos + len)
        pos += len
        return data
    }

    if(readByte() !== 111){
        console.error("Invalid magic number")
        alertError(language.errors.noData)
        return
    }
    if(readByte() !== 0){ //Version check
        console.error("Invalid version")
        alertError(language.errors.noData)
        return
    }

    const mainLen = readLength()
    const mainData = readData(mainLen)
    const main:{
        type:'risuModule'
        module:RisuModule
    } = JSON.parse(Buffer.from(await decodeRPack(mainData)).toString())

    if(main.type !== 'risuModule'){
        console.error("Invalid module type")
        alertError(language.errors.noData)
        return
    }

    let module = main.module

    const maxConcurrentAssetSaves = 10
    const retryDelayMs = 5000
    const maxRetries = 3
    const totalAssets = module.assets?.length ?? 0
    let completed = 0

    type AssetTask = {
        index: number
        data: Uint8Array
    }

    const runAssetTasks = async (tasks: AssetTask[]) => {
        if (tasks.length === 0) {
            return { failed: [] as AssetTask[], firstError: null as Error | null }
        }
        const inFlight = new Set<Promise<void>>()
        const failed: AssetTask[] = []
        let firstError: Error | null = null
        let blocked: unknown
        const runTask = (task: AssetTask) => {
            const promise = (async () => {
                try {
                    const decoded = await decodeRPack(task.data)
                    if (!module.assets?.[task.index]) {
                        throw new Error(`Missing asset metadata for index ${task.index}`)
                    }
                    module.assets[task.index][1] = await saveAsset(decoded)
                    completed += 1
                } catch (error) {
                    if ((error as { status?: number })?.status === 423) blocked = error
                    firstError ??= error instanceof Error ? error : new Error(String(error))
                    failed.push(task)
                } finally {
                    if (!blocked) alertWaitIfTransitional(`Loading... (Adding Assets ${completed} / ${totalAssets})`)
                }
            })()
            inFlight.add(promise)
            promise.finally(() => inFlight.delete(promise))
        }

        for (const task of tasks) {
            while (inFlight.size >= maxConcurrentAssetSaves) {
                await Promise.race(inFlight)
            }
            if (blocked) break
            runTask(task)
        }

        await Promise.all(inFlight)
        if (blocked) throw blocked
        return { failed, firstError }
    }

    const tasks: AssetTask[] = []
    let i = 0
    while(true){
        const mark = readByte()
        if(mark === 0){
            break
        }
        if(mark !== 1){
            alertError(language.errors.noData)
            return
        }
        const len = readLength()
        const data = readData(len)
        tasks.push({
            index: i,
            data
        })
        i++
    }

    try {
        let runResult = await runAssetTasks(tasks)
        let retryCount = 0
        while (runResult.failed.length > 0 && retryCount < maxRetries) {
            await sleep(retryDelayMs)
            retryCount += 1
            runResult = await runAssetTasks(runResult.failed)
        }
        if (runResult.failed.length > 0) {
            const detail = runResult.firstError?.message ? `: ${runResult.firstError.message}` : ''
            throw new Error(`Failed to save ${runResult.failed.length} assets${detail}`)
        }
    } finally {
        clearModuleProgress()
    }

    module.id = v4()
    delete module.mcp
    return module
}

export async function importModule(){
    // File objects, not their bytes: .risum / .charx stream to the server
    const files = await selectFileByDom(['json', 'lorebook', 'risum', 'charx'], 'multiple')
    if(!files || files.length === 0){
        return
    }
    await importModuleFiles(files.map((file) => ({ name: file.name, data: file })))
}

/** Imports module files one by one; success = a module was added. */
export async function importModuleFiles(files: readonly {name:string, data:Uint8Array|Blob}[]){
    return runBatchImport(files, async (f, session) => {
        const before = getDatabase().modules.length
        if (await importModuleFile(f, session) === 'skipped') return 'skipped'
        return getDatabase().modules.length > before
    })
}

async function importModuleFile(f:{name:string, data:Uint8Array|Blob}, session: AbortSignal){
    const db = getDatabase()
    if(f.name.endsWith('.charx')){
        try {
            const { importCharacterProcess } = await import("../characterCards")
            const char = await importCharacterProcess({
                name: f.name,
                data: f.data instanceof Uint8Array ? Buffer.from(f.data) : (f.data instanceof File ? f.data : new File([f.data], f.name)),
                returnCharacter: true
            })
            if (session.aborted) return
            if(!char || typeof char === 'number'){
                alertError(language.errors.noData)
                return
            }
            const module = convertCharacterToModule(char)
            db.modules.push(module)
        } catch (error) {
            if (session.aborted || (error as { status?: number })?.status === 423) throw error
            console.error(error)
            const detail = error instanceof Error ? error.message : String(error)
            alertError(detail ? `${language.errors.noData}\n${detail}` : language.errors.noData)
            return
        }
        notifySuccess(language.successImport)
        return
    }
    if(f.name.endsWith('.risum')){
        try {
            const module = await readModule(f.data instanceof Uint8Array ? Buffer.from(f.data) : f.data)
            if (session.aborted || !module) return
            db.modules.push(module)
            notifySuccess(language.successImport)
        } catch (error) {
            if (session.aborted || (error as { status?: number })?.status === 423) throw error
            console.error(error)
            const detail = error instanceof Error ? error.message : String(error)
            alertError(detail ? `${language.errors.noData}\n${detail}` : language.errors.noData)
        }
        return
    }
    try {
        const fileData = f.data instanceof Uint8Array ? f.data : new Uint8Array(await f.data.arrayBuffer())
        const importData = JSON.parse(Buffer.from(fileData).toString())
        if(importData.type === 'risuModule'){
            if(
                (!importData.name)
                || (!importData.id)
            ){
                alertError(language.errors.noData)
                return
            }
            importData.id = v4()
            delete importData.mcp
            // A hand-edited export may still carry a lazy manifest descriptor;
            // keeping it would make the copy edit the source module's manifest.
            if(importData.assetManifest){
                try {
                    Object.assign(importData, await hydrateModuleAssets(importData))
                } catch {
                    importData.assets = []
                }
                delete importData.assetManifest
            }

            if(importData.lowLevelAccess){
                const conf = await alertConfirm(language.lowLevelAccessConfirm)
                if(!conf){
                    return 'skipped' as const
                }
            }
            db.modules.push(importData)
            notifySuccess(language.successImport)
            return
        }
        // importData.type === 'risu' in conflict with HypaV3 preset exports
        // difference: record vs. array
        if(importData.type === 'risu' && importData.data && Array.isArray(importData.data)){
            const lores:loreBook[] = importData.data
            const importModule = {
                name: importData.name || 'Imported Lorebook',
                description: importData.description || 'Converted from risu lorebook',
                lorebook: lores,
                id: v4()
            }
            db.modules.push(importModule)
            notifySuccess(language.successImport)
            return
        }
        if(importData.entries){
            const lores:loreBook[] = convertExternalLorebook(importData.entries)
            const importModule = {
                name: importData.name || 'Imported Lorebook',
                description: importData.description || 'Converted from external lorebook',
                lorebook: lores,
                id: v4()
            }
            db.modules.push(importModule)
            notifySuccess(language.successImport)
            return
        }
        if(importData.type === 'regex'  && importData.data){
            const regexs:customscript[] = importData.data
            const importModule = {
                name: importData.name || 'Imported Regex',
                description: importData.description || 'Converted from risu regex',
                regex: regexs,
                id: v4()
            }
            db.modules.push(importModule)
            notifySuccess(language.successImport)
            return
        }
    } catch (error) {
        console.error(error)
        const detail = error instanceof Error ? error.message : String(error)
        alertError(detail ? `${language.errors.noData}\n${detail}` : language.errors.noData)
        return
    }

    alertError(language.errors.noData)
}

function getModuleById(id:string){
    const db = getDatabase()
    for(let i=0;i<(db.modules?.length ?? 0);i++){
        if(db.modules[i].id === id){
            return db.modules[i]
        }
    }

    if(id === '$embedded'){
        const persona = checkPersonaBinded()
        if(persona && persona.embeddedModule){
            return persona.embeddedModule
        }
    }
    return null
}

function getModuleByIds(ids:string[], persona?: { embeddedModule?: RisuModule } | null){
    const db = getDatabase()
    const idSet = new Set(ids)
    const modules = (db.modules ?? []).filter(m =>
        idSet.has(m.id) || (m.namespace && idSet.has(m.namespace))
    )
    // The bound persona's embedded module lives on the persona, not in
    // db.modules; getModules() lists its id but it was never resolved here.
    // getModules hands in the persona of the chat it reads (the screen's for
    // 'shown'), so this does not look up "the current chat's" persona again.
    if(idSet.has('$embedded')){
        const embedded = db.modules?.find((m) => m.id === '$embedded') ?? persona?.embeddedModule ?? null
        if(embedded){
            modules.push(embedded)
        }
    }
    return deduplicateModuleById(modules)
}

function deduplicateModuleById(modules:RisuModule[]){
    const ids = new Set<string>()
    let newModules:RisuModule[] = []
    for(let i=0;i<modules.length;i++){
        if(ids.has(modules[i].id)){
            continue
        }
        ids.add(modules[i].id)
        newModules.push(modules[i])
    }
    return newModules
}

let lastModules = ''
let lastModuleData:RisuModule[] = []
let lastLibrary: RisuModule[] | undefined
let lastEmbedded: RisuModule | undefined
let lastLibrarySize = -1
// 'active' (default): the modules of "the current chat" — the generating one
// while a reply runs (process/generationPin.ts). 'shown': the chat on screen.
export function getModules(source: 'active' | 'shown' = 'active'){
    const currentChat = source === 'shown' ? getShownChat() : getCurrentChat()
    const character = source === 'shown' ? getShownCharacter() : getCurrentCharacter()
    // The bound persona belongs to the same chat as the rest: for 'shown' the
    // chat on screen, not "the current chat".
    const persona = source === 'shown' ? withShownScope(() => checkPersonaBinded()) : checkPersonaBinded()
    const db = getDatabase()
    let ids = db.enabledModules ?? []
    if (currentChat){
        ids = ids.concat(currentChat.modules ?? [])
    }
    if(character && character.modules){
        ids = ids.concat(character.modules)
    }
    if(persona && persona.embeddedModule){
        ids = ids.concat([persona.embeddedModule?.id])
    }
    if(db.moduleIntergration){
        const intList = db.moduleIntergration.split(',').map((s) => s.trim())
        ids = ids.concat(intList)
    }
    // Every persona's embedded module shares the id '$embedded', so the
    // persona itself has to be part of the cache key or switching personas
    // would keep serving the previous one's module.
    const idsJoined = JSON.stringify(ids)
    if(lastModules === idsJoined && lastLibrary === db.modules && lastLibrarySize === db.modules?.length
        && lastEmbedded === persona?.embeddedModule){
        return lastModuleData
    }

    const modules:RisuModule[] = ids.length ? getModuleByIds(ids, persona) : []
    lastModules = idsJoined
    lastLibrary = db.modules
    lastLibrarySize = db.modules?.length
    lastEmbedded = persona?.embeddedModule
    lastModuleData = modules
    return modules

}


// A concat per module repeatedly copies all earlier modules. Keep a
// fresh outer array for callers that sort/mutate it, without a spread
// call that overflows the stack on very large imported collections.
function collectModuleItems<T>(getItems: (module: RisuModule) => T[] | undefined): T[] {
    const result: T[] = []
    for (const mod of getModules()) {
        const items = mod && getItems(mod)
        if (!items) continue
        for (let i = 0, n = items.length; i < n; i++) result.push(items[i])
    }
    return result
}

export function getModuleLorebooks() {
    return collectModuleItems(m => m.lorebook)
}

export function getModuleAssets() {
    return collectModuleItems(m => m.assets)
}


export function getModuleTriggers() {
    const modules = getModules()
    let triggers: triggerscript[] = []
    for (const module of modules) {
        if(!module){
            continue
        }
        if (module.trigger) {
            // Copy rather than mutate: getModules() caches the RisuModule objects
            // (lastModuleData), so writing onto `t` writes into the stored module
            // and would leak runtime-only fields (moduleId) into .risum exports.
            for (const t of module.trigger) triggers.push({
                ...t,
                lowLevelAccess: module.lowLevelAccess,
                moduleId: module.id,
            })
        }
    }
    return triggers
}

export function getModuleRegexScripts() {
    return collectModuleItems(m => m.regex)
}

export function getModuleToggles() {
    const modules = getModules()
    let costomModuleToggles: string = ''
    for (const module of modules) {
        if(!module){
            continue
        }
        if (module.customModuleToggle) {
            costomModuleToggles += '\n' + module.customModuleToggle + '\n'
        }
    }
    return costomModuleToggles
}

export function getModuleMcps() {
    const modules = getModules()

    return modules.map((v) => v.mcp?.url).filter((v) => v)
}

export async function applyModule() {
    const sel = await alertModuleSelect()
    if (!sel) {
        return
    }

    const module = safeStructuredClone(getModuleById(sel))
    if (!module) {
        return
    }

    const currentChar = getShownCharacter()
    if (!currentChar) {
        return
    }
    if (module.lorebook) {
        for (const lore of module.lorebook) {
            currentChar.globalLore.push(lore)
        }
    }
    if (module.regex) {
        for (const regex of module.regex) {
            currentChar.customscript.push(regex)
        }
    }
    if (module.trigger) {
        for (const trigger of module.trigger) {
            currentChar.triggerscript.push(trigger)
        }
    }

    notifySuccess(language.successApplyModule)
}

let lastModuleIds:string = ''

export function moduleUpdate(){

    // An imported or edited module can retain its id and array position.
    refreshModules()
    const m = getModules('shown')

    const ids = m.map((m) => m.id).join('-')
    
    let moduleHideIcon = false
    let backgroundEmbedding = ''
    m.forEach((module) => {
        if(!module){
            return
        }

        if(module.hideIcon){
            moduleHideIcon = true
        }
        if(module.backgroundEmbedding){
            backgroundEmbedding += '\n' + module.backgroundEmbedding + '\n'
        }
    })

    moduleBackgroundEmbedding.set(backgroundEmbedding)
    HideIconStore.set(getShownCharacter()?.hideChatIcon || moduleHideIcon)

    if(lastModuleIds !== ids){
        ReloadGUIPointer.set(get(ReloadGUIPointer) + 1)
        lastModuleIds = ids
    }
}
// stores.svelte.ts runs it (storeHooks.ts) when the modules in use may have changed.
setModuleUpdateHandler(moduleUpdate)

export function refreshModules(){
    lastModules = ''
    lastModuleData = []
    lastLibrary = undefined
    lastEmbedded = undefined
    lastLibrarySize = -1
}
