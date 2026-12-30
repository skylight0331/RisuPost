import { get } from "svelte/store";
import { CharEmotion } from "../stores.svelte";
import { setScriptCacheResetHandler } from "../storeHooks";
import { activeCharIndex, activeChatIndexOf, type LaneHold, LaneReleasedError, withSendScope, withShownScope } from "./generationPin";
import { runAwaitedPluginHook } from "./generationState";
import { type character, type customscript, getDatabase, getShownCharacter, getShownChat } from "../storage/database.svelte";
import { downloadFile, loadAssetManifestItems } from "../globalApi.svelte";
import { alertError, notifySuccess } from "../alert";
import { language } from "src/lang";
import { assetRegex, type CbsConditions, hasPotentialCbs, risuChatParser as risuChatParserOrg, type simpleCharacterArgument, tryRapidDisplay } from "../parser/parser.svelte";
import { hydrateAssetListsForCbs } from "../parser/assetListHydration";
import { getModuleAssets, getModules } from "./modules";
import { HypaProcesser } from "./memory/hypamemory";
import { runLuaEditTrigger } from "./scriptings";
import { pluginV2 } from "../plugins/pluginRegistry";
import { SandboxTerminatedError } from "../plugins/apiV3/sandboxLifetime";
import { runTrigger } from "./triggers";
import { WeightedCache } from "../weightedCache";
import { registerMemoryTrimHook } from "../memoryTrim";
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

export async function importRegex(o: customscript[] = []): Promise<customscript[]> {
    const { pickImports } = await import('../importFiles')
    await pickImports(['json'], async file => {
        const imported = JSON.parse(new TextDecoder().decode(file.data))
        if (imported?.type !== 'regex' || !Array.isArray(imported.data)) throw Error(language.errors.noData)
        for (const script of imported.data) o.push(script)
        return true
    })
    return o
}

let bestMatchCache = new Map<string, string>()
// Share each large literal template across messages. Evicted ids are never
// reused, so eviction (even mid-key) can only turn a hit into a miss.
const templateIds = new WeightedCache<number>(2 * 1024 * 1024, 1024, () => 8)
let nextTemplateId = 0
const processScriptCache = new WeightedCache<string>(6 * 1024 * 1024, 300, text => text.length * 2)
const preparedOutputs = new WeightedCache<string>(1024 * 1024, 256, text => text.length * 2)

function prepareOutput(source: string) {
    const cached = source.length >= 128 ? preparedOutputs.get(source) : undefined
    if (cached !== undefined) return cached
    const prepared = source.replaceAll("$n", "\n").replace(dreg, "$&")
    if (source.length >= 128) preparedOutputs.set(source, prepared)
    return prepared
}
const compiledRegexCache = new Map<string, RegExp>()
const COMPILED_REGEX_CACHE_MAX = 512

function getCachedRegExp(input: string, flag: string): RegExp {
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

function templateId(text: string) {
    const existing = templateIds.get(text)
    if (existing !== undefined) return existing
    const id = ++nextTemplateId
    templateIds.set(text, id)
    return id
}

function generateScriptCacheKey(scripts: customscript[], data: string, mode: ScriptMode, chatID: number, chaId: string) {
    const fields: (string | number | boolean)[] = [chaId, mode, chatID]
    for (const script of scripts) {
        // These read live chat state or have effects even on an equal input.
        if (typeof script.in !== 'string' || typeof script.out !== 'string' || script.out.startsWith('@@')) return
        if (script.ableFlag && /<[^>]*\b(?:inject|repeat_back|cbs)\b/.test(script.flag ?? '')) return
        fields.push(templateId(script.in), templateId(script.out), script.flag ?? '', !!script.ableFlag)
    }
    return JSON.stringify(fields) + data
}

export function resetScriptCache(){
    templateIds.clear()
    processScriptCache.clear()
    bestMatchCache = new Map()
}
// stores.svelte.ts runs it (storeHooks.ts) when the GUI reloads (ReloadGUIPointer).
// Keep compiledRegexCache warm across chat/GUI reloads (RegExp compilation depends
// only on pattern+flags and is LRU-capped); clear it on memory pressure.
setScriptCacheResetHandler(resetScriptCache)
registerMemoryTrimHook(() => {
    resetScriptCache()
    compiledRegexCache.clear()
    preparedOutputs.clear()
})

const MAX_SCRIPT_CBS_PASSES = 5

export async function processScriptFull(char:character|simpleCharacterArgument, data:string, mode:ScriptMode, chatID = -1, cbsConditions:CbsConditions = {}, owner?:LaneHold, signal?: AbortSignal, options: { readOnly?: boolean } = {}){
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
    // Speculative reader work must never invoke arbitrary hooks or persist regex actions.
    const readOnly = display && options.readOnly === true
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
    let parsedDynamicText = false
    const parseScriptCBS = (text: string, firstPass = 0): string => {
        if (!hasPotentialCbs(text)) return text
        parsedDynamicText = true
        let current = text
        for (let pass = firstPass; pass < MAX_SCRIPT_CBS_PASSES; pass++) {
            const next = parse(current, { chatID, cbsConditions, ...ownerChara })
            if (next === current || !hasPotentialCbs(next)) {
                return next
            }
            current = next
        }
        return current
    }
    // Only an unowned display operation can cross an async boundary. Send
    // scripts and ordinary replacements keep their existing synchronous order.
    const applyCBS = (text: string): Promise<void> | undefined => {
        if (signal?.aborted) return
        if (display && !owner && db.useRapidCbs && db.rapidCbsVersion === 2 && text.length >= 256) {
            const work = inScope(() => tryRapidDisplay(text, {
                db, chara: ownerChara.chara ?? null, chatID, cbsConditions,
            }, signal))
            if (work) {
                parsedDynamicText = true
                return work.then(first => {
                    if (signal?.aborted) return
                    data = first === null ? parseScriptCBS(text)
                        : first === text ? first : parseScriptCBS(first, 1)
                })
            }
        }
        data = parseScriptCBS(text)
    }
    let emoChanged = false
    if (signal?.aborted) return { data: '', emoChanged }
    if (!readOnly) data = await runLuaEditTrigger(char, mode, data, { index:chatID }, owner)
    stillOwner()
    if (signal?.aborted) return { data: '', emoChanged }

    if(display && !readOnly){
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
            }
            catch(e){
                console.error(e)
            }
        }
    }

    if (signal?.aborted) return { data: '', emoChanged }
    const handlers = pluginV2[mode]
    if(!readOnly && handlers.size > 0){
        // A reload during an await can replace the registry. Do not apply
        // both versions to the same message or keep chasing new handlers.
        for(const plugin of [...handlers]){
            if (signal?.aborted) return { data: '', emoChanged }
            if (!handlers.has(plugin)) continue
            // Awaited plugin code: a chat write it makes must not wait for the reply (generationState).
            let res: string | null | undefined
            try {
                res = await runAwaitedPluginHook(() => plugin(data))
            } catch (error) {
                stillOwner()
                if (!(error instanceof SandboxTerminatedError)) throw error
                handlers.delete(plugin)
                // Only display may continue with the previous text. A send
                // must not silently skip a required transformation.
                if (!display) throw error
                continue
            }
            stillOwner()
            if(res !== null && res !== undefined){
                data = res
            }
        }
    }

    if (signal?.aborted) return { data: '', emoChanged }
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
    // Cancellation before dispatch must not fall through to synchronous
    // parsing, nor let a discarded frame execute a later @@inject.
    if (signal?.aborted) return { data: '', emoChanged }
    const initial = applyCBS(data)
    if (initial) {
        await initial
        if (signal?.aborted) return { data: '', emoChanged }
    }
    // Preserve the legacy dynamic-asset pass if another mode has scripts.
    if (!scripts.length && (mode === 'editprocess' || mode === 'editinput' || !db.dynamicAssets ||
        !(db.presetRegex?.length || char.customscript?.length || modules.some(m => m?.regex?.length)))) {
        return { data, emoChanged }
    }
    const tracingRegex = !readOnly && isPromptRegexTraceActive()
    // Initial CBS is already reflected in data. Do not cache CBS introduced
    // by a replacement (including joined captures and intermediate text).
    parsedDynamicText = false
    const dynamicAssets = db.dynamicAssets && (mode === 'editoutput' || (mode === 'editdisplay' && db.dynamicAssetsEditDisplay))
    const hash = tracingRegex || dynamicAssets ? undefined : generateScriptCacheKey(scripts, data, mode, chatID, char.chaId ?? '')
    const cached = hash === undefined ? undefined : processScriptCache.get(hash)
    if(cached !== undefined){
        return {data: cached, emoChanged: false}
    }
    
    function executeScript(pscript:pScript){
        const script = pscript.script
        
        if(script.in === ''){
            return
        }

        if(script.type === mode){

            let outScript = prepareOutput(script.out)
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
                        if (readOnly) return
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
                        if(!readOnly && injectChat?.message?.[chatID]) injectChat.message[chatID].data = data
                        const replaced = data.replace(reg, "")
                        if(replaced !== data){
                            return applyCBS(replaced)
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
                            return applyCBS(data)
                        }
                    }
                    else{
                        const replaced = data.replace(reg, outScript)
                        //only re-run the CBS parser when the script actually changed the text
                        if(replaced !== data){
                            return applyCBS(replaced)
                        }
                    }
                }
                else{
                    if((outScript.startsWith('@@repeat_back') || pscript.actions.includes('repeat_back'))  && chatID !== -1){
                        const beforeRepeat = data
                        const v = outScript.split(' ', 2)[1]
                        const { char: selchar, chat } = processedChat()
                        if(!selchar || !chat?.message?.[chatID]) return
                        let lastChat = chat.fmIndex === -1 ? selchar.firstMessage : selchar.alternateGreetings[chat.fmIndex]
                        let pointer = chatID - 1
                        while(pointer >= 0){
                            if(chat.message[pointer].role === chat.message[chatID].role){
                                lastChat = chat.message[pointer].data
                                break
                            }
                            pointer--
                        }

                        const r = lastChat?.match(reg)
                        if (!r) return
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
                            return applyCBS(data)
                        }
                    }
                }
            }
            else{
                const replaced = data.replace(reg, outScript)
                //only re-run the CBS parser when the script actually changed the text
                if(replaced !== data){
                    return applyCBS(replaced)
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
        if (signal?.aborted) return { data: '', emoChanged }
        try {
            const before = tracingRegex ? data : ''
            const job = executeScript(script)
            if (job) {
                await job
                if (signal?.aborted) return { data: '', emoChanged }
            }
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
            if (hash !== undefined && !parsedDynamicText) processScriptCache.set(hash, data)
            return {data, emoChanged}
        }
        const assetNames = (char.additionalAssets ?? []).map((v) => v[0])

        if (char.additionalAssetManifest) {
            const items = await loadAssetManifestItems(char.additionalAssetManifest)
            stillOwner()
            if (signal?.aborted) return { data: '', emoChanged }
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
            if (signal?.aborted) return { data: '', emoChanged }
            assetNames.push(...items.map((item) => item[0]))
        }

        // The embedding index over every asset name is built only when a tag
        // actually needs a fuzzy match — building it for each reply (asset
        // tags or not) stalled replies on phones over a remote link.
        let processer: HypaProcesser | null = null
        const knownNames = new Set(assetNames)
        const matches = data.matchAll(assetRegex)

        for(const match of matches){
            const type = match[1]
            const assetName = match[2]
            const cacheKey = char.chaId + '::' + assetName
            if(type !== 'emotion' && type !== 'source'){
                if (knownNames.has(assetName)) continue
                const previous = bestMatchCache.get(cacheKey)
                if(previous && knownNames.has(previous)){
                    data = data.replaceAll(match[0], `{{${type}::${previous}}}`)
                }
                else {
                    let bestMatch: string | undefined
                    try {
                        if(!processer){
                            processer = new HypaProcesser()
                            await processer.addText(assetNames)
                            if (signal?.aborted) return { data: '', emoChanged }
                        }
                        bestMatch = (await processer.similaritySearch(assetName))[0]
                        stillOwner()
                        if (signal?.aborted) return { data: '', emoChanged }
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

    if (hash !== undefined && !parsedDynamicText) processScriptCache.set(hash, data)

    return {data, emoChanged}
}


const rgx = /(?:{{|<)(.+?)(?:}}|>)/gm
export const risuChatParser = risuChatParserOrg
