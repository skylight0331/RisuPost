const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/PluginPermissionDialog-Bz0I5vDR.js","assets/effects-7uLguyh9.js","assets/disclose-version-xihTtKlq.js","assets/client-sjW7r3hl.js","assets/lang-BImzW0LW.js","assets/rolldown-runtime-sJBDdmOt.js","assets/stores.svelte-CYnjJk23.js","assets/index-client-U6aD4mc1.js","assets/renderGuard-BRtnRp--.js","assets/preload-helper-Bk5ph38B.js","assets/ShButton-b02y0fGq.js","assets/dialog-content-CpNxRoXm.js","assets/RenderBoundary-CsfdtoZA.js","assets/x-CZQgcHBs.js","assets/Icon-BRfRjZ4N.js","assets/CheckInput-8TRBN5S8.js","assets/pluginPermissionCache-Cuw-cYid.js","assets/GuardedRoot-Cr8FjSUj.js","assets/GuardedRoot-BV9jT_dB.js","assets/esm-ChfxKITG.js"])))=>i.map(i=>d[i]);
import{a as e,t}from"./rolldown-runtime-sJBDdmOt.js";import{$t as n,ot as r}from"./effects-7uLguyh9.js";import"./index-client-U6aD4mc1.js";import{n as i,t as a}from"./preload-helper-Bk5ph38B.js";import{K as o,W as s}from"./client-sjW7r3hl.js";import{C as c,E as l,T as u,_ as d,b as f,c as p,d as m,f as h,g,h as _,i as v,l as y,m as b,p as x,u as S,v as C,w,x as T,y as E}from"./lang-BImzW0LW.js";import{F as D,G as O,I as ee,Kt as te,L as ne,P as re,Q as ie,R as ae,Tt as k,bt as oe,l as A,z as se}from"./stores.svelte-CYnjJk23.js";import{$ as ce,Ar as le,Bn as ue,Bt as de,Hn as fe,Ht as pe,N as me,Un as he,Ut as ge,Vn as _e,Vt as ve,Xn as ye,en as be,et as xe,o as Se,r as Ce,sr as we,w as Te,y as Ee}from"./translator-BGV-sDVn.js";import{n as De,r as Oe}from"./pluginPermissionCache-Cuw-cYid.js";import{i as ke,l as Ae}from"./inlays-4VjmRW0D.js";import{C as je,N as Me,f as Ne,s as Pe,v as Fe,w as Ie,x as Le}from"./generationState-Bh6DrfSw.js";import{C as Re,S as j,i as ze,k as Be,w as Ve}from"./generationPin-CiGZIEGD.js";import{E as He,_ as Ue,b as M,d as We,i as N,t as Ge}from"./databaseAccess.svelte-CxE0kqvu.js";import{T as Ke,a as qe,m as Je,p as Ye,s as P}from"./alert-CfgsGwRD.js";import{D as Xe,k as Ze,t as F}from"./forageStorage-DZMyc0ZW.js";import{R as Qe,nt as $e,rt as et,st as tt}from"./util-BTE9Z7xH.js";import{t as nt}from"./hasher-CSjSTTez.js";import{$ as rt,C as it,Ht as at,Pt as ot,Q as I,Vt as st,Y as ct,h as lt,l as ut,m as dt,nt as ft,ot as pt,pt as mt,tt as L}from"./saveLoop.svelte-dsV2UVf8.js";import{A as ht,E as gt,g as _t,k as vt,s as yt}from"./database.svelte-C94HquAb.js";import{n as bt}from"./assetManifestCache-CgkKqK3m.js";import{a as xt,i as St,o as Ct,r as wt}from"./types-CAJpSPl-.js";import{c as Tt,f as Et,o as Dt,r as Ot,u as kt}from"./persistentKv-CJHnnAk4.js";import{i as At,r as jt,t as Mt}from"./pluginStorageMeta-CI_EALfH.js";import{a as Nt,i as Pt,n as Ft,r as It,t as Lt}from"./pluginSafeClass-JZ_LtCM7.js";import{S as Rt}from"./sceneSignals-vhvrKuLB.js";import{R as zt}from"./reasoning-5rRvLuyy.js";i();var Bt=[{nodeType:`CallExpression`,identifierName:`eval`,message:`Usage of "eval()" is forbidden.`,userAlertKey:`eval`},{nodeType:`NewExpression`,identifierName:`Function`,message:`Usage of "new Function()" is forbidden.`,userAlertKey:`eval`},{nodeType:`Identifier`,identifierName:`sessionStorage`,message:`Access to "sessionStorage" is forbidden.`,userAlertKey:`storageAccess`},{nodeType:`Identifier`,identifierName:`cookieStore`,message:`Access to "cookieStore" is forbidden.`,userAlertKey:`storageAccess`}],Vt=3,Ht=new Map,Ut=`cache/plugin-safety/`;async function Wt(e){let t=[],n=`safety-${await nt(new TextEncoder().encode(e))}`,r=Ht.get(n);if(r&&r.checkerVersion===Vt)return r;let i=await Dt(Ut,n),o=await Tt(i);if(o&&o.checkerVersion===Vt)return Ht.set(n,o),o;try{let[n,r]=await Promise.all([a(()=>import(`./acorn-CFcZn6Wb.js`),[]),a(()=>import(`./walk-BY19e3GR.js`),[])]),i=n.parse(e,{ecmaVersion:`latest`});r.ancestor(i,{CallExpression(e){e.callee?.type===`Identifier`&&Gt(e,`CallExpression`,e.callee.name,t)},NewExpression(e){e.callee?.type===`Identifier`&&Gt(e,`NewExpression`,e.callee.name,t)},Identifier(e,n,r){let i=e.name;switch(i){case`window`:case`global`:case`globalThis`:case`self`:case`top`:case`parent`:case`frames`:e.name=`safeGlobalThis`;return;case`localStorage`:e.name=`safeLocalStorage`;return;case`indexedDB`:e.name=`safeIdbFactory`;return;case`document`:e.name=`safeDocument`;return;case`Function`:e.name=`SafeFunction`;return;case`prototype`:e.name=`safePrototype`;return;case`ownerDocument`:e.name=`safeOwnerDocument`;return;case`constructor`:e.name=`safeConstructor`;return}Bt.some(e=>e.nodeType===`Identifier`&&e.identifierName===i)&&Gt(e,`Identifier`,i,t)}});let{generate:o}=await a(async()=>{let{generate:e}=await import(`./astring-BHel296B.js`);return{generate:e}},[]);e=o(i)}catch(t){return{isSafe:!1,errors:[{message:`Error during code verification: ${t.message}`,userAlertKey:`errorInVerification`}],checkerVersion:Vt,modifiedCode:e}}t.push({message:`Code passed safety checks but may still be unsafe due to limitations in static analysis.`,userAlertKey:`errorInVerification`});let s={isSafe:t.length===0,errors:t,checkerVersion:Vt,modifiedCode:e};return Ht.set(n,s),await Et(i,s),s}function Gt(e,t,n,r){let i=Bt.find(e=>e.nodeType===t&&e.identifierName===n);i&&r.push({message:i.message,userAlertKey:i.userAlertKey})}var R=new Set,Kt=`RISUPOST_BACK`,qt=`RISUPOST_CONTAINER_HIDDEN`,Jt=2e3,Yt=new WeakMap,Xt=0,Zt=!1;function Qt(e){let t=Yt.get(e);return t||(t={lastId:null,waiting:!1,timer:null,unhandled:!1,presses:[]},Yt.set(e,t)),t}function $t(e){let t=Yt.get(e);t&&(t.timer&&clearTimeout(t.timer),t.timer=null,t.waiting=!1,t.unhandled=!1,t.lastId=null)}function en(e){return e.isConnected&&e.style.display!==`none`&&R.has(e)}function tn(e){return en(e)}function nn(e,t){R.add(e),t||we({restoreFocus:!1}),t||$t(e)}function rn(){Zt||typeof window>`u`||(Zt=!0,window.addEventListener(`message`,e=>{let t=e.data;if(t&&t.type===`RISUPOST_BACK_RESULT`&&e.source)for(let n of R){if(n.contentWindow!==e.source)continue;let r=Yt.get(n);if(!r||r.lastId===null||r.lastId!==t.id)return;r.timer&&clearTimeout(r.timer),r.timer=null,r.waiting=!1,r.unhandled=t.handled!==!0;return}}))}function an(){let e=null;for(let t of R)en(t)&&(!e||e.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING)&&(e=t);return e}function on(e){e.style.display=`none`,R.delete(e),$t(e)}var sn=new WeakMap;function cn(e,t){sn.set(e,t)}function ln(e){on(e);try{e.contentWindow?.postMessage({type:qt},`*`)}catch{}try{sn.get(e)?.()}catch(e){console.warn(`[RisuPost] plugin recovery after back failed`,e)}}var un=null;function dn(e){un=e}function fn(e=Date.now()){if(un){let e=un;return un=null,e(),!0}let t=an();if(!t)return!1;rn();let n=Qt(t);if(n.presses=n.presses.filter(t=>e-t<Jt),n.presses.push(e),n.presses.length>=3||n.unhandled&&!n.waiting)return ln(t),!0;if(n.waiting)return!0;let r=`back-${++Xt}`;n.lastId=r,n.waiting=!0,n.unhandled=!1,n.timer=setTimeout(()=>{n.lastId===r&&n.waiting&&(n.waiting=!1,n.timer=null,n.unhandled=!0)},600);try{t.contentWindow?.postMessage({type:Kt,id:r},`*`)}catch{}return!0}function pn(e,t){let n=!1;try{let r=new e.CustomEvent(`risupostback`,{cancelable:!0});if(e.dispatchEvent(r),n=r.defaultPrevented,!n){let n=t.activeElement||t.body||t.documentElement,r={key:`Escape`,code:`Escape`,keyCode:27,which:27,bubbles:!0,cancelable:!0,composed:!0};n.dispatchEvent(new e.KeyboardEvent(`keydown`,r)),n.dispatchEvent(new e.KeyboardEvent(`keyup`,r))}}catch(e){console.warn(`[RisuPost] back key for plugin failed`,e)}return n}var mn=`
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
        `}function gn(e){return JSON.stringify(e).replace(/</g,`\\u003c`).replace(/\u2028/g,`\\u2028`).replace(/\u2029/g,`\\u2029`)}function _n(e,t,n){let r=gn(hn(n)),i=typeof document<`u`&&document.documentElement?.style?.colorScheme===`light`?`light`:`dark`;return`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <meta name="color-scheme" content="${i}">
        <meta http-equiv="Content-Security-Policy" content="${e}" id="csp-meta">
      </head>
      <body>
        <style>
            :root {
                color-scheme: ${i};
            }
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
    `}function vn(){let e=Promise.reject(Error(`Sandbox terminated`));return e.catch(()=>{}),e}var yn=class{iframe;apiFactory;nonce=M();csp=`connect-src 'none'; script-src 'nonce-${this.nonce}' 'wasm-unsafe-eval'; frame-src 'none'; object-src 'none'; style-src * 'unsafe-inline'; default-src 'none'; img-src * data: blob:; font-src * data: blob:; media-src * data: blob:; base-uri 'none';`;instanceRegistry=new Map;refIdCounter=0;abortControllers=new Map;messageHandlerRef=null;callbackWrapperCache=new Map;pendingCallbacks=new Map;terminated=!1;activeStreamCleanups=new Set;callsInFlight=0;constructor(e){this.apiFactory=e}busy(){return this.callsInFlight>0||this.pendingCallbacks.size>0||this.activeStreamCleanups.size>0}executeInIframe(e){return new Promise((t,n)=>{let r=`exec_`+Math.random().toString(36).substring(2),i=e=>{if(e.source!==this.iframe.contentWindow)return;let a=e.data;a.type===`EXEC_RESULT`&&a.reqId===r&&(window.removeEventListener(`message`,i),a.error?n(Error(a.error)):t(a.result))};window.addEventListener(`message`,i),this.iframe.contentWindow?.postMessage({type:`EXECUTE_CODE`,reqId:r,code:e},`*`)})}collectTransferables(e,t=[]){return!e||typeof e!=`object`||(e instanceof ArrayBuffer||e instanceof MessagePort||e instanceof ImageBitmap||e instanceof WritableStream||e instanceof TransformStream||typeof OffscreenCanvas<`u`&&e instanceof OffscreenCanvas?t.push(e):ArrayBuffer.isView(e)&&e.buffer instanceof ArrayBuffer?t.push(e.buffer):Array.isArray(e)?e.forEach(e=>this.collectTransferables(e,t)):e.constructor===Object&&Object.values(e).forEach(e=>this.collectTransferables(e,t))),t}serialize(e){if(e&&(typeof e==`object`||typeof e==`function`)&&e.__classType===`REMOTE_REQUIRED`){if(e===null)return null;if(Array.isArray(e))return e;let t=`ref_`+ ++this.refIdCounter;return this.instanceRegistry.set(t,e),{__type:`REMOTE_REF`,id:t}}return e instanceof Response?{__type:`CALLBACK_STREAMS`,__specialType:`Response`,value:e.body,init:{status:e.status,statusText:e.statusText,headers:Array.from(e.headers.entries())}}:e instanceof WritableStream||e instanceof TransformStream?{__type:`CALLBACK_STREAMS`,__specialType:`none`,value:e}:e}deserializeArgs(e,t){return e.map(e=>{if(e&&e.__type===`CALLBACK_REF`){let t=e,n=this.callbackWrapperCache.get(t.id);if(n)return n;let r=(...e)=>{if(this.terminated)return vn();let n=`cb_req_`+Math.random().toString(36).substring(2),r=new Promise((r,i)=>{this.pendingCallbacks.set(n,{resolve:r,reject:i});let a=e.map(e=>{if(e instanceof AbortSignal){let t=`abort_`+Math.random().toString(36).substring(2),n={__type:`ABORT_SIGNAL_REF`,abortId:t,aborted:e.aborted};return e.aborted||e.addEventListener(`abort`,()=>{try{this.iframe.contentWindow?.postMessage({type:`ABORT_SIGNAL`,abortId:t},`*`)}catch{}},{once:!0}),n}return this.serialize(e)}),o={type:`INVOKE_CALLBACK`,id:t.id,reqId:n,args:a},s=this.collectTransferables(o);this.iframe.contentWindow?.postMessage(o,`*`,s)}),i=this.pendingCallbacks.get(n);return i&&(i.call=r),r};return this.callbackWrapperCache.set(t.id,r),r}if(e&&e.__type===`REMOTE_REF`){let t=e,n=this.instanceRegistry.get(t.id);if(n)return n;throw Error(`Instance not found or released`)}if(e&&typeof e==`object`&&e.constructor===Object){let n=null;for(let[r,i]of Object.entries(e))if(i&&i.__type===`ABORT_SIGNAL_REF`){n||={...e};let a=i,o=new AbortController;a.aborted?o.abort():this.abortControllers.set(a.abortId,o),t?.push(a.abortId),n[r]=o.signal}if(n)return n}return e})}replaceStreamsWithPorts(e){let t=[],n=[];if(!e||typeof e!=`object`)return{result:e,ports:t,cleanups:n};let r=e=>{if(!(e instanceof ReadableStream))return e;let r=new MessageChannel;t.push(r.port2);let i=e.getReader(),a=0,o=!1,s=!1,c=()=>{s=!0,r.port1.onmessage=null,r.port1.close(),this.activeStreamCleanups.delete(l)},l=()=>{i.cancel().catch(()=>{}),c()};this.activeStreamCleanups.add(l),n.push(l);let u=async()=>{if(!(o||s)){o=!0;try{for(;a>0&&!s;){a--;let{done:e,value:t}=await i.read();if(s)return;if(e){r.port1.postMessage({done:!0}),c();return}r.port1.postMessage({done:!1,value:t})}}catch(e){try{r.port1.postMessage({done:!0,error:e.message})}catch{}c()}finally{o=!1}}};return r.port1.onmessage=e=>{e.data?.cancel?(i.cancel(),c()):e.data?.pull&&(a++,u())},{__type:`STREAM_PORT`,portIndex:t.length-1}};if(e instanceof ReadableStream)return{result:r(e),ports:t,cleanups:n};if(e.constructor===Object){let i={};for(let t of Object.keys(e))i[t]=r(e[t]);return{result:i,ports:t,cleanups:n}}return{result:e,ports:t,cleanups:n}}reconstructStreamsFromPorts(e,t){if(!e||typeof e!=`object`)return e;let n=e=>{if(e?.__type!==`STREAM_PORT`||typeof e.portIndex!=`number`)return e;let n=t[e.portIndex];if(!n)throw Error(`Stream port at index ${e.portIndex} not received`);let r=this.activeStreamCleanups,i=null,a=()=>{i&&=(r.delete(i),null)};return new ReadableStream({start(e){n.onmessage=t=>{t.data.done?(t.data.error?e.error(Error(t.data.error)):e.close(),n.onmessage=null,n.close(),a()):e.enqueue(t.data.value)},i=()=>{e.error(Error(`Sandbox terminated`)),n.onmessage=null,n.close()},r.add(i)},pull(){n.postMessage({pull:!0})},cancel(){n.postMessage({cancel:!0}),n.onmessage=null,n.close(),a()}})};if(e.__type===`STREAM_PORT`)return n(e);if(e.constructor===Object){let t={};for(let r of Object.keys(e))t[r]=n(e[r]);return t}return e}closeActiveStreams(){for(let e of[...this.activeStreamCleanups])try{e()}catch{}this.activeStreamCleanups.clear()}run(e,t){e instanceof HTMLIFrameElement?this.iframe=e:(this.iframe=document.createElement(`iframe`),e.appendChild(this.iframe)),this.iframe.style.width=`100%`,this.iframe.style.height=`100%`,this.iframe.style.border=`none`,this.iframe.style.backgroundColor=`transparent`,this.iframe.setAttribute(`allowTransparency`,`true`),this.iframe.sandbox.add(`allow-scripts`),this.iframe.sandbox.add(`allow-modals`),this.iframe.sandbox.add(`allow-downloads`),this.iframe.sandbox.add(`allow-popups`),this.iframe.sandbox.add(`allow-popups-to-escape-sandbox`),this.iframe.setAttribute(`allow`,`screen-wake-lock`),this.iframe.setAttribute(`csp`,this.csp);let n=async e=>{if(e.source!==this.iframe.contentWindow)return;let t=e.data;if(t.type===`CALLBACK_RETURN`){let n=this.pendingCallbacks.get(t.reqId);if(n){if(t.error)n.reject(Error(t.error));else try{n.resolve(this.reconstructStreamsFromPorts(t.result,e.ports))}catch(e){n.reject(e)}this.pendingCallbacks.delete(t.reqId)}}else if(t.type===`ABORT_SIGNAL`){let e=this.abortControllers.get(t.abortId);e&&(e.abort(),this.abortControllers.delete(t.abortId))}else if(t.type===`RELEASE_INSTANCE`){if(t.id&&this.instanceRegistry.delete(t.id),Array.isArray(t.ids))for(let e of t.ids)this.instanceRegistry.delete(e)}else if(t.type===`CALL_ROOT`||t.type===`CALL_INSTANCE`){let e={type:`RESPONSE`,reqId:t.reqId};this.callsInFlight++;let n=[],r=[],i=[],a=()=>{for(let e of i)try{e()}catch{}i=[]};try{let a=this.deserializeArgs(t.args||[],n),o;if(t.type===`CALL_ROOT`){let e=this.apiFactory[t.method];if(typeof e!=`function`)throw Error(`API method ${t.method} not found`);o=await e(...a)}else{let e=this.instanceRegistry.get(t.id);if(!e)throw Error(`Instance not found or released`);if(typeof e[t.method]!=`function`)throw Error(`Method ${t.method} missing on instance`);o=await e[t.method](...a)}e.result=this.serialize(o);let{result:s,ports:c,cleanups:l}=this.replaceStreamsWithPorts(e.result);e.result=s,i=l,r=this.collectTransferables(e,c)}catch(t){a(),delete e.result,e.error=t?.message||String(t||`Host execution error`)}finally{for(let e of n)this.abortControllers.delete(e);this.callsInFlight--}try{this.iframe.contentWindow?.postMessage(e,`*`,r)}catch(e){a();try{this.iframe.contentWindow?.postMessage({type:`RESPONSE`,reqId:t.reqId,error:`Failed to post message to iframe: `+(e?.message||String(e||`Unknown error`))},`*`)}catch{}console.error(`Failed to post message to iframe:`,e)}}};return this.messageHandlerRef=n,window.addEventListener(`message`,this.messageHandlerRef),this.iframe.srcdoc=_n(this.csp,this.nonce,t),()=>{this.terminate()}}terminate(){this.terminated=!0,this.messageHandlerRef&&=(window.removeEventListener(`message`,this.messageHandlerRef),null),this.iframe&&(this.iframe instanceof HTMLIFrameElement&&on(this.iframe),this.iframe.remove()),this.closeActiveStreams(),this.instanceRegistry.clear();for(let e of this.pendingCallbacks.values())e.call?.catch(()=>{}),e.reject(Error(`Sandbox terminated`));this.pendingCallbacks.clear(),this.abortControllers.clear(),this.callbackWrapperCache.clear()}},bn=t(((e,t)=>{function n(e){return this.__data__.set(e,`__lodash_hash_undefined__`),this}t.exports=n})),xn=t(((e,t)=>{function n(e){return this.__data__.has(e)}t.exports=n})),Sn=t(((e,t)=>{var n=C(),r=bn(),i=xn();function a(e){var t=-1,r=e==null?0:e.length;for(this.__data__=new n;++t<r;)this.add(e[t])}a.prototype.add=a.prototype.push=r,a.prototype.has=i,t.exports=a})),Cn=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length;++n<r;)if(t(e[n],n,e))return!0;return!1}t.exports=n})),wn=t(((e,t)=>{function n(e,t){return e.has(t)}t.exports=n})),Tn=t(((e,t)=>{var n=Sn(),r=Cn(),i=wn(),a=1,o=2;function s(e,t,s,c,l,u){var d=s&a,f=e.length,p=t.length;if(f!=p&&!(d&&p>f))return!1;var m=u.get(e),h=u.get(t);if(m&&h)return m==t&&h==e;var g=-1,_=!0,v=s&o?new n:void 0;for(u.set(e,t),u.set(t,e);++g<f;){var y=e[g],b=t[g];if(c)var x=d?c(b,y,g,t,e,u):c(y,b,g,e,t,u);if(x!==void 0){if(x)continue;_=!1;break}if(v){if(!r(t,function(e,t){if(!i(v,t)&&(y===e||l(y,e,s,c,u)))return v.push(t)})){_=!1;break}}else if(!(y===b||l(y,b,s,c,u))){_=!1;break}}return u.delete(e),u.delete(t),_}t.exports=s})),En=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e,r){n[++t]=[r,e]}),n}t.exports=n})),Dn=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e){n[++t]=e}),n}t.exports=n})),On=t(((e,t)=>{var n=w(),r=g(),i=l(),a=Tn(),o=En(),s=Dn(),c=1,u=2,d=`[object Boolean]`,f=`[object Date]`,p=`[object Error]`,m=`[object Map]`,h=`[object Number]`,_=`[object RegExp]`,v=`[object Set]`,y=`[object String]`,b=`[object Symbol]`,x=`[object ArrayBuffer]`,S=`[object DataView]`,C=n?n.prototype:void 0,T=C?C.valueOf:void 0;function E(e,t,n,l,g,C,w){switch(n){case S:if(e.byteLength!=t.byteLength||e.byteOffset!=t.byteOffset)return!1;e=e.buffer,t=t.buffer;case x:return!(e.byteLength!=t.byteLength||!C(new r(e),new r(t)));case d:case f:case h:return i(+e,+t);case p:return e.name==t.name&&e.message==t.message;case _:case y:return e==t+``;case m:var E=o;case v:var D=l&c;if(E||=s,e.size!=t.size&&!D)return!1;var O=w.get(e);if(O)return O==t;l|=u,w.set(e,t);var ee=a(E(e),E(t),l,g,C,w);return w.delete(e),ee;case b:if(T)return T.call(e)==T.call(t)}return!1}t.exports=E})),kn=t(((e,t)=>{function n(e,t){for(var n=-1,r=t.length,i=e.length;++n<r;)e[i+n]=t[n];return e}t.exports=n})),An=t(((e,t)=>{var n=kn(),r=h();function i(e,t,i){var a=t(e);return r(e)?a:n(a,i(e))}t.exports=i})),jn=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length,i=0,a=[];++n<r;){var o=e[n];t(o,n,e)&&(a[i++]=o)}return a}t.exports=n})),Mn=t(((e,t)=>{function n(){return[]}t.exports=n})),Nn=t(((e,t)=>{var n=jn(),r=Mn(),i=Object.prototype.propertyIsEnumerable,a=Object.getOwnPropertySymbols;t.exports=a?function(e){return e==null?[]:(e=Object(e),n(a(e),function(t){return i.call(e,t)}))}:r})),Pn=t(((e,t)=>{t.exports=_()(Object.keys,Object)})),Fn=t(((e,t)=>{var n=b(),r=Pn(),i=Object.prototype.hasOwnProperty;function a(e){if(!n(e))return r(e);var t=[];for(var a in Object(e))i.call(e,a)&&a!=`constructor`&&t.push(a);return t}t.exports=a})),In=t(((e,t)=>{var n=p(),r=Fn(),i=m();function a(e){return i(e)?n(e):r(e)}t.exports=a})),Ln=t(((e,t)=>{var n=An(),r=Nn(),i=In();function a(e){return n(e,i,r)}t.exports=a})),Rn=t(((e,t)=>{var n=Ln(),r=1,i=Object.prototype.hasOwnProperty;function a(e,t,a,o,s,c){var l=a&r,u=n(e),d=u.length;if(d!=n(t).length&&!l)return!1;for(var f=d;f--;){var p=u[f];if(!(l?p in t:i.call(t,p)))return!1}var m=c.get(e),h=c.get(t);if(m&&h)return m==t&&h==e;var g=!0;c.set(e,t),c.set(t,e);for(var _=l;++f<d;){p=u[f];var v=e[p],y=t[p];if(o)var b=l?o(y,v,p,t,e,c):o(v,y,p,e,t,c);if(!(b===void 0?v===y||s(v,y,a,o,c):b)){g=!1;break}_||=p==`constructor`}if(g&&!_){var x=e.constructor,S=t.constructor;x!=S&&`constructor`in e&&`constructor`in t&&!(typeof x==`function`&&x instanceof x&&typeof S==`function`&&S instanceof S)&&(g=!1)}return c.delete(e),c.delete(t),g}t.exports=a})),zn=t(((e,t)=>{t.exports=f()(u(),`DataView`)})),Bn=t(((e,t)=>{t.exports=f()(u(),`Promise`)})),Vn=t(((e,t)=>{t.exports=f()(u(),`Set`)})),Hn=t(((e,t)=>{t.exports=f()(u(),`WeakMap`)})),Un=t(((e,t)=>{var n=zn(),r=E(),i=Bn(),a=Vn(),o=Hn(),s=c(),l=T(),u=`[object Map]`,d=`[object Object]`,f=`[object Promise]`,p=`[object Set]`,m=`[object WeakMap]`,h=`[object DataView]`,g=l(n),_=l(r),v=l(i),y=l(a),b=l(o),x=s;(n&&x(new n(new ArrayBuffer(1)))!=h||r&&x(new r)!=u||i&&x(i.resolve())!=f||a&&x(new a)!=p||o&&x(new o)!=m)&&(x=function(e){var t=s(e),n=t==d?e.constructor:void 0,r=n?l(n):``;if(r)switch(r){case g:return h;case _:return u;case v:return f;case y:return p;case b:return m}return t}),t.exports=x})),Wn=t(((e,t)=>{var n=d(),r=Tn(),i=On(),a=Rn(),o=Un(),s=h(),c=S(),l=y(),u=1,f=`[object Arguments]`,p=`[object Array]`,m=`[object Object]`,g=Object.prototype.hasOwnProperty;function _(e,t,d,h,_,v){var y=s(e),b=s(t),x=y?p:o(e),S=b?p:o(t);x=x==f?m:x,S=S==f?m:S;var C=x==m,w=S==m,T=x==S;if(T&&c(e)){if(!c(t))return!1;y=!0,C=!1}if(T&&!C)return v||=new n,y||l(e)?r(e,t,d,h,_,v):i(e,t,x,d,h,_,v);if(!(d&u)){var E=C&&g.call(e,`__wrapped__`),D=w&&g.call(t,`__wrapped__`);if(E||D){var O=E?e.value():e,ee=D?t.value():t;return v||=new n,_(O,ee,d,h,v)}}return T?(v||=new n,a(e,t,d,h,_,v)):!1}t.exports=_})),Gn=t(((e,t)=>{var n=Wn(),r=x();function i(e,t,a,o,s){return e===t?!0:e==null||t==null||!r(e)&&!r(t)?e!==e&&t!==t:n(e,t,a,o,i,s)}t.exports=i})),Kn=t(((e,t)=>{var n=Gn();function r(e,t){return n(e,t)}t.exports=r})),qn=[`name`,`lastDate`,`folderId`,`modules`],Jn=new Set([`id`,...qn,`_placeholder`,`_stub`,`isStreaming`,`activeStreamingDisplayOptimizationMode`]);function z(e){return!!e&&typeof e==`object`&&e._placeholder===!0}function Yn(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function Xn(e){let t={};for(let n of Object.keys(e))Jn.has(n)||(t[n]=e[n]);return JSON.stringify(t)}function Zn(e){return Yn(Xn(e))}function Qn(e){for(let t of Object.keys(e)){if(Jn.has(t))continue;let n=e[t];if(n!=null&&(t!==`message`&&t!==`localLore`||!Array.isArray(n)||n.length!==0)&&(t!==`note`||n!==``)&&(t!==`fmIndex`||n!==-1))return!1}return!0}function $n(e,t){for(let n of qn)n in t?e[n]=t[n]:n in e&&delete e[n]}function er(e,t={}){let n=t.cacheLimitBytes??100663296,r=new Map,i=0,a=new Map,o=new Map,s=(e,t)=>`${e}/${t}`;function c(e,t){let o=r.get(e);o&&(r.delete(e),i-=o.bytes),t.bytes<=n&&(r.set(e,t),i+=t.bytes);for(let[e,t]of r){if(i<=n)break;r.delete(e),i-=t.bytes}a.size>=8192&&!a.has(e)&&a.delete(a.keys().next().value),a.set(e,t.fp)}async function l(t,n,i){let a=s(t,i),l=r.get(a);if(l)return r.delete(a),r.set(a,l),l;let u=o.get(a);if(u)return u;let d=e(t,n,i).then(e=>{if(o.get(a)!==d||!e||!Array.isArray(e.message)||e.id&&e.id!==i)return null;e.id=i,e.isStreaming=!1,delete e._placeholder,delete e._stub;let t=Xn(e),n={body:e,fp:Yn(t),bytes:t.length*2};return c(a,n),n});o.set(a,d);try{return await d}finally{o.get(a)===d&&o.delete(a)}}function u(e,t){let n={...t};return $n(n,e),n.id=e.id,n}return{async loadChat(e,t,n){if(!n?.id)return null;let r=await l(e,t,n.id);return r?u(n,r.body):null},async fillChats(e,t,n={}){let i={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e)||!t)return i;let o=n.loadBudgetBytes??1/0,c=Math.max(1,n.concurrency??6),d=[];for(let n=0;n<e.length;n++){let o=e[n];if(!z(o)||!o.id)continue;let c=r.get(s(t,o.id));c?(r.delete(s(t,o.id)),r.set(s(t,o.id),c),e[n]=u(o,c.body),a.set(s(t,o.id),c.fp),i.filled++):d.push(n)}let f=0;await Promise.all(Array.from({length:Math.min(c,d.length)},async()=>{for(;f<d.length;){if(i.loadedBytes>=o)return;let n=d[f++],r=e[n];try{let a=await l(t,n,r.id);a&&(e[n]=u(r,a.body),i.filled++,i.loadedBytes+=a.bytes)}catch(e){console.warn(`[plugin] failed to load a chat for a plugin copy`,e)}}}));for(let t of e)z(t)&&i.left++;return i},handedOutFingerprint(e,t){return a.get(s(e,t))},invalidate(e,t){if(e===void 0){r.clear(),o.clear(),i=0,a.clear();return}let n=t===void 0?`${e}/`:s(e,t);for(let e of o.keys())(t===void 0?e.startsWith(n):e===n)&&o.delete(e);for(let[e,a]of r)(t===void 0?e.startsWith(n):e===n)&&(r.delete(e),i-=a.bytes);for(let e of[...a.keys()])(t===void 0?e.startsWith(n):e===n)&&a.delete(e)},stats(){return{entries:r.size,bytes:i,handedOut:a.size}}}}function tr(e,t,n){if(!t)return{chat:e,outcome:`new`};let r=z(t);if(z(e))return Qn(e)||console.warn(`[plugin] edits to the body of a chat that was not loaded were ignored; read it with getChatFromIndex first`),$n(t,e),{chat:t,outcome:`unchanged`};if(t.id&&n.isGenerating?.(t.id))return!r&&n.equal(e,t)?{chat:t,outcome:`unchanged`}:{chat:t,outcome:`deferred`};if(r){let r=t.id?n.hydrator.handedOutFingerprint(n.chaId,t.id):void 0;return r!==void 0&&r===Zn(e)?($n(t,e),{chat:t,outcome:`unchanged`}):r===void 0&&(!Array.isArray(e.message)||e.message.length===0)?(console.warn(`[plugin] a chat that was not loaded was written back without messages — kept the stored chat (read it with getChatFromIndex first)`),{chat:t,outcome:`refused`}):(!e.id&&t.id&&(e.id=t.id),delete e._placeholder,{chat:e,outcome:`changed`})}return n.equal(e,t)?{chat:t,outcome:`unchanged`}:(!e.id&&t.id&&(e.id=t.id),{chat:e,outcome:`changed`})}function nr(e,t,n){let r=new Map;for(let e of t??[])e?.id&&!r.has(e.id)&&r.set(e.id,e);let i=new Set,a=[],o=[];for(let t of e){if(!t||typeof t!=`object`){a.push(t);continue}let e=t.id&&!i.has(t.id)?r.get(t.id):void 0;t.id&&i.add(t.id);let{chat:s,outcome:c}=e?tr(t,e,n):{chat:t,outcome:`new`};a.push(s),o.push({chatId:t.id,outcome:c,incoming:t})}return{chats:a,entries:o}}function rr(e){return e?.chatId?`id:${e.chatId}`:`v:${e?.role}\u0000${e?.time??``}\u0000${e?.data??``}`}function ir(e,t,n,r=6e4){let i=t.filter(e=>typeof e?.time==`number`&&e.time>=n-r);if(i.length===0)return e;let a=new Map(i.map(e=>[rr(e),e])),o=new Set,s=e.map(e=>{let t=rr(e),n=a.get(t);return n?(o.add(t),n):e});for(let e of i)o.has(rr(e))||s.push(e);return s}var ar=e(Kn(),1),B=er((e,t,n)=>Xe(e,t,n),{cacheLimitBytes:(He?32:96)*1024*1024});typeof window<`u`&&window.addEventListener(`risu-sync-data-arrived`,()=>B.invalidate());var or=50331648;async function sr(e){return!e?.chaId||!Array.isArray(e.chats)||await B.fillChats(e.chats,e.chaId,{concurrency:He?2:6}),e}async function cr(e){let t={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e.characters))return t;let n=A.db.characters?.[r(k)]?.chaId,i=[...e.characters].sort((e,t)=>Number(t?.chaId===n)-Number(e?.chaId===n));for(let e of i){if(!e?.chaId||!Array.isArray(e.chats))continue;let r=!!n&&e.chaId===n,i=await B.fillChats(e.chats,e.chaId,{concurrency:He?2:6,loadBudgetBytes:r?void 0:Math.max(0,or-t.loadedBytes)});t.filled+=i.filled,t.left+=i.left,t.loadedBytes+=i.loadedBytes}return t.left>0&&console.warn(`[plugin] getDatabase(): ${t.left} chat(s) were not loaded (over the ${or/1024/1024}MB read budget) and keep _placeholder: true — read them with getChatFromIndex`),t}async function lr(e,t,n){return B.loadChat(e,t,n)}function ur(e){return{chaId:e,hydrator:B,isGenerating:e=>Le(Pe(e)),equal:(e,t)=>(0,ar.default)(e,t)}}function dr(e,t){if(e!==r(k))return!1;let n=A.db.characters?.[e];return!!t&&n?.chats?.[n.chatPage]?.id===t}function fr(e){return(A.db.characters??[]).findIndex(t=>t?.chaId===e)}function pr(e,t,n){for(let n of t)n.chatId&&(n.outcome===`changed`||n.outcome===`new`?(B.invalidate(e,n.chatId),lt(e,n.chatId)):n.outcome===`deferred`&&br(e,n.chatId,n.incoming).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)}));n.trackCharacter&&dt(e),ut()}function mr(e,t){if(!e||typeof e!=`object`||!Array.isArray(e.chats)||!t?.chaId||e.chaId!==void 0&&e.chaId!==t.chaId)return[];let{chats:n,entries:r}=nr(e.chats,t.chats,ur(t.chaId));return e.chats=n.map(e=>e&&typeof e==`object`&&!z(e)?Ue(e):e),r}function hr(e,t){if(!e)return;let n=fr(e);pr(e,t,{trackCharacter:n!==-1&&n!==r(k)})}function gr(e,t){let n=A.db.characters?.[e];if(!n)return;let r=mr(t,n);A.db.characters[e]=t,hr(A.db.characters[e]?.chaId??n.chaId,r)}function _r(e){if(!Array.isArray(e))return()=>{};let t=new Map;for(let e of A.db.characters??[])e?.chaId&&!t.has(e.chaId)&&t.set(e.chaId,e);let n=[];for(let r of e){let e=r?.chaId?t.get(r.chaId):void 0;e&&r!==e&&n.push({chaId:e.chaId,entries:mr(r,e)})}return()=>{for(let{chaId:e,entries:t}of n)hr(e,t)}}var vr=9e5;function yr(e){return new Promise(t=>{let n,r=!1,i=e=>{r||(r=!0,clearTimeout(a),queueMicrotask(()=>n?.()),t(e))},a=setTimeout(()=>i(!1),vr);n=Fe.subscribe(te(`plugin-chat-wait-generation`,t=>{t.has(e)||i(!0)}))})}async function br(e,t,n){let i=Pe(t),a=r(Fe).get(i)?.startedAt??Date.now();if(Le(i)&&je()){if(je(i)&&!Ie(i)){Sr(e,t,n,a);return}xr(e,t,n,i,a).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)})}else await xr(e,t,n,i,a)}async function xr(e,t,n,r,i){for(let e=0;e<8&&Le(r);e++){if(!await yr(r))throw Error(`chat is still generating; the plugin write was dropped`);await Promise.resolve()}Sr(e,t,n,i)}function Sr(e,t,i,a){let o=fr(e);if(o===-1)return;let s=A.db.characters[o],c=(s.chats??[]).findIndex(e=>e?.id===t);if(c===-1)return;let l=s.chats[c],u={...i,id:t};z(l)||(u.message=ir(Array.isArray(i.message)?i.message:[],n(l.message??[]),a));let{chat:d,outcome:f}=tr(u,l,{...ur(e),isGenerating:()=>!1});(f===`changed`||f===`new`)&&(s.chats[c]=Ue(d)),pr(e,[{chatId:t,outcome:f,incoming:u}],{trackCharacter:o!==r(k)})}async function Cr(e,t,i){ze();let a=A.db.characters?.[e],o=a?.chats?.[t];if(!a||!o||!i||typeof i!=`object`)return;!i.id&&o.id&&(i.id=o.id);let s=a.chaId,c=i.id===o.id;if(z(i)){if(!c||!Qn(i))throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);$n(o,i),pr(s,[],{trackCharacter:e!==r(k)});return}let{chat:l,outcome:u}=tr(i,c?o:void 0,ur(s));if(u===`refused`)throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);if(u===`deferred`){await br(s,o.id,i);return}if(u===`unchanged`){pr(s,[],{trackCharacter:e!==r(k)});return}a.chats[t]=Ue(l);let d=a.chats[t];!c&&o.id&&B.invalidate(s,o.id),d.id&&B.invalidate(s,d.id),!dr(e,d.id)&&d.id&&await Ze(s,t,d.id,n(d)),pr(s,[],{trackCharacter:e!==r(k)})}function wr(e,t,n){return async(r,i)=>{let a=t.begin(),o=n.begin(i),s=()=>{a.end(),o()};i?.addEventListener(`abort`,s,{once:!0});try{let t=await e(r,i);return o(),t&&t.content instanceof ReadableStream?{...t,content:a.wrapContent(t.content)}:(i?.removeEventListener(`abort`,s),a.end(),t)}catch(e){throw i?.removeEventListener(`abort`,s),o(),a.end(),e}}}function Tr(e,t){let n=e.fetchStarted();return t().then(e=>(n(e?.status),e))}var Er=3e3,Dr=1e4;function Or(e){let t=(e.headers?.get?.(`content-type`)??``).toLowerCase();return t.includes(`text/event-stream`)||t.includes(`ndjson`)}function kr(){let e=`The plugin left this response open after its reply ended; closed by RisuPost.`;try{return new DOMException(e,`AbortError`)}catch{let t=Error(e);return t.name=`AbortError`,t}}function Ar(e=Er,t=Dr,n=Date.now){let r=0,i=new Set,a,o=e=>{a!==void 0&&clearTimeout(a),a=setTimeout(s,e)};function s(){if(a=void 0,r>0)return;let e=n(),s=1/0;for(let n of[...i]){let r=e-n.lastChunkAt;r<t?s=Math.min(s,t-r):(i.delete(n),n.close())}i.size>0&&s!==1/0&&o(Math.max(s,50))}let c=()=>{r=Math.max(0,r-1),!(r>0||i.size===0)&&o(e)};return{begin(){r++,a!==void 0&&(clearTimeout(a),a=void 0);let e=!1,t=()=>{e||(e=!0,c())};return{end:t,wrapContent(e){let n=e.getReader();return new ReadableStream({async pull(e){try{let r=await n.read();r.done?(t(),e.close()):e.enqueue(r.value)}catch(n){t(),e.error(n)}},cancel(e){return t(),n.cancel(e)}})}}},active:()=>r,openCount:()=>i.size,track(t,s){if(!s||!(t instanceof Response)||!t.body||!Or(t))return t;let c=t.body.getReader(),l=!1,u,d={lastChunkAt:n(),close(){if(!l){l=!0;try{u?.error(kr())}catch{}c.cancel().catch(()=>{})}}},f=()=>{l=!0,i.delete(d)};i.add(d),r===0&&a===void 0&&o(e);let p=new ReadableStream({start(e){u=e},async pull(e){try{let t=await c.read();if(l)return;t.done?(f(),e.close()):(d.lastChunkAt=n(),e.enqueue(t.value))}catch(t){if(l)return;f();try{e.error(t)}catch{}}},cancel(e){return f(),c.cancel(e)}},{highWaterMark:0});return new Response(p,{status:t.status,statusText:t.statusText,headers:t.headers})}}}function jr(e){if(typeof e!=`string`||!e)return``;try{let t=new URL(e);if(t.origin&&t.origin!==`null`)return t.origin+t.pathname}catch{}return e.split(/[?#]/,1)[0]}var Mr=`plugin-storage/`,Nr=67108864,Pr=3,Fr=500,Ir=3e4,Lr=new TextEncoder,Rr=new TextDecoder;function zr(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}var V=new Map;function Br(e,t){let n=q(e);return n?n.op===`set`&&n.hash===t:!G.has(e)&&V.get(e)===t}var H=new Map,Vr=null,U=new Map,Hr=0,Ur=Nr,W=!1,Wr=null,G=new Set,Gr=0,Kr=null,K=new Set,qr=new Map,Jr=new Map,Yr=new Set;function q(e){let t=qr.get(e);return t?.length?t[t.length-1].op:Jr.get(e)}function Xr(e){return Mr+Ot(e)}function Zr(){if(!W)for(let[e,t]of U){if(Hr<=Ur)break;U.delete(e),Hr-=t.bytes}}function Qr(e,t,n,r){V.set(e,r);let i=U.get(e);i&&(U.delete(e),Hr-=i.bytes),!(!W&&n>Ur)&&(U.set(e,{value:t,bytes:n,hash:r}),Hr+=n,Zr())}function $r(e){let t=U.get(e);t&&(U.delete(e),Hr-=t.bytes)}function ei(e){let t=U.get(e);if(t)return U.delete(e),U.set(e,t),t}async function ti(){await F.Init();let e=await F.getPluginStorageIndex(),t=new Map;for(let n of e.entries??[])typeof n?.key==`string`&&t.set(n.key,n.size??0);for(let e of new Set([...qr.keys(),...Jr.keys()])){let n=q(e);n&&(n.op===`set`?t.set(e,n.bytes.length):t.delete(e))}H=t,Gr=Date.now()}function J(){return Vr||=ti().catch(e=>{throw Vr=null,e}),Vr}async function ni(){return Kr||(Kr=(async()=>{Vr=null,await J(),G=new Set;for(let e of[...U.keys()])!H.has(e)&&!q(e)&&$r(e);for(let e of[...V.keys()])!H.has(e)&&!q(e)&&V.delete(e);for(let e of[...K])H.has(e)||K.delete(e);W&&await yi()})().finally(()=>{Kr=null}),Kr)}function ri(){Vr&&!Kr&&(Date.now()-Gr<Ir||ni().catch(e=>console.warn(`[pluginStorage] background index refresh failed`,e)))}async function ii(e){await J();let t=ei(e),n=q(e);if(n){if(n.op===`remove`)return null;if(t&&t.hash===n.hash)return t.value;try{return JSON.parse(Rr.decode(n.bytes))}catch(t){return console.warn(`[pluginStorage] unparseable pending value for "${e}"`,t),null}}if(t)return t.value;if(G.has(e))return null;let r=await F.getItem(Xr(e));if(!r||r.length===0)return H.delete(e),V.delete(e),null;let i,a=Rr.decode(r);try{i=JSON.parse(a)}catch(t){return console.warn(`[pluginStorage] unparseable value for "${e}" — treating as missing`,t),H.delete(e),K.add(e),null}return K.delete(e),H.set(e,r.length),Qr(e,i,r.length,zr(a)),i}function ai(e,t){return t.op===`set`?F.setItem(Xr(e),t.bytes).then(()=>{}):F.removeItem(Xr(e))}async function oi(e){for(;;){let t=qr.get(e);if(!t?.length)break;let n=t.splice(0),r=n[n.length-1],i=n.some(e=>e.sync)?Pr:1,a=1;for(;;){if(t.length){t.unshift(...n);break}Jr.set(e,r.op);try{await ai(e,r.op),Jr.delete(e);for(let e of n)e.resolve(e!==r);break}catch(t){if(Jr.delete(e),a>=i){let i=r.op.op===`set`?`write`:`remove`;console.error(`[pluginStorage] ${i} "${e}" failed after ${a} attempts`,t),n.some(e=>e.sync)&&P(`Plugin storage ${i} failed for "${e}": ${t instanceof Error?t.message:String(t)}`);for(let e of n)e.reject(t);break}await new Promise(e=>setTimeout(e,Fr*a)),a++}}}qr.delete(e),Yr.delete(e)}function si(e,t,n){return new Promise((r,i)=>{let a=qr.get(e);a||qr.set(e,a=[]),a.push({op:t,sync:n,resolve:r,reject:i}),Yr.has(e)||(Yr.add(e),oi(e))})}async function ci(e,t){if(t===void 0)return li(e);await J();let n=JSON.stringify(t),r=Lr.encode(n),i=zr(n);Br(e,i)?Qr(e,t,r.length,i):await si(e,{op:`set`,bytes:r,hash:i},!1)||(K.delete(e),H.set(e,r.length),G.delete(e),Qr(e,t,r.length,i))}async function li(e){await J(),(!H.has(e)&&G.has(e)||!await si(e,{op:`remove`},!1))&&(H.delete(e),G.add(e),$r(e),V.delete(e))}async function ui(){await J();for(let e of[...H.keys()])await li(e)}function di(){return ri(),[...H.keys()]}function fi(e){return di()[e]??null}function pi(){return ri(),H.size}function mi(){let e=0;for(let t of H.values())e+=t;return e}function hi(e){return H.get(e)}function gi(e){return H.has(e)}async function _i(){await F.getPluginStorageAll((e,t)=>{vi(e,t)})}function vi(e,t){if(U.has(e)||q(e)||G.has(e))return;let n;try{n=JSON.parse(t)}catch(t){console.warn(`[pluginStorage] unparseable value for "${e}" — treating as missing`,t),H.delete(e),K.add(e);return}K.delete(e);let r=Lr.encode(t).length;return H.set(e,r),Qr(e,n,r,zr(t)),n}async function yi(){let e=[...H.keys()].filter(e=>!U.has(e)&&!K.has(e));for(let t=0;t<e.length;t+=8)await Promise.all(e.slice(t,t+8).map(e=>ii(e)))}function bi(){return Wr||=(async()=>{await J(),W=!0;try{await _i()}catch(e){console.warn(`[pluginStorage] bulk preload failed, reading keys one by one`,e)}await yi()})().catch(e=>{throw Wr=null,W=!1,e}),Wr}async function xi(){await ni();let e={},t=(t,n)=>{n!=null&&Object.defineProperty(e,t,{value:n,enumerable:!0,writable:!0,configurable:!0})};try{await F.getPluginStorageAll((e,n)=>{t(e,vi(e,n))})}catch(e){console.warn(`[pluginStorage] bulk snapshot failed, reading keys one by one`,e)}let n=[...H.keys()].filter(t=>!Object.prototype.hasOwnProperty.call(e,t));for(let e=0;e<n.length;e+=8){let r=n.slice(e,e+8),i=await Promise.all(r.map(e=>ii(e)));r.forEach((e,n)=>t(e,i[n]))}return e}function Si(e){let t=ei(e);return t?t.value:(!W&&H.has(e)&&console.warn(`[pluginStorage] sync read of "${e}" before preload — returning null`),null)}function Ci(e,t){si(e,t,!0).catch(()=>{})}function wi(e,t){if(t===void 0)return Ti(e);let n=JSON.stringify(t),r=Lr.encode(n),i=zr(n);Br(e,i)?Qr(e,t,r.length,i):(K.delete(e),H.set(e,r.length),G.delete(e),Qr(e,t,r.length,i),Ci(e,{op:`set`,bytes:r,hash:i}))}function Ti(e){let t=H.delete(e);$r(e),V.delete(e),G.add(e),(t||q(e))&&Ci(e,{op:`remove`})}function Ei(){for(let e of[...H.keys()])Ti(e)}function Di(e){let t=e.now??(()=>Date.now()),n=new Map;function r(r){if(n.has(r))return;let i=t(),a=null,o=null,s=!1,c=()=>{s=!0,o&&clearTimeout(o),o=null,n.get(r)===c&&n.delete(r)},l=()=>{if(o=null,s)return;let n=t(),u=n-i<3e4&&e.busy(r);e.live()||u?a=null:a===null&&(a=n),a!==null&&n-a>=2e3?(c(),Promise.resolve().then(()=>e.restart(r)).catch(e=>{console.error(`[RisuAI Plugin: ${r}] Restart after back failed:`,e)})):o=setTimeout(l,250)};n.set(r,c),l()}function i(e){n.get(e)?.()}return{schedule:r,cancel:i,pending:e=>n.has(e)}}var Oi=67108864,Y=new Map,ki=0;function Ai(e){let t=Y.get(e);if(t)return Y.delete(e),Y.set(e,t),t.items;let n=bt(e);return n&&Ni(e,n),n??void 0}var ji=Symbol(`risu.plugin.hydrated`);function Mi(e,t){Object.defineProperty(e,ji,{value:t,enumerable:!1,configurable:!0,writable:!0})}function Ni(e,t){let n=0;for(let e of t)for(let t of e)n+=t.length*2;if(n>Oi)return;let r=Y.get(e);r&&(Y.delete(e),ki-=r.bytes),Y.set(e,{items:t,bytes:n}),ki+=n;for(let[e,t]of Y){if(ki<=Oi)break;Y.delete(e),ki-=t.bytes}}async function Pi(e){let t=Ai(e.id);if(t)return t;let n=await _t(e);return Ni(e.id,n),n}var Fi=4096,Ii=new Map;function Li(e){let t=2166136261,n=16777619,r=e.map(e=>e.join(`\0`)).join(``);for(let e=0;e<r.length;e++){let i=r.charCodeAt(e);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function Ri(e,t){Ii.size>=Fi&&Ii.delete(Ii.keys().next().value),Ii.set(e,Li(t))}function zi(e,t){let n=Ii.get(e.id);if(n!==void 0)return n===Li(t);let r=Ai(e.id);return!!r&&Ui(r,t)}function Bi(e,t,n,r,i){if(zi(e,n))return`restore`;let a=t[ji];return a!==void 0&&a!==e.id?(console.warn(`[plugin] ${i} asset list was written from a stale read (manifest ${a} → ${e.id}) — keeping the stored manifest, discarding the write`),`discard`):a===e.id||!r&&Ii.has(e.id)?`inline`:(console.warn(`[plugin] ${i} asset list was written from a lazy (never hydrated) read — keeping the stored manifest, discarding the write`),`discard`)}async function Vi(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;try{let t=await Pi(e.additionalAssetManifest);Ri(e.additionalAssetManifest.id,t),Mi(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest}catch(e){console.warn(`[plugin] failed to load character assets for plugin snapshot`,e)}return e}function Hi(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;let t=Ai(e.additionalAssetManifest.id);return t&&(Ri(e.additionalAssetManifest.id,t),Mi(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest),e}function Ui(e,t){if(e.length!==t.length)return!1;for(let n=0;n<e.length;n++){let r=e[n],i=t[n];if(r.length!==i.length)return!1;for(let e=0;e<r.length;e++)if(r[e]!==i[e])return!1}return!0}function Wi(e,t){let n=t?.additionalAssetManifest;return!e||!n||!Array.isArray(e.additionalAssets)||(Bi(n,e,e.additionalAssets,!!e.additionalAssetManifest,`character`)===`inline`?delete e.additionalAssetManifest:(delete e.additionalAssets,e.additionalAssetManifest=n)),e}async function Gi(e){if(!e||Array.isArray(e.assets)||!e.assetManifest)return e;try{let t=await Pi(e.assetManifest);Ri(e.assetManifest.id,t),Mi(e,e.assetManifest.id),e.assets=t.map(e=>[...e]),delete e.assetManifest}catch(e){console.warn(`[plugin] failed to load module assets for plugin snapshot`,e)}return e}async function Ki(e){let t=[...Array.isArray(e.modules)?e.modules:[],...Array.isArray(e.personas)?e.personas.map(e=>e?.embeddedModule):[]],n=Array.isArray(e.characters)?e.characters:[];await Promise.all([...t.map(e=>Gi(e)),...n.map(e=>Vi(e))])}function qi(e,t){let n=t?.assetManifest;return!e||!n||!Array.isArray(e.assets)||(Bi(n,e,e.assets,!!e.assetManifest,`module`)===`inline`?delete e.assetManifest:(delete e.assets,e.assetManifest=n)),e}function Ji(e,t,n){if(!Array.isArray(t)||!n)return t;if(e===`characters`){let e=new Map((n.characters??[]).map(e=>[e?.chaId,e]));for(let n of t)n&&n.chaId!==void 0&&Wi(n,e.get(n.chaId))}else if(e===`modules`){let e=new Map((n.modules??[]).map(e=>[e?.id,e]));for(let n of t)n&&qi(n,e.get(n.id))}else if(e===`personas`){let e=new Map((n.personas??[]).map(e=>[e?.id,e]));t.forEach((t,r)=>{let i=(t?.id===void 0?void 0:e.get(t.id))??n.personas?.[r];t?.embeddedModule&&i?.embeddedModule&&qi(t.embeddedModule,i.embeddedModule)})}return t}var Yi=`pluginCustomStorage`;function Xi(){return new Proxy({},{get(e,t){if(typeof t==`string`)return Si(t)??void 0},set(e,t,n){return typeof t==`string`&&wi(t,n),!0},deleteProperty(e,t){return typeof t==`string`&&Ti(t),!0},has(e,t){return typeof t==`string`&&gi(t)},ownKeys(){return di()},getOwnPropertyDescriptor(e,t){if(typeof t==`string`&&gi(t))return{value:Si(t)??void 0,writable:!0,enumerable:!0,configurable:!0}}})}function Zi(e){if(e&&typeof e==`object`)for(let[t,n]of Object.entries(e))wi(t,n)}function Qi(e){return e?.nodeOnlyFullStorageAccess===!0}function $i(e,t){return e===`pluginCustomStorage`&&(Zi(t),!0)}async function ea(e,t,n){let r=await t(e),i=[...n.get()];for(let e of r){let t=i.findIndex(t=>t.name===e.name);t===-1?i.push(e):i[t]=e}n.set(i)}i();var ta=new Map,X=[],na=class e{#e;#t;pluginName;__classType=`REMOTE_REQUIRED`;constructor(e,t=``,n){if(e.getAttribute(`freezed`))throw Error(`This element cannot be accessed by SafeELement`);this.#e=e,this.#t=n??e,this.pluginName=t}appendChild(e){this.#e.appendChild(e.#e)}removeChild(e){this.#e.removeChild(e.#e)}replaceChild(e,t){this.#e.replaceChild(e.#e,t.#e)}replaceWith(e){this.#e.replaceWith(e.#e)}cloneNode(t=!1){let n=this.#e.cloneNode(t);return new e(n,this.pluginName)}prepend(e){this.#e.prepend(e.#e)}remove(){this.#e.remove()}innerText(){return this.#e.innerText}textContent(){return this.#e.textContent}setTextContent(e){this.#e.textContent=e}setInnerText(e){this.#e.innerText=e}setAttribute(e,t){if(!e.startsWith(`x-`))throw Error(`Can only set attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);this.#e.setAttribute(e,t)}getAttribute(e){if(!e.startsWith(`x-`))throw Error(`Can only get attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);return this.#e.getAttribute(e)}setStyle(e,t){this.#e.style[e]=t}getStyle(e){return this.#e.style[e]}getStyleAttribute(){return this.#e.getAttribute(`style`)||``}setStyleAttribute(e){this.#e.setAttribute(`style`,e)}addClass(e){this.#e.classList.add(e)}removeClass(e){this.#e.classList.remove(e)}setClassName(e){this.#e.className=e}getClassName(){return this.#e.className}hasClass(e){return this.#e.classList.contains(e)}focus(){this.#e.focus()}getChildren(){let t=[];return this.#e.childNodes.forEach(n=>{n instanceof HTMLElement&&t.push(new e(n,this.pluginName))}),new ia(t)}getParent(){return this.#e.parentElement?new e(this.#e.parentElement,this.pluginName):null}getInnerHTML(){return this.#e.innerHTML}getOuterHTML(){return this.#e.outerHTML}clientHeight(){return this.#e.clientHeight}clientWidth(){return this.#e.clientWidth}clientTop(){return this.#e.clientTop}clientLeft(){return this.#e.clientLeft}nodeName(){return this.#e.nodeName}nodeType(){return this.#e.nodeType}querySelectorAll(t){let n=this.#e.querySelectorAll(t),r=[];return n.forEach(t=>{t instanceof HTMLElement&&r.push(new e(t,this.pluginName))}),new ia(r)}querySelector(t){let n=this.#e.querySelector(t);return n instanceof HTMLElement?new e(n,this.pluginName):null}getElementById(e){return this.querySelector(`#`+e)}getElementsByClassName(e){return this.querySelectorAll(`.`+e)}getClientRects(){return this.#e.getClientRects()}getBoundingClientRect(){return this.#e.getBoundingClientRect()}setInnerHTML(e){let t=fe.sanitize(e);this.#e.innerHTML=t}setOuterHTML(e){let t=fe.sanitize(e);this.#e.outerHTML=t}scrollIntoView(e){this.#e.scrollIntoView(e)}#n=new Map;async addEventListener(e,t,n){let r=typeof n==`boolean`?{capture:n}:n||{};e===`wheel`&&(r={...r,passive:!0});let i=[`click`,`dblclick`,`contextmenu`,`mousedown`,`mouseup`,`mousemove`,`mouseover`,`mouseleave`,`pointercancel`,`pointerdown`,`pointerenter`,`pointerleave`,`pointermove`,`pointerout`,`pointerover`,`pointerup`,`scroll`,`scrollend`,`wheel`],a=[`keydown`,`keyup`,`keypress`],o=M(),s=e=>e instanceof MouseEvent?{type:e.type,clientX:e.clientX,clientY:e.clientY,button:e.button,buttons:e.buttons,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:e instanceof KeyboardEvent?{type:e.type,key:e.key,code:e.code,repeat:e.repeat,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:{type:e.type};if(i.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{t(s(e))},options:r};return this.#n.set(o,n),X.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}if(a.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{let n=0;try{n=crypto.getRandomValues(new Uint32Array(1))[0]/100%100}catch{}setTimeout(()=>{t(s(e))},n)},options:r};return this.#n.set(o,n),X.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}throw Error(`Event listener of type '${e}' is not allowed for security reasons.`)}removeEventListener(e,t,n){let r=this.#n.get(t);if(r){r.eventTarget.removeEventListener(r.type,r.listener,r.options);let e=X.indexOf(r);e!==-1&&X.splice(e,1),this.#n.delete(t)}}matches(e){return this.#e.matches(e)}},ra=class extends na{__classType=`REMOTE_REQUIRED`;constructor(e,t=``){super(e.documentElement,t,e)}createElement(e){return Nt.includes(e.toLowerCase())||(console.warn(`Creation of <${e}> elements is restricted. Creating a <div> instead.`),e=`div`),e.toLowerCase()===`a`&&console.warn(`<a> can be created but href attribute cannot be set directly for security reasons. Use .createAnchorElement(href: string) to create safe anchor elements.`),new na(document.createElement(e),this.pluginName)}createAnchorElement(e){let t=document.createElement(`a`);try{let n=new URL(e);if(n.protocol!==`http:`&&n.protocol!==`https:`)throw Error(`Invalid protocol`);t.setAttribute(`href`,n.toString())}catch{console.warn(`Invalid URL provided for anchor element: ${e}. Setting href to '#' instead.`),t.setAttribute(`href`,`#`)}return new na(t,this.pluginName)}},ia=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e=[]){this.#e=e}at(e){return this.#e.at(e)}length(){return this.#e.length}push(e){this.#e.push(e)}},aa=class{__classType=`REMOTE_REQUIRED`;#e;#t;#n;#r;constructor(e,t,n,r){this.#e=e,this.#t=t,this.#n=new ia(n),this.#r=new ia(r)}getType(){return this.#e}getTarget(){return this.#t}getAddedNodes(){return this.#n}getRemovedNodes(){return this.#r}},oa=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e,t=``){this.#e=new MutationObserver(n=>{let r=n.map(e=>{let n=e=>{let n=[];return e.forEach(e=>{e instanceof HTMLElement&&n.push(new na(e,t))}),n};return{type:e.type,target:new na(e.target,t),addedNodes:n(e.addedNodes),removedNodes:n(e.removedNodes)}}),i=new ia([]);for(let e of r)i.push(new aa(e.type,e.target,e.addedNodes,e.removedNodes));e(i)})}observe(e,t){let n=M();e.setAttribute(`x-identifier`,n);let r=document.querySelector(`[x-identifier="${n}"]`);r&&(this.#e.observe(r,t),e.setAttribute(`x-identifier`,``))}disconnect(){this.#e.disconnect()}},sa=new Map,Z=(e,t)=>{sa.has(e)||sa.set(e,[]),sa.get(e)?.push(t)},ca=(e,t)=>()=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)},la=e=>{let t=O.findIndex(t=>t.id===e);t!==-1&&O.splice(t,1)},ua=e=>{for(let t=O.length-1;t>=0;t--)O[t].pluginName===e&&O.splice(t,1)},da=async e=>{let t=sa.get(e),n=Q.find(t=>t.name===e);if(n){let t=Q.findIndex(t=>t.name===e);t!==-1&&Q.splice(t,1)}if(t){sa.delete(e);let n=[];for(let r of t)try{let e=r();e instanceof Promise&&n.push(e)}catch(t){console.error(`Error in unload callback for plugin ${e}:`,t)}n.length>0&&await Promise.any([Promise.allSettled(n),tt(1e3)])}for(let t=X.length-1;t>=0;t--){let n=X[t];n.pluginName===e&&(n.eventTarget.removeEventListener(n.type,n.listener,n.options),X.splice(t,1))}try{n?.host?.terminate()}catch(t){console.error(`Error terminating plugin ${e}:`,t)}},fa=`cache/plugin-permissions/state.json`,pa=!1,ma=e=>new Promise(t=>{let n=!1,r,i=()=>{n||(n=!0,r?.(),e.removeEventListener(`abort`,i),t())};e.addEventListener(`abort`,i),r=ae.subscribe(te(`plugin-permission-wait-alert`,e=>{e.type===`none`&&i()})),n&&r()}),ha=De({read:()=>Tt(fa),write:e=>Et(fa,e),remove:()=>kt(fa),prompt:async e=>{let{default:t}=await a(async()=>{let{default:e}=await import(`./PluginPermissionDialog-Bz0I5vDR.js`);return{default:e}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16])),{default:n}=await a(async()=>{let{default:e}=await import(`./GuardedRoot-Cr8FjSUj.js`);return{default:e}},__vite__mapDeps([17,18,1,2,3,12,4,5,8,9]));if(await ma(e.signal),e.signal.aborted)return null;pa=!0,ya();try{return await new Promise(r=>{let i=!1,a=e=>{i||(i=!0,dn(null),r(e),setTimeout(()=>{o(c)},300))},c=s(n,{target:document.body,props:{component:t,props:{prompt:e,onDone:a},where:`plugin-permission`,onfail:()=>{i||(i=!0,dn(null),r(null))},ondismiss:()=>{o(c)}}});dn(()=>a(null))})}finally{dn(null),pa=!1,ya()}},onDenied:e=>Je(v.pluginPermissionDenyGuide.replace(`{}`,e.join(`", "`)))});typeof window<`u`&&window.addEventListener(`pagehide`,()=>ha.cancelAll());var ga=!1,_a=!1;function va(e){e.style.zIndex=ga||pa?`40`:`1000`}function ya(){for(let e of R)va(e)}function ba(){_a||(_a=!0,ae.subscribe(te(`plugin-alert-layer`,e=>{ga=e.type!==`none`;for(let e of R)va(e)})))}async function xa(){await ha.resetAll()}async function Sa(e){let t=A.db.plugins?.find(t=>t.name===e);t?.script&&await ha.resetScript(await nt(new TextEncoder().encode(t.script)))}var Ca=[`risuai.xyz`,`risuai.net`,`sionyw.com`],wa=[`x-api-key`,`authorization`,`proxy-authorization`],Ta=(e,t)=>{let i=Ga(),a=Oe(t.script,nt),o=async(e,n=!1)=>ha.request(t.name,await a(),e,n),s=async()=>{let e=A.db.characters?.[j()];return await sr(await Vi(e&&n(e)))},c=e=>{i.setChar(Wi(e,A.db.characters?.[Ve(e?.chaId)]))},l=e=>({...e??{},...e?.logCategory?{}:{logCategory:`other`,logSource:`plugin`},logPlugin:t.name}),u=Ar(),d=pt(),f=!1,p=new Set,m=new Set;return{risuFetch:(e,t)=>{console.error(`[DEPRECATION WARNING] risuFetch is deprecated and will be removed in future versions. Please use nativeFetch instead.`);for(let t of Ca)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)wa.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to only work with nativeFetch.`);return Tr(d,()=>i.risuFetch(e,l(t)))},nativeFetch:(e,t)=>{for(let t of Ca)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)wa.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to use server-side approch with write-only api access in the future for better security.`);let r=u.active()>0;return Tr(d,()=>i.nativeFetch(e,l(t))).then(he).then(ye).then(e=>u.track(e,r))},getChar:s,setChar:c,addProvider:(e,n,i)=>{console.warn(`[WARN] addProvider is a powerful API that can potentially be unsafe if used incorrectly. addProvider's functionality might be limited or changed in future updates to ensure security. please use other APIs if possible.`);let a=r(I);a.push(e);let s=async(e,n)=>await o(`provider`,`periodically`)?(e.mode=`v3`,c(e,n)):{success:!1,content:`Provider permission denied for plugin '${t.name}'`},c=wr(n,u,d);L.providers.set(e,s),L.providerOptions.set(e,i??{}),I.set(a);let l={id:`pluginmodel:::${e}`,name:i?.model?.name??e,shortName:i?.model?.shortName??e,fullName:i?.model?.fullName??e,internalID:i?.model?.internalID??`pluginmodel:::${e}`,provider:xt.AsIs,format:St.Plugin,flags:i?.model?.flags??[wt.hasFullSystemPrompt],parameters:i?.model?.parameters??[`temperature`,`top_p`,`frequency_penalty`,`presence_penalty`,`repetition_penalty`,`min_p`,`top_a`,`top_k`,`thinking_tokens`],tokenizer:i?.model?.tokenizer??Ct.Unknown};rt.push(l),Z(t.name,()=>{let t=L.providers.get(e);(t===s||t===void 0)&&(L.providers.delete(e),L.providerOptions.delete(e));let n=r(I),i=n.indexOf(e);i!==-1&&(n.splice(i,1),I.set(n));let a=rt.indexOf(l);a!==-1&&rt.splice(a,1)})},addTTSPreprocessor:async e=>{ve(e),Z(t.name,()=>ge(e))},addTTSPostprocessor:async e=>{de(e),Z(t.name,()=>pe(e))},addRisuScriptHandler:(e,n)=>{i.addRisuScriptHandler(e,n),Z(t.name,()=>i.removeRisuScriptHandler(e,n))},removeRisuScriptHandler:i.removeRisuScriptHandler,addRisuReplacer:async(e,n)=>{await o(`replacer`,`periodically`)&&(i.addRisuReplacer(e,n),Z(t.name,()=>i.removeRisuReplacer(e,n)))},removeRisuReplacer:i.removeRisuReplacer,addRisuChatListener:async(e,n)=>{await o(`replacer`,`periodically`)&&(i.addRisuChatListener(e,n),Z(t.name,()=>i.removeRisuChatListener(e,n)))},removeRisuChatListener:i.removeRisuChatListener,setDatabaseLite:e=>{if(e&&Object.hasOwn(e,`plugins`)){let t={...e};return delete t.plugins,i.setDatabaseLite(t)}return i.setDatabaseLite(e)},setDatabase:i.setDatabase,loadPlugins:i.loadPlugins,readImage:i.readImage,readInlay:async e=>await o(`inlay`,`periodically`)?await ke(e):null,createInlay:async(e,t)=>{if(!await o(`inlay`,`periodically`))return null;let n=typeof e==`object`&&!!e&&!(e instanceof Uint8Array)&&!(e instanceof ArrayBuffer)&&!ArrayBuffer.isView(e)&&!(typeof Blob<`u`&&e instanceof Blob)&&`data`in e,r=n?e.data:e,i=(n?e.name:void 0)??t?.name,a=(n?e.ext:void 0)??t?.ext,s,c;if(r instanceof Uint8Array)s=r;else if(r instanceof ArrayBuffer)s=new Uint8Array(r);else if(ArrayBuffer.isView(r))s=new Uint8Array(r.buffer,r.byteOffset,r.byteLength);else if(typeof Blob<`u`&&r instanceof Blob)s=new Uint8Array(await r.arrayBuffer()),r.type&&r.type.includes(`/`)&&(c=r.type.split(`/`)[1]?.split(`;`)[0]?.toLowerCase());else if(typeof r==`string`){let e=/^data:([^;,]+);base64,(.*)$/i.exec(r),t=e?e[2]:r;e?.[1]?.includes(`/`)&&(c=e[1].split(`/`)[1]?.toLowerCase());let n=atob(t);s=new Uint8Array(n.length);for(let e=0;e<n.length;e++)s[e]=n.charCodeAt(e)}else throw Error(`createInlay: unsupported data type`);c===`jpeg`&&(c=`jpg`);let l=(a?.replace(/^\./,``)||c||`png`).toLowerCase(),u=i&&i.includes(`.`)?i:`${i||`inlay`}.${l}`;return await Ae({name:u,data:s})},saveAsset:i.saveAsset,getDatabase:async(e=`all`)=>{if(!await o(`db`,`periodically`))return null;let r=A.db,i={};for(let t of $)(e===`all`||e.includes(t))&&(i[t]=n(r[t]));return await Ki(i),await cr(i),`pluginCustomStorage`in i&&(Qi(t)?i[Yi]=await xi():Ea.has(t.name)||(Ea.add(t.name),console.warn(`[RisuAI Plugin: ${t.name}] getDatabase() returns an empty pluginCustomStorage on PocketRisu. Read other plugins' values with pluginStorage.getItem(key), or allow full storage access for this plugin in Settings > Plugins. See docs/en/plugin-storage.md.`))),i},installPlugin:qa,changeColorScheme:e=>{ot(e)},setColorScheme:e=>{for(let t of[`bgcolor`,`darkbg`,`borderc`,`selected`,`draculared`,`textcolor`,`textcolor2`,`darkBorderc`,`darkbutton`,`type`])if(typeof e[t]!=`string`)throw Error(`Invalid color scheme: missing or invalid '${t}'`);if(e.type!==`light`&&e.type!==`dark`)throw Error(`Invalid color scheme type: must be "light" or "dark"`);let t=A.db;t.colorSchemeName=`custom`,t.colorScheme=e,st()},getColorScheme:()=>{let e=A.db;return{name:e.colorSchemeName,scheme:n(e.colorScheme)}},changeTextTheme:e=>{if(![`standard`,`highcontrast`].includes(e))throw Error(`Invalid text theme: ${e}`);let t=A.db;t.textTheme=e,at()},setCustomTextTheme:e=>{for(let t of[`FontColorStandard`,`FontColorBold`,`FontColorItalic`,`FontColorItalicBold`,`FontColorQuote1`,`FontColorQuote2`])if(typeof e[t]!=`string`)throw Error(`Invalid text theme: missing or invalid '${t}'`);let t=A.db;t.textTheme=`custom`,t.customTextTheme=e,at()},getTextTheme:()=>{let e=A.db;return{name:e.textTheme,customTheme:n(e.customTextTheme)}},getArg:i.getArg,setArg:i.setArg,getArgument:async e=>{let n=N();for(let r of n.plugins)if(r.name===t.name)return r.realArg[e]},setArgument:async(e,n)=>{let r=N();for(let i of r.plugins)i.name===t.name&&(i.realArg[e]=n)},getCharacterFromIndex:async e=>{let t=A.db,r=Object.keys(t.characters)[e];return r?await sr(await Vi(n(t.characters[r]))):null},setCharacterToIndex:(e,t)=>{let n=A.db,r=Object.keys(n.characters)[e];r&&gr(Number(r),Wi(t,n.characters[r]))},getChatFromIndex:async(e,t)=>{let r=A.db,i=Object.keys(r.characters)[e];if(i){let e=r.characters[i].chats?.[t];if(e)return e._placeholder?e.id?await lr(r.characters[i].chaId,t,n(e)):null:n(e)}return null},parseRisuChat:async(e,t)=>{let n=A.db.characters[j()];if(!n)throw Error(`No character selected`);let r=n.chats?.[Re(n)];if(!r)throw Error(`No active chat found`);let i=t?.messageIndex??-1;if(!Number.isInteger(i)||i<-1||i>=r.message.length)throw Error(`Invalid messageIndex: ${i}`);let a=t?.role,o={...a?{chatRole:a}:{},...t?.cbsConditions??{}},s=Ee(e??``,{chara:n,chatID:i,role:a,runVar:t?.runVar,rmVar:t?.rmVar,tokenizeAccurate:t?.tokenizeAccurate,cbsConditions:o});return t?.processRegex?(await Te(n,s,`editprocess`,i,o)).data:s},setChatToIndex:async(e,t,n)=>{let r=A.db,i=Object.keys(r.characters)[e];i&&await Cr(Number(i),t,n)},getCurrentCharacterIndex:()=>j(),getCurrentChatIndex:()=>{let e=A.db,t=j(),n=Re(e.characters?.[t]);return typeof n==`number`?n:-1},getDeactivatedCharacterIds:async()=>await o(`db`,`periodically`)?(A.db.nodeOnlyArchivedCharacters??[]).filter(e=>e?.chaId&&!e.trashedAt).map(e=>e.chaId):null,getCurrentLorebookEntries:()=>{let e=j(),t=A.db.characters[e];if(!t)return[];let r=Re(t),i=t.globalLore??[],a=t.chats?.[r]?.localLore??[],o=Be(e,()=>be(),r);return n(i.concat(a).concat(o))},getCharacter:s,setCharacter:c,showContainer:(n=`fullscreen`)=>{let r=tn(e);switch(e.style.display=`block`,n){case`fullscreen`:e.parentElement!==document.body&&document.body.appendChild(e),e.style.position=`fixed`,e.style.top=`0`,e.style.left=`0`,e.style.width=`100%`,e.style.height=`100%`,e.style.border=`none`,nn(e,r),cn(e,()=>Aa.schedule(t.name)),Aa.cancel(t.name),ba(),va(e);break;default:return}},hideContainer:()=>{on(e)},getRootDocument:async()=>await o(`mainDom`)?new ra(document,t.name):null,registerSetting:(e,n,r=``,i=`none`,a)=>{if(i!==`html`&&i!==`img`&&i!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof e!=`string`||e.trim()===``)throw Error(`name must be a non-empty string`);let o=a||M(),s={id:o,name:e,icon:r,iconType:i,callback:n,pluginName:t.name},c=ne.findIndex(e=>e.id===o);return c===-1?ne.push(s):ne[c]=s,p.has(o)||(p.add(o),Z(t.name,ca(o,ne))),{id:o}},registerBodyIntercepter:async e=>{if(await o(`replacer`)===!1)return null;let n=M();return se.push({id:n,callback:e}),Z(t.name,()=>{let e=se.findIndex(e=>e.id===n);e!==-1&&se.splice(e,1)}),{id:n}},unregisterBodyIntercepter:e=>{let t=se.findIndex(t=>t.id===e);t!==-1&&se.splice(t,1)},registerButton:(e,n)=>{let{name:r,icon:i,iconType:a,location:o,id:s}=e;if(o||=`action`,a!==`html`&&a!==`img`&&a!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof r!=`string`||r.trim()===``)throw Error(`name must be a non-empty string`);if(typeof i!=`string`)throw Error(`icon must be a string`);let c=s||M(),l={name:r,icon:i,iconType:a,callback:n,id:c,pluginName:t.name},u=[D,ee,re];for(let e of u){let n=e.findIndex(e=>e.id===c);if(n!==-1)return e[n]=l,m.has(c)||(m.add(c),Z(t.name,ca(c,e))),{id:c}}switch(o){case`action`:D.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,ca(l.id,D)));break;case`hamburger`:ee.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,ca(l.id,ee)));break;case`chat`:re.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,ca(l.id,re)));break;default:throw Error(`Invalid location for button`)}return{id:c}},setChatPanel:(e,n={})=>{let r=n.id||`${t.name}:default`;if(e===null||e===``)return la(r),{id:r};if(typeof e!=`string`)throw Error(`content must be a string or null`);let i={id:r,pluginName:t.name,html:fe.sanitize(e),className:typeof n.className==`string`?fe.sanitize(n.className,{ALLOWED_TAGS:[],ALLOWED_ATTR:[]}):void 0},a=O.findIndex(e=>e.id===r);return a===-1?O.push(i):O[a]=i,f||(f=!0,Z(t.name,()=>ua(t.name))),{id:r}},registerMCP:ue,unregisterMCP:_e,unregisterUIPart:e=>{let t=t=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)};t(ne),t(D),t(ee),t(re),la(e)},log:e=>{},createMutationObserver(e){let n=new oa(e,t.name);return Z(t.name,()=>{n.disconnect()}),n},onUnload:e=>{Z(t.name,e)},getFetchLogs:async()=>await o(`fetchLogs`)?(await vt()).map(e=>({url:jr(e.url),body:e.requestBody??``,status:e.status,response:e.responseBody,timestamp:e.timestamp})):null,alert:e=>Ye(e),alertConfirm:e=>qe(e),alertError:e=>P(e),getRuntimeInfo:()=>({apiVersion:`3.0`,platform:`web`,saveMethod:F.isAccount?`account`:`local`}),getLocalPluginStorage:()=>new It(t.name),checkCharOrder:yt,requestPluginPermission:e=>o(e===`createInlay`?`inlay`:e),_getOldKeys:()=>Object.keys(i),_getPropertiesForInitialization:()=>{let e={apiVersion:`3.0`,apiVersionCompatibleWith:[`3.0`]};return e.list=Object.keys(e),e},_getPluginStorage:async e=>await ii(e)??null,_setPluginStorage:async(e,n)=>{try{await ci(e,n)}catch(n){return console.error(`[RisuAI Plugin: ${t.name}] pluginStorage.setItem("${e}") failed`,n),!1}jt(`save`,e,t.name)},_removePluginStorage:async e=>{await li(e),At(`save`,e)},_clearPluginStorage:async()=>{await ui(),Mt(`save`)},_keyPluginStorage:fi,_keysPluginStorage:di,_lengthPluginStorage:pi,_getSafeLocalStorage:i.safeLocalStorage.getItem,_setSafeLocalStorage:(e,n)=>{i.safeLocalStorage.setItem(e,n),jt(`local`,e,t.name)},_removeSafeLocalStorage:e=>{i.safeLocalStorage.removeItem(e),At(`local`,e)},_clearSafeLocalStorage:()=>{i.safeLocalStorage.clear(),Mt(`local`)},_keySafeLocalStorage:e=>i.safeLocalStorage.key(e),_keysSafeLocalStorage:i.safeLocalStorage.keys,_lengthSafeLocalStorage:()=>i.safeLocalStorage.length,searchTranslationCache:async e=>Se(e),getTranslationCache:async e=>Ce(e),_getAliases:()=>({pluginStorage:{getItem:`_getPluginStorage`,setItem:`_setPluginStorage`,removeItem:`_removePluginStorage`,clear:`_clearPluginStorage`,key:`_keyPluginStorage`,keys:`_keysPluginStorage`,length:`_lengthPluginStorage`},safeLocalStorage:{getItem:`_getSafeLocalStorage`,setItem:`_setSafeLocalStorage`,removeItem:`_removeSafeLocalStorage`,clear:`_clearSafeLocalStorage`,key:`_keySafeLocalStorage`,keys:`_keysSafeLocalStorage`,length:`_lengthSafeLocalStorage`}}),runLLMModel:async e=>me({formated:e.messages,bias:{},staticModel:e.staticModel,blockPlugins:!e.allowPlugins},e.mode),sendChat:async e=>{if(!await o(`sendChat`))return!1;if(typeof e!=`string`)throw Error(`Message must be a string`);let t=r(k),n=A.db.characters[t];if(!n)throw Error(`No character selected`);let i=n.chats[n.chatPage];if(!i)throw Error(`No active chat found`);let a=Pe(i.id);if(Le(a))throw Error(`A chat is already in progress`);let s=zt(i,`model`);if(s&&ct(s).id.startsWith(`pluginmodel:::`))throw Error(`Sending chat with plugin-based model is currently blocked`);e&&i.message.push({role:`user`,data:e,time:Date.now()});let c=new AbortController;Me(a,c);try{await ce(-1,{signal:c.signal,target:{chaId:n.chaId,chatId:i.id},targetIndex:{charIndex:t,chatIndex:n.chatPage},toggles:xe()})}finally{Ne(a,{controller:c})}return!0},addPluginChannelListener:(e,n)=>{ta.set(t.name+e,n),Z(t.name,()=>{ta.delete(t.name+e)})},postPluginChannelMessage:(e,n,r)=>{let i=t.name,a=A.db.plugins.find(t=>t.name===e);if(!a){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to non-existent plugin '${e}' on channel '${n}'.`);return}if(!a.allowedIPC?.includes(i)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but receiver plugin does not allow IPC communication from this plugin. declare //@allowed-ipc ${i} in the reciver plugin script to allow IPC communication.`);return}if(!t.allowedIPC?.includes(a.name)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but the sender plugin does not allow IPC communication to this plugin. declare //@allowed-ipc ${a.name} in the sender plugin script to allow IPC communication.`);return}let o=ta.get(e+n);o&&o(r,{sender:i,channel:n})},saveSecretHeader:async(e,n)=>{console.warn(`[RisuAI Plugin: ${t.name}] saveServerSecret is not implemented yet. This API is intended for securely storing sensitive information like API keys with write-only access for plugins. Please avoid using this API until it is implemented.`)}}},Q=[],Ea=new Set,Da=0;async function Oa(e){let t=++Da;if(await Promise.all([...Q].map(async e=>{await da(e.name)})),t!==Da)return;for(let e of X)e.eventTarget.removeEventListener(e.type,e.listener,e.options);X.length=0;let n=mt(),r=performance.now(),i=0;for(let a of e){let e=(a.script?.length??0)*2;if(!n&&i&&(i+e>2097152||performance.now()-r>=8)&&(await Rt(),r=performance.now(),i=0),t!==Da)return;i+=e;try{await ja(a)}catch(e){console.error(`[plugin] failed to start`,a.name,e)}}}async function ka(e){await da(e.name),await ja(e)}var Aa=Di({live:()=>[...r(Fe).values()].some(e=>e.kind===`live`),busy:e=>Q.find(t=>t.name===e)?.host?.busy()??!1,restart:async e=>{let t=A.db.plugins?.find(t=>t.name===e);t&&t.enabled!==!1&&Q.some(t=>t.name===e)&&(console.warn(`[RisuAI Plugin: ${e}] Restarting after the back key hid its screen.`),await ka(t))}});async function ja(e){if(Q.find(t=>t.name===e.name))return;let t=document.createElement(`iframe`);t.style.display=`none`,document.body.appendChild(t);let n=new yn(Ta(t,e));Q.push({name:e.name,host:n});try{n.run(t,e.script),mt()&&(await new Promise(e=>{let n=()=>{clearTimeout(r),t.removeEventListener(`load`,n),e()},r=setTimeout(n,1500);t.addEventListener(`load`,n)}),await new Promise(e=>setTimeout(e,16)))}catch(e){n.terminate();let t=Q.findIndex(e=>e.host===n);throw t>=0&&Q.splice(t,1),e}}globalThis.__debugV3Plugin=(e,t=``)=>{if(e instanceof Function&&(e=`(${e.toString()})()`),t===``)return Q[0].host.executeInIframe(e);let n=Q.find(e=>e.name===t);if(!n)throw Error(`Plugin ${t} not found.`);return n.host.executeInIframe(e)},i();async function Ma(e){let{transform:t}=await a(async()=>{let{transform:e}=await import(`./esm-ChfxKITG.js`);return{transform:e}},__vite__mapDeps([19,5]));return t(e,{transforms:[`typescript`]}).code}var Na=e=>e?.logCategory?e:{...e,logCategory:`other`,logSource:`plugin`},Pa=(e,t)=>{let n=e.split(`.`).map(Number),r=t.split(`.`).map(Number),i=Math.max(n.length,r.length);for(let e=0;e<i;e++){let t=n[e]||0,i=r[e]||0;if(t>i)return 1;if(t<i)return-1}return 0},Fa=new Map,Ia=async e=>{try{if(!e.updateURL)return;if(Fa.has(e.name)){let t=Fa.get(e.name);if(Pa(t.version,e.versionOfPlugin||`0.0.0`)===1)return t}let t=await fetch(e.updateURL,{method:`GET`,headers:{Range:`bytes=0-512`}});if(t.status>=200&&t.status<300){let n=(await t.text()).match(/\/\/@version\s+([^\s]+)/);if(n&&n[1]){let t=n[1].trim();if(Pa(t,e.versionOfPlugin||`0.0.0`)===1)return Fa.set(e.name,{version:t,updateURL:e.updateURL}),{version:t,updateURL:e.updateURL}}}}catch(e){console.warn(`Failed to check plugin update:`,e)}};async function La(e){try{if(!e.updateURL)return!1;let t=await fetch(e.updateURL);if(t.status>=200&&t.status<300)return await za(await t.text(),{isUpdate:!0,originalPluginName:e.name}),!0;P(`Plugin update failed (${e.name}): HTTP ${t.status} ${t.statusText||``}`.trim())}catch(t){console.error(`Failed to update plugin:`,t);let n=t instanceof Error?t.message:String(t);P(`Plugin update failed (${e.name}): ${n}`)}return!1}function Ra(e,t){return Array.isArray(e)&&Array.isArray(t)?e.length===t.length&&e.every((e,n)=>e===t[n]):e===t}async function za(e=null,t={}){try{let n=``,r=N(),i=t.isUpdate||!1,a=t.originalPluginName||``,o=t.isTypescript||!1;if(e)n=e;else{let e=await Qe([`js`,`ts`]);if(!e||e.length===0)return;await Ba(e);return}let s=n.replace(/\r\n?/g,`
`).split(`
`),c=``;for(let e of s)if(e.startsWith(`//@name`)){c=e.slice(7).trim();break}let l=e=>{t.isHotReload?console.error(`Hot-reload plugin "${c}" error: ${e}`):P(e)},u,d={},f={},p={},m=[],h=``,g=``,_=`2.0`,y=[],b=[];for(let e of s){if(e.startsWith(`//@name`)){let t=e.slice(7).trim();if(t===``){l(`plugin name must be longer than 0, did you put it correctly?`);return}c=t}if(e.startsWith(`//@api`)){let t=e.slice(6).trim().split(/\s+/).filter(Boolean);y.push(...t);let n=[`2.0`,`2.1`,`3.0`];for(let e of t)if(n.includes(e)){_=e;break}else console.warn(`Plugin API version "${e}" is not supported.`)}if(e.startsWith(`//@display-name`)){let t=e.slice(16).trim();if(t===``){l(`plugin display name must be longer than 0, did you put it correctly?`);return}u=t}if(e.startsWith(`//@link`)){let t=(e.split(/\s+/)[1]??``).trim();if(!t||t===``){l(`plugin link is empty, did you put it correctly?`);return}if(!t.startsWith(`https`)){l(`plugin link must start with https, did you check it?`);return}let n=e.split(` `).slice(2).join(` `).trim();n===``?m.push({link:t,hoverText:void 0}):m.push({link:t,hoverText:n||void 0})}if(e.startsWith(`//@risu-arg`)||e.startsWith(`//@arg`)){let t=e.trim().split(` `);if(t.length<3){l(`plugin argument is incorrect, did you put space in argument name?`);return}let n=t[1];if(t[2]!==`int`&&t[2]!==`string`){l(`plugin argument type is "${t[2]}", which is an unknown type.`);return}if(t[2]===`int`?(d[n]=`int`,f[n]=0):t[2]===`string`&&(d[n]=`string`,f[n]=``),t.length>3){let e={},r=t.slice(3).join(` `).replace(/{{(.+?)(::?(.+?))?}}/g,(t,n,r,i)=>(e[n]=i||`1`,``)).trim();r&&(e.description=r),p[n]=e}}if(e.startsWith(`//@update-url`)){h=e.split(` `)[1];try{if(new URL(h).protocol!==`https:`){l(`plugin update URL must start with https, did you put it correctly?`);return}}catch{l(`plugin update URL is not a valid URL, did you put it correctly?`);return}}if(e.startsWith(`//@version`)){g=e.split(` `).slice(1).join(` `).trim();let t=n.indexOf(`//@version`);if(new TextEncoder().encode(n.slice(0,t)+e).length>500){l(`plugin version declaration must be within the first 512 Bytes of the file for proper parsing. move //@version line to the top of the file.`);return}}if(e.startsWith(`//@allowed-ipc`)){let t=e.trim().split(` `);if(t.length<2){l(`plugin allowed IPC declaration is incorrect, did you put space after //@allowed-ipc?`);return}let n=t.slice(1);b.push(...n)}}if(c.length===0){l(`plugin name not found, did you put it correctly?`);return}if(h&&g.length===0){l(`plugin version not found, did you put it correctly? It is required when update URL is provided.`);return}if(g&&Pa(g,`0.0.1`)===-1){l(`plugin version must be at least 0.0.1`);return}if(o)try{n=await Ma(n)}catch(e){l(`Failed to transpile TypeScript code: `+(e instanceof Error?e.message:String(e)));return}if(y.length>0&&!y.some(e=>[`2.0`,`2.1`,`3.0`].includes(e))){l(`Unsupported plugin API version (${y.join(`, `)}). Supported versions: 3.0, 2.1, 2.0.`);return}let x=`2.1`;if(_===`2.1`){if(!A.db.allowV21Plugin){l(`This plugin requires API version 2.1. Enable "Allow API 2.1 plugins" in Plugin settings, or update the plugin to API 3.0.`);return}let e=await Wt(n);if(!e.isSafe){for(oe.errors=e.errors,oe.open=!0;oe.open;)await tt(100);if(oe.errors.length>0)return}x=`2.1`}else if(_===`2.0`){if(!A.db.allowV2Plugin){l(`This plugin has no //@api header or specifies API version 2.0. Enable "Allow API 2.0 plugins" in Plugin settings, or update the plugin to API 3.0.`);return}x=2}else _===`3.0`&&(x=`3.0`);if(x!==`3.0`&&t.isHotReload){l(`Only API version 3.0 plugins can be hot-reloaded.`);return}let S={name:c,script:n,realArg:f,arguments:d,displayName:u,version:x,customLink:m,argMeta:p,versionOfPlugin:g,updateURL:h,allowedIPC:b,enabled:!0};r.plugins??=[];let C=r.plugins.findIndex(e=>e.name===S.name),w=C===-1?void 0:r.plugins[C];if(a&&a!==S.name){l(`When updating plugin "${a}", the plugin name cannot be changed to "${S.name}". Please keep the original name to update.`);return}if(!i&&C!==-1&&!await qe(v.duplicatePluginFoundUpdateIt))return`skipped`;if(C!==-1){S.folderId=w.folderId,S.nodeOnlyFullStorageAccess=w.nodeOnlyFullStorageAccess;for(let e of Object.keys(d))Ra(w.arguments?.[e],d[e])&&w.realArg&&e in w.realArg&&(f[e]=w.realArg[e]);i&&(S.enabled=w.enabled??!0),r.plugins[C]=S}else(!i||t.isHotReload)&&r.plugins.push(S);return t.isHotReload&&!ie.includes(S.name)&&ie.push(S.name),We(r),ut(),i&&w?.version===`3.0`&&x===`3.0`?await ka(S):Wa(),!0}catch(e){console.error(e);let t=e instanceof Error?e.message:String(e);P(t?`${v.errors.noData}\n${t}`:v.errors.noData)}}async function Ba(e){return le(e,async e=>{let t=await za(Buffer.from(e.data).toString(`utf-8`).replace(/^﻿/gm,``),{isTypescript:e.name.endsWith(`.ts`)});return t===`skipped`?`skipped`:t===!0})}var Va=!1,Ha=null;function Ua(){for(let e of r(Fe).values())if(e.kind===`live`)return!0;return!1}async function Wa(){if(Ua())return Ha||=(Ke(v.errors.pluginReloadAfterGeneration),new Promise(e=>{let t=null;t=Fe.subscribe(te(`plugin-reload-after-generation`,()=>{Ua()||(queueMicrotask(()=>t?.()),Ha=null,Wa().finally(e))}))})),Ha;let e=N(),t=e.plugins.filter(t=>t.enabled&&(t.version===`3.0`||t.version===`2.1`||t.version===2&&e.allowV2Plugin)).map(e=>safeStructuredClone(e)),n=t.filter(e=>e.version===2||e.version===`2.1`),r=t.filter(e=>e.version===`3.0`),i=!0;try{await J(),n.length>0&&await bi()}catch(e){i=!1,console.error(`[pluginStorage] init failed`,e)}i||n.length===0?(Va=!1,await Ka(n)):(Va||(Va=!0,P(v.pluginStorageV2PreloadFailed)),await Ka([])),await Oa(r)}var $=[`characters`,`modules`,`enabledModules`,`moduleIntergration`,`pluginV2`,`personas`,`plugins`,`pluginCustomStorage`,`temperature`,`maxContext`,`maxResponse`,`frequencyPenalty`,`PresensePenalty`,`theme`,`textTheme`,`lineHeight`,`seperateModelsForAxModels`,`seperateModels`,`customCSS`,`guiHTML`,`colorSchemeName`,`selectedPersona`,`characterOrder`],Ga=()=>({risuFetch:(e,t)=>ht(e,Na(t)),nativeFetch:(e,t)=>ft(e,Na(t)),getArg:e=>{let t=N(),[n,r]=e.split(`::`);for(let e of t.plugins)if(e.name===n)return e.realArg[r]},getChar:()=>Hi(Ge(j(),{snapshot:!0})),setChar:e=>{let t=N(),n=Ve(e?.chaId),r=t.characters[n],i=Wi(e,r),a=mr(i,r);t.characters[n]=i,We(t),hr(t.characters[n]?.chaId??r?.chaId,a)},addProvider:(e,t,n)=>{let i=r(I);i.push(e),L.providers.set(e,t),L.providerOptions.set(e,n??{}),I.set(i)},addRisuScriptHandler:(e,t)=>{if(L[`edit`+e])L[`edit`+e].add(t);else throw`script handler named ${e} not found`},removeRisuScriptHandler:(e,t)=>{if(L[`edit`+e])L[`edit`+e].delete(t);else throw`script handler named ${e} not found`},addRisuReplacer:(e,t)=>{if(L[`replacer`+e])L[`replacer`+e].add(t);else throw`replacer handler named ${e} not found`},removeRisuReplacer:(e,t)=>{if(L[`replacer`+e])L[`replacer`+e].delete(t);else throw`replacer handler named ${e} not found`},addRisuChatListener:(e,t)=>{if(e===`output`)L.chatOutput.add(t);else throw`chat listener mode ${e} not found`},removeRisuChatListener:(e,t)=>{if(e===`output`)L.chatOutput.delete(t);else throw`chat listener mode ${e} not found`},onUnload:e=>{L.unload.add(e)},setArg:(e,t)=>{let n=N(),[r,i]=e.split(`::`);for(let e of n.plugins)e.name===r&&(e.realArg[i]=t)},safeGlobalThis:{},getSafeGlobalThis:()=>{if(Object.keys(globalThis.__pluginApis__.safeGlobalThis).length>0)return globalThis.__pluginApis__.safeGlobalThis;let e=Object.keys(globalThis),t={},n=[`console`,`TextEncoder`,`TextDecoder`,`URL`,`URLSearchParams`];for(let r of e)n.includes(r)&&(t[r]=globalThis[r]);return t.showDirectoryPicker=window.showDirectoryPicker,t.DBState={db:gt(globalThis.__pluginApis__.getDatabase)},t.setInterval=(...e)=>globalThis.setInterval(...e),t.setTimeout=(...e)=>globalThis.setTimeout(...e),t.clearInterval=(...e)=>globalThis.clearInterval(...e),t.clearTimeout=(...e)=>globalThis.clearTimeout(...e),t.alert=globalThis.alert,t.confirm=globalThis.confirm,t.prompt=globalThis.prompt,t.innerWidth=window.innerWidth,t.innerHeight=window.innerHeight,t.getComputedStyle=window.getComputedStyle,t.navigator=window.navigator,t.localStorage=globalThis.__pluginApis__.safeLocalStorage,t.indexedDB=globalThis.__pluginApis__.safeIdbFactory,t.__pluginApis__=globalThis.__pluginApis__,t.Object=Object,t.Array=Array,t.String=String,t.Number=Number,t.Boolean=Boolean,t.Math=Math,t.Date=Date,t.RegExp=RegExp,t.Error=Error,t.Function=globalThis.__pluginApis__.SafeFunction,t.document=globalThis.__pluginApis__.safeDocument,t.addEventListener=(...e)=>{window.addEventListener(...e)},t.removeEventListener=(...e)=>{window.removeEventListener(...e)},t},safeLocalStorage:new Pt,safeIdbFactory:Ft,safeDocument:Lt,alertStore:{set:e=>{}},apiVersion:`2.1`,apiVersionCompatibleWith:[`2.0`,`2.1`],getDatabase:()=>{let e=A?.db;return e?new Proxy(e,{get(e,t){return t===`pluginCustomStorage`?Xi():typeof t==`string`&&$.includes(t)?e[t]:Si(t.toString())??void 0},set(e,t,n){if(typeof t==`string`&&$i(t,n))return!0;if(typeof t==`string`&&$.includes(t)){let r=t===`characters`?_r(n):null;return e[t]=Ji(t,n,e),r?.(),!0}return wi(t.toString(),n),!0},ownKeys(e){let t=Reflect.ownKeys(e).filter(e=>typeof e==`string`&&$.includes(e));return t.push(...di()),t},deleteProperty(e,t){return!1},getPrototypeOf(e){return Reflect.getPrototypeOf(e)}}):{}},pluginStorage:{getItem:e=>Si(e)||null,setItem:(e,t)=>{wi(e,t)},removeItem:e=>{Ti(e)},clear:()=>{Ei()},key:e=>fi(e),keys:()=>di(),length:()=>pi()},setDatabaseLite:e=>{let t=N(),n=null;for(let r of Object.keys(e))$i(r,e[r])||($.includes(r)?(r===`characters`&&(n=_r(e[r])),t[r]=Ji(r,e[r],t)):wi(r,e[r]));A.db=t,n?.()},setDatabase:async e=>{let t=N(),n=null;for(let r of Object.keys(e))r===`plugins`?(console.warn(`[WARN] Plugin attempted to access plugin directly. this would be blocked in future versions. Instead, use the provided APIs to manage plugins. Attempting to handle plugin installation via plugin for new plugins in the provided database object.`),await ea(e.plugins,qa,{get:()=>t.plugins??[],set:e=>{t.plugins=e}})):$i(r,e[r])||($.includes(r)?(r===`characters`&&(n=_r(e[r])),t[r]=Ji(r,e[r],t)):wi(r,e[r]));it(t),n?.()},SafeFunction:new Proxy(Function,{construct(e,t){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}},apply(e,t,n){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}}}),loadPlugins:Wa,readImage:e=>{if(e.startsWith(`assets/`)&&(e=e.slice(7)),e.includes(`/`)||e.includes(`\\`))throw Error(`readImage path cannot contain '/' or '\\' for security reasons, except assets/ prefix.`);return $e(`assets/`+e)},saveAsset:e=>et(e)});async function Ka(e){if(L.loaded){for(let e of L.unload)await e();L.providers.clear(),L.editdisplay.clear(),L.editoutput.clear(),L.editprocess.clear(),L.editinput.clear(),L.chatOutput.clear()}L.loaded=!0,globalThis.__pluginApis__=Ga();for(let t of e){mt()&&await new Promise(e=>setTimeout(e,16));let e=``,n=t.version||2,r=e=>(window.trustedTypes??{createPolicy:(e,t)=>t}).createPolicy(`plugin-policy`,{createScript:t=>`(async () => {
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
                    })();`}).createScript(e);if(n===`2.1`){e=(await Wt(t.script)).modifiedCode;try{Function(r(e))()}catch(e){console.error(e)}}else if(e=t.script,A.db.allowV2Plugin){try{Function(r(e))()}catch(e){console.error(e)}console.warn(`Plugin 2.0 support is deprecated and disabled by default. Please update plugin "${t.name}" to API version 3.0`)}else console.warn(`Plugin 2.0 is disabled by default. Enable deprecated V2.0 plugin support in advanced settings to run plugin "${t.name}", and please update it to API version 3.0`)}}async function qa(e){let t=[];for(let n of e)if(A.db.plugins.find(e=>e.name===n.name&&e.script===n.script))console.warn(`Plugin "${n.name}" already exists, skipping installation via plugin.`);else{if(n.version!==`3.0`){console.warn(`Plugin "${n.name}" has version "${n.version}", which is not supported for installation via plugin. Only API version 3.0 plugins can be installed via plugin. Skipping installation of this plugin.`);continue}let e=A.db.plugins.some(e=>e.name===n.name)?v.confirmReplacePluginViaPlugin:v.confirmInstallPluginViaPlugin;await qe(e.replace(`{plugin}`,n.name))&&t.push(n)}return t}export{hi as _,za as a,Kn as b,Ka as c,Sa as d,ii as f,ci as g,li as h,qa as i,La as l,ni as m,Ia as n,Ba as o,di as p,Ga as r,Wa as s,$ as t,xa as u,xi as v,fn as x,mi as y};