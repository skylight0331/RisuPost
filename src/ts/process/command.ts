import { getCurrentCharacter, getCurrentChat, getDatabase, setCurrentChat, setDatabase } from "../storage/database.svelte";
import { alertInput, alertMd, alertNormal, alertSelect } from "../alert";
import { sayTTS } from "./tts";
import { risuChatParser } from "../parser/parser.svelte";
import { sendChat } from "./index.svelte";
import { chatGenKey, endGeneration } from "./generationState";
import { loadLoreBookV3Prompt } from "./lorebook.svelte";
import { runTrigger } from "./triggers";
import { activeCharIndex, activeChatIndexOf, type LaneHold, LaneReleasedError, withSendScope } from "./generationPin";

/**
 * `owner`: the work these commands run for (the screen's send step passes its
 * hold, generationPin). "The current chat" is then that chat, found by id each
 * time, whichever send holds the send lock, and after every await the
 * commands stop (LaneReleasedError) if Stop force-released it meanwhile: a
 * late write would otherwise resolve to another chat. Without one, as before.
 */
export async function processMultiCommand(command:string, owner?:LaneHold) {
    let pipe = ''
    const splited:string[] = []
    let lastIndex = 0
    let quoteDepth = false
    for(let i = 0; i<command.length; i++){
        const char = command[i]
        if(char === '"'){
            quoteDepth = !quoteDepth
        }
        else if(char === '|' && quoteDepth === false){
            splited.push(command.slice(lastIndex, i))
            lastIndex = i+1
        }
    }
    splited.push(command.slice(lastIndex))
    console.log(splited)
    for(let i = 0; i<splited.length; i++){
        const result = await processCommand(splited[i].trim(), pipe, owner)
        if(owner?.lane.dead){
            throw new LaneReleasedError()
        }
        console.log(pipe)
        if(result === false){
            return false
        }
        else{
            pipe = result
        }
    }
    return pipe
}


async function processCommand(command:string, pipe:string, owner?:LaneHold):Promise<false | string>{
    // Synchronous reads and writes of "the current chat": the owner's own
    // chat when there is one (see processMultiCommand).
    const scoped = <T,>(fn: () => T): T => owner ? withSendScope(owner, fn) : fn()
    // After an await: the owner was force-released meanwhile, nothing more runs.
    const stillOwner = () => {
        if(owner?.lane.dead){
            throw new LaneReleasedError()
        }
    }
    stillOwner()
    const db = getDatabase()
    const { currentChar, currentChat } = scoped(() => {
        const currentChar = db.characters[activeCharIndex()]
        return { currentChar, currentChat: currentChar.chats[activeChatIndexOf(currentChar)] }
    })
    // The chat these commands write to after an await: by id (the list can
    // move meanwhile) for an owner, the object read above otherwise (as before).
    const ownChat = () => scoped(() => {
        const char = getDatabase().characters[activeCharIndex()]
        return char?.chats?.[activeChatIndexOf(char)]
    })
    let {commandName, arg, namedArg} = commandParser(command, pipe)

    if(!arg){
        arg = pipe
    }

    scoped(() => {
        arg = risuChatParser(arg, {
            chara: currentChar.type === 'character' ? currentChar : null
        })

        const namedArgKeys = Object.keys(namedArg)
        for(const key of namedArgKeys){
            namedArg[key] = risuChatParser(namedArg[key], {
                chara: currentChar.type === 'character' ? currentChar : null
            })
        }
    })

    switch(commandName){
        //STScript compatibility commands
        case 'input':{
            pipe = await alertInput(arg)
            stillOwner()
            return pipe
        }
        case 'echo':
        case 'popup':{
            alertNormal(arg)
            return pipe
        }
        case 'pass':{
            pipe = arg
            return pipe
        }
        case 'buttons': {
            if(namedArg.labels){
                try {
                    const JSONLabels = JSON.parse(namedArg.labels)
                    if(Array.isArray(JSONLabels)){
                        pipe = await alertSelect(JSONLabels)
                    }
                } catch (error) {}
                stillOwner()
            }
            return pipe
        }
        case 'setinput': {
            //NOT IMPLEMENTED
            return false
        }
        case 'speak': {
            if(currentChar){
                await sayTTS(currentChar, arg)
                stillOwner()
            }
            return pipe
        }
        case 'send': {
            currentChat.message.push({
                role: "user",
                data: arg
            })
            setDatabase(db)
            return pipe
        }
        case 'sendas': {
            //name not implemented
            currentChat.message.push({
                role: "char",
                data: arg
            })
            setDatabase(db)
            return pipe
        }
        case 'comment': {
            //works differently, but its close enough
            const addition = `<Comment>\n${arg}\n</Comment>`
            currentChat.message[currentChat.message.length-1].data += addition
            setDatabase(db)
            return pipe
        }
        case 'cut':{
            if(arg.includes('-')){
                const [start, end] = arg.split('-')
                currentChat.message = currentChat.message.slice(parseInt(start), parseInt(end))
                setDatabase(db)
            }
            else if(!isNaN(parseInt(arg))){
                const index = parseInt(arg)
                currentChat.message = currentChat.message.splice(index, 1)
                setDatabase(db)
            }
            else{ //For risu, doesn'ts work for STScript
                const id = arg
                currentChat.message = currentChat.message.filter((e)=>e.chatId !== id)
                setDatabase(db)
            }
            return pipe
        }
        case 'del': {
            const size = parseInt(arg)
            if(!isNaN(size)){
                currentChat.message = currentChat.message.slice(currentChat.message.length-size)
                setDatabase(db)
            }
            return pipe
        }
        case 'len':{
            try {
                const parsed = JSON.parse(arg)
                if(Array.isArray(parsed)){
                    pipe = parsed.length.toString()
                }
            } catch (error) {}
            return pipe
        }
        case 'multisend':{
            const splited = arg.split('|||')
            let clearMode = false
            if(splited[0] && splited[0].trim() === 'clear'){
                clearMode = true
                splited.shift()
            }
            for(const e of splited){
                // After the previous send: stopped, or the chat found again by id.
                stillOwner()
                const chat = owner ? ownChat() : currentChat
                if(!chat){
                    return ''
                }
                if(clearMode){
                    chat.message = []
                }
                chat.message.push({
                    role: 'user',
                    data: e
                })
                // Into this command's chat even if the screen moved meanwhile.
                await sendChat(-1, { target: { chaId: currentChar.chaId, chatId: currentChat.id } })
                // sendChat leaves its generation entry for the caller to release
                // (DefaultChatScreen does the same after its own send). Without
                // this the per-chat guard stays held and every later iteration
                // returns immediately without sending.
                endGeneration(chatGenKey(currentChat.id))
            }
            return ''
        }
        case 'setvar':{
            console.log(namedArg, arg)
            scoped(() => {
                const db = getDatabase()
                const selectedChar = activeCharIndex()
                const char = db.characters[selectedChar]
                const chat = char.chats[activeChatIndexOf(char)]
                chat.scriptstate = chat.scriptstate ?? {}
                chat.scriptstate['$' + namedArg['key']] = arg
                console.log(chat.scriptstate)

                char.chats[activeChatIndexOf(char)] = chat
                db.characters[selectedChar] = char
                setDatabase(db)
            })
            return ''
        }
        case 'addvar':{
            scoped(() => {
                const db = getDatabase()
                const selectedChar = activeCharIndex()
                const char = db.characters[selectedChar]
                const chat = char.chats[activeChatIndexOf(char)]
                chat.scriptstate = chat.scriptstate ?? {}
                chat.scriptstate['$' + namedArg['key']] = (Number(chat.scriptstate['$' + namedArg['key']]) + Number(arg)).toString()

                char.chats[activeChatIndexOf(char)] = chat
                db.characters[selectedChar] = char
                setDatabase(db)
            })
            return ''
        }
        case 'getvar':{
            pipe = scoped(() => {
                const db = getDatabase()
                const selectedChar = activeCharIndex()
                const char = db.characters[selectedChar]
                const chat = char.chats[activeChatIndexOf(char)]
                chat.scriptstate = chat.scriptstate ?? {}
                return (chat.scriptstate['$' + namedArg['key']]).toString() ?? 'null'
            })
            return pipe
        }
        case 'test_lorebook':{
            // Its synchronous start reads the owner's chat; it only reads.
            const p = await scoped(() => loadLoreBookV3Prompt())
            stillOwner()
            console.log(p)
            alertNormal(p.actives.map((e)=>e.prompt).join('§'))
            return JSON.stringify(p)
        }
        case 'trigger':{
            if(!owner){
                const currentChar = getCurrentCharacter()
                const triggerResult = await runTrigger(currentChar, 'manual', {
                    chat: getCurrentChat(),
                    manualName: arg
                });

                if(triggerResult){
                   setCurrentChat(triggerResult.chat);
                }
                return
            }
            // For an owner: its character and chat, and the result written
            // back into that chat by id, never through "the current chat"
            // after the await (it may be another chat's by then).
            const { triggerChar, triggerChat } = scoped(() => ({ triggerChar: getCurrentCharacter(), triggerChat: getCurrentChat() }))
            const triggerResult = await runTrigger(triggerChar, 'manual', {
                chat: triggerChat,
                manualName: arg,
                owner,
            });
            stillOwner()
            if(triggerResult){
                scoped(() => setCurrentChat(triggerResult.chat))
            }
            return
        }
        case '?':{
            alertMd(`
            # /input [text]
            - Show input dialog
            - Return input text
            - Example: /input Hello World
            # /echo [text]
            - Show alert dialog
            - Return input text
            - Example: /echo Hello World
            # /popup [text]
            - Show alert dialog
            - Return input text
            - Example: /popup Hello World
            # /pass [text]
            - Return input text
            - Example: /pass Hello World
            # /buttons [labels]
            - Show select dialog
            - Return selected label
            - Example: /buttons Yes§No
            # /speak [text]
            - Speak text
            - Example: /speak Hello World
            # /send [text]
            - Send text to chat
            - Example: /send Hello World
            # /sendas [text]
            - Send text to chat as character
            - Example: /sendas Hello World
            # /comment [text]
            - Add comment to chat
            - Example: /comment Hello World
            # /cut [index]
            - Cut chat message
            - Example: /cut 1
            # /del [size]
            - Delete chat message
            - Example: /del 1
            # /len [array]
            - Return length of array
            - Example: /len Hello§World
            # /setvar key=[key] [value]
            - Set variable
            - Example: /setvar key=hello world
            # /addvar key=[key] [value]
            - Add value to variable
            - Example: /addvar key=damage 10
            # /getvar key=[key]
            - Get variable
            - Example: /getvar key=damage
            # /trigger [name]
            - Run trigger
            # /?
            - Show help
            `)
            return 'help'
        }


    }
    return false
}


function commandParser(command:string, pipe:string){
    if(command.startsWith('/')){
        command = command.slice(1)
    }
    const sliced = command.split(' ').filter((e)=>e!='')
    const commandName = sliced[0]
    let argArray:string[] = []
    let namedArg:{[key:string]:string} = {}
    for(let i = 1; i<sliced.length; i++){
        if(sliced[i].includes('=')){
            const [key, value] = sliced[i].split('=')
            namedArg[key] = value
        }
        else{
            argArray.push(sliced[i])
        }
    }
    const arg = argArray.join(' ')
        .replace('{{pipe}}', pipe) //STScript compatibility
        .replace('{{slot}}', pipe) //Risu default
    return {commandName, arg, namedArg}

}
