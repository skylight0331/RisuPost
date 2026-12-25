import { get } from "svelte/store";
import { CharEmotion } from "../stores.svelte";
import { setScriptCacheResetHandler } from "../storeHooks";
import { activeCharIndex, activeChatIndexOf, type LaneHold, LaneReleasedError, withSendScope, withShownScope } from "./generationPin";
import { runAwaitedPluginHook } from "./generationState";
import { type character, type customscript, getDatabase, getShownCharacter, getShownChat } from "../storage/database.svelte";
import { downloadFile, loadAssetManifestItems } from "../globalApi.svelte";
import { alertError, notifySuccess } from "../alert";
import { language } from "src/lang";
import { selectSingleFile } from "../util";
import { assetRegex, type CbsConditions, risuChatParser as risuChatParserOrg, type simpleCharacterArgument } from "../parser/parser.svelte";
import { hydrateAssetListsForCbs } from "../parser/assetListHydration";
import { getModuleAssets, getModules } from "./modules";
import { HypaProcesser } from "./memory/hypamemory";
import { runLuaEditTrigger } from "./scriptings";
import { pluginV2 } from "../plugins/pluginRegistry";
import { runTrigger } from "./triggers";
import { WeightedCache } from "../weightedCache";
import { registerMemoryTrimHook } from "../memoryTrim";
import { isDevDebugMode } from "../devDebugMode.svelte";
import { isPromptRegexTraceActive, recordRegexTrace } from "../debug/promptInspector.svelte";

const dreg = /{{data}}/g
const randomness = /\|\|\|/g

export type ScriptMode = 'editinput'|'editoutput'|'editprocess'|'editdisplay'

type pScript = {
    script: customscript,
    order: number
    actions: string[]
}

export async function processScript(char:character, data:string, mode:ScriptMode, cbsConditions:CbsConditions = {}, owner?:LaneHold){
    return (await processScriptFull(char, data, mode, -1, cbsConditions, owner)).data
}

export function exportRegex(s?:customscript[]){
    let db = getDatabase()
    const script = s ?? db.globalscript
    const data = Buffer.from(JSON.stringify({
        type: 'regex',
        data: script
    }), 'utf-8')
    downloadFile(`regexscript_export.json`,data)
    notifySuccess(language.successExport)
}

export async function importRegex(o?:customscript[]):Promise<customscript[]>{
    o = o ?? []
    const filedata = (await selectSingleFile(['json']))?.data
    if(!filedata){
        return o
    }
    let db = getDatabase()
    try {
        const imported= JSON.parse(Buffer.from(filedata).toString('utf-8'))
        if(imported.type === 'regex' && imported.data){
            const datas:customscript[] = imported.data
            const script = o
            for(const data of datas){
                script.push(data)
            }
            return o
        }
        else{
            alertError("File invaid or corrupted")
        }

    } catch (error) {
        alertError(error)
    }
    return o
}

let bestMatchCache = new Map<string, string>()
// Keys contain the original message and regex templates. An entry limit
// alone can retain hundreds of megabytes for cards with large HTML output.
const processScriptCache = new WeightedCache<string>(8 * 1024 * 1024, 300, text => text.length * 2)
const compiledRegexCache = new Map<string, RegExp>()
const COMPILED_REGEX_CACHE_MAX = 512

function getCachedRegExp(input: string, flag: string): RegExp {
    if (!isDevDebugMode()) {
        return new RegExp(input, flag)
    }
    const key = flag + '\0' + input
    let reg = compiledRegexCache.get(key)
    if (reg) {
        reg.lastIndex = 0
        compiledRegexCache.delete(key)
        compiledRegexCache.set(key, reg)
        return reg
    }
    reg = new RegExp(input, flag)
    if (compiledRegexCache.size >= COMPILED_REGEX_CACHE_MAX) {
        const oldest = compiledRegexCache.keys().next().value
        if (oldest !== undefined) compiledRegexCache.delete(oldest)
    }
    compiledRegexCache.set(key, reg)
    return reg
}

function generateScriptCacheKey(scripts: customscript[], data: string, mode: ScriptMode, chatID = -1, cbsConditions: CbsConditions = {}) {
    let hash = data + '|||' + mode + '|||';
    for (const script of scripts) {
        if(script.type !== mode){
            continue
        }
        hash += `${script.flag?.includes('<cbs>') ? risuChatParser(script.in, { chatID: chatID, cbsConditions }) : script.in}|||${script.out}${chatID}|||${script.flag ?? ''}|||${script.ableFlag ? 1 : 0}`;
    }
    return hash;
}

function cacheScript(hash:string, result:string){
    processScriptCache.set(hash, result)
}

function getScriptCache(hash:string){
    return processScriptCache.get(hash)
}

export function resetScriptCache(){
    processScriptCache.clear()
    bestMatchCache = new Map()
    compiledRegexCache.clear()
}
// stores.svelte.ts runs it (storeHooks.ts) when the GUI reloads (ReloadGUIPointer).
setScriptCacheResetHandler(resetScriptCache)
registerMemoryTrimHook(() => {
    if (isDevDebugMode()) {
        processScriptCache.clear()
        bestMatchCache.clear()
        compiledRegexCache.clear()
    }
})

const MAX_SCRIPT_CBS_PASSES = 5

export async function processScriptFull(char:character|simpleCharacterArgument, data:string, mode:ScriptMode, chatID = -1, cbsConditions:CbsConditions = {}, owner?:LaneHold){
    let db = getDatabase()
    // Display scripts draw the screen: they read (and @@inject writes) the
    // chat on screen. The other modes run in a send and use "the current
    // chat", which is the generating one while a reply runs even when the
    // screen moved on (process/generationPin.ts).
    // `owner`: the send this runs for. Then "the current chat" is that send's
    // own chat, found again by id each time, whichever send holds the send
    // lock (this may resume from an await after Stop force-released the send),
    // and a force-released send stops here (LaneReleasedError) instead of
    // writing anything.
    const display = mode === 'editdisplay'
    const inScope = <T>(fn: () => T): T => display ? withShownScope(fn) : owner ? withSendScope(owner, fn) : fn()
    const stillOwner = () => { if(owner?.lane.dead) throw new LaneReleasedError() }
    const processedChat = () => inScope(() => {
        const c = db.characters[activeCharIndex()]
        return { char: c, chat: c?.chats?.[activeChatIndexOf(c)] }
    })
    const parse = (text:string, a:Parameters<typeof risuChatParser>[1]) => inScope(() => risuChatParser(text, a))
    // Parse as this character, so its own chat variables are read even when
    // another chat is generating (see risuChatParser).
    const ownerChara = (char as character)?.chaId && (char as any).type !== 'group' ? { chara: char as character } : {}
    const parseScriptCBS = (text: string): string => {
        let current = text
        for (let pass = 0; pass < MAX_SCRIPT_CBS_PASSES; pass++) {
            const next = parse(current, { chatID, cbsConditions, ...ownerChara })
            if (next === current || (!next.includes('{') && !next.includes('<'))) {
                return next
            }
            current = next
        }
        return current
    }
    let emoChanged = false
    data = await runLuaEditTrigger(char, mode, data, { index:chatID }, owner)
    stillOwner()

    if(mode === 'editdisplay'){
        // Display is about the screen: while a reply generates elsewhere,
        // "the current chat" is the generating one (process/generationPin.ts).
        const currentChar = getShownCharacter()
        if(currentChar){
            try{
                const perf = performance.now()
                const d = await runTrigger(currentChar, 'display', {
                    chat: getShownChat(),
                    // 0.9.0 R3: the send's hold when a send runs this
                    // (none for the screen drawing a message).
                    owner,
                    displayMode: true,
                    displayData: data
                })
    
                data = d?.displayData ?? data
                if (!isDevDebugMode()) console.log('Trigger time', performance.now() - perf)
            }
            catch(e){
                console.error(e)
            }
        }
    }

    if(pluginV2[mode].size > 0){
        for(const plugin of pluginV2[mode]){
            // Awaited plugin code: a chat write it makes must not wait for the reply (generationState).
            const res = await runAwaitedPluginHook(() => plugin(data))
            stillOwner()
            if(res !== null && res !== undefined){
                data = res
            }
        }
    }

    const scripts: customscript[] = []
    const sources: string[] = [data]
    const modules = inScope(() => getModules())
    const collect = (list?: customscript[]) => {
        if (!list) return
        for (const script of list) {
            if (script?.type !== mode) continue
            scripts.push(script)
            sources.push(script.in, script.out)
        }
    }
    collect(db.presetRegex)
    collect(char.customscript)
    // Do not copy and parse a module's display rules on every old turn
    // while assembling the prompt.
    for (const mod of modules) collect(mod?.regex)
    // Scripts below run the synchronous parser on their own output, so a list
    // token introduced by a script template needs its manifests loaded now.
    await hydrateAssetListsForCbs(char, sources, modules)
    stillOwner()
    data = parseScriptCBS(data)
    // Preserve the legacy dynamic-asset pass if another mode has scripts.
    if (!scripts.length && (mode === 'editprocess' || mode === 'editinput' || !db.dynamicAssets ||
        !(db.presetRegex?.length || char.customscript?.length || modules.some(m => m?.regex?.length)))) {
        return { data, emoChanged }
    }
    const tracingRegex = isPromptRegexTraceActive()
    const hash = (char.chaId ?? '') + '|' + inScope(() => generateScriptCacheKey(scripts, data, mode, chatID, cbsConditions))
    const cached = tracingRegex ? undefined : getScriptCache(hash)
    if(cached){
        return {data: cached, emoChanged: false}
    }
    
    function executeScript(pscript:pScript){
        const script = pscript.script
        
        if(script.in === ''){
            return
        }

        if(script.type === mode){

            let outScript2 = script.out.replaceAll("$n", "\n")
            let outScript = outScript2.replace(dreg, "$&")
            let flag = 'g'
            if(script.ableFlag){
                flag = script.flag || 'g'
            }
            if(outScript.startsWith('@@move_top') || outScript.startsWith('@@move_bottom') || pscript.actions.includes('move_top') || pscript.actions.includes('move_bottom')){
                flag = flag.replace('g', '') //temperary fix
            }
            if(outScript.endsWith('>') && !pscript.actions.includes('no_end_nl')){
                outScript += '\n'
            }
            //remove unsupported flag
            flag = flag.trim().replace(/[^dgimsuvy]/g, '')

            //remove repeated flags
            flag = flag.split('').filter((v, i, a) => a.indexOf(v) === i).join('')
            
            if(flag.length === 0){
                flag = 'u'
            }

            let input = script.in
            if(pscript.actions.includes('cbs')){
                input = parse(input, { chatID: chatID, cbsConditions, ...ownerChara })
            }

            const reg = getCachedRegExp(input, flag)
            if(outScript.startsWith('@@') || pscript.actions.length > 0){
                if(reg.test(data)){
                    if(outScript.startsWith('@@emo ')){
                        const emoName = script.out.substring(6).trim()
                        let charemotions = get(CharEmotion)
                        let tempEmotion = charemotions[char.chaId]
                        if(!tempEmotion){
                            tempEmotion = []
                        }
                        if(tempEmotion.length > 4){
                            tempEmotion.splice(0, 1)
                        }
                        if(char.type !== 'simple'){
                            for(const emo of char.emotionImages){
                                if(emo[0] === emoName){
                                    const emos:[string, string,number] = [emo[0], emo[1], Date.now()]
                                    tempEmotion.push(emos)
                                    charemotions[char.chaId] = tempEmotion
                                    CharEmotion.set(charemotions)
                                    emoChanged = true
                                    break
                                }
                            }
                        }
                    }
                    else if((outScript.startsWith('@@inject') || pscript.actions.includes('inject')) && chatID !== -1){
                        const injectChat = processedChat().chat
                        if(injectChat?.message?.[chatID]) injectChat.message[chatID].data = data
                        const replaced = data.replace(reg, "")
                        if(replaced !== data){
                            data = parseScriptCBS(replaced)
                        }
                    }
                    else if(
                        outScript.startsWith('@@move_top') || outScript.startsWith('@@move_bottom') ||
                        pscript.actions.includes('move_top') || pscript.actions.includes('move_bottom')
                    ){
                        const beforeMove = data
                        const isGlobal = flag.includes('g')
                        const matchAll = isGlobal ? data.matchAll(reg) : [data.match(reg)]
                        data = data.replace(reg, "")
                        for(const matched of matchAll){
                            if(matched){
                                const inData = matched[0]
                                let out = outScript.replace('@@move_top ', '').replace('@@move_bottom ', '')
                                    .replace(/(?<!\$)\$[0-9]+/g, (v)=>{
                                        const index = parseInt(v.substring(1))
                                        if(index < matched.length){
                                            return matched[index]
                                        }
                                        return v
                                    })
                                    .replace(/\$\&/g, inData)
                                    .replace(/(?<!\$)\$<([^>]+)>/g, (v) => {
                                        const groupName = parseInt(v.substring(2, v.length - 1))
                                        if(matched.groups && matched.groups[groupName]){
                                            return matched.groups[groupName]
                                        }
                                        return v
                                    })
                                if(outScript.startsWith('@@move_top') || pscript.actions.includes('move_top')){
                                    data = out + '\n' +data
                                }
                                else{
                                    data = data + '\n' + out
                                }
                            }
                        }
                        if(data !== beforeMove){
                            data = parseScriptCBS(data)
                        }
                    }
                    else{
                        const replaced = data.replace(reg, outScript)
                        //only re-run the CBS parser when the script actually changed the text
                        if(replaced !== data){
                            data = parseScriptCBS(replaced)
                        }
                    }
                }
                else{
                    if((outScript.startsWith('@@repeat_back') || pscript.actions.includes('repeat_back'))  && chatID !== -1){
                        const beforeRepeat = data
                        const v = outScript.split(' ', 2)[1]
                        const { char: selchar, chat } = processedChat()
                        if(!selchar || !chat) return
                        let lastChat = chat.fmIndex === -1 ? selchar.firstMessage : selchar.alternateGreetings[chat.fmIndex]
                        let pointer = chatID - 1
                        while(pointer >= 0){
                            if(chat.message[pointer].role === chat.message[chatID].role){
                                lastChat = chat.message[pointer].data
                                break
                            }
                            pointer--
                        }

                        const r = lastChat.match(reg)
                        if(!v){
                            data = data + r[0]
                        }
                        else if(r[0]){
                            switch(v){
                                case 'end':
                                    data = data + r[0]
                                    break
                                case 'start':
                                    data = r[0] + data
                                    break
                                case 'end_nl':
                                    data = data + "\n" + r[0]
                                    break
                                case 'start_nl':
                                    data = r[0] + "\n" + data
                                    break
                            }

                        }
                        if(data !== beforeRepeat){
                            data = parseScriptCBS(data)
                        }
                    }
                }
            }
            else{
                const replaced = data.replace(reg, outScript)
                //only re-run the CBS parser when the script actually changed the text
                if(replaced !== data){
                    data = parseScriptCBS(replaced)
                }
            }
        }
    }

    let parsedScripts:pScript[] = []
    let orderChanged = false
    for (const script of scripts){
        if(script.ableFlag && script.flag?.includes('<')){
            const rregex = /<(.+?)>/g
            const scriptData = { ...script }
            let order = 0
            const actions:string[] = []
            scriptData.flag = scriptData.flag?.replace(rregex, (v:string, p1:string) => {
                const meta = p1.split(',').map((v) => v.trim())
                for(const m of meta){
                    if(m.startsWith('order ')){
                        order = parseInt(m.substring(6))
                        orderChanged = true
                    }
                    else{
                        actions.push(m)
                    }
                }

                return ''
            })
            parsedScripts.push({
                script: scriptData,
                order,
                actions
            })
            continue
        }
        parsedScripts.push({
            script,
            order: 0,
            actions: []
        })
    }

    if(orderChanged){
        parsedScripts.sort((a, b) => b.order - a.order) //sort by order
    }
    for (const script of parsedScripts){
        try {
            const before = tracingRegex ? data : ''
            executeScript(script)
            if (tracingRegex && before !== data) {
                recordRegexTrace({
                    mode,
                    comment: script.script.comment || '(unnamed regex)',
                    pattern: script.script.in,
                    replacement: script.script.out,
                    chatIndex: chatID,
                    before,
                    after: data,
                })
            }
        } catch (error) {
            if(error instanceof LaneReleasedError) throw error
            console.error(error)
        }
    }

    

    if(db.dynamicAssets && data.includes('{{') && (char.type === 'simple' || char.type === 'character')
        && ((char.additionalAssets?.length ?? 0) > 0 || !!char.additionalAssetManifest)){
        if((!db.dynamicAssetsEditDisplay && mode === 'editdisplay')
            || mode === 'editinput' || mode === 'editprocess'){
            cacheScript(hash, data)
            return {data, emoChanged}
        }
        const assetNames = (char.additionalAssets ?? []).map((v) => v[0])

        if (char.additionalAssetManifest) {
            const items = await loadAssetManifestItems(char.additionalAssetManifest)
            stillOwner()
            assetNames.push(...items.map((item) => item[0]))
        }

        const moduleAssets = inScope(() => getModuleAssets())
        if(moduleAssets.length > 0){
            for(const asset of moduleAssets){
                assetNames.push(asset[0])
            }
        }
        for (const module of inScope(() => getModules())) {
            if (!module?.assetManifest) continue
            const items = await loadAssetManifestItems(module.assetManifest)
            stillOwner()
            assetNames.push(...items.map((item) => item[0]))
        }

        // The embedding index over every asset name is built only when a tag
        // actually needs a fuzzy match — building it for each reply (asset
        // tags or not) stalled replies on phones over a remote link.
        let processer: HypaProcesser | null = null
        const matches = data.matchAll(assetRegex)

        for(const match of matches){
            const type = match[1]
            const assetName = match[2]
            const cacheKey = char.chaId + '::' + assetName
            if(type !== 'emotion' && type !== 'source'){
                if(bestMatchCache.has(cacheKey)){
                    data = data.replaceAll(match[0], `{{${type}::${bestMatchCache.get(cacheKey)}}}`)
                }
                else if(!assetNames.includes(assetName)){
                    let bestMatch: string | undefined
                    try {
                        if(!processer){
                            processer = new HypaProcesser()
                            await processer.addText(assetNames)
                        }
                        bestMatch = (await processer.similaritySearch(assetName))[0]
                        stillOwner()
                    } catch (error) {
                        if(error instanceof LaneReleasedError) throw error
                        // Embedding unavailable (model load / WebGPU / network):
                        // keep the tag as written rather than block the reply.
                        console.warn('[DynamicAssets] fuzzy match failed; leaving the tag as is', error)
                        break
                    }
                    if(bestMatch){
                        data = data.replaceAll(match[0], `{{${type}::${bestMatch}}}`)
                        bestMatchCache.set(cacheKey, bestMatch)
                        if(bestMatchCache.size > 500){
                            bestMatchCache.delete(bestMatchCache.keys().next().value)
                        }
                    }
                }
            }
        }
    }

    cacheScript(hash, data)

    return {data, emoChanged}
}


const rgx = /(?:{{|<)(.+?)(?:}}|>)/gm
export const risuChatParser = risuChatParserOrg
