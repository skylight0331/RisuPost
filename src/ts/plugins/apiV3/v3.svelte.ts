import { allowedDbKeys, customProviderStore, getV2PluginAPIs, handlePluginInstallViaPlugin, pluginV2, type EditFunction, type PluginV2ProviderArgument, type PluginV2ProviderOptions, type PluginV2ProviderResult, type RisuPlugin } from "../plugins.svelte";
import { SandboxHost } from "./factory";
import { SandboxLifetime } from "./sandboxLifetime";
import { recordPluginLoadEnd, recordPluginLoadStart, recordPluginUnload } from "../profiler.svelte";
import { yieldTask } from "../../gui/yieldTask";
import { getDatabase } from "src/ts/storage/database.svelte";
import { resolveClassicModelId } from "src/ts/process/request/modelPresetBinding";
import { applyPluginCharacterWrite, applyPluginChatWrite, fillPluginCharacterChats, fillPluginDatabaseChats, loadPluginChat } from "../pluginChatAccess.svelte";
import { tapProviderResponse } from "../../notifications/generationTracker.svelte";
import { guardSseResponse } from "../../network/sseDoneGuard";
import { createPluginCallScopes } from 'src/ts/network/attemptStatus';
import { noteFetchStatus, wireProviderCall } from './providerCallWiring';
import { createProviderFetchTracker } from "./providerFetchTracker";
import { sanitizeFetchLogUrl } from "./fetchLogUrl";
import { safeSubscriber } from 'src/ts/safeSubscriber'
import { SafeLocalPluginStorage, tagWhitelist } from "../pluginSafeClass";
import { recordOwner, removeOwner, clearOwners } from "../pluginStorageMeta";
import * as pluginStorageStore from "../pluginStorageStore";
import DOMPurify from 'dompurify';
import { additionalChatMenu, additionalFloatingActionButtons, additionalHamburgerMenu, additionalSettingsMenu, alertStore as alertStateStore, bodyIntercepterStore, chatPanelStore, DBState, selectedCharID, type MenuDef } from "src/ts/stores.svelte";
import { v4 } from "uuid";
import { sleep } from "src/ts/util";
import { alertConfirm, alertError, alertNormal, alertNormalWait, notifyInfo } from "src/ts/alert";
import { language } from "src/lang";
import { checkCharOrder, forageStorage, flushSaves, getFetchLogs } from "src/ts/globalApi.svelte";
import { downloadFile } from "src/ts/storage/fileIO";
import { changeColorScheme, updateColorScheme, updateTextThemeAndCSS, type ColorScheme } from "src/ts/gui/colorscheme";
import { get } from "svelte/store";
import { registerMCPModule, unregisterMCPModule } from "src/ts/process/mcp/pluginmcp";
import { getInlayAssetForPlugin, postInlayAsset } from "src/ts/process/files/inlays";
import { standaloneWeb } from "src/ts/web/standalone";
import { getLLMCache, searchLLMCache } from "src/ts/translator/translator";
import { risuChatParser, type CbsConditions } from "src/ts/parser/parser.svelte";
import { hasher } from "src/ts/hasher";
import { LLMFlags, LLMFormat, LLMProvider, LLMTokenizer, type LLMModel } from "src/ts/model/types";
import { readPersistentJson, removePersistentKey, writePersistentJson } from "src/ts/storage/persistentKv";
import { createPluginPermissionGate, createPluginScriptHashGetter, normalizePluginPermission, type PluginPermission, type PluginPermissionAnswer, type PluginPermissionPrompt, type PluginPermissionState } from "./pluginPermissionCache";
import { assertDbFieldFilter, dropFieldFilteredKeys, FIELD_FILTERED_KEYS_TAG, patchReadsDatabase, projectDbValue, type DbFieldFilter } from "./databaseFieldAccess";
import { patchPluginDatabase, patchTargets } from "./pluginDatabasePatch";
import { createPluginWriter } from "./pluginWrites.svelte";
import { createEmbeddingApis } from "./pluginEmbedding";
import { HypaProcesser } from "src/ts/process/memory/hypamemory";
import { mount, unmount } from "svelte";
import { fullscreenPluginFrames, hideFullscreenPluginFrame, isFullscreenPluginFrameShown, noteFullscreenPluginFrameShown, setForceHideRecovery, setPermissionPromptDismiss } from "./pluginOverlays";
import { createRestartScheduler } from "./restartAfterBack";
import { chatGenKey, endGeneration, generationStates, isChatGenerating, registerAbort } from "src/ts/process/generationState";
import { sendChat as processSendChat, snapshotPromptToggles } from "src/ts/process/index.svelte";
import { pluginCharIndex, pluginChatIndexOf, pluginWriteCharIndex, withCharacterScope } from "src/ts/process/generationPin";
import { processScriptFull, type ScriptMode } from "src/ts/process/scripts";
import { getModelInfo, LLMModels } from "src/ts/model/modellist";
import { missingRegisteredModel, pluginModelList } from './pluginModels';
import type { ModelModeExtended } from "src/ts/process/request/shared";
import { requestChatDataMain } from "src/ts/process/request/request";
import type { OpenAIChat } from "src/ts/process/index.svelte";
import { getModuleLorebooks } from "src/ts/process/modules";
import { hydratePluginCharacterSnapshot, hydratePluginDatabaseSnapshot, restorePluginCharacterManifest } from "../pluginCharacterSnapshot";
import { PLUGIN_CUSTOM_STORAGE_KEY, wantsFullPluginStorage } from "../pluginDbProxy";
import {
    registerTTSPreprocessor,
    unregisterTTSPreprocessor,
    registerTTSPostprocessor,
    unregisterTTSPostprocessor,
    type BeforeTTSContext,
    type BeforeTTSResult,
    type AfterTTSContext,
    type AfterTTSResult,
    type TTSHookFn,
} from "src/ts/process/ttsHooks";
import isEqual from "lodash/isEqual";

/*
    V3 API for RisuAI Plugins

    Before adding new APIs here, please check the limitations

    - APIs must be a functions
        - If you want nested objects, first add as a plain function, `_getPluginStorage` for example
            And add it too _getAliases function ({'pluginStorage':{'getItem': '_getPluginStorage', ... }})
            This will make pluginStorage.getItem() work in plugins
        - If you need constants, use _getPropertiesForInitialization to set them up
            For example apiVersion and apiVersionCompatibleWith are set this way,
            Accessable in plugins as risuai.apiVersion
    - APIs must return, or accept as parameters, only the following types:
        - Serializable data (string, number, boolean, null, array, object)
        - Class instances marked with __classType = 'REMOTE_REQUIRED'
        - Callback functions (only as parameters)
        - Note that Class or Callbacks inside arrays or objects are not supported
*/

const pluginChannel = new Map<string, Function>();
type TrackedEventListener = {
    pluginName: string
    eventTarget: EventTarget
    type: string
    listener: EventListenerOrEventListenerObject
    options: AddEventListenerOptions
};
const pluginEventListeners: TrackedEventListener[] = [];

class SafeElement {
    #element: HTMLElement;
    #eventTarget: EventTarget;  // Differs from #element for SafeDocument
    protected readonly pluginName: string;
    __classType = 'REMOTE_REQUIRED' as const;

    constructor(element: HTMLElement, pluginName: string = '', eventTarget?: EventTarget) {
        if(element.getAttribute('freezed')){
            throw new Error("This element cannot be accessed by SafeELement")
        }
        this.#element = element;
        this.#eventTarget = eventTarget ?? element;
        this.pluginName = pluginName;
    }

    public appendChild(child: SafeElement) {
        this.#element.appendChild(child.#element);
    }

    public removeChild(child: SafeElement) {
        this.#element.removeChild(child.#element);
    }

    public replaceChild(newChild: SafeElement, oldChild: SafeElement) {
        this.#element.replaceChild(newChild.#element, oldChild.#element);
    }

    public replaceWith(newElement: SafeElement) {
        this.#element.replaceWith(newElement.#element);
    }

    public cloneNode(deep: boolean = false): SafeElement {
        const cloned = this.#element.cloneNode(deep);
        return new SafeElement(cloned as HTMLElement, this.pluginName);
    }

    public prepend(child: SafeElement) {
        this.#element.prepend(child.#element);
    }

    public remove() {
        this.#element.remove();
    }

    public innerText(): string {
        return this.#element.innerText;
    }

    public textContent(): string | null {
        return this.#element.textContent;
    }

    public setTextContent(value: string) {
        this.#element.textContent = value;
    }

    public setInnerText(value: string) {
        this.#element.innerText = value;
    }


    public setAttribute(name: string, value: string) {
        if(!name.startsWith('x-')){
            throw new Error("Can only set attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.");
        }
        this.#element.setAttribute(name, value);
    }
    public getAttribute(name: string): string | null {
        if(!name.startsWith('x-')){
            throw new Error("Can only get attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.");
        }
        return this.#element.getAttribute(name);
    }
    public setStyle(property: string, value: string) {
        (this.#element.style as any)[property] = value;
    }
    public getStyle(property: string): string {
        return (this.#element.style as any)[property];
    }
    public getStyleAttribute(): string {
        return this.#element.getAttribute('style') || '';
    }
    public setStyleAttribute(value: string) {
        this.#element.setAttribute('style', value);
    }
    public addClass(className: string) {
        // 
        this.#element.classList.add(className);
    }
    public removeClass(className: string) {
        // 
        this.#element.classList.remove(className);
    }
    public setClassName(className: string){
        this.#element.className = className
    }
    public getClassName(){
        return this.#element.className
    }
    public hasClass(className: string): boolean {
        //We don't need to check the className here since we're just checking
        return this.#element.classList.contains(className);
    }
    public focus() {
        this.#element.focus();
    }
    public getChildren(): SafeClassArray<SafeElement> {
        const children: SafeElement[] = [];
        this.#element.childNodes.forEach(node => {
            if(node instanceof HTMLElement) {
                children.push(new SafeElement(node, this.pluginName));
            }
        });
        return new SafeClassArray<SafeElement>(children);
    }
    public getParent(): SafeElement | null {
        if(this.#element.parentElement) {
            return new SafeElement(this.#element.parentElement, this.pluginName);
        }
        return null;
    }
    public getInnerHTML(): string {
        return this.#element.innerHTML;
    }
    public getOuterHTML(): string {
        return this.#element.outerHTML;
    }
    public clientHeight(): number {
        return this.#element.clientHeight;
    }
    public clientWidth(): number {
        return this.#element.clientWidth;
    }
    public clientTop(): number {
        return this.#element.clientTop;
    }
    public clientLeft(): number {
        return this.#element.clientLeft;
    }
    public nodeName(): string {
        return this.#element.nodeName;
    }
    public nodeType(): number {
        return this.#element.nodeType;
    }
    public querySelectorAll(selector: string): SafeClassArray<SafeElement> {
        const nodeList = this.#element.querySelectorAll(selector);
        const elements: SafeElement[] = [];
        nodeList.forEach(node => {
            if(node instanceof HTMLElement) {
                elements.push(new SafeElement(node, this.pluginName));
            }
        });
        return new SafeClassArray<SafeElement>(elements);
    }
    public querySelector(selector: string): SafeElement | null {
        const element = this.#element.querySelector(selector);
        if(element instanceof HTMLElement) {
            return new SafeElement(element, this.pluginName);
        }
        return null;
    }
    public getElementById(id: string): SafeElement | null {
        const element = this.querySelector('#' + id);
        return element;
    }
    public getElementsByClassName(className: string): SafeClassArray<SafeElement> {
        return this.querySelectorAll('.' + className);
    }
    public getClientRects(): DOMRectList {
        return this.#element.getClientRects();
    }
    public getBoundingClientRect(): DOMRect {
        return this.#element.getBoundingClientRect();
    }
    public setInnerHTML(value: string) {
        const san = DOMPurify.sanitize(value);
        this.#element.innerHTML = san;
    }
    public setOuterHTML(value: string) {
        const san = DOMPurify.sanitize(value);
        this.#element.outerHTML = san;
    }
    public scrollIntoView(options?: boolean | ScrollIntoViewOptions) {
        this.#element.scrollIntoView(options);
    }
    #eventIdMap = new Map<string, TrackedEventListener>()

    public async addEventListener(type:string, listener: (event: any) => void, options?: boolean | AddEventListenerOptions):Promise<string> {
        let realOptions: AddEventListenerOptions = typeof options === 'boolean' ? { capture: options } : options || {};
        // The plugin gets a trimmed copy and cannot cancel the event: a
        // passive wheel listener never holds up scrolling.
        if(type === 'wheel'){
            realOptions = { ...realOptions, passive: true };
        }

        //allowed with unlimited
        const allowedDocumentEventListeners = [
            'click',
            'dblclick',
            'contextmenu',
            'mousedown',
            'mouseup',
            'mousemove',
            'mouseover',
            'mouseleave',
            'pointercancel',
            'pointerdown',
            'pointerenter',
            'pointerleave',
            'pointermove',
            'pointerout',
            'pointerover',
            'pointerup',
            'scroll',
            'scrollend',
            // RisuPost addition. A WheelEvent is a MouseEvent, so trimEvent
            // hands over the same mouse fields only (no deltas).
            'wheel'
        ]

        //allowed, but it has fingerprinting issues,
        //so it will be delayed random ms.
        const allowedDelayedEventListeners = [
            'keydown',
            'keyup',
            'keypress'
        ]

        const id = v4()

        const trimEvent = (event: MouseEvent | KeyboardEvent | Event) => {
            if(event instanceof MouseEvent){
                return {
                    type: event.type,
                    clientX: event.clientX,
                    clientY: event.clientY,
                    button: event.button,
                    buttons: event.buttons,
                    altKey: event.altKey,
                    ctrlKey: event.ctrlKey,
                    shiftKey: event.shiftKey,
                    metaKey: event.metaKey,
                }
            }
            else if(event instanceof KeyboardEvent){
                return {
                    type: event.type,
                    key: event.key,
                    code: event.code,
                    repeat: event.repeat,
                    altKey: event.altKey,
                    ctrlKey: event.ctrlKey,
                    shiftKey: event.shiftKey,
                    metaKey: event.metaKey,
                }
            }
            else{
                return {
                    type: event.type
                }
            }

        }

        if(allowedDocumentEventListeners.includes(type)){
            const modifiedListener = (event: any) => {
                listener(trimEvent(event))
            }
            const tracked: TrackedEventListener = {
                pluginName: this.pluginName,
                eventTarget: this.#eventTarget,
                type,
                listener: modifiedListener as EventListenerOrEventListenerObject,
                options: realOptions,
            };
            this.#eventIdMap.set(id, tracked);
            pluginEventListeners.push(tracked);
            tracked.eventTarget.addEventListener(tracked.type, tracked.listener, tracked.options);
            return id;
        }
        else if(allowedDelayedEventListeners.includes(type)){
            const modifiedListener = (event: any) => {
                let delay = 0;
                try {
                    delay = (crypto.getRandomValues(new Uint32Array(1))[0] / 100) % 100; //0-99 ms              
                } catch (error) {}
                setTimeout(() => {
                    listener(trimEvent(event));
                }, delay);
            }
            const tracked: TrackedEventListener = {
                pluginName: this.pluginName,
                eventTarget: this.#eventTarget,
                type,
                listener: modifiedListener as EventListenerOrEventListenerObject,
                options: realOptions,
            };
            this.#eventIdMap.set(id, tracked);
            pluginEventListeners.push(tracked);
            tracked.eventTarget.addEventListener(tracked.type, tracked.listener, tracked.options);
            return id;
        }
        else{
            throw new Error(`Event listener of type '${type}' is not allowed for security reasons.`);
        }        
    }

    public removeEventListener(type:string, id:string, options?: boolean | EventListenerOptions) {
        // type/options are unused, but are kept in the signature for API compatibility
        // DOM removal silently no-ops if type/capture don't exactly match the registration, so the stored record is replayed instead
        const tracked = this.#eventIdMap.get(id);
        if(tracked){
            tracked.eventTarget.removeEventListener(tracked.type, tracked.listener, tracked.options);
            const idx = pluginEventListeners.indexOf(tracked);
            if(idx !== -1) pluginEventListeners.splice(idx, 1);
            this.#eventIdMap.delete(id);
        }
    }

    public matches (selector: string): boolean {
        return this.#element.matches(selector);
    }
}

class SafeDocument extends SafeElement {
    __classType = 'REMOTE_REQUIRED' as const;
    constructor(document: Document, pluginName: string = '') {
        // document-level events (including viewport scroll) are bound to the Document
        super(document.documentElement, pluginName, document);
    }
    createElement(tagName: string): SafeElement {
        if(!tagWhitelist.includes(tagName.toLowerCase())) {
            console.warn(`Creation of <${tagName}> elements is restricted. Creating a <div> instead.`);
            tagName = 'div';
        }
        if(tagName.toLowerCase() === 'a'){
            console.warn(`<a> can be created but href attribute cannot be set directly for security reasons. Use .createAnchorElement(href: string) to create safe anchor elements.`);
        }
        const element = document.createElement(tagName);
        return new SafeElement(element, this.pluginName);
    }
    createAnchorElement(href: string): SafeElement {
        const anchor = document.createElement('a');
        try {
            const url = new URL(href);
            if(url.protocol !== 'http:' && url.protocol !== 'https:'){
                throw new Error("Invalid protocol");
            }
            anchor.setAttribute('href', url.toString());
        } catch (error) {
            console.warn(`Invalid URL provided for anchor element: ${href}. Setting href to '#' instead.`);
            anchor.setAttribute('href', '#');
        }
        return new SafeElement(anchor, this.pluginName);
    }
}

type SafeMutationRecordObject = {
    type: string;
    target: SafeElement;
    addedNodes: SafeElement[];
    removedNodes: SafeElement[];
}

class SafeClassArray<T> {
    #items: T[];
    __classType = 'REMOTE_REQUIRED' as const;
    constructor(items: T[] = []) {
        this.#items = items;
    }
    at(index: number): T {
        return this.#items.at(index);
    }
    length(): number {
        return this.#items.length;
    }
    push(item: T) {
        this.#items.push(item);
    }
}

class SafeMutationRecord{
    __classType = 'REMOTE_REQUIRED' as const;
    #type: string;
    #target: SafeElement;
    #addedNodes: SafeClassArray<SafeElement>;
    #removedNodes: SafeClassArray<SafeElement>;
    constructor(type: string, target: SafeElement, addedNodes: SafeElement[], removedNodes: SafeElement[]) {
        this.#type = type;
        this.#target = target;
        this.#addedNodes = new SafeClassArray<SafeElement>(addedNodes);
        this.#removedNodes = new SafeClassArray<SafeElement>(removedNodes);
    }
    getType(): string {
        return this.#type;
    }
    getTarget(): SafeElement {
        return this.#target;
    }
    getAddedNodes(): SafeClassArray<SafeElement> {
        return this.#addedNodes;
    }
    getRemovedNodes(): SafeClassArray<SafeElement> {
        return this.#removedNodes;
    }
}

type SafeMutationCallback = (mutations: SafeClassArray<SafeMutationRecord>) => void;

class SafeMutationObserver {
    #observer: MutationObserver;
    __classType = 'REMOTE_REQUIRED' as const;
    constructor(callback: SafeMutationCallback, pluginName: string = '') {
        this.#observer = new MutationObserver((mutations) => {
            const safeMutations: SafeMutationRecordObject[] = mutations.flatMap(mutation => {
                const target = mutation.target.nodeType === Node.ELEMENT_NODE
                    ? mutation.target
                    : mutation.target.parentElement;
                if(!target){
                    return [];
                }

                const elementMapHelper = (nodeList: NodeList): SafeElement[] => {
                    const elements: SafeElement[] = [];
                    nodeList.forEach(node => {
                        if(node instanceof HTMLElement) {
                            elements.push(new SafeElement(node, pluginName));
                        }
                    })
                    return elements;
                }

                return [{
                    type: mutation.type,
                    target: new SafeElement(target as HTMLElement, pluginName),
                    addedNodes: elementMapHelper(mutation.addedNodes),
                    removedNodes: elementMapHelper(mutation.removedNodes)

                }]
            })

            const safeClassed = new SafeClassArray<SafeMutationRecord>([]);
            for(const record of safeMutations){
                safeClassed.push(new SafeMutationRecord(
                    record.type,
                    record.target,
                    record.addedNodes,
                    record.removedNodes,
                ));
            }
            callback(safeClassed);
        });
    }

    observe(element:SafeElement, options: MutationObserverInit) {
        const identifier = v4();
        element.setAttribute('x-identifier', identifier);
        const rawElement = document.querySelector(`[x-identifier="${identifier}"]`) as HTMLElement;
        if(rawElement){
            this.#observer.observe(rawElement, options);
            element.setAttribute('x-identifier', '');
        }
    }

    disconnect() {
        this.#observer.disconnect();
    }

}

const makeMenuUnloadCallback = (menuId:string, menuStore: MenuDef[]) =>{
    return () => {
        const index = menuStore.findIndex(item => item.id === menuId);
        if(index !== -1){
            menuStore.splice(index, 1);
        }
    }
}

const removeChatPanel = (id: string) => {
    const index = chatPanelStore.findIndex(item => item.id === id);
    if(index !== -1){
        chatPanelStore.splice(index, 1);
    }
}

const removePluginChatPanels = (pluginName: string) => {
    for(let i = chatPanelStore.length - 1; i >= 0; i--){
        if(chatPanelStore[i].pluginName === pluginName){
            chatPanelStore.splice(i, 1);
        }
    }
}

const unloading = new Map<string, Promise<void>>()

function unloadV3Plugin(pluginName: string) {
    const pending = unloading.get(pluginName)
    if (pending) return pending
    const index = v3PluginInstances.findIndex(p => p.name === pluginName)
    if (index === -1) return Promise.resolve()
    const [instance] = v3PluginInstances.splice(index, 1)
    const task = disposeV3Plugin(instance).finally(() => unloading.delete(pluginName))
    unloading.set(pluginName, task)
    return task
}

async function disposeV3Plugin(instance: V3PluginInstance) {
    const pluginName = instance.name
    const callbacks = instance.lifetime.close()
    if (callbacks.length) {
        const promises: Promise<unknown>[] = []
        for(const callback of callbacks){
            try {
                const result = callback();
                if(result instanceof Promise){
                    promises.push(result);
                }
            } catch (error) {
                console.error(`Error in unload callback for plugin ${pluginName}:`, error);
            }
        }

        if(promises.length > 0){
            await Promise.any([
                Promise.allSettled(promises),
                sleep(1000) //timeout after 1 second
            ])
        }
    }
    for(let i = pluginEventListeners.length - 1; i >= 0; i--){
        const entry = pluginEventListeners[i];
        if(entry.pluginName !== pluginName) continue;
        entry.eventTarget.removeEventListener(entry.type, entry.listener, entry.options);
        pluginEventListeners.splice(i, 1);
    }
    try {
        instance?.host?.terminate();        
    } catch (error) {
        console.error(`Error terminating plugin ${pluginName}:`, error);
    }
    recordPluginUnload(pluginName);
}

const pluginPermissionStateKey = 'cache/plugin-permissions/state.json';

// Shows the batched permission dialog (one at a time; the gate serializes).
let permissionPromptOpen = false
const waitForAppAlertToClose = (signal: AbortSignal) => new Promise<void>((resolve) => {
    let finished = false
    let unsubscribe: (() => void) | undefined
    const finish = () => {
        if (finished) return
        finished = true
        unsubscribe?.()
        signal.removeEventListener('abort', finish)
        resolve()
    }
    signal.addEventListener('abort', finish)
    unsubscribe = alertStateStore.subscribe(safeSubscriber('plugin-permission-wait-alert', (alert) => { if (alert.type === 'none') finish() }))
    if (finished) unsubscribe()
})
const showPluginPermissionPrompt = async (prompt: PluginPermissionPrompt): Promise<PluginPermissionAnswer> => {
    const { default: PluginPermissionDialog } = await import('src/lib/Others/PluginPermissionDialog.svelte')
    const { default: GuardedRoot } = await import('src/lib/UI/RenderGuard/GuardedRoot.svelte')
    // Let an open app alert (e.g. the duplicate-plugin question of a multi-file
    // install) finish first; requests made meanwhile still join this dialog.
    await waitForAppAlertToClose(prompt.signal)
    if (prompt.signal.aborted) return null
    permissionPromptOpen = true
    refreshFullscreenFrameLayers()
    try {
        return await new Promise<PluginPermissionAnswer>((resolve) => {
            let done = false
            const finish = (answer: PluginPermissionAnswer) => {
                if (done) return
                done = true
                setPermissionPromptDismiss(null)
                resolve(answer)
                // Leave time for the close animation.
                setTimeout(() => { void unmount(instance) }, 300)
            }
            // A root of its own: inside a render boundary (RenderGuard), so an
            // error drawing the dialog does not freeze the rest of the app.
            // If it cannot be drawn, the request gets no answer (as when the
            // dialog is closed) and the notice stays until dismissed.
            const instance = mount(GuardedRoot, {
                target: document.body,
                props: {
                    component: PluginPermissionDialog,
                    props: { prompt, onDone: finish },
                    where: 'plugin-permission',
                    onfail: () => {
                        if (done) return
                        done = true
                        setPermissionPromptDismiss(null)
                        resolve(null)
                    },
                    ondismiss: () => { void unmount(instance) },
                },
            })
            // The back key dismisses it like its close button (no answer).
            setPermissionPromptDismiss(() => finish(null))
        })
    } finally {
        setPermissionPromptDismiss(null)
        permissionPromptOpen = false
        refreshFullscreenFrameLayers()
    }
}

const pluginPermissionGate = createPluginPermissionGate({
    read: () => readPersistentJson<PluginPermissionState>(pluginPermissionStateKey),
    write: (state) => writePersistentJson(pluginPermissionStateKey, state),
    remove: () => removePersistentKey(pluginPermissionStateKey),
    prompt: showPluginPermissionPrompt,
    // Denials are remembered, so tell the user how to undo a misclick.
    // Awaited by the gate so the next permission dialog doesn't overwrite it.
    onDenied: (pluginNames) => alertNormalWait(language.pluginPermissionDenyGuide.replace("{}", pluginNames.join('", "'))),
});

// Leaving the page denies every waiting request, so no plugin waits forever.
if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => pluginPermissionGate.cancelAll())
}

// A fullscreen plugin frame sits above the whole app (z-index 1000), which
// also covered the app's own alerts — among them the permission prompt the
// plugin itself is waiting on, so it could hang forever. While an alert is
// open the frame drops below the alert layer (z-50).
// (The set lives in pluginOverlays.ts: the Android back key reads it too.)
let appAlertOpen = false
let alertLayerWatched = false

function applyFullscreenFrameLayer(iframe: HTMLIFrameElement) {
    iframe.style.zIndex = (appAlertOpen || permissionPromptOpen) ? "40" : "1000"
}

function refreshFullscreenFrameLayers() {
    for (const frame of fullscreenPluginFrames) applyFullscreenFrameLayer(frame)
}

function watchAlertLayer() {
    if (alertLayerWatched) return
    alertLayerWatched = true
    alertStateStore.subscribe(safeSubscriber('plugin-alert-layer', (alert) => {
        appAlertOpen = alert.type !== 'none'
        for (const frame of fullscreenPluginFrames) applyFullscreenFrameLayer(frame)
    }))
}

export async function resetAllPluginPermissions() {
    await pluginPermissionGate.resetAll()
}

export async function resetPluginPermission(pluginName: string) {
    // Decisions are keyed by code: this clears those of the installed script.
    const plugin = DBState.db.plugins?.find(p => p.name === pluginName)
    if (plugin?.script) {
        await pluginPermissionGate.resetScript(await hasher(new TextEncoder().encode(plugin.script)))
    }
}

type PluginV3ProviderOptions = PluginV2ProviderOptions & {
    model?: LLMModel
}

// Moved to ../pluginRegistry.ts (0.9.0 R5); re-exported, same array.
export { customV3ProviderMetaStore } from '../pluginRegistry';
import { customV3ProviderMetaStore } from '../pluginRegistry';

const urlBlacklist = [
    'risuai.xyz',
    'risuai.net',
    'sionyw.com',
]

const authorizationHeaders = [
    'x-api-key',
    'authorization',
    'proxy-authorization',
]

// Keep the descriptor until requested assets have been hydrated. Never load
// asset lists or chat bodies that a filtered read intentionally omitted.
function projectionForSnapshot(key: string, options?: DbFieldFilter): DbFieldFilter | undefined {
    if (!options || (key !== 'characters' && key !== 'modules')) return options
    const assets = key === 'characters' ? 'additionalAssets' : 'assets'
    const manifest = key === 'characters' ? 'additionalAssetManifest' : 'assetManifest'
    const include = options.include?.[key]
    const exclude = options.exclude?.[key]
    if (include?.includes(assets)) return { include: { [key]: [...include, manifest] } }
    if (exclude?.includes(assets)) return { exclude: { [key]: [...exclude, manifest] } }
    return options
}

const makeRisuaiAPIV3 = (iframe:HTMLIFrameElement, plugin:RisuPlugin, lifetime:SandboxLifetime) => {

    const oldApis = getV2PluginAPIs({
        name: plugin.name,
        serving: () => providerFetches.active() > 0,
        prepare: guardSseResponse,
    });
    let firstArgumentChange = true
    const getPluginScriptHash = createPluginScriptHashGetter(plugin.script, hasher)
    const getPermission = async (permissionDesc: PluginPermission, reconfirm: boolean|'periodically' = false, beforePrompt?: () => void) => {
        if (lifetime.closed) return false
        const hash = await getPluginScriptHash()
        if (lifetime.closed) return false
        const granted = await pluginPermissionGate.request(plugin.name, hash, permissionDesc, reconfirm, beforePrompt)
        return granted && !lifetime.closed
    }
    const writer = createPluginWriter(getPermission, () => !lifetime.closed,
        () => notifyInfo(language.pluginWriteTargetChanged.replace("{}", plugin.name)))
    const databaseTargets = (input: any) => {
        const db = DBState.db
        return Object.keys(input ?? {}).map(key => key !== PLUGIN_CUSTOM_STORAGE_KEY && allowedDbKeys.includes(key)
            ? db[key as keyof typeof db] : pluginStorageStore.storageWriteRevision())
    }
    const completeKeys = (input: any) => {
        const { db, dropped } = dropFieldFilteredKeys(input)
        for (const key of dropped) {
            console.warn(`[RisuPost: ${plugin.name}] Ignored a partial "${key}" write. Use patchDatabase to change individual fields.`)
        }
        return db
    }
    // Same character as oldApis.getChar/setChar, but with lazy assets filled
    // on read and the manifest kept on an assets-unchanged write (#80).
    // Unopened chats are filled from the server in the copy (pluginChatAccess).
    const getCharacterForPlugin = async () => {
        const char = DBState.db.characters?.[pluginCharIndex()]
        return await fillPluginCharacterChats(await hydratePluginCharacterSnapshot(char ? $state.snapshot(char) : char))
    }
    const characterTarget = (char: any) => DBState.db.characters?.[pluginWriteCharIndex(char?.chaId)]
    // Match getCharacterFromIndex/getChatFromIndex even for sparse arrays.
    const characterAt = (index: number) => {
        const characters = DBState.db.characters
        return characters[Object.keys(characters)[index]]
    }
    const setCharacterForPlugin = writer.setter(characterTarget, (char: any) => {
        oldApis.setChar(restorePluginCharacterManifest(char, characterTarget(char)))
    })
    const withPluginName = (options: any) => ({
        ...(options ?? {}),
        ...(options?.logCategory ? {} : { logCategory: 'other', logSource: 'plugin' }),
        logPlugin: plugin.name,
    })
    // Responses opened during this plugin's provider calls, cancelled if still
    // open a while after the last call ended (providerFetchTracker.ts).
    const providerFetches = createProviderFetchTracker()
    // 0.9.4: which provider call a fetch belongs to, so a 429 the plugin's
    // own request got is seen by the model request it served (model
    // rotation). Overlapping calls of this plugin are never guessed at.
    const providerCalls = createPluginCallScopes()
    let chatPanelUnloadRegistered = false;
    const registeredSettingUnloadIds = new Set<string>();
    const registeredButtonUnloadIds = new Set<string>();
    return {
        ...createEmbeddingApis(() => getPermission('embedding', 'periodically'), () => new HypaProcesser()),

        //Old APIs from v2.1
        risuFetch: (url, options) => {
            console.error(`[DEPRECATION WARNING] risuFetch is deprecated and will be removed in future versions. Please use nativeFetch instead.`)
            for(const blocked of urlBlacklist){
                if(url.toLowerCase().includes(blocked)){
                    throw new Error(`Requests to ${blocked} are blocked for security reasons.`);
                }
            }

            //scan headers
            const headers = options?.headers || {};
            for(const headerName in headers){
                if(authorizationHeaders.includes(headerName.toLowerCase())){
                    console.warn(`Request contains potentially sensitive header '${headerName}'. handling of such headers may be changed to only work with nativeFetch.`);
                }
            }
            return noteFetchStatus(providerCalls, () => oldApis.risuFetch(url, withPluginName(options)));
        },
        nativeFetch: (url, options) => {
            for(const blocked of urlBlacklist){
                if(url.toLowerCase().includes(blocked)){
                    throw new Error(`Requests to ${blocked} are blocked for security reasons.`);
                }
            }

            //scan headers
            const headers = options?.headers || {};
            for(const headerName in headers){
                if(authorizationHeaders.includes(headerName.toLowerCase())){
                    console.warn(`Request contains potentially sensitive header '${headerName}'. handling of such headers may be changed to use server-side approch with write-only api access in the future for better security.`);
                }
            }
            // A provider plugin that hands back the whole reply at the end
            // (no stream) still shows on the reply card that data arrives.
            // An event stream ends at [DONE] even if the upstream keeps the
            // connection open (sseDoneGuard.ts): a plugin that stops reading
            // there would otherwise hold a connection to the app's server.
            const duringProviderCall = providerFetches.active() > 0
            return noteFetchStatus(providerCalls, () => oldApis.nativeFetch(url, withPluginName(options)))
                .then(tapProviderResponse)
                .then((res) => providerFetches.track(res, duringProviderCall));
        },
        getChar: getCharacterForPlugin,
        setChar: setCharacterForPlugin,
        addProvider: (name: string, func: (arg: PluginV2ProviderArgument, abortSignal?: AbortSignal) => Promise<PluginV2ProviderResult>, options?: PluginV3ProviderOptions) => {
            if (lifetime.closed) return
            console.warn(`[WARN] addProvider is a powerful API that can potentially be unsafe if used incorrectly. addProvider's functionality might be limited or changed in future updates to ensure security. please use other APIs if possible.`);
            let provs = get(customProviderStore)
            provs.push(name)
            const provider = async (arg: PluginV2ProviderArgument, abortSignal?: AbortSignal) => {
               const conf = await getPermission('provider', 'periodically');
               if(!conf){
                   return { success: false, content: `Provider permission denied for plugin '${plugin.name}'` };
               }
               //mode is overridden to v3, due to vulnerabilities using mode.
               //Alternative to mode will be added in future
               arg.mode = 'v3'
               return wired(arg, abortSignal)
            }
            // The call and its fetches (providerCallWiring.ts).
            const wired = wireProviderCall(func, providerFetches, providerCalls)
            pluginV2.providers.set(name, provider)
            pluginV2.providerOptions.set(name, options ?? {})
            customProviderStore.set(provs)

            const modelData:LLMModel = {
                id: `pluginmodel:::${name}`,
                name: options?.model?.name ?? name,
                shortName: options?.model?.shortName ?? name,
                fullName: options?.model?.fullName ?? name,
                internalID: options?.model?.internalID ?? `pluginmodel:::${name}`,
                provider: LLMProvider.AsIs,
                format: LLMFormat.Plugin,
                flags: options?.model?.flags ?? [LLMFlags.hasFullSystemPrompt],
                parameters: options?.model?.parameters ?? ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty', 'repetition_penalty', 'min_p', 'top_a', 'top_k', 'thinking_tokens'],
                tokenizer:options?.model?.tokenizer ??  LLMTokenizer.Unknown
            }
            customV3ProviderMetaStore.push(modelData);
            lifetime.add(() => {
                // loadV2Plugin() clears the provider map before V3 plugins
                // unload, so the entry may already be gone; the name and model
                // entries this call added still have to come out.
                const current = pluginV2.providers.get(name);
                if(current === provider || current === undefined){
                    pluginV2.providers.delete(name);
                    pluginV2.providerOptions.delete(name);
                }

                const currentProviders = get(customProviderStore);
                const providerIndex = currentProviders.indexOf(name);
                if(providerIndex !== -1){
                    currentProviders.splice(providerIndex, 1);
                    customProviderStore.set(currentProviders);
                }

                const metaIndex = customV3ProviderMetaStore.indexOf(modelData);
                if(metaIndex !== -1){
                    customV3ProviderMetaStore.splice(metaIndex, 1);
                }
            });
        },
        addTTSPreprocessor: async (
            func: TTSHookFn<BeforeTTSContext, BeforeTTSResult>,
        ) => {
            registerTTSPreprocessor(func);
            lifetime.add(() => unregisterTTSPreprocessor(func));
        },
        addTTSPostprocessor: async (
            func: TTSHookFn<AfterTTSContext, AfterTTSResult>,
        ) => {
            registerTTSPostprocessor(func);
            lifetime.add(() => unregisterTTSPostprocessor(func));
        },
        addRisuScriptHandler: (name: ScriptMode, func: EditFunction) => {
            if (lifetime.closed) return
            oldApis.addRisuScriptHandler(name, func);
            lifetime.add(() => oldApis.removeRisuScriptHandler(name, func));
        },
        removeRisuScriptHandler: oldApis.removeRisuScriptHandler,
        addRisuReplacer: async (name:string,func:Function) => {
            //permission check for replacer
            const conf = await getPermission('replacer', 'periodically');
            if(!conf){
                return;
            }
            if (lifetime.closed) return
            oldApis.addRisuReplacer(name, func as any);
            lifetime.add(() => oldApis.removeRisuReplacer(name, func as any));
        },
        removeRisuReplacer: oldApis.removeRisuReplacer,
        addRisuChatListener: async (mode:'output', func:Function) => {
            //permission check, lets use same as replacer
            const conf = await getPermission('replacer', 'periodically');
            if(!conf){
                return;
            }
            if (lifetime.closed) return
            oldApis.addRisuChatListener(mode, func as any);
            lifetime.add(() => oldApis.removeRisuChatListener(mode, func as any));
        },
        removeRisuChatListener: oldApis.removeRisuChatListener,
        setDatabaseLite: writer.setter(databaseTargets, (newDb: any) => {
            newDb = completeKeys(newDb)
            if(newDb && Object.hasOwn(newDb, 'plugins')){
                if(import.meta.env.DEV && !isEqual(newDb.plugins, $state.snapshot(DBState.db.plugins))){
                    console.warn(`Plugin "${plugin.name}" attempted to modify the plugin list using setDatabaseLite. The change was ignored.`);
                }

                const safeDb = {...newDb};
                delete safeDb.plugins;
                return oldApis.setDatabaseLite(safeDb);
            }

            return oldApis.setDatabaseLite(newDb);
        }),
        setDatabase: writer.setter(databaseTargets, (newDb: any) => oldApis.setDatabase(completeKeys(newDb))),
        loadPlugins: oldApis.loadPlugins,
        readImage: oldApis.readImage,
        readInlay: async (id: string) => {
            const conf = await getPermission('inlay', 'periodically');
            if(!conf){
                return null;
            }
            return await getInlayAssetForPlugin(id);
        },
        createInlay: async (
            input: Uint8Array | ArrayBuffer | Blob | string | { name?: string; data: Uint8Array | ArrayBuffer | Blob | string; ext?: string },
            options?: { name?: string; ext?: string }
        ) => {
            const conf = await getPermission('inlay', 'periodically');
            if (!conf) {
                return null;
            }
            const isObj = input !== null
                && typeof input === 'object'
                && !(input instanceof Uint8Array)
                && !(input instanceof ArrayBuffer)
                && !ArrayBuffer.isView(input)
                && !(typeof Blob !== 'undefined' && input instanceof Blob)
                && 'data' in input;
            const rawData = isObj ? (input as { data: Uint8Array | ArrayBuffer | Blob | string }).data : input;
            const rawName = (isObj ? (input as { name?: string }).name : undefined) ?? options?.name;
            const rawExt = (isObj ? (input as { ext?: string }).ext : undefined) ?? options?.ext;

            let bytes: Uint8Array;
            let inferredExt: string | undefined;

            if (rawData instanceof Uint8Array) {
                bytes = rawData;
            } else if (rawData instanceof ArrayBuffer) {
                bytes = new Uint8Array(rawData);
            } else if (ArrayBuffer.isView(rawData)) {
                bytes = new Uint8Array(rawData.buffer, rawData.byteOffset, rawData.byteLength);
            } else if (typeof Blob !== 'undefined' && rawData instanceof Blob) {
                bytes = new Uint8Array(await rawData.arrayBuffer());
                if (rawData.type && rawData.type.includes('/')) {
                    inferredExt = rawData.type.split('/')[1]?.split(';')[0]?.toLowerCase();
                }
            } else if (typeof rawData === 'string') {
                const match = /^data:([^;,]+);base64,(.*)$/i.exec(rawData);
                const b64 = match ? match[2] : rawData;
                if (match?.[1]?.includes('/')) {
                    inferredExt = match[1].split('/')[1]?.toLowerCase();
                }
                const bin = atob(b64);
                bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) {
                    bytes[i] = bin.charCodeAt(i);
                }
            } else {
                throw new Error('createInlay: unsupported data type');
            }

            if (inferredExt === 'jpeg') inferredExt = 'jpg';
            const ext = (rawExt?.replace(/^\./, '') || inferredExt || 'png').toLowerCase();
            const name = rawName && rawName.includes('.') ? rawName : `${rawName || 'inlay'}.${ext}`;
            return await postInlayAsset({ name, data: bytes });
        },
        saveAsset: oldApis.saveAsset,
        //Same functionality, but new implementation
        getDatabase: async (includeOnly:string[]|'all' = 'all', options?: DbFieldFilter) => {
            assertDbFieldFilter(options, allowedDbKeys)
            const conf = await getPermission('db', 'periodically');
            if(!conf){
                return null;
            }
            const db = DBState.db
            const liteDB: Record<string, any> = {}
            const partial = new Set<string>()
            for(const key of allowedDbKeys){
                if(includeOnly !== 'all' && !includeOnly.includes(key)){
                    continue;
                }
                const projected = projectDbValue(key, (db as any)[key], projectionForSnapshot(key, options))
                if (projected.filtered) partial.add(key)
                liteDB[key] = $state.snapshot(projected.value)
            }
            // Lazy asset manifests are filled here for modules, persona-embedded
            // modules (#80 follow-up) and characters — a plugin reading the
            // database instead of getCharacter* must see the same shape.
            await hydratePluginDatabaseSnapshot(liteDB);
            // Unopened chats: filled within a read budget, the rest keep
            // `_placeholder: true` (pluginChatAccess).
            await fillPluginDatabaseChats(liteDB);
            // Plugin values live on the server, so the DB field is always {}.
            // Fill it with every stored value only when the user allowed it
            // for this plugin (see wantsFullPluginStorage); otherwise say once
            // why it is empty.
            if (PLUGIN_CUSTOM_STORAGE_KEY in liteDB) {
                if (wantsFullPluginStorage(plugin)) {
                    (liteDB as any)[PLUGIN_CUSTOM_STORAGE_KEY] = await pluginStorageStore.snapshotAll();
                } else if (!fullStorageHintShown.has(plugin.name)) {
                    fullStorageHintShown.add(plugin.name);
                    console.warn(`[RisuAI Plugin: ${plugin.name}] getDatabase() returns an empty pluginCustomStorage on PocketRisu. Read other plugins' values with pluginStorage.getItem(key), or allow full storage access for this plugin in Settings > Plugins. See docs/en/plugin-storage.md.`);
                }
            }
            if (options) {
                for (const key of Object.keys(liteDB)) {
                    const projected = projectDbValue(key, liteDB[key], options)
                    if (projected.filtered) partial.add(key)
                    liteDB[key] = projected.value
                }
            }
            if (partial.size) liteDB[FIELD_FILTERED_KEYS_TAG] = [...partial]
            return liteDB;
        },
        patchDatabase: (operations: unknown) => writer.run(
            () => patchTargets(DBState.db, operations, allowedDbKeys),
            check => patchPluginDatabase(() => DBState.db, operations, allowedDbKeys,
                key => recordOwner('save', key, plugin.name), check),
            false, patchReadsDatabase(operations),
        ),

        installPlugin: handlePluginInstallViaPlugin,

        // --- Color Scheme APIs ---
        changeColorScheme: (name: string) => {
            changeColorScheme(name)
        },
        setColorScheme: (scheme: ColorScheme) => {
            const requiredKeys = ['bgcolor','darkbg','borderc','selected','draculared','textcolor','textcolor2','darkBorderc','darkbutton','type'] as const
            for (const key of requiredKeys) {
                if (typeof (scheme as any)[key] !== 'string') {
                    throw new Error(`Invalid color scheme: missing or invalid '${key}'`)
                }
            }
            if (scheme.type !== 'light' && scheme.type !== 'dark') {
                throw new Error('Invalid color scheme type: must be "light" or "dark"')
            }
            const db = DBState.db
            db.colorSchemeName = 'custom'
            db.colorScheme = scheme
            updateColorScheme()
        },
        getColorScheme: () => {
            const db = DBState.db
            return {
                name: db.colorSchemeName,
                scheme: $state.snapshot(db.colorScheme)
            }
        },

        // --- Text Theme APIs ---
        changeTextTheme: (name: string) => {
            if (!['standard','highcontrast'].includes(name)) {
                throw new Error(`Invalid text theme: ${name}`)
            }
            const db = DBState.db
            db.textTheme = name
            updateTextThemeAndCSS()
        },
        setCustomTextTheme: (theme: {
            FontColorStandard: string,
            FontColorBold: string,
            FontColorItalic: string,
            FontColorItalicBold: string,
            FontColorQuote1: string,
            FontColorQuote2: string
        }) => {
            const requiredKeys = ['FontColorStandard','FontColorBold','FontColorItalic','FontColorItalicBold','FontColorQuote1','FontColorQuote2'] as const
            for (const key of requiredKeys) {
                if (typeof (theme as any)[key] !== 'string') {
                    throw new Error(`Invalid text theme: missing or invalid '${key}'`)
                }
            }
            const db = DBState.db
            db.textTheme = 'custom'
            db.customTextTheme = theme
            updateTextThemeAndCSS()
        },
        getTextTheme: () => {
            const db = DBState.db
            return {
                name: db.textTheme,
                customTheme: $state.snapshot(db.customTextTheme)
            }
        },

        //Deprecated APIs from v2.1
        //Use getArgument / setArgument instead if possible
        getArg: oldApis.getArg,
        setArg: oldApis.setArg,

        //New APIs for v3
        getArgument: async (key:string) => {
            const db = getDatabase()
            for (const p of db.plugins) {
                if (p.name === plugin.name) {
                    return p.realArg[key];
                }
            }
        },
        setArgument: async (key:string, value:string) => {
            const db = getDatabase();
            for (const p of db.plugins) {
                if (p.name === plugin.name && !Object.is(p.realArg[key], value)) {
                    p.realArg[key] = value;
                    // An iframe can start just after bootstrap has checked its
                    // arguments. Persist its first mutation before the plugin
                    // signals readiness or requests a reload. Earlier writes
                    // are covered by bootstrap, later ones use normal batching.
                    if (firstArgumentChange) {
                        firstArgumentChange = false
                        await flushSaves()
                    }
                }
            }
        },
        getCharacterFromIndex: async (index:number) => {
            const db = DBState.db
            const charIds = Object.keys(db.characters);
            const charId = charIds[index];
            if(charId){
                return await fillPluginCharacterChats(await hydratePluginCharacterSnapshot($state.snapshot(db.characters[charId])));
            }
            return null;
        },
        setCharacterToIndex: writer.setter(characterAt, (index:number, char:any) => {
            const db = DBState.db
            const charIds = Object.keys(db.characters);
            const charId = charIds[index];
            if(charId){
                // Merges chats (placeholders never replace content) and queues
                // the save even when this is not the selected character.
                applyPluginCharacterWrite(Number(charId), restorePluginCharacterManifest(char, db.characters[charId]))
            }
        }),
        getChatFromIndex: async (characterIndex:number, chatIndex:number) => {
            const db = DBState.db
            const charIds = Object.keys(db.characters);
            const charId = charIds[characterIndex];
            if(charId){
                const chats = db.characters[charId].chats;
                const slot = chats?.[chatIndex];
                if(slot){
                    // A chat not opened yet is only a placeholder here (no
                    // messages). Hand out the server's copy without loading
                    // it into the app, like exports do; a fetch error throws.
                    if(slot._placeholder){
                        if(!slot.id) return null;
                        return await loadPluginChat(db.characters[charId].chaId, chatIndex, $state.snapshot(slot));
                    }
                    return $state.snapshot(slot);
                }
            }
            return null;
        },
        parseRisuChat: async (text:string, options?:{
            messageIndex?: number
            role?: string
            processRegex?: boolean
            runVar?: boolean
            rmVar?: boolean
            tokenizeAccurate?: boolean
            cbsConditions?: CbsConditions
        }) => {
            const db = DBState.db
            const char = db.characters[pluginCharIndex()];
            if(!char){
                throw new Error('No character selected');
            }
            const chat = char.chats?.[pluginChatIndexOf(char)];
            if(!chat){
                throw new Error('No active chat found');
            }
            const chatID = options?.messageIndex ?? -1;
            if(!Number.isInteger(chatID) || chatID < -1 || chatID >= chat.message.length){
                throw new Error(`Invalid messageIndex: ${chatID}`);
            }
            const role = options?.role;
            const cbsConditions:CbsConditions = {
                ...(role ? { chatRole: role } : {}),
                ...(options?.cbsConditions ?? {}),
            };
            const parsed = risuChatParser(text ?? '', {
                chara: char,
                chatID,
                role,
                runVar: options?.runVar,
                rmVar: options?.rmVar,
                tokenizeAccurate: options?.tokenizeAccurate,
                cbsConditions,
            });

            if(!options?.processRegex){
                return parsed;
            }

            return (await processScriptFull(char, parsed, 'editprocess', chatID, cbsConditions)).data;
        },
        setChatToIndex: writer.setter((characterIndex: number, chatIndex: number) => {
            const character = characterAt(characterIndex)
            return [character?.chaId, character?.chats?.[chatIndex]]
        }, async (characterIndex:number, chatIndex:number, chat:any) => {
            // pluginChatAccess: a placeholder only updates the chat's name and
            // folder fields (a changed body throws, as before); a write while
            // the chat is generating is applied after the reply, keeping it;
            // any chat other than the open one is saved directly.
            const db = DBState.db
            const charIds = Object.keys(db.characters);
            const charId = charIds[characterIndex];
            if(charId){
                await applyPluginChatWrite(Number(charId), chatIndex, chat)
            }
        }),
        // Inside a hook the send awaits: the generating chat (0.7.2), which
        // may no longer be on screen. Otherwise the chat on screen.
        getCurrentCharacterIndex: () => {
            return pluginCharIndex()
        },
        getCurrentChatIndex: () => {
            const db = DBState.db
            const charId = pluginCharIndex()
            // No character selected (home, settings): -1, like an unknown index.
            const chatPage = pluginChatIndexOf(db.characters?.[charId])
            return typeof chatPage === 'number' ? chatPage : -1
        },
        // RisuPost addition: ids of deactivated characters. They leave
        // `characters` (plugins see them as gone) but keep their place in
        // characterOrder, so a plugin can tell them from deleted ones.
        // Characters in the trash are not listed (they leave characterOrder).
        getDeactivatedCharacterIds: async (): Promise<string[] | null> => {
            const conf = await getPermission('db', 'periodically');
            if(!conf){
                return null;
            }
            return (DBState.db.nodeOnlyArchivedCharacters ?? [])
                .filter((stub) => stub?.chaId && !stub.trashedAt)
                .map((stub) => stub.chaId)
        },
        getCurrentLorebookEntries: () => {
            const charId = pluginCharIndex()
            const char = DBState.db.characters[charId]
            if(!char){
                return []
            }
            const page = pluginChatIndexOf(char)
            const characterLore = char.globalLore ?? []
            const chatLore = char.chats?.[page]?.localLore ?? []
            // The same chat's modules as the lore above.
            const moduleLore = withCharacterScope(charId, () => getModuleLorebooks(), page)
            return $state.snapshot(characterLore.concat(chatLore).concat(moduleLore))
        },
        //New names for character APIs, to match API naming conventions
        getCharacter: getCharacterForPlugin,
        setCharacter: setCharacterForPlugin,

        showContainer: (
            //more types may be added in future
            type: 'fullscreen' = 'fullscreen'
        ) => {
            const wasShown = isFullscreenPluginFrameShown(iframe);
            iframe.style.display = "block";
            
            switch(type) {
                case 'fullscreen': {
                    //move iframe to body if not already there
                    if(iframe.parentElement !== document.body) {
                        document.body.appendChild(iframe);
                    }

                    //Make iframe cover whole screen
                    iframe.style.position = "fixed";
                    iframe.style.top = "0";
                    iframe.style.left = "0";
                    iframe.style.width = "100%";
                    iframe.style.height = "100%";
                    iframe.style.border = "none";
                    // Hidden -> shown starts the back answers over; re-showing a
                    // frame already shown does not (pluginOverlays.ts).
                    noteFullscreenPluginFrameShown(iframe, wasShown);
                    setForceHideRecovery(iframe, () => restartAfterBack.schedule(plugin.name));
                    // The plugin opened its screen itself: a restart still
                    // waiting from an earlier back would kill what it just
                    // opened (S2D.VN's player at the end of a reply).
                    restartAfterBack.cancel(plugin.name);
                    watchAlertLayer();
                    applyFullscreenFrameLayer(iframe);
                    break;
                }
                default: {
                    return
                }
            }
        },
        hideContainer: () => {
            hideFullscreenPluginFrame(iframe);
        },
        getRootDocument: async () => {
            const conf = await getPermission('mainDom');
            if(!conf){
                return null;
            }
            return new SafeDocument(document, plugin.name);
        },
        registerSetting: (
            name:string,
            callback: any,
            icon:string = '',
            iconType:'html'|'img'|'none' = 'none',
            id?:string
        ) => {
            if(iconType !== 'html' && iconType !== 'img' && iconType !== 'none'){
                throw new Error("iconType must be 'html', 'img' or 'none'");
            }
            if(typeof name !== 'string' || name.trim() === ''){
                throw new Error("name must be a non-empty string");
            }
            if (lifetime.closed) return null
            const menuId = id || v4()
            const safeCallback = () => {
                try {
                    const out = (callback as () => unknown)();
                    if (out && typeof (out as PromiseLike<unknown>).then === 'function') {
                        Promise.resolve(out).catch((err) => {
                            console.error(`[RisuAI Plugin: ${plugin.name}] Setting menu callback failed:`, err);
                        });
                    }
                } catch (err) {
                    console.error(`[RisuAI Plugin: ${plugin.name}] Setting menu callback threw:`, err);
                }
            }
            const menuDef:MenuDef = {
                id: menuId,
                name,
                icon,
                iconType,
                callback: safeCallback,
                pluginName: plugin.name,
            }
            const existingIndex = additionalSettingsMenu.findIndex(item => item.id === menuId)
            if(existingIndex !== -1){
                additionalSettingsMenu[existingIndex] = menuDef
            } else {
                additionalSettingsMenu.push(menuDef)
            }
            if(!registeredSettingUnloadIds.has(menuId)){
                registeredSettingUnloadIds.add(menuId)
                lifetime.add(makeMenuUnloadCallback(menuId, additionalSettingsMenu))
            }
            return {id: menuId};
        },
        registerBodyIntercepter: async (callback: (body: any, type: string) => any) => {

            if(await getPermission('replacer') === false || lifetime.closed){
                return null;
            }
            
            const id = v4();
            bodyIntercepterStore.push({
                id,
                callback
            })
            lifetime.add(() => {
                const index = bodyIntercepterStore.findIndex(item => item.id === id);
                if(index !== -1){
                    bodyIntercepterStore.splice(index, 1);
                }
            })
            return {id:id};
        },
        
        unregisterBodyIntercepter: (id: string) => {
            const index = bodyIntercepterStore.findIndex(item => item.id === id);
            if(index !== -1){
                bodyIntercepterStore.splice(index, 1);
            }
        },
            
        registerButton: (
            arg: {
                name: string,
                icon: string,
                iconType: 'html'|'img'|'none',
                location?: 'action'|'chat'|'hamburger',
                id?: string
            },
            callback: () => void
        ) => {
            if (lifetime.closed) return null
            let { name, icon, iconType, location, id: providedId } = arg;
            location = location || 'action';
            if(iconType !== 'html' && iconType !== 'img' && iconType !== 'none'){
                throw new Error("iconType must be 'html', 'img' or 'none'");
            }
            if(typeof name !== 'string' || name.trim() === ''){
                throw new Error("name must be a non-empty string");
            }
            if(typeof icon !== 'string'){
                throw new Error("icon must be a string");
            }
            const id = providedId || v4()
            const safeCallback = () => {
                try {
                    const out = (callback as () => unknown)();
                    if (out && typeof (out as PromiseLike<unknown>).then === 'function') {
                        Promise.resolve(out).catch((err) => {
                            console.error(`[RisuAI Plugin: ${plugin.name}] Button callback failed:`, err);
                        });
                    }
                } catch (err) {
                    console.error(`[RisuAI Plugin: ${plugin.name}] Button callback threw:`, err);
                }
            }
            const menuDef:MenuDef = {
                name,
                icon,
                iconType,
                callback: safeCallback,
                id,
                pluginName: plugin.name,
            }

            const buttonStores = [additionalFloatingActionButtons, additionalHamburgerMenu, additionalChatMenu]
            for(const store of buttonStores){
                const existingIndex = store.findIndex(item => item.id === id)
                if(existingIndex !== -1){
                    store[existingIndex] = menuDef
                    if(!registeredButtonUnloadIds.has(id)){
                        registeredButtonUnloadIds.add(id)
                        lifetime.add(makeMenuUnloadCallback(id, store))
                    }
                    return {id}
                }
            }

            switch(location){
                case 'action':{
                    additionalFloatingActionButtons.push(menuDef)
                    if(!registeredButtonUnloadIds.has(menuDef.id)){
                        registeredButtonUnloadIds.add(menuDef.id)
                        lifetime.add(makeMenuUnloadCallback(menuDef.id, additionalFloatingActionButtons))
                    }
                    break
                }
                case 'hamburger':{
                    additionalHamburgerMenu.push(menuDef)
                    if(!registeredButtonUnloadIds.has(menuDef.id)){
                        registeredButtonUnloadIds.add(menuDef.id)
                        lifetime.add(makeMenuUnloadCallback(menuDef.id, additionalHamburgerMenu))
                    }
                    break
                }
                case 'chat':{
                    additionalChatMenu.push(menuDef)
                    if(!registeredButtonUnloadIds.has(menuDef.id)){
                        registeredButtonUnloadIds.add(menuDef.id)
                        lifetime.add(makeMenuUnloadCallback(menuDef.id, additionalChatMenu))
                    }
                    break
                }
                default:{
                    throw new Error("Invalid location for button")
                }
            }
            return {id};
        },
        setChatPanel: (
            content: string | null,
            options: {
                id?: string,
                className?: string,
            } = {}
        ) => {
            if (lifetime.closed) return null
            const id = options.id || `${plugin.name}:default`;

            if(content === null || content === ''){
                removeChatPanel(id);
                return {id};
            }

            if(typeof content !== 'string'){
                throw new Error("content must be a string or null");
            }

            const panel = {
                id,
                pluginName: plugin.name,
                html: DOMPurify.sanitize(content),
                className: typeof options.className === 'string'
                    ? DOMPurify.sanitize(options.className, {ALLOWED_TAGS: [], ALLOWED_ATTR: []})
                    : undefined,
            }

            const existingIndex = chatPanelStore.findIndex(item => item.id === id);
            if(existingIndex !== -1){
                chatPanelStore[existingIndex] = panel;
            }
            else{
                chatPanelStore.push(panel);
            }
            if(!chatPanelUnloadRegistered){
                chatPanelUnloadRegistered = true;
                lifetime.add(() => removePluginChatPanels(plugin.name));
            }
            return {id};
        },
        registerMCP: registerMCPModule,
        unregisterMCP: unregisterMCPModule,
        unregisterUIPart: (id: string) => {
            const removeFromMenuStore = (menuStore: MenuDef[]) => {
                const index = menuStore.findIndex(item => item.id === id);
                if(index !== -1){
                    menuStore.splice(index, 1);
                }
            }

            removeFromMenuStore(additionalSettingsMenu);
            removeFromMenuStore(additionalFloatingActionButtons);
            removeFromMenuStore(additionalHamburgerMenu);
            removeFromMenuStore(additionalChatMenu);
            removeChatPanel(id);
        },
        log: (message:string) => {
            console.log(`[RisuAI Plugin: ${plugin.name}] ${message}`);
        },
        createMutationObserver(callback: SafeMutationCallback): SafeMutationObserver {
            const observer = new SafeMutationObserver(callback, plugin.name)
            lifetime.add(() => {
                observer.disconnect()
            })
            return observer
        },
        onUnload: (callback: () => void) => {
            if (!lifetime.closed) lifetime.add(callback);
        },
        getFetchLogs: async () => {
            const conf = await getPermission('fetchLogs');
            if(!conf){
                return null;
            }
            // Reads the server request log; the shape returned to plugins is
            // unchanged from when this came from the in-memory fetch log.
            const unsafeFetchLog = await getFetchLogs()
            return unsafeFetchLog.map(log => ({
                url: sanitizeFetchLogUrl(log.url),
                body: log.requestBody ?? '',
                status: log.status,
                response: log.responseBody,
                timestamp: log.timestamp,
            }))
        },

        alert: (msg:string) => {
            return alertNormal(msg)
        },
        alertConfirm: (msg:string) => {
            return alertConfirm(msg)
        },
        alertError: (msg:string) => {
            return alertError(msg)
        },
        getRuntimeInfo: () => {
            return {
                apiVersion: "3.0",
                platform: standaloneWeb ? 'web' : 'node',
                saveMethod:
                    forageStorage.isAccount ? 'account' :
                    'local',
            }
        },
        getLocalPluginStorage: () => {
            return new SafeLocalPluginStorage(plugin.name)
        },
        checkCharOrder: checkCharOrder,
        requestPluginPermission: async (permission: string) => {
            const normalized = normalizePluginPermission(permission)
            return normalized ? getPermission(normalized) : false
        },
        //Internal use APIs
        _getOldKeys: () => {
            return Object.keys(oldApis)
        },
        _getPropertiesForInitialization: () => {
            const v = {
                apiVersion: "3.0",
                apiVersionCompatibleWith: ["3.0"],
            } as any;

            v.list = Object.keys(v);
            
            return v;
        },
        // Plugin storage is server-backed and read on demand (see
        // pluginStorageStore). V3 calls are already async over postMessage, so
        // awaiting here keeps the plugin-facing contract unchanged. Writes also
        // record the originating plugin into the sidecar meta map.
        _getPluginStorage: async (key: string) => {
            // `??`, not `||`: a stored 0, false or '' is a value (upstream
            // returns it as is), only a missing key reads as null.
            return (await pluginStorageStore.getItem(key)) ?? null
        },
        _setPluginStorage: async (key: string, value: any) => {
            try {
                await pluginStorageStore.setItem(key, value)
            } catch (e) {
                // Plugins already handle `written === false` (LIBRA/Flashback).
                console.error(`[RisuAI Plugin: ${plugin.name}] pluginStorage.setItem("${key}") failed`, e)
                return false
            }
            recordOwner('save', key, plugin.name)
        },
        _removePluginStorage: async (key: string) => {
            await pluginStorageStore.removeItem(key)
            removeOwner('save', key)
        },
        _clearPluginStorage: async () => {
            await pluginStorageStore.clear()
            clearOwners('save')
        },
        _keyPluginStorage: pluginStorageStore.key,
        _keysPluginStorage: pluginStorageStore.keys,
        _lengthPluginStorage: pluginStorageStore.length,
        _getSafeLocalStorage: oldApis.safeLocalStorage.getItem,
        _setSafeLocalStorage: (key: string, value: string) => {
            oldApis.safeLocalStorage.setItem(key, value)
            recordOwner('local', key, plugin.name)
        },
        _removeSafeLocalStorage: (key: string) => {
            oldApis.safeLocalStorage.removeItem(key)
            removeOwner('local', key)
        },
        _clearSafeLocalStorage: () => {
            oldApis.safeLocalStorage.clear()
            clearOwners('local')
        },
        //bound call: SafeLocalStorage.key uses `this`
        _keySafeLocalStorage: (index: number) => oldApis.safeLocalStorage.key(index),
        _keysSafeLocalStorage: oldApis.safeLocalStorage.keys,
        _lengthSafeLocalStorage: () => {
            return oldApis.safeLocalStorage.length
        },
        searchTranslationCache: async (partialKey: string) => {
            return searchLLMCache(partialKey)
        },
        getTranslationCache: async (key: string) => {
            return getLLMCache(key)
        },
        _getAliases: () => {
            return {
                'pluginStorage':{
                    'getItem': '_getPluginStorage',
                    'setItem': '_setPluginStorage',
                    'removeItem': '_removePluginStorage',
                    'clear': '_clearPluginStorage',
                    'key': '_keyPluginStorage',
                    'keys': '_keysPluginStorage',
                    'length': '_lengthPluginStorage',
                },
                'safeLocalStorage':{
                    'getItem': '_getSafeLocalStorage',
                    'setItem': '_setSafeLocalStorage',
                    'removeItem': '_removeSafeLocalStorage',
                    'clear': '_clearSafeLocalStorage',
                    'key': '_keySafeLocalStorage',
                    'keys': '_keysSafeLocalStorage',
                    'length': '_lengthSafeLocalStorage',
                }
            }
        },
        listLLMModels: async () => {
            if (!await getPermission('db', 'periodically')) return null
            return pluginModelList(getDatabase(), customV3ProviderMetaStore, LLMModels)
        },
        runLLMModel: async (options: {
            mode: ModelModeExtended
            messages: OpenAIChat[]
            staticModel?: string
            modelPresetId?: string
            allowPlugins?: boolean
            abortSignal?: AbortSignal
        }) => {
            if (options.modelPresetId !== undefined) {
                if (options.staticModel !== undefined || typeof options.modelPresetId !== 'string' || !options.modelPresetId.trim()) {
                    return { type: 'fail', result: 'Expected one model preset ID without staticModel.' }
                }
                if (!await getPermission('db', 'periodically')) {
                    return { type: 'fail', result: 'Model preset access denied.' }
                }
            }
            if (missingRegisteredModel(options.staticModel, getDatabase(), customV3ProviderMetaStore)) {
                return { type: 'fail', result: 'The selected model is no longer registered.' }
            }
            return requestChatDataMain({
                formated: options.messages,
                activity: { kind: 'plugin', source: plugin.name },
                bias: {},
                staticModel: options.staticModel,
                staticModelPresetId: options.modelPresetId,

                // Calls into plugin-provided models are blocked by default to
                // guard against accidental IPC loops between provider plugins.
                // Plugin authors who need to reach the user's plugin-supplied
                // main or auxiliary model (e.g. a TTS preprocessor that
                // rewrites text with the configured otherAx model) can opt in
                // explicitly with `allowPlugins: true`, accepting responsibility
                // for avoiding provider-to-provider call loops.
                blockPlugins: !options.allowPlugins,
            }, options.mode, options.abortSignal ?? null)
        },
        sendChat: async (message: string) => {
            const conf = await getPermission('sendChat');
            if(!conf){
                return false;
            }

            if(typeof message !== 'string'){
                throw new Error("Message must be a string");
            }

            // The chat on screen, taken now: the send stays with it even if
            // the user opens another chat meanwhile.
            const charId = get(selectedCharID);
            const char = DBState.db.characters[charId];
            if(!char){
                throw new Error("No character selected");
            }

            const chat = char.chats[char.chatPage];
            if(!chat){
                throw new Error("No active chat found");
            }

            // 0.8.5: other chats may be generating; only this one must be idle.
            const genKey = chatGenKey(chat.id);
            if(isChatGenerating(genKey)){
                throw new Error("A chat is already in progress");
            }

            // The model the main request would go to: a plugin provider there
            // (global or slot-pinned) is blocked; a ModelPreset main is not.
            const mainModelId = resolveClassicModelId(chat, 'model')
            if(mainModelId && getModelInfo(mainModelId).id.startsWith('pluginmodel:::')){
                // Executing plugin provider is block because it can be used for loopholes for ipc right now.
                throw new Error("Sending chat with plugin-based model is currently blocked");
            }

            if(message){
                chat.message.push({
                    role: 'user',
                    data: message,
                    time: Date.now(),
                });
            }

            // Registered like the screen's own send, so Stop reaches it and
            // the end below releases only this send (not other chats').
            const abortController = new AbortController();
            registerAbort(genKey, abortController);
            try {
                await processSendChat(-1, {
                    signal: abortController.signal,
                    target: { chaId: char.chaId, chatId: chat.id },
                    targetIndex: { charIndex: charId, chatIndex: char.chatPage },
                    toggles: snapshotPromptToggles(),
                });
            } finally {
                // Plugin API path does not pass through the UI unlock logic,
                // so release this chat's generation here on both success and failure.
                endGeneration(genKey, { controller: abortController });
            }

            return true;
        },
        addPluginChannelListener: (channelName: string, callback: Function) => {
            pluginChannel.set(plugin.name + channelName, callback);
            lifetime.add(() => {
                pluginChannel.delete(plugin.name + channelName);
            })
        },
        postPluginChannelMessage: (pluginName: string, channelName: string, message: any) => {

            const currentPluginName = plugin.name;
            const receiverPlugin = DBState.db.plugins.find(p => p.name === pluginName);

            if(!receiverPlugin){
                console.warn(`[RisuAI Plugin: ${currentPluginName}] Attempted to send message to non-existent plugin '${pluginName}' on channel '${channelName}'.`);
                return;
            }

            if(!receiverPlugin.allowedIPC?.includes(currentPluginName)){
                console.warn(`[RisuAI Plugin: ${currentPluginName}] Attempted to send message to plugin '${pluginName}' but receiver plugin does not allow IPC communication from this plugin. declare //@allowed-ipc ${currentPluginName} in the reciver plugin script to allow IPC communication.`);
                return;
            }

            if(!plugin.allowedIPC?.includes(receiverPlugin.name)){
                console.warn(`[RisuAI Plugin: ${currentPluginName}] Attempted to send message to plugin '${pluginName}' but the sender plugin does not allow IPC communication to this plugin. declare //@allowed-ipc ${receiverPlugin.name} in the sender plugin script to allow IPC communication.`);
                return;
            }


            const callback = pluginChannel.get(pluginName + channelName);
            if(callback){
                callback(message, {
                    sender: currentPluginName,
                    channel: channelName
                });
            }
        },
        saveSecretHeader: async (key: string, value: string|string[]) => {
            //TODO: Implement server-side secret storage with write-only access for plugins, to enhance security when handling sensitive information like API keys.
            //This will have rate-limit, to prevent saving it publicly and writing as secret every time before using it.
            console.warn(`[RisuAI Plugin: ${plugin.name}] saveServerSecret is not implemented yet. This API is intended for securely storing sensitive information like API keys with write-only access for plugins. Please avoid using this API until it is implemented.`);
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
        }
    }
}

type V3PluginInstance = {
    name: string;
    host: SandboxHost;
    lifetime: SandboxLifetime;
}

const v3PluginInstances: V3PluginInstance[] = [];

// Plugins already told (once per session) why pluginCustomStorage is empty.
const fullStorageHintShown = new Set<string>()

import { mobileShell } from '../../native/mobileWork'

let loadEpoch = 0
export async function loadV3Plugins(plugins:RisuPlugin[]){
    const epoch = ++loadEpoch
    await Promise.all([
        ...unloading.values(),
        ...[...v3PluginInstances].map(instance => unloadV3Plugin(instance.name)),
    ])
    if (epoch !== loadEpoch) return

    for(const entry of pluginEventListeners){
        entry.eventTarget.removeEventListener(entry.type, entry.listener, entry.options);
    }
    pluginEventListeners.length = 0;

    // host.run builds an iframe synchronously. Promise.all used to build
    // every multi-MB frame on the desktop before allowing a single paint.
    // On mobile, load in small bounded batches (concurrency 3) so startup
    // stays fast without spiking WebView memory.
    const mobile = mobileShell()
    if (mobile && plugins.length > 1) {
        const MOBILE_CONCURRENCY = 3
        for (let i = 0; i < plugins.length; i += MOBILE_CONCURRENCY) {
            if (epoch !== loadEpoch) return
            const batch = plugins.slice(i, i + MOBILE_CONCURRENCY)
            await Promise.all(batch.map(async (plugin) => {
                try {
                    await executePluginV3(plugin)
                } catch (error) {
                    console.error('[plugin] failed to start', plugin.name, error)
                }
            }))
        }
        return
    }
    let started = performance.now()
    let bytes = 0
    for (const plugin of plugins) {
        const size = (plugin.script?.length ?? 0) * 2
        if (!mobile && bytes && (bytes + size > 2 * 1024 * 1024 || performance.now() - started >= 8)) {
            await yieldTask()
            started = performance.now()
            bytes = 0
        }
        if (epoch !== loadEpoch) return
        bytes += size
        try {
            await executePluginV3(plugin)
        } catch (error) {
            console.error('[plugin] failed to start', plugin.name, error)
        }
    }
}

export async function reloadV3Plugin(plugin:RisuPlugin){
    const epoch = loadEpoch
    await unloadV3Plugin(plugin.name);
    if (epoch === loadEpoch) await executePluginV3(plugin);
}

// The back key hid a plugin's fullscreen screen that would not close
// (pluginOverlays.ts): restart the plugin once the app and the plugin are
// quiet (restartAfterBack.ts has the rules).
const restartAfterBack = createRestartScheduler({
    live: () => [...get(generationStates).values()].some(entry => entry.kind === 'live'),
    busy: (pluginName) => v3PluginInstances.find(p => p.name === pluginName)?.host?.busy() ?? false,
    restart: async (pluginName) => {
        const plugin = DBState.db.plugins?.find(p => p.name === pluginName)
        if (!plugin || plugin.enabled === false || !v3PluginInstances.some(p => p.name === pluginName)) return
        console.warn(`[RisuAI Plugin: ${pluginName}] Restarting after the back key hid its screen.`)
        await reloadV3Plugin(plugin)
    },
})

export async function executePluginV3(plugin:RisuPlugin){

    const alreadyRunning = v3PluginInstances.find(p => p.name === plugin.name);
    if(alreadyRunning){
        console.log(`[RisuAI Plugin: ${plugin.name}] Plugin is already running. Skipping load.`);
        return;
    }

    const startedAt = recordPluginLoadStart(plugin.name, String(plugin.version ?? '3.0'), (plugin.script?.length ?? 0) * 2);
    const iframe = document.createElement('iframe');
    iframe.style.display = "none";
    document.body.appendChild(iframe);
    const lifetime = new SandboxLifetime()
    const host = new SandboxHost(makeRisuaiAPIV3(iframe, { ...plugin }, lifetime), plugin.name);
    v3PluginInstances.push({
        name: plugin.name,
        lifetime,
        host
    });
    try {
        host.run(iframe, plugin.script);
        if (mobileShell()) {
            // srcdoc starts asynchronously. Wait for this frame (bounded by
            // timeout so a stalled subresource never blocks startup).
            await new Promise<void>(resolve => {
                const finish = () => {
                    clearTimeout(timeout)
                    iframe.removeEventListener('load', finish)
                    resolve()
                }
                const timeout = setTimeout(finish, 1200)
                iframe.addEventListener('load', finish)
            })
        }
        if (lifetime.closed) return
        recordPluginLoadEnd(plugin.name, startedAt);
    } catch (error) {
        recordPluginLoadEnd(plugin.name, startedAt, error);
        if (!lifetime.closed) await unloadV3Plugin(plugin.name)
        throw error
    }
    console.log(`[RisuAI Plugin: ${plugin.name}] Loaded API V3 plugin.`);
}

export function getV3PluginInstance(name: string) {
    return v3PluginInstances.find(p => p.name === name);
}

export function getV3PluginRuntimeCounts(name: string) {
    let listeners = 0;
    for (const entry of pluginEventListeners) {
        if (entry.pluginName === name) listeners++;
    }
    const stats = v3PluginInstances.find(p => p.name === name)?.host?.getRuntimeStats();
    return {
        listeners,
        liveInstances: stats?.liveInstances ?? 0,
        pendingCallbacks: stats?.pendingCallbacks ?? 0,
        callsInFlight: stats?.callsInFlight ?? 0,
        activeStreams: stats?.activeStreams ?? 0,
    };
}

globalThis.__debugV3Plugin = (code: string|Function, pluginName: string = '') => {
    if(code instanceof Function){
        code = `(${code.toString()})()`;
    }
    if(pluginName === ''){
        return v3PluginInstances[0].host.executeInIframe(code);
    }
    const instance = v3PluginInstances.find(p => p.name === pluginName);
    if(!instance){
        throw new Error(`Plugin ${pluginName} not found.`);
    }
    return instance.host.executeInIframe(code);
};
