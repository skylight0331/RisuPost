const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/PluginPermissionDialog-BBT1R5F_.js","assets/effects-7uLguyh9.js","assets/disclose-version-xihTtKlq.js","assets/client-sjW7r3hl.js","assets/lang-C_jJjEti.js","assets/rolldown-runtime-sJBDdmOt.js","assets/stores.svelte-CYnjJk23.js","assets/index-client-U6aD4mc1.js","assets/renderGuard-BRtnRp--.js","assets/preload-helper-Bk5ph38B.js","assets/ShButton-Beh-xMbC.js","assets/dialog-content-CpNxRoXm.js","assets/RenderBoundary-Dct59DVr.js","assets/x-CZQgcHBs.js","assets/Icon-BRfRjZ4N.js","assets/CheckInput-8TRBN5S8.js","assets/pluginPermissionCache-Cuw-cYid.js","assets/GuardedRoot-C-cq2NrI.js","assets/GuardedRoot-vHVhO2a1.js","assets/esm-ChfxKITG.js"])))=>i.map(i=>d[i]);
import{a as e,t}from"./rolldown-runtime-sJBDdmOt.js";import{$t as n,ot as r}from"./effects-7uLguyh9.js";import"./index-client-U6aD4mc1.js";import{n as i,t as a}from"./preload-helper-Bk5ph38B.js";import{K as o,W as s}from"./client-sjW7r3hl.js";import{C as c,E as l,T as u,_ as d,b as f,c as p,d as m,f as h,g,h as _,i as v,l as y,m as b,p as x,u as S,v as C,w,x as T,y as E}from"./lang-C_jJjEti.js";import{F as D,G as O,I as ee,Kt as te,L as ne,P as re,Q as ie,R as ae,Tt as k,bt as oe,l as A,z as se}from"./stores.svelte-CYnjJk23.js";import{$ as ce,Ar as le,Bn as ue,Bt as de,Hn as fe,Ht as pe,N as me,Un as he,Ut as ge,Vn as _e,Vt as ve,Xn as ye,en as be,et as xe,o as Se,r as Ce,sr as we,w as Te,y as Ee}from"./translator-DmB0NywD.js";import{n as De,r as Oe}from"./pluginPermissionCache-Cuw-cYid.js";import{i as ke,l as Ae}from"./inlays-BPXxaLKR.js";import{C as je,N as Me,f as Ne,s as Pe,v as Fe,w as Ie,x as Le}from"./generationState-Bh6DrfSw.js";import{C as Re,S as j,i as ze,k as Be,w as Ve}from"./generationPin-CiGZIEGD.js";import{E as He,_ as Ue,b as M,d as We,i as N,t as Ge}from"./databaseAccess.svelte-CxE0kqvu.js";import{T as Ke,a as qe,m as Je,p as Ye,s as P}from"./alert-B2AVMiHQ.js";import{A as Xe,D as Ze,t as F}from"./forageStorage-CQ3fJTO-.js";import{Q as I,R as Qe,nt as $e,rt as et,st as tt}from"./util-CojJbICG.js";import{t as nt}from"./hasher-CSjSTTez.js";import{$ as rt,C as it,Ht as at,Pt as ot,Q as st,Vt as ct,Y as lt,h as ut,l as dt,m as ft,nt as pt,ot as mt,pt as ht,tt as L}from"./saveLoop.svelte-BMtLBG2I.js";import{A as gt,E as _t,g as vt,k as yt,s as bt}from"./database.svelte-CgzaTRjC.js";import{n as xt}from"./assetManifestCache-DKrB70Yq.js";import{a as St,i as Ct,o as wt,r as Tt}from"./types-CAJpSPl-.js";import{c as Et,f as Dt,o as Ot,r as kt,u as At}from"./persistentKv-BKNMIsyh.js";import{i as jt,r as Mt,t as Nt}from"./pluginStorageMeta-Dqd4W3ZL.js";import{a as Pt,i as Ft,n as It,r as Lt,t as Rt}from"./pluginSafeClass-D9ql07wN.js";import{S as zt}from"./sceneSignals-vhvrKuLB.js";import{R as Bt}from"./reasoning-BGY2eRke.js";i();var Vt=[{nodeType:`CallExpression`,identifierName:`eval`,message:`Usage of "eval()" is forbidden.`,userAlertKey:`eval`},{nodeType:`NewExpression`,identifierName:`Function`,message:`Usage of "new Function()" is forbidden.`,userAlertKey:`eval`},{nodeType:`Identifier`,identifierName:`sessionStorage`,message:`Access to "sessionStorage" is forbidden.`,userAlertKey:`storageAccess`},{nodeType:`Identifier`,identifierName:`cookieStore`,message:`Access to "cookieStore" is forbidden.`,userAlertKey:`storageAccess`}],Ht=3,Ut=new Map,Wt=`cache/plugin-safety/`;async function Gt(e){let t=[],n=`safety-${await nt(new TextEncoder().encode(e))}`,r=Ut.get(n);if(r&&r.checkerVersion===Ht)return r;let i=await Ot(Wt,n),o=await Et(i);if(o&&o.checkerVersion===Ht)return Ut.set(n,o),o;try{let[n,r]=await Promise.all([a(()=>import(`./acorn-CFcZn6Wb.js`),[]),a(()=>import(`./walk-BY19e3GR.js`),[])]),i=n.parse(e,{ecmaVersion:`latest`});r.ancestor(i,{CallExpression(e){e.callee?.type===`Identifier`&&Kt(e,`CallExpression`,e.callee.name,t)},NewExpression(e){e.callee?.type===`Identifier`&&Kt(e,`NewExpression`,e.callee.name,t)},Identifier(e,n,r){let i=e.name;switch(i){case`window`:case`global`:case`globalThis`:case`self`:case`top`:case`parent`:case`frames`:e.name=`safeGlobalThis`;return;case`localStorage`:e.name=`safeLocalStorage`;return;case`indexedDB`:e.name=`safeIdbFactory`;return;case`document`:e.name=`safeDocument`;return;case`Function`:e.name=`SafeFunction`;return;case`prototype`:e.name=`safePrototype`;return;case`ownerDocument`:e.name=`safeOwnerDocument`;return;case`constructor`:e.name=`safeConstructor`;return}Vt.some(e=>e.nodeType===`Identifier`&&e.identifierName===i)&&Kt(e,`Identifier`,i,t)}});let{generate:o}=await a(async()=>{let{generate:e}=await import(`./astring-BHel296B.js`);return{generate:e}},[]);e=o(i)}catch(t){return{isSafe:!1,errors:[{message:`Error during code verification: ${t.message}`,userAlertKey:`errorInVerification`}],checkerVersion:Ht,modifiedCode:e}}t.push({message:`Code passed safety checks but may still be unsafe due to limitations in static analysis.`,userAlertKey:`errorInVerification`});let s={isSafe:t.length===0,errors:t,checkerVersion:Ht,modifiedCode:e};return Ut.set(n,s),await Dt(i,s),s}function Kt(e,t,n,r){let i=Vt.find(e=>e.nodeType===t&&e.identifierName===n);i&&r.push({message:i.message,userAlertKey:i.userAlertKey})}var R=new Set,qt=`RISUPOST_BACK`,Jt=`RISUPOST_CONTAINER_HIDDEN`,Yt=2e3,Xt=new WeakMap,Zt=0,Qt=!1;function $t(e){let t=Xt.get(e);return t||(t={lastId:null,waiting:!1,timer:null,unhandled:!1,presses:[]},Xt.set(e,t)),t}function en(e){let t=Xt.get(e);t&&(t.timer&&clearTimeout(t.timer),t.timer=null,t.waiting=!1,t.unhandled=!1,t.lastId=null)}function tn(e){return e.isConnected&&e.style.display!==`none`&&R.has(e)}function nn(e){return tn(e)}function rn(e,t){R.add(e),t||we({restoreFocus:!1}),t||en(e)}function an(){Qt||typeof window>`u`||(Qt=!0,window.addEventListener(`message`,e=>{let t=e.data;if(t&&t.type===`RISUPOST_BACK_RESULT`&&e.source)for(let n of R){if(n.contentWindow!==e.source)continue;let r=Xt.get(n);if(!r||r.lastId===null||r.lastId!==t.id)return;r.timer&&clearTimeout(r.timer),r.timer=null,r.waiting=!1,r.unhandled=t.handled!==!0;return}}))}function on(){let e=null;for(let t of R)tn(t)&&(!e||e.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING)&&(e=t);return e}function sn(e){e.style.display=`none`,R.delete(e),en(e)}var cn=new WeakMap;function ln(e,t){cn.set(e,t)}function un(e){sn(e);try{e.contentWindow?.postMessage({type:Jt},`*`)}catch{}try{cn.get(e)?.()}catch(e){console.warn(`[RisuPost] plugin recovery after back failed`,e)}}var dn=null;function fn(e){dn=e}function pn(e=Date.now()){if(dn){let e=dn;return dn=null,e(),!0}let t=on();if(!t)return!1;an();let n=$t(t);if(n.presses=n.presses.filter(t=>e-t<Yt),n.presses.push(e),n.presses.length>=3||n.unhandled&&!n.waiting)return un(t),!0;if(n.waiting)return!0;let r=`back-${++Zt}`;n.lastId=r,n.waiting=!0,n.unhandled=!1,n.timer=setTimeout(()=>{n.lastId===r&&n.waiting&&(n.waiting=!1,n.timer=null,n.unhandled=!0)},600);try{t.contentWindow?.postMessage({type:qt,id:r},`*`)}catch{}return!0}function mn(e,t){let n=!1;try{let r=new e.CustomEvent(`risupostback`,{cancelable:!0});if(e.dispatchEvent(r),n=r.defaultPrevented,!n){let n=t.activeElement||t.body||t.documentElement,r={key:`Escape`,code:`Escape`,keyCode:27,which:27,bubbles:!0,cancelable:!0,composed:!0};n.dispatchEvent(new e.KeyboardEvent(`keydown`,r)),n.dispatchEvent(new e.KeyboardEvent(`keyup`,r))}}catch(e){console.warn(`[RisuPost] back key for plugin failed`,e)}return n}var hn=`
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
            const handled = (${mn.toString()})(window, document);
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

    // Bridge plugin file exports through the host window's downloadFile().
    // Sandboxed srcdoc iframes have an opaque "null" origin, so native
    // <a download href="blob:null/..."> fails on Android/iOS WebViews (and
    // races with immediate URL.revokeObjectURL on desktop), and native
    // showSaveFilePicker() throws SecurityError in opaque frames.
    try {
        const origCreateObjectURL = URL.createObjectURL.bind(URL);
        const origRevokeObjectURL = URL.revokeObjectURL.bind(URL);
        const trackedBlobUrls = new Map();

        URL.createObjectURL = function(obj) {
            const url = origCreateObjectURL(obj);
            if (obj instanceof Blob) {
                if (trackedBlobUrls.size >= 128) {
                    const oldestKey = trackedBlobUrls.keys().next().value;
                    const oldest = trackedBlobUrls.get(oldestKey);
                    if (oldest && oldest.timer) clearTimeout(oldest.timer);
                    trackedBlobUrls.delete(oldestKey);
                    try { origRevokeObjectURL(oldestKey); } catch (_) {}
                }
                trackedBlobUrls.set(url, { blob: obj, timer: null });
            }
            return url;
        };

        URL.revokeObjectURL = function(url) {
            const entry = trackedBlobUrls.get(url);
            if (entry) {
                if (entry.timer) clearTimeout(entry.timer);
                entry.timer = setTimeout(() => {
                    trackedBlobUrls.delete(url);
                    try { origRevokeObjectURL(url); } catch (_) {}
                }, 15000);
                return;
            }
            return origRevokeObjectURL(url);
        };

        function decodeDataUrl(href) {
            try {
                const comma = href.indexOf(',');
                if (comma < 0) return null;
                const header = href.slice(5, comma);
                const payload = href.slice(comma + 1);
                const isBase64 = /;base64$/i.test(header);
                const mimeType = header.replace(/;base64$/i, '').trim() || 'application/octet-stream';
                if (isBase64) {
                    const binary = atob(payload.replace(/\s+/g, ''));
                    const bytes = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                    return { bytes, mimeType };
                }
                const decoded = decodeURIComponent(payload);
                return { bytes: new TextEncoder().encode(decoded), mimeType };
            } catch (_) {
                return null;
            }
        }

        function triggerHostBlobDownload(filename, blobOrBytes, mimeType) {
            const name = (typeof filename === 'string' && filename.trim()) ? filename.trim() : 'download';
            const work = (async () => {
                let buf;
                let mime = mimeType || 'application/octet-stream';
                if (blobOrBytes instanceof Blob) {
                    mime = blobOrBytes.type || mime;
                    buf = await blobOrBytes.arrayBuffer();
                } else if (blobOrBytes instanceof Uint8Array) {
                    buf = blobOrBytes.buffer.slice(blobOrBytes.byteOffset, blobOrBytes.byteOffset + blobOrBytes.byteLength);
                } else if (blobOrBytes instanceof ArrayBuffer) {
                    buf = blobOrBytes.slice(0);
                } else {
                    buf = new TextEncoder().encode(String(blobOrBytes ?? '')).buffer;
                }
                await sendRequest('DOWNLOAD_FILE', { filename: name, mimeType: mime, data: buf });
            })();
            work.catch((err) => {
                console.error('[Plugin Download Bridge] Failed to download file:', name, err);
            });
            return work;
        }

        function interceptAnchorDownload(anchor) {
            if (!anchor || typeof anchor.getAttribute !== 'function') return false;
            const hasDownload = anchor.hasAttribute('download') || (typeof anchor.download === 'string' && anchor.download.length > 0);
            if (!hasDownload) return false;
            const href = anchor.getAttribute('href') || anchor.href || '';
            if (!href) return false;
            const filename = anchor.getAttribute('download') || anchor.download || 'download';
            if (href.startsWith('blob:')) {
                const entry = trackedBlobUrls.get(href);
                if (!entry) return false;
                triggerHostBlobDownload(filename, entry.blob, entry.blob.type);
                return true;
            }
            if (href.startsWith('data:')) {
                const parsed = decodeDataUrl(href);
                if (!parsed) return false;
                triggerHostBlobDownload(filename, parsed.bytes, parsed.mimeType);
                return true;
            }
            return false;
        }

        if (typeof HTMLAnchorElement !== 'undefined' && HTMLAnchorElement.prototype && HTMLAnchorElement.prototype.click) {
            const origAnchorClick = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function() {
                if (interceptAnchorDownload(this)) return;
                return origAnchorClick.call(this);
            };
        }

        document.addEventListener('click', (event) => {
            const target = event.target;
            const anchor = target && typeof target.closest === 'function' ? target.closest('a[download]') : null;
            if (anchor && interceptAnchorDownload(anchor)) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }, true);

        window.showSaveFilePicker = async function(options) {
            const suggested = (options && typeof options.suggestedName === 'string' && options.suggestedName.trim())
                ? options.suggestedName.trim()
                : 'download';
            const types = options && Array.isArray(options.types) ? options.types : [];
            let mimeType = 'application/octet-stream';
            if (types[0] && types[0].accept && typeof types[0].accept === 'object') {
                const firstMime = Object.keys(types[0].accept)[0];
                if (firstMime) mimeType = firstMime;
            }
            return {
                kind: 'file',
                name: suggested,
                async createWritable() {
                    const chunks = [];
                    let closed = false;
                    return {
                        async write(chunk) {
                            if (closed) throw new TypeError('Writable stream is closed');
                            if (chunk && typeof chunk === 'object' && 'type' in chunk) {
                                if (chunk.type === 'write' && 'data' in chunk) chunks.push(chunk.data);
                                return;
                            }
                            chunks.push(chunk);
                        },
                        async close() {
                            if (closed) return;
                            closed = true;
                            const blob = new Blob(chunks, { type: mimeType });
                            const buf = await blob.arrayBuffer();
                            await sendRequest('DOWNLOAD_FILE', {
                                filename: suggested,
                                mimeType: blob.type || mimeType,
                                data: buf
                            });
                        },
                        async abort() {
                            closed = true;
                            chunks.length = 0;
                        }
                    };
                }
            };
        };
    } catch (e) {
        console.warn('[Plugin Download Bridge] Setup skipped:', e);
    }

    Object.freeze(window.postMessage);
})();
`;function gn(e){return`
            document.querySelector('meta#csp-meta')?.remove();
            (async () => {
                ${hn}

                (async () => {
                    ${e}
                })()
            })();
        `}function _n(e){return JSON.stringify(e).replace(/</g,`\\u003c`).replace(/\u2028/g,`\\u2028`).replace(/\u2029/g,`\\u2029`)}function vn(e,t,n){let r=_n(gn(n)),i=typeof document<`u`&&document.documentElement?.style?.colorScheme===`light`?`light`:`dark`;return`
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
    `}function yn(){let e=Promise.reject(Error(`Sandbox terminated`));return e.catch(()=>{}),e}var bn=class{iframe;apiFactory;nonce=M();csp=`connect-src 'none'; script-src 'nonce-${this.nonce}' 'wasm-unsafe-eval'; frame-src 'none'; object-src 'none'; style-src * 'unsafe-inline'; default-src 'none'; img-src * data: blob:; font-src * data: blob:; media-src * data: blob:; base-uri 'none';`;instanceRegistry=new Map;refIdCounter=0;abortControllers=new Map;messageHandlerRef=null;callbackWrapperCache=new Map;pendingCallbacks=new Map;terminated=!1;activeStreamCleanups=new Set;callsInFlight=0;constructor(e){this.apiFactory=e}busy(){return this.callsInFlight>0||this.pendingCallbacks.size>0||this.activeStreamCleanups.size>0}executeInIframe(e){return new Promise((t,n)=>{let r=`exec_`+Math.random().toString(36).substring(2),i=e=>{if(e.source!==this.iframe.contentWindow)return;let a=e.data;a.type===`EXEC_RESULT`&&a.reqId===r&&(window.removeEventListener(`message`,i),a.error?n(Error(a.error)):t(a.result))};window.addEventListener(`message`,i),this.iframe.contentWindow?.postMessage({type:`EXECUTE_CODE`,reqId:r,code:e},`*`)})}collectTransferables(e,t=[]){return!e||typeof e!=`object`||(e instanceof ArrayBuffer||e instanceof MessagePort||e instanceof ImageBitmap||e instanceof WritableStream||e instanceof TransformStream||typeof OffscreenCanvas<`u`&&e instanceof OffscreenCanvas?t.push(e):ArrayBuffer.isView(e)&&e.buffer instanceof ArrayBuffer?t.push(e.buffer):Array.isArray(e)?e.forEach(e=>this.collectTransferables(e,t)):e.constructor===Object&&Object.values(e).forEach(e=>this.collectTransferables(e,t))),t}serialize(e){if(e&&(typeof e==`object`||typeof e==`function`)&&e.__classType===`REMOTE_REQUIRED`){if(e===null)return null;if(Array.isArray(e))return e;let t=`ref_`+ ++this.refIdCounter;return this.instanceRegistry.set(t,e),{__type:`REMOTE_REF`,id:t}}return e instanceof Response?{__type:`CALLBACK_STREAMS`,__specialType:`Response`,value:e.body,init:{status:e.status,statusText:e.statusText,headers:Array.from(e.headers.entries())}}:e instanceof WritableStream||e instanceof TransformStream?{__type:`CALLBACK_STREAMS`,__specialType:`none`,value:e}:e}deserializeArgs(e,t){return e.map(e=>{if(e&&e.__type===`CALLBACK_REF`){let t=e,n=this.callbackWrapperCache.get(t.id);if(n)return n;let r=(...e)=>{if(this.terminated)return yn();let n=`cb_req_`+Math.random().toString(36).substring(2),r=new Promise((r,i)=>{this.pendingCallbacks.set(n,{resolve:r,reject:i});let a=e.map(e=>{if(e instanceof AbortSignal){let t=`abort_`+Math.random().toString(36).substring(2),n={__type:`ABORT_SIGNAL_REF`,abortId:t,aborted:e.aborted};return e.aborted||e.addEventListener(`abort`,()=>{try{this.iframe.contentWindow?.postMessage({type:`ABORT_SIGNAL`,abortId:t},`*`)}catch{}},{once:!0}),n}return this.serialize(e)}),o={type:`INVOKE_CALLBACK`,id:t.id,reqId:n,args:a},s=this.collectTransferables(o);this.iframe.contentWindow?.postMessage(o,`*`,s)}),i=this.pendingCallbacks.get(n);return i&&(i.call=r),r};return this.callbackWrapperCache.set(t.id,r),r}if(e&&e.__type===`REMOTE_REF`){let t=e,n=this.instanceRegistry.get(t.id);if(n)return n;throw Error(`Instance not found or released`)}if(e&&typeof e==`object`&&e.constructor===Object){let n=null;for(let[r,i]of Object.entries(e))if(i&&i.__type===`ABORT_SIGNAL_REF`){n||={...e};let a=i,o=new AbortController;a.aborted?o.abort():this.abortControllers.set(a.abortId,o),t?.push(a.abortId),n[r]=o.signal}if(n)return n}return e})}replaceStreamsWithPorts(e){let t=[],n=[];if(!e||typeof e!=`object`)return{result:e,ports:t,cleanups:n};let r=e=>{if(!(e instanceof ReadableStream))return e;let r=new MessageChannel;t.push(r.port2);let i=e.getReader(),a=0,o=!1,s=!1,c=()=>{s=!0,r.port1.onmessage=null,r.port1.close(),this.activeStreamCleanups.delete(l)},l=()=>{i.cancel().catch(()=>{}),c()};this.activeStreamCleanups.add(l),n.push(l);let u=async()=>{if(!(o||s)){o=!0;try{for(;a>0&&!s;){a--;let{done:e,value:t}=await i.read();if(s)return;if(e){r.port1.postMessage({done:!0}),c();return}r.port1.postMessage({done:!1,value:t})}}catch(e){try{r.port1.postMessage({done:!0,error:e.message})}catch{}c()}finally{o=!1}}};return r.port1.onmessage=e=>{e.data?.cancel?(i.cancel(),c()):e.data?.pull&&(a++,u())},{__type:`STREAM_PORT`,portIndex:t.length-1}};if(e instanceof ReadableStream)return{result:r(e),ports:t,cleanups:n};if(e.constructor===Object){let i={};for(let t of Object.keys(e))i[t]=r(e[t]);return{result:i,ports:t,cleanups:n}}return{result:e,ports:t,cleanups:n}}reconstructStreamsFromPorts(e,t){if(!e||typeof e!=`object`)return e;let n=e=>{if(e?.__type!==`STREAM_PORT`||typeof e.portIndex!=`number`)return e;let n=t[e.portIndex];if(!n)throw Error(`Stream port at index ${e.portIndex} not received`);let r=this.activeStreamCleanups,i=null,a=()=>{i&&=(r.delete(i),null)};return new ReadableStream({start(e){n.onmessage=t=>{t.data.done?(t.data.error?e.error(Error(t.data.error)):e.close(),n.onmessage=null,n.close(),a()):e.enqueue(t.data.value)},i=()=>{e.error(Error(`Sandbox terminated`)),n.onmessage=null,n.close()},r.add(i)},pull(){n.postMessage({pull:!0})},cancel(){n.postMessage({cancel:!0}),n.onmessage=null,n.close(),a()}})};if(e.__type===`STREAM_PORT`)return n(e);if(e.constructor===Object){let t={};for(let r of Object.keys(e))t[r]=n(e[r]);return t}return e}closeActiveStreams(){for(let e of[...this.activeStreamCleanups])try{e()}catch{}this.activeStreamCleanups.clear()}run(e,t){e instanceof HTMLIFrameElement?this.iframe=e:(this.iframe=document.createElement(`iframe`),e.appendChild(this.iframe)),this.iframe.style.width=`100%`,this.iframe.style.height=`100%`,this.iframe.style.border=`none`,this.iframe.style.backgroundColor=`transparent`,this.iframe.setAttribute(`allowTransparency`,`true`),this.iframe.sandbox.add(`allow-scripts`),this.iframe.sandbox.add(`allow-modals`),this.iframe.sandbox.add(`allow-downloads`),this.iframe.sandbox.add(`allow-popups`),this.iframe.sandbox.add(`allow-popups-to-escape-sandbox`),this.iframe.setAttribute(`allow`,`screen-wake-lock`),this.iframe.setAttribute(`csp`,this.csp);let n=async e=>{if(e.source!==this.iframe.contentWindow)return;let t=e.data;if(t.type===`CALLBACK_RETURN`){let n=this.pendingCallbacks.get(t.reqId);if(n){if(t.error)n.reject(Error(t.error));else try{n.resolve(this.reconstructStreamsFromPorts(t.result,e.ports))}catch(e){n.reject(e)}this.pendingCallbacks.delete(t.reqId)}}else if(t.type===`ABORT_SIGNAL`){let e=this.abortControllers.get(t.abortId);e&&(e.abort(),this.abortControllers.delete(t.abortId))}else if(t.type===`RELEASE_INSTANCE`){if(t.id&&this.instanceRegistry.delete(t.id),Array.isArray(t.ids))for(let e of t.ids)this.instanceRegistry.delete(e)}else if(t.type===`DOWNLOAD_FILE`){let e={type:`RESPONSE`,reqId:t.reqId};try{let n=((typeof t.filename==`string`?t.filename.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180),r=typeof t.mimeType==`string`&&t.mimeType?t.mimeType:``,i=t.data,a;if(i instanceof Blob)a=i;else if(i instanceof ArrayBuffer)a=new Blob([i],{type:r||`application/octet-stream`});else if(ArrayBuffer.isView(i)){let e=new Uint8Array(new Uint8Array(i.buffer,i.byteOffset,i.byteLength));a=new Blob([e],{type:r||`application/octet-stream`})}else if(typeof i==`string`)a=new Blob([i],{type:r||`text/plain;charset=utf-8`});else throw Error(`Invalid download payload`);await I(n,a),e.result=!0}catch(t){e.error=t?.message||String(t||`Host download failed`)}if(t.reqId)try{this.iframe.contentWindow?.postMessage(e,`*`)}catch{}}else if(t.type===`CALL_ROOT`||t.type===`CALL_INSTANCE`){let e={type:`RESPONSE`,reqId:t.reqId};this.callsInFlight++;let n=[],r=[],i=[],a=()=>{for(let e of i)try{e()}catch{}i=[]};try{let a=this.deserializeArgs(t.args||[],n),o;if(t.type===`CALL_ROOT`){let e=this.apiFactory[t.method];if(typeof e!=`function`)throw Error(`API method ${t.method} not found`);o=await e(...a)}else{let e=this.instanceRegistry.get(t.id);if(!e)throw Error(`Instance not found or released`);if(typeof e[t.method]!=`function`)throw Error(`Method ${t.method} missing on instance`);o=await e[t.method](...a)}e.result=this.serialize(o);let{result:s,ports:c,cleanups:l}=this.replaceStreamsWithPorts(e.result);e.result=s,i=l,r=this.collectTransferables(e,c)}catch(t){a(),delete e.result,e.error=t?.message||String(t||`Host execution error`)}finally{for(let e of n)this.abortControllers.delete(e);this.callsInFlight--}try{this.iframe.contentWindow?.postMessage(e,`*`,r)}catch(e){a();try{this.iframe.contentWindow?.postMessage({type:`RESPONSE`,reqId:t.reqId,error:`Failed to post message to iframe: `+(e?.message||String(e||`Unknown error`))},`*`)}catch{}console.error(`Failed to post message to iframe:`,e)}}};return this.messageHandlerRef=n,window.addEventListener(`message`,this.messageHandlerRef),this.iframe.srcdoc=vn(this.csp,this.nonce,t),()=>{this.terminate()}}terminate(){this.terminated=!0,this.messageHandlerRef&&=(window.removeEventListener(`message`,this.messageHandlerRef),null),this.iframe&&(this.iframe instanceof HTMLIFrameElement&&sn(this.iframe),this.iframe.remove()),this.closeActiveStreams(),this.instanceRegistry.clear();for(let e of this.pendingCallbacks.values())e.call?.catch(()=>{}),e.reject(Error(`Sandbox terminated`));this.pendingCallbacks.clear(),this.abortControllers.clear(),this.callbackWrapperCache.clear()}},xn=t(((e,t)=>{function n(e){return this.__data__.set(e,`__lodash_hash_undefined__`),this}t.exports=n})),Sn=t(((e,t)=>{function n(e){return this.__data__.has(e)}t.exports=n})),Cn=t(((e,t)=>{var n=C(),r=xn(),i=Sn();function a(e){var t=-1,r=e==null?0:e.length;for(this.__data__=new n;++t<r;)this.add(e[t])}a.prototype.add=a.prototype.push=r,a.prototype.has=i,t.exports=a})),wn=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length;++n<r;)if(t(e[n],n,e))return!0;return!1}t.exports=n})),Tn=t(((e,t)=>{function n(e,t){return e.has(t)}t.exports=n})),En=t(((e,t)=>{var n=Cn(),r=wn(),i=Tn(),a=1,o=2;function s(e,t,s,c,l,u){var d=s&a,f=e.length,p=t.length;if(f!=p&&!(d&&p>f))return!1;var m=u.get(e),h=u.get(t);if(m&&h)return m==t&&h==e;var g=-1,_=!0,v=s&o?new n:void 0;for(u.set(e,t),u.set(t,e);++g<f;){var y=e[g],b=t[g];if(c)var x=d?c(b,y,g,t,e,u):c(y,b,g,e,t,u);if(x!==void 0){if(x)continue;_=!1;break}if(v){if(!r(t,function(e,t){if(!i(v,t)&&(y===e||l(y,e,s,c,u)))return v.push(t)})){_=!1;break}}else if(!(y===b||l(y,b,s,c,u))){_=!1;break}}return u.delete(e),u.delete(t),_}t.exports=s})),Dn=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e,r){n[++t]=[r,e]}),n}t.exports=n})),On=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e){n[++t]=e}),n}t.exports=n})),kn=t(((e,t)=>{var n=w(),r=g(),i=l(),a=En(),o=Dn(),s=On(),c=1,u=2,d=`[object Boolean]`,f=`[object Date]`,p=`[object Error]`,m=`[object Map]`,h=`[object Number]`,_=`[object RegExp]`,v=`[object Set]`,y=`[object String]`,b=`[object Symbol]`,x=`[object ArrayBuffer]`,S=`[object DataView]`,C=n?n.prototype:void 0,T=C?C.valueOf:void 0;function E(e,t,n,l,g,C,w){switch(n){case S:if(e.byteLength!=t.byteLength||e.byteOffset!=t.byteOffset)return!1;e=e.buffer,t=t.buffer;case x:return!(e.byteLength!=t.byteLength||!C(new r(e),new r(t)));case d:case f:case h:return i(+e,+t);case p:return e.name==t.name&&e.message==t.message;case _:case y:return e==t+``;case m:var E=o;case v:var D=l&c;if(E||=s,e.size!=t.size&&!D)return!1;var O=w.get(e);if(O)return O==t;l|=u,w.set(e,t);var ee=a(E(e),E(t),l,g,C,w);return w.delete(e),ee;case b:if(T)return T.call(e)==T.call(t)}return!1}t.exports=E})),An=t(((e,t)=>{function n(e,t){for(var n=-1,r=t.length,i=e.length;++n<r;)e[i+n]=t[n];return e}t.exports=n})),jn=t(((e,t)=>{var n=An(),r=h();function i(e,t,i){var a=t(e);return r(e)?a:n(a,i(e))}t.exports=i})),Mn=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length,i=0,a=[];++n<r;){var o=e[n];t(o,n,e)&&(a[i++]=o)}return a}t.exports=n})),Nn=t(((e,t)=>{function n(){return[]}t.exports=n})),Pn=t(((e,t)=>{var n=Mn(),r=Nn(),i=Object.prototype.propertyIsEnumerable,a=Object.getOwnPropertySymbols;t.exports=a?function(e){return e==null?[]:(e=Object(e),n(a(e),function(t){return i.call(e,t)}))}:r})),Fn=t(((e,t)=>{t.exports=_()(Object.keys,Object)})),In=t(((e,t)=>{var n=b(),r=Fn(),i=Object.prototype.hasOwnProperty;function a(e){if(!n(e))return r(e);var t=[];for(var a in Object(e))i.call(e,a)&&a!=`constructor`&&t.push(a);return t}t.exports=a})),Ln=t(((e,t)=>{var n=p(),r=In(),i=m();function a(e){return i(e)?n(e):r(e)}t.exports=a})),Rn=t(((e,t)=>{var n=jn(),r=Pn(),i=Ln();function a(e){return n(e,i,r)}t.exports=a})),zn=t(((e,t)=>{var n=Rn(),r=1,i=Object.prototype.hasOwnProperty;function a(e,t,a,o,s,c){var l=a&r,u=n(e),d=u.length;if(d!=n(t).length&&!l)return!1;for(var f=d;f--;){var p=u[f];if(!(l?p in t:i.call(t,p)))return!1}var m=c.get(e),h=c.get(t);if(m&&h)return m==t&&h==e;var g=!0;c.set(e,t),c.set(t,e);for(var _=l;++f<d;){p=u[f];var v=e[p],y=t[p];if(o)var b=l?o(y,v,p,t,e,c):o(v,y,p,e,t,c);if(!(b===void 0?v===y||s(v,y,a,o,c):b)){g=!1;break}_||=p==`constructor`}if(g&&!_){var x=e.constructor,S=t.constructor;x!=S&&`constructor`in e&&`constructor`in t&&!(typeof x==`function`&&x instanceof x&&typeof S==`function`&&S instanceof S)&&(g=!1)}return c.delete(e),c.delete(t),g}t.exports=a})),Bn=t(((e,t)=>{t.exports=f()(u(),`DataView`)})),Vn=t(((e,t)=>{t.exports=f()(u(),`Promise`)})),Hn=t(((e,t)=>{t.exports=f()(u(),`Set`)})),Un=t(((e,t)=>{t.exports=f()(u(),`WeakMap`)})),Wn=t(((e,t)=>{var n=Bn(),r=E(),i=Vn(),a=Hn(),o=Un(),s=c(),l=T(),u=`[object Map]`,d=`[object Object]`,f=`[object Promise]`,p=`[object Set]`,m=`[object WeakMap]`,h=`[object DataView]`,g=l(n),_=l(r),v=l(i),y=l(a),b=l(o),x=s;(n&&x(new n(new ArrayBuffer(1)))!=h||r&&x(new r)!=u||i&&x(i.resolve())!=f||a&&x(new a)!=p||o&&x(new o)!=m)&&(x=function(e){var t=s(e),n=t==d?e.constructor:void 0,r=n?l(n):``;if(r)switch(r){case g:return h;case _:return u;case v:return f;case y:return p;case b:return m}return t}),t.exports=x})),Gn=t(((e,t)=>{var n=d(),r=En(),i=kn(),a=zn(),o=Wn(),s=h(),c=S(),l=y(),u=1,f=`[object Arguments]`,p=`[object Array]`,m=`[object Object]`,g=Object.prototype.hasOwnProperty;function _(e,t,d,h,_,v){var y=s(e),b=s(t),x=y?p:o(e),S=b?p:o(t);x=x==f?m:x,S=S==f?m:S;var C=x==m,w=S==m,T=x==S;if(T&&c(e)){if(!c(t))return!1;y=!0,C=!1}if(T&&!C)return v||=new n,y||l(e)?r(e,t,d,h,_,v):i(e,t,x,d,h,_,v);if(!(d&u)){var E=C&&g.call(e,`__wrapped__`),D=w&&g.call(t,`__wrapped__`);if(E||D){var O=E?e.value():e,ee=D?t.value():t;return v||=new n,_(O,ee,d,h,v)}}return T?(v||=new n,a(e,t,d,h,_,v)):!1}t.exports=_})),Kn=t(((e,t)=>{var n=Gn(),r=x();function i(e,t,a,o,s){return e===t?!0:e==null||t==null||!r(e)&&!r(t)?e!==e&&t!==t:n(e,t,a,o,i,s)}t.exports=i})),qn=t(((e,t)=>{var n=Kn();function r(e,t){return n(e,t)}t.exports=r})),Jn=[`name`,`lastDate`,`folderId`,`modules`],Yn=new Set([`id`,...Jn,`_placeholder`,`_stub`,`isStreaming`,`activeStreamingDisplayOptimizationMode`]);function z(e){return!!e&&typeof e==`object`&&e._placeholder===!0}function Xn(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function Zn(e){let t={};for(let n of Object.keys(e))Yn.has(n)||(t[n]=e[n]);return JSON.stringify(t)}function Qn(e){return Xn(Zn(e))}function $n(e){for(let t of Object.keys(e)){if(Yn.has(t))continue;let n=e[t];if(n!=null&&(t!==`message`&&t!==`localLore`||!Array.isArray(n)||n.length!==0)&&(t!==`note`||n!==``)&&(t!==`fmIndex`||n!==-1))return!1}return!0}function er(e,t){for(let n of Jn)n in t?e[n]=t[n]:n in e&&delete e[n]}function tr(e,t={}){let n=t.cacheLimitBytes??100663296,r=new Map,i=0,a=new Map,o=new Map,s=(e,t)=>`${e}/${t}`;function c(e,t){let o=r.get(e);o&&(r.delete(e),i-=o.bytes),t.bytes<=n&&(r.set(e,t),i+=t.bytes);for(let[e,t]of r){if(i<=n)break;r.delete(e),i-=t.bytes}a.size>=8192&&!a.has(e)&&a.delete(a.keys().next().value),a.set(e,t.fp)}async function l(t,n,i){let a=s(t,i),l=r.get(a);if(l)return r.delete(a),r.set(a,l),l;let u=o.get(a);if(u)return u;let d=e(t,n,i).then(e=>{if(o.get(a)!==d||!e||!Array.isArray(e.message)||e.id&&e.id!==i)return null;e.id=i,e.isStreaming=!1,delete e._placeholder,delete e._stub;let t=Zn(e),n={body:e,fp:Xn(t),bytes:t.length*2};return c(a,n),n});o.set(a,d);try{return await d}finally{o.get(a)===d&&o.delete(a)}}function u(e,t){let n={...t};return er(n,e),n.id=e.id,n}return{async loadChat(e,t,n){if(!n?.id)return null;let r=await l(e,t,n.id);return r?u(n,r.body):null},async fillChats(e,t,n={}){let i={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e)||!t)return i;let o=n.loadBudgetBytes??1/0,c=Math.max(1,n.concurrency??6),d=[];for(let n=0;n<e.length;n++){let o=e[n];if(!z(o)||!o.id)continue;let c=r.get(s(t,o.id));c?(r.delete(s(t,o.id)),r.set(s(t,o.id),c),e[n]=u(o,c.body),a.set(s(t,o.id),c.fp),i.filled++):d.push(n)}let f=0;await Promise.all(Array.from({length:Math.min(c,d.length)},async()=>{for(;f<d.length;){if(i.loadedBytes>=o)return;let n=d[f++],r=e[n];try{let a=await l(t,n,r.id);a&&(e[n]=u(r,a.body),i.filled++,i.loadedBytes+=a.bytes)}catch(e){console.warn(`[plugin] failed to load a chat for a plugin copy`,e)}}}));for(let t of e)z(t)&&i.left++;return i},handedOutFingerprint(e,t){return a.get(s(e,t))},invalidate(e,t){if(e===void 0){r.clear(),o.clear(),i=0,a.clear();return}let n=t===void 0?`${e}/`:s(e,t);for(let e of o.keys())(t===void 0?e.startsWith(n):e===n)&&o.delete(e);for(let[e,a]of r)(t===void 0?e.startsWith(n):e===n)&&(r.delete(e),i-=a.bytes);for(let e of[...a.keys()])(t===void 0?e.startsWith(n):e===n)&&a.delete(e)},stats(){return{entries:r.size,bytes:i,handedOut:a.size}}}}function nr(e,t,n){if(!t)return{chat:e,outcome:`new`};let r=z(t);if(z(e))return $n(e)||console.warn(`[plugin] edits to the body of a chat that was not loaded were ignored; read it with getChatFromIndex first`),er(t,e),{chat:t,outcome:`unchanged`};if(t.id&&n.isGenerating?.(t.id))return!r&&n.equal(e,t)?{chat:t,outcome:`unchanged`}:{chat:t,outcome:`deferred`};if(r){let r=t.id?n.hydrator.handedOutFingerprint(n.chaId,t.id):void 0;return r!==void 0&&r===Qn(e)?(er(t,e),{chat:t,outcome:`unchanged`}):r===void 0&&(!Array.isArray(e.message)||e.message.length===0)?(console.warn(`[plugin] a chat that was not loaded was written back without messages — kept the stored chat (read it with getChatFromIndex first)`),{chat:t,outcome:`refused`}):(!e.id&&t.id&&(e.id=t.id),delete e._placeholder,{chat:e,outcome:`changed`})}return n.equal(e,t)?{chat:t,outcome:`unchanged`}:(!e.id&&t.id&&(e.id=t.id),{chat:e,outcome:`changed`})}function rr(e,t,n){let r=new Map;for(let e of t??[])e?.id&&!r.has(e.id)&&r.set(e.id,e);let i=new Set,a=[],o=[];for(let t of e){if(!t||typeof t!=`object`){a.push(t);continue}let e=t.id&&!i.has(t.id)?r.get(t.id):void 0;t.id&&i.add(t.id);let{chat:s,outcome:c}=e?nr(t,e,n):{chat:t,outcome:`new`};a.push(s),o.push({chatId:t.id,outcome:c,incoming:t})}return{chats:a,entries:o}}function ir(e){return e?.chatId?`id:${e.chatId}`:`v:${e?.role}\u0000${e?.time??``}\u0000${e?.data??``}`}function ar(e,t,n,r=6e4){let i=t.filter(e=>typeof e?.time==`number`&&e.time>=n-r);if(i.length===0)return e;let a=new Map(i.map(e=>[ir(e),e])),o=new Set,s=e.map(e=>{let t=ir(e),n=a.get(t);return n?(o.add(t),n):e});for(let e of i)o.has(ir(e))||s.push(e);return s}var or=e(qn(),1),B=tr((e,t,n)=>Ze(e,t,n),{cacheLimitBytes:(He?32:96)*1024*1024});typeof window<`u`&&window.addEventListener(`risu-sync-data-arrived`,()=>B.invalidate());var sr=50331648;async function cr(e){return!e?.chaId||!Array.isArray(e.chats)||await B.fillChats(e.chats,e.chaId,{concurrency:He?2:6}),e}async function lr(e){let t={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e.characters))return t;let n=A.db.characters?.[r(k)]?.chaId,i=[...e.characters].sort((e,t)=>Number(t?.chaId===n)-Number(e?.chaId===n));for(let e of i){if(!e?.chaId||!Array.isArray(e.chats))continue;let r=!!n&&e.chaId===n,i=await B.fillChats(e.chats,e.chaId,{concurrency:He?2:6,loadBudgetBytes:r?void 0:Math.max(0,sr-t.loadedBytes)});t.filled+=i.filled,t.left+=i.left,t.loadedBytes+=i.loadedBytes}return t.left>0&&console.warn(`[plugin] getDatabase(): ${t.left} chat(s) were not loaded (over the ${sr/1024/1024}MB read budget) and keep _placeholder: true — read them with getChatFromIndex`),t}async function ur(e,t,n){return B.loadChat(e,t,n)}function dr(e){return{chaId:e,hydrator:B,isGenerating:e=>Le(Pe(e)),equal:(e,t)=>(0,or.default)(e,t)}}function fr(e,t){if(e!==r(k))return!1;let n=A.db.characters?.[e];return!!t&&n?.chats?.[n.chatPage]?.id===t}function pr(e){return(A.db.characters??[]).findIndex(t=>t?.chaId===e)}function mr(e,t,n){for(let n of t)n.chatId&&(n.outcome===`changed`||n.outcome===`new`?(B.invalidate(e,n.chatId),ut(e,n.chatId)):n.outcome===`deferred`&&xr(e,n.chatId,n.incoming).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)}));n.trackCharacter&&ft(e),dt()}function hr(e,t){if(!e||typeof e!=`object`||!Array.isArray(e.chats)||!t?.chaId||e.chaId!==void 0&&e.chaId!==t.chaId)return[];let{chats:n,entries:r}=rr(e.chats,t.chats,dr(t.chaId));return e.chats=n.map(e=>e&&typeof e==`object`&&!z(e)?Ue(e):e),r}function gr(e,t){if(!e)return;let n=pr(e);mr(e,t,{trackCharacter:n!==-1&&n!==r(k)})}function _r(e,t){let n=A.db.characters?.[e];if(!n)return;let r=hr(t,n);A.db.characters[e]=t,gr(A.db.characters[e]?.chaId??n.chaId,r)}function vr(e){if(!Array.isArray(e))return()=>{};let t=new Map;for(let e of A.db.characters??[])e?.chaId&&!t.has(e.chaId)&&t.set(e.chaId,e);let n=[];for(let r of e){let e=r?.chaId?t.get(r.chaId):void 0;e&&r!==e&&n.push({chaId:e.chaId,entries:hr(r,e)})}return()=>{for(let{chaId:e,entries:t}of n)gr(e,t)}}var yr=9e5;function br(e){return new Promise(t=>{let n,r=!1,i=e=>{r||(r=!0,clearTimeout(a),queueMicrotask(()=>n?.()),t(e))},a=setTimeout(()=>i(!1),yr);n=Fe.subscribe(te(`plugin-chat-wait-generation`,t=>{t.has(e)||i(!0)}))})}async function xr(e,t,n){let i=Pe(t),a=r(Fe).get(i)?.startedAt??Date.now();if(Le(i)&&je()){if(je(i)&&!Ie(i)){Cr(e,t,n,a);return}Sr(e,t,n,i,a).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)})}else await Sr(e,t,n,i,a)}async function Sr(e,t,n,r,i){for(let e=0;e<8&&Le(r);e++){if(!await br(r))throw Error(`chat is still generating; the plugin write was dropped`);await Promise.resolve()}Cr(e,t,n,i)}function Cr(e,t,i,a){let o=pr(e);if(o===-1)return;let s=A.db.characters[o],c=(s.chats??[]).findIndex(e=>e?.id===t);if(c===-1)return;let l=s.chats[c],u={...i,id:t};z(l)||(u.message=ar(Array.isArray(i.message)?i.message:[],n(l.message??[]),a));let{chat:d,outcome:f}=nr(u,l,{...dr(e),isGenerating:()=>!1});(f===`changed`||f===`new`)&&(s.chats[c]=Ue(d)),mr(e,[{chatId:t,outcome:f,incoming:u}],{trackCharacter:o!==r(k)})}async function wr(e,t,i){ze();let a=A.db.characters?.[e],o=a?.chats?.[t];if(!a||!o||!i||typeof i!=`object`)return;!i.id&&o.id&&(i.id=o.id);let s=a.chaId,c=i.id===o.id;if(z(i)){if(!c||!$n(i))throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);er(o,i),mr(s,[],{trackCharacter:e!==r(k)});return}let{chat:l,outcome:u}=nr(i,c?o:void 0,dr(s));if(u===`refused`)throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);if(u===`deferred`){await xr(s,o.id,i);return}if(u===`unchanged`){mr(s,[],{trackCharacter:e!==r(k)});return}a.chats[t]=Ue(l);let d=a.chats[t];!c&&o.id&&B.invalidate(s,o.id),d.id&&B.invalidate(s,d.id),!fr(e,d.id)&&d.id&&await Xe(s,t,d.id,n(d)),mr(s,[],{trackCharacter:e!==r(k)})}function Tr(e,t,n){return async(r,i)=>{let a=t.begin(),o=n.begin(i),s=()=>{a.end(),o()};i?.addEventListener(`abort`,s,{once:!0});try{let t=await e(r,i);return o(),t&&t.content instanceof ReadableStream?{...t,content:a.wrapContent(t.content)}:(i?.removeEventListener(`abort`,s),a.end(),t)}catch(e){throw i?.removeEventListener(`abort`,s),o(),a.end(),e}}}function Er(e,t){let n=e.fetchStarted();return t().then(e=>(n(e?.status),e))}var Dr=3e3,Or=1e4;function kr(e){let t=(e.headers?.get?.(`content-type`)??``).toLowerCase();return t.includes(`text/event-stream`)||t.includes(`ndjson`)}function Ar(){let e=`The plugin left this response open after its reply ended; closed by RisuPost.`;try{return new DOMException(e,`AbortError`)}catch{let t=Error(e);return t.name=`AbortError`,t}}function jr(e=Dr,t=Or,n=Date.now){let r=0,i=new Set,a,o=e=>{a!==void 0&&clearTimeout(a),a=setTimeout(s,e)};function s(){if(a=void 0,r>0)return;let e=n(),s=1/0;for(let n of[...i]){let r=e-n.lastChunkAt;r<t?s=Math.min(s,t-r):(i.delete(n),n.close())}i.size>0&&s!==1/0&&o(Math.max(s,50))}let c=()=>{r=Math.max(0,r-1),!(r>0||i.size===0)&&o(e)};return{begin(){r++,a!==void 0&&(clearTimeout(a),a=void 0);let e=!1,t=()=>{e||(e=!0,c())};return{end:t,wrapContent(e){let n=e.getReader();return new ReadableStream({async pull(e){try{let r=await n.read();r.done?(t(),e.close()):e.enqueue(r.value)}catch(n){t(),e.error(n)}},cancel(e){return t(),n.cancel(e)}})}}},active:()=>r,openCount:()=>i.size,track(t,s){if(!s||!(t instanceof Response)||!t.body||!kr(t))return t;let c=t.body.getReader(),l=!1,u,d={lastChunkAt:n(),close(){if(!l){l=!0;try{u?.error(Ar())}catch{}c.cancel().catch(()=>{})}}},f=()=>{l=!0,i.delete(d)};i.add(d),r===0&&a===void 0&&o(e);let p=new ReadableStream({start(e){u=e},async pull(e){try{let t=await c.read();if(l)return;t.done?(f(),e.close()):(d.lastChunkAt=n(),e.enqueue(t.value))}catch(t){if(l)return;f();try{e.error(t)}catch{}}},cancel(e){return f(),c.cancel(e)}},{highWaterMark:0});return new Response(p,{status:t.status,statusText:t.statusText,headers:t.headers})}}}function Mr(e){if(typeof e!=`string`||!e)return``;try{let t=new URL(e);if(t.origin&&t.origin!==`null`)return t.origin+t.pathname}catch{}return e.split(/[?#]/,1)[0]}var Nr=`plugin-storage/`,Pr=67108864,Fr=3,Ir=500,Lr=3e4,Rr=new TextEncoder,zr=new TextDecoder;function Br(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}var V=new Map;function Vr(e,t){let n=q(e);return n?n.op===`set`&&n.hash===t:!G.has(e)&&V.get(e)===t}var H=new Map,Hr=null,U=new Map,Ur=0,Wr=Pr,W=!1,Gr=null,G=new Set,Kr=0,qr=null,K=new Set,Jr=new Map,Yr=new Map,Xr=new Set;function q(e){let t=Jr.get(e);return t?.length?t[t.length-1].op:Yr.get(e)}function Zr(e){return Nr+kt(e)}function Qr(){if(!W)for(let[e,t]of U){if(Ur<=Wr)break;U.delete(e),Ur-=t.bytes}}function $r(e,t,n,r){V.set(e,r);let i=U.get(e);i&&(U.delete(e),Ur-=i.bytes),!(!W&&n>Wr)&&(U.set(e,{value:t,bytes:n,hash:r}),Ur+=n,Qr())}function ei(e){let t=U.get(e);t&&(U.delete(e),Ur-=t.bytes)}function ti(e){let t=U.get(e);if(t)return U.delete(e),U.set(e,t),t}async function ni(){await F.Init();let e=await F.getPluginStorageIndex(),t=new Map;for(let n of e.entries??[])typeof n?.key==`string`&&t.set(n.key,n.size??0);for(let e of new Set([...Jr.keys(),...Yr.keys()])){let n=q(e);n&&(n.op===`set`?t.set(e,n.bytes.length):t.delete(e))}H=t,Kr=Date.now()}function J(){return Hr||=ni().catch(e=>{throw Hr=null,e}),Hr}async function ri(){return qr||(qr=(async()=>{Hr=null,await J(),G=new Set;for(let e of[...U.keys()])!H.has(e)&&!q(e)&&ei(e);for(let e of[...V.keys()])!H.has(e)&&!q(e)&&V.delete(e);for(let e of[...K])H.has(e)||K.delete(e);W&&await bi()})().finally(()=>{qr=null}),qr)}function ii(){Hr&&!qr&&(Date.now()-Kr<Lr||ri().catch(e=>console.warn(`[pluginStorage] background index refresh failed`,e)))}async function ai(e){await J();let t=ti(e),n=q(e);if(n){if(n.op===`remove`)return null;if(t&&t.hash===n.hash)return t.value;try{return JSON.parse(zr.decode(n.bytes))}catch(t){return console.warn(`[pluginStorage] unparseable pending value for "${e}"`,t),null}}if(t)return t.value;if(G.has(e))return null;let r=await F.getItem(Zr(e));if(!r||r.length===0)return H.delete(e),V.delete(e),null;let i,a=zr.decode(r);try{i=JSON.parse(a)}catch(t){return console.warn(`[pluginStorage] unparseable value for "${e}" — treating as missing`,t),H.delete(e),K.add(e),null}return K.delete(e),H.set(e,r.length),$r(e,i,r.length,Br(a)),i}function oi(e,t){return t.op===`set`?F.setItem(Zr(e),t.bytes).then(()=>{}):F.removeItem(Zr(e))}async function si(e){for(;;){let t=Jr.get(e);if(!t?.length)break;let n=t.splice(0),r=n[n.length-1],i=n.some(e=>e.sync)?Fr:1,a=1;for(;;){if(t.length){t.unshift(...n);break}Yr.set(e,r.op);try{await oi(e,r.op),Yr.delete(e);for(let e of n)e.resolve(e!==r);break}catch(t){if(Yr.delete(e),a>=i){let i=r.op.op===`set`?`write`:`remove`;console.error(`[pluginStorage] ${i} "${e}" failed after ${a} attempts`,t),n.some(e=>e.sync)&&P(`Plugin storage ${i} failed for "${e}": ${t instanceof Error?t.message:String(t)}`);for(let e of n)e.reject(t);break}await new Promise(e=>setTimeout(e,Ir*a)),a++}}}Jr.delete(e),Xr.delete(e)}function ci(e,t,n){return new Promise((r,i)=>{let a=Jr.get(e);a||Jr.set(e,a=[]),a.push({op:t,sync:n,resolve:r,reject:i}),Xr.has(e)||(Xr.add(e),si(e))})}async function li(e,t){if(t===void 0)return ui(e);await J();let n=JSON.stringify(t),r=Rr.encode(n),i=Br(n);Vr(e,i)?$r(e,t,r.length,i):await ci(e,{op:`set`,bytes:r,hash:i},!1)||(K.delete(e),H.set(e,r.length),G.delete(e),$r(e,t,r.length,i))}async function ui(e){await J(),(!H.has(e)&&G.has(e)||!await ci(e,{op:`remove`},!1))&&(H.delete(e),G.add(e),ei(e),V.delete(e))}async function di(){await J();for(let e of[...H.keys()])await ui(e)}function fi(){return ii(),[...H.keys()]}function pi(e){return fi()[e]??null}function mi(){return ii(),H.size}function hi(){let e=0;for(let t of H.values())e+=t;return e}function gi(e){return H.get(e)}function _i(e){return H.has(e)}async function vi(){await F.getPluginStorageAll((e,t)=>{yi(e,t)})}function yi(e,t){if(U.has(e)||q(e)||G.has(e))return;let n;try{n=JSON.parse(t)}catch(t){console.warn(`[pluginStorage] unparseable value for "${e}" — treating as missing`,t),H.delete(e),K.add(e);return}K.delete(e);let r=Rr.encode(t).length;return H.set(e,r),$r(e,n,r,Br(t)),n}async function bi(){let e=[...H.keys()].filter(e=>!U.has(e)&&!K.has(e));for(let t=0;t<e.length;t+=8)await Promise.all(e.slice(t,t+8).map(e=>ai(e)))}function xi(){return Gr||=(async()=>{await J(),W=!0;try{await vi()}catch(e){console.warn(`[pluginStorage] bulk preload failed, reading keys one by one`,e)}await bi()})().catch(e=>{throw Gr=null,W=!1,e}),Gr}async function Si(){await ri();let e={},t=(t,n)=>{n!=null&&Object.defineProperty(e,t,{value:n,enumerable:!0,writable:!0,configurable:!0})};try{await F.getPluginStorageAll((e,n)=>{t(e,yi(e,n))})}catch(e){console.warn(`[pluginStorage] bulk snapshot failed, reading keys one by one`,e)}let n=[...H.keys()].filter(t=>!Object.prototype.hasOwnProperty.call(e,t));for(let e=0;e<n.length;e+=8){let r=n.slice(e,e+8),i=await Promise.all(r.map(e=>ai(e)));r.forEach((e,n)=>t(e,i[n]))}return e}function Ci(e){let t=ti(e);return t?t.value:(!W&&H.has(e)&&console.warn(`[pluginStorage] sync read of "${e}" before preload — returning null`),null)}function wi(e,t){ci(e,t,!0).catch(()=>{})}function Ti(e,t){if(t===void 0)return Ei(e);let n=JSON.stringify(t),r=Rr.encode(n),i=Br(n);Vr(e,i)?$r(e,t,r.length,i):(K.delete(e),H.set(e,r.length),G.delete(e),$r(e,t,r.length,i),wi(e,{op:`set`,bytes:r,hash:i}))}function Ei(e){let t=H.delete(e);ei(e),V.delete(e),G.add(e),(t||q(e))&&wi(e,{op:`remove`})}function Di(){for(let e of[...H.keys()])Ei(e)}function Oi(e){let t=e.now??(()=>Date.now()),n=new Map;function r(r){if(n.has(r))return;let i=t(),a=null,o=null,s=!1,c=()=>{s=!0,o&&clearTimeout(o),o=null,n.get(r)===c&&n.delete(r)},l=()=>{if(o=null,s)return;let n=t(),u=n-i<3e4&&e.busy(r);e.live()||u?a=null:a===null&&(a=n),a!==null&&n-a>=2e3?(c(),Promise.resolve().then(()=>e.restart(r)).catch(e=>{console.error(`[RisuAI Plugin: ${r}] Restart after back failed:`,e)})):o=setTimeout(l,250)};n.set(r,c),l()}function i(e){n.get(e)?.()}return{schedule:r,cancel:i,pending:e=>n.has(e)}}var ki=67108864,Y=new Map,Ai=0;function ji(e){let t=Y.get(e);if(t)return Y.delete(e),Y.set(e,t),t.items;let n=xt(e);return n&&Pi(e,n),n??void 0}var Mi=Symbol(`risu.plugin.hydrated`);function Ni(e,t){Object.defineProperty(e,Mi,{value:t,enumerable:!1,configurable:!0,writable:!0})}function Pi(e,t){let n=0;for(let e of t)for(let t of e)n+=t.length*2;if(n>ki)return;let r=Y.get(e);r&&(Y.delete(e),Ai-=r.bytes),Y.set(e,{items:t,bytes:n}),Ai+=n;for(let[e,t]of Y){if(Ai<=ki)break;Y.delete(e),Ai-=t.bytes}}async function Fi(e){let t=ji(e.id);if(t)return t;let n=await vt(e);return Pi(e.id,n),n}var Ii=4096,Li=new Map;function Ri(e){let t=2166136261,n=16777619,r=e.map(e=>e.join(`\0`)).join(``);for(let e=0;e<r.length;e++){let i=r.charCodeAt(e);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function zi(e,t){Li.size>=Ii&&Li.delete(Li.keys().next().value),Li.set(e,Ri(t))}function Bi(e,t){let n=Li.get(e.id);if(n!==void 0)return n===Ri(t);let r=ji(e.id);return!!r&&Wi(r,t)}function Vi(e,t,n,r,i){if(Bi(e,n))return`restore`;let a=t[Mi];return a!==void 0&&a!==e.id?(console.warn(`[plugin] ${i} asset list was written from a stale read (manifest ${a} → ${e.id}) — keeping the stored manifest, discarding the write`),`discard`):a===e.id||!r&&Li.has(e.id)?`inline`:(console.warn(`[plugin] ${i} asset list was written from a lazy (never hydrated) read — keeping the stored manifest, discarding the write`),`discard`)}async function Hi(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;try{let t=await Fi(e.additionalAssetManifest);zi(e.additionalAssetManifest.id,t),Ni(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest}catch(e){console.warn(`[plugin] failed to load character assets for plugin snapshot`,e)}return e}function Ui(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;let t=ji(e.additionalAssetManifest.id);return t&&(zi(e.additionalAssetManifest.id,t),Ni(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest),e}function Wi(e,t){if(e.length!==t.length)return!1;for(let n=0;n<e.length;n++){let r=e[n],i=t[n];if(r.length!==i.length)return!1;for(let e=0;e<r.length;e++)if(r[e]!==i[e])return!1}return!0}function Gi(e,t){let n=t?.additionalAssetManifest;return!e||!n||!Array.isArray(e.additionalAssets)||(Vi(n,e,e.additionalAssets,!!e.additionalAssetManifest,`character`)===`inline`?delete e.additionalAssetManifest:(delete e.additionalAssets,e.additionalAssetManifest=n)),e}async function Ki(e){if(!e||Array.isArray(e.assets)||!e.assetManifest)return e;try{let t=await Fi(e.assetManifest);zi(e.assetManifest.id,t),Ni(e,e.assetManifest.id),e.assets=t.map(e=>[...e]),delete e.assetManifest}catch(e){console.warn(`[plugin] failed to load module assets for plugin snapshot`,e)}return e}async function qi(e){let t=[...Array.isArray(e.modules)?e.modules:[],...Array.isArray(e.personas)?e.personas.map(e=>e?.embeddedModule):[]],n=Array.isArray(e.characters)?e.characters:[];await Promise.all([...t.map(e=>Ki(e)),...n.map(e=>Hi(e))])}function Ji(e,t){let n=t?.assetManifest;return!e||!n||!Array.isArray(e.assets)||(Vi(n,e,e.assets,!!e.assetManifest,`module`)===`inline`?delete e.assetManifest:(delete e.assets,e.assetManifest=n)),e}function Yi(e,t,n){if(!Array.isArray(t)||!n)return t;if(e===`characters`){let e=new Map((n.characters??[]).map(e=>[e?.chaId,e]));for(let n of t)n&&n.chaId!==void 0&&Gi(n,e.get(n.chaId))}else if(e===`modules`){let e=new Map((n.modules??[]).map(e=>[e?.id,e]));for(let n of t)n&&Ji(n,e.get(n.id))}else if(e===`personas`){let e=new Map((n.personas??[]).map(e=>[e?.id,e]));t.forEach((t,r)=>{let i=(t?.id===void 0?void 0:e.get(t.id))??n.personas?.[r];t?.embeddedModule&&i?.embeddedModule&&Ji(t.embeddedModule,i.embeddedModule)})}return t}var Xi=`pluginCustomStorage`;function Zi(){return new Proxy({},{get(e,t){if(typeof t==`string`)return Ci(t)??void 0},set(e,t,n){return typeof t==`string`&&Ti(t,n),!0},deleteProperty(e,t){return typeof t==`string`&&Ei(t),!0},has(e,t){return typeof t==`string`&&_i(t)},ownKeys(){return fi()},getOwnPropertyDescriptor(e,t){if(typeof t==`string`&&_i(t))return{value:Ci(t)??void 0,writable:!0,enumerable:!0,configurable:!0}}})}function Qi(e){if(e&&typeof e==`object`)for(let[t,n]of Object.entries(e))Ti(t,n)}function $i(e){return e?.nodeOnlyFullStorageAccess===!0}function ea(e,t){return e===`pluginCustomStorage`&&(Qi(t),!0)}async function ta(e,t,n){let r=await t(e),i=[...n.get()];for(let e of r){let t=i.findIndex(t=>t.name===e.name);t===-1?i.push(e):i[t]=e}n.set(i)}i();var na=new Map,X=[],ra=class e{#e;#t;pluginName;__classType=`REMOTE_REQUIRED`;constructor(e,t=``,n){if(e.getAttribute(`freezed`))throw Error(`This element cannot be accessed by SafeELement`);this.#e=e,this.#t=n??e,this.pluginName=t}appendChild(e){this.#e.appendChild(e.#e)}removeChild(e){this.#e.removeChild(e.#e)}replaceChild(e,t){this.#e.replaceChild(e.#e,t.#e)}replaceWith(e){this.#e.replaceWith(e.#e)}cloneNode(t=!1){let n=this.#e.cloneNode(t);return new e(n,this.pluginName)}prepend(e){this.#e.prepend(e.#e)}remove(){this.#e.remove()}innerText(){return this.#e.innerText}textContent(){return this.#e.textContent}setTextContent(e){this.#e.textContent=e}setInnerText(e){this.#e.innerText=e}setAttribute(e,t){if(!e.startsWith(`x-`))throw Error(`Can only set attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);this.#e.setAttribute(e,t)}getAttribute(e){if(!e.startsWith(`x-`))throw Error(`Can only get attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);return this.#e.getAttribute(e)}setStyle(e,t){this.#e.style[e]=t}getStyle(e){return this.#e.style[e]}getStyleAttribute(){return this.#e.getAttribute(`style`)||``}setStyleAttribute(e){this.#e.setAttribute(`style`,e)}addClass(e){this.#e.classList.add(e)}removeClass(e){this.#e.classList.remove(e)}setClassName(e){this.#e.className=e}getClassName(){return this.#e.className}hasClass(e){return this.#e.classList.contains(e)}focus(){this.#e.focus()}getChildren(){let t=[];return this.#e.childNodes.forEach(n=>{n instanceof HTMLElement&&t.push(new e(n,this.pluginName))}),new aa(t)}getParent(){return this.#e.parentElement?new e(this.#e.parentElement,this.pluginName):null}getInnerHTML(){return this.#e.innerHTML}getOuterHTML(){return this.#e.outerHTML}clientHeight(){return this.#e.clientHeight}clientWidth(){return this.#e.clientWidth}clientTop(){return this.#e.clientTop}clientLeft(){return this.#e.clientLeft}nodeName(){return this.#e.nodeName}nodeType(){return this.#e.nodeType}querySelectorAll(t){let n=this.#e.querySelectorAll(t),r=[];return n.forEach(t=>{t instanceof HTMLElement&&r.push(new e(t,this.pluginName))}),new aa(r)}querySelector(t){let n=this.#e.querySelector(t);return n instanceof HTMLElement?new e(n,this.pluginName):null}getElementById(e){return this.querySelector(`#`+e)}getElementsByClassName(e){return this.querySelectorAll(`.`+e)}getClientRects(){return this.#e.getClientRects()}getBoundingClientRect(){return this.#e.getBoundingClientRect()}setInnerHTML(e){let t=fe.sanitize(e);this.#e.innerHTML=t}setOuterHTML(e){let t=fe.sanitize(e);this.#e.outerHTML=t}scrollIntoView(e){this.#e.scrollIntoView(e)}#n=new Map;async addEventListener(e,t,n){let r=typeof n==`boolean`?{capture:n}:n||{};e===`wheel`&&(r={...r,passive:!0});let i=[`click`,`dblclick`,`contextmenu`,`mousedown`,`mouseup`,`mousemove`,`mouseover`,`mouseleave`,`pointercancel`,`pointerdown`,`pointerenter`,`pointerleave`,`pointermove`,`pointerout`,`pointerover`,`pointerup`,`scroll`,`scrollend`,`wheel`],a=[`keydown`,`keyup`,`keypress`],o=M(),s=e=>e instanceof MouseEvent?{type:e.type,clientX:e.clientX,clientY:e.clientY,button:e.button,buttons:e.buttons,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:e instanceof KeyboardEvent?{type:e.type,key:e.key,code:e.code,repeat:e.repeat,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:{type:e.type};if(i.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{t(s(e))},options:r};return this.#n.set(o,n),X.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}if(a.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{let n=0;try{n=crypto.getRandomValues(new Uint32Array(1))[0]/100%100}catch{}setTimeout(()=>{t(s(e))},n)},options:r};return this.#n.set(o,n),X.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}throw Error(`Event listener of type '${e}' is not allowed for security reasons.`)}removeEventListener(e,t,n){let r=this.#n.get(t);if(r){r.eventTarget.removeEventListener(r.type,r.listener,r.options);let e=X.indexOf(r);e!==-1&&X.splice(e,1),this.#n.delete(t)}}matches(e){return this.#e.matches(e)}},ia=class extends ra{__classType=`REMOTE_REQUIRED`;constructor(e,t=``){super(e.documentElement,t,e)}createElement(e){return Pt.includes(e.toLowerCase())||(console.warn(`Creation of <${e}> elements is restricted. Creating a <div> instead.`),e=`div`),e.toLowerCase()===`a`&&console.warn(`<a> can be created but href attribute cannot be set directly for security reasons. Use .createAnchorElement(href: string) to create safe anchor elements.`),new ra(document.createElement(e),this.pluginName)}createAnchorElement(e){let t=document.createElement(`a`);try{let n=new URL(e);if(n.protocol!==`http:`&&n.protocol!==`https:`)throw Error(`Invalid protocol`);t.setAttribute(`href`,n.toString())}catch{console.warn(`Invalid URL provided for anchor element: ${e}. Setting href to '#' instead.`),t.setAttribute(`href`,`#`)}return new ra(t,this.pluginName)}},aa=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e=[]){this.#e=e}at(e){return this.#e.at(e)}length(){return this.#e.length}push(e){this.#e.push(e)}},oa=class{__classType=`REMOTE_REQUIRED`;#e;#t;#n;#r;constructor(e,t,n,r){this.#e=e,this.#t=t,this.#n=new aa(n),this.#r=new aa(r)}getType(){return this.#e}getTarget(){return this.#t}getAddedNodes(){return this.#n}getRemovedNodes(){return this.#r}},sa=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e,t=``){this.#e=new MutationObserver(n=>{let r=n.map(e=>{let n=e=>{let n=[];return e.forEach(e=>{e instanceof HTMLElement&&n.push(new ra(e,t))}),n};return{type:e.type,target:new ra(e.target,t),addedNodes:n(e.addedNodes),removedNodes:n(e.removedNodes)}}),i=new aa([]);for(let e of r)i.push(new oa(e.type,e.target,e.addedNodes,e.removedNodes));e(i)})}observe(e,t){let n=M();e.setAttribute(`x-identifier`,n);let r=document.querySelector(`[x-identifier="${n}"]`);r&&(this.#e.observe(r,t),e.setAttribute(`x-identifier`,``))}disconnect(){this.#e.disconnect()}},ca=new Map,Z=(e,t)=>{ca.has(e)||ca.set(e,[]),ca.get(e)?.push(t)},la=(e,t)=>()=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)},ua=e=>{let t=O.findIndex(t=>t.id===e);t!==-1&&O.splice(t,1)},da=e=>{for(let t=O.length-1;t>=0;t--)O[t].pluginName===e&&O.splice(t,1)},fa=async e=>{let t=ca.get(e),n=Q.find(t=>t.name===e);if(n){let t=Q.findIndex(t=>t.name===e);t!==-1&&Q.splice(t,1)}if(t){ca.delete(e);let n=[];for(let r of t)try{let e=r();e instanceof Promise&&n.push(e)}catch(t){console.error(`Error in unload callback for plugin ${e}:`,t)}n.length>0&&await Promise.any([Promise.allSettled(n),tt(1e3)])}for(let t=X.length-1;t>=0;t--){let n=X[t];n.pluginName===e&&(n.eventTarget.removeEventListener(n.type,n.listener,n.options),X.splice(t,1))}try{n?.host?.terminate()}catch(t){console.error(`Error terminating plugin ${e}:`,t)}},pa=`cache/plugin-permissions/state.json`,ma=!1,ha=e=>new Promise(t=>{let n=!1,r,i=()=>{n||(n=!0,r?.(),e.removeEventListener(`abort`,i),t())};e.addEventListener(`abort`,i),r=ae.subscribe(te(`plugin-permission-wait-alert`,e=>{e.type===`none`&&i()})),n&&r()}),ga=De({read:()=>Et(pa),write:e=>Dt(pa,e),remove:()=>At(pa),prompt:async e=>{let{default:t}=await a(async()=>{let{default:e}=await import(`./PluginPermissionDialog-BBT1R5F_.js`);return{default:e}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16])),{default:n}=await a(async()=>{let{default:e}=await import(`./GuardedRoot-C-cq2NrI.js`);return{default:e}},__vite__mapDeps([17,18,1,2,3,12,4,5,8,9]));if(await ha(e.signal),e.signal.aborted)return null;ma=!0,ba();try{return await new Promise(r=>{let i=!1,a=e=>{i||(i=!0,fn(null),r(e),setTimeout(()=>{o(c)},300))},c=s(n,{target:document.body,props:{component:t,props:{prompt:e,onDone:a},where:`plugin-permission`,onfail:()=>{i||(i=!0,fn(null),r(null))},ondismiss:()=>{o(c)}}});fn(()=>a(null))})}finally{fn(null),ma=!1,ba()}},onDenied:e=>Je(v.pluginPermissionDenyGuide.replace(`{}`,e.join(`", "`)))});typeof window<`u`&&window.addEventListener(`pagehide`,()=>ga.cancelAll());var _a=!1,va=!1;function ya(e){e.style.zIndex=_a||ma?`40`:`1000`}function ba(){for(let e of R)ya(e)}function xa(){va||(va=!0,ae.subscribe(te(`plugin-alert-layer`,e=>{_a=e.type!==`none`;for(let e of R)ya(e)})))}async function Sa(){await ga.resetAll()}async function Ca(e){let t=A.db.plugins?.find(t=>t.name===e);t?.script&&await ga.resetScript(await nt(new TextEncoder().encode(t.script)))}var wa=[`risuai.xyz`,`risuai.net`,`sionyw.com`],Ta=[`x-api-key`,`authorization`,`proxy-authorization`],Ea=(e,t)=>{let i=Ka(),a=Oe(t.script,nt),o=async(e,n=!1)=>ga.request(t.name,await a(),e,n),s=async()=>{let e=A.db.characters?.[j()];return await cr(await Hi(e&&n(e)))},c=e=>{i.setChar(Gi(e,A.db.characters?.[Ve(e?.chaId)]))},l=e=>({...e??{},...e?.logCategory?{}:{logCategory:`other`,logSource:`plugin`},logPlugin:t.name}),u=jr(),d=mt(),f=!1,p=new Set,m=new Set;return{risuFetch:(e,t)=>{console.error(`[DEPRECATION WARNING] risuFetch is deprecated and will be removed in future versions. Please use nativeFetch instead.`);for(let t of wa)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)Ta.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to only work with nativeFetch.`);return Er(d,()=>i.risuFetch(e,l(t)))},nativeFetch:(e,t)=>{for(let t of wa)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)Ta.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to use server-side approch with write-only api access in the future for better security.`);let r=u.active()>0;return Er(d,()=>i.nativeFetch(e,l(t))).then(he).then(ye).then(e=>u.track(e,r))},getChar:s,setChar:c,addProvider:(e,n,i)=>{console.warn(`[WARN] addProvider is a powerful API that can potentially be unsafe if used incorrectly. addProvider's functionality might be limited or changed in future updates to ensure security. please use other APIs if possible.`);let a=r(st);a.push(e);let s=async(e,n)=>await o(`provider`,`periodically`)?(e.mode=`v3`,c(e,n)):{success:!1,content:`Provider permission denied for plugin '${t.name}'`},c=Tr(n,u,d);L.providers.set(e,s),L.providerOptions.set(e,i??{}),st.set(a);let l={id:`pluginmodel:::${e}`,name:i?.model?.name??e,shortName:i?.model?.shortName??e,fullName:i?.model?.fullName??e,internalID:i?.model?.internalID??`pluginmodel:::${e}`,provider:St.AsIs,format:Ct.Plugin,flags:i?.model?.flags??[Tt.hasFullSystemPrompt],parameters:i?.model?.parameters??[`temperature`,`top_p`,`frequency_penalty`,`presence_penalty`,`repetition_penalty`,`min_p`,`top_a`,`top_k`,`thinking_tokens`],tokenizer:i?.model?.tokenizer??wt.Unknown};rt.push(l),Z(t.name,()=>{let t=L.providers.get(e);(t===s||t===void 0)&&(L.providers.delete(e),L.providerOptions.delete(e));let n=r(st),i=n.indexOf(e);i!==-1&&(n.splice(i,1),st.set(n));let a=rt.indexOf(l);a!==-1&&rt.splice(a,1)})},addTTSPreprocessor:async e=>{ve(e),Z(t.name,()=>ge(e))},addTTSPostprocessor:async e=>{de(e),Z(t.name,()=>pe(e))},addRisuScriptHandler:(e,n)=>{i.addRisuScriptHandler(e,n),Z(t.name,()=>i.removeRisuScriptHandler(e,n))},removeRisuScriptHandler:i.removeRisuScriptHandler,addRisuReplacer:async(e,n)=>{await o(`replacer`,`periodically`)&&(i.addRisuReplacer(e,n),Z(t.name,()=>i.removeRisuReplacer(e,n)))},removeRisuReplacer:i.removeRisuReplacer,addRisuChatListener:async(e,n)=>{await o(`replacer`,`periodically`)&&(i.addRisuChatListener(e,n),Z(t.name,()=>i.removeRisuChatListener(e,n)))},removeRisuChatListener:i.removeRisuChatListener,setDatabaseLite:e=>{if(e&&Object.hasOwn(e,`plugins`)){let t={...e};return delete t.plugins,i.setDatabaseLite(t)}return i.setDatabaseLite(e)},setDatabase:i.setDatabase,loadPlugins:i.loadPlugins,readImage:i.readImage,readInlay:async e=>await o(`inlay`,`periodically`)?await ke(e):null,createInlay:async(e,t)=>{if(!await o(`inlay`,`periodically`))return null;let n=typeof e==`object`&&!!e&&!(e instanceof Uint8Array)&&!(e instanceof ArrayBuffer)&&!ArrayBuffer.isView(e)&&!(typeof Blob<`u`&&e instanceof Blob)&&`data`in e,r=n?e.data:e,i=(n?e.name:void 0)??t?.name,a=(n?e.ext:void 0)??t?.ext,s,c;if(r instanceof Uint8Array)s=r;else if(r instanceof ArrayBuffer)s=new Uint8Array(r);else if(ArrayBuffer.isView(r))s=new Uint8Array(r.buffer,r.byteOffset,r.byteLength);else if(typeof Blob<`u`&&r instanceof Blob)s=new Uint8Array(await r.arrayBuffer()),r.type&&r.type.includes(`/`)&&(c=r.type.split(`/`)[1]?.split(`;`)[0]?.toLowerCase());else if(typeof r==`string`){let e=/^data:([^;,]+);base64,(.*)$/i.exec(r),t=e?e[2]:r;e?.[1]?.includes(`/`)&&(c=e[1].split(`/`)[1]?.toLowerCase());let n=atob(t);s=new Uint8Array(n.length);for(let e=0;e<n.length;e++)s[e]=n.charCodeAt(e)}else throw Error(`createInlay: unsupported data type`);c===`jpeg`&&(c=`jpg`);let l=(a?.replace(/^\./,``)||c||`png`).toLowerCase(),u=i&&i.includes(`.`)?i:`${i||`inlay`}.${l}`;return await Ae({name:u,data:s})},saveAsset:i.saveAsset,getDatabase:async(e=`all`)=>{if(!await o(`db`,`periodically`))return null;let r=A.db,i={};for(let t of $)(e===`all`||e.includes(t))&&(i[t]=n(r[t]));return await qi(i),await lr(i),`pluginCustomStorage`in i&&($i(t)?i[Xi]=await Si():Da.has(t.name)||(Da.add(t.name),console.warn(`[RisuAI Plugin: ${t.name}] getDatabase() returns an empty pluginCustomStorage on PocketRisu. Read other plugins' values with pluginStorage.getItem(key), or allow full storage access for this plugin in Settings > Plugins. See docs/en/plugin-storage.md.`))),i},installPlugin:Ja,changeColorScheme:e=>{ot(e)},setColorScheme:e=>{for(let t of[`bgcolor`,`darkbg`,`borderc`,`selected`,`draculared`,`textcolor`,`textcolor2`,`darkBorderc`,`darkbutton`,`type`])if(typeof e[t]!=`string`)throw Error(`Invalid color scheme: missing or invalid '${t}'`);if(e.type!==`light`&&e.type!==`dark`)throw Error(`Invalid color scheme type: must be "light" or "dark"`);let t=A.db;t.colorSchemeName=`custom`,t.colorScheme=e,ct()},getColorScheme:()=>{let e=A.db;return{name:e.colorSchemeName,scheme:n(e.colorScheme)}},changeTextTheme:e=>{if(![`standard`,`highcontrast`].includes(e))throw Error(`Invalid text theme: ${e}`);let t=A.db;t.textTheme=e,at()},setCustomTextTheme:e=>{for(let t of[`FontColorStandard`,`FontColorBold`,`FontColorItalic`,`FontColorItalicBold`,`FontColorQuote1`,`FontColorQuote2`])if(typeof e[t]!=`string`)throw Error(`Invalid text theme: missing or invalid '${t}'`);let t=A.db;t.textTheme=`custom`,t.customTextTheme=e,at()},getTextTheme:()=>{let e=A.db;return{name:e.textTheme,customTheme:n(e.customTextTheme)}},getArg:i.getArg,setArg:i.setArg,getArgument:async e=>{let n=N();for(let r of n.plugins)if(r.name===t.name)return r.realArg[e]},setArgument:async(e,n)=>{let r=N();for(let i of r.plugins)i.name===t.name&&(i.realArg[e]=n)},getCharacterFromIndex:async e=>{let t=A.db,r=Object.keys(t.characters)[e];return r?await cr(await Hi(n(t.characters[r]))):null},setCharacterToIndex:(e,t)=>{let n=A.db,r=Object.keys(n.characters)[e];r&&_r(Number(r),Gi(t,n.characters[r]))},getChatFromIndex:async(e,t)=>{let r=A.db,i=Object.keys(r.characters)[e];if(i){let e=r.characters[i].chats?.[t];if(e)return e._placeholder?e.id?await ur(r.characters[i].chaId,t,n(e)):null:n(e)}return null},parseRisuChat:async(e,t)=>{let n=A.db.characters[j()];if(!n)throw Error(`No character selected`);let r=n.chats?.[Re(n)];if(!r)throw Error(`No active chat found`);let i=t?.messageIndex??-1;if(!Number.isInteger(i)||i<-1||i>=r.message.length)throw Error(`Invalid messageIndex: ${i}`);let a=t?.role,o={...a?{chatRole:a}:{},...t?.cbsConditions??{}},s=Ee(e??``,{chara:n,chatID:i,role:a,runVar:t?.runVar,rmVar:t?.rmVar,tokenizeAccurate:t?.tokenizeAccurate,cbsConditions:o});return t?.processRegex?(await Te(n,s,`editprocess`,i,o)).data:s},setChatToIndex:async(e,t,n)=>{let r=A.db,i=Object.keys(r.characters)[e];i&&await wr(Number(i),t,n)},getCurrentCharacterIndex:()=>j(),getCurrentChatIndex:()=>{let e=A.db,t=j(),n=Re(e.characters?.[t]);return typeof n==`number`?n:-1},getDeactivatedCharacterIds:async()=>await o(`db`,`periodically`)?(A.db.nodeOnlyArchivedCharacters??[]).filter(e=>e?.chaId&&!e.trashedAt).map(e=>e.chaId):null,getCurrentLorebookEntries:()=>{let e=j(),t=A.db.characters[e];if(!t)return[];let r=Re(t),i=t.globalLore??[],a=t.chats?.[r]?.localLore??[],o=Be(e,()=>be(),r);return n(i.concat(a).concat(o))},getCharacter:s,setCharacter:c,showContainer:(n=`fullscreen`)=>{let r=nn(e);switch(e.style.display=`block`,n){case`fullscreen`:e.parentElement!==document.body&&document.body.appendChild(e),e.style.position=`fixed`,e.style.top=`0`,e.style.left=`0`,e.style.width=`100%`,e.style.height=`100%`,e.style.border=`none`,rn(e,r),ln(e,()=>ja.schedule(t.name)),ja.cancel(t.name),xa(),ya(e);break;default:return}},hideContainer:()=>{sn(e)},getRootDocument:async()=>await o(`mainDom`)?new ia(document,t.name):null,registerSetting:(e,n,r=``,i=`none`,a)=>{if(i!==`html`&&i!==`img`&&i!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof e!=`string`||e.trim()===``)throw Error(`name must be a non-empty string`);let o=a||M(),s={id:o,name:e,icon:r,iconType:i,callback:()=>{try{let e=n();e&&typeof e.then==`function`&&Promise.resolve(e).catch(e=>{console.error(`[RisuAI Plugin: ${t.name}] Setting menu callback failed:`,e)})}catch(e){console.error(`[RisuAI Plugin: ${t.name}] Setting menu callback threw:`,e)}},pluginName:t.name},c=ne.findIndex(e=>e.id===o);return c===-1?ne.push(s):ne[c]=s,p.has(o)||(p.add(o),Z(t.name,la(o,ne))),{id:o}},registerBodyIntercepter:async e=>{if(await o(`replacer`)===!1)return null;let n=M();return se.push({id:n,callback:e}),Z(t.name,()=>{let e=se.findIndex(e=>e.id===n);e!==-1&&se.splice(e,1)}),{id:n}},unregisterBodyIntercepter:e=>{let t=se.findIndex(t=>t.id===e);t!==-1&&se.splice(t,1)},registerButton:(e,n)=>{let{name:r,icon:i,iconType:a,location:o,id:s}=e;if(o||=`action`,a!==`html`&&a!==`img`&&a!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof r!=`string`||r.trim()===``)throw Error(`name must be a non-empty string`);if(typeof i!=`string`)throw Error(`icon must be a string`);let c=s||M(),l={name:r,icon:i,iconType:a,callback:()=>{try{let e=n();e&&typeof e.then==`function`&&Promise.resolve(e).catch(e=>{console.error(`[RisuAI Plugin: ${t.name}] Button callback failed:`,e)})}catch(e){console.error(`[RisuAI Plugin: ${t.name}] Button callback threw:`,e)}},id:c,pluginName:t.name},u=[D,ee,re];for(let e of u){let n=e.findIndex(e=>e.id===c);if(n!==-1)return e[n]=l,m.has(c)||(m.add(c),Z(t.name,la(c,e))),{id:c}}switch(o){case`action`:D.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,la(l.id,D)));break;case`hamburger`:ee.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,la(l.id,ee)));break;case`chat`:re.push(l),m.has(l.id)||(m.add(l.id),Z(t.name,la(l.id,re)));break;default:throw Error(`Invalid location for button`)}return{id:c}},setChatPanel:(e,n={})=>{let r=n.id||`${t.name}:default`;if(e===null||e===``)return ua(r),{id:r};if(typeof e!=`string`)throw Error(`content must be a string or null`);let i={id:r,pluginName:t.name,html:fe.sanitize(e),className:typeof n.className==`string`?fe.sanitize(n.className,{ALLOWED_TAGS:[],ALLOWED_ATTR:[]}):void 0},a=O.findIndex(e=>e.id===r);return a===-1?O.push(i):O[a]=i,f||(f=!0,Z(t.name,()=>da(t.name))),{id:r}},registerMCP:ue,unregisterMCP:_e,unregisterUIPart:e=>{let t=t=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)};t(ne),t(D),t(ee),t(re),ua(e)},log:e=>{},createMutationObserver(e){let n=new sa(e,t.name);return Z(t.name,()=>{n.disconnect()}),n},onUnload:e=>{Z(t.name,e)},getFetchLogs:async()=>await o(`fetchLogs`)?(await yt()).map(e=>({url:Mr(e.url),body:e.requestBody??``,status:e.status,response:e.responseBody,timestamp:e.timestamp})):null,alert:e=>Ye(e),alertConfirm:e=>qe(e),alertError:e=>P(e),getRuntimeInfo:()=>({apiVersion:`3.0`,platform:`web`,saveMethod:F.isAccount?`account`:`local`}),getLocalPluginStorage:()=>new Lt(t.name),checkCharOrder:bt,requestPluginPermission:e=>o(e===`createInlay`?`inlay`:e),_getOldKeys:()=>Object.keys(i),_getPropertiesForInitialization:()=>{let e={apiVersion:`3.0`,apiVersionCompatibleWith:[`3.0`]};return e.list=Object.keys(e),e},_getPluginStorage:async e=>await ai(e)??null,_setPluginStorage:async(e,n)=>{try{await li(e,n)}catch(n){return console.error(`[RisuAI Plugin: ${t.name}] pluginStorage.setItem("${e}") failed`,n),!1}Mt(`save`,e,t.name)},_removePluginStorage:async e=>{await ui(e),jt(`save`,e)},_clearPluginStorage:async()=>{await di(),Nt(`save`)},_keyPluginStorage:pi,_keysPluginStorage:fi,_lengthPluginStorage:mi,_getSafeLocalStorage:i.safeLocalStorage.getItem,_setSafeLocalStorage:(e,n)=>{i.safeLocalStorage.setItem(e,n),Mt(`local`,e,t.name)},_removeSafeLocalStorage:e=>{i.safeLocalStorage.removeItem(e),jt(`local`,e)},_clearSafeLocalStorage:()=>{i.safeLocalStorage.clear(),Nt(`local`)},_keySafeLocalStorage:e=>i.safeLocalStorage.key(e),_keysSafeLocalStorage:i.safeLocalStorage.keys,_lengthSafeLocalStorage:()=>i.safeLocalStorage.length,searchTranslationCache:async e=>Se(e),getTranslationCache:async e=>Ce(e),_getAliases:()=>({pluginStorage:{getItem:`_getPluginStorage`,setItem:`_setPluginStorage`,removeItem:`_removePluginStorage`,clear:`_clearPluginStorage`,key:`_keyPluginStorage`,keys:`_keysPluginStorage`,length:`_lengthPluginStorage`},safeLocalStorage:{getItem:`_getSafeLocalStorage`,setItem:`_setSafeLocalStorage`,removeItem:`_removeSafeLocalStorage`,clear:`_clearSafeLocalStorage`,key:`_keySafeLocalStorage`,keys:`_keysSafeLocalStorage`,length:`_lengthSafeLocalStorage`}}),runLLMModel:async e=>me({formated:e.messages,bias:{},staticModel:e.staticModel,blockPlugins:!e.allowPlugins},e.mode),sendChat:async e=>{if(!await o(`sendChat`))return!1;if(typeof e!=`string`)throw Error(`Message must be a string`);let t=r(k),n=A.db.characters[t];if(!n)throw Error(`No character selected`);let i=n.chats[n.chatPage];if(!i)throw Error(`No active chat found`);let a=Pe(i.id);if(Le(a))throw Error(`A chat is already in progress`);let s=Bt(i,`model`);if(s&&lt(s).id.startsWith(`pluginmodel:::`))throw Error(`Sending chat with plugin-based model is currently blocked`);e&&i.message.push({role:`user`,data:e,time:Date.now()});let c=new AbortController;Me(a,c);try{await ce(-1,{signal:c.signal,target:{chaId:n.chaId,chatId:i.id},targetIndex:{charIndex:t,chatIndex:n.chatPage},toggles:xe()})}finally{Ne(a,{controller:c})}return!0},addPluginChannelListener:(e,n)=>{na.set(t.name+e,n),Z(t.name,()=>{na.delete(t.name+e)})},postPluginChannelMessage:(e,n,r)=>{let i=t.name,a=A.db.plugins.find(t=>t.name===e);if(!a){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to non-existent plugin '${e}' on channel '${n}'.`);return}if(!a.allowedIPC?.includes(i)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but receiver plugin does not allow IPC communication from this plugin. declare //@allowed-ipc ${i} in the reciver plugin script to allow IPC communication.`);return}if(!t.allowedIPC?.includes(a.name)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but the sender plugin does not allow IPC communication to this plugin. declare //@allowed-ipc ${a.name} in the sender plugin script to allow IPC communication.`);return}let o=na.get(e+n);o&&o(r,{sender:i,channel:n})},saveSecretHeader:async(e,n)=>{console.warn(`[RisuAI Plugin: ${t.name}] saveServerSecret is not implemented yet. This API is intended for securely storing sensitive information like API keys with write-only access for plugins. Please avoid using this API until it is implemented.`)},downloadFile:async(e,t,n)=>{let r=((typeof e==`string`?e.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);if(t instanceof Blob)await I(r,t);else if(typeof t==`string`)await I(r,new Blob([t],{type:n||`text/plain;charset=utf-8`}));else if(t instanceof ArrayBuffer)await I(r,new Blob([t],{type:n||`application/octet-stream`}));else if(ArrayBuffer.isView(t)){let e=new Uint8Array(new Uint8Array(t.buffer,t.byteOffset,t.byteLength));await I(r,new Blob([e],{type:n||`application/octet-stream`}))}else throw Error(`Invalid data for downloadFile`);return!0}}},Q=[],Da=new Set,Oa=0;async function ka(e){let t=++Oa;if(await Promise.all([...Q].map(async e=>{await fa(e.name)})),t!==Oa)return;for(let e of X)e.eventTarget.removeEventListener(e.type,e.listener,e.options);X.length=0;let n=ht(),r=performance.now(),i=0;for(let a of e){let e=(a.script?.length??0)*2;if(!n&&i&&(i+e>2097152||performance.now()-r>=8)&&(await zt(),r=performance.now(),i=0),t!==Oa)return;i+=e;try{await Ma(a)}catch(e){console.error(`[plugin] failed to start`,a.name,e)}}}async function Aa(e){await fa(e.name),await Ma(e)}var ja=Oi({live:()=>[...r(Fe).values()].some(e=>e.kind===`live`),busy:e=>Q.find(t=>t.name===e)?.host?.busy()??!1,restart:async e=>{let t=A.db.plugins?.find(t=>t.name===e);t&&t.enabled!==!1&&Q.some(t=>t.name===e)&&(console.warn(`[RisuAI Plugin: ${e}] Restarting after the back key hid its screen.`),await Aa(t))}});async function Ma(e){if(Q.find(t=>t.name===e.name))return;let t=document.createElement(`iframe`);t.style.display=`none`,document.body.appendChild(t);let n=new bn(Ea(t,e));Q.push({name:e.name,host:n});try{n.run(t,e.script),ht()&&(await new Promise(e=>{let n=()=>{clearTimeout(r),t.removeEventListener(`load`,n),e()},r=setTimeout(n,1500);t.addEventListener(`load`,n)}),await new Promise(e=>setTimeout(e,16)))}catch(e){n.terminate();let t=Q.findIndex(e=>e.host===n);throw t>=0&&Q.splice(t,1),e}}globalThis.__debugV3Plugin=(e,t=``)=>{if(e instanceof Function&&(e=`(${e.toString()})()`),t===``)return Q[0].host.executeInIframe(e);let n=Q.find(e=>e.name===t);if(!n)throw Error(`Plugin ${t} not found.`);return n.host.executeInIframe(e)},i();async function Na(e){let{transform:t}=await a(async()=>{let{transform:e}=await import(`./esm-ChfxKITG.js`);return{transform:e}},__vite__mapDeps([19,5]));return t(e,{transforms:[`typescript`]}).code}var Pa=e=>e?.logCategory?e:{...e,logCategory:`other`,logSource:`plugin`},Fa=(e,t)=>{let n=e.split(`.`).map(Number),r=t.split(`.`).map(Number),i=Math.max(n.length,r.length);for(let e=0;e<i;e++){let t=n[e]||0,i=r[e]||0;if(t>i)return 1;if(t<i)return-1}return 0},Ia=new Map,La=async e=>{try{if(!e.updateURL)return;if(Ia.has(e.name)){let t=Ia.get(e.name);if(Fa(t.version,e.versionOfPlugin||`0.0.0`)===1)return t}let t=await fetch(e.updateURL,{method:`GET`,headers:{Range:`bytes=0-512`}});if(t.status>=200&&t.status<300){let n=(await t.text()).match(/\/\/@version\s+([^\s]+)/);if(n&&n[1]){let t=n[1].trim();if(Fa(t,e.versionOfPlugin||`0.0.0`)===1)return Ia.set(e.name,{version:t,updateURL:e.updateURL}),{version:t,updateURL:e.updateURL}}}}catch(e){console.warn(`Failed to check plugin update:`,e)}};async function Ra(e){try{if(!e.updateURL)return!1;let t=await fetch(e.updateURL);if(t.status>=200&&t.status<300)return await Ba(await t.text(),{isUpdate:!0,originalPluginName:e.name}),!0;P(`Plugin update failed (${e.name}): HTTP ${t.status} ${t.statusText||``}`.trim())}catch(t){console.error(`Failed to update plugin:`,t);let n=t instanceof Error?t.message:String(t);P(`Plugin update failed (${e.name}): ${n}`)}return!1}function za(e,t){return Array.isArray(e)&&Array.isArray(t)?e.length===t.length&&e.every((e,n)=>e===t[n]):e===t}async function Ba(e=null,t={}){try{let n=``,r=N(),i=t.isUpdate||!1,a=t.originalPluginName||``,o=t.isTypescript||!1;if(e)n=e;else{let e=await Qe([`js`,`ts`]);if(!e||e.length===0)return;await Va(e);return}let s=n.replace(/\r\n?/g,`
`).split(`
`),c=``;for(let e of s)if(e.startsWith(`//@name`)){c=e.slice(7).trim();break}let l=e=>{t.isHotReload?console.error(`Hot-reload plugin "${c}" error: ${e}`):P(e)},u,d={},f={},p={},m=[],h=``,g=``,_=`2.0`,y=[],b=[];for(let e of s){if(e.startsWith(`//@name`)){let t=e.slice(7).trim();if(t===``){l(`plugin name must be longer than 0, did you put it correctly?`);return}c=t}if(e.startsWith(`//@api`)){let t=e.slice(6).trim().split(/\s+/).filter(Boolean);y.push(...t);let n=[`2.0`,`2.1`,`3.0`];for(let e of t)if(n.includes(e)){_=e;break}else console.warn(`Plugin API version "${e}" is not supported.`)}if(e.startsWith(`//@display-name`)){let t=e.slice(16).trim();if(t===``){l(`plugin display name must be longer than 0, did you put it correctly?`);return}u=t}if(e.startsWith(`//@link`)){let t=(e.split(/\s+/)[1]??``).trim();if(!t||t===``){l(`plugin link is empty, did you put it correctly?`);return}if(!t.startsWith(`https`)){l(`plugin link must start with https, did you check it?`);return}let n=e.split(` `).slice(2).join(` `).trim();n===``?m.push({link:t,hoverText:void 0}):m.push({link:t,hoverText:n||void 0})}if(e.startsWith(`//@risu-arg`)||e.startsWith(`//@arg`)){let t=e.trim().split(` `);if(t.length<3){l(`plugin argument is incorrect, did you put space in argument name?`);return}let n=t[1];if(t[2]!==`int`&&t[2]!==`string`){l(`plugin argument type is "${t[2]}", which is an unknown type.`);return}if(t[2]===`int`?(d[n]=`int`,f[n]=0):t[2]===`string`&&(d[n]=`string`,f[n]=``),t.length>3){let e={},r=t.slice(3).join(` `).replace(/{{(.+?)(::?(.+?))?}}/g,(t,n,r,i)=>(e[n]=i||`1`,``)).trim();r&&(e.description=r),p[n]=e}}if(e.startsWith(`//@update-url`)){h=e.split(` `)[1];try{if(new URL(h).protocol!==`https:`){l(`plugin update URL must start with https, did you put it correctly?`);return}}catch{l(`plugin update URL is not a valid URL, did you put it correctly?`);return}}if(e.startsWith(`//@version`)){g=e.split(` `).slice(1).join(` `).trim();let t=n.indexOf(`//@version`);if(new TextEncoder().encode(n.slice(0,t)+e).length>500){l(`plugin version declaration must be within the first 512 Bytes of the file for proper parsing. move //@version line to the top of the file.`);return}}if(e.startsWith(`//@allowed-ipc`)){let t=e.trim().split(` `);if(t.length<2){l(`plugin allowed IPC declaration is incorrect, did you put space after //@allowed-ipc?`);return}let n=t.slice(1);b.push(...n)}}if(c.length===0){l(`plugin name not found, did you put it correctly?`);return}if(h&&g.length===0){l(`plugin version not found, did you put it correctly? It is required when update URL is provided.`);return}if(g&&Fa(g,`0.0.1`)===-1){l(`plugin version must be at least 0.0.1`);return}if(o)try{n=await Na(n)}catch(e){l(`Failed to transpile TypeScript code: `+(e instanceof Error?e.message:String(e)));return}if(y.length>0&&!y.some(e=>[`2.0`,`2.1`,`3.0`].includes(e))){l(`Unsupported plugin API version (${y.join(`, `)}). Supported versions: 3.0, 2.1, 2.0.`);return}let x=`2.1`;if(_===`2.1`){if(!A.db.allowV21Plugin){l(`This plugin requires API version 2.1. Enable "Allow API 2.1 plugins" in Plugin settings, or update the plugin to API 3.0.`);return}let e=await Gt(n);if(!e.isSafe){for(oe.errors=e.errors,oe.open=!0;oe.open;)await tt(100);if(oe.errors.length>0)return}x=`2.1`}else if(_===`2.0`){if(!A.db.allowV2Plugin){l(`This plugin has no //@api header or specifies API version 2.0. Enable "Allow API 2.0 plugins" in Plugin settings, or update the plugin to API 3.0.`);return}x=2}else _===`3.0`&&(x=`3.0`);if(x!==`3.0`&&t.isHotReload){l(`Only API version 3.0 plugins can be hot-reloaded.`);return}let S={name:c,script:n,realArg:f,arguments:d,displayName:u,version:x,customLink:m,argMeta:p,versionOfPlugin:g,updateURL:h,allowedIPC:b,enabled:!0};r.plugins??=[];let C=r.plugins.findIndex(e=>e.name===S.name),w=C===-1?void 0:r.plugins[C];if(a&&a!==S.name){l(`When updating plugin "${a}", the plugin name cannot be changed to "${S.name}". Please keep the original name to update.`);return}if(!i&&C!==-1&&!await qe(v.duplicatePluginFoundUpdateIt))return`skipped`;if(C!==-1){S.folderId=w.folderId,S.nodeOnlyFullStorageAccess=w.nodeOnlyFullStorageAccess;for(let e of Object.keys(d))za(w.arguments?.[e],d[e])&&w.realArg&&e in w.realArg&&(f[e]=w.realArg[e]);i&&(S.enabled=w.enabled??!0),r.plugins[C]=S}else(!i||t.isHotReload)&&r.plugins.push(S);return t.isHotReload&&!ie.includes(S.name)&&ie.push(S.name),We(r),dt(),i&&w?.version===`3.0`&&x===`3.0`?await Aa(S):Ga(),!0}catch(e){console.error(e);let t=e instanceof Error?e.message:String(e);P(t?`${v.errors.noData}\n${t}`:v.errors.noData)}}async function Va(e){return le(e,async e=>{let t=await Ba(Buffer.from(e.data).toString(`utf-8`).replace(/^﻿/gm,``),{isTypescript:e.name.endsWith(`.ts`)});return t===`skipped`?`skipped`:t===!0})}var Ha=!1,Ua=null;function Wa(){for(let e of r(Fe).values())if(e.kind===`live`)return!0;return!1}async function Ga(){if(Wa())return Ua||=(Ke(v.errors.pluginReloadAfterGeneration),new Promise(e=>{let t=null;t=Fe.subscribe(te(`plugin-reload-after-generation`,()=>{Wa()||(queueMicrotask(()=>t?.()),Ua=null,Ga().finally(e))}))})),Ua;let e=N(),t=e.plugins.filter(t=>t.enabled&&(t.version===`3.0`||t.version===`2.1`||t.version===2&&e.allowV2Plugin)).map(e=>safeStructuredClone(e)),n=t.filter(e=>e.version===2||e.version===`2.1`),r=t.filter(e=>e.version===`3.0`),i=!0;try{await J(),n.length>0&&await xi()}catch(e){i=!1,console.error(`[pluginStorage] init failed`,e)}i||n.length===0?(Ha=!1,await qa(n)):(Ha||(Ha=!0,P(v.pluginStorageV2PreloadFailed)),await qa([])),await ka(r)}var $=[`characters`,`modules`,`enabledModules`,`moduleIntergration`,`pluginV2`,`personas`,`plugins`,`pluginCustomStorage`,`temperature`,`maxContext`,`maxResponse`,`frequencyPenalty`,`PresensePenalty`,`theme`,`textTheme`,`lineHeight`,`seperateModelsForAxModels`,`seperateModels`,`customCSS`,`guiHTML`,`colorSchemeName`,`selectedPersona`,`characterOrder`],Ka=()=>({risuFetch:(e,t)=>gt(e,Pa(t)),nativeFetch:(e,t)=>pt(e,Pa(t)),getArg:e=>{let t=N(),[n,r]=e.split(`::`);for(let e of t.plugins)if(e.name===n)return e.realArg[r]},getChar:()=>Ui(Ge(j(),{snapshot:!0})),setChar:e=>{let t=N(),n=Ve(e?.chaId),r=t.characters[n],i=Gi(e,r),a=hr(i,r);t.characters[n]=i,We(t),gr(t.characters[n]?.chaId??r?.chaId,a)},addProvider:(e,t,n)=>{let i=r(st);i.push(e),L.providers.set(e,t),L.providerOptions.set(e,n??{}),st.set(i)},addRisuScriptHandler:(e,t)=>{if(L[`edit`+e])L[`edit`+e].add(t);else throw`script handler named ${e} not found`},removeRisuScriptHandler:(e,t)=>{if(L[`edit`+e])L[`edit`+e].delete(t);else throw`script handler named ${e} not found`},addRisuReplacer:(e,t)=>{if(L[`replacer`+e])L[`replacer`+e].add(t);else throw`replacer handler named ${e} not found`},removeRisuReplacer:(e,t)=>{if(L[`replacer`+e])L[`replacer`+e].delete(t);else throw`replacer handler named ${e} not found`},addRisuChatListener:(e,t)=>{if(e===`output`)L.chatOutput.add(t);else throw`chat listener mode ${e} not found`},removeRisuChatListener:(e,t)=>{if(e===`output`)L.chatOutput.delete(t);else throw`chat listener mode ${e} not found`},onUnload:e=>{L.unload.add(e)},setArg:(e,t)=>{let n=N(),[r,i]=e.split(`::`);for(let e of n.plugins)e.name===r&&(e.realArg[i]=t)},safeGlobalThis:{},getSafeGlobalThis:()=>{if(Object.keys(globalThis.__pluginApis__.safeGlobalThis).length>0)return globalThis.__pluginApis__.safeGlobalThis;let e=Object.keys(globalThis),t={},n=[`console`,`TextEncoder`,`TextDecoder`,`URL`,`URLSearchParams`,`Blob`,`File`];for(let r of e)n.includes(r)&&(t[r]=globalThis[r]);return t.showDirectoryPicker=window.showDirectoryPicker,t.showSaveFilePicker=async e=>{let t=e?.suggestedName&&e.suggestedName.trim()||`download`,n=(e?.types?.[0]?.accept?Object.keys(e.types[0].accept)[0]:void 0)||`application/octet-stream`;return{kind:`file`,name:t,async createWritable(){let e=[],r=!1;return{async write(t){if(r)throw TypeError(`Writable stream is closed`);t&&typeof t==`object`&&`type`in t?t.type===`write`&&`data`in t&&e.push(t.data):e.push(t)},async close(){if(r)return;r=!0;let i=((typeof t==`string`?t.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);await I(i,new Blob(e,{type:n}))},async abort(){r=!0,e.length=0}}}}},t.downloadFile=(e,t,n)=>globalThis.__pluginApis__.downloadFile(e,t,n),t.DBState={db:_t(globalThis.__pluginApis__.getDatabase)},t.setInterval=(...e)=>globalThis.setInterval(...e),t.setTimeout=(...e)=>globalThis.setTimeout(...e),t.clearInterval=(...e)=>globalThis.clearInterval(...e),t.clearTimeout=(...e)=>globalThis.clearTimeout(...e),t.alert=globalThis.alert,t.confirm=globalThis.confirm,t.prompt=globalThis.prompt,t.innerWidth=window.innerWidth,t.innerHeight=window.innerHeight,t.getComputedStyle=window.getComputedStyle,t.navigator=window.navigator,t.localStorage=globalThis.__pluginApis__.safeLocalStorage,t.indexedDB=globalThis.__pluginApis__.safeIdbFactory,t.__pluginApis__=globalThis.__pluginApis__,t.Object=Object,t.Array=Array,t.String=String,t.Number=Number,t.Boolean=Boolean,t.Math=Math,t.Date=Date,t.RegExp=RegExp,t.Error=Error,t.Function=globalThis.__pluginApis__.SafeFunction,t.document=globalThis.__pluginApis__.safeDocument,t.addEventListener=(...e)=>{window.addEventListener(...e)},t.removeEventListener=(...e)=>{window.removeEventListener(...e)},t},safeLocalStorage:new Ft,safeIdbFactory:It,safeDocument:Rt,alertStore:{set:e=>{}},apiVersion:`2.1`,apiVersionCompatibleWith:[`2.0`,`2.1`],getDatabase:()=>{let e=A?.db;return e?new Proxy(e,{get(e,t){return t===`pluginCustomStorage`?Zi():typeof t==`string`&&$.includes(t)?e[t]:Ci(t.toString())??void 0},set(e,t,n){if(typeof t==`string`&&ea(t,n))return!0;if(typeof t==`string`&&$.includes(t)){let r=t===`characters`?vr(n):null;return e[t]=Yi(t,n,e),r?.(),!0}return Ti(t.toString(),n),!0},ownKeys(e){let t=Reflect.ownKeys(e).filter(e=>typeof e==`string`&&$.includes(e));return t.push(...fi()),t},deleteProperty(e,t){return!1},getPrototypeOf(e){return Reflect.getPrototypeOf(e)}}):{}},pluginStorage:{getItem:e=>Ci(e)||null,setItem:(e,t)=>{Ti(e,t)},removeItem:e=>{Ei(e)},clear:()=>{Di()},key:e=>pi(e),keys:()=>fi(),length:()=>mi()},setDatabaseLite:e=>{let t=N(),n=null;for(let r of Object.keys(e))ea(r,e[r])||($.includes(r)?(r===`characters`&&(n=vr(e[r])),t[r]=Yi(r,e[r],t)):Ti(r,e[r]));A.db=t,n?.()},setDatabase:async e=>{let t=N(),n=null;for(let r of Object.keys(e))r===`plugins`?(console.warn(`[WARN] Plugin attempted to access plugin directly. this would be blocked in future versions. Instead, use the provided APIs to manage plugins. Attempting to handle plugin installation via plugin for new plugins in the provided database object.`),await ta(e.plugins,Ja,{get:()=>t.plugins??[],set:e=>{t.plugins=e}})):ea(r,e[r])||($.includes(r)?(r===`characters`&&(n=vr(e[r])),t[r]=Yi(r,e[r],t)):Ti(r,e[r]));it(t),n?.()},SafeFunction:new Proxy(Function,{construct(e,t){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}},apply(e,t,n){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}}}),loadPlugins:Ga,readImage:e=>{if(e.startsWith(`assets/`)&&(e=e.slice(7)),e.includes(`/`)||e.includes(`\\`))throw Error(`readImage path cannot contain '/' or '\\' for security reasons, except assets/ prefix.`);return $e(`assets/`+e)},saveAsset:e=>et(e),downloadFile:async(e,t,n)=>{let r=((typeof e==`string`?e.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);if(t instanceof Blob)await I(r,t);else if(typeof t==`string`)await I(r,new Blob([t],{type:n||`text/plain;charset=utf-8`}));else if(t instanceof ArrayBuffer)await I(r,new Blob([t],{type:n||`application/octet-stream`}));else if(ArrayBuffer.isView(t)){let e=new Uint8Array(new Uint8Array(t.buffer,t.byteOffset,t.byteLength));await I(r,new Blob([e],{type:n||`application/octet-stream`}))}else throw Error(`Invalid data for downloadFile`);return!0}});async function qa(e){if(L.loaded){for(let e of L.unload)await e();L.providers.clear(),L.editdisplay.clear(),L.editoutput.clear(),L.editprocess.clear(),L.editinput.clear(),L.chatOutput.clear()}L.loaded=!0,globalThis.__pluginApis__=Ka();for(let t of e){ht()&&await new Promise(e=>setTimeout(e,16));let e=``,n=t.version||2,r=e=>(window.trustedTypes??{createPolicy:(e,t)=>t}).createPolicy(`plugin-policy`,{createScript:t=>`(async () => {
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
                    })();`}).createScript(e);if(n===`2.1`){e=(await Gt(t.script)).modifiedCode;try{Function(r(e))()}catch(e){console.error(e)}}else if(e=t.script,A.db.allowV2Plugin){try{Function(r(e))()}catch(e){console.error(e)}console.warn(`Plugin 2.0 support is deprecated and disabled by default. Please update plugin "${t.name}" to API version 3.0`)}else console.warn(`Plugin 2.0 is disabled by default. Enable deprecated V2.0 plugin support in advanced settings to run plugin "${t.name}", and please update it to API version 3.0`)}}async function Ja(e){let t=[];for(let n of e)if(A.db.plugins.find(e=>e.name===n.name&&e.script===n.script))console.warn(`Plugin "${n.name}" already exists, skipping installation via plugin.`);else{if(n.version!==`3.0`){console.warn(`Plugin "${n.name}" has version "${n.version}", which is not supported for installation via plugin. Only API version 3.0 plugins can be installed via plugin. Skipping installation of this plugin.`);continue}let e=A.db.plugins.some(e=>e.name===n.name)?v.confirmReplacePluginViaPlugin:v.confirmInstallPluginViaPlugin;await qe(e.replace(`{plugin}`,n.name))&&t.push(n)}return t}export{gi as _,Ba as a,qn as b,qa as c,Ca as d,ai as f,li as g,ui as h,Ja as i,Ra as l,ri as m,La as n,Va as o,fi as p,Ka as r,Ga as s,$ as t,Sa as u,Si as v,pn as x,hi as y};