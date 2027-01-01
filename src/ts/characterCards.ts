import { cardFileName } from './cardFileName'
import { alertCardExport, alertClear, alertConfirm, alertError, alertInput, alertNormal, alertStore, alertTOS, alertWait, notifySuccess, notifyError, notifyWarning } from "./alert"
import { defaultSdDataFunc, type character, setDatabase, type customscript, type loreSettings, type loreBook, type triggerscript, importPreset, getDatabase, setDatabaseLite, appVer, newChatModelDefaults } from "./storage/database.svelte"
import { checkNullish, decryptBuffer, isKnownUri, selectFileByDom, sleep } from "./util"
import { language } from "src/lang"
import { v4 as uuidv4, v4 } from 'uuid';
import { AppendableBuffer, BlankWriter, checkCharOrder, downloadFile, forageStorage, loadAsset, loadAssetManifestItems, LocalWriter, readImage, requestImmediateSave, saveAsset, VirtualWriter } from "./globalApi.svelte"
import { get } from "svelte/store"
import { isAnyGenerating } from "./process/generationState"
import { revisedBot } from "./revision"
import { compressImage, getImageType } from "./media"
import { DBState, selectedCharID } from "./stores.svelte"
import { writable, type Writable } from "svelte/store"
import { standaloneWeb } from "./web/standalone"
import { filterBlockedRealmCards, isRealmCreatorBlocked } from "./realmBlocking"
import { loadRealmPage, webHub, type HubCard, type HubQuery } from "./realmClient"
import { characterFormatUpdate } from "./characters"
import { openSettings, SettingsRoute } from "./routing"
import { hasher } from "./hasher"
import { type CharacterCardV3, type LorebookEntry } from '@risuai/ccardlib'
import { reencodeImage } from "./process/files/inlays"
import { PngChunk } from "./pngChunk"
import type { OnnxModelFiles } from "./process/transformers"
import { CharXImporter, CharXWriter, ServerCharXWriter } from "./process/processzip"
import { exportModuleLegacy, readModule, readModuleFromServerPart, readModuleLegacy, type RisuModule } from "./process/modules"
import { compressionPassesThrough, ContainerExport, ContainerImportFatalError, ContainerServerError, noteContainerFallback, serverAssetInfo, serverContainersAvailable, serverImport, ServerPngWriter } from "./process/containerServer"
import { screenRest } from "./sync/screenRest.svelte"
import { alertStore as alertStoreReadable } from "./stores.svelte"
import { normalizeOnboarding } from "./onboarding"
import { runBatchImport } from "./batchImport"
import { cardVersionString, importKindByName, lowerCaseExtension } from "./cardImportRules"



export async function importCharacter() {
    try {
        const files = await selectFileByDom(["*"], 'multiple')
        if(!files){
            return
        }
        await importCharacterFiles(files)
    } catch (error) {
        alertError(error)
        return null
    }
}

/** Imports character files one by one; success = a character was added. */
export async function importCharacterFiles(files: readonly File[]) {
    return runBatchImport(files, async (f) => {
        const before = getDatabase().characters.length
        lowLevelAccessDeclined = false
        try {
            await importCharacterProcess({
                name: f.name,
                data: f
            })
        } finally {
            checkCharOrder()
        }
        if(getDatabase().characters.length > before){
            return true
        }
        // The user said "no" to the low-level access prompt: a choice, not a failure.
        return lowLevelAccessDeclined ? 'skipped' as const : false
    })
}

/** Set when the user declines the low-level access prompt in importCharacterCardSpec. */
let lowLevelAccessDeclined = false

export async function importCharacterProcess<T extends boolean = false>(f:{
    name: string;
    data: Uint8Array|File|ReadableStream<Uint8Array>
    realmId?: string
    returnCharacter?:T //note That this option only works with v3 charx
}):Promise<T extends true ? character | number | null : number | null>{
    if (screenRest.resting) {
        notifyWarning(language.deviceSync?.inactiveWarning || 'This screen is inactive (read-only). Activate this device first before importing.')
        return null
    }
    // Extensions in any case (Bot.CHARX, Card.PNG).
    const lowerName = f.name.toLowerCase()
    if(lowerName.endsWith('json')){
        if(f.data instanceof ReadableStream){
            return null
        }
        const data = f.data instanceof Uint8Array ? f.data : new Uint8Array(await f.data.arrayBuffer())
        const da = JSON.parse(Buffer.from(data).toString('utf-8'))
        const imported = await importCharacterCardSpec(da, undefined, 'normal', {}, null, f.returnCharacter, f.realmId)
        if(imported){
            if(f.returnCharacter){
                return imported as any
            }
            let db = getDatabase()
            return db.characters.length - 1 as any
        }
        if((da.char_name || da.name) && (da.char_persona || da.description) && (da.char_greeting || da.first_mes)){
            const legacy = convertOffSpecCards(da)
            if(f.returnCharacter){
                return legacy as any
            }
            let db = getDatabase()
            db.characters.push(legacy)
            setDatabaseLite(db)
            notifySuccess(language.importedCharacter)
            return
        }
        else{
            alertError(language.errors.noData)
            return
        }
    }
    let db = getDatabase()
    db.statics.imports += 1

    if(lowerName.endsWith('charx') || lowerName.endsWith('jpg') || lowerName.endsWith('jpeg')){
        console.log('reading charx')
        alertStore.set({
            type: 'wait',
            msg: 'Loading... (Reading)'
        })

        // 0.8.0: the server unpacks the zip and stores the assets (null = this page does it)
        let fromServer: Awaited<ReturnType<typeof serverImport>> = null
        try {
            fromServer = f.data instanceof ReadableStream ? null : await serverImport('charx', f.data)
        } catch (err) {
            if (err instanceof ContainerImportFatalError && err.status === 423) {
                const cur = get(alertStoreReadable)?.type
                if (cur === 'wait' || cur === 'progress') alertClear()
                return null
            }
            throw err
        }
        const importer = fromServer ? null : new CharXImporter()
        let cardData:string|undefined
        let assetDict:{[key:string]:string}
        if(fromServer && fromServer.kind === 'charx'){
            cardData = fromServer.card ? new TextDecoder().decode(fromServer.card) : undefined
            assetDict = fromServer.assets
        }
        else{
            importer.alertInfo = true
            try {
                await importer.parse(f.data)
            } catch (err) {
                if ((err as { status?: number })?.status === 423) {
                    const cur = get(alertStoreReadable)?.type
                    if (cur === 'wait' || cur === 'progress') alertClear()
                    return null
                }
                throw err
            }
            cardData = importer.cardData
            assetDict = importer.assets
        }
        if(!cardData){
            alertError(language.errors.noData)
            return
        }
        const card:CharacterCardV3 = JSON.parse(cardData)
        if(card.spec !== 'chara_card_v3'){
            alertError(language.errors.noData)
            return
        }
        let lorebook:loreBook[] = null
        const serverModule = fromServer && fromServer.kind === 'charx' ? fromServer.module : null
        if(serverModule || importer?.moduleData){
            const md = serverModule ? await readModuleFromServerPart(serverModule) : await readModuleLegacy(Buffer.from(importer.moduleData))
            card.data.extensions ??= {}
            card.data.extensions.risuai ??= {}
            card.data.extensions.risuai.triggerscript = md.trigger ?? []
            card.data.extensions.risuai.customScripts = md.regex ?? []
            if(md.lorebook){
                lorebook = md.lorebook
            }
        }
        try {
            await importer?.done()
        } catch (err) {
            if ((err as { status?: number })?.status === 423) {
                const cur = get(alertStoreReadable)?.type
                if (cur === 'wait' || cur === 'progress') alertClear()
                return null
            }
            throw err
        }
        let v = await importCharacterCardSpec(card, undefined, 'normal', assetDict, lorebook, f.returnCharacter, f.realmId)
        if(f.returnCharacter){
            return v as any
        }
        if (!v) return null
        let db = getDatabase()
        return db.characters.length - 1
    }

    if(!lowerName.endsWith('png')){
        alertError(language.errors.noData)
        return
    }
    

    alertStore.set({
        type: 'wait',
        msg: 'Loading... (Reading)'
    })
    await sleep(10)
    
    // const readed = PngChunk.read(img, ['chara'])?.['chara']
    let readedChara = ''
    let readedCCv3 = ''
    let img:Uint8Array
    let pngChunks = 0
    let readedPngChunks = 0
    const assets:{[key:string]:string} = {}

    // 0.8.0: the server reads the chunks and stores the assets (null = this page does it).
    // File input follows the stream rules of PngChunk.readGenerator, Uint8Array the buffer rules.
    let pngFromServer: Awaited<ReturnType<typeof serverImport>> = null
    try {
        pngFromServer = f.data instanceof ReadableStream
            ? null
            : await serverImport('png', f.data, f.data instanceof Uint8Array ? 'buffer' : 'stream')
    } catch (err) {
        if (err instanceof ContainerImportFatalError && err.status === 423) {
            const cur = get(alertStoreReadable)?.type
            if (cur === 'wait' || cur === 'progress') alertClear()
            return null
        }
        throw err
    }
    if(pngFromServer && pngFromServer.kind === 'png'){
        readedChara = pngFromServer.chara ? new TextDecoder().decode(pngFromServer.chara) : ''
        readedCCv3 = pngFromServer.ccv3 ? new TextDecoder().decode(pngFromServer.ccv3) : ''
        img = pngFromServer.image
        Object.assign(assets, pngFromServer.assets)
    }
    else {

    {

        let readData:File | Uint8Array | ReadableStream<Uint8Array>
        if(f.data instanceof ReadableStream){
            const tee = f.data.tee()
            f.data = tee[0]
            readData = tee[1]
        }
        else{
            readData = f.data
        }

        const prereader = PngChunk.readGenerator(readData, {

        })

        for await(const chunk of prereader){
            if(chunk instanceof AppendableBuffer){
                break
            }
            if(chunk.key.startsWith('chara-ext-asset_')){
                pngChunks++
            }
        }
    }


    const readGenerator = PngChunk.readGenerator(f.data, {
        returnTrimed: true
    })
    for await (const chunk of readGenerator){
        if(!chunk){
            continue
        }
        if(chunk instanceof AppendableBuffer){
            img = chunk.buffer
            break
        }
        if(chunk.key === 'chara'){
            //For memory reason, limit to 5MB
            if(readedChara.length < 5 * 1024 * 1024){
                readedChara = chunk.value
            }
            continue
        }
        if(chunk.key === 'ccv3'){
            if(readedCCv3.length < 5 * 1024 * 1024){
                readedCCv3 = chunk.value
            }
            continue
        }
        if(chunk.key.startsWith('chara-ext-asset_')){
            const assetIndex = chunk.key.replace('chara-ext-asset_:', '').replace('chara-ext-asset_', '')
            const assetData = Buffer.from(chunk.value, 'base64')
            if(pngChunks === 0){
                alertWait('Loading... (Loaded ' + readedPngChunks + ' Assets)')
            }
            else{
                alertStore.set({
                    type: 'progress',
                    msg: 'Loading... (Loading Assets)',
                    submsg: (readedPngChunks / pngChunks * 100).toFixed(2)
                })
            }

            readedPngChunks++

            const assetId = await saveAsset(assetData)
            assets[assetIndex] = assetId
        }
    }

    } // page-side PNG reading

    if(!readedChara && !readedCCv3){
        alertError(language.errors.noData)
        return
    }

    if(readedCCv3){
        readedChara = readedCCv3
    }

    if(!img){
        alertError(language.errors.noData)
        return
    }

    if(readedChara.startsWith('rcc||')){
        const parts = readedChara.split('||')
        const type = parts[1]
        if(type === 'rccv1'){
            if(parts.length !== 5){
                alertError(language.errors.noData)
                return
            }
            const encrypted = Buffer.from(parts[2], 'base64')
            const hashed = await hasher(encrypted)
            if(hashed !== parts[3]){
                alertError(language.errors.noData)
                return
            }
            const metaData:RccCardMetaData = JSON.parse(Buffer.from(parts[4], 'base64').toString('utf-8'))
            if(metaData.usePassword){
                const password = await alertInput(language.inputCardPassword)
                if(!password){
                    return
                }
                else{
                    try {
                        const decrypted = await decryptBuffer(encrypted, password)         
                        const charaData:CharacterCardV2Risu = JSON.parse(Buffer.from(decrypted).toString('utf-8'))
                        const imported = await importCharacterCardSpec(charaData, img, "normal", assets, null, f.returnCharacter, f.realmId)
                        if(imported){
                            if(f.returnCharacter) return imported as any
                            let db = getDatabase()
                            return db.characters.length - 1
                        }
                        else{
                            throw new Error('Error while importing')
                        }
                    } catch (error) {
                        alertError(language.errors.wrongPassword)
                        return
                    }
                }
            }
            else{
                const decrypted = await decryptBuffer(encrypted, 'RISU_NONE')
                try {
                    const charaData:CharacterCardV2Risu = JSON.parse(Buffer.from(decrypted).toString('utf-8'))
                    const imported = await importCharacterCardSpec(charaData, img, "normal", assets, null, f.returnCharacter, f.realmId)
                    if(imported){
                        if(f.returnCharacter) return imported as any
                        let db = getDatabase()
                        return db.characters.length - 1
                    }   
                } catch (error) {
                    alertError(language.errors.noData)
                    return
                }
            }

        }
    }
    const parsed = JSON.parse(Buffer.from(readedChara, 'base64').toString('utf-8'))
    //fix readedChara version pointing number instead of string because of previous version
    if(typeof (parsed as CharacterCardV2Risu)?.data?.character_version === 'number'){
        (parsed as CharacterCardV2Risu).data.character_version = (parsed as CharacterCardV2Risu).data.character_version.toString()
    }

    if(parsed.spec !== 'chara_card_v2' && parsed.spec !== 'chara_card_v3'){
        const charaData:OldTavernChar = JSON.parse(Buffer.from(readedChara, 'base64').toString('utf-8'))
        const imgp = await saveAsset(img)
        const legacy = convertOffSpecCards(charaData, imgp)
        if (f.realmId) legacy.realmId = f.realmId
        if(f.returnCharacter) return legacy as any
        db.characters.push(legacy)
        setDatabaseLite(db)
        notifySuccess(language.importedCharacter)
        return db.characters.length - 1
    }
    const imported = await importCharacterCardSpec(parsed, img, "normal", assets, null, f.returnCharacter, f.realmId)
    if (!imported) return null
    if (f.returnCharacter) return imported as any
    
    db = getDatabase()
    return db.characters.length - 1
    
}

// Returns false when the file type is not importable or the import failed.
export async function importFileByName(name:string, data:Uint8Array):Promise<boolean> {
    // Extensions in any case (Card.PNG, X.CHARX); the name itself is passed on unchanged.
    const kind = importKindByName(name)
    if (kind === 'theme') {
        const { importThemeFiles } = await import('./storage/presets')
        const result = await importThemeFiles([{ name:lowerCaseExtension(name), data }], true)
        return result.ok > 0
    }
    if(kind === 'character'){
        // importCharacterProcess returns the last index even when the user
        // declines the card, so count the characters instead.
        const before = getDatabase().characters.length
        try {
            await importCharacterProcess({
                name: name,
                data: data
            })
        } finally {
            // Like importCharacterFiles: without this the new character is
            // missing from characterOrder (the list) until the next start.
            checkCharOrder()
        }
        return getDatabase().characters.length > before
    }
    if(kind === 'preset'){
        await importPreset({
            // importPreset tells .risup / .risupreset / JSON apart by exact extension
            name: lowerCaseExtension(name),
            data: data
        })
        openSettings(SettingsRoute.ChatBot)
        notifySuccess(language.successImport)
        return true
    }
    if(kind === 'module'){
        // View, not copy: asset modules can be hundreds of MB.
        const md = await readModule(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
        // readModule has already told the user why.
        if(!md){
            return false
        }
        md.id = v4()
        const db = getDatabase()
        db.modules.push(md)
        notifySuccess(language.successImport)
        openSettings(SettingsRoute.Module)
        return true
    }
    return false
}

export async function characterURLImport() {
    const charPath = (new URLSearchParams(location.search)).get('charahub')
    try {
        if(charPath){
            alertWait('Loading from Chub...')
            const url = new URL(location.href);
            url.searchParams.delete('charahub');
            window.history.pushState(null, '', url.toString());
            const chara = await fetch("https://api.chub.ai/api/characters/download", {
                method: "POST",
                body: JSON.stringify({
                    "format": "tavern",
                    "fullPath": charPath,
                    "version": "main"
                }),
                headers: {
                    "content-type": "application/json"
                }
            })
            const img = new Uint8Array(await chara.arrayBuffer())
            await importCharacterProcess({
                name: 'charahub.png',
                data: img
            })
        }
    } catch (error) {
        notifyError(language.errors.noData)
        return null
    }


    const hash = location.hash
    if(hash.startsWith('#import=')){
        location.hash = ''
        const url = hash.replace('#import=', '')
        try {
            const res = await fetch(url, {
                method: 'GET',
            })
            const data = new Uint8Array(await res.arrayBuffer())
            await importFileByName(getFileName(res), data)
            checkCharOrder()
        } catch (error) {
            notifyError(language.errors.noData)
            return null
        }
    }
    if(hash.startsWith('#import_module=')){
        const data = hash.replace('#import_module=', '')
        const importData = JSON.parse(Buffer.from(decodeURIComponent(data), 'base64').toString('utf-8'))
        importData.id = v4()
        delete importData.mcp

        const db = getDatabase()
        if(importData.lowLevelAccess){
            const conf = await alertConfirm(language.lowLevelAccessConfirm)
            if(!conf){
                return false
            }
        }
        db.modules.push(importData)
        notifySuccess(language.successImport)
        openSettings(SettingsRoute.Module)
        return
    }
    if(hash.startsWith('#import_preset=')){
        const data = hash.replace('#import_preset=', '')
        const importData =Buffer.from(decodeURIComponent(data), 'base64')
        await importPreset({
            name: 'imported.risupreset',
            data: importData
        })
        openSettings(SettingsRoute.ChatBot)
        return
    }
    if(hash.startsWith('#share_character')){
        const data = await fetch("/sw/share/character")
        if(data.status !== 200){
            return
        }
        const charx = new Uint8Array(await data.arrayBuffer())
        await importCharacterProcess({
            name: 'shared.charx',
            data: charx
        })
    }
    if(hash.startsWith('#share_module')){
        const data = await fetch("/sw/share/module")
        if(data.status !== 200){
            return
        }
        const module = new Uint8Array(await data.arrayBuffer())
        const md = await readModule(Buffer.from(module))
        md.id = v4()
        const db = getDatabase()
        db.modules.push(md)
        notifySuccess(language.successImport)
        openSettings(SettingsRoute.Module)
    }
    if(hash.startsWith('#share_preset')){
        const data = await fetch("/sw/share/preset")
        if(data.status !== 200){
            return
        }
        const preset = new Uint8Array(await data.arrayBuffer())
        await importPreset({
            name: 'shared.risup',
            data: preset
        })
        openSettings(SettingsRoute.ChatBot)
    }
    if ("launchQueue" in window) {
        const handleFiles = async (files:FileSystemFileHandle[]) => {
            for(const f of files){
                const file = await f.getFile()
                const data = new Uint8Array(await file.arrayBuffer())
                await importFileByName(f.name, data);
            }
        }
        //@ts-expect-error launchQueue is File Handling API for PWA, not yet in TypeScript's Window interface
        window.launchQueue.setConsumer((launchParams) => {
            if (launchParams.files && launchParams.files.length) {
                const files = launchParams.files as FileSystemFileHandle[]
                handleFiles(files)
            }
        });
    }

    function getFileName(res : Response) : string {
        return getFromContent(res.headers.get('content-disposition')) || getFromURL(res.url);
    
        function getFromContent(contentDisposition : string) {
            if (!contentDisposition) return null;
            const pattern = /filename\*=UTF-8''([^"';\n]+)|filename[^;\n=]*=["']?([^"';\n]+)["']?/;
            const matches = contentDisposition.match(pattern);
            if (matches) {
                if (matches[1]) {
                    return decodeURIComponent(matches[1]);
                } else if (matches[2]) {
                    return matches[2];
                }
            }
            return null;
        }
        
        function getFromURL(url : string) : string {
            try {
                const path = new URL(url).pathname;
                return path.substring(path.lastIndexOf('/') + 1);
            } catch {
                return "";
            }
        }
    }
}


function convertOffSpecCards(charaData:OldTavernChar|CharacterCardV2Risu, imgp:string|undefined = undefined):character{
    const data = charaData.spec_version === '2.0' ? charaData.data : charaData
    const charbook = charaData.spec_version === '2.0' ? charaData.data.character_book : null
    let lorebook:loreBook[] = []
    let loresettings:undefined|loreSettings = undefined
    let loreExt:undefined|any = undefined
    if(charbook){
        const a = convertCharbook({
            lorebook,
            charbook,
            loresettings,
            loreExt
        })

        lorebook = a.lorebook
        loresettings = a.loresettings
        loreExt = a.loreExt
    }

    return {
        name: data.name ?? 'unknown name',
        firstMessage: data.first_mes ?? 'unknown first message',
        desc:  data.description ?? '',
        notes: '',
        chats: [{
            message: [],
            note: '',
            name: 'Chat 1',
            localLore: [],
            // An id from the start: the save path uploads only chats that have one.
            id: v4(),
            ...newChatModelDefaults()
        }],
        chatPage: 0,
        image: imgp,
        emotionImages: [],
        bias: [],
        globalLore: lorebook,
        viewScreen: 'none',
        chaId: uuidv4(),
        sdData: defaultSdDataFunc(),
        utilityBot: false,
        customscript: [],
        exampleMessage: data.mes_example,
        creatorNotes:'',
        systemPrompt: (charaData.spec_version === '2.0' ? charaData.data.system_prompt : '') ?? '',
        postHistoryInstructions: (charaData.spec_version === '2.0' ? charaData.data.post_history_instructions : '') ?? '',
        alternateGreetings:[],
        tags:[],
        creator:"",
        characterVersion: '',
        personality: data.personality ?? '',
        scenario:data.scenario ?? '',
        firstMsgIndex: -1,
        replaceGlobalNote: "",
        triggerscript: [],
        additionalText: '',
        loreExt: loreExt,
        loreSettings: loresettings,
        chatFolders: []
        
    }
}

export async function exportChar(charaID:number):Promise<string> {
    const db = getDatabase({snapshot: true})
    let char = safeStructuredClone(db.characters[charaID])

    if(!char.image){
        const res = await fetch('/none.webp')
        const data = new Uint8Array(await res.arrayBuffer())
        char.image = await saveAsset(data)
    }

    const option = await alertCardExport('', char)
    if(option.type === ''){
        exportCharacterCard(char, option.type2 === 'json' ? 'json' : (option.type2 === 'charx' ? 'charx' : option.type2 === 'charxJpeg' ? 'charxJpeg' : 'png'), {spec: 'v3'})
    }
    else if(option.type === 'ccv2'){
        exportCharacterCard(char,'png', {spec: 'v2'})
    }
    else if(option.type !== ''){
        return option.type
    }
    return ''
}

async function readCardExportImage(image?: string) {
    if(image){
        try{
            const img = await readImage(image)
            if(img?.length){
                return img
            }
        } catch (e) {
            console.warn('readCardExportImage: failed to read character image, falling back to none.webp', e)
        }
    }

    const res = await fetch('/none.webp')
    if(!res.ok){
        throw new Error(`Failed to load fallback character image: ${res.status} ${res.statusText}`)
    }
    const fallbackImage = new Uint8Array(await res.arrayBuffer())
    if(!fallbackImage.length){
        throw new Error('Failed to load fallback character image: empty response')
    }
    return fallbackImage
}


async function importCharacterCardSpec<T extends boolean = false>(card:CharacterCardV2Risu|CharacterCardV3, img?:Uint8Array, mode:'normal' | 'hub' = 'normal', assetDict:{[key:string]:string} = {}, overrideLorebook: loreBook[] = null, returnValue:T = false as T, realmId?: string):Promise<T extends true ? character|false : boolean>{
    if(!card ||(card.spec !== 'chara_card_v2' && card.spec !== 'chara_card_v3' )){
        return false
    }

    console.log(`Importing ${card.spec}, mode is ${mode}`)

    const data = card.data
    if(!data || typeof data !== 'object'){
        return false
    }
    let im = img ? await saveAsset(img) : undefined
    let db = getDatabase()

    // Cards from other tools often have no `extensions` (or null, or no `risuai`):
    // treated like an empty one, as every other read below already does.
    const risuext = safeStructuredClone(data.extensions?.risuai)
    let emotions:[string, string][] = []
    let bias:[string, number][] = []
    let viewScreen: "none" | "emotion" | "imggen" = 'none'
    let customScripts:customscript[] = []
    let utilityBot = false
    let sdData = defaultSdDataFunc()
    let extAssets:[string,string,string][] = []
    let ccAssets:{
        type: string
        uri: string
        name: string
        ext: string
    }[] = []
    
    let vits:null|OnnxModelFiles = null
    if(risuext && card.spec === 'chara_card_v2'){
        if(risuext.emotions){
            for(let i=0;i<risuext.emotions.length;i++){
                alertStore.set({
                    type: 'progress',
                    msg: `Loading... (Loading Emotions)`,
                    submsg: (i / risuext.emotions.length * 100).toFixed(2)
                })
                await sleep(10)
                if(risuext.emotions[i][1].startsWith('__asset:')){
                    const key = risuext.emotions[i][1].replace('__asset:', '')
                    const imgp = assetDict[key]
                    if(!imgp){
                        throw new Error('Error while importing, asset ' + key + ' not found')
                    }
                    emotions.push([risuext.emotions[i][0],imgp])
                    continue
                }
                const imgp = await saveAsset(Buffer.from(risuext.emotions[i][1], 'base64'))
                emotions.push([risuext.emotions[i][0],imgp])
            }
        }
        if(risuext.additionalAssets){
            for(let i=0;i<risuext.additionalAssets.length;i++){
                alertStore.set({
                    type: 'progress',
                    msg: `Loading... (Loading Assets)`,
                    submsg: (i / risuext.additionalAssets.length * 100).toFixed(2)
                })

                if(i % 100 === 0){
                    await sleep(10)
                }
                let fileName = ''
                if(risuext.additionalAssets[i].length >= 3)
                    fileName = risuext.additionalAssets[i][2]
                if(risuext.additionalAssets[i][1].startsWith('__asset:')){
                    const key = risuext.additionalAssets[i][1].replace('__asset:', '')
                    const imgp = assetDict[key]
                    if(!imgp){
                        throw new Error('Error while importing, asset ' + key + ' not found')
                    }
                    extAssets.push([risuext.additionalAssets[i][0],imgp,fileName])
                    continue
                }
                const imgp = await saveAsset(Buffer.from(risuext.additionalAssets[i][1], 'base64'), '', fileName)
                extAssets.push([risuext.additionalAssets[i][0],imgp,fileName])
            }
        }
        if(risuext.vits){
            const keys = Object.keys(risuext.vits)
            for(let i=0;i<keys.length;i++){
                alertStore.set({
                    type: 'progress',
                    msg: `Loading... (Loading VITS)`,
                    submsg: (i / keys.length * 100).toFixed(2)
                })
                await sleep(10)
                const key = keys[i]
                if(risuext.vits[key].startsWith('__asset:')){
                    const rkey = risuext.vits[key].replace('__asset:', '')
                    const imgp = assetDict[rkey]
                    if(!imgp){
                        throw new Error('Error while importing, asset ' + rkey + ' not found')
                    }
                    risuext.vits[key] = imgp
                    continue
                }
                const imgp = await saveAsset(Buffer.from(risuext.vits[key], 'base64'))
                risuext.vits[key] = imgp
            }

            if(keys.length > 0){
                vits = {
                    name: "Imported VITS",
                    files: risuext.vits,
                    id: uuidv4().replace(/-/g, '')
                }
            }


        }

        if(risuext){
            bias = risuext.bias ?? bias
            viewScreen = risuext.viewScreen ?? viewScreen
            customScripts = risuext.customScripts ?? customScripts
            utilityBot = risuext.utilityBot ?? utilityBot
            sdData = risuext.sdData ?? sdData
        }
    }
    if(card.spec === 'chara_card_v3'){
        const data = card.data //required for type checking
        if(data.assets){
            for(let i=0;i<data.assets.length;i++){
                alertStore.set({
                    type: 'progress',
                    msg: `Loading... (Assets)`,
                    submsg: (i / data.assets.length * 100).toFixed(2)
                })
                if(i % 100 === 0){
                    await sleep(10)
                }
                let fileName = ''
                let imgp = ''
                if(data.assets[i].name){
                    fileName = data.assets[i].name
                }
                if(typeof data.assets[i].uri !== 'string'){
                    // no uri: nothing to load, like an unknown scheme below
                    continue
                }
                if(data.assets[i].uri.startsWith('__asset:')){
                    const key = data.assets[i].uri.replace('__asset:', '')
                    imgp = assetDict[key]
                    if(!imgp){
                        throw new Error('Error while importing, asset ' + key + ' not found')
                    }
                }
                else if(data.assets[i].uri === 'ccdefault:'){
                    imgp = im
                }
                else if(data.assets[i].uri.startsWith('embeded://')){
                    const key = data.assets[i].uri.replace('embeded://', '')
                    imgp = assetDict[key]
                    if(!imgp){
                        throw new Error('Error while importing, asset ' + key + ' not found')
                    }
                }
                else if(data.assets[i].uri.startsWith('data:')){
                    //data uri
                    const b64 = data.assets[i].uri.split(',')[1]
                    if(b64.length < 50 * 1024 * 1024){
                        imgp = await saveAsset(Buffer.from(b64, 'base64'))
                    }
                    else{
                        alertError('Data URI too large')
                        continue
                    }
                }
                else{
                    continue
                }
                if(data.assets[i].type === 'emotion'){
                    emotions.push([fileName,imgp])
                }
                else if(data.assets[i].type === 'x-risu-asset'){
                    extAssets.push([fileName,imgp, data.assets[i].ext ?? 'unknown'])
                }
                else if(data.assets[i].type === 'icon' && data.assets[i].name === 'main'){
                    im = imgp
                }
                else{
                    ccAssets.push({
                        type: data.assets[i].type ?? 'asset',
                        uri: imgp,
                        name: fileName,
                        ext: data.assets[i].ext ?? 'unknown'
                    })
                }
            }
        }

        if(risuext){
            bias = risuext.bias ?? bias
            viewScreen = risuext.viewScreen ?? viewScreen
            customScripts = risuext.customScripts ?? customScripts
            utilityBot = risuext.utilityBot ?? utilityBot
            sdData = risuext.sdData ?? sdData
        }
    }

    if(risuext && risuext?.lowLevelAccess){
        const conf = await alertConfirm(language.lowLevelAccessConfirm)
        if(!conf){
            lowLevelAccessDeclined = true
            return false
        }
    }
    const charbook = data.character_book
    let lorebook:loreBook[] = overrideLorebook ?? []
    let loresettings:undefined|loreSettings = undefined
    let loreExt:undefined|any = undefined
    if(charbook){
        const a = convertCharbook({
            lorebook: overrideLorebook ? [] : lorebook,
            charbook,
            loresettings,
            loreExt
        })

        if(!overrideLorebook){
            lorebook = a.lorebook
        }
        loresettings = a.loresettings
        loreExt = a.loreExt
    }

    let ext = safeStructuredClone(data?.extensions ?? {})

    for(const key in ext){
        if(key === 'risuai'){
            delete ext[key]
        }
        if(key === 'depth_prompt'){
            delete ext[key]
        }
    }

    let char:character = {
        name: data.name ?? '',
        firstMessage: data.first_mes ?? '',
        desc: data.description ?? '',
        notes: '',
        chats: [{
            message: [],
            note: '',
            name: 'Chat 1',
            localLore: [],
            // An id from the start: the save path uploads only chats that have one.
            id: v4(),
            ...newChatModelDefaults()
        }],
        chatPage: 0,
        image: im,
        emotionImages: emotions,
        bias: bias,
        globalLore: lorebook, //lorebook
        viewScreen: viewScreen,
        chaId: uuidv4(),
        sdData: sdData,
        utilityBot: utilityBot,
        customscript: customScripts,
        exampleMessage: data.mes_example ?? '',
        creatorNotes:data.creator_notes ?? '',
        systemPrompt:data.system_prompt ?? '',
        postHistoryInstructions:'',
        alternateGreetings:data.alternate_greetings ?? [],
        tags:data.tags ?? [],
        creator:data.creator ?? '',
        characterVersion: cardVersionString(data.character_version),
        personality:data.personality ?? '',
        scenario:data.scenario ?? '',
        firstMsgIndex: -1,
        removedQuotes: false,
        loreSettings: loresettings,
        loreExt: loreExt,
        additionalData: {
            tag: data.tags ?? [],
            creator: data.creator ?? '',
            character_version: data.character_version ?? ''
        },
        additionalAssets: extAssets,
        replaceGlobalNote: data.post_history_instructions ?? '',
        backgroundHTML: data?.extensions?.risuai?.backgroundHTML,
        license: data?.extensions?.risuai?.license,
        triggerscript: data?.extensions?.risuai?.triggerscript ?? [],
        private: data?.extensions?.risuai?.private ?? false,
        additionalText: data?.extensions?.risuai?.additionalText ?? '',
        virtualscript: '', //removed dude to security issue
        extentions: ext ?? {},
        largePortrait: data?.extensions?.risuai?.largePortrait ?? (!data?.extensions?.risuai),
        inlayViewScreen: data?.extensions?.risuai?.inlayViewScreen ?? false,
        newGenData: data?.extensions?.risuai?.newGenData ?? undefined,
        vits: vits,
        ttsMode: vits ? 'vits' : 'normal',
        imported: true,
        source: card?.data?.extensions?.risuai?.source ?? [],
        ccAssets: ccAssets,
        lowLevelAccess: risuext?.lowLevelAccess ?? false,
        defaultVariables: data?.extensions?.risuai?.defaultVariables ?? '',
        chatFolders: [],
        prebuiltAssetCommand: data?.extensions?.risuai?.prebuiltAssetCommand ?? '',
        prebuiltAssetExclude: data?.extensions?.risuai?.prebuiltAssetExclude ?? [],
        prebuiltAssetStyle: data?.extensions?.risuai?.prebuiltAssetStyle ?? '',
        customModuleToggle: data?.extensions?.risuai?.toggles ?? '',
        moduleNamespace: data?.extensions?.risuai?.moduleNamespace,
        hideChatIcon: data?.extensions?.risuai?.hideChatIcon ?? false,
        onboarding: normalizeOnboarding(data?.extensions?.risuai?.onboarding),
    }

    if(card.spec === 'chara_card_v3'){
        char.group_only_greetings = card.data.group_only_greetings ?? []
        char.nickname = card.data.nickname ?? ''
        char.source = card.data.source ?? card.data?.extensions?.risuai?.source ?? []
        char.creation_date = card.data.creation_date ?? 0
        char.modification_date = card.data.modification_date ?? 0
    }

    if (realmId) char.realmId = realmId
    if(returnValue){
        return char as any
    }

    db.characters.push(char)
    notifySuccess(language.importedCharacter)
    return true as any

}

function convertCharbook(arg:{
    lorebook:loreBook[]
    charbook:CharacterBook
    loresettings:loreSettings
    loreExt:any
}){
    let {lorebook, loresettings, loreExt, charbook} = arg
    if((!checkNullish(charbook.recursive_scanning)) &&
        (!checkNullish(charbook.scan_depth)) &&
        (!checkNullish(charbook.token_budget))){
        loresettings = {
            tokenBudget:charbook.token_budget,
            scanDepth:charbook.scan_depth,
            recursiveScanning: charbook.recursive_scanning,
            fullWordMatching: charbook?.extensions?.risu_fullWordMatching ?? false,
        }
    }

    loreExt = charbook.extensions

    // Missing entries / keys / content (other tools' cards) read as empty.
    for(const book of charbook.entries ?? []){
        let content = book.content ?? ''

        if(book.use_regex && !book.keys?.[0]?.startsWith('/')){
            book.use_regex = false
        }

        //extention migration
        // Clone so the delete-based migration below can't strip fields from the
        // source card object, which may be converted again (e.g. import retry).
        const extensions = safeStructuredClone(book.extensions ?? {})

        if(extensions.useProbability && extensions.probability !== undefined && extensions.probability !== 100){
            content = `@@probability ${extensions.probability}\n` + content
            delete extensions.useProbability
            delete extensions.probability
        }
        if(extensions.position === 4 && typeof extensions.depth === 'number' && typeof(extensions.role) === 'number'){
            content = `@@depth ${extensions.depth}\n@@role ${['system','user','assistant'][extensions.role]}\n` + content
            delete extensions.position
            delete extensions.depth
            delete extensions.role
        }
        if(typeof(extensions.selectiveLogic) === 'number' && book.secondary_keys && book.secondary_keys.length > 0){
            switch(extensions.selectiveLogic){
                case 0:{
                    if(!book.secondary_keys || book.secondary_keys.length === 0){
                        book.selective = false
                    }
                    break
                }
                case 1:{
                    book.selective = false
                    content = `@@exclude_keys_all ${book.secondary_keys.join(',')}\n` + content
                    break
                }
                case 2:{
                    book.selective = false
                    for(const secKey of book.secondary_keys){
                        content = `@@exclude_keys ${secKey}\n` + content
                    }
                    break
                }
                case 3:{
                    book.selective = false
                    for(const secKey of book.secondary_keys){
                        content = `@@additional_keys ${secKey}\n` + content
                    }
                    break
                }
            }
        }
        if(typeof extensions.delay === 'number' && extensions.delay > 0){
            content = `@@activate_only_after ${extensions.delay}\n` + content
            delete extensions.delay
        }
        if(extensions.match_whole_words === true){
            content = `@@match_full_word\n` + content
            delete extensions.match_whole_words
        }
        if(extensions.match_whole_words === false){
            content = `@@match_partial_word\n` + content
            delete extensions.match_whole_words
        }

        lorebook.push({
            key: (book.keys ?? []).join(', '),
            secondkey: book.secondary_keys?.join(', ') ?? '',
            insertorder: book.insertion_order,
            comment: book.name ?? book.comment ?? "",
            content: content,
            mode: (book.mode as any) ?? "normal",
            alwaysActive: book.constant ?? false,
            selective: book.selective ?? false,
            extentions: {...extensions, risu_case_sensitive: book.case_sensitive},
            activationPercent: book.extensions?.risu_activationPercent,
            loreCache: book.extensions?.risu_loreCache ?? null,
            useRegex: book.use_regex ?? false,
            folder: book.folder
        })
    }

    return {
        lorebook,
        loresettings,
        loreExt
    }
}



function createBaseV2(char:character) {
    
    let charBook:charBookEntry[] = []
    for(const lore of char.globalLore){
        let ext:{
            risu_case_sensitive?: boolean;
            risu_activationPercent?: number
            risu_loreCache?: {
                key:string
                data:string[]
            }
        } = safeStructuredClone(lore.extentions ?? {})

        let caseSensitive = ext.risu_case_sensitive ?? false
        ext.risu_activationPercent = lore.activationPercent
        ext.risu_loreCache = lore.loreCache

        charBook.push({
            keys: lore.key.split(',').map(r => r.trim()),
            secondary_keys: lore.selective ? lore.secondkey.split(',').map(r => r.trim()) : undefined,
            content: lore.content,
            extensions: ext,
            enabled: true,
            insertion_order: lore.insertorder,
            constant: lore.alwaysActive,
            selective:lore.selective,
            name: lore.comment,
            comment: lore.comment,
            case_sensitive: caseSensitive,
            mode: lore.mode ?? "normal",
            folder: lore.folder,
        })
    }
    char.loreExt ??= {}

    char.loreExt.risu_fullWordMatching = char.loreSettings?.fullWordMatching ?? false

    const card:CharacterCardV2Risu = {
        spec: "chara_card_v2",
        spec_version: "2.0",
        data: {
            name: char.name,
            description: char.desc ?? '',
            personality: char.personality ?? '',
            scenario: char.scenario ?? '',
            first_mes: char.firstMessage ?? '',
            mes_example: char.exampleMessage ?? '',
            creator_notes: char.creatorNotes ?? '',
            system_prompt: char.systemPrompt ?? '',
            post_history_instructions: char.replaceGlobalNote ?? '',
            alternate_greetings: char.alternateGreetings ?? [],
            character_book: {
                scan_depth: char.loreSettings?.scanDepth,
                token_budget: char.loreSettings?.tokenBudget,
                recursive_scanning: char.loreSettings?.recursiveScanning,
                extensions: char.loreExt ?? {},
                entries: charBook
            },
            tags: char.tags ?? [],
            creator: char.additionalData?.creator ?? '',
            character_version: cardVersionString(char.additionalData?.character_version),
            extensions: {
                risuai: {
                    // emotions: char.emotionImages,
                    bias: char.bias,
                    viewScreen: char.viewScreen,
                    customScripts: char.customscript,
                    utilityBot: char.utilityBot,
                    sdData: char.sdData,
                    // additionalAssets: char.additionalAssets,
                    backgroundHTML: char.backgroundHTML,
                    license: char.license,
                    triggerscript: char.triggerscript,
                    additionalText: char.additionalText,
                    virtualscript: '', //removed dude to security issue
                    largePortrait: char.largePortrait,
                    inlayViewScreen: char.inlayViewScreen,
                    newGenData: char.newGenData,
                    vits: {}
                },
                depth_prompt: char.depth_prompt
            }
        }
    }

    if(char.extentions){
        for(const key in char.extentions){
            if(key === 'risuai' || key === 'depth_prompt'){
                continue
            }
            card.data.extensions[key] = char.extentions[key]
        }
    }
    return card
}


/** Replace a lazy asset manifest with a plain array copy (export/conversion). */
export async function hydrateCharacterAssets(char:character): Promise<character> {
    if (Array.isArray(char.additionalAssets) || !char.additionalAssetManifest) return char
    const hydrated = safeStructuredClone(char)
    hydrated.additionalAssets = await loadAssetManifestItems(char.additionalAssetManifest) as [string, string, string][]
    delete hydrated.additionalAssetManifest
    return hydrated
}

type CardExportArg = {
    password?:string
    writer?:LocalWriter|VirtualWriter,
    spec?:'v2'|'v3'
    onProgress?:(msg:string, pct:number) => void
    /** File name (with extension) of the download when no writer is given. */
    fileName?:string
    /** No "exported" notice (the caller shows its own). */
    quiet?:boolean
}

type CardWriter = {
    init():Promise<void>
    write(key:string, data:Uint8Array|string, level?:0|1|2|3|4|5|6|7|8|9):Promise<unknown>
    end():Promise<unknown>
}

export async function exportCharacterCard(char:character, type:'png'|'json'|'charx'|'charxJpeg' = 'png', arg:CardExportArg = {}) {
    // 0.8.0: zip / PNG assembly on the server, downloaded from a server URL.
    // The page path below is the fallback (and the only path for JSON).
    if(type !== 'json' && await serverContainersAvailable()){
        try {
            return await exportCharacterCardImpl(char, type, arg, true)
        } catch (e) {
            if(!(e instanceof ContainerServerError)){
                throw e
            }
            noteContainerFallback('export ' + type, e)
        }
    }
    return await exportCharacterCardImpl(char, type, arg, false)
}

async function exportCharacterCardImpl(char:character, type:'png'|'json'|'charx'|'charxJpeg', arg:CardExportArg, viaServer:boolean) {
    // Card formats never include the chat history. Avoid copying it even
    // when exporting a character with a lazy asset manifest.
    char = safeStructuredClone({ ...char, chats: [] })
    if (!Array.isArray(char.additionalAssets) && char.additionalAssetManifest) {
        char.additionalAssets = await loadAssetManifestItems(char.additionalAssetManifest) as [string, string, string][]
        delete char.additionalAssetManifest
    }
    let img = await readCardExportImage(char.image)
    const spec:'v2'|'v3' = arg.spec ?? 'v2' //backward compatibility
    const onProgress = arg.onProgress ?? ((msg:string, pct:number) => {
        if (pct >= 100) {
            alertStore.set({ type: 'wait', msg })
        } else {
            alertStore.set({ type: 'progress', msg, submsg: pct.toFixed(2) })
        }
    })
    let session:ContainerExport|null = null
    try{
        char.image = ''
        img = type === 'png' ? (await reencodeImage(img)) : img
        const fileName = arg.fileName ?? cardFileName(char.name, type === 'charxJpeg' ? 'jpeg' : type)
        let writer:CardWriter
        // The server writers can also take a stored asset by key (no read here).
        let serverZip:ServerCharXWriter|null = null
        let serverPng:ServerPngWriter|null = null
        if(viaServer){
            session = await ContainerExport.start(type === 'png' ? 'png' : 'zip', fileName)
            if(type === 'png'){
                writer = serverPng = new ServerPngWriter(img, session)
            }
            else{
                writer = serverZip = new ServerCharXWriter(session)
            }
        }
        else{
            const localWriter = arg.writer ?? (new LocalWriter())
            if(!arg.writer && type !== 'json'){
                const dot = fileName.lastIndexOf('.')
                const ext = type === 'charxJpeg' ? 'jpeg' : type
                await (localWriter as LocalWriter).init(dot > 0 ? fileName.slice(0, dot) : fileName, [dot > 0 ? fileName.slice(dot + 1) : ext])
            }
            writer = (type === 'charx' || type === 'charxJpeg') ? (new CharXWriter(localWriter)) : type === 'json' ? (new BlankWriter()) : (new PngChunk.streamWriter(img, localWriter))
        }
        await writer.init()
        if(type === 'charxJpeg' && (writer instanceof CharXWriter || writer instanceof ServerCharXWriter)){
            await writer.writeJpeg(img)
        }
        // write(key, base64(bytes)): the server encodes, the page does not build the string
        const writeBase64 = async (key:string, bytes:Uint8Array) => {
            if(serverPng){
                await serverPng.writeBase64(key, bytes)
            }
            else{
                await writer.write(key, Buffer.from(bytes).toString('base64'))
            }
        }
        const imageCompression = !!DBState.db.imageCompression
        let assetIndex = 0
        if(spec === 'v2'){
            const card = await createBaseV2(char)
            if(card.data.extensions.risuai.emotions && card.data.extensions.risuai.emotions.length > 0){
                for(let i=0;i<card.data.extensions.risuai.emotions.length;i++){
                    onProgress('Loading... (Adding Emotions)', i / card.data.extensions.risuai.emotions.length * 100)
                    const key = card.data.extensions.risuai.emotions[i][1]
                    const rData = await readImage(key)
                    const compressed = await compressImage(rData)
                    assetIndex++
                    card.data.extensions.risuai.emotions[i][1] = `__asset:${assetIndex}`
                    await writeBase64("chara-ext-asset_:" + assetIndex, compressed)
                }
            }


            if(card.data.extensions.risuai.additionalAssets && card.data.extensions.risuai.additionalAssets.length > 0){
                for(let i=0;i<card.data.extensions.risuai.additionalAssets.length;i++){
                    onProgress('Loading... (Adding Additional Assets)', i / card.data.extensions.risuai.additionalAssets.length * 100)
                    const key = card.data.extensions.risuai.additionalAssets[i][1]
                    const rData = await readImage(key)
                    const compressed = await compressImage(rData)
                    assetIndex++
                    card.data.extensions.risuai.additionalAssets[i][1] = `__asset:${assetIndex}`
                    await writeBase64("chara-ext-asset_:" + assetIndex, compressed)
                }
            }

            if(char.vits && char.ttsMode === 'vits'){
                const keys = Object.keys(char.vits.files)
                const info = serverPng ? await serverAssetInfo(keys.map((k) => char.vits.files[k])) : null
                for(let i=0;i<keys.length;i++){
                    onProgress('Loading... (Adding VITS)', i / keys.length * 100)
                    const key = keys[i]
                    const inf = info?.get(char.vits.files[key])
                    assetIndex++
                    card.data.extensions.risuai.vits[key] = `__asset:${assetIndex}`
                    if(serverPng && inf?.exists && inf.size > 0){
                        await serverPng.writeAssetBase64("chara-ext-asset_:" + assetIndex, char.vits.files[key])
                        continue
                    }
                    const rData = await loadAsset(char.vits.files[key])
                    await writeBase64("chara-ext-asset_:" + assetIndex, Buffer.from(rData))
                }
            }
            if(type === 'json'){
                await downloadFile(fileName, Buffer.from(JSON.stringify(card, null, 4), 'utf-8'))
                notifySuccess(language.successExport)
                return
            }

            await sleep(10)
            onProgress('Loading... (Writing)', 100)

            await writeBase64("chara", Buffer.from(JSON.stringify(card)))
        }
        else if(spec === 'v3'){
            const card = createBaseV3(char)
            const seenPaths = new Set<string>()
            const info = (serverZip || serverPng) && card.data.assets ? await serverAssetInfo(card.data.assets.map((a) => a.uri)) : null
            if(card.data.assets && card.data.assets.length > 0){
                for(let i=0;i<card.data.assets.length;i++){
                    onProgress('Loading... (Adding Assets)', i / card.data.assets.length * 100)
                    let key = card.data.assets[i].uri
                    let rData:Uint8Array
                    // a stored asset compressImage would hand back unchanged: the server copies it
                    let refKey:string|null = null
                    let refType = ''
                    if(key === 'ccdefault:' && type !== 'png'){
                        key = char.image
                        rData = img
                    }
                    else if(isKnownUri(key)){
                        continue
                    }
                    else{
                        const inf = info?.get(key)
                        // a PNG in a charx is read anyway: its tEXt chunks become x_meta
                        if(inf && compressionPassesThrough(inf, imageCompression) && !(serverZip && inf.type === 'PNG')){
                            refKey = key
                            refType = inf.type
                        }
                        else{
                            rData = await readImage(key)
                            if (!rData) {
                                console.warn(`[characterCards] Missing asset ${key} during export, skipping`)
                                continue
                            }
                        }
                    }
                    assetIndex++
                    if(type === 'png'){
                        card.data.assets[i].uri = `__asset:${assetIndex}`
                        if(refKey && serverPng){
                            await serverPng.writeAssetBase64("chara-ext-asset_:" + assetIndex, refKey)
                        }
                        else{
                            await writeBase64("chara-ext-asset_:" + assetIndex, await compressImage(rData))
                        }
                    }
                    else if(type === 'json'){
                        const b64encoded = Buffer.from(await compressImage(rData)).toString('base64')
                        card.data.assets[i].uri = `data:application/octet-stream;base64,${b64encoded}`
                    }
                    else{
                        let type = 'other'
                        let itype = 'other'
                        switch(card.data.assets[i].type){
                            case 'emotion':
                                type = 'emotion'
                                break
                            case 'background':
                                type = 'background'
                                break
                            case 'user_icon':
                                type = 'user_icon'
                                break
                            case 'icon':
                                type = 'icon'
                                break
                        }
                        switch(card.data.assets[i].ext){
                            case 'png':
                            case 'jpg':
                            case 'jpeg':
                            case 'gif':
                            case 'webp':
                            case 'avif':
                                itype = 'image'
                                break
                            case 'mp3':
                            case 'wav':
                            case 'ogg':
                            case 'flac':
                                itype = 'audio'
                                break
                            case 'mp4':
                            case 'webm':
                            case 'mov':
                            case 'avi':
                            case 'mkv':
                                itype = 'video'
                                break
                            case 'mmd':
                            case 'obj':
                                itype = 'model'
                                break
                            case 'safetensors':
                            case 'cpkt':
                            case 'onnx':
                                itype = 'ai'
                                break
                            case 'otf':
                            case 'ttf':
                            case 'woff':
                            case 'woff2':
                                itype = 'fonts'
                                break
                            case 'js':
                            case 'ts':
                            case 'lua':
                                itype = 'code'
                        }

                        let path = ''
                        let name = card.data.assets[i].name || `asset_${assetIndex}`
                        if(name.length > 100){
                            name = name.substring(0,100)
                        }
                        const ext = card.data.assets[i].ext === 'unknown' ? 'png' : card.data.assets[i].ext
                        const baseDir = card.data.assets[i].ext === 'unknown'
                            ? `assets/${type}/image`
                            : `assets/${type}/${itype}`

                        // Generate unique path to avoid duplicate filenames
                        let uniqueName = name
                        let suffix = 0
                        while(seenPaths.has(`${baseDir}/${uniqueName}.${ext}`)){
                            suffix++
                            uniqueName = `${name}_${suffix}`
                        }
                        path = `${baseDir}/${uniqueName}.${ext}`
                        seenPaths.add(path)

                        card.data.assets[i].uri = 'embeded://' + path
                        const imageType = refKey ? refType : getImageType(rData)
                        const metaPath = `x_meta/${uniqueName}.json`
                        if(imageType === 'PNG' && (writer instanceof CharXWriter || writer instanceof ServerCharXWriter)){
                            const metadatas:Record<string,string> = {}
                            const gen = PngChunk.readGenerator(rData)
                            for await (const chunk of gen){
                                if(!chunk || chunk instanceof AppendableBuffer){
                                    continue
                                }
                                metadatas[chunk.key] = chunk.value
                            }
                            if(Object.keys(metadatas).length > 0){
                                await writer.write(metaPath, Buffer.from(JSON.stringify(metadatas, null, 4)), 6)
                            }
                            else{
                                await writer.write(metaPath, Buffer.from(JSON.stringify({
                                    'type': imageType
                                }), 'utf-8'), 6)
                            }
                        }
                        else{
                            await writer.write(metaPath, Buffer.from(JSON.stringify({
                                'type': imageType
                            }), 'utf-8'), 6)
                        }
                        if(refKey && serverZip){
                            await serverZip.writeRef(path, refKey)
                        }
                        else{
                            await writer.write(path, Buffer.from(await compressImage(rData)))
                        }
                    }
                }
            }
            if(type === 'json'){
                await downloadFile(fileName, Buffer.from(JSON.stringify(card, null, 4), 'utf-8'))
                notifySuccess(language.successExport)
                return
            }

            await sleep(10)
            onProgress('Loading... (Writing)', 100)

            if(type === 'charx' || type === 'charxJpeg'){
                const md:RisuModule = {
                    name: `${char.name} Module`,
                    description: "Module for " + char.name,
                    id: v4(),
                    trigger: card.data.extensions.risuai.triggerscript ?? [],
                    regex: card.data.extensions.risuai.customScripts ?? [],
                    lorebook: char.globalLore ?? [],
                }
                delete card.data.extensions.risuai.triggerscript
                delete card.data.extensions.risuai.customScripts
                await writer.write("module.risum", await exportModuleLegacy(md, {
                    alertEnd: false,
                    saveData: false
                }))
                await writer.write("card.json", Buffer.from(JSON.stringify(card, null, 4)))
            }
            else{
                await writeBase64("ccv3", Buffer.from(JSON.stringify(card)))
            }
        }
        const finished = await writer.end()
        if(session){
            await session.deliver((finished as {url:string}).url, arg.writer)
        }

        await sleep(10)

        if(!arg.writer && !arg.quiet){
            notifySuccess(language.successExport)
        }

    }
    catch(e){
        await session?.abort()
        if(viaServer && e instanceof ContainerServerError){
            throw e
        }
        alertError(e)
    }
}

// Extended LorebookEntry with Risuai specific fields
type RisuLorebookEntry = LorebookEntry & {
    mode?: string;
    folder?: string;
}

export function createBaseV3(char:character){
    
    let charBook:RisuLorebookEntry[] = []
    let assets:Array<{
        type: string
        uri: string
        name: string
        ext: string
    }> = safeStructuredClone(char.ccAssets ?? [])

    if(char.additionalAssets){
        for(const asset of char.additionalAssets){
            assets.push({
                type: 'x-risu-asset',
                uri: asset[1],
                name: asset[0],
                ext: asset[2] || 'png'
            })
        }
    }

    if(char.emotionImages){
        for(const asset of char.emotionImages){
            assets.push({
                type: 'emotion',
                uri: asset[1],
                name: asset[0],
                ext: 'png'
            })
        }
    
        assets.push({
            type: 'icon',
            uri: 'ccdefault:',
            name: 'main',
            ext: 'png'
        })
    }

    for(const lore of char.globalLore){
        let ext:{
            risu_case_sensitive?: boolean;
            risu_activationPercent?: number
            risu_loreCache?: {
                key:string
                data:string[]
            }
        } = safeStructuredClone(lore.extentions ?? {})

        let caseSensitive = ext.risu_case_sensitive ?? false
        ext.risu_activationPercent = lore.activationPercent
        ext.risu_loreCache = lore.loreCache

        charBook.push({
            ...{
                keys: lore.key.split(',').map(r => r.trim()),
                secondary_keys: lore.selective ? lore.secondkey.split(',').map(r => r.trim()) : undefined,
                content: lore.content,
                extensions: ext,
                enabled: true,
                insertion_order: lore.insertorder,
                constant: lore.alwaysActive,
                selective:lore.selective,
                name: lore.comment,
                comment: lore.comment,
                case_sensitive: caseSensitive,
                use_regex: lore.useRegex ?? false,
            } as LorebookEntry,
            mode: lore.mode ?? "normal",
            folder: lore.folder,
        })
    }
    char.loreExt ??= {}

    char.loreExt.risu_fullWordMatching = char.loreSettings?.fullWordMatching ?? false

    const card:CharacterCardV3 = {
        spec: "chara_card_v3",
        spec_version: "3.0",
        data: {
            name: char.name,
            description: char.desc ?? '',
            personality: char.personality ?? '',
            scenario: char.scenario ?? '',
            first_mes: char.firstMessage ?? '',
            mes_example: char.exampleMessage ?? '',
            creator_notes: char.creatorNotes ?? '',
            system_prompt: char.systemPrompt ?? '',
            post_history_instructions: char.replaceGlobalNote ?? '',
            alternate_greetings: char.alternateGreetings ?? [],
            character_book: {
                scan_depth: char.loreSettings?.scanDepth,
                token_budget: char.loreSettings?.tokenBudget,
                recursive_scanning: char.loreSettings?.recursiveScanning,
                extensions: char.loreExt ?? {},
                entries: charBook
            },
            tags: char.tags ?? [],
            creator: char.additionalData?.creator ?? '',
            character_version: cardVersionString(char.additionalData?.character_version),
            extensions: {
                risuai: {
                    bias: char.bias,
                    viewScreen: char.viewScreen,
                    customScripts: char.customscript,
                    utilityBot: char.utilityBot,
                    sdData: char.sdData,
                    backgroundHTML: char.backgroundHTML,
                    license: char.license,
                    triggerscript: char.triggerscript,
                    additionalText: char.additionalText,
                    virtualscript: '', //removed dude to security issue
                    largePortrait: char.largePortrait,
                    inlayViewScreen: char.inlayViewScreen,
                    newGenData: char.newGenData,
                    vits: {},
                    lowLevelAccess: char.lowLevelAccess ?? false,
                    defaultVariables: char.defaultVariables ?? '',
                    prebuiltAssetCommand: char.prebuiltAssetCommand ?? '',
                    prebuiltAssetExclude: char.prebuiltAssetExclude ?? [],
                    prebuiltAssetStyle: char.prebuiltAssetStyle ?? '',
                    toggles: char.customModuleToggle ?? '',
                    moduleNamespace: char.moduleNamespace,
                    hideChatIcon: char.hideChatIcon ?? false,
                    onboarding: char.onboarding
                },
                depth_prompt: char.depth_prompt
            },
            group_only_greetings: char.group_only_greetings ?? [],
            nickname: char.nickname ?? '',
            source: char.source ?? [],
            creation_date: char.creation_date ?? 0,
            modification_date: Math.floor(Date.now() / 1000),
            assets: assets
        }
    }

    if(char.extentions){
        for(const key in char.extentions){
            if(key === 'risuai' || key === 'depth_prompt'){
                continue
            }
            card.data.extensions[key] = char.extentions[key]
        }
    }
    return card
}

export const hubURL = standaloneWeb ? webHub : '/hub-proxy'
export type hubType = HubCard

export let hubAdditionalHTML = ''

export const showRealmInfoStore: Writable<null | hubType> = writable(null)

async function fetchRealmInfo(realmPath: string): Promise<hubType> {
    const res = await fetch(`${hubURL}/hub/info/${realmPath}`)
    if (res.status !== 200) {
        throw new Error(await res.text())
    }
    return await res.json()
}

function canAccessRealmCreator(creator?: string): boolean {
    if (isRealmCreatorBlocked(DBState.db.blockedRealmCreators ?? [], creator)) {
        alertNormal(language.realmCreatorBlocked)
        return false
    }
    return true
}

export const getRealmInfo = async (realmPath: string) => {
    const url = new URL(location.href)
    if (url.searchParams.has('realm')) {
        url.searchParams.delete('realm')
        window.history.replaceState(window.history.state, '', url.toString())
    }

    if (!(await alertTOS())) {
        return
    }
    try {
        const realmInfo = await fetchRealmInfo(realmPath)
        if (!canAccessRealmCreator(realmInfo.creator)) {
            return
        }
        showRealmInfoStore.set(realmInfo)
    } catch (error) {
        notifyError(error)
    }
}

export async function getRisuHub(arg: HubQuery): Promise<hubType[]> {
    try {
        const { cards, notice } = await loadRealmPage(hubURL, appVer, arg)
        hubAdditionalHTML = notice
        return filterBlockedRealmCards(cards, DBState.db.blockedRealmCreators ?? [])
    } catch (error) {
        if (arg.signal) throw error
        return []
    }
}

export async function getHubResources(id: string) {
    const res = await fetch(`${hubURL}/resource/${id}`)
    if (res.status !== 200) {
        throw (await res.text())
    }
    return Buffer.from(await res.arrayBuffer())
}

export function parseRealmCharacterId(rawInput: string): string | null {
    const input = rawInput.trim()
    if (!input) return null

    // Handle full or scheme-less URLs (e.g. https://realm.risuai.net/character/<id> or realm.risuai.net/character/<id>)
    if (/^(https?:\/\/|realm\.risuai\.net\/|risuai\.xyz\/)/i.test(input) || input.includes('://')) {
        try {
            const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`)
            const queryId = url.searchParams.get('realm') ?? url.searchParams.get('code') ?? url.searchParams.get('id')
            if (queryId && queryId.trim()) return queryId.trim()
            const charMatch = url.pathname.match(/\/character\/([^/?#]+)/i)
            if (charMatch?.[1]) return decodeURIComponent(charMatch[1]).trim()
            const segments = url.pathname.split('/').filter(Boolean)
            if (segments.length > 0) return decodeURIComponent(segments[segments.length - 1]).trim()
        } catch {
            // Fall through to raw ID handling
        }
    }

    // Raw ID (strip accidental query/hash)
    const stripped = input.split(/[?#]/)[0].trim()
    if (!stripped || /\s/.test(stripped) || stripped.includes('/')) {
        return null
    }
    return stripped
}

export async function importCharacterFromRealmPrompt(): Promise<boolean> {
    const lang = getDatabase().language
    const promptMsg = lang === 'ko'
        ? 'RisuRealm 캐릭터 링크(URL) 또는 캐릭터 ID를 입력하세요.'
        : lang === 'ja'
            ? 'RisuRealmキャラクターのURLまたはIDを入力してください。'
            : (lang === 'cn' || lang === 'zh-Hant')
                ? '请输入 RisuRealm 角色链接 (URL) 或角色 ID。'
                : 'Enter a RisuRealm character URL or ID.'
    const input = await alertInput(promptMsg)
    if (!input || !input.trim()) return false
    const id = parseRealmCharacterId(input)
    if (!id) {
        const invalidMsg = lang === 'ko'
            ? '올바른 RisuRealm 링크 또는 캐릭터 ID가 아닙니다.'
            : lang === 'ja'
                ? '有効なRisuRealm URLまたはキャラクターIDではありません。'
                : (lang === 'cn' || lang === 'zh-Hant')
                    ? '无效的 RisuRealm 链接或角色 ID。'
                    : 'Invalid RisuRealm URL or character ID.'
        alertError(invalidMsg)
        return false
    }
    await downloadRisuHub(id)
    return true
}

export async function downloadRisuHub(id: string, arg: {
    forceRedirect?: boolean
    creator?: string
} = {}) {
    let waitShown = false
    const clearWait = () => {
        if (waitShown) {
            waitShown = false
            alertStore.set({
                type: 'none',
                msg: ''
            })
        }
    }
    try {
        if (!arg.forceRedirect) {
            if (!(await alertTOS())) {
                return
            }
        }
        let creator = arg.creator
        if (!creator) {
            try {
                const realmInfo = await fetchRealmInfo(id)
                creator = realmInfo.creator
            } catch (error) {
                alertError(error)
                return
            }
        }
        if (!canAccessRealmCreator(creator)) {
            return
        }
        if (!arg.forceRedirect) {
            alertStore.set({
                type: 'wait',
                msg: 'Downloading...'
            })
            waitShown = true
        }
        const res = await fetch('https://realm.risuai.net/api/v1/download/dynamic/' + encodeURIComponent(id) + '?cors=true', {
            headers: {
                'x-risu-api-version': '4'
            }
        })
        if (res.status !== 200) {
            clearWait()
            const body = (await res.text()).trim()
            alertError(body ? `RisuRealm download failed (HTTP ${res.status}): ${body}` : `RisuRealm download failed (HTTP ${res.status})`)
            return
        }
        const ct = res.headers.get('content-type')
        if (ct === 'image/png' || ct === 'application/zip' || ct === 'application/charx') {
            const index = await importCharacterProcess({
                name: ct === 'image/png' ? 'realm.png' : 'realm.charx',
                data: ct === 'image/png' ? res.body : new Uint8Array(await res.arrayBuffer()),
                realmId: id
            })
            checkCharOrder()
            const db = getDatabase()
            if (index != null && db.characters[index] && (db.goCharacterOnImport || arg.forceRedirect)) {
                characterFormatUpdate(index)
                selectedCharID.set(index)
                try {
                    const char = db.characters[index]
                    if (char?.chaId) {
                        localStorage.setItem('risu-last-active-character', char.chaId)
                    }
                } catch {}
            }
            clearWait()
            return
        }
        const result = await res.json()
        const data: CharacterCardV3 = result.card
        const img: string = result.img
        data.data.extensions ??= {}
        data.data.extensions.risuRealmImportId = id
        const imported = await importCharacterCardSpec(data, await getHubResources(img), 'hub', {}, null, false, id)
        checkCharOrder()
        const db = getDatabase()
        if (imported && db.characters[db.characters.length - 1] && (db.goCharacterOnImport || arg.forceRedirect)) {
            const index = db.characters.length - 1
            characterFormatUpdate(index)
            selectedCharID.set(index)
            try {
                const char = db.characters[index]
                if (char?.chaId) {
                    localStorage.setItem('risu-last-active-character', char.chaId)
                }
            } catch {}
        }
        clearWait()
    } catch (error) {
        clearWait()
        console.error(error)
        const detail = error instanceof Error ? error.message : String(error)
        alertError(detail ? `Error while importing from RisuRealm: ${detail}` : 'Error while importing from RisuRealm')
    }
}

export async function updateInstalledFromRisuHub(id: string, targetIndex: number, arg: {
    creator?: string
    remoteVersion?: string
} = {}): Promise<boolean> {
    const db = getDatabase()
    const ko = db.language === 'ko'
    const target = db.characters[targetIndex]
    if (!target || target.type !== 'character' || target.trashTime || target.coldstorage) {
        alertError(ko ? '업데이트할 캐릭터를 찾을 수 없습니다.' : 'Could not find the installed character to update.')
        return false
    }
    if (get(isAnyGenerating)) {
        alertError(ko ? '응답 생성이 끝난 뒤 다시 시도해 주세요.' : 'Wait for generation to finish before updating.')
        return false
    }
    let waitShown = false
    const clearWait = () => {
        if (waitShown) {
            waitShown = false
            alertStore.set({ type: 'none', msg: '' })
        }
    }
    try {
        if (!(await alertTOS())) return false
        let creator = arg.creator
        if (!creator) {
            try {
                const realmInfo = await fetchRealmInfo(id)
                creator = realmInfo.creator
            } catch (error) {
                alertError(error)
                return false
            }
        }
        if (!canAccessRealmCreator(creator)) return false

        alertStore.set({
            type: 'wait',
            msg: ko ? '최신 봇 데이터 다운로드 중...' : 'Downloading latest character...'
        })
        waitShown = true

        const res = await fetch('https://realm.risuai.net/api/v1/download/dynamic/' + encodeURIComponent(id) + '?cors=true', {
            headers: { 'x-risu-api-version': '4' }
        })
        if (res.status !== 200) {
            clearWait()
            const body = (await res.text()).trim()
            alertError(body ? `RisuRealm download failed (HTTP ${res.status}): ${body}` : `RisuRealm download failed (HTTP ${res.status})`)
            return false
        }

        const ct = res.headers.get('content-type')
        let incoming: character | null = null
        if (ct === 'application/zip' || ct === 'application/charx') {
            const parsed = await importCharacterProcess({
                name: 'realm.charx',
                data: new Uint8Array(await res.arrayBuffer()),
                realmId: id,
                returnCharacter: true,
            })
            if (parsed && typeof parsed === 'object') {
                incoming = parsed
            }
        } else if (ct === 'image/png') {
            const prevLen = db.characters.length
            await importCharacterProcess({
                name: 'realm.png',
                data: res.body,
                realmId: id,
            })
            if (db.characters.length > prevLen) {
                const added = db.characters.splice(db.characters.length - 1, 1)[0]
                if (added && added.type === 'character') incoming = added
            }
        } else {
            const result = await res.json()
            const data: CharacterCardV3 = result.card
            const img: string = result.img
            data.data.extensions ??= {}
            data.data.extensions.risuRealmImportId = id
            const parsed = await importCharacterCardSpec(data, await getHubResources(img), 'hub', {}, null, true, id)
            if (parsed && typeof parsed === 'object') {
                incoming = parsed
            }
        }

        if (!incoming) {
            clearWait()
            return false
        }

        const [hydratedTarget, hydratedIncoming] = await Promise.all([
            hydrateCharacterAssets(target),
            hydrateCharacterAssets(incoming),
        ])
        if (get(isAnyGenerating) || db !== DBState.db || db.characters[targetIndex] !== target) {
            clearWait()
            alertError(ko ? '생성 중이거나 캐릭터 목록이 변경되었습니다. 다시 시도해 주세요.' : 'Busy or character list changed. Please retry.')
            return false
        }

        const next = revisedBot(hydratedTarget, hydratedIncoming)
        next.realmId = id
        next.extentions = {
            ...(next.extentions ?? {}),
            risuRealmImportId: id,
            risuRealmUpdatedAt: Date.now(),
            ...(arg.remoteVersion ? { risuRealmVersion: arg.remoteVersion } : {}),
        }
        db.characters[targetIndex] = next
        characterFormatUpdate(targetIndex)
        void requestImmediateSave()
        clearWait()
        notifySuccess(ko ? '대화 기록을 유지하고 최신 버전으로 업데이트했습니다.' : 'Updated to the latest version while keeping your chats.')
        return true
    } catch (error) {
        clearWait()
        console.error(error)
        const detail = error instanceof Error ? error.message : String(error)
        alertError(detail ? `Error while updating from RisuRealm: ${detail}` : 'Error while updating from RisuRealm')
        return false
    }
}

export function isCharacterHasAssets(char:character | null | undefined){
    if(!char){
        return false
    }
    if(char.additionalAssetManifest && char.additionalAssetManifest.count > 0){
        return true
    }

    if(char.additionalAssets && char.additionalAssets.length > 0){
        return true
    }

    if(char.emotionImages && char.emotionImages.length > 0){
        return true
    }

    if(char.ccAssets && char.ccAssets.length > 0){
        return true
    }

    return false
}


type CharacterCardV2Risu = {
    spec: 'chara_card_v2'
    spec_version: '2.0' // May 8th addition
    data: {
        name: string
        description: string
        personality: string
        scenario: string
        first_mes: string
        mes_example: string
        creator_notes: string
        system_prompt: string
        post_history_instructions: string
        alternate_greetings: string[]
        character_book?: CharacterBook
        tags: string[]
        creator: string
        character_version: string
        extensions: {
            risuai?:{
                emotions?:[string, string][]
                bias?:[string, number][],
                viewScreen?: any,
                customScripts?:customscript[]
                utilityBot?: boolean,
                sdData?:[string,string][],
                additionalAssets?:[string,string,string][],
                backgroundHTML?:string,
                license?:string,
                triggerscript?:triggerscript[]
                private?:boolean
                additionalText?:string
                virtualscript?:string
                largePortrait?:boolean
                inlayViewScreen?:boolean
                newGenData?: {
                    prompt: string,
                    negative: string,
                    instructions: string,
                    emotionInstructions: string,
                },
                vits?: {[key:string]:string}
            }
            depth_prompt?: { depth: number, prompt: string }
        }
    }
}  


interface OldTavernChar{
    avatar: "none"
    chat: string
    create_date: string
    description: string
    first_mes: string
    mes_example: string
    name: string
    personality: string
    scenario: string
    talkativeness: "0.5"
    spec_version?: '1.0'
}
type CharacterBook = {
    name?: string
    description?: string
    scan_depth?: number // agnai: "Memory: Chat History Depth"
    token_budget?: number // agnai: "Memory: Context Limit"
    recursive_scanning?: boolean // no agnai equivalent. whether entry content can trigger other entries
    extensions: Record<string, any>
    entries: Array<charBookEntry>
  }

interface charBookEntry{
    keys: Array<string>
    content: string
    extensions: Record<string, any>
    enabled: boolean
    insertion_order: number // if two entries inserted, lower "insertion order" = inserted higher

    // FIELDS WITH NO CURRENT EQUIVALENT IN SILLY
    name?: string // not used in prompt engineering
    priority?: number // if token budget reached, lower priority value = discarded first

    // FIELDS WITH NO CURRENT EQUIVALENT IN AGNAI
    id?: number // not used in prompt engineering
    comment?: string // not used in prompt engineering
    selective?: boolean // if `true`, require a key from both `keys` and `secondary_keys` to trigger the entry
    secondary_keys?: Array<string> // see field `selective`. ignored if selective == false
    constant?: boolean // if true, always inserted in the prompt (within budget limit)
    position?: 'before_char' | 'after_char' // whether the entry is placed before or after the character defs
    case_sensitive?:boolean
    use_regex?:boolean
    mode?: string // Risuai mode field
    folder?: string // Risuai folder field
}

interface RccCardMetaData{
    usePassword?: boolean
}
