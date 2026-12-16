const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/PluginPermissionDialog-CF6pBTQa.js","assets/effects-7uLguyh9.js","assets/disclose-version-xihTtKlq.js","assets/client-BAHJe7DP.js","assets/lang-jB7EwY3m.js","assets/rolldown-runtime-sJBDdmOt.js","assets/stores.svelte-mkfnnaZs.js","assets/index-client-U6aD4mc1.js","assets/renderGuard-BRtnRp--.js","assets/preload-helper-Bk5ph38B.js","assets/ShButton-CM7R973F.js","assets/dialog-content-Dwfeh8P3.js","assets/RenderBoundary-BitU_ysD.js","assets/x-BzvcXYs7.js","assets/Icon-CEk3s1NW.js","assets/CheckInput-BBxnzzmN.js","assets/pluginPermissionCache-Cuw-cYid.js","assets/GuardedRoot-BNonI0mU.js","assets/GuardedRoot-CqOvJQd6.js","assets/esm-ChfxKITG.js"])))=>i.map(i=>d[i]);
import{a as e,t}from"./rolldown-runtime-sJBDdmOt.js";import{$t as n,ot as r}from"./effects-7uLguyh9.js";import"./index-client-U6aD4mc1.js";import{n as i,t as a}from"./preload-helper-Bk5ph38B.js";import{G as o,U as s}from"./client-BAHJe7DP.js";import{C as c,E as l,T as u,_ as d,b as f,c as p,d as m,f as h,g,h as _,i as v,l as y,m as b,p as x,u as S,v as C,w,x as T,y as E}from"./lang-jB7EwY3m.js";import{F as D,Gt as O,I as k,L as ee,N as te,P as ne,R as re,W as A,Z as ie,l as j,wt as M,yt as ae}from"./stores.svelte-mkfnnaZs.js";import{A as oe,Hn as se,It as ce,Lt as le,Rt as ue,Un as de,Vn as fe,Wn as pe,X as me,Xt as he,Z as ge,Zn as _e,cr as ve,jr as ye,o as be,r as xe,w as Se,y as Ce,zt as we}from"./translator-BSk1lGFW.js";import{n as Te,r as Ee}from"./pluginPermissionCache-Cuw-cYid.js";import{i as De}from"./inlays-C7QHaglz.js";import{C as Oe,N as ke,f as Ae,s as je,v as Me,w as Ne,x as Pe}from"./generationState-Bh6DrfSw.js";import{C as Fe,S as Ie,i as Le,k as Re,w as ze}from"./generationPin-nzh_n_ZB.js";import{E as Be,_ as Ve,b as He,d as Ue,i as N,t as We}from"./databaseAccess.svelte-D4FzFLCW.js";import{T as Ge,a as Ke,m as qe,p as Je,s as Ye}from"./alert-6y0AQ5Kp.js";import{D as Xe,k as Ze,t as P}from"./forageStorage-CVH-Y-iB.js";import{R as Qe,nt as $e,rt as et,st as tt}from"./util-Bx8y8hYh.js";import{t as nt}from"./hasher-CSjSTTez.js";import{$ as rt,C as it,Ht as at,Pt as ot,Q as F,Vt as st,Y as ct,h as lt,l as ut,m as dt,nt as ft,ot as pt,pt as mt,tt as I}from"./saveLoop.svelte-B-nZwh92.js";import{A as ht,E as gt,g as _t,k as vt,s as yt}from"./database.svelte-BuvoCNey.js";import{n as bt}from"./assetManifestCache-CgkKqK3m.js";import{a as xt,i as St,o as Ct,r as wt}from"./types-CAJpSPl-.js";import{c as Tt,f as Et,o as Dt,r as Ot,u as kt}from"./persistentKv-DjZdvsOW.js";import{i as At,r as jt,t as Mt}from"./pluginStorageMeta-D4jNz8xE.js";import{a as Nt,i as Pt,n as Ft,r as It,t as Lt}from"./pluginSafeClass-BRznPO6k.js";import{l as Rt}from"./documents-CK1BqIs9.js";import{R as zt}from"./reasoning-1HLcEaml.js";i();var Bt=[{nodeType:`CallExpression`,identifierName:`eval`,message:`Usage of "eval()" is forbidden.`,userAlertKey:`eval`},{nodeType:`NewExpression`,identifierName:`Function`,message:`Usage of "new Function()" is forbidden.`,userAlertKey:`eval`},{nodeType:`Identifier`,identifierName:`sessionStorage`,message:`Access to "sessionStorage" is forbidden.`,userAlertKey:`storageAccess`},{nodeType:`Identifier`,identifierName:`cookieStore`,message:`Access to "cookieStore" is forbidden.`,userAlertKey:`storageAccess`}],Vt=3,Ht=new Map,Ut=`cache/plugin-safety/`;async function Wt(e){let t=[],n=`safety-${await nt(new TextEncoder().encode(e))}`,r=Ht.get(n);if(r&&r.checkerVersion===Vt)return r;let i=await Dt(Ut,n),o=await Tt(i);if(o&&o.checkerVersion===Vt)return Ht.set(n,o),o;try{let[n,r]=await Promise.all([a(()=>import(`./acorn-CFcZn6Wb.js`),[]),a(()=>import(`./walk-BY19e3GR.js`),[])]),i=n.parse(e,{ecmaVersion:`latest`});r.ancestor(i,{CallExpression(e){e.callee?.type===`Identifier`&&Gt(e,`CallExpression`,e.callee.name,t)},NewExpression(e){e.callee?.type===`Identifier`&&Gt(e,`NewExpression`,e.callee.name,t)},Identifier(e,n,r){let i=e.name;switch(i){case`window`:case`global`:case`globalThis`:case`self`:case`top`:case`parent`:case`frames`:e.name=`safeGlobalThis`;return;case`localStorage`:e.name=`safeLocalStorage`;return;case`indexedDB`:e.name=`safeIdbFactory`;return;case`document`:e.name=`safeDocument`;return;case`Function`:e.name=`SafeFunction`;return;case`prototype`:e.name=`safePrototype`;return;case`ownerDocument`:e.name=`safeOwnerDocument`;return;case`constructor`:e.name=`safeConstructor`;return}Bt.some(e=>e.nodeType===`Identifier`&&e.identifierName===i)&&Gt(e,`Identifier`,i,t)}});let{generate:o}=await a(async()=>{let{generate:e}=await import(`./astring-BHel296B.js`);return{generate:e}},[]);e=o(i)}catch(t){return{isSafe:!1,errors:[{message:`Error during code verification: ${t.message}`,userAlertKey:`errorInVerification`}],checkerVersion:Vt,modifiedCode:e}}t.push({message:`Code passed safety checks but may still be unsafe due to limitations in static analysis.`,userAlertKey:`errorInVerification`});let s={isSafe:t.length===0,errors:t,checkerVersion:Vt,modifiedCode:e};return Ht.set(n,s),await Et(i,s),s}function Gt(e,t,n,r){let i=Bt.find(e=>e.nodeType===t&&e.identifierName===n);i&&r.push({message:i.message,userAlertKey:i.userAlertKey})}var L=new Set,Kt=`RISUPOST_BACK`,qt=`RISUPOST_CONTAINER_HIDDEN`,Jt=2e3,Yt=new WeakMap,Xt=0,Zt=!1;function Qt(e){let t=Yt.get(e);return t||(t={lastId:null,waiting:!1,timer:null,unhandled:!1,presses:[]},Yt.set(e,t)),t}function $t(e){let t=Yt.get(e);t&&(t.timer&&clearTimeout(t.timer),t.timer=null,t.waiting=!1,t.unhandled=!1,t.lastId=null)}function en(e){return e.isConnected&&e.style.display!==`none`&&L.has(e)}function tn(e){return en(e)}function nn(e,t){L.add(e),t||ve({restoreFocus:!1}),t||$t(e)}function rn(){Zt||typeof window>`u`||(Zt=!0,window.addEventListener(`message`,e=>{let t=e.data;if(t&&t.type===`RISUPOST_BACK_RESULT`&&e.source)for(let n of L){if(n.contentWindow!==e.source)continue;let r=Yt.get(n);if(!r||r.lastId===null||r.lastId!==t.id)return;r.timer&&clearTimeout(r.timer),r.timer=null,r.waiting=!1,r.unhandled=t.handled!==!0;return}}))}function an(){let e=null;for(let t of L)en(t)&&(!e||e.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING)&&(e=t);return e}function on(e){e.style.display=`none`,L.delete(e),$t(e)}var sn=new WeakMap;function cn(e,t){sn.set(e,t)}function ln(e){on(e);try{e.contentWindow?.postMessage({type:qt},`*`)}catch{}try{sn.get(e)?.()}catch(e){console.warn(`[RisuPost] plugin recovery after back failed`,e)}}var un=null;function dn(e){un=e}function fn(e=Date.now()){if(un){let e=un;return un=null,e(),!0}let t=an();if(!t)return!1;rn();let n=Qt(t);if(n.presses=n.presses.filter(t=>e-t<Jt),n.presses.push(e),n.presses.length>=3||n.unhandled&&!n.waiting)return ln(t),!0;if(n.waiting)return!0;let r=`back-${++Xt}`;n.lastId=r,n.waiting=!0,n.unhandled=!1,n.timer=setTimeout(()=>{n.lastId===r&&n.waiting&&(n.waiting=!1,n.timer=null,n.unhandled=!0)},600);try{t.contentWindow?.postMessage({type:Kt,id:r},`*`)}catch{}return!0}function pn(e,t){let n=!1;try{let r=new e.CustomEvent(`risupostback`,{cancelable:!0});if(e.dispatchEvent(r),n=r.defaultPrevented,!n){let n=t.activeElement||t.body||t.documentElement,r={key:`Escape`,code:`Escape`,keyCode:27,which:27,bubbles:!0,cancelable:!0,composed:!0};n.dispatchEvent(new e.KeyboardEvent(`keydown`,r)),n.dispatchEvent(new e.KeyboardEvent(`keyup`,r))}}catch(e){console.warn(`[RisuPost] back key for plugin failed`,e)}return n}var mn=`
await (async function() {
    const pendingRequests = new Map();
    const callbackRegistry = new Map();
    const callbackIdByFunction = new WeakMap();
    const proxyRefRegistry = new WeakMap();
    const releaseBuffer = [];
    const flushReleases = () => {
        if (releaseBuffer.length === 0) return;
        const ids = releaseBuffer.splice(0);
        try {
            send({ type: 'RELEASE_INSTANCE', ids: ids });
        } catch (_) {
            // Frame is tearing down; host clears its registry anyway
        }
    };
    const releaseRegistry = new FinalizationRegistry((id) => {
        // Schedule one flush per burst: first push arms the microtask.
        if (releaseBuffer.length === 0) queueMicrotask(flushReleases);
        releaseBuffer.push(id);
    });
    const abortControllers = new Map();

    function serializeArg(arg) {
        if (typeof arg === 'function') {
            const existingId = callbackIdByFunction.get(arg);
            if (existingId) {
                return { __type: 'CALLBACK_REF', id: existingId };
            }
            const id = 'cb_' + Math.random().toString(36).substring(2);
            callbackRegistry.set(id, arg);
            callbackIdByFunction.set(arg, id);
            return { __type: 'CALLBACK_REF', id: id };
        }
        if (arg && typeof arg === 'object') {
            const refId = proxyRefRegistry.get(arg);
            if (refId) {
                return { __type: 'REMOTE_REF', id: refId };
            }
            if (arg.constructor === Object) {
                let out = null;
                for (const [key, val] of Object.entries(arg)) {
                    if (val instanceof AbortSignal) {
                        if (!out) out = { ...arg };
                        const abortId = 'abort_' + Math.random().toString(36).substring(2);

                        if (!val.aborted) {
                            val.addEventListener('abort', () => {
                                send({ type: 'ABORT_SIGNAL', abortId });
                            }, { once: true });
                        }

                        out[key] = { __type: 'ABORT_SIGNAL_REF', abortId, aborted: val.aborted };
                    }
                }
                if (out) return out;
            }
        }
        return arg;
    }

    function deserializeResult(val) {
        if (val && typeof val === 'object' && val.__type === 'REMOTE_REF') {
            const proxy = new Proxy({}, {
                get: (target, prop) => {
                    if (prop === 'then') return undefined;
                    if (prop === 'release') {
                        return () => send({ type: 'RELEASE_INSTANCE', id: val.id });
                    }
                    return (...args) => {
                        // Extracted methods must pin their owning proxy:
                        // without this reference the proxy could be
                        // collected (and auto-released) while this
                        // function is still callable.
                        void proxy;
                        return sendRequest('CALL_INSTANCE', {
                            id: val.id,
                            method: prop,
                            args: args
                        });
                    };
                }
            });
            // Store the mapping so we can serialize it back
            proxyRefRegistry.set(proxy, val.id);
            // Held value must be the id string, never the proxy itself:
            // the registry holds it strongly until cleanup fires.
            releaseRegistry.register(proxy, val.id);
            return proxy;
        }
        if (val && typeof val === 'object' && val.__type === 'CALLBACK_STREAMS') {
            //specialType, one of
            // - Response
            // - none
            const specialType = val.__specialType;
            if (specialType === 'Response') {
                return new Response(val.value, val.init);
            }
            return val.value;
        }
        return val;
    }

    function collectTransferables(obj, transferables = []) {
        if (!obj || typeof obj !== 'object') return transferables;

        if (obj instanceof ArrayBuffer ||
            obj instanceof MessagePort ||
            obj instanceof ImageBitmap ||
            (typeof OffscreenCanvas !== 'undefined' && obj instanceof OffscreenCanvas)) {
            transferables.push(obj);
        }
        else if (ArrayBuffer.isView(obj) && obj.buffer instanceof ArrayBuffer) {
            transferables.push(obj.buffer);
        }
        else if (Array.isArray(obj)) {
            obj.forEach(item => collectTransferables(item, transferables));
        }
        else if (obj.constructor === Object) {
            Object.values(obj).forEach(value => collectTransferables(value, transferables));
        }

        return transferables;
    }

    function replaceStreamsWithPorts(obj) {
        const ports = [];
        const cleanups = [];
        if (!obj || typeof obj !== 'object') return { result: obj, ports, cleanups };

        function replace(val) {
            if (!(val instanceof ReadableStream)) return val;

            const ch = new MessageChannel();
            ports.push(ch.port2);

            const reader = val.getReader();
            let credits = 0;
            let reading = false;
            let finished = false;

            function finish() {
                finished = true;
                ch.port1.onmessage = null;
                ch.port1.close();
            }

            cleanups.push(() => {
                reader.cancel().catch(() => {});
                finish();
            });

            async function pump() {
                if (reading || finished) return;
                reading = true;
                try {
                    while (credits > 0 && !finished) {
                        credits--;
                        const { done, value } = await reader.read();
                        if (finished) return;
                        if (done) { ch.port1.postMessage({ done: true }); finish(); return; }
                        ch.port1.postMessage({ done: false, value });
                    }
                } catch (e) {
                    try { ch.port1.postMessage({ done: true, error: e.message }); } catch(_) {}
                    finish();
                } finally {
                    reading = false;
                }
            }

            ch.port1.onmessage = (e) => {
                if (e.data?.cancel) {
                    reader.cancel();
                    finish();
                } else if (e.data?.pull) {
                    credits++;
                    pump();
                }
            };

            return { __type: 'STREAM_PORT', portIndex: ports.length - 1 };
        }

        if (obj instanceof ReadableStream) return { result: replace(obj), ports, cleanups };
        if (obj.constructor === Object) {
            const out = {};
            for (const k of Object.keys(obj)) out[k] = replace(obj[k]);
            return { result: out, ports, cleanups };
        }

        return { result: obj, ports, cleanups };
    }

    function reconstructStreamsFromPorts(obj, ports) {
        if (!obj || typeof obj !== 'object') return obj;

        function reconstruct(val) {
            if (!val || val.__type !== 'STREAM_PORT' || typeof val.portIndex !== 'number') return val;

            const port = ports[val.portIndex];
            if (!port) throw new Error('Stream port at index ' + val.portIndex + ' not received');

            return new ReadableStream({
                start(controller) {
                    port.onmessage = (e) => {
                        if (e.data.done) {
                            if (e.data.error) controller.error(new Error(e.data.error));
                            else controller.close();
                            port.onmessage = null;
                            port.close();
                        } else {
                            controller.enqueue(e.data.value);
                        }
                    };
                },
                pull() {
                    port.postMessage({ pull: true });
                },
                cancel() {
                    port.postMessage({ cancel: true });
                    port.onmessage = null;
                    port.close();
                }
            });
        }

        if (obj.__type === 'STREAM_PORT') return reconstruct(obj);
        if (obj.constructor === Object) {
            const out = {};
            for (const k of Object.keys(obj)) out[k] = reconstruct(obj[k]);
            return out;
        }

        return obj;
    }

    function send(payload, transferables = []) {
        window.parent.postMessage(payload, '*', transferables);
    }

    function sendRequest(type, payload) {
        return new Promise((resolve, reject) => {
            const reqId = Math.random().toString(36).substring(7);
            pendingRequests.set(reqId, { resolve, reject });


            if (payload.args) {
                payload.args = payload.args.map(serializeArg);
            }

            const message = { type: type, reqId: reqId, ...payload };
            const transferables = collectTransferables(message);
            send(message, transferables);
        });
    }

    
    
    
    window.addEventListener('message', async (event) => {
        if (event.source !== window.parent) return;

        const data = event.data;
        if (!data) return;


        if (data.type === 'RESPONSE' && data.reqId) {
            const req = pendingRequests.get(data.reqId);
            if (req) {
                if (data.error) req.reject(new Error(data.error));
                else {
                    try {
                        req.resolve(deserializeResult(reconstructStreamsFromPorts(data.result, event.ports)));
                    } catch (e) {
                        req.reject(e);
                    }
                }
                pendingRequests.delete(data.reqId);
            }
        }

        else if (data.type === 'EXECUTE_CODE' && data.reqId) {
            const response = { type: 'EXEC_RESULT', reqId: data.reqId };
            try {
                const result = await eval('(async () => {' + data.code + '})()');
                response.result = result;
            } catch (e) {
                response.error = e.message || String(e);
            }
            send(response);
        }

        else if (data.type === 'RISUPOST_BACK') {
            // The Android back key while this plugin's fullscreen container
            // covers the app (pluginOverlays.ts). A plugin can take it itself
            // (window 'risupostback', preventDefault()); otherwise it gets the
            // Escape key, which plugins already use to close or skip, and the
            // app hides the container at the next press if it is still shown.
            const handled = (${pn.toString()})(window, document);
            try { send({ type: 'RISUPOST_BACK_RESULT', id: data.id, handled: handled }); } catch (_) {}
        }

        else if (data.type === 'RISUPOST_CONTAINER_HIDDEN') {
            // The app hid this plugin's fullscreen container itself (back
            // pressed again while it stayed). A plugin may listen to reset.
            try { window.dispatchEvent(new CustomEvent('risupostcontainerhidden')); } catch (_) {}
        }

        else if (data.type === 'ABORT_SIGNAL' && data.abortId) {
            const controller = abortControllers.get(data.abortId);
            if (controller) {
                controller.abort();
                abortControllers.delete(data.abortId);
            }
        }

        else if (data.type === 'INVOKE_CALLBACK' && data.id) {
            const fn = callbackRegistry.get(data.id);
            const response = { type: 'CALLBACK_RETURN', reqId: data.reqId };
            const usedAbortIds = [];
            let transferables = [];
            let streamCleanups = [];

            const rollbackStreams = () => {
                for (const cleanup of streamCleanups) {
                    try { cleanup(); } catch(_) {}
                }
                streamCleanups = [];
            };

            try {
                if (!fn) throw new Error("Callback not found or released");
                const deserializedArgs = (data.args || []).map(function(a) {
                    if (a && typeof a === 'object' && a.__type === 'ABORT_SIGNAL_REF') {
                        const controller = new AbortController();
                        abortControllers.set(a.abortId, controller);
                        usedAbortIds.push(a.abortId);
                        if (a.aborted) { controller.abort(); }
                        return controller.signal;
                    }
                    return deserializeResult(a);
                });
                const result = await fn(...deserializedArgs);
                response.result = result;
                const { result: streamResult, ports: streamPorts, cleanups } = replaceStreamsWithPorts(response.result);
                response.result = streamResult;
                streamCleanups = cleanups;
                transferables = collectTransferables(response, streamPorts);
            } catch (e) {
                rollbackStreams();
                delete response.result;
                response.error = (e && e.message) || String(e || "Guest callback error");
            }
            // Clean up abort controllers after callback completes
            for (const id of usedAbortIds) {
                abortControllers.delete(id);
            }
            try {
                send(response, transferables);
            } catch (e) {
                rollbackStreams();
                try {
                    send({
                        type: 'CALLBACK_RETURN',
                        reqId: data.reqId,
                        error: 'Failed to post message to parent: ' + ((e && e.message) || String(e || "Unknown error"))
                    });
                } catch(_) {}
            }
        }
    });





    const propertyCache = new Map();

    window.risuai = new Proxy({}, {
        get: (target, prop) => {
            if (propertyCache.has(prop)) {
                return propertyCache.get(prop);
            }
            return (...args) => sendRequest('CALL_ROOT', { method: prop, args: args });
        }
    });
    window.Risuai = window.risuai;

    try {
        // Initialize cached properties
        const propsToInit = await window.risuai._getPropertiesForInitialization();
        console.log('Initializing risuai properties:', JSON.stringify(propsToInit.list));
        for (let i = 0; i < propsToInit.list.length; i++) {
            const key = propsToInit.list[i];
            const value = propsToInit[key];
            propertyCache.set(key, value);
        }

        // Initialize aliases
        const aliases = await window.risuai._getAliases();
        const aliasKeys = Object.keys(aliases);
        for (let i = 0; i < aliasKeys.length; i++) {
            const aliasKey = aliasKeys[i];
            const childrens = Object.keys(aliases[aliasKey]);
            const aliasObj = {};
            for (let j = 0; j < childrens.length; j++) {
                const childKey = childrens[j];
                aliasObj[childKey] = risuai[aliases[aliasKey][childKey]];
            }
            propertyCache.set(aliasKey, aliasObj);
        }

        // Initialize helper functions defined in the guest

        propertyCache.set('unwarpSafeArray', async (safeArray) => {
            const length = await safeArray.length();
            const result = [];
            for (let i = 0; i < length; i++) {
                const item = await safeArray.at(i);
                result.push(item);
            }
            return result;
        });
    } catch (e) {
        console.error('Failed to initialize risuai properties:', e);
    }

    window.initOldApiGlobal = () => {
        const keys = risuai._getOldKeys()
        for(const key of keys){
            window[key] = risuai[key];
        }
    }

    Object.freeze(window.postMessage);
})();
`;function hn(e){return`
            document.querySelector('meta#csp-meta')?.remove();
            (async () => {
                ${mn}

                (async () => {
                    ${e}
                })()
            })();
        `}function gn(e){return JSON.stringify(e).replace(/</g,`\\u003c`).replace(/\u2028/g,`\\u2028`).replace(/\u2029/g,`\\u2029`)}function _n(e,t,n){let r=gn(hn(n));return`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <meta http-equiv="Content-Security-Policy" content="${e}" id="csp-meta">
      </head>
      <body>
        <style>
            body {
                background-color: transparent;
            }
        </style>
        <script nonce="${t}">
            (() => {
                const loader = document.currentScript;
                const guest = document.createElement('script');
                guest.setAttribute('nonce', ${JSON.stringify(t)});
                guest.nonce = ${JSON.stringify(t)};
                guest.textContent = ${r};
                loader.replaceWith(guest);
            })();
        <\/script>
      </body>
      </html>
    `}function vn(){let e=Promise.reject(Error(`Sandbox terminated`));return e.catch(()=>{}),e}var yn=class{iframe;apiFactory;nonce=He();csp=`connect-src 'none'; script-src 'nonce-${this.nonce}' 'wasm-unsafe-eval'; frame-src 'none'; object-src 'none'; style-src * 'unsafe-inline'; default-src 'none'; img-src * data: blob:; font-src * data: blob:; media-src * data: blob:; base-uri 'none';`;instanceRegistry=new Map;refIdCounter=0;abortControllers=new Map;messageHandlerRef=null;callbackWrapperCache=new Map;pendingCallbacks=new Map;terminated=!1;activeStreamCleanups=new Set;callsInFlight=0;constructor(e){this.apiFactory=e}busy(){return this.callsInFlight>0||this.pendingCallbacks.size>0||this.activeStreamCleanups.size>0}executeInIframe(e){return new Promise((t,n)=>{let r=`exec_`+Math.random().toString(36).substring(2),i=e=>{if(e.source!==this.iframe.contentWindow)return;let a=e.data;a.type===`EXEC_RESULT`&&a.reqId===r&&(window.removeEventListener(`message`,i),a.error?n(Error(a.error)):t(a.result))};window.addEventListener(`message`,i),this.iframe.contentWindow?.postMessage({type:`EXECUTE_CODE`,reqId:r,code:e},`*`)})}collectTransferables(e,t=[]){return!e||typeof e!=`object`||(e instanceof ArrayBuffer||e instanceof MessagePort||e instanceof ImageBitmap||e instanceof WritableStream||e instanceof TransformStream||typeof OffscreenCanvas<`u`&&e instanceof OffscreenCanvas?t.push(e):ArrayBuffer.isView(e)&&e.buffer instanceof ArrayBuffer?t.push(e.buffer):Array.isArray(e)?e.forEach(e=>this.collectTransferables(e,t)):e.constructor===Object&&Object.values(e).forEach(e=>this.collectTransferables(e,t))),t}serialize(e){if(e&&(typeof e==`object`||typeof e==`function`)&&e.__classType===`REMOTE_REQUIRED`){if(e===null)return null;if(Array.isArray(e))return e;let t=`ref_`+ ++this.refIdCounter;return this.instanceRegistry.set(t,e),{__type:`REMOTE_REF`,id:t}}return e instanceof Response?{__type:`CALLBACK_STREAMS`,__specialType:`Response`,value:e.body,init:{status:e.status,statusText:e.statusText,headers:Array.from(e.headers.entries())}}:e instanceof WritableStream||e instanceof TransformStream?{__type:`CALLBACK_STREAMS`,__specialType:`none`,value:e}:e}deserializeArgs(e,t){return e.map(e=>{if(e&&e.__type===`CALLBACK_REF`){let t=e,n=this.callbackWrapperCache.get(t.id);if(n)return n;let r=(...e)=>{if(this.terminated)return vn();let n=`cb_req_`+Math.random().toString(36).substring(2),r=new Promise((r,i)=>{this.pendingCallbacks.set(n,{resolve:r,reject:i});let a=e.map(e=>{if(e instanceof AbortSignal){let t=`abort_`+Math.random().toString(36).substring(2),n={__type:`ABORT_SIGNAL_REF`,abortId:t,aborted:e.aborted};return e.aborted||e.addEventListener(`abort`,()=>{try{this.iframe.contentWindow?.postMessage({type:`ABORT_SIGNAL`,abortId:t},`*`)}catch{}},{once:!0}),n}return this.serialize(e)}),o={type:`INVOKE_CALLBACK`,id:t.id,reqId:n,args:a},s=this.collectTransferables(o);this.iframe.contentWindow?.postMessage(o,`*`,s)}),i=this.pendingCallbacks.get(n);return i&&(i.call=r),r};return this.callbackWrapperCache.set(t.id,r),r}if(e&&e.__type===`REMOTE_REF`){let t=e,n=this.instanceRegistry.get(t.id);if(n)return n;throw Error(`Instance not found or released`)}if(e&&typeof e==`object`&&e.constructor===Object){let n=null;for(let[r,i]of Object.entries(e))if(i&&i.__type===`ABORT_SIGNAL_REF`){n||={...e};let a=i,o=new AbortController;a.aborted?o.abort():this.abortControllers.set(a.abortId,o),t?.push(a.abortId),n[r]=o.signal}if(n)return n}return e})}replaceStreamsWithPorts(e){let t=[],n=[];if(!e||typeof e!=`object`)return{result:e,ports:t,cleanups:n};let r=e=>{if(!(e instanceof ReadableStream))return e;let r=new MessageChannel;t.push(r.port2);let i=e.getReader(),a=0,o=!1,s=!1,c=()=>{s=!0,r.port1.onmessage=null,r.port1.close(),this.activeStreamCleanups.delete(l)},l=()=>{i.cancel().catch(()=>{}),c()};this.activeStreamCleanups.add(l),n.push(l);let u=async()=>{if(!(o||s)){o=!0;try{for(;a>0&&!s;){a--;let{done:e,value:t}=await i.read();if(s)return;if(e){r.port1.postMessage({done:!0}),c();return}r.port1.postMessage({done:!1,value:t})}}catch(e){try{r.port1.postMessage({done:!0,error:e.message})}catch{}c()}finally{o=!1}}};return r.port1.onmessage=e=>{e.data?.cancel?(i.cancel(),c()):e.data?.pull&&(a++,u())},{__type:`STREAM_PORT`,portIndex:t.length-1}};if(e instanceof ReadableStream)return{result:r(e),ports:t,cleanups:n};if(e.constructor===Object){let i={};for(let t of Object.keys(e))i[t]=r(e[t]);return{result:i,ports:t,cleanups:n}}return{result:e,ports:t,cleanups:n}}reconstructStreamsFromPorts(e,t){if(!e||typeof e!=`object`)return e;let n=e=>{if(e?.__type!==`STREAM_PORT`||typeof e.portIndex!=`number`)return e;let n=t[e.portIndex];if(!n)throw Error(`Stream port at index ${e.portIndex} not received`);let r=this.activeStreamCleanups,i=null,a=()=>{i&&=(r.delete(i),null)};return new ReadableStream({start(e){n.onmessage=t=>{t.data.done?(t.data.error?e.error(Error(t.data.error)):e.close(),n.onmessage=null,n.close(),a()):e.enqueue(t.data.value)},i=()=>{e.error(Error(`Sandbox terminated`)),n.onmessage=null,n.close()},r.add(i)},pull(){n.postMessage({pull:!0})},cancel(){n.postMessage({cancel:!0}),n.onmessage=null,n.close(),a()}})};if(e.__type===`STREAM_PORT`)return n(e);if(e.constructor===Object){let t={};for(let r of Object.keys(e))t[r]=n(e[r]);return t}return e}closeActiveStreams(){for(let e of[...this.activeStreamCleanups])try{e()}catch{}this.activeStreamCleanups.clear()}run(e,t){e instanceof HTMLIFrameElement?this.iframe=e:(this.iframe=document.createElement(`iframe`),e.appendChild(this.iframe)),this.iframe.style.width=`100%`,this.iframe.style.height=`100%`,this.iframe.style.border=`none`,this.iframe.style.backgroundColor=`transparent`,this.iframe.setAttribute(`allowTransparency`,`true`),this.iframe.sandbox.add(`allow-scripts`),this.iframe.sandbox.add(`allow-modals`),this.iframe.sandbox.add(`allow-downloads`),this.iframe.setAttribute(`allow`,`screen-wake-lock`),this.iframe.setAttribute(`csp`,this.csp);let n=async e=>{if(e.source!==this.iframe.contentWindow)return;let t=e.data;if(t.type===`CALLBACK_RETURN`){let n=this.pendingCallbacks.get(t.reqId);if(n){if(t.error)n.reject(Error(t.error));else try{n.resolve(this.reconstructStreamsFromPorts(t.result,e.ports))}catch(e){n.reject(e)}this.pendingCallbacks.delete(t.reqId)}}else if(t.type===`ABORT_SIGNAL`){let e=this.abortControllers.get(t.abortId);e&&(e.abort(),this.abortControllers.delete(t.abortId))}else if(t.type===`RELEASE_INSTANCE`){if(t.id&&this.instanceRegistry.delete(t.id),Array.isArray(t.ids))for(let e of t.ids)this.instanceRegistry.delete(e)}else if(t.type===`CALL_ROOT`||t.type===`CALL_INSTANCE`){let e={type:`RESPONSE`,reqId:t.reqId};this.callsInFlight++;let n=[],r=[],i=[],a=()=>{for(let e of i)try{e()}catch{}i=[]};try{let a=this.deserializeArgs(t.args||[],n),o;if(t.type===`CALL_ROOT`){let e=this.apiFactory[t.method];if(typeof e!=`function`)throw Error(`API method ${t.method} not found`);o=await e(...a)}else{let e=this.instanceRegistry.get(t.id);if(!e)throw Error(`Instance not found or released`);if(typeof e[t.method]!=`function`)throw Error(`Method ${t.method} missing on instance`);o=await e[t.method](...a)}e.result=this.serialize(o);let{result:s,ports:c,cleanups:l}=this.replaceStreamsWithPorts(e.result);e.result=s,i=l,r=this.collectTransferables(e,c)}catch(t){a(),delete e.result,e.error=t?.message||String(t||`Host execution error`)}finally{for(let e of n)this.abortControllers.delete(e);this.callsInFlight--}try{this.iframe.contentWindow?.postMessage(e,`*`,r)}catch(e){a();try{this.iframe.contentWindow?.postMessage({type:`RESPONSE`,reqId:t.reqId,error:`Failed to post message to iframe: `+(e?.message||String(e||`Unknown error`))},`*`)}catch{}console.error(`Failed to post message to iframe:`,e)}}};return this.messageHandlerRef=n,window.addEventListener(`message`,this.messageHandlerRef),this.iframe.srcdoc=_n(this.csp,this.nonce,t),()=>{this.terminate()}}terminate(){this.terminated=!0,this.messageHandlerRef&&=(window.removeEventListener(`message`,this.messageHandlerRef),null),this.iframe&&(this.iframe instanceof HTMLIFrameElement&&on(this.iframe),this.iframe.remove()),this.closeActiveStreams(),this.instanceRegistry.clear();for(let e of this.pendingCallbacks.values())e.call?.catch(()=>{}),e.reject(Error(`Sandbox terminated`));this.pendingCallbacks.clear(),this.abortControllers.clear(),this.callbackWrapperCache.clear()}},bn=t(((e,t)=>{function n(e){return this.__data__.set(e,`__lodash_hash_undefined__`),this}t.exports=n})),xn=t(((e,t)=>{function n(e){return this.__data__.has(e)}t.exports=n})),Sn=t(((e,t)=>{var n=C(),r=bn(),i=xn();function a(e){var t=-1,r=e==null?0:e.length;for(this.__data__=new n;++t<r;)this.add(e[t])}a.prototype.add=a.prototype.push=r,a.prototype.has=i,t.exports=a})),Cn=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length;++n<r;)if(t(e[n],n,e))return!0;return!1}t.exports=n})),wn=t(((e,t)=>{function n(e,t){return e.has(t)}t.exports=n})),Tn=t(((e,t)=>{var n=Sn(),r=Cn(),i=wn(),a=1,o=2;function s(e,t,s,c,l,u){var d=s&a,f=e.length,p=t.length;if(f!=p&&!(d&&p>f))return!1;var m=u.get(e),h=u.get(t);if(m&&h)return m==t&&h==e;var g=-1,_=!0,v=s&o?new n:void 0;for(u.set(e,t),u.set(t,e);++g<f;){var y=e[g],b=t[g];if(c)var x=d?c(b,y,g,t,e,u):c(y,b,g,e,t,u);if(x!==void 0){if(x)continue;_=!1;break}if(v){if(!r(t,function(e,t){if(!i(v,t)&&(y===e||l(y,e,s,c,u)))return v.push(t)})){_=!1;break}}else if(!(y===b||l(y,b,s,c,u))){_=!1;break}}return u.delete(e),u.delete(t),_}t.exports=s})),En=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e,r){n[++t]=[r,e]}),n}t.exports=n})),Dn=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e){n[++t]=e}),n}t.exports=n})),On=t(((e,t)=>{var n=w(),r=g(),i=l(),a=Tn(),o=En(),s=Dn(),c=1,u=2,d=`[object Boolean]`,f=`[object Date]`,p=`[object Error]`,m=`[object Map]`,h=`[object Number]`,_=`[object RegExp]`,v=`[object Set]`,y=`[object String]`,b=`[object Symbol]`,x=`[object ArrayBuffer]`,S=`[object DataView]`,C=n?n.prototype:void 0,T=C?C.valueOf:void 0;function E(e,t,n,l,g,C,w){switch(n){case S:if(e.byteLength!=t.byteLength||e.byteOffset!=t.byteOffset)return!1;e=e.buffer,t=t.buffer;case x:return!(e.byteLength!=t.byteLength||!C(new r(e),new r(t)));case d:case f:case h:return i(+e,+t);case p:return e.name==t.name&&e.message==t.message;case _:case y:return e==t+``;case m:var E=o;case v:var D=l&c;if(E||=s,e.size!=t.size&&!D)return!1;var O=w.get(e);if(O)return O==t;l|=u,w.set(e,t);var k=a(E(e),E(t),l,g,C,w);return w.delete(e),k;case b:if(T)return T.call(e)==T.call(t)}return!1}t.exports=E})),kn=t(((e,t)=>{function n(e,t){for(var n=-1,r=t.length,i=e.length;++n<r;)e[i+n]=t[n];return e}t.exports=n})),An=t(((e,t)=>{var n=kn(),r=h();function i(e,t,i){var a=t(e);return r(e)?a:n(a,i(e))}t.exports=i})),jn=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length,i=0,a=[];++n<r;){var o=e[n];t(o,n,e)&&(a[i++]=o)}return a}t.exports=n})),Mn=t(((e,t)=>{function n(){return[]}t.exports=n})),Nn=t(((e,t)=>{var n=jn(),r=Mn(),i=Object.prototype.propertyIsEnumerable,a=Object.getOwnPropertySymbols;t.exports=a?function(e){return e==null?[]:(e=Object(e),n(a(e),function(t){return i.call(e,t)}))}:r})),Pn=t(((e,t)=>{t.exports=_()(Object.keys,Object)})),Fn=t(((e,t)=>{var n=b(),r=Pn(),i=Object.prototype.hasOwnProperty;function a(e){if(!n(e))return r(e);var t=[];for(var a in Object(e))i.call(e,a)&&a!=`constructor`&&t.push(a);return t}t.exports=a})),In=t(((e,t)=>{var n=p(),r=Fn(),i=m();function a(e){return i(e)?n(e):r(e)}t.exports=a})),Ln=t(((e,t)=>{var n=An(),r=Nn(),i=In();function a(e){return n(e,i,r)}t.exports=a})),Rn=t(((e,t)=>{var n=Ln(),r=1,i=Object.prototype.hasOwnProperty;function a(e,t,a,o,s,c){var l=a&r,u=n(e),d=u.length;if(d!=n(t).length&&!l)return!1;for(var f=d;f--;){var p=u[f];if(!(l?p in t:i.call(t,p)))return!1}var m=c.get(e),h=c.get(t);if(m&&h)return m==t&&h==e;var g=!0;c.set(e,t),c.set(t,e);for(var _=l;++f<d;){p=u[f];var v=e[p],y=t[p];if(o)var b=l?o(y,v,p,t,e,c):o(v,y,p,e,t,c);if(!(b===void 0?v===y||s(v,y,a,o,c):b)){g=!1;break}_||=p==`constructor`}if(g&&!_){var x=e.constructor,S=t.constructor;x!=S&&`constructor`in e&&`constructor`in t&&!(typeof x==`function`&&x instanceof x&&typeof S==`function`&&S instanceof S)&&(g=!1)}return c.delete(e),c.delete(t),g}t.exports=a})),zn=t(((e,t)=>{t.exports=f()(u(),`DataView`)})),Bn=t(((e,t)=>{t.exports=f()(u(),`Promise`)})),Vn=t(((e,t)=>{t.exports=f()(u(),`Set`)})),Hn=t(((e,t)=>{t.exports=f()(u(),`WeakMap`)})),Un=t(((e,t)=>{var n=zn(),r=E(),i=Bn(),a=Vn(),o=Hn(),s=c(),l=T(),u=`[object Map]`,d=`[object Object]`,f=`[object Promise]`,p=`[object Set]`,m=`[object WeakMap]`,h=`[object DataView]`,g=l(n),_=l(r),v=l(i),y=l(a),b=l(o),x=s;(n&&x(new n(new ArrayBuffer(1)))!=h||r&&x(new r)!=u||i&&x(i.resolve())!=f||a&&x(new a)!=p||o&&x(new o)!=m)&&(x=function(e){var t=s(e),n=t==d?e.constructor:void 0,r=n?l(n):``;if(r)switch(r){case g:return h;case _:return u;case v:return f;case y:return p;case b:return m}return t}),t.exports=x})),Wn=t(((e,t)=>{var n=d(),r=Tn(),i=On(),a=Rn(),o=Un(),s=h(),c=S(),l=y(),u=1,f=`[object Arguments]`,p=`[object Array]`,m=`[object Object]`,g=Object.prototype.hasOwnProperty;function _(e,t,d,h,_,v){var y=s(e),b=s(t),x=y?p:o(e),S=b?p:o(t);x=x==f?m:x,S=S==f?m:S;var C=x==m,w=S==m,T=x==S;if(T&&c(e)){if(!c(t))return!1;y=!0,C=!1}if(T&&!C)return v||=new n,y||l(e)?r(e,t,d,h,_,v):i(e,t,x,d,h,_,v);if(!(d&u)){var E=C&&g.call(e,`__wrapped__`),D=w&&g.call(t,`__wrapped__`);if(E||D){var O=E?e.value():e,k=D?t.value():t;return v||=new n,_(O,k,d,h,v)}}return T?(v||=new n,a(e,t,d,h,_,v)):!1}t.exports=_})),Gn=t(((e,t)=>{var n=Wn(),r=x();function i(e,t,a,o,s){return e===t?!0:e==null||t==null||!r(e)&&!r(t)?e!==e&&t!==t:n(e,t,a,o,i,s)}t.exports=i})),Kn=t(((e,t)=>{var n=Gn();function r(e,t){return n(e,t)}t.exports=r})),qn=[`name`,`lastDate`,`folderId`,`modules`],Jn=new Set([`id`,...qn,`_placeholder`,`_stub`,`isStreaming`,`activeStreamingDisplayOptimizationMode`]);function R(e){return!!e&&typeof e==`object`&&e._placeholder===!0}function Yn(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function Xn(e){let t={};for(let n of Object.keys(e))Jn.has(n)||(t[n]=e[n]);return JSON.stringify(t)}function Zn(e){return Yn(Xn(e))}function Qn(e){for(let t of Object.keys(e)){if(Jn.has(t))continue;let n=e[t];if(n!=null&&(t!==`message`&&t!==`localLore`||!Array.isArray(n)||n.length!==0)&&(t!==`note`||n!==``)&&(t!==`fmIndex`||n!==-1))return!1}return!0}function $n(e,t){for(let n of qn)n in t?e[n]=t[n]:n in e&&delete e[n]}function er(e,t={}){let n=t.cacheLimitBytes??100663296,r=new Map,i=0,a=new Map,o=new Map,s=(e,t)=>`${e}/${t}`;function c(e,t){let o=r.get(e);o&&(r.delete(e),i-=o.bytes),t.bytes<=n&&(r.set(e,t),i+=t.bytes);for(let[e,t]of r){if(i<=n)break;r.delete(e),i-=t.bytes}a.size>=8192&&!a.has(e)&&a.delete(a.keys().next().value),a.set(e,t.fp)}async function l(t,n,i){let a=s(t,i),l=r.get(a);if(l)return r.delete(a),r.set(a,l),l;let u=o.get(a);if(u)return u;let d=e(t,n,i).then(e=>{if(o.get(a)!==d||!e||!Array.isArray(e.message)||e.id&&e.id!==i)return null;e.id=i,e.isStreaming=!1,delete e._placeholder,delete e._stub;let t=Xn(e),n={body:e,fp:Yn(t),bytes:t.length*2};return c(a,n),n});o.set(a,d);try{return await d}finally{o.get(a)===d&&o.delete(a)}}function u(e,t){let n={...t};return $n(n,e),n.id=e.id,n}return{async loadChat(e,t,n){if(!n?.id)return null;let r=await l(e,t,n.id);return r?u(n,r.body):null},async fillChats(e,t,n={}){let i={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e)||!t)return i;let o=n.loadBudgetBytes??1/0,c=Math.max(1,n.concurrency??6),d=[];for(let n=0;n<e.length;n++){let o=e[n];if(!R(o)||!o.id)continue;let c=r.get(s(t,o.id));c?(r.delete(s(t,o.id)),r.set(s(t,o.id),c),e[n]=u(o,c.body),a.set(s(t,o.id),c.fp),i.filled++):d.push(n)}let f=0;await Promise.all(Array.from({length:Math.min(c,d.length)},async()=>{for(;f<d.length;){if(i.loadedBytes>=o)return;let n=d[f++],r=e[n];try{let a=await l(t,n,r.id);a&&(e[n]=u(r,a.body),i.filled++,i.loadedBytes+=a.bytes)}catch(e){console.warn(`[plugin] failed to load a chat for a plugin copy`,e)}}}));for(let t of e)R(t)&&i.left++;return i},handedOutFingerprint(e,t){return a.get(s(e,t))},invalidate(e,t){if(e===void 0){r.clear(),o.clear(),i=0,a.clear();return}let n=t===void 0?`${e}/`:s(e,t);for(let e of o.keys())(t===void 0?e.startsWith(n):e===n)&&o.delete(e);for(let[e,a]of r)(t===void 0?e.startsWith(n):e===n)&&(r.delete(e),i-=a.bytes);for(let e of[...a.keys()])(t===void 0?e.startsWith(n):e===n)&&a.delete(e)},stats(){return{entries:r.size,bytes:i,handedOut:a.size}}}}function tr(e,t,n){if(!t)return{chat:e,outcome:`new`};let r=R(t);if(R(e))return Qn(e)||console.warn(`[plugin] edits to the body of a chat that was not loaded were ignored; read it with getChatFromIndex first`),$n(t,e),{chat:t,outcome:`unchanged`};if(t.id&&n.isGenerating?.(t.id))return!r&&n.equal(e,t)?{chat:t,outcome:`unchanged`}:{chat:t,outcome:`deferred`};if(r){let r=t.id?n.hydrator.handedOutFingerprint(n.chaId,t.id):void 0;return r!==void 0&&r===Zn(e)?($n(t,e),{chat:t,outcome:`unchanged`}):r===void 0&&(!Array.isArray(e.message)||e.message.length===0)?(console.warn(`[plugin] a chat that was not loaded was written back without messages — kept the stored chat (read it with getChatFromIndex first)`),{chat:t,outcome:`refused`}):(!e.id&&t.id&&(e.id=t.id),delete e._placeholder,{chat:e,outcome:`changed`})}return n.equal(e,t)?{chat:t,outcome:`unchanged`}:(!e.id&&t.id&&(e.id=t.id),{chat:e,outcome:`changed`})}function nr(e,t,n){let r=new Map;for(let e of t??[])e?.id&&!r.has(e.id)&&r.set(e.id,e);let i=new Set,a=[],o=[];for(let t of e){if(!t||typeof t!=`object`){a.push(t);continue}let e=t.id&&!i.has(t.id)?r.get(t.id):void 0;t.id&&i.add(t.id);let{chat:s,outcome:c}=e?tr(t,e,n):{chat:t,outcome:`new`};a.push(s),o.push({chatId:t.id,outcome:c,incoming:t})}return{chats:a,entries:o}}function rr(e){return e?.chatId?`id:${e.chatId}`:`v:${e?.role}\u0000${e?.time??``}\u0000${e?.data??``}`}function ir(e,t,n,r=6e4){let i=t.filter(e=>typeof e?.time==`number`&&e.time>=n-r);if(i.length===0)return e;let a=new Map(i.map(e=>[rr(e),e])),o=new Set,s=e.map(e=>{let t=rr(e),n=a.get(t);return n?(o.add(t),n):e});for(let e of i)o.has(rr(e))||s.push(e);return s}var ar=e(Kn(),1),z=er((e,t,n)=>Xe(e,t,n),{cacheLimitBytes:(Be?32:96)*1024*1024});typeof window<`u`&&window.addEventListener(`risu-sync-data-arrived`,()=>z.invalidate());var or=50331648;async function sr(e){return!e?.chaId||!Array.isArray(e.chats)||await z.fillChats(e.chats,e.chaId,{concurrency:Be?2:6}),e}async function cr(e){let t={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e.characters))return t;let n=j.db.characters?.[r(M)]?.chaId,i=[...e.characters].sort((e,t)=>Number(t?.chaId===n)-Number(e?.chaId===n));for(let e of i){if(!e?.chaId||!Array.isArray(e.chats))continue;let r=!!n&&e.chaId===n,i=await z.fillChats(e.chats,e.chaId,{concurrency:Be?2:6,loadBudgetBytes:r?void 0:Math.max(0,or-t.loadedBytes)});t.filled+=i.filled,t.left+=i.left,t.loadedBytes+=i.loadedBytes}return t.left>0&&console.warn(`[plugin] getDatabase(): ${t.left} chat(s) were not loaded (over the ${or/1024/1024}MB read budget) and keep _placeholder: true — read them with getChatFromIndex`),t}async function lr(e,t,n){return z.loadChat(e,t,n)}function ur(e){return{chaId:e,hydrator:z,isGenerating:e=>Pe(je(e)),equal:(e,t)=>(0,ar.default)(e,t)}}function dr(e,t){if(e!==r(M))return!1;let n=j.db.characters?.[e];return!!t&&n?.chats?.[n.chatPage]?.id===t}function fr(e){return(j.db.characters??[]).findIndex(t=>t?.chaId===e)}function pr(e,t,n){for(let n of t)n.chatId&&(n.outcome===`changed`||n.outcome===`new`?(z.invalidate(e,n.chatId),lt(e,n.chatId)):n.outcome===`deferred`&&br(e,n.chatId,n.incoming).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)}));n.trackCharacter&&dt(e),ut()}function mr(e,t){if(!e||typeof e!=`object`||!Array.isArray(e.chats)||!t?.chaId||e.chaId!==void 0&&e.chaId!==t.chaId)return[];let{chats:n,entries:r}=nr(e.chats,t.chats,ur(t.chaId));return e.chats=n.map(e=>e&&typeof e==`object`&&!R(e)?Ve(e):e),r}function hr(e,t){if(!e)return;let n=fr(e);pr(e,t,{trackCharacter:n!==-1&&n!==r(M)})}function gr(e,t){let n=j.db.characters?.[e];if(!n)return;let r=mr(t,n);j.db.characters[e]=t,hr(j.db.characters[e]?.chaId??n.chaId,r)}function _r(e){if(!Array.isArray(e))return()=>{};let t=new Map;for(let e of j.db.characters??[])e?.chaId&&!t.has(e.chaId)&&t.set(e.chaId,e);let n=[];for(let r of e){let e=r?.chaId?t.get(r.chaId):void 0;e&&r!==e&&n.push({chaId:e.chaId,entries:mr(r,e)})}return()=>{for(let{chaId:e,entries:t}of n)hr(e,t)}}var vr=9e5;function yr(e){return new Promise(t=>{let n,r=!1,i=e=>{r||(r=!0,clearTimeout(a),queueMicrotask(()=>n?.()),t(e))},a=setTimeout(()=>i(!1),vr);n=Me.subscribe(O(`plugin-chat-wait-generation`,t=>{t.has(e)||i(!0)}))})}async function br(e,t,n){let i=je(t),a=r(Me).get(i)?.startedAt??Date.now();if(Pe(i)&&Oe()){if(Oe(i)&&!Ne(i)){Sr(e,t,n,a);return}xr(e,t,n,i,a).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)})}else await xr(e,t,n,i,a)}async function xr(e,t,n,r,i){for(let e=0;e<8&&Pe(r);e++){if(!await yr(r))throw Error(`chat is still generating; the plugin write was dropped`);await Promise.resolve()}Sr(e,t,n,i)}function Sr(e,t,i,a){let o=fr(e);if(o===-1)return;let s=j.db.characters[o],c=(s.chats??[]).findIndex(e=>e?.id===t);if(c===-1)return;let l=s.chats[c],u={...i,id:t};R(l)||(u.message=ir(Array.isArray(i.message)?i.message:[],n(l.message??[]),a));let{chat:d,outcome:f}=tr(u,l,{...ur(e),isGenerating:()=>!1});(f===`changed`||f===`new`)&&(s.chats[c]=Ve(d)),pr(e,[{chatId:t,outcome:f,incoming:u}],{trackCharacter:o!==r(M)})}async function Cr(e,t,i){Le();let a=j.db.characters?.[e],o=a?.chats?.[t];if(!a||!o||!i||typeof i!=`object`)return;!i.id&&o.id&&(i.id=o.id);let s=a.chaId,c=i.id===o.id;if(R(i)){if(!c||!Qn(i))throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);$n(o,i),pr(s,[],{trackCharacter:e!==r(M)});return}let{chat:l,outcome:u}=tr(i,c?o:void 0,ur(s));if(u===`refused`)throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);if(u===`deferred`){await br(s,o.id,i);return}if(u===`unchanged`){pr(s,[],{trackCharacter:e!==r(M)});return}a.chats[t]=Ve(l);let d=a.chats[t];!c&&o.id&&z.invalidate(s,o.id),d.id&&z.invalidate(s,d.id),!dr(e,d.id)&&d.id&&await Ze(s,t,d.id,n(d)),pr(s,[],{trackCharacter:e!==r(M)})}function wr(e,t,n){return async(r,i)=>{let a=t.begin(),o=n.begin(i),s=()=>{a.end(),o()};i?.addEventListener(`abort`,s,{once:!0});try{let t=await e(r,i);return o(),t&&t.content instanceof ReadableStream?{...t,content:a.wrapContent(t.content)}:(i?.removeEventListener(`abort`,s),a.end(),t)}catch(e){throw i?.removeEventListener(`abort`,s),o(),a.end(),e}}}function Tr(e,t){let n=e.fetchStarted();return t().then(e=>(n(e?.status),e))}var Er=3e3,Dr=1e4;function Or(e){let t=(e.headers?.get?.(`content-type`)??``).toLowerCase();return t.includes(`text/event-stream`)||t.includes(`ndjson`)}function kr(){let e=`The plugin left this response open after its reply ended; closed by RisuPost.`;try{return new DOMException(e,`AbortError`)}catch{let t=Error(e);return t.name=`AbortError`,t}}function Ar(e=Er,t=Dr,n=Date.now){let r=0,i=new Set,a,o=e=>{a!==void 0&&clearTimeout(a),a=setTimeout(s,e)};function s(){if(a=void 0,r>0)return;let e=n(),s=1/0;for(let n of[...i]){let r=e-n.lastChunkAt;r<t?s=Math.min(s,t-r):(i.delete(n),n.close())}i.size>0&&s!==1/0&&o(Math.max(s,50))}let c=()=>{r=Math.max(0,r-1),!(r>0||i.size===0)&&o(e)};return{begin(){r++,a!==void 0&&(clearTimeout(a),a=void 0);let e=!1,t=()=>{e||(e=!0,c())};return{end:t,wrapContent(e){let n=e.getReader();return new ReadableStream({async pull(e){try{let r=await n.read();r.done?(t(),e.close()):e.enqueue(r.value)}catch(n){t(),e.error(n)}},cancel(e){return t(),n.cancel(e)}})}}},active:()=>r,openCount:()=>i.size,track(t,s){if(!s||!(t instanceof Response)||!t.body||!Or(t))return t;let c=t.body.getReader(),l=!1,u,d={lastChunkAt:n(),close(){if(!l){l=!0;try{u?.error(kr())}catch{}c.cancel().catch(()=>{})}}},f=()=>{l=!0,i.delete(d)};i.add(d),r===0&&a===void 0&&o(e);let p=new ReadableStream({start(e){u=e},async pull(e){try{let t=await c.read();if(l)return;t.done?(f(),e.close()):(d.lastChunkAt=n(),e.enqueue(t.value))}catch(t){if(l)return;f();try{e.error(t)}catch{}}},cancel(e){return f(),c.cancel(e)}},{highWaterMark:0});return new Response(p,{status:t.status,statusText:t.statusText,headers:t.headers})}}}function jr(e){if(typeof e!=`string`||!e)return``;try{let t=new URL(e);if(t.origin&&t.origin!==`null`)return t.origin+t.pathname}catch{}return e.split(/[?#]/,1)[0]}var Mr=`plugin-storage/`,Nr=67108864,Pr=3,Fr=500,Ir=3e4,Lr=new TextEncoder,Rr=new TextDecoder;function zr(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}var B=new Map;function Br(e,t){let n=q(e);return n?n.op===`set`&&n.hash===t:!W.has(e)&&B.get(e)===t}var V=new Map,Vr=null,H=new Map,Hr=0,Ur=Nr,U=!1,Wr=null,W=new Set,Gr=0,Kr=null,G=new Set,K=new Map,qr=new Map,Jr=new Set;function q(e){let t=K.get(e);return t?.length?t[t.length-1].op:qr.get(e)}function Yr(e){return Mr+Ot(e)}function Xr(){if(!U)for(let[e,t]of H){if(Hr<=Ur)break;H.delete(e),Hr-=t.bytes}}function Zr(e,t,n,r){B.set(e,r);let i=H.get(e);i&&(H.delete(e),Hr-=i.bytes),!(!U&&n>Ur)&&(H.set(e,{value:t,bytes:n,hash:r}),Hr+=n,Xr())}function Qr(e){let t=H.get(e);t&&(H.delete(e),Hr-=t.bytes)}function $r(e){let t=H.get(e);if(t)return H.delete(e),H.set(e,t),t}async function ei(){await P.Init();let e=await P.getPluginStorageIndex(),t=new Map;for(let n of e.entries??[])typeof n?.key==`string`&&t.set(n.key,n.size??0);for(let e of new Set([...K.keys(),...qr.keys()])){let n=q(e);n&&(n.op===`set`?t.set(e,n.bytes.length):t.delete(e))}V=t,Gr=Date.now()}function J(){return Vr||=ei().catch(e=>{throw Vr=null,e}),Vr}async function ti(){return Kr||(Kr=(async()=>{Vr=null,await J(),W=new Set;for(let e of[...H.keys()])!V.has(e)&&!q(e)&&Qr(e);for(let e of[...B.keys()])!V.has(e)&&!q(e)&&B.delete(e);for(let e of[...G])V.has(e)||G.delete(e);U&&await vi()})().finally(()=>{Kr=null}),Kr)}function ni(){Vr&&!Kr&&(Date.now()-Gr<Ir||ti().catch(e=>console.warn(`[pluginStorage] background index refresh failed`,e)))}async function ri(e){await J();let t=$r(e),n=q(e);if(n){if(n.op===`remove`)return null;if(t&&t.hash===n.hash)return t.value;try{return JSON.parse(Rr.decode(n.bytes))}catch(t){return console.warn(`[pluginStorage] unparseable pending value for "${e}"`,t),null}}if(t)return t.value;if(W.has(e))return null;let r=await P.getItem(Yr(e));if(!r||r.length===0)return V.delete(e),B.delete(e),null;let i,a=Rr.decode(r);try{i=JSON.parse(a)}catch(t){return console.warn(`[pluginStorage] unparseable value for "${e}" — treating as missing`,t),V.delete(e),G.add(e),null}return G.delete(e),V.set(e,r.length),Zr(e,i,r.length,zr(a)),i}function ii(e,t){return t.op===`set`?P.setItem(Yr(e),t.bytes).then(()=>{}):P.removeItem(Yr(e))}async function ai(e){for(;;){let t=K.get(e);if(!t?.length)break;let n=t.splice(0),r=n[n.length-1],i=n.some(e=>e.sync)?Pr:1,a=1;for(;;){if(t.length){t.unshift(...n);break}qr.set(e,r.op);try{await ii(e,r.op),qr.delete(e);for(let e of n)e.resolve(e!==r);break}catch(t){if(qr.delete(e),a>=i){let i=r.op.op===`set`?`write`:`remove`;console.error(`[pluginStorage] ${i} "${e}" failed after ${a} attempts`,t),n.some(e=>e.sync)&&Ye(`Plugin storage ${i} failed for "${e}": ${t instanceof Error?t.message:String(t)}`);for(let e of n)e.reject(t);break}await new Promise(e=>setTimeout(e,Fr*a)),a++}}}K.delete(e),Jr.delete(e)}function oi(e,t,n){return new Promise((r,i)=>{let a=K.get(e);a||K.set(e,a=[]),a.push({op:t,sync:n,resolve:r,reject:i}),Jr.has(e)||(Jr.add(e),ai(e))})}async function si(e,t){if(t===void 0)return ci(e);await J();let n=JSON.stringify(t),r=Lr.encode(n),i=zr(n);Br(e,i)?Zr(e,t,r.length,i):await oi(e,{op:`set`,bytes:r,hash:i},!1)||(G.delete(e),V.set(e,r.length),W.delete(e),Zr(e,t,r.length,i))}async function ci(e){await J(),(!V.has(e)&&W.has(e)||!await oi(e,{op:`remove`},!1))&&(V.delete(e),W.add(e),Qr(e),B.delete(e))}async function li(){await J();for(let e of[...V.keys()])await ci(e)}function ui(){return ni(),[...V.keys()]}function di(e){return ui()[e]??null}function fi(){return ni(),V.size}function pi(){let e=0;for(let t of V.values())e+=t;return e}function mi(e){return V.get(e)}function hi(e){return V.has(e)}async function gi(){await P.getPluginStorageAll((e,t)=>{_i(e,t)})}function _i(e,t){if(H.has(e)||q(e)||W.has(e))return;let n;try{n=JSON.parse(t)}catch(t){console.warn(`[pluginStorage] unparseable value for "${e}" — treating as missing`,t),V.delete(e),G.add(e);return}G.delete(e);let r=Lr.encode(t).length;return V.set(e,r),Zr(e,n,r,zr(t)),n}async function vi(){let e=[...V.keys()].filter(e=>!H.has(e)&&!G.has(e));for(let t=0;t<e.length;t+=8)await Promise.all(e.slice(t,t+8).map(e=>ri(e)))}function yi(){return Wr||=(async()=>{await J(),U=!0;try{await gi()}catch(e){console.warn(`[pluginStorage] bulk preload failed, reading keys one by one`,e)}await vi()})().catch(e=>{throw Wr=null,U=!1,e}),Wr}async function bi(){await ti();let e={},t=(t,n)=>{n!=null&&Object.defineProperty(e,t,{value:n,enumerable:!0,writable:!0,configurable:!0})};try{await P.getPluginStorageAll((e,n)=>{t(e,_i(e,n))})}catch(e){console.warn(`[pluginStorage] bulk snapshot failed, reading keys one by one`,e)}let n=[...V.keys()].filter(t=>!Object.prototype.hasOwnProperty.call(e,t));for(let e=0;e<n.length;e+=8){let r=n.slice(e,e+8),i=await Promise.all(r.map(e=>ri(e)));r.forEach((e,n)=>t(e,i[n]))}return e}function xi(e){let t=$r(e);return t?t.value:(!U&&V.has(e)&&console.warn(`[pluginStorage] sync read of "${e}" before preload — returning null`),null)}function Si(e,t){oi(e,t,!0).catch(()=>{})}function Ci(e,t){if(t===void 0)return wi(e);let n=JSON.stringify(t),r=Lr.encode(n),i=zr(n);Br(e,i)?Zr(e,t,r.length,i):(G.delete(e),V.set(e,r.length),W.delete(e),Zr(e,t,r.length,i),Si(e,{op:`set`,bytes:r,hash:i}))}function wi(e){let t=V.delete(e);Qr(e),B.delete(e),W.add(e),(t||q(e))&&Si(e,{op:`remove`})}function Ti(){for(let e of[...V.keys()])wi(e)}function Ei(e){let t=e.now??(()=>Date.now()),n=new Map;function r(r){if(n.has(r))return;let i=t(),a=null,o=null,s=!1,c=()=>{s=!0,o&&clearTimeout(o),o=null,n.get(r)===c&&n.delete(r)},l=()=>{if(o=null,s)return;let n=t(),u=n-i<3e4&&e.busy(r);e.live()||u?a=null:a===null&&(a=n),a!==null&&n-a>=2e3?(c(),Promise.resolve().then(()=>e.restart(r)).catch(e=>{console.error(`[RisuAI Plugin: ${r}] Restart after back failed:`,e)})):o=setTimeout(l,250)};n.set(r,c),l()}function i(e){n.get(e)?.()}return{schedule:r,cancel:i,pending:e=>n.has(e)}}var Di=67108864,Y=new Map,Oi=0;function ki(e){let t=Y.get(e);if(t)return Y.delete(e),Y.set(e,t),t.items;let n=bt(e);return n&&Mi(e,n),n??void 0}var Ai=Symbol(`risu.plugin.hydrated`);function ji(e,t){Object.defineProperty(e,Ai,{value:t,enumerable:!1,configurable:!0,writable:!0})}function Mi(e,t){let n=0;for(let e of t)for(let t of e)n+=t.length*2;if(n>Di)return;let r=Y.get(e);r&&(Y.delete(e),Oi-=r.bytes),Y.set(e,{items:t,bytes:n}),Oi+=n;for(let[e,t]of Y){if(Oi<=Di)break;Y.delete(e),Oi-=t.bytes}}async function Ni(e){let t=ki(e.id);if(t)return t;let n=await _t(e);return Mi(e.id,n),n}var Pi=4096,Fi=new Map;function Ii(e){let t=2166136261,n=16777619,r=e.map(e=>e.join(`\0`)).join(``);for(let e=0;e<r.length;e++){let i=r.charCodeAt(e);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function Li(e,t){Fi.size>=Pi&&Fi.delete(Fi.keys().next().value),Fi.set(e,Ii(t))}function Ri(e,t){let n=Fi.get(e.id);if(n!==void 0)return n===Ii(t);let r=ki(e.id);return!!r&&Hi(r,t)}function zi(e,t,n,r,i){if(Ri(e,n))return`restore`;let a=t[Ai];return a!==void 0&&a!==e.id?(console.warn(`[plugin] ${i} asset list was written from a stale read (manifest ${a} → ${e.id}) — keeping the stored manifest, discarding the write`),`discard`):a===e.id||!r&&Fi.has(e.id)?`inline`:(console.warn(`[plugin] ${i} asset list was written from a lazy (never hydrated) read — keeping the stored manifest, discarding the write`),`discard`)}async function Bi(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;try{let t=await Ni(e.additionalAssetManifest);Li(e.additionalAssetManifest.id,t),ji(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest}catch(e){console.warn(`[plugin] failed to load character assets for plugin snapshot`,e)}return e}function Vi(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;let t=ki(e.additionalAssetManifest.id);return t&&(Li(e.additionalAssetManifest.id,t),ji(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest),e}function Hi(e,t){if(e.length!==t.length)return!1;for(let n=0;n<e.length;n++){let r=e[n],i=t[n];if(r.length!==i.length)return!1;for(let e=0;e<r.length;e++)if(r[e]!==i[e])return!1}return!0}function Ui(e,t){let n=t?.additionalAssetManifest;return!e||!n||!Array.isArray(e.additionalAssets)||(zi(n,e,e.additionalAssets,!!e.additionalAssetManifest,`character`)===`inline`?delete e.additionalAssetManifest:(delete e.additionalAssets,e.additionalAssetManifest=n)),e}async function Wi(e){if(!e||Array.isArray(e.assets)||!e.assetManifest)return e;try{let t=await Ni(e.assetManifest);Li(e.assetManifest.id,t),ji(e,e.assetManifest.id),e.assets=t.map(e=>[...e]),delete e.assetManifest}catch(e){console.warn(`[plugin] failed to load module assets for plugin snapshot`,e)}return e}async function Gi(e){let t=[...Array.isArray(e.modules)?e.modules:[],...Array.isArray(e.personas)?e.personas.map(e=>e?.embeddedModule):[]],n=Array.isArray(e.characters)?e.characters:[];await Promise.all([...t.map(e=>Wi(e)),...n.map(e=>Bi(e))])}function Ki(e,t){let n=t?.assetManifest;return!e||!n||!Array.isArray(e.assets)||(zi(n,e,e.assets,!!e.assetManifest,`module`)===`inline`?delete e.assetManifest:(delete e.assets,e.assetManifest=n)),e}function qi(e,t,n){if(!Array.isArray(t)||!n)return t;if(e===`characters`){let e=new Map((n.characters??[]).map(e=>[e?.chaId,e]));for(let n of t)n&&n.chaId!==void 0&&Ui(n,e.get(n.chaId))}else if(e===`modules`){let e=new Map((n.modules??[]).map(e=>[e?.id,e]));for(let n of t)n&&Ki(n,e.get(n.id))}else if(e===`personas`){let e=new Map((n.personas??[]).map(e=>[e?.id,e]));t.forEach((t,r)=>{let i=(t?.id===void 0?void 0:e.get(t.id))??n.personas?.[r];t?.embeddedModule&&i?.embeddedModule&&Ki(t.embeddedModule,i.embeddedModule)})}return t}var Ji=`pluginCustomStorage`;function Yi(){return new Proxy({},{get(e,t){if(typeof t==`string`)return xi(t)??void 0},set(e,t,n){return typeof t==`string`&&Ci(t,n),!0},deleteProperty(e,t){return typeof t==`string`&&wi(t),!0},has(e,t){return typeof t==`string`&&hi(t)},ownKeys(){return ui()},getOwnPropertyDescriptor(e,t){if(typeof t==`string`&&hi(t))return{value:xi(t)??void 0,writable:!0,enumerable:!0,configurable:!0}}})}function Xi(e){if(e&&typeof e==`object`)for(let[t,n]of Object.entries(e))Ci(t,n)}function Zi(e){return e?.nodeOnlyFullStorageAccess===!0}function Qi(e,t){return e===`pluginCustomStorage`&&(Xi(t),!0)}async function $i(e,t,n){let r=await t(e),i=[...n.get()];for(let e of r){let t=i.findIndex(t=>t.name===e.name);t===-1?i.push(e):i[t]=e}n.set(i)}i();var ea=new Map,X=[],ta=class e{#e;#t;pluginName;__classType=`REMOTE_REQUIRED`;constructor(e,t=``,n){if(e.getAttribute(`freezed`))throw Error(`This element cannot be accessed by SafeELement`);this.#e=e,this.#t=n??e,this.pluginName=t}appendChild(e){this.#e.appendChild(e.#e)}removeChild(e){this.#e.removeChild(e.#e)}replaceChild(e,t){this.#e.replaceChild(e.#e,t.#e)}replaceWith(e){this.#e.replaceWith(e.#e)}cloneNode(t=!1){let n=this.#e.cloneNode(t);return new e(n,this.pluginName)}prepend(e){this.#e.prepend(e.#e)}remove(){this.#e.remove()}innerText(){return this.#e.innerText}textContent(){return this.#e.textContent}setTextContent(e){this.#e.textContent=e}setInnerText(e){this.#e.innerText=e}setAttribute(e,t){if(!e.startsWith(`x-`))throw Error(`Can only set attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);this.#e.setAttribute(e,t)}getAttribute(e){if(!e.startsWith(`x-`))throw Error(`Can only get attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);return this.#e.getAttribute(e)}setStyle(e,t){this.#e.style[e]=t}getStyle(e){return this.#e.style[e]}getStyleAttribute(){return this.#e.getAttribute(`style`)||``}setStyleAttribute(e){this.#e.setAttribute(`style`,e)}addClass(e){this.#e.classList.add(e)}removeClass(e){this.#e.classList.remove(e)}setClassName(e){this.#e.className=e}getClassName(){return this.#e.className}hasClass(e){return this.#e.classList.contains(e)}focus(){this.#e.focus()}getChildren(){let t=[];return this.#e.childNodes.forEach(n=>{n instanceof HTMLElement&&t.push(new e(n,this.pluginName))}),new ra(t)}getParent(){return this.#e.parentElement?new e(this.#e.parentElement,this.pluginName):null}getInnerHTML(){return this.#e.innerHTML}getOuterHTML(){return this.#e.outerHTML}clientHeight(){return this.#e.clientHeight}clientWidth(){return this.#e.clientWidth}clientTop(){return this.#e.clientTop}clientLeft(){return this.#e.clientLeft}nodeName(){return this.#e.nodeName}nodeType(){return this.#e.nodeType}querySelectorAll(t){let n=this.#e.querySelectorAll(t),r=[];return n.forEach(t=>{t instanceof HTMLElement&&r.push(new e(t,this.pluginName))}),new ra(r)}querySelector(t){let n=this.#e.querySelector(t);return n instanceof HTMLElement?new e(n,this.pluginName):null}getElementById(e){return this.querySelector(`#`+e)}getElementsByClassName(e){return this.querySelectorAll(`.`+e)}getClientRects(){return this.#e.getClientRects()}getBoundingClientRect(){return this.#e.getBoundingClientRect()}setInnerHTML(e){let t=de.sanitize(e);this.#e.innerHTML=t}setOuterHTML(e){let t=de.sanitize(e);this.#e.outerHTML=t}scrollIntoView(e){this.#e.scrollIntoView(e)}#n=new Map;async addEventListener(e,t,n){let r=typeof n==`boolean`?{capture:n}:n||{};e===`wheel`&&(r={...r,passive:!0});let i=[`click`,`dblclick`,`contextmenu`,`mousedown`,`mouseup`,`mousemove`,`mouseover`,`mouseleave`,`pointercancel`,`pointerdown`,`pointerenter`,`pointerleave`,`pointermove`,`pointerout`,`pointerover`,`pointerup`,`scroll`,`scrollend`,`wheel`],a=[`keydown`,`keyup`,`keypress`],o=He(),s=e=>e instanceof MouseEvent?{type:e.type,clientX:e.clientX,clientY:e.clientY,button:e.button,buttons:e.buttons,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:e instanceof KeyboardEvent?{type:e.type,key:e.key,code:e.code,repeat:e.repeat,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:{type:e.type};if(i.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{t(s(e))},options:r};return this.#n.set(o,n),X.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}if(a.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{let n=0;try{n=crypto.getRandomValues(new Uint32Array(1))[0]/100%100}catch{}setTimeout(()=>{t(s(e))},n)},options:r};return this.#n.set(o,n),X.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}throw Error(`Event listener of type '${e}' is not allowed for security reasons.`)}removeEventListener(e,t,n){let r=this.#n.get(t);if(r){r.eventTarget.removeEventListener(r.type,r.listener,r.options);let e=X.indexOf(r);e!==-1&&X.splice(e,1),this.#n.delete(t)}}matches(e){return this.#e.matches(e)}},na=class extends ta{__classType=`REMOTE_REQUIRED`;constructor(e,t=``){super(e.documentElement,t,e)}createElement(e){return Nt.includes(e.toLowerCase())||(console.warn(`Creation of <${e}> elements is restricted. Creating a <div> instead.`),e=`div`),e.toLowerCase()===`a`&&console.warn(`<a> can be created but href attribute cannot be set directly for security reasons. Use .createAnchorElement(href: string) to create safe anchor elements.`),new ta(document.createElement(e),this.pluginName)}createAnchorElement(e){let t=document.createElement(`a`);try{let n=new URL(e);if(n.protocol!==`http:`&&n.protocol!==`https:`)throw Error(`Invalid protocol`);t.setAttribute(`href`,n.toString())}catch{console.warn(`Invalid URL provided for anchor element: ${e}. Setting href to '#' instead.`),t.setAttribute(`href`,`#`)}return new ta(t,this.pluginName)}},ra=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e=[]){this.#e=e}at(e){return this.#e.at(e)}length(){return this.#e.length}push(e){this.#e.push(e)}},ia=class{__classType=`REMOTE_REQUIRED`;#e;#t;#n;#r;constructor(e,t,n,r){this.#e=e,this.#t=t,this.#n=new ra(n),this.#r=new ra(r)}getType(){return this.#e}getTarget(){return this.#t}getAddedNodes(){return this.#n}getRemovedNodes(){return this.#r}},aa=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e,t=``){this.#e=new MutationObserver(n=>{let r=n.map(e=>{let n=e=>{let n=[];return e.forEach(e=>{e instanceof HTMLElement&&n.push(new ta(e,t))}),n};return{type:e.type,target:new ta(e.target,t),addedNodes:n(e.addedNodes),removedNodes:n(e.removedNodes)}}),i=new ra([]);for(let e of r)i.push(new ia(e.type,e.target,e.addedNodes,e.removedNodes));e(i)})}observe(e,t){let n=He();e.setAttribute(`x-identifier`,n);let r=document.querySelector(`[x-identifier="${n}"]`);r&&(this.#e.observe(r,t),e.setAttribute(`x-identifier`,``))}disconnect(){this.#e.disconnect()}},oa=new Map,Z=(e,t)=>{oa.has(e)||oa.set(e,[]),oa.get(e)?.push(t)},sa=(e,t)=>()=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)},ca=e=>{let t=A.findIndex(t=>t.id===e);t!==-1&&A.splice(t,1)},la=e=>{for(let t=A.length-1;t>=0;t--)A[t].pluginName===e&&A.splice(t,1)},ua=async e=>{let t=oa.get(e),n=Q.find(t=>t.name===e);if(n){let t=Q.findIndex(t=>t.name===e);t!==-1&&Q.splice(t,1)}if(t){oa.delete(e);let n=[];for(let r of t)try{let e=r();e instanceof Promise&&n.push(e)}catch(t){console.error(`Error in unload callback for plugin ${e}:`,t)}n.length>0&&await Promise.any([Promise.allSettled(n),tt(1e3)])}for(let t=X.length-1;t>=0;t--){let n=X[t];n.pluginName===e&&(n.eventTarget.removeEventListener(n.type,n.listener,n.options),X.splice(t,1))}try{n?.host?.terminate()}catch(t){console.error(`Error terminating plugin ${e}:`,t)}},da=`cache/plugin-permissions/state.json`,fa=!1,pa=e=>new Promise(t=>{let n=!1,r,i=()=>{n||(n=!0,r?.(),e.removeEventListener(`abort`,i),t())};e.addEventListener(`abort`,i),r=ee.subscribe(O(`plugin-permission-wait-alert`,e=>{e.type===`none`&&i()})),n&&r()}),ma=Te({read:()=>Tt(da),write:e=>Et(da,e),remove:()=>kt(da),prompt:async e=>{let{default:t}=await a(async()=>{let{default:e}=await import(`./PluginPermissionDialog-CF6pBTQa.js`);return{default:e}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16])),{default:n}=await a(async()=>{let{default:e}=await import(`./GuardedRoot-BNonI0mU.js`);return{default:e}},__vite__mapDeps([17,18,1,2,3,12,4,5,8,9]));if(await pa(e.signal),e.signal.aborted)return null;fa=!0,va();try{return await new Promise(r=>{let i=!1,a=e=>{i||(i=!0,dn(null),r(e),setTimeout(()=>{o(c)},300))},c=s(n,{target:document.body,props:{component:t,props:{prompt:e,onDone:a},where:`plugin-permission`,onfail:()=>{i||(i=!0,dn(null),r(null))},ondismiss:()=>{o(c)}}});dn(()=>a(null))})}finally{dn(null),fa=!1,va()}},onDenied:e=>qe(v.pluginPermissionDenyGuide.replace(`{}`,e.join(`", "`)))});typeof window<`u`&&window.addEventListener(`pagehide`,()=>ma.cancelAll());var ha=!1,ga=!1;function _a(e){e.style.zIndex=ha||fa?`40`:`1000`}function va(){for(let e of L)_a(e)}function ya(){ga||(ga=!0,ee.subscribe(O(`plugin-alert-layer`,e=>{ha=e.type!==`none`;for(let e of L)_a(e)})))}async function ba(){await ma.resetAll()}async function xa(e){let t=j.db.plugins?.find(t=>t.name===e);t?.script&&await ma.resetScript(await nt(new TextEncoder().encode(t.script)))}var Sa=[`risuai.xyz`,`risuai.net`,`sionyw.com`],Ca=[`x-api-key`,`authorization`,`proxy-authorization`],wa=(e,t)=>{let i=Wa(),a=Ee(t.script,nt),o=async(e,n=!1)=>ma.request(t.name,await a(),e,n),s=async()=>{let e=j.db.characters?.[Ie()];return await sr(await Bi(e&&n(e)))},c=e=>{i.setChar(Ui(e,j.db.characters?.[ze(e?.chaId)]))},l=e=>({...e??{},...e?.logCategory?{}:{logCategory:`other`,logSource:`plugin`},logPlugin:t.name}),u=Ar(),d=pt(),f=!1,p=new Set,m=new Set;return{risuFetch:(e,t)=>{console.error(`[DEPRECATION WARNING] risuFetch is deprecated and will be removed in future versions. Please use nativeFetch instead.`);for(let t of Sa)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)Ca.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to only work with nativeFetch.`);return Tr(d,()=>i.risuFetch(e,l(t)))},nativeFetch:(e,t)=>{for(let t of Sa)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)Ca.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to use server-side approch with write-only api access in the future for better security.`);let r=u.active()>0;return Tr(d,()=>i.nativeFetch(e,l(t))).then(pe).then(_e).then(e=>u.track(e,r))},getChar:s,setChar:c,addProvider:(e,n,i)=>{console.warn(`[WARN] addProvider is a powerful API that can potentially be unsafe if used incorrectly. addProvider's functionality might be limited or changed in future updates to ensure security. please use other APIs if possible.`);let a=r(F);a.push(e);let s=async(e,n)=>await o(`provider`,`periodically`)?(e.mode=`v3`,c(e,n)):{success:!1,content:`Provider permission denied for plugin '${t.name}'`},c=wr(n,u,d);I.providers.set(e,s),I.providerOptions.set(e,i??{}),F.set(a);let l={id:`pluginmodel:::${e}`,name:i?.model?.name??e,shortName:i?.model?.shortName??e,fullName:i?.model?.fullName??e,internalID:i?.model?.internalID??`pluginmodel:::${e}`,provider:xt.AsIs,format:St.Plugin,flags:i?.model?.flags??[wt.hasFullSystemPrompt],parameters:i?.model?.parameters??[`temperature`,`top_p`,`frequency_penalty`,`presence_penalty`,`repetition_penalty`,`min_p`,`top_a`,`top_k`,`thinking_tokens`],tokenizer:i?.model?.tokenizer??Ct.Unknown};rt.push(l),Z(t.name,()=>{let t=I.providers.get(e);(t===s||t===void 0)&&(I.providers.delete(e),I.providerOptions.delete(e));let n=r(F),i=n.indexOf(e);i!==-1&&(n.splice(i,1),F.set(n));let a=rt.indexOf(l);a!==-1&&rt.splice(a,1)})},addTTSPreprocessor:async e=>{le(e),Z(t.name,()=>we(e))},addTTSPostprocessor:async e=>{ce(e),Z(t.name,()=>ue(e))},addRisuScriptHandler:(e,n)=>{i.addRisuScriptHandler(e,n),Z(t.name,()=>i.removeRisuScriptHandler(e,n))},removeRisuScriptHandler:i.removeRisuScriptHandler,addRisuReplacer:async(e,n)=>{await o(`replacer`,`periodically`)&&(i.addRisuReplacer(e,n),Z(t.name,()=>i.removeRisuReplacer(e,n)))},removeRisuReplacer:i.removeRisuReplacer,addRisuChatListener:async(e,n)=>{await o(`replacer`,`periodically`)&&(i.addRisuChatListener(e,n),Z(t.name,()=>i.removeRisuChatListener(e,n)))},removeRisuChatListener:i.removeRisuChatListener,setDatabaseLite:e=>{if(e&&Object.hasOwn(e,`plugins`)){let t={...e};return delete t.plugins,i.setDatabaseLite(t)}return i.setDatabaseLite(e)},setDatabase:i.setDatabase,loadPlugins:i.loadPlugins,readImage:i.readImage,readInlay:async e=>await o(`inlay`,`periodically`)?await De(e):null,saveAsset:i.saveAsset,getDatabase:async(e=`all`)=>{if(!await o(`db`,`periodically`))return null;let r=j.db,i={};for(let t of $)(e===`all`||e.includes(t))&&(i[t]=n(r[t]));return await Gi(i),await cr(i),`pluginCustomStorage`in i&&(Zi(t)?i[Ji]=await bi():Ta.has(t.name)||(Ta.add(t.name),console.warn(`[RisuAI Plugin: ${t.name}] getDatabase() returns an empty pluginCustomStorage on PocketRisu. Read other plugins' values with pluginStorage.getItem(key), or allow full storage access for this plugin in Settings > Plugins. See docs/en/plugin-storage.md.`))),i},installPlugin:Ka,changeColorScheme:e=>{ot(e)},setColorScheme:e=>{for(let t of[`bgcolor`,`darkbg`,`borderc`,`selected`,`draculared`,`textcolor`,`textcolor2`,`darkBorderc`,`darkbutton`,`type`])if(typeof e[t]!=`string`)throw Error(`Invalid color scheme: missing or invalid '${t}'`);if(e.type!==`light`&&e.type!==`dark`)throw Error(`Invalid color scheme type: must be "light" or "dark"`);let t=j.db;t.colorSchemeName=`custom`,t.colorScheme=e,st()},getColorScheme:()=>{let e=j.db;return{name:e.colorSchemeName,scheme:n(e.colorScheme)}},changeTextTheme:e=>{if(![`standard`,`highcontrast`].includes(e))throw Error(`Invalid text theme: ${e}`);let t=j.db;t.textTheme=e,at()},setCustomTextTheme:e=>{for(let t of[`FontColorStandard`,`FontColorBold`,`FontColorItalic`,`FontColorItalicBold`,`FontColorQuote1`,`FontColorQuote2`])if(typeof e[t]!=`string`)throw Error(`Invalid text theme: missing or invalid '${t}'`);let t=j.db;t.textTheme=`custom`,t.customTextTheme=e,at()},getTextTheme:()=>{let e=j.db;return{name:e.textTheme,customTheme:n(e.customTextTheme)}},getArg:i.getArg,setArg:i.setArg,getArgument:async e=>{let n=N();for(let r of n.plugins)if(r.name===t.name)return r.realArg[e]},setArgument:async(e,n)=>{let r=N();for(let i of r.plugins)i.name===t.name&&(i.realArg[e]=n)},getCharacterFromIndex:async e=>{let t=j.db,r=Object.keys(t.characters)[e];return r?await sr(await Bi(n(t.characters[r]))):null},setCharacterToIndex:(e,t)=>{let n=j.db,r=Object.keys(n.characters)[e];r&&gr(Number(r),Ui(t,n.characters[r]))},getChatFromIndex:async(e,t)=>{let r=j.db,i=Object.keys(r.characters)[e];if(i){let e=r.characters[i].chats?.[t];if(e)return e._placeholder?e.id?await lr(r.characters[i].chaId,t,n(e)):null:n(e)}return null},parseRisuChat:async(e,t)=>{let n=j.db.characters[Ie()];if(!n)throw Error(`No character selected`);let r=n.chats?.[Fe(n)];if(!r)throw Error(`No active chat found`);let i=t?.messageIndex??-1;if(!Number.isInteger(i)||i<-1||i>=r.message.length)throw Error(`Invalid messageIndex: ${i}`);let a=t?.role,o={...a?{chatRole:a}:{},...t?.cbsConditions??{}},s=Ce(e??``,{chara:n,chatID:i,role:a,runVar:t?.runVar,rmVar:t?.rmVar,tokenizeAccurate:t?.tokenizeAccurate,cbsConditions:o});return t?.processRegex?(await Se(n,s,`editprocess`,i,o)).data:s},setChatToIndex:async(e,t,n)=>{let r=j.db,i=Object.keys(r.characters)[e];i&&await Cr(Number(i),t,n)},getCurrentCharacterIndex:()=>Ie(),getCurrentChatIndex:()=>{let e=j.db,t=Ie(),n=Fe(e.characters?.[t]);return typeof n==`number`?n:-1},getDeactivatedCharacterIds:async()=>await o(`db`,`periodically`)?(j.db.nodeOnlyArchivedCharacters??[]).filter(e=>e?.chaId&&!e.trashedAt).map(e=>e.chaId):null,getCurrentLorebookEntries:()=>{let e=Ie(),t=j.db.characters[e];if(!t)return[];let r=Fe(t),i=t.globalLore??[],a=t.chats?.[r]?.localLore??[],o=Re(e,()=>he(),r);return n(i.concat(a).concat(o))},getCharacter:s,setCharacter:c,showContainer:(n=`fullscreen`)=>{let r=tn(e);switch(e.style.display=`block`,n){case`fullscreen`:e.parentElement!==document.body&&document.body.appendChild(e),e.style.position=`fixed`,e.style.top=`0`,e.style.left=`0`,e.style.width=`100%`,e.style.height=`100%`,e.style.border=`none`,nn(e,r),cn(e,()=>ka.schedule(t.name)),ka.cancel(t.name),ya(),_a(e);break;default:return}},hideContainer:()=>{on(e)},getRootDocument:async()=>await o(`mainDom`)?new na(document,t.name):null,registerSetting:(e,n,r=``,i=`none`,a)=>{if(i!==`html`&&i!==`img`&&i!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof e!=`string`||e.trim()===``)throw Error(`name must be a non-empty string`);let o=a||He(),s={id:o,name:e,icon:r,iconType:i,callback:n,pluginName:t.name},c=k.findIndex(e=>e.id===o);return c===-1?k.push(s):k[c]=s,p.has(o)||(p.add(o),Z(t.name,sa(o,k))),{id:o}},registerBodyIntercepter:async e=>{if(await o(`replacer`)===!1)return null;let n=He();return re.push({id:n,callback:e}),Z(t.name,()=>{let e=re.findIndex(e=>e.id===n);e!==-1&&re.splice(e,1)}),{id:n}},unregisterBodyIntercepter:e=>{let t=re.findIndex(t=>t.id===e);t!==-1&&re.splice(t,1)},registerButton:(e,n)=>{let{name:r,icon:i,iconType:a,location:o,id:s}=e;if(o||=`action`,a!==`html`&&a!==`img`&&a!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof r!=`string`||r.trim()===``)throw Error(`name must be a non-empty string`);if(typeof i!=`string`)throw Error(`icon must be a string`);let c=s||He(),l={name:r,icon:i,iconType:a,callback:n,id:c,pluginName:t.name},u=[ne,D,te];for(let e of u){let n=e.findIndex(e=>e.id===c);if(n!==-1)return e[n]=l,m.has(c)||(m.add(c),Z(t.name,sa(c,e))),{id:c}}switch(o){case`action`:ne.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,sa(l.id,ne)));break;case`hamburger`:D.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,sa(l.id,D)));break;case`chat`:te.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,sa(l.id,te)));break;default:throw Error(`Invalid location for button`)}return{id:c}},setChatPanel:(e,n={})=>{let r=n.id||`${t.name}:default`;if(e===null||e===``)return ca(r),{id:r};if(typeof e!=`string`)throw Error(`content must be a string or null`);let i={id:r,pluginName:t.name,html:de.sanitize(e),className:typeof n.className==`string`?de.sanitize(n.className,{ALLOWED_TAGS:[],ALLOWED_ATTR:[]}):void 0},a=A.findIndex(e=>e.id===r);return a===-1?A.push(i):A[a]=i,f||(f=!0,Z(t.name,()=>la(t.name))),{id:r}},registerMCP:fe,unregisterMCP:se,unregisterUIPart:e=>{let t=t=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)};t(k),t(ne),t(D),t(te),ca(e)},log:e=>{},createMutationObserver(e){let n=new aa(e,t.name);return Z(t.name,()=>{n.disconnect()}),n},onUnload:e=>{Z(t.name,e)},getFetchLogs:async()=>await o(`fetchLogs`)?(await vt()).map(e=>({url:jr(e.url),body:e.requestBody??``,status:e.status,response:e.responseBody,timestamp:e.timestamp})):null,alert:e=>Je(e),alertConfirm:e=>Ke(e),alertError:e=>Ye(e),getRuntimeInfo:()=>({apiVersion:`3.0`,platform:`node`,saveMethod:P.isAccount?`account`:`local`}),getLocalPluginStorage:()=>new It(t.name),checkCharOrder:yt,requestPluginPermission:e=>o(e),_getOldKeys:()=>Object.keys(i),_getPropertiesForInitialization:()=>{let e={apiVersion:`3.0`,apiVersionCompatibleWith:[`3.0`]};return e.list=Object.keys(e),e},_getPluginStorage:async e=>await ri(e)??null,_setPluginStorage:async(e,n)=>{try{await si(e,n)}catch(n){return console.error(`[RisuAI Plugin: ${t.name}] pluginStorage.setItem("${e}") failed`,n),!1}jt(`save`,e,t.name)},_removePluginStorage:async e=>{await ci(e),At(`save`,e)},_clearPluginStorage:async()=>{await li(),Mt(`save`)},_keyPluginStorage:di,_keysPluginStorage:ui,_lengthPluginStorage:fi,_getSafeLocalStorage:i.safeLocalStorage.getItem,_setSafeLocalStorage:(e,n)=>{i.safeLocalStorage.setItem(e,n),jt(`local`,e,t.name)},_removeSafeLocalStorage:e=>{i.safeLocalStorage.removeItem(e),At(`local`,e)},_clearSafeLocalStorage:()=>{i.safeLocalStorage.clear(),Mt(`local`)},_keySafeLocalStorage:e=>i.safeLocalStorage.key(e),_keysSafeLocalStorage:i.safeLocalStorage.keys,_lengthSafeLocalStorage:()=>i.safeLocalStorage.length,searchTranslationCache:async e=>be(e),getTranslationCache:async e=>xe(e),_getAliases:()=>({pluginStorage:{getItem:`_getPluginStorage`,setItem:`_setPluginStorage`,removeItem:`_removePluginStorage`,clear:`_clearPluginStorage`,key:`_keyPluginStorage`,keys:`_keysPluginStorage`,length:`_lengthPluginStorage`},safeLocalStorage:{getItem:`_getSafeLocalStorage`,setItem:`_setSafeLocalStorage`,removeItem:`_removeSafeLocalStorage`,clear:`_clearSafeLocalStorage`,key:`_keySafeLocalStorage`,keys:`_keysSafeLocalStorage`,length:`_lengthSafeLocalStorage`}}),runLLMModel:async e=>oe({formated:e.messages,bias:{},staticModel:e.staticModel,blockPlugins:!e.allowPlugins},e.mode),sendChat:async e=>{if(!await o(`sendChat`))return!1;if(typeof e!=`string`)throw Error(`Message must be a string`);let t=r(M),n=j.db.characters[t];if(!n)throw Error(`No character selected`);let i=n.chats[n.chatPage];if(!i)throw Error(`No active chat found`);let a=je(i.id);if(Pe(a))throw Error(`A chat is already in progress`);let s=zt(i,`model`);if(s&&ct(s).id.startsWith(`pluginmodel:::`))throw Error(`Sending chat with plugin-based model is currently blocked`);e&&i.message.push({role:`user`,data:e,time:Date.now()});let c=new AbortController;ke(a,c);try{await me(-1,{signal:c.signal,target:{chaId:n.chaId,chatId:i.id},targetIndex:{charIndex:t,chatIndex:n.chatPage},toggles:ge()})}finally{Ae(a,{controller:c})}return!0},addPluginChannelListener:(e,n)=>{ea.set(t.name+e,n),Z(t.name,()=>{ea.delete(t.name+e)})},postPluginChannelMessage:(e,n,r)=>{let i=t.name,a=j.db.plugins.find(t=>t.name===e);if(!a){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to non-existent plugin '${e}' on channel '${n}'.`);return}if(!a.allowedIPC?.includes(i)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but receiver plugin does not allow IPC communication from this plugin. declare //@allowed-ipc ${i} in the reciver plugin script to allow IPC communication.`);return}if(!t.allowedIPC?.includes(a.name)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but the sender plugin does not allow IPC communication to this plugin. declare //@allowed-ipc ${a.name} in the sender plugin script to allow IPC communication.`);return}let o=ea.get(e+n);o&&o(r,{sender:i,channel:n})},saveSecretHeader:async(e,n)=>{console.warn(`[RisuAI Plugin: ${t.name}] saveServerSecret is not implemented yet. This API is intended for securely storing sensitive information like API keys with write-only access for plugins. Please avoid using this API until it is implemented.`)}}},Q=[],Ta=new Set,Ea=0;async function Da(e){let t=++Ea;if(await Promise.all([...Q].map(async e=>{await ua(e.name)})),t!==Ea)return;for(let e of X)e.eventTarget.removeEventListener(e.type,e.listener,e.options);X.length=0;let n=mt(),r=performance.now(),i=0;for(let a of e){let e=(a.script?.length??0)*2;if(!n&&i&&(i+e>2097152||performance.now()-r>=8)&&(await Rt(),r=performance.now(),i=0),t!==Ea)return;i+=e;try{await Aa(a)}catch(e){console.error(`[plugin] failed to start`,a.name,e)}}}async function Oa(e){await ua(e.name),await Aa(e)}var ka=Ei({live:()=>[...r(Me).values()].some(e=>e.kind===`live`),busy:e=>Q.find(t=>t.name===e)?.host?.busy()??!1,restart:async e=>{let t=j.db.plugins?.find(t=>t.name===e);t&&t.enabled!==!1&&Q.some(t=>t.name===e)&&(console.warn(`[RisuAI Plugin: ${e}] Restarting after the back key hid its screen.`),await Oa(t))}});async function Aa(e){if(Q.find(t=>t.name===e.name))return;let t=document.createElement(`iframe`);t.style.display=`none`,document.body.appendChild(t);let n=new yn(wa(t,e));Q.push({name:e.name,host:n});try{n.run(t,e.script),mt()&&(await new Promise(e=>{let n=()=>{clearTimeout(r),t.removeEventListener(`load`,n),e()},r=setTimeout(n,1500);t.addEventListener(`load`,n)}),await new Promise(e=>setTimeout(e,16)))}catch(e){n.terminate();let t=Q.findIndex(e=>e.host===n);throw t>=0&&Q.splice(t,1),e}}globalThis.__debugV3Plugin=(e,t=``)=>{if(e instanceof Function&&(e=`(${e.toString()})()`),t===``)return Q[0].host.executeInIframe(e);let n=Q.find(e=>e.name===t);if(!n)throw Error(`Plugin ${t} not found.`);return n.host.executeInIframe(e)},i();async function ja(e){let{transform:t}=await a(async()=>{let{transform:e}=await import(`./esm-ChfxKITG.js`);return{transform:e}},__vite__mapDeps([19,5]));return t(e,{transforms:[`typescript`]}).code}var Ma=e=>e?.logCategory?e:{...e,logCategory:`other`,logSource:`plugin`},Na=(e,t)=>{let n=e.split(`.`).map(Number),r=t.split(`.`).map(Number),i=Math.max(n.length,r.length);for(let e=0;e<i;e++){let t=n[e]||0,i=r[e]||0;if(t>i)return 1;if(t<i)return-1}return 0},Pa=new Map,Fa=async e=>{try{if(!e.updateURL)return;if(Pa.has(e.name)){let t=Pa.get(e.name);if(Na(t.version,e.versionOfPlugin||`0.0.0`)===1)return t}let t=await fetch(e.updateURL,{method:`GET`,headers:{Range:`bytes=0-512`}});if(t.status>=200&&t.status<300){let n=(await t.text()).match(/\/\/@version\s+([^\s]+)/);if(n&&n[1]){let t=n[1].trim();if(Na(t,e.versionOfPlugin||`0.0.0`)===1)return Pa.set(e.name,{version:t,updateURL:e.updateURL}),{version:t,updateURL:e.updateURL}}}}catch(e){console.warn(`Failed to check plugin update:`,e)}};async function Ia(e){try{if(!e.updateURL)return!1;let t=await fetch(e.updateURL);if(t.status>=200&&t.status<300)return await Ra(await t.text(),{isUpdate:!0,originalPluginName:e.name}),!0}catch(e){console.error(`Failed to update plugin:`,e)}return!1}function La(e,t){return Array.isArray(e)&&Array.isArray(t)?e.length===t.length&&e.every((e,n)=>e===t[n]):e===t}async function Ra(e=null,t={}){try{let n=``,r=N(),i=t.isUpdate||!1,a=t.originalPluginName||``,o=t.isTypescript||!1;if(e)n=e;else{let e=await Qe([`js`,`ts`]);if(!e||e.length===0)return;await za(e);return}let s=n.split(`
`),c=``;for(let e of s)if(e.startsWith(`//@name`)){c=e.slice(7).trim();break}let l=e=>{t.isHotReload?console.error(`Hot-reload plugin "${c}" error: ${e}`):Ye(e)},u,d={},f={},p={},m=[],h=``,g=``,_=`2.0`,y=[];for(let e of s){if(e.startsWith(`//@name`)){let t=e.slice(7);if(t===``){l(`plugin name must be longer than 0, did you put it correctly?`);return}c=t.trim()}if(e.startsWith(`//@api`)){let t=e.slice(6).trim().split(` `),n=[`2.0`,`2.1`,`3.0`];for(let e of t)if(n.includes(e)){_=e;break}else console.warn(`Plugin API version "${e}" is not supported.`)}if(e.startsWith(`//@display-name`)){let t=e.slice(16);if(t===``){l(`plugin display name must be longer than 0, did you put it correctly?`);return}u=t.trim()}if(e.startsWith(`//@link`)){let t=e.split(` `)[1];if(!t||t===``){l(`plugin link is empty, did you put it correctly?`);return}if(!t.startsWith(`https`)){l(`plugin link must start with https, did you check it?`);return}let n=e.split(` `).slice(2).join(` `).trim();n===``?m.push({link:t,hoverText:void 0}):m.push({link:t,hoverText:n||void 0})}if(e.startsWith(`//@risu-arg`)||e.startsWith(`//@arg`)){let t=e.trim().split(` `);if(t.length<3){l(`plugin argument is incorrect, did you put space in argument name?`);return}let n=t[1];if(t[2]!==`int`&&t[2]!==`string`){l(`plugin argument type is "${t[2]}", which is an unknown type.`);return}if(t[2]===`int`?(d[n]=`int`,f[n]=0):t[2]===`string`&&(d[n]=`string`,f[n]=``),t.length>3){let e={},r=t.slice(3).join(` `).replace(/{{(.+?)(::?(.+?))?}}/g,(t,n,r,i)=>(e[n]=i||`1`,``)).trim();r&&(e.description=r),p[n]=e}}if(e.startsWith(`//@update-url`)){h=e.split(` `)[1];try{if(new URL(h).protocol!==`https:`){l(`plugin update URL must start with https, did you put it correctly?`);return}}catch{l(`plugin update URL is not a valid URL, did you put it correctly?`);return}}if(e.startsWith(`//@version`)){g=e.split(` `).slice(1).join(` `).trim();let t=n.indexOf(`//@version`);if(new TextEncoder().encode(n.slice(0,t)+e).length>500){l(`plugin version declaration must be within the first 512 Bytes of the file for proper parsing. move //@version line to the top of the file.`);return}}if(e.startsWith(`//@allowed-ipc`)){let t=e.trim().split(` `);if(t.length<2){l(`plugin allowed IPC declaration is incorrect, did you put space after //@allowed-ipc?`);return}let n=t.slice(1);y.push(...n)}}if(c.length===0){l(`plugin name not found, did you put it correctly?`);return}if(h&&g.length===0){l(`plugin version not found, did you put it correctly? It is required when update URL is provided.`);return}if(g&&Na(g,`0.0.1`)===-1){l(`plugin version must be at least 0.0.1`);return}if(o)try{n=await ja(n)}catch(e){l(`Failed to transpile TypeScript code: `+e.message)}let b=`2.1`;if(_===`2.1`){if(!j.db.allowV21Plugin){l(`Your plugin specifies API version 2.1, which is outdated and no longer supported. Please update your plugin to use at least API version 3.0.`);return}let e=await Wt(n);if(!e.isSafe){for(ae.errors=e.errors,ae.open=!0;ae.open;)await tt(100);if(ae.errors.length>0)return}b=`2.1`}else if(_===`2.0`){if(!j.db.allowV2Plugin){l(`Your code does not include //@api or specifies API version 2.0, which is outdated. Please update your plugin to use at least API version 3.0.`);return}b=2}else _===`3.0`&&(b=`3.0`);if(b!==`3.0`&&t.isHotReload){l(`Only API version 3.0 plugins can be hot-reloaded.`);return}let x={name:c,script:n,realArg:f,arguments:d,displayName:u,version:b,customLink:m,argMeta:p,versionOfPlugin:g,updateURL:h,allowedIPC:y,enabled:!0};r.plugins??=[];let S=r.plugins.findIndex(e=>e.name===x.name),C=S===-1?void 0:r.plugins[S];if(a&&a!==x.name){l(`When updating plugin "${a}", the plugin name cannot be changed to "${x.name}". Please keep the original name to update.`);return}if(!i&&S!==-1&&!await Ke(v.duplicatePluginFoundUpdateIt))return`skipped`;if(S!==-1){x.folderId=C.folderId,x.nodeOnlyFullStorageAccess=C.nodeOnlyFullStorageAccess;for(let e of Object.keys(d))La(C.arguments?.[e],d[e])&&C.realArg&&e in C.realArg&&(f[e]=C.realArg[e]);i&&(x.enabled=C.enabled??!0),r.plugins[S]=x}else(!i||t.isHotReload)&&r.plugins.push(x);return t.isHotReload&&!ie.includes(x.name)&&ie.push(x.name),Ue(r),ut(),i&&C?.version===`3.0`&&b===`3.0`?await Oa(x):Ua(),!0}catch(e){console.error(e),Ye(v.errors.noData)}}async function za(e){return ye(e,async e=>{let t=await Ra(Buffer.from(e.data).toString(`utf-8`).replace(/^﻿/gm,``),{isTypescript:e.name.endsWith(`.ts`)});return t===`skipped`?`skipped`:t===!0})}var Ba=!1,Va=null;function Ha(){for(let e of r(Me).values())if(e.kind===`live`)return!0;return!1}async function Ua(){if(Ha())return Va||=(Ge(v.errors.pluginReloadAfterGeneration),new Promise(e=>{let t=null;t=Me.subscribe(O(`plugin-reload-after-generation`,()=>{Ha()||(queueMicrotask(()=>t?.()),Va=null,Ua().finally(e))}))})),Va;let e=N(),t=e.plugins.filter(t=>t.enabled&&(t.version===`3.0`||t.version===`2.1`||t.version===2&&e.allowV2Plugin)).map(e=>safeStructuredClone(e)),n=t.filter(e=>e.version===2||e.version===`2.1`),r=t.filter(e=>e.version===`3.0`),i=!0;try{await J(),n.length>0&&await yi()}catch(e){i=!1,console.error(`[pluginStorage] init failed`,e)}i||n.length===0?(Ba=!1,await Ga(n)):(Ba||(Ba=!0,Ye(v.pluginStorageV2PreloadFailed)),await Ga([])),await Da(r)}var $=[`characters`,`modules`,`enabledModules`,`moduleIntergration`,`pluginV2`,`personas`,`plugins`,`pluginCustomStorage`,`temperature`,`maxContext`,`maxResponse`,`frequencyPenalty`,`PresensePenalty`,`theme`,`textTheme`,`lineHeight`,`seperateModelsForAxModels`,`seperateModels`,`customCSS`,`guiHTML`,`colorSchemeName`,`selectedPersona`,`characterOrder`],Wa=()=>({risuFetch:(e,t)=>ht(e,Ma(t)),nativeFetch:(e,t)=>ft(e,Ma(t)),getArg:e=>{let t=N(),[n,r]=e.split(`::`);for(let e of t.plugins)if(e.name===n)return e.realArg[r]},getChar:()=>Vi(We(Ie(),{snapshot:!0})),setChar:e=>{let t=N(),n=ze(e?.chaId),r=t.characters[n],i=Ui(e,r),a=mr(i,r);t.characters[n]=i,Ue(t),hr(t.characters[n]?.chaId??r?.chaId,a)},addProvider:(e,t,n)=>{let i=r(F);i.push(e),I.providers.set(e,t),I.providerOptions.set(e,n??{}),F.set(i)},addRisuScriptHandler:(e,t)=>{if(I[`edit`+e])I[`edit`+e].add(t);else throw`script handler named ${e} not found`},removeRisuScriptHandler:(e,t)=>{if(I[`edit`+e])I[`edit`+e].delete(t);else throw`script handler named ${e} not found`},addRisuReplacer:(e,t)=>{if(I[`replacer`+e])I[`replacer`+e].add(t);else throw`replacer handler named ${e} not found`},removeRisuReplacer:(e,t)=>{if(I[`replacer`+e])I[`replacer`+e].delete(t);else throw`replacer handler named ${e} not found`},addRisuChatListener:(e,t)=>{if(e===`output`)I.chatOutput.add(t);else throw`chat listener mode ${e} not found`},removeRisuChatListener:(e,t)=>{if(e===`output`)I.chatOutput.delete(t);else throw`chat listener mode ${e} not found`},onUnload:e=>{I.unload.add(e)},setArg:(e,t)=>{let n=N(),[r,i]=e.split(`::`);for(let e of n.plugins)e.name===r&&(e.realArg[i]=t)},safeGlobalThis:{},getSafeGlobalThis:()=>{if(Object.keys(globalThis.__pluginApis__.safeGlobalThis).length>0)return globalThis.__pluginApis__.safeGlobalThis;let e=Object.keys(globalThis),t={},n=[`console`,`TextEncoder`,`TextDecoder`,`URL`,`URLSearchParams`];for(let r of e)n.includes(r)&&(t[r]=globalThis[r]);return t.showDirectoryPicker=window.showDirectoryPicker,t.DBState={db:gt(globalThis.__pluginApis__.getDatabase)},t.setInterval=(...e)=>globalThis.setInterval(...e),t.setTimeout=(...e)=>globalThis.setTimeout(...e),t.clearInterval=(...e)=>globalThis.clearInterval(...e),t.clearTimeout=(...e)=>globalThis.clearTimeout(...e),t.alert=globalThis.alert,t.confirm=globalThis.confirm,t.prompt=globalThis.prompt,t.innerWidth=window.innerWidth,t.innerHeight=window.innerHeight,t.getComputedStyle=window.getComputedStyle,t.navigator=window.navigator,t.localStorage=globalThis.__pluginApis__.safeLocalStorage,t.indexedDB=globalThis.__pluginApis__.safeIdbFactory,t.__pluginApis__=globalThis.__pluginApis__,t.Object=Object,t.Array=Array,t.String=String,t.Number=Number,t.Boolean=Boolean,t.Math=Math,t.Date=Date,t.RegExp=RegExp,t.Error=Error,t.Function=globalThis.__pluginApis__.SafeFunction,t.document=globalThis.__pluginApis__.safeDocument,t.addEventListener=(...e)=>{window.addEventListener(...e)},t.removeEventListener=(...e)=>{window.removeEventListener(...e)},t},safeLocalStorage:new Pt,safeIdbFactory:Ft,safeDocument:Lt,alertStore:{set:e=>{}},apiVersion:`2.1`,apiVersionCompatibleWith:[`2.0`,`2.1`],getDatabase:()=>{let e=j?.db;return e?new Proxy(e,{get(e,t){return t===`pluginCustomStorage`?Yi():typeof t==`string`&&$.includes(t)?e[t]:xi(t.toString())??void 0},set(e,t,n){if(typeof t==`string`&&Qi(t,n))return!0;if(typeof t==`string`&&$.includes(t)){let r=t===`characters`?_r(n):null;return e[t]=qi(t,n,e),r?.(),!0}return Ci(t.toString(),n),!0},ownKeys(e){let t=Reflect.ownKeys(e).filter(e=>typeof e==`string`&&$.includes(e));return t.push(...ui()),t},deleteProperty(e,t){return!1},getPrototypeOf(e){return Reflect.getPrototypeOf(e)}}):{}},pluginStorage:{getItem:e=>xi(e)||null,setItem:(e,t)=>{Ci(e,t)},removeItem:e=>{wi(e)},clear:()=>{Ti()},key:e=>di(e),keys:()=>ui(),length:()=>fi()},setDatabaseLite:e=>{let t=N(),n=null;for(let r of Object.keys(e))Qi(r,e[r])||($.includes(r)?(r===`characters`&&(n=_r(e[r])),t[r]=qi(r,e[r],t)):Ci(r,e[r]));j.db=t,n?.()},setDatabase:async e=>{let t=N(),n=null;for(let r of Object.keys(e))r===`plugins`?(console.warn(`[WARN] Plugin attempted to access plugin directly. this would be blocked in future versions. Instead, use the provided APIs to manage plugins. Attempting to handle plugin installation via plugin for new plugins in the provided database object.`),await $i(e.plugins,Ka,{get:()=>t.plugins??[],set:e=>{t.plugins=e}})):Qi(r,e[r])||($.includes(r)?(r===`characters`&&(n=_r(e[r])),t[r]=qi(r,e[r],t)):Ci(r,e[r]));it(t),n?.()},SafeFunction:new Proxy(Function,{construct(e,t){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}},apply(e,t,n){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}}}),loadPlugins:Ua,readImage:e=>{if(e.startsWith(`assets/`)&&(e=e.slice(7)),e.includes(`/`)||e.includes(`\\`))throw Error(`readImage path cannot contain '/' or '\\' for security reasons, except assets/ prefix.`);return $e(`assets/`+e)},saveAsset:e=>et(e)});async function Ga(e){if(I.loaded){for(let e of I.unload)await e();I.providers.clear(),I.editdisplay.clear(),I.editoutput.clear(),I.editprocess.clear(),I.editinput.clear(),I.chatOutput.clear()}I.loaded=!0,globalThis.__pluginApis__=Wa();for(let t of e){mt()&&await new Promise(e=>setTimeout(e,16));let e=``,n=t.version||2,r=e=>(window.trustedTypes??{createPolicy:(e,t)=>t}).createPolicy(`plugin-policy`,{createScript:t=>`(async () => {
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
                        ${n===`2.1`?`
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
                        `:``}

                        ${e}
                    })();`}).createScript(e);if(n===`2.1`){e=(await Wt(t.script)).modifiedCode;try{Function(r(e))()}catch(e){console.error(e)}}else if(e=t.script,j.db.allowV2Plugin){try{Function(r(e))()}catch(e){console.error(e)}console.warn(`Plugin 2.0 support is deprecated and disabled by default. Please update plugin "${t.name}" to API version 3.0`)}else console.warn(`Plugin 2.0 is disabled by default. Enable deprecated V2.0 plugin support in advanced settings to run plugin "${t.name}", and please update it to API version 3.0`)}}async function Ka(e){let t=[];for(let n of e)if(j.db.plugins.find(e=>e.name===n.name&&e.script===n.script))console.warn(`Plugin "${n.name}" already exists, skipping installation via plugin.`);else{if(n.version!==`3.0`){console.warn(`Plugin "${n.name}" has version "${n.version}", which is not supported for installation via plugin. Only API version 3.0 plugins can be installed via plugin. Skipping installation of this plugin.`);continue}let e=j.db.plugins.some(e=>e.name===n.name)?v.confirmReplacePluginViaPlugin:v.confirmInstallPluginViaPlugin;await Ke(e.replace(`{plugin}`,n.name))&&t.push(n)}return t}export{mi as _,Ra as a,Kn as b,Ga as c,xa as d,ri as f,si as g,ci as h,Ka as i,Ia as l,ti as m,Fa as n,za as o,ui as p,Wa as r,Ua as s,$ as t,ba as u,bi as v,fn as x,pi as y};