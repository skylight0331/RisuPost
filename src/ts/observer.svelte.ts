import { globalFetch } from "./network/globalFetch";
import { CopyIcon, DownloadIcon } from "@lucide/svelte";
import { language } from "src/lang";
import { openMenu } from "src/lib/UI/ContextMenu/contextMenu.svelte";
import { contextMenuPointerType, isTouchHoldEvent, pointInSelection, touchEventsSeen } from "src/lib/UI/ContextMenu/contextMenuAction";
import { releaseRemovedMedia } from "./gui/mediaRelease";

let bgmElement:HTMLAudioElement|null = null;
let domObserver: MutationObserver | null = null;

const OBSERVED_HL_ATTR = 'data-risu-observed-hl'
const OBSERVED_CTRL_ATTR = 'data-risu-observed-ctrl'

function nodeObserve(node:HTMLElement){
    const hlLang = node.getAttribute('x-hl-lang');
    const ctrlName = node.getAttribute('risu-ctrl');

    if(hlLang && node.getAttribute(OBSERVED_HL_ATTR) !== '1'){
        node.setAttribute(OBSERVED_HL_ATTR, '1')
        // Code block: copy / download, in the app's popup menu (0.7.5).
        // Selected text inside the block keeps the browser menu.
        node.addEventListener('contextmenu', (e)=>{
            if (e.defaultPrevented) return
            if (pointInSelection(getSelection(), { x: e.clientX, y: e.clientY })) return
            // Touch (0.9.2): the browser's own long press on the code's text
            // stays text selection, as in the rest of the message body; a long
            // press on the block's blank space comes from touchHold.ts.
            if (!isTouchHoldEvent(e) && contextMenuPointerType(e) === 'touch' && touchEventsSeen()) return
            e.preventDefault()
            const t = language.contextMenu
            openMenu({ x: e.clientX, y: e.clientY }, [
                { id: 'code-copy', label: t.copyCode, icon: CopyIcon, onSelect: () => navigator.clipboard.writeText(node.textContent ?? '') },
                { id: 'code-download', label: t.downloadCode, icon: DownloadIcon, onSelect: () => {
                    const a = document.createElement('a')
                    a.href = URL.createObjectURL(new Blob([node.textContent ?? ''], {type: 'text/plain'}))
                    a.download = 'code.' + hlLang
                    const url = a.href
                    try { a.click() } finally { setTimeout(() => URL.revokeObjectURL(url), 60000) }
                } },
            ], { label: hlLang, anchorEl: node })
        })
    }

    if(ctrlName && node.getAttribute(OBSERVED_CTRL_ATTR) !== '1'){
        node.setAttribute(OBSERVED_CTRL_ATTR, '1')
        const split = ctrlName.split('___');

        switch(split[0]){
            case 'bgm':{
                const volume = split[1] === 'auto' ? 0.5 : parseFloat(split[1]);
                if(!bgmElement){
                    bgmElement = new Audio(split[2]);
                    bgmElement.volume = volume
                    bgmElement.addEventListener('ended', ()=>{
                        bgmElement.remove();
                        bgmElement = null;
                    })
                    bgmElement.play();
                }
                break
            }
        }
    }
}

function observeNodeTree(node: Node) {
    if(!(node instanceof Element) || !node.isConnected){
        return
    }

    if(node instanceof HTMLElement){
        nodeObserve(node)
    }

    if (!node.firstElementChild) return
    node.querySelectorAll<HTMLElement>('[x-hl-lang], [risu-ctrl]').forEach((element) => {
        nodeObserve(element)
    })
}

export async function startObserveDom(){
    if(domObserver){
        return
    }

    // For parsed HTML blocks, scan once and then watch future subtree insertions.
    document.querySelectorAll<HTMLElement>('[x-hl-lang], [risu-ctrl]').forEach((node) => {
        nodeObserve(node)
    })

    const target = document.body ?? document.documentElement
    if(!target){
        return
    }

    domObserver = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            if(mutation.type === 'attributes'){
                if(mutation.target instanceof HTMLElement && mutation.target.isConnected){
                    nodeObserve(mutation.target)
                }
                return
            }
            mutation.addedNodes.forEach((node) => {
                observeNodeTree(node)
            })
            // A removed <audio>/<video> keeps its download (and a server connection) otherwise.
            mutation.removedNodes.forEach((node) => {
                releaseRemovedMedia(node)
            })
        })
    })
    domObserver.observe(target, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['x-hl-lang', 'risu-ctrl'],
    })
}


let claudeObserverRunning = false;
let claudeObserverTimer: ReturnType<typeof setInterval> | null = null;
let lastClaudeObserverLoad = 0;
let lastClaudeRequestTimes = 0;
let lastClaudeObserverPayload:any = null;
let lastClaudeObserverHeaders:any = null;
let lastClaudeObserverURL:any = null;

function stopClaudeObserver(){
    if(claudeObserverTimer){
        clearInterval(claudeObserverTimer)
        claudeObserverTimer = null
    }
    claudeObserverRunning = false
}

export function registerClaudeObserver(arg:{
    url:string,
    body:any,
    headers:any,
}) {
    lastClaudeRequestTimes = 0;
    lastClaudeObserverLoad = Date.now();
    lastClaudeObserverPayload = safeStructuredClone(arg.body)
    lastClaudeObserverHeaders = arg.headers;
    lastClaudeObserverURL = arg.url;
    lastClaudeObserverPayload.max_tokens = 10;
    claudeObserver()
}

function claudeObserver(){
    if(claudeObserverRunning){
        return
    }
    claudeObserverRunning = true;

    const fetchIt = async (tries = 0)=>{
        const res = await globalFetch(lastClaudeObserverURL, {
            body: lastClaudeObserverPayload,
            headers: lastClaudeObserverHeaders,
            method: "POST"
        })
        if(res.status >= 400){
            if(tries < 3){
                return fetchIt(tries + 1)
            }
        }
    }

    const func = ()=>{
        //request every 4 minutes and 30 seconds
        if(lastClaudeObserverLoad > Date.now() - 1000 * 60 * 4.5){
            return
        }

        if(lastClaudeRequestTimes > 4){
            stopClaudeObserver()
            return
        }
        void fetchIt()
        lastClaudeObserverLoad = Date.now();
        lastClaudeRequestTimes += 1;

        if(lastClaudeRequestTimes > 4){
            stopClaudeObserver()
        }
    }

    claudeObserverTimer = setInterval(func, 20000)
}