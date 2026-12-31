<script lang="ts">
	import { requestChatData } from "src/ts/process/request/request";
    import { type OpenAIChat } from "../../ts/process/index.svelte";
    import { chatGenKey, generationStates } from "../../ts/process/generationState";
    import { setDatabase, type character, type Message, type Database } from "../../ts/storage/database.svelte";
	import { DBState } from 'src/ts/stores.svelte';
    import { selectedCharID } from "../../ts/stores.svelte";
    import { translate } from "src/ts/translator/translator";
    import { CopyIcon, LanguagesIcon, RefreshCcwIcon } from "@lucide/svelte";
    import { alertConfirm } from "src/ts/alert";
    import { language } from "src/lang";
    import { getUserName, replacePlaceholders } from "../../ts/util";
    import { runPinned, withShownScope } from "../../ts/process/generationPin";
    import { onDestroy, untrack } from 'svelte';
    import { ParseMarkdown } from "src/ts/parser/parser.svelte";
    import {defaultAutoSuggestPrompt} from "../../ts/storage/defaultPrompts.js";

    interface Props {
        send: () => any;
        messageInput: (string:string) => any;
    }

    let { send, messageInput }: Props = $props();
    let suggestMessages:string[] = $state(DBState.db.characters[$selectedCharID]?.chats[DBState.db.characters[$selectedCharID].chatPage]?.suggestMessages)
    let suggestMessagesTranslated:string[] = $state()
    let toggleTranslate:boolean = $state(DBState.db.autoTranslate)
    let progress:boolean = $state();
    // The chat (generation key) the running suggestion request is for, and a
    // token so a request that ends after another started writes nothing.
    let progressKey:string|null = null
    let requestToken = 0
    let abortController:AbortController;
    let chatPage:number = $state()

    // 0.8.5: replies of several chats can generate at once. Suggestions follow
    // the chat on screen: hidden while IT generates, requested when ITS reply
    // ends (not when another chat's ends).
    function shownChatKey():string {
        const char = DBState.db.characters[$selectedCharID]
        return chatGenKey(char?.chats?.[char?.chatPage ?? -1]?.id)
    }
    let shownKey = $derived(shownChatKey())
    let shownGenerating = $derived($generationStates.has(shownKey))

    const updateSuggestions = () => {
        if($selectedCharID > -1 && !shownGenerating) {
            if(progress && progressKey !== shownKey){
                progress=false
                abortController?.abort()
            }
            let currentChar = DBState.db.characters[$selectedCharID];
            suggestMessages = currentChar?.chats[currentChar.chatPage]?.suggestMessages
        }
    }

    function onShownGenerating(generating:boolean) {
        if(generating) {
            progress=false
            abortController?.abort()
            suggestMessages = []
            return
        }
        if($selectedCharID > -1 && (!suggestMessages || suggestMessages.length === 0) && !progress){
            let currentChar:character = DBState.db.characters[$selectedCharID];
            const currentChat = currentChar?.chats?.[currentChar.chatPage]
            if(!currentChat || currentChat._placeholder) return
            let messages:Message[] = []
            
            messages = [...messages, ...currentChat.message];
            let lastMessages:Message[] = messages.slice(Math.max(messages.length - 10, 0));
            if(lastMessages.length === 0)
                return
            const prompt = DBState.db.autoSuggestPrompt && DBState.db.autoSuggestPrompt.length > 0 ? DBState.db.autoSuggestPrompt : defaultAutoSuggestPrompt
            let promptbody:OpenAIChat[] = [
            {
                role:'system',
                content: replacePlaceholders(prompt, currentChar.name)
            }
            ,{
                role: 'user', 
                content: lastMessages.map(b=>(b.role==='char'? currentChar.name : withShownScope(getUserName))+":"+b.data).reduce((a,b)=>a+','+b)
            }
            ]

            if(DBState.db.subModel === "textgen_webui" || DBState.db.subModel === 'mancer' || DBState.db.subModel.startsWith('local_')){
                promptbody = [
                    {
                        role: 'system',
                        content: replacePlaceholders(DBState.db.autoSuggestPrompt, currentChar.name)
                    },
                    ...lastMessages.map(({ role, data }) => ({
                        role: role === "user" ? "user" as const : "assistant" as const,
                        content: data,
                    })),
                ]
            }

            progress = true
            progressKey = shownKey
            const token = ++requestToken
            abortController = new AbortController()
            const signal = abortController.signal
            // The request (and its request trigger) reads "the current chat":
            // it runs in this chat's turn at the send lock, as a send does, so
            // a reply generating in another chat meanwhile is not read instead
            // (generationPin). It lets the lock go while waiting on the model.
            const ref = { chaId: currentChar.chaId, chatId: currentChat.id }
            const at = { charIndex: $selectedCharID, chatIndex: currentChar.chatPage }
            runPinned(ref, at, undefined, (hold) => requestChatData({
                activity: { kind: 'suggestion' },
                formated: promptbody,
                bias: {},
                currentChar : currentChar as character,
                laneHold: hold,
            }, 'submodel', signal), null, signal).then(rq2=>{
                if(token !== requestToken) return
                if(rq2.type !== 'fail' && rq2.type !== 'streaming' && rq2.type !== 'multiline' && progress){
                    var suggestMessagesNew = rq2.result.split('\n').filter(msg => msg.startsWith('-')).map(msg => msg.replace('-','').trim())
                    // Into the chat it was made for, wherever it is now.
                    currentChat.suggestMessages = suggestMessagesNew
                    if(shownChatKey() === chatGenKey(currentChat.id)) suggestMessages = suggestMessagesNew
                }
                progress = false
            }).catch(() => {
                if(token === requestToken) progress = false
            })
            }
    }

    // Runs on mount, when the chat on screen starts or ends generating, and on
    // the reroll button (retrigger); not on switching between idle chats.
    let retrigger = $state(0)
    $effect(() => {
        retrigger
        const generating = shownGenerating
        untrack(() => onShownGenerating(generating))
    })

    const translateSuggest = async (toggle, messages)=>{
        // The translate button is hidden while Translator Language is Disabled (''),
        // so a toggle started from autoTranslate must not send requests either.
        if(toggle && DBState.db.translator !== '' && messages && messages.length > 0) {
            suggestMessagesTranslated = []
            for(let i = 0; i < suggestMessages.length; i++){
                let msg = suggestMessages[i]
                let translated = await translate(msg, false)
                suggestMessagesTranslated[i] = translated
            }
        }
    }

    onDestroy(() => {
        requestToken++
        abortController?.abort()
    })

    $effect.pre(() => {
        $selectedCharID
        //FIXME add selectedChatPage for optimize render
        chatPage = DBState.db.characters[$selectedCharID].chatPage
        updateSuggestions()
    });
    $effect.pre(() => {translateSuggest(toggleTranslate, suggestMessages)});
</script>

<div class="ml-4 flex flex-wrap">
    {#if progress}
        <div class="flex bg-textcolor2 p-2 rounded-lg items-center">
            <div class="loadmove mx-2"></div>
            <div>{language.creatingSuggestions}</div>
        </div>        
    {:else if !shownGenerating}
        {#if DBState.db.translator !== ''}
            <div class="flex mr-2 mb-2">
                <button class={"bg-textcolor2 hover:bg-darkbutton font-bold py-2 px-4 rounded-sm " + (toggleTranslate ? 'text-green-500' : 'text-textcolor')}
                    onclick={() => {
                        toggleTranslate = !toggleTranslate
                    }}
                >
                    <LanguagesIcon/>
                </button>
            </div>    
        {/if}
        

        <div class="flex mr-2 mb-2">
            <button class="bg-textcolor2 hover:bg-darkbutton font-bold py-2 px-4 rounded-sm text-textcolor"
                onclick={() => {
                    alertConfirm(language.askReRollAutoSuggestions).then((result) => {
                        if(result) {
                            suggestMessages = []
                            // re-run the request above for the chat on screen
                            retrigger++
                        }
                    })
                }}
            >
                <RefreshCcwIcon/>
            </button>
        </div>
        {#each suggestMessages??[] as suggest, i}
            <div class="flex mr-2 mb-2">
                <button class="bg-textcolor2 hover:bg-darkbutton text-textcolor font-bold py-2 px-4 rounded-sm" onclick={() => {
                    suggestMessages = []
                    messageInput(suggest)
                    send()
                }}>
                {#await ParseMarkdown((DBState.db.translator !== '' && toggleTranslate && suggestMessagesTranslated && suggestMessagesTranslated.length > 0) ? suggestMessagesTranslated[i]??suggest : suggest) then md}
                    {@html md}
                {/await}
                </button>
                <button class="bg-textcolor2 hover:bg-darkbutton text-textcolor font-bold py-2 px-4 rounded-sm ml-1" onclick={() => {
                    messageInput(suggest)
                }}>
                    <CopyIcon/>
                </button>
            </div>
        {/each}
        
    {/if}
</div>

<style>
    
    .loadmove {
        animation: spin 1s linear infinite;
        border-radius: 50%;
        border: 0.4rem solid rgba(0,0,0,0);
        width: 1rem;
        height: 1rem;
        border-top: 0.4rem solid var(--risu-theme-textcolor);
        border-left: 0.4rem solid var(--risu-theme-textcolor);
    }

    @keyframes spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
    }
</style>

