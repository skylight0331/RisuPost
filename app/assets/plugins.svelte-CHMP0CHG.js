const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/PluginPermissionDialog-C6x9NTUk.js","assets/effects-KACuRwFt.js","assets/disclose-version-xihTtKlq.js","assets/client-DM4THYss.js","assets/lang-DRqSZbkc.js","assets/rolldown-runtime-sJBDdmOt.js","assets/stores.svelte-Cn2zqOdI.js","assets/index-client-CBVpqso_.js","assets/renderGuard-BRtnRp--.js","assets/preload-helper-Bk5ph38B.js","assets/ShButton-fS4Hk-Rp.js","assets/dialog-content-CYLfj8hG.js","assets/RenderBoundary-tu5DFaIf.js","assets/x-BRrbSaMQ.js","assets/Icon-DdQbHL6H.js","assets/CheckInput-CrQOFzYa.js","assets/pluginPermissionCache-Cuw-cYid.js","assets/GuardedRoot-CJj_wde0.js","assets/GuardedRoot-CrmY14s-.js","assets/esm-ChfxKITG.js"])))=>i.map(i=>d[i]);
import{a as e,t}from"./rolldown-runtime-sJBDdmOt.js";import{Et as n,st as r,tn as i}from"./effects-KACuRwFt.js";import"./index-client-CBVpqso_.js";import{n as a,t as o}from"./preload-helper-Bk5ph38B.js";import{K as s,W as c}from"./client-DM4THYss.js";import{C as l,E as u,T as d,_ as f,b as p,c as m,d as h,f as g,g as _,h as v,i as y,l as b,m as x,p as S,u as C,v as w,w as T,x as E,y as ee}from"./lang-DRqSZbkc.js";import{F as D,G as O,I as te,Kt as ne,L as re,P as ie,Q as ae,R as oe,Tt as k,bt as se,l as A,z as ce}from"./stores.svelte-Cn2zqOdI.js";import{$ as le,Er as ue,Jt as de,Kt as fe,N as pe,Tr as me,Yr as he,Yt as ge,ar as _e,dn as ve,et as ye,ir as be,o as xe,or as Se,pr as Ce,qt as we,r as Te,rr as Ee,w as De,wr as Oe,y as ke}from"./translator-L1exBtI-.js";import{n as Ae,r as je}from"./pluginPermissionCache-Cuw-cYid.js";import{i as Me,l as Ne}from"./inlays-37UuMCyg.js";import{A as Pe,D as Fe,t as j}from"./forageStorage-DYDFWRYS.js";import{C as Ie,N as Le,f as Re,s as ze,v as Be,w as Ve,x as He}from"./generationState-BJUs4F2h.js";import{C as Ue,S as M,i as We,k as Ge,w as Ke}from"./generationPin-CJk6aGOG.js";import{E as qe,_ as Je,b as N,d as Ye,i as P,t as Xe}from"./databaseAccess.svelte-Bn-FRsi4.js";import{E as Ze,a as Qe,m as $e,p as et,s as F}from"./alert-DF0GNhD4.js";import{Q as I,R as tt,nt,rt,st as it}from"./util-BHiamMp4.js";import{t as at}from"./hasher-CSjSTTez.js";import{It as ot,T as st,Ut as ct,Wt as lt,Z as ut,ct as dt,et as L,g as ft,h as pt,ht as mt,it as ht,rt as R,tt as gt,u as _t}from"./saveLoop.svelte-B85mu3-c.js";import{A as vt,E as yt,g as bt,k as xt,s as St}from"./database.svelte-IZ9zJgxG.js";import{n as Ct}from"./assetManifestCache-s94V8Ccw.js";import{c as wt,l as Tt,s as Et,u as Dt}from"./types-UOP-ANk7.js";import{c as Ot,f as kt,o as At,r as jt,u as Mt}from"./persistentKv-D97TB2Wf.js";import{i as Nt,r as Pt,t as Ft}from"./pluginStorageMeta-BCkzLXD2.js";import{a as It,i as Lt,n as Rt,r as zt,t as Bt}from"./pluginSafeClass-Bi4wCA3y.js";import{S as Vt}from"./sceneSignals-vhvrKuLB.js";import{R as Ht}from"./reasoning-kLwJHVC7.js";a();var Ut=[{nodeType:`CallExpression`,identifierName:`eval`,message:`Usage of "eval()" is forbidden.`,userAlertKey:`eval`},{nodeType:`NewExpression`,identifierName:`Function`,message:`Usage of "new Function()" is forbidden.`,userAlertKey:`eval`},{nodeType:`Identifier`,identifierName:`sessionStorage`,message:`Access to "sessionStorage" is forbidden.`,userAlertKey:`storageAccess`},{nodeType:`Identifier`,identifierName:`cookieStore`,message:`Access to "cookieStore" is forbidden.`,userAlertKey:`storageAccess`}],Wt=3,Gt=new Map,Kt=`cache/plugin-safety/`;async function qt(e){let t=[],n=`safety-${await at(new TextEncoder().encode(e))}`,r=Gt.get(n);if(r&&r.checkerVersion===Wt)return r;let i=await At(Kt,n),a=await Ot(i);if(a&&a.checkerVersion===Wt)return Gt.set(n,a),a;try{let[n,r]=await Promise.all([o(()=>import(`./acorn-CFcZn6Wb.js`),[]),o(()=>import(`./walk-BY19e3GR.js`),[])]),i=n.parse(e,{ecmaVersion:`latest`});r.ancestor(i,{CallExpression(e){e.callee?.type===`Identifier`&&Jt(e,`CallExpression`,e.callee.name,t)},NewExpression(e){e.callee?.type===`Identifier`&&Jt(e,`NewExpression`,e.callee.name,t)},Identifier(e,n,r){let i=e.name;switch(i){case`window`:case`global`:case`globalThis`:case`self`:case`top`:case`parent`:case`frames`:e.name=`safeGlobalThis`;return;case`localStorage`:e.name=`safeLocalStorage`;return;case`indexedDB`:e.name=`safeIdbFactory`;return;case`document`:e.name=`safeDocument`;return;case`Function`:e.name=`SafeFunction`;return;case`prototype`:e.name=`safePrototype`;return;case`ownerDocument`:e.name=`safeOwnerDocument`;return;case`constructor`:e.name=`safeConstructor`;return}Ut.some(e=>e.nodeType===`Identifier`&&e.identifierName===i)&&Jt(e,`Identifier`,i,t)}});let{generate:a}=await o(async()=>{let{generate:e}=await import(`./astring-BHel296B.js`);return{generate:e}},[]);e=a(i)}catch(t){return{isSafe:!1,errors:[{message:`Error during code verification: ${t.message}`,userAlertKey:`errorInVerification`}],checkerVersion:Wt,modifiedCode:e}}t.push({message:`Code passed safety checks but may still be unsafe due to limitations in static analysis.`,userAlertKey:`errorInVerification`});let s={isSafe:t.length===0,errors:t,checkerVersion:Wt,modifiedCode:e};return Gt.set(n,s),await kt(i,s),s}function Jt(e,t,n,r){let i=Ut.find(e=>e.nodeType===t&&e.identifierName===n);i&&r.push({message:i.message,userAlertKey:i.userAlertKey})}var z=new Set,Yt=`RISUPOST_BACK`,Xt=`RISUPOST_CONTAINER_HIDDEN`,Zt=2e3,Qt=new WeakMap,$t=0,en=!1;function tn(e){let t=Qt.get(e);return t||(t={lastId:null,waiting:!1,timer:null,unhandled:!1,presses:[]},Qt.set(e,t)),t}function nn(e){let t=Qt.get(e);t&&(t.timer&&clearTimeout(t.timer),t.timer=null,t.waiting=!1,t.unhandled=!1,t.lastId=null)}function rn(e){return e.isConnected&&e.style.display!==`none`&&z.has(e)}function an(e){return rn(e)}function on(e,t){z.add(e),t||ue({restoreFocus:!1}),t||nn(e)}function sn(){en||typeof window>`u`||(en=!0,window.addEventListener(`message`,e=>{let t=e.data;if(t&&t.type===`RISUPOST_BACK_RESULT`&&e.source)for(let n of z){if(n.contentWindow!==e.source)continue;let r=Qt.get(n);if(!r||r.lastId===null||r.lastId!==t.id)return;r.timer&&clearTimeout(r.timer),r.timer=null,r.waiting=!1,r.unhandled=t.handled!==!0;return}}))}function cn(){let e=null;for(let t of z)rn(t)&&(!e||e.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING)&&(e=t);return e}function ln(e){e.style.display=`none`,z.delete(e),nn(e)}var un=new WeakMap;function dn(e,t){un.set(e,t)}function fn(e){ln(e);try{e.contentWindow?.postMessage({type:Xt},`*`)}catch{}try{un.get(e)?.()}catch(e){console.warn(`[RisuPost] plugin recovery after back failed`,e)}}var pn=null;function mn(e){pn=e}function hn(e=Date.now()){if(pn){let e=pn;return pn=null,e(),!0}let t=cn();if(!t)return!1;sn();let n=tn(t);if(n.presses=n.presses.filter(t=>e-t<Zt),n.presses.push(e),n.presses.length>=3||n.unhandled&&!n.waiting)return fn(t),!0;if(n.waiting)return!0;let r=`back-${++$t}`;n.lastId=r,n.waiting=!0,n.unhandled=!1,n.timer=setTimeout(()=>{n.lastId===r&&n.waiting&&(n.waiting=!1,n.timer=null,n.unhandled=!0)},600);try{t.contentWindow?.postMessage({type:Yt,id:r},`*`)}catch{}return!0}function gn(e,t){let n=!1;try{let r=new e.CustomEvent(`risupostback`,{cancelable:!0});if(e.dispatchEvent(r),n=r.defaultPrevented,!n){let n=t.activeElement||t.body||t.documentElement,r={key:`Escape`,code:`Escape`,keyCode:27,which:27,bubbles:!0,cancelable:!0,composed:!0};n.dispatchEvent(new e.KeyboardEvent(`keydown`,r)),n.dispatchEvent(new e.KeyboardEvent(`keyup`,r))}}catch(e){console.warn(`[RisuPost] back key for plugin failed`,e)}return n}var _n=new Map,vn=n({snapshot:[],updatedAt:0}),yn=null;function bn(){yn||=setTimeout(()=>{yn=null,xn()},250)}function xn(){vn.snapshot=[..._n.values()].map(e=>({...e})).sort((e,t)=>t.errors-e.errors||t.maxExecMs-e.maxExecMs||e.name.localeCompare(t.name)),vn.updatedAt=Date.now()}function Sn(e,t=`3.0`,n=0){let r=_n.get(e);return r?(t&&(r.apiVersion=t),n>0&&(r.scriptBytes=n)):(r={name:e,apiVersion:t,status:`stopped`,scriptBytes:n,loadMs:0,apiCalls:0,callbackCalls:0,totalExecMs:0,maxExecMs:0,errors:0,lastError:null,lastErrorAt:null,loadedAt:null},_n.set(e,r)),r}function Cn(e,t,n){let r=Sn(e,t,n);return r.status=`running`,r.loadedAt=Date.now(),typeof performance<`u`?performance.now():Date.now()}function B(e,t,n){let r=Sn(e),i=typeof performance<`u`?performance.now():Date.now();r.loadMs=Math.max(0,Math.round((i-t)*10)/10),n?(r.status=`error`,r.errors+=1,r.lastError=n instanceof Error?n.message:String(n),r.lastErrorAt=Date.now()):r.status=`running`,bn()}function wn(e,t,n,r){if(!e)return;let i=Sn(e),a=Math.max(0,Number.isFinite(n)?n:0);t===`api`?i.apiCalls+=1:i.callbackCalls+=1,i.totalExecMs+=a,a>i.maxExecMs&&(i.maxExecMs=Math.round(a*10)/10),r&&(i.errors+=1,i.lastError=r instanceof Error?r.message:String(r),i.lastErrorAt=Date.now()),bn()}function Tn(e){let t=_n.get(e);t&&(t.status=`stopped`,bn())}function En(){_n.clear(),xn()}function Dn(e,t){return e.status===`error`||e.errors>0?`error`:e.loadMs>=1e3||e.maxExecMs>=500?`slow`:(t?.listeners??0)>50||(t?.liveInstances??0)>500?`warning`:`healthy`}var On=`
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

    function replaceStreamsWithPorts(obj, onAllStreamsFinished) {
        const ports = [];
        const cleanups = [];
        let activeStreams = 0;
        if (!obj || typeof obj !== 'object') return { result: obj, ports, cleanups };

        function replace(val) {
            if (!(val instanceof ReadableStream)) return val;

            const ch = new MessageChannel();
            ports.push(ch.port2);
            activeStreams++;

            const reader = val.getReader();
            let credits = 0;
            let reading = false;
            let finished = false;

            function finish() {
                if (finished) return;
                finished = true;
                ch.port1.onmessage = null;
                ch.port1.close();
                activeStreams--;
                if (activeStreams === 0 && onAllStreamsFinished) {
                    onAllStreamsFinished();
                }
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
            const handled = (${gn.toString()})(window, document);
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

            const releaseAbortControllers = () => {
                for (const id of usedAbortIds) {
                    abortControllers.delete(id);
                }
            };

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
                const { result: streamResult, ports: streamPorts, cleanups } = replaceStreamsWithPorts(response.result, releaseAbortControllers);
                response.result = streamResult;
                streamCleanups = cleanups;
                transferables = collectTransferables(response, streamPorts);
            } catch (e) {
                rollbackStreams();
                delete response.result;
                response.error = (e && e.message) || String(e || "Guest callback error");
            }
            // Keep abort controllers alive while bridged streams remain open
            if (streamCleanups.length === 0) {
                releaseAbortControllers();
            }
            try {
                send(response, transferables);
            } catch (e) {
                rollbackStreams();
                releaseAbortControllers();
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
`;function kn(e){return`
            document.querySelector('meta#csp-meta')?.remove();
            (async () => {
                ${On}

                (async () => {
                    ${e}
                })()
            })();
        `}function An(e){return JSON.stringify(e).replace(/</g,`\\u003c`).replace(/\u2028/g,`\\u2028`).replace(/\u2029/g,`\\u2029`)}function jn(e,t,n){let r=An(kn(n)),i=typeof document<`u`&&document.documentElement?.style?.colorScheme===`light`?`light`:`dark`;return`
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
    `}function Mn(){let e=Promise.reject(new me);return e.catch(()=>{}),e}var Nn=class{iframe;apiFactory;pluginName;nonce=N();csp=`connect-src 'none'; script-src 'nonce-${this.nonce}' 'wasm-unsafe-eval'; frame-src 'none'; object-src 'none'; style-src * 'unsafe-inline'; default-src 'none'; img-src * data: blob:; font-src * data: blob:; media-src * data: blob:; base-uri 'none';`;instanceRegistry=new Map;refIdCounter=0;abortControllers=new Map;messageHandlerRef=null;callbackWrapperCache=new Map;pendingCallbacks=new Map;terminated=!1;activeStreamCleanups=new Set;callsInFlight=0;constructor(e,t){this.apiFactory=e,this.pluginName=t}getRuntimeStats(){return{liveInstances:this.instanceRegistry.size,pendingCallbacks:this.pendingCallbacks.size,callsInFlight:this.callsInFlight,activeStreams:this.activeStreamCleanups.size}}busy(){return this.callsInFlight>0||this.pendingCallbacks.size>0||this.activeStreamCleanups.size>0}executeInIframe(e){return new Promise((t,n)=>{let r=`exec_`+Math.random().toString(36).substring(2),i=e=>{if(e.source!==this.iframe.contentWindow)return;let a=e.data;a.type===`EXEC_RESULT`&&a.reqId===r&&(window.removeEventListener(`message`,i),a.error?n(Error(a.error)):t(a.result))};window.addEventListener(`message`,i),this.iframe.contentWindow?.postMessage({type:`EXECUTE_CODE`,reqId:r,code:e},`*`)})}collectTransferables(e,t=[]){return!e||typeof e!=`object`||(e instanceof ArrayBuffer||e instanceof MessagePort||e instanceof ImageBitmap||e instanceof WritableStream||e instanceof TransformStream||typeof OffscreenCanvas<`u`&&e instanceof OffscreenCanvas?t.push(e):ArrayBuffer.isView(e)&&e.buffer instanceof ArrayBuffer?t.push(e.buffer):Array.isArray(e)?e.forEach(e=>this.collectTransferables(e,t)):e.constructor===Object&&Object.values(e).forEach(e=>this.collectTransferables(e,t))),t}serialize(e){if(e&&(typeof e==`object`||typeof e==`function`)&&e.__classType===`REMOTE_REQUIRED`){if(e===null)return null;if(Array.isArray(e))return e;let t=`ref_`+ ++this.refIdCounter;return this.instanceRegistry.set(t,e),{__type:`REMOTE_REF`,id:t}}return e instanceof Response?{__type:`CALLBACK_STREAMS`,__specialType:`Response`,value:e.body,init:{status:e.status,statusText:e.statusText,headers:Array.from(e.headers.entries())}}:e instanceof WritableStream||e instanceof TransformStream?{__type:`CALLBACK_STREAMS`,__specialType:`none`,value:e}:e}deserializeArgs(e,t){return e.map(e=>{if(e&&e.__type===`CALLBACK_REF`){let t=e,n=this.callbackWrapperCache.get(t.id);if(n)return n;let r=(...e)=>{if(this.terminated)return Mn();let n=`cb_req_`+Math.random().toString(36).substring(2),r=new Promise((r,i)=>{this.pendingCallbacks.set(n,{resolve:r,reject:i,startedAt:typeof performance<`u`?performance.now():Date.now()});let a=e.map(e=>{if(e instanceof AbortSignal){let t=`abort_`+Math.random().toString(36).substring(2),n={__type:`ABORT_SIGNAL_REF`,abortId:t,aborted:e.aborted};return e.aborted||e.addEventListener(`abort`,()=>{try{this.iframe.contentWindow?.postMessage({type:`ABORT_SIGNAL`,abortId:t},`*`)}catch{}},{once:!0}),n}return this.serialize(e)}),o={type:`INVOKE_CALLBACK`,id:t.id,reqId:n,args:a},s=this.collectTransferables(o);this.iframe.contentWindow?.postMessage(o,`*`,s)}),i=this.pendingCallbacks.get(n);return i&&(i.call=r),r};return this.callbackWrapperCache.set(t.id,r),r}if(e&&e.__type===`REMOTE_REF`){let t=e,n=this.instanceRegistry.get(t.id);if(n)return n;throw Error(`Instance not found or released`)}if(e&&typeof e==`object`&&e.constructor===Object){let n=null;for(let[r,i]of Object.entries(e))if(i&&i.__type===`ABORT_SIGNAL_REF`){n||={...e};let a=i,o=new AbortController;a.aborted?o.abort():this.abortControllers.set(a.abortId,o),t?.push(a.abortId),n[r]=o.signal}if(n)return n}return e})}replaceStreamsWithPorts(e,t){let n=[],r=[],i=0;if(!e||typeof e!=`object`)return{result:e,ports:n,cleanups:r};let a=e=>{if(!(e instanceof ReadableStream))return e;let a=new MessageChannel;n.push(a.port2),i++;let o=e.getReader(),s=0,c=!1,l=!1,u=()=>{l||(l=!0,a.port1.onmessage=null,a.port1.close(),this.activeStreamCleanups.delete(d),i--,i===0&&t?.())},d=()=>{o.cancel().catch(()=>{}),u()};this.activeStreamCleanups.add(d),r.push(d);let f=async()=>{if(!(c||l)){c=!0;try{for(;s>0&&!l;){s--;let{done:e,value:t}=await o.read();if(l)return;if(e){a.port1.postMessage({done:!0}),u();return}a.port1.postMessage({done:!1,value:t})}}catch(e){try{a.port1.postMessage({done:!0,error:e.message})}catch{}u()}finally{c=!1}}};return a.port1.onmessage=e=>{e.data?.cancel?(o.cancel(),u()):e.data?.pull&&(s++,f())},{__type:`STREAM_PORT`,portIndex:n.length-1}};if(e instanceof ReadableStream)return{result:a(e),ports:n,cleanups:r};if(e.constructor===Object){let t={};for(let n of Object.keys(e))t[n]=a(e[n]);return{result:t,ports:n,cleanups:r}}return{result:e,ports:n,cleanups:r}}reconstructStreamsFromPorts(e,t){if(!e||typeof e!=`object`)return e;let n=e=>{if(e?.__type!==`STREAM_PORT`||typeof e.portIndex!=`number`)return e;let n=t[e.portIndex];if(!n)throw Error(`Stream port at index ${e.portIndex} not received`);let r=this.activeStreamCleanups,i=null,a=()=>{i&&=(r.delete(i),null)};return new ReadableStream({start(e){n.onmessage=t=>{t.data.done?(t.data.error?e.error(Error(t.data.error)):e.close(),n.onmessage=null,n.close(),a()):e.enqueue(t.data.value)},i=()=>{e.error(new me),n.onmessage=null,n.close()},r.add(i)},pull(){n.postMessage({pull:!0})},cancel(){n.postMessage({cancel:!0}),n.onmessage=null,n.close(),a()}})};if(e.__type===`STREAM_PORT`)return n(e);if(e.constructor===Object){let t={};for(let r of Object.keys(e))t[r]=n(e[r]);return t}return e}closeActiveStreams(){for(let e of[...this.activeStreamCleanups])try{e()}catch{}this.activeStreamCleanups.clear()}run(e,t){e instanceof HTMLIFrameElement?this.iframe=e:(this.iframe=document.createElement(`iframe`),e.appendChild(this.iframe)),this.iframe.style.width=`100%`,this.iframe.style.height=`100%`,this.iframe.style.border=`none`,this.iframe.style.backgroundColor=`transparent`,this.iframe.setAttribute(`allowTransparency`,`true`),this.iframe.sandbox.add(`allow-scripts`),this.iframe.sandbox.add(`allow-modals`),this.iframe.sandbox.add(`allow-downloads`),this.iframe.sandbox.add(`allow-popups`),this.iframe.sandbox.add(`allow-popups-to-escape-sandbox`),this.iframe.setAttribute(`allow`,`screen-wake-lock`),this.iframe.setAttribute(`csp`,this.csp);let n=async e=>{if(e.source!==this.iframe.contentWindow)return;let t=e.data;if(t.type===`CALLBACK_RETURN`){let n=this.pendingCallbacks.get(t.reqId);if(n){let r=(typeof performance<`u`?performance.now():Date.now())-n.startedAt,i=t.error;if(t.error)n.reject(Error(t.error));else try{n.resolve(this.reconstructStreamsFromPorts(t.result,e.ports))}catch(e){i=e,n.reject(e)}wn(this.pluginName,`callback`,r,i),this.pendingCallbacks.delete(t.reqId)}}else if(t.type===`ABORT_SIGNAL`){let e=this.abortControllers.get(t.abortId);e&&(e.abort(),this.abortControllers.delete(t.abortId))}else if(t.type===`RELEASE_INSTANCE`){if(t.id&&this.instanceRegistry.delete(t.id),Array.isArray(t.ids))for(let e of t.ids)this.instanceRegistry.delete(e)}else if(t.type===`DOWNLOAD_FILE`){let e={type:`RESPONSE`,reqId:t.reqId};try{let n=((typeof t.filename==`string`?t.filename.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180),r=typeof t.mimeType==`string`&&t.mimeType?t.mimeType:``,i=t.data,a;if(i instanceof Blob)a=i;else if(i instanceof ArrayBuffer)a=new Blob([i],{type:r||`application/octet-stream`});else if(ArrayBuffer.isView(i)){let e=new Uint8Array(new Uint8Array(i.buffer,i.byteOffset,i.byteLength));a=new Blob([e],{type:r||`application/octet-stream`})}else if(typeof i==`string`)a=new Blob([i],{type:r||`text/plain;charset=utf-8`});else throw Error(`Invalid download payload`);await I(n,a),e.result=!0}catch(t){e.error=t?.message||String(t||`Host download failed`)}if(t.reqId)try{this.iframe.contentWindow?.postMessage(e,`*`)}catch{}}else if(t.type===`CALL_ROOT`||t.type===`CALL_INSTANCE`){let e={type:`RESPONSE`,reqId:t.reqId},n=typeof performance<`u`?performance.now():Date.now(),r;this.callsInFlight++;let i=[],a=[],o=[],s=()=>{for(let e of i)this.abortControllers.delete(e)},c=()=>{for(let e of o)try{e()}catch{}o=[]};try{let n=this.deserializeArgs(t.args||[],i),r;if(t.type===`CALL_ROOT`){let e=this.apiFactory[t.method];if(typeof e!=`function`)throw Error(`API method ${t.method} not found`);r=await e(...n)}else{let e=this.instanceRegistry.get(t.id);if(!e)throw Error(`Instance not found or released`);if(typeof e[t.method]!=`function`)throw Error(`Method ${t.method} missing on instance`);r=await e[t.method](...n)}e.result=this.serialize(r);let{result:c,ports:l,cleanups:u}=this.replaceStreamsWithPorts(e.result,s);e.result=c,o=u,a=this.collectTransferables(e,l)}catch(t){r=t,c(),delete e.result,e.error=t?.message||String(t||`Host execution error`)}finally{o.length===0&&s(),this.callsInFlight--;let e=(typeof performance<`u`?performance.now():Date.now())-n;wn(this.pluginName,`api`,e,r)}try{this.iframe.contentWindow?.postMessage(e,`*`,a)}catch(e){c(),s();try{this.iframe.contentWindow?.postMessage({type:`RESPONSE`,reqId:t.reqId,error:`Failed to post message to iframe: `+(e?.message||String(e||`Unknown error`))},`*`)}catch{}console.error(`Failed to post message to iframe:`,e)}}};return this.messageHandlerRef=n,window.addEventListener(`message`,this.messageHandlerRef),this.iframe.srcdoc=jn(this.csp,this.nonce,t),()=>{this.terminate()}}terminate(){this.terminated=!0,this.messageHandlerRef&&=(window.removeEventListener(`message`,this.messageHandlerRef),null),this.iframe&&(this.iframe instanceof HTMLIFrameElement&&ln(this.iframe),this.iframe.remove()),this.closeActiveStreams(),this.instanceRegistry.clear();for(let e of this.pendingCallbacks.values())e.call?.catch(()=>{}),e.reject(new me);this.pendingCallbacks.clear(),this.abortControllers.clear(),this.callbackWrapperCache.clear()}},Pn=t(((e,t)=>{function n(e){return this.__data__.set(e,`__lodash_hash_undefined__`),this}t.exports=n})),Fn=t(((e,t)=>{function n(e){return this.__data__.has(e)}t.exports=n})),In=t(((e,t)=>{var n=w(),r=Pn(),i=Fn();function a(e){var t=-1,r=e==null?0:e.length;for(this.__data__=new n;++t<r;)this.add(e[t])}a.prototype.add=a.prototype.push=r,a.prototype.has=i,t.exports=a})),Ln=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length;++n<r;)if(t(e[n],n,e))return!0;return!1}t.exports=n})),Rn=t(((e,t)=>{function n(e,t){return e.has(t)}t.exports=n})),zn=t(((e,t)=>{var n=In(),r=Ln(),i=Rn(),a=1,o=2;function s(e,t,s,c,l,u){var d=s&a,f=e.length,p=t.length;if(f!=p&&!(d&&p>f))return!1;var m=u.get(e),h=u.get(t);if(m&&h)return m==t&&h==e;var g=-1,_=!0,v=s&o?new n:void 0;for(u.set(e,t),u.set(t,e);++g<f;){var y=e[g],b=t[g];if(c)var x=d?c(b,y,g,t,e,u):c(y,b,g,e,t,u);if(x!==void 0){if(x)continue;_=!1;break}if(v){if(!r(t,function(e,t){if(!i(v,t)&&(y===e||l(y,e,s,c,u)))return v.push(t)})){_=!1;break}}else if(!(y===b||l(y,b,s,c,u))){_=!1;break}}return u.delete(e),u.delete(t),_}t.exports=s})),Bn=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e,r){n[++t]=[r,e]}),n}t.exports=n})),Vn=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e){n[++t]=e}),n}t.exports=n})),Hn=t(((e,t)=>{var n=T(),r=_(),i=u(),a=zn(),o=Bn(),s=Vn(),c=1,l=2,d=`[object Boolean]`,f=`[object Date]`,p=`[object Error]`,m=`[object Map]`,h=`[object Number]`,g=`[object RegExp]`,v=`[object Set]`,y=`[object String]`,b=`[object Symbol]`,x=`[object ArrayBuffer]`,S=`[object DataView]`,C=n?n.prototype:void 0,w=C?C.valueOf:void 0;function E(e,t,n,u,_,C,T){switch(n){case S:if(e.byteLength!=t.byteLength||e.byteOffset!=t.byteOffset)return!1;e=e.buffer,t=t.buffer;case x:return!(e.byteLength!=t.byteLength||!C(new r(e),new r(t)));case d:case f:case h:return i(+e,+t);case p:return e.name==t.name&&e.message==t.message;case g:case y:return e==t+``;case m:var E=o;case v:var ee=u&c;if(E||=s,e.size!=t.size&&!ee)return!1;var D=T.get(e);if(D)return D==t;u|=l,T.set(e,t);var O=a(E(e),E(t),u,_,C,T);return T.delete(e),O;case b:if(w)return w.call(e)==w.call(t)}return!1}t.exports=E})),Un=t(((e,t)=>{function n(e,t){for(var n=-1,r=t.length,i=e.length;++n<r;)e[i+n]=t[n];return e}t.exports=n})),Wn=t(((e,t)=>{var n=Un(),r=g();function i(e,t,i){var a=t(e);return r(e)?a:n(a,i(e))}t.exports=i})),Gn=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length,i=0,a=[];++n<r;){var o=e[n];t(o,n,e)&&(a[i++]=o)}return a}t.exports=n})),Kn=t(((e,t)=>{function n(){return[]}t.exports=n})),qn=t(((e,t)=>{var n=Gn(),r=Kn(),i=Object.prototype.propertyIsEnumerable,a=Object.getOwnPropertySymbols;t.exports=a?function(e){return e==null?[]:(e=Object(e),n(a(e),function(t){return i.call(e,t)}))}:r})),Jn=t(((e,t)=>{t.exports=v()(Object.keys,Object)})),Yn=t(((e,t)=>{var n=x(),r=Jn(),i=Object.prototype.hasOwnProperty;function a(e){if(!n(e))return r(e);var t=[];for(var a in Object(e))i.call(e,a)&&a!=`constructor`&&t.push(a);return t}t.exports=a})),Xn=t(((e,t)=>{var n=m(),r=Yn(),i=h();function a(e){return i(e)?n(e):r(e)}t.exports=a})),Zn=t(((e,t)=>{var n=Wn(),r=qn(),i=Xn();function a(e){return n(e,i,r)}t.exports=a})),Qn=t(((e,t)=>{var n=Zn(),r=1,i=Object.prototype.hasOwnProperty;function a(e,t,a,o,s,c){var l=a&r,u=n(e),d=u.length;if(d!=n(t).length&&!l)return!1;for(var f=d;f--;){var p=u[f];if(!(l?p in t:i.call(t,p)))return!1}var m=c.get(e),h=c.get(t);if(m&&h)return m==t&&h==e;var g=!0;c.set(e,t),c.set(t,e);for(var _=l;++f<d;){p=u[f];var v=e[p],y=t[p];if(o)var b=l?o(y,v,p,t,e,c):o(v,y,p,e,t,c);if(!(b===void 0?v===y||s(v,y,a,o,c):b)){g=!1;break}_||=p==`constructor`}if(g&&!_){var x=e.constructor,S=t.constructor;x!=S&&`constructor`in e&&`constructor`in t&&!(typeof x==`function`&&x instanceof x&&typeof S==`function`&&S instanceof S)&&(g=!1)}return c.delete(e),c.delete(t),g}t.exports=a})),$n=t(((e,t)=>{t.exports=p()(d(),`DataView`)})),er=t(((e,t)=>{t.exports=p()(d(),`Promise`)})),tr=t(((e,t)=>{t.exports=p()(d(),`Set`)})),nr=t(((e,t)=>{t.exports=p()(d(),`WeakMap`)})),rr=t(((e,t)=>{var n=$n(),r=ee(),i=er(),a=tr(),o=nr(),s=l(),c=E(),u=`[object Map]`,d=`[object Object]`,f=`[object Promise]`,p=`[object Set]`,m=`[object WeakMap]`,h=`[object DataView]`,g=c(n),_=c(r),v=c(i),y=c(a),b=c(o),x=s;(n&&x(new n(new ArrayBuffer(1)))!=h||r&&x(new r)!=u||i&&x(i.resolve())!=f||a&&x(new a)!=p||o&&x(new o)!=m)&&(x=function(e){var t=s(e),n=t==d?e.constructor:void 0,r=n?c(n):``;if(r)switch(r){case g:return h;case _:return u;case v:return f;case y:return p;case b:return m}return t}),t.exports=x})),ir=t(((e,t)=>{var n=f(),r=zn(),i=Hn(),a=Qn(),o=rr(),s=g(),c=C(),l=b(),u=1,d=`[object Arguments]`,p=`[object Array]`,m=`[object Object]`,h=Object.prototype.hasOwnProperty;function _(e,t,f,g,_,v){var y=s(e),b=s(t),x=y?p:o(e),S=b?p:o(t);x=x==d?m:x,S=S==d?m:S;var C=x==m,w=S==m,T=x==S;if(T&&c(e)){if(!c(t))return!1;y=!0,C=!1}if(T&&!C)return v||=new n,y||l(e)?r(e,t,f,g,_,v):i(e,t,x,f,g,_,v);if(!(f&u)){var E=C&&h.call(e,`__wrapped__`),ee=w&&h.call(t,`__wrapped__`);if(E||ee){var D=E?e.value():e,O=ee?t.value():t;return v||=new n,_(D,O,f,g,v)}}return T?(v||=new n,a(e,t,f,g,_,v)):!1}t.exports=_})),ar=t(((e,t)=>{var n=ir(),r=S();function i(e,t,a,o,s){return e===t?!0:e==null||t==null||!r(e)&&!r(t)?e!==e&&t!==t:n(e,t,a,o,i,s)}t.exports=i})),or=t(((e,t)=>{var n=ar();function r(e,t){return n(e,t)}t.exports=r})),sr=[`name`,`lastDate`,`folderId`,`modules`],cr=new Set([`id`,...sr,`_placeholder`,`_stub`,`isStreaming`,`activeStreamingDisplayOptimizationMode`]);function V(e){return!!e&&typeof e==`object`&&e._placeholder===!0}function lr(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function ur(e){let t={};for(let n of Object.keys(e))cr.has(n)||(t[n]=e[n]);return JSON.stringify(t)}function dr(e){return lr(ur(e))}function fr(e){for(let t of Object.keys(e)){if(cr.has(t))continue;let n=e[t];if(n!=null&&(t!==`message`&&t!==`localLore`||!Array.isArray(n)||n.length!==0)&&(t!==`note`||n!==``)&&(t!==`fmIndex`||n!==-1))return!1}return!0}function pr(e,t){for(let n of sr)n in t?e[n]=t[n]:n in e&&delete e[n]}function mr(e,t={}){let n=t.cacheLimitBytes??100663296,r=new Map,i=0,a=new Map,o=new Map,s=(e,t)=>`${e}/${t}`;function c(e,t){let o=r.get(e);o&&(r.delete(e),i-=o.bytes),t.bytes<=n&&(r.set(e,t),i+=t.bytes);for(let[e,t]of r){if(i<=n)break;r.delete(e),i-=t.bytes}a.size>=8192&&!a.has(e)&&a.delete(a.keys().next().value),a.set(e,t.fp)}async function l(t,n,i){let a=s(t,i),l=r.get(a);if(l)return r.delete(a),r.set(a,l),l;let u=o.get(a);if(u)return u;let d=e(t,n,i).then(e=>{if(o.get(a)!==d||!e||!Array.isArray(e.message)||e.id&&e.id!==i)return null;e.id=i,e.isStreaming=!1,delete e._placeholder,delete e._stub;let t=ur(e),n={body:e,fp:lr(t),bytes:t.length*2};return c(a,n),n});o.set(a,d);try{return await d}finally{o.get(a)===d&&o.delete(a)}}function u(e,t){let n={...t};return pr(n,e),n.id=e.id,n}return{async loadChat(e,t,n){if(!n?.id)return null;let r=await l(e,t,n.id);return r?u(n,r.body):null},async fillChats(e,t,n={}){let i={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e)||!t)return i;let o=n.loadBudgetBytes??1/0,c=Math.max(1,n.concurrency??6),d=[];for(let n=0;n<e.length;n++){let o=e[n];if(!V(o)||!o.id)continue;let c=r.get(s(t,o.id));c?(r.delete(s(t,o.id)),r.set(s(t,o.id),c),e[n]=u(o,c.body),a.set(s(t,o.id),c.fp),i.filled++):d.push(n)}let f=0;await Promise.all(Array.from({length:Math.min(c,d.length)},async()=>{for(;f<d.length;){if(i.loadedBytes>=o)return;let n=d[f++],r=e[n];try{let a=await l(t,n,r.id);a&&(e[n]=u(r,a.body),i.filled++,i.loadedBytes+=a.bytes)}catch(e){console.warn(`[plugin] failed to load a chat for a plugin copy`,e)}}}));for(let t of e)V(t)&&i.left++;return i},handedOutFingerprint(e,t){return a.get(s(e,t))},invalidate(e,t){if(e===void 0){r.clear(),o.clear(),i=0,a.clear();return}let n=t===void 0?`${e}/`:s(e,t);for(let e of o.keys())(t===void 0?e.startsWith(n):e===n)&&o.delete(e);for(let[e,a]of r)(t===void 0?e.startsWith(n):e===n)&&(r.delete(e),i-=a.bytes);for(let e of[...a.keys()])(t===void 0?e.startsWith(n):e===n)&&a.delete(e)},stats(){return{entries:r.size,bytes:i,handedOut:a.size}}}}function hr(e,t,n){if(!t)return{chat:e,outcome:`new`};let r=V(t);if(V(e))return fr(e)||console.warn(`[plugin] edits to the body of a chat that was not loaded were ignored; read it with getChatFromIndex first`),pr(t,e),{chat:t,outcome:`unchanged`};if(t.id&&n.isGenerating?.(t.id))return!r&&n.equal(e,t)?{chat:t,outcome:`unchanged`}:{chat:t,outcome:`deferred`};if(r){let r=t.id?n.hydrator.handedOutFingerprint(n.chaId,t.id):void 0;return r!==void 0&&r===dr(e)?(pr(t,e),{chat:t,outcome:`unchanged`}):r===void 0&&(!Array.isArray(e.message)||e.message.length===0)?(console.warn(`[plugin] a chat that was not loaded was written back without messages — kept the stored chat (read it with getChatFromIndex first)`),{chat:t,outcome:`refused`}):(!e.id&&t.id&&(e.id=t.id),delete e._placeholder,{chat:e,outcome:`changed`})}return n.equal(e,t)?{chat:t,outcome:`unchanged`}:(!e.id&&t.id&&(e.id=t.id),{chat:e,outcome:`changed`})}function gr(e,t,n){let r=new Map;for(let e of t??[])e?.id&&!r.has(e.id)&&r.set(e.id,e);let i=new Set,a=[],o=[];for(let t of e){if(!t||typeof t!=`object`){a.push(t);continue}let e=t.id&&!i.has(t.id)?r.get(t.id):void 0;t.id&&i.add(t.id);let{chat:s,outcome:c}=e?hr(t,e,n):{chat:t,outcome:`new`};a.push(s),o.push({chatId:t.id,outcome:c,incoming:t})}return{chats:a,entries:o}}function _r(e){return e?.chatId?`id:${e.chatId}`:`v:${e?.role}\u0000${e?.time??``}\u0000${e?.data??``}`}function vr(e,t,n,r=6e4){let i=t.filter(e=>typeof e?.time==`number`&&e.time>=n-r);if(i.length===0)return e;let a=new Map(i.map(e=>[_r(e),e])),o=new Set,s=e.map(e=>{let t=_r(e),n=a.get(t);return n?(o.add(t),n):e});for(let e of i)o.has(_r(e))||s.push(e);return s}var yr=e(or(),1),H=mr((e,t,n)=>Fe(e,t,n),{cacheLimitBytes:(qe?32:96)*1024*1024});typeof window<`u`&&window.addEventListener(`risu-sync-data-arrived`,()=>H.invalidate());var br=50331648;async function xr(e){return!e?.chaId||!Array.isArray(e.chats)||await H.fillChats(e.chats,e.chaId,{concurrency:qe?2:6}),e}async function Sr(e){let t={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e.characters))return t;let n=A.db.characters?.[r(k)]?.chaId,i=[...e.characters].sort((e,t)=>Number(t?.chaId===n)-Number(e?.chaId===n));for(let e of i){if(!e?.chaId||!Array.isArray(e.chats))continue;let r=!!n&&e.chaId===n,i=await H.fillChats(e.chats,e.chaId,{concurrency:qe?2:6,loadBudgetBytes:r?void 0:Math.max(0,br-t.loadedBytes)});t.filled+=i.filled,t.left+=i.left,t.loadedBytes+=i.loadedBytes}return t.left>0&&console.warn(`[plugin] getDatabase(): ${t.left} chat(s) were not loaded (over the ${br/1024/1024}MB read budget) and keep _placeholder: true — read them with getChatFromIndex`),t}async function Cr(e,t,n){return H.loadChat(e,t,n)}function wr(e){return{chaId:e,hydrator:H,isGenerating:e=>He(ze(e)),equal:(e,t)=>(0,yr.default)(e,t)}}function Tr(e,t){if(e!==r(k))return!1;let n=A.db.characters?.[e];return!!t&&n?.chats?.[n.chatPage]?.id===t}function Er(e){return(A.db.characters??[]).findIndex(t=>t?.chaId===e)}function Dr(e,t,n){for(let n of t)n.chatId&&(n.outcome===`changed`||n.outcome===`new`?(H.invalidate(e,n.chatId),ft(e,n.chatId)):n.outcome===`deferred`&&Pr(e,n.chatId,n.incoming).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)}));n.trackCharacter&&pt(e),_t()}function Or(e,t){if(!e||typeof e!=`object`||!Array.isArray(e.chats)||!t?.chaId||e.chaId!==void 0&&e.chaId!==t.chaId)return[];let{chats:n,entries:r}=gr(e.chats,t.chats,wr(t.chaId));return e.chats=n.map(e=>e&&typeof e==`object`&&!V(e)?Je(e):e),r}function kr(e,t){if(!e)return;let n=Er(e);Dr(e,t,{trackCharacter:n!==-1&&n!==r(k)})}function Ar(e,t){let n=A.db.characters?.[e];if(!n)return;let r=Or(t,n);A.db.characters[e]=t,kr(A.db.characters[e]?.chaId??n.chaId,r)}function jr(e){if(!Array.isArray(e))return()=>{};let t=new Map;for(let e of A.db.characters??[])e?.chaId&&!t.has(e.chaId)&&t.set(e.chaId,e);let n=[];for(let r of e){let e=r?.chaId?t.get(r.chaId):void 0;e&&r!==e&&n.push({chaId:e.chaId,entries:Or(r,e)})}return()=>{for(let{chaId:e,entries:t}of n)kr(e,t)}}var Mr=9e5;function Nr(e){return new Promise(t=>{let n,r=!1,i=e=>{r||(r=!0,clearTimeout(a),queueMicrotask(()=>n?.()),t(e))},a=setTimeout(()=>i(!1),Mr);n=Be.subscribe(ne(`plugin-chat-wait-generation`,t=>{t.has(e)||i(!0)}))})}async function Pr(e,t,n){let i=ze(t),a=r(Be).get(i)?.startedAt??Date.now();if(He(i)&&Ie()){if(Ie(i)&&!Ve(i)){Ir(e,t,n,a);return}Fr(e,t,n,i,a).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)})}else await Fr(e,t,n,i,a)}async function Fr(e,t,n,r,i){for(let e=0;e<8&&He(r);e++){if(!await Nr(r))throw Error(`chat is still generating; the plugin write was dropped`);await Promise.resolve()}Ir(e,t,n,i)}function Ir(e,t,n,a){let o=Er(e);if(o===-1)return;let s=A.db.characters[o],c=(s.chats??[]).findIndex(e=>e?.id===t);if(c===-1)return;let l=s.chats[c],u={...n,id:t};V(l)||(u.message=vr(Array.isArray(n.message)?n.message:[],i(l.message??[]),a));let{chat:d,outcome:f}=hr(u,l,{...wr(e),isGenerating:()=>!1});(f===`changed`||f===`new`)&&(s.chats[c]=Je(d)),Dr(e,[{chatId:t,outcome:f,incoming:u}],{trackCharacter:o!==r(k)})}async function Lr(e,t,n){We();let a=A.db.characters?.[e],o=a?.chats?.[t];if(!a||!o||!n||typeof n!=`object`)return;!n.id&&o.id&&(n.id=o.id);let s=a.chaId,c=n.id===o.id;if(V(n)){if(!c||!fr(n))throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);pr(o,n),Dr(s,[],{trackCharacter:e!==r(k)});return}let{chat:l,outcome:u}=hr(n,c?o:void 0,wr(s));if(u===`refused`)throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);if(u===`deferred`){await Pr(s,o.id,n);return}if(u===`unchanged`){Dr(s,[],{trackCharacter:e!==r(k)});return}a.chats[t]=Je(l);let d=a.chats[t];!c&&o.id&&H.invalidate(s,o.id),d.id&&H.invalidate(s,d.id),!Tr(e,d.id)&&d.id&&await Pe(s,t,d.id,i(d)),Dr(s,[],{trackCharacter:e!==r(k)})}function Rr(e,t,n){return async(r,i)=>{let a=t.begin(),o=n.begin(i),s=()=>{a.end(),o()};i?.addEventListener(`abort`,s,{once:!0});try{let t=await e(r,i);return o(),t&&t.content instanceof ReadableStream?{...t,content:a.wrapContent(t.content)}:(i?.removeEventListener(`abort`,s),a.end(),t)}catch(e){throw i?.removeEventListener(`abort`,s),o(),a.end(),e}}}function zr(e,t){let n=e.fetchStarted();return t().then(e=>(n(e?.status),e))}var Br=3e3,Vr=1e4;function Hr(e){let t=(e.headers?.get?.(`content-type`)??``).toLowerCase();return t.includes(`text/event-stream`)||t.includes(`ndjson`)}function Ur(){let e=`The plugin left this response open after its reply ended; closed by RisuPost.`;try{return new DOMException(e,`AbortError`)}catch{let t=Error(e);return t.name=`AbortError`,t}}function Wr(e=Br,t=Vr,n=Date.now){let r=0,i=new Set,a,o=e=>{a!==void 0&&clearTimeout(a),a=setTimeout(s,e)};function s(){if(a=void 0,r>0)return;let e=n(),s=1/0;for(let n of[...i]){let r=e-n.lastChunkAt;r<t?s=Math.min(s,t-r):(i.delete(n),n.close())}i.size>0&&s!==1/0&&o(Math.max(s,50))}let c=()=>{r=Math.max(0,r-1),!(r>0||i.size===0)&&o(e)};return{begin(){r++,a!==void 0&&(clearTimeout(a),a=void 0);let e=!1,t=()=>{e||(e=!0,c())};return{end:t,wrapContent(e){let n=e.getReader();return new ReadableStream({async pull(e){try{let r=await n.read();r.done?(t(),e.close()):e.enqueue(r.value)}catch(n){t(),e.error(n)}},cancel(e){return t(),n.cancel(e)}})}}},active:()=>r,openCount:()=>i.size,track(t,s){if(!s||!(t instanceof Response)||!t.body||!Hr(t))return t;let c=t.body.getReader(),l=!1,u,d={lastChunkAt:n(),close(){if(!l){l=!0;try{u?.error(Ur())}catch{}c.cancel().catch(()=>{})}}},f=()=>{l=!0,i.delete(d)};i.add(d),r===0&&a===void 0&&o(e);let p=new ReadableStream({start(e){u=e},async pull(e){try{let t=await c.read();if(l)return;t.done?(f(),e.close()):(d.lastChunkAt=n(),e.enqueue(t.value))}catch(t){if(l)return;f();try{e.error(t)}catch{}}},cancel(e){return f(),c.cancel(e)}},{highWaterMark:0});return new Response(p,{status:t.status,statusText:t.statusText,headers:t.headers})}}}function Gr(e){if(typeof e!=`string`||!e)return``;try{let t=new URL(e);if(t.origin&&t.origin!==`null`)return t.origin+t.pathname}catch{}return e.split(/[?#]/,1)[0]}var Kr=`plugin-storage/`,qr=67108864,Jr=3,Yr=500,Xr=3e4,Zr=new TextEncoder,Qr=new TextDecoder;function $r(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}var U=new Map;function ei(e,t){let n=J(e);return n?n.op===`set`&&n.hash===t:!K.has(e)&&U.get(e)===t}var W=new Map,ti=null,G=new Map,ni=0,ri=qr,ii=!1,ai=null,K=new Set,oi=0,si=null,q=new Set,ci=new Map,li=new Map,ui=new Set;function J(e){let t=ci.get(e);return t?.length?t[t.length-1].op:li.get(e)}function di(e){return Kr+jt(e)}function fi(){if(!ii)for(let[e,t]of G){if(ni<=ri)break;G.delete(e),ni-=t.bytes}}function pi(e,t,n,r){U.set(e,r);let i=G.get(e);i&&(G.delete(e),ni-=i.bytes),!(!ii&&n>ri)&&(G.set(e,{value:t,bytes:n,hash:r}),ni+=n,fi())}function mi(e){let t=G.get(e);t&&(G.delete(e),ni-=t.bytes)}function hi(e){let t=G.get(e);if(t)return G.delete(e),G.set(e,t),t}async function gi(){await j.Init();let e=await j.getPluginStorageIndex(),t=new Map;for(let n of e.entries??[])typeof n?.key==`string`&&t.set(n.key,n.size??0);for(let e of new Set([...ci.keys(),...li.keys()])){let n=J(e);n&&(n.op===`set`?t.set(e,n.bytes.length):t.delete(e))}W=t,oi=Date.now()}function Y(){return ti||=gi().catch(e=>{throw ti=null,e}),ti}async function _i(){return si||(si=(async()=>{ti=null,await Y(),K=new Set;for(let e of[...G.keys()])!W.has(e)&&!J(e)&&mi(e);for(let e of[...U.keys()])!W.has(e)&&!J(e)&&U.delete(e);for(let e of[...q])W.has(e)||q.delete(e);ii&&await Pi()})().finally(()=>{si=null}),si)}function vi(){ti&&!si&&(Date.now()-oi<Xr||_i().catch(e=>console.warn(`[pluginStorage] background index refresh failed`,e)))}async function yi(e){await Y();let t=hi(e),n=J(e);if(n){if(n.op===`remove`)return null;if(t&&t.hash===n.hash)return t.value;try{return JSON.parse(Qr.decode(n.bytes))}catch(t){return console.warn(`[pluginStorage] unparseable pending value for "${e}"`,t),null}}if(t)return t.value;if(K.has(e))return null;let r=await j.getItem(di(e));if(!r||r.length===0)return W.delete(e),U.delete(e),null;let i,a=Qr.decode(r);try{i=JSON.parse(a)}catch(t){return console.warn(`[pluginStorage] unparseable value for "${e}" — treating as missing`,t),W.delete(e),q.add(e),null}return q.delete(e),W.set(e,r.length),pi(e,i,r.length,$r(a)),i}function bi(e,t){return t.op===`set`?j.setItem(di(e),t.bytes).then(()=>{}):j.removeItem(di(e))}async function xi(e){for(;;){let t=ci.get(e);if(!t?.length)break;let n=t.splice(0),r=n[n.length-1],i=n.some(e=>e.sync)?Jr:1,a=1;for(;;){if(t.length){t.unshift(...n);break}li.set(e,r.op);try{await bi(e,r.op),li.delete(e);for(let e of n)e.resolve(e!==r);break}catch(t){if(li.delete(e),a>=i){let i=r.op.op===`set`?`write`:`remove`;console.error(`[pluginStorage] ${i} "${e}" failed after ${a} attempts`,t),n.some(e=>e.sync)&&F(`Plugin storage ${i} failed for "${e}": ${t instanceof Error?t.message:String(t)}`);for(let e of n)e.reject(t);break}await new Promise(e=>setTimeout(e,Yr*a)),a++}}}ci.delete(e),ui.delete(e)}function Si(e,t,n){return new Promise((r,i)=>{let a=ci.get(e);a||ci.set(e,a=[]),a.push({op:t,sync:n,resolve:r,reject:i}),ui.has(e)||(ui.add(e),xi(e))})}async function Ci(e,t){if(t===void 0)return wi(e);await Y();let n=JSON.stringify(t),r=Zr.encode(n),i=$r(n);ei(e,i)?pi(e,t,r.length,i):await Si(e,{op:`set`,bytes:r,hash:i},!1)||(q.delete(e),W.set(e,r.length),K.delete(e),pi(e,t,r.length,i))}async function wi(e){await Y(),(!W.has(e)&&K.has(e)||!await Si(e,{op:`remove`},!1))&&(W.delete(e),K.add(e),mi(e),U.delete(e))}async function Ti(){await Y();for(let e of[...W.keys()])await wi(e)}function Ei(){return vi(),[...W.keys()]}function Di(e){return Ei()[e]??null}function Oi(){return vi(),W.size}function ki(){let e=0;for(let t of W.values())e+=t;return e}function Ai(e){return W.get(e)}function ji(e){return W.has(e)}async function Mi(){await j.getPluginStorageAll((e,t)=>{Ni(e,t)})}function Ni(e,t){if(G.has(e)||J(e)||K.has(e))return;let n;try{n=JSON.parse(t)}catch(t){console.warn(`[pluginStorage] unparseable value for "${e}" — treating as missing`,t),W.delete(e),q.add(e);return}q.delete(e);let r=Zr.encode(t).length;return W.set(e,r),pi(e,n,r,$r(t)),n}async function Pi(){let e=[...W.keys()].filter(e=>!G.has(e)&&!q.has(e));for(let t=0;t<e.length;t+=8)await Promise.all(e.slice(t,t+8).map(e=>yi(e)))}function Fi(){return ai||=(async()=>{await Y(),ii=!0;try{await Mi()}catch(e){console.warn(`[pluginStorage] bulk preload failed, reading keys one by one`,e)}await Pi()})().catch(e=>{throw ai=null,ii=!1,e}),ai}async function Ii(){await _i();let e={},t=(t,n)=>{n!=null&&Object.defineProperty(e,t,{value:n,enumerable:!0,writable:!0,configurable:!0})};try{await j.getPluginStorageAll((e,n)=>{t(e,Ni(e,n))})}catch(e){console.warn(`[pluginStorage] bulk snapshot failed, reading keys one by one`,e)}let n=[...W.keys()].filter(t=>!Object.prototype.hasOwnProperty.call(e,t));for(let e=0;e<n.length;e+=8){let r=n.slice(e,e+8),i=await Promise.all(r.map(e=>yi(e)));r.forEach((e,n)=>t(e,i[n]))}return e}function Li(e){let t=hi(e);return t?t.value:(!ii&&W.has(e)&&console.warn(`[pluginStorage] sync read of "${e}" before preload — returning null`),null)}function Ri(e,t){Si(e,t,!0).catch(()=>{})}function zi(e,t){if(t===void 0)return Bi(e);let n=JSON.stringify(t),r=Zr.encode(n),i=$r(n);ei(e,i)?pi(e,t,r.length,i):(q.delete(e),W.set(e,r.length),K.delete(e),pi(e,t,r.length,i),Ri(e,{op:`set`,bytes:r,hash:i}))}function Bi(e){let t=W.delete(e);mi(e),U.delete(e),K.add(e),(t||J(e))&&Ri(e,{op:`remove`})}function Vi(){for(let e of[...W.keys()])Bi(e)}function Hi(e){let t=e.now??(()=>Date.now()),n=new Map;function r(r){if(n.has(r))return;let i=t(),a=null,o=null,s=!1,c=()=>{s=!0,o&&clearTimeout(o),o=null,n.get(r)===c&&n.delete(r)},l=()=>{if(o=null,s)return;let n=t(),u=n-i<3e4&&e.busy(r);e.live()||u?a=null:a===null&&(a=n),a!==null&&n-a>=2e3?(c(),Promise.resolve().then(()=>e.restart(r)).catch(e=>{console.error(`[RisuAI Plugin: ${r}] Restart after back failed:`,e)})):o=setTimeout(l,250)};n.set(r,c),l()}function i(e){n.get(e)?.()}return{schedule:r,cancel:i,pending:e=>n.has(e)}}var Ui=67108864,X=new Map,Wi=0;function Gi(e){let t=X.get(e);if(t)return X.delete(e),X.set(e,t),t.items;let n=Ct(e);return n&&Ji(e,n),n??void 0}var Ki=Symbol(`risu.plugin.hydrated`);function qi(e,t){Object.defineProperty(e,Ki,{value:t,enumerable:!1,configurable:!0,writable:!0})}function Ji(e,t){let n=0;for(let e of t)for(let t of e)n+=t.length*2;if(n>Ui)return;let r=X.get(e);r&&(X.delete(e),Wi-=r.bytes),X.set(e,{items:t,bytes:n}),Wi+=n;for(let[e,t]of X){if(Wi<=Ui)break;X.delete(e),Wi-=t.bytes}}async function Yi(e){let t=Gi(e.id);if(t)return t;let n=await bt(e);return Ji(e.id,n),n}var Xi=4096,Zi=new Map;function Qi(e){let t=2166136261,n=16777619,r=e.map(e=>e.join(`\0`)).join(``);for(let e=0;e<r.length;e++){let i=r.charCodeAt(e);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function $i(e,t){Zi.size>=Xi&&Zi.delete(Zi.keys().next().value),Zi.set(e,Qi(t))}function ea(e,t){let n=Zi.get(e.id);if(n!==void 0)return n===Qi(t);let r=Gi(e.id);return!!r&&ia(r,t)}function ta(e,t,n,r,i){if(ea(e,n))return`restore`;let a=t[Ki];return a!==void 0&&a!==e.id?(console.warn(`[plugin] ${i} asset list was written from a stale read (manifest ${a} → ${e.id}) — keeping the stored manifest, discarding the write`),`discard`):a===e.id||!r&&Zi.has(e.id)?`inline`:(console.warn(`[plugin] ${i} asset list was written from a lazy (never hydrated) read — keeping the stored manifest, discarding the write`),`discard`)}async function na(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;try{let t=await Yi(e.additionalAssetManifest);$i(e.additionalAssetManifest.id,t),qi(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest}catch(e){console.warn(`[plugin] failed to load character assets for plugin snapshot`,e)}return e}function ra(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;let t=Gi(e.additionalAssetManifest.id);return t&&($i(e.additionalAssetManifest.id,t),qi(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest),e}function ia(e,t){if(e.length!==t.length)return!1;for(let n=0;n<e.length;n++){let r=e[n],i=t[n];if(r.length!==i.length)return!1;for(let e=0;e<r.length;e++)if(r[e]!==i[e])return!1}return!0}function aa(e,t){let n=t?.additionalAssetManifest;return!e||!n||!Array.isArray(e.additionalAssets)||(ta(n,e,e.additionalAssets,!!e.additionalAssetManifest,`character`)===`inline`?delete e.additionalAssetManifest:(delete e.additionalAssets,e.additionalAssetManifest=n)),e}async function oa(e){if(!e||Array.isArray(e.assets)||!e.assetManifest)return e;try{let t=await Yi(e.assetManifest);$i(e.assetManifest.id,t),qi(e,e.assetManifest.id),e.assets=t.map(e=>[...e]),delete e.assetManifest}catch(e){console.warn(`[plugin] failed to load module assets for plugin snapshot`,e)}return e}async function sa(e){let t=[...Array.isArray(e.modules)?e.modules:[],...Array.isArray(e.personas)?e.personas.map(e=>e?.embeddedModule):[]],n=Array.isArray(e.characters)?e.characters:[];await Promise.all([...t.map(e=>oa(e)),...n.map(e=>na(e))])}function ca(e,t){let n=t?.assetManifest;return!e||!n||!Array.isArray(e.assets)||(ta(n,e,e.assets,!!e.assetManifest,`module`)===`inline`?delete e.assetManifest:(delete e.assets,e.assetManifest=n)),e}function la(e,t,n){if(!Array.isArray(t)||!n)return t;if(e===`characters`){let e=new Map((n.characters??[]).map(e=>[e?.chaId,e]));for(let n of t)n&&n.chaId!==void 0&&aa(n,e.get(n.chaId))}else if(e===`modules`){let e=new Map((n.modules??[]).map(e=>[e?.id,e]));for(let n of t)n&&ca(n,e.get(n.id))}else if(e===`personas`){let e=new Map((n.personas??[]).map(e=>[e?.id,e]));t.forEach((t,r)=>{let i=(t?.id===void 0?void 0:e.get(t.id))??n.personas?.[r];t?.embeddedModule&&i?.embeddedModule&&ca(t.embeddedModule,i.embeddedModule)})}return t}var ua=`pluginCustomStorage`;function da(){return new Proxy({},{get(e,t){if(typeof t==`string`)return Li(t)??void 0},set(e,t,n){return typeof t==`string`&&zi(t,n),!0},deleteProperty(e,t){return typeof t==`string`&&Bi(t),!0},has(e,t){return typeof t==`string`&&ji(t)},ownKeys(){return Ei()},getOwnPropertyDescriptor(e,t){if(typeof t==`string`&&ji(t))return{value:Li(t)??void 0,writable:!0,enumerable:!0,configurable:!0}}})}function fa(e){if(e&&typeof e==`object`)for(let[t,n]of Object.entries(e))zi(t,n)}function pa(e){return e?.nodeOnlyFullStorageAccess===!0}function ma(e,t){return e===`pluginCustomStorage`&&(fa(t),!0)}async function ha(e,t,n){let r=await t(e),i=[...n.get()];for(let e of r){let t=i.findIndex(t=>t.name===e.name);t===-1?i.push(e):i[t]=e}n.set(i)}a();var ga=new Map,Z=[],_a=class e{#e;#t;pluginName;__classType=`REMOTE_REQUIRED`;constructor(e,t=``,n){if(e.getAttribute(`freezed`))throw Error(`This element cannot be accessed by SafeELement`);this.#e=e,this.#t=n??e,this.pluginName=t}appendChild(e){this.#e.appendChild(e.#e)}removeChild(e){this.#e.removeChild(e.#e)}replaceChild(e,t){this.#e.replaceChild(e.#e,t.#e)}replaceWith(e){this.#e.replaceWith(e.#e)}cloneNode(t=!1){let n=this.#e.cloneNode(t);return new e(n,this.pluginName)}prepend(e){this.#e.prepend(e.#e)}remove(){this.#e.remove()}innerText(){return this.#e.innerText}textContent(){return this.#e.textContent}setTextContent(e){this.#e.textContent=e}setInnerText(e){this.#e.innerText=e}setAttribute(e,t){if(!e.startsWith(`x-`))throw Error(`Can only set attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);this.#e.setAttribute(e,t)}getAttribute(e){if(!e.startsWith(`x-`))throw Error(`Can only get attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);return this.#e.getAttribute(e)}setStyle(e,t){this.#e.style[e]=t}getStyle(e){return this.#e.style[e]}getStyleAttribute(){return this.#e.getAttribute(`style`)||``}setStyleAttribute(e){this.#e.setAttribute(`style`,e)}addClass(e){this.#e.classList.add(e)}removeClass(e){this.#e.classList.remove(e)}setClassName(e){this.#e.className=e}getClassName(){return this.#e.className}hasClass(e){return this.#e.classList.contains(e)}focus(){this.#e.focus()}getChildren(){let t=[];return this.#e.childNodes.forEach(n=>{n instanceof HTMLElement&&t.push(new e(n,this.pluginName))}),new ya(t)}getParent(){return this.#e.parentElement?new e(this.#e.parentElement,this.pluginName):null}getInnerHTML(){return this.#e.innerHTML}getOuterHTML(){return this.#e.outerHTML}clientHeight(){return this.#e.clientHeight}clientWidth(){return this.#e.clientWidth}clientTop(){return this.#e.clientTop}clientLeft(){return this.#e.clientLeft}nodeName(){return this.#e.nodeName}nodeType(){return this.#e.nodeType}querySelectorAll(t){let n=this.#e.querySelectorAll(t),r=[];return n.forEach(t=>{t instanceof HTMLElement&&r.push(new e(t,this.pluginName))}),new ya(r)}querySelector(t){let n=this.#e.querySelector(t);return n instanceof HTMLElement?new e(n,this.pluginName):null}getElementById(e){return this.querySelector(`#`+e)}getElementsByClassName(e){return this.querySelectorAll(`.`+e)}getClientRects(){return this.#e.getClientRects()}getBoundingClientRect(){return this.#e.getBoundingClientRect()}setInnerHTML(e){let t=_e.sanitize(e);this.#e.innerHTML=t}setOuterHTML(e){let t=_e.sanitize(e);this.#e.outerHTML=t}scrollIntoView(e){this.#e.scrollIntoView(e)}#n=new Map;async addEventListener(e,t,n){let r=typeof n==`boolean`?{capture:n}:n||{};e===`wheel`&&(r={...r,passive:!0});let i=[`click`,`dblclick`,`contextmenu`,`mousedown`,`mouseup`,`mousemove`,`mouseover`,`mouseleave`,`pointercancel`,`pointerdown`,`pointerenter`,`pointerleave`,`pointermove`,`pointerout`,`pointerover`,`pointerup`,`scroll`,`scrollend`,`wheel`],a=[`keydown`,`keyup`,`keypress`],o=N(),s=e=>e instanceof MouseEvent?{type:e.type,clientX:e.clientX,clientY:e.clientY,button:e.button,buttons:e.buttons,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:e instanceof KeyboardEvent?{type:e.type,key:e.key,code:e.code,repeat:e.repeat,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:{type:e.type};if(i.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{t(s(e))},options:r};return this.#n.set(o,n),Z.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}if(a.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{let n=0;try{n=crypto.getRandomValues(new Uint32Array(1))[0]/100%100}catch{}setTimeout(()=>{t(s(e))},n)},options:r};return this.#n.set(o,n),Z.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}throw Error(`Event listener of type '${e}' is not allowed for security reasons.`)}removeEventListener(e,t,n){let r=this.#n.get(t);if(r){r.eventTarget.removeEventListener(r.type,r.listener,r.options);let e=Z.indexOf(r);e!==-1&&Z.splice(e,1),this.#n.delete(t)}}matches(e){return this.#e.matches(e)}},va=class extends _a{__classType=`REMOTE_REQUIRED`;constructor(e,t=``){super(e.documentElement,t,e)}createElement(e){return It.includes(e.toLowerCase())||(console.warn(`Creation of <${e}> elements is restricted. Creating a <div> instead.`),e=`div`),e.toLowerCase()===`a`&&console.warn(`<a> can be created but href attribute cannot be set directly for security reasons. Use .createAnchorElement(href: string) to create safe anchor elements.`),new _a(document.createElement(e),this.pluginName)}createAnchorElement(e){let t=document.createElement(`a`);try{let n=new URL(e);if(n.protocol!==`http:`&&n.protocol!==`https:`)throw Error(`Invalid protocol`);t.setAttribute(`href`,n.toString())}catch{console.warn(`Invalid URL provided for anchor element: ${e}. Setting href to '#' instead.`),t.setAttribute(`href`,`#`)}return new _a(t,this.pluginName)}},ya=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e=[]){this.#e=e}at(e){return this.#e.at(e)}length(){return this.#e.length}push(e){this.#e.push(e)}},ba=class{__classType=`REMOTE_REQUIRED`;#e;#t;#n;#r;constructor(e,t,n,r){this.#e=e,this.#t=t,this.#n=new ya(n),this.#r=new ya(r)}getType(){return this.#e}getTarget(){return this.#t}getAddedNodes(){return this.#n}getRemovedNodes(){return this.#r}},xa=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e,t=``){this.#e=new MutationObserver(n=>{let r=n.flatMap(e=>{let n=e.target.nodeType===Node.ELEMENT_NODE?e.target:e.target.parentElement;if(!n)return[];let r=e=>{let n=[];return e.forEach(e=>{e instanceof HTMLElement&&n.push(new _a(e,t))}),n};return[{type:e.type,target:new _a(n,t),addedNodes:r(e.addedNodes),removedNodes:r(e.removedNodes)}]}),i=new ya([]);for(let e of r)i.push(new ba(e.type,e.target,e.addedNodes,e.removedNodes));e(i)})}observe(e,t){let n=N();e.setAttribute(`x-identifier`,n);let r=document.querySelector(`[x-identifier="${n}"]`);r&&(this.#e.observe(r,t),e.setAttribute(`x-identifier`,``))}disconnect(){this.#e.disconnect()}},Sa=(e,t)=>()=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)},Ca=e=>{let t=O.findIndex(t=>t.id===e);t!==-1&&O.splice(t,1)},wa=e=>{for(let t=O.length-1;t>=0;t--)O[t].pluginName===e&&O.splice(t,1)},Ta=new Map;function Ea(e){let t=Ta.get(e);if(t)return t;let n=Q.findIndex(t=>t.name===e);if(n===-1)return Promise.resolve();let[r]=Q.splice(n,1),i=Da(r).finally(()=>Ta.delete(e));return Ta.set(e,i),i}async function Da(e){let t=e.name,n=e.lifetime.close();if(n.length){let e=[];for(let r of n)try{let t=r();t instanceof Promise&&e.push(t)}catch(e){console.error(`Error in unload callback for plugin ${t}:`,e)}e.length>0&&await Promise.any([Promise.allSettled(e),it(1e3)])}for(let e=Z.length-1;e>=0;e--){let n=Z[e];n.pluginName===t&&(n.eventTarget.removeEventListener(n.type,n.listener,n.options),Z.splice(e,1))}try{e?.host?.terminate()}catch(e){console.error(`Error terminating plugin ${t}:`,e)}Tn(t)}var Oa=`cache/plugin-permissions/state.json`,ka=!1,Aa=e=>new Promise(t=>{let n=!1,r,i=()=>{n||(n=!0,r?.(),e.removeEventListener(`abort`,i),t())};e.addEventListener(`abort`,i),r=oe.subscribe(ne(`plugin-permission-wait-alert`,e=>{e.type===`none`&&i()})),n&&r()}),ja=Ae({read:()=>Ot(Oa),write:e=>kt(Oa,e),remove:()=>Mt(Oa),prompt:async e=>{let{default:t}=await o(async()=>{let{default:e}=await import(`./PluginPermissionDialog-C6x9NTUk.js`);return{default:e}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16])),{default:n}=await o(async()=>{let{default:e}=await import(`./GuardedRoot-CJj_wde0.js`);return{default:e}},__vite__mapDeps([17,18,1,2,3,12,9,5,4,8]));if(await Aa(e.signal),e.signal.aborted)return null;ka=!0,Fa();try{return await new Promise(r=>{let i=!1,a=e=>{i||(i=!0,mn(null),r(e),setTimeout(()=>{s(o)},300))},o=c(n,{target:document.body,props:{component:t,props:{prompt:e,onDone:a},where:`plugin-permission`,onfail:()=>{i||(i=!0,mn(null),r(null))},ondismiss:()=>{s(o)}}});mn(()=>a(null))})}finally{mn(null),ka=!1,Fa()}},onDenied:e=>$e(y.pluginPermissionDenyGuide.replace(`{}`,e.join(`", "`)))});typeof window<`u`&&window.addEventListener(`pagehide`,()=>ja.cancelAll());var Ma=!1,Na=!1;function Pa(e){e.style.zIndex=Ma||ka?`40`:`1000`}function Fa(){for(let e of z)Pa(e)}function Ia(){Na||(Na=!0,oe.subscribe(ne(`plugin-alert-layer`,e=>{Ma=e.type!==`none`;for(let e of z)Pa(e)})))}async function La(){await ja.resetAll()}async function Ra(e){let t=A.db.plugins?.find(t=>t.name===e);t?.script&&await ja.resetScript(await at(new TextEncoder().encode(t.script)))}var za=[`risuai.xyz`,`risuai.net`,`sionyw.com`],Ba=[`x-api-key`,`authorization`,`proxy-authorization`],Va=(e,t,n)=>{let a=co(),o=je(t.script,at),s=async(e,n=!1)=>ja.request(t.name,await o(),e,n),c=async()=>{let e=A.db.characters?.[M()];return await xr(await na(e&&i(e)))},l=e=>{a.setChar(aa(e,A.db.characters?.[Ke(e?.chaId)]))},u=e=>({...e??{},...e?.logCategory?{}:{logCategory:`other`,logSource:`plugin`},logPlugin:t.name}),d=Wr(),f=dt(),p=!1,m=new Set,h=new Set;return{risuFetch:(e,t)=>{console.error(`[DEPRECATION WARNING] risuFetch is deprecated and will be removed in future versions. Please use nativeFetch instead.`);for(let t of za)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)Ba.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to only work with nativeFetch.`);return zr(f,()=>a.risuFetch(e,u(t)))},nativeFetch:(e,t)=>{for(let t of za)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)Ba.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to use server-side approch with write-only api access in the future for better security.`);let r=d.active()>0;return zr(f,()=>a.nativeFetch(e,u(t))).then(Se).then(Ce).then(e=>d.track(e,r))},getChar:c,setChar:l,addProvider:(e,i,a)=>{if(n.closed)return;console.warn(`[WARN] addProvider is a powerful API that can potentially be unsafe if used incorrectly. addProvider's functionality might be limited or changed in future updates to ensure security. please use other APIs if possible.`);let o=r(L);o.push(e);let c=async(e,n)=>await s(`provider`,`periodically`)?(e.mode=`v3`,l(e,n)):{success:!1,content:`Provider permission denied for plugin '${t.name}'`},l=Rr(i,d,f);R.providers.set(e,c),R.providerOptions.set(e,a??{}),L.set(o);let u={id:`pluginmodel:::${e}`,name:a?.model?.name??e,shortName:a?.model?.shortName??e,fullName:a?.model?.fullName??e,internalID:a?.model?.internalID??`pluginmodel:::${e}`,provider:Tt.AsIs,format:wt.Plugin,flags:a?.model?.flags??[Et.hasFullSystemPrompt],parameters:a?.model?.parameters??[`temperature`,`top_p`,`frequency_penalty`,`presence_penalty`,`repetition_penalty`,`min_p`,`top_a`,`top_k`,`thinking_tokens`],tokenizer:a?.model?.tokenizer??Dt.Unknown};gt.push(u),n.add(()=>{let t=R.providers.get(e);(t===c||t===void 0)&&(R.providers.delete(e),R.providerOptions.delete(e));let n=r(L),i=n.indexOf(e);i!==-1&&(n.splice(i,1),L.set(n));let a=gt.indexOf(u);a!==-1&&gt.splice(a,1)})},addTTSPreprocessor:async e=>{we(e),n.add(()=>ge(e))},addTTSPostprocessor:async e=>{fe(e),n.add(()=>de(e))},addRisuScriptHandler:(e,t)=>{n.closed||(a.addRisuScriptHandler(e,t),n.add(()=>a.removeRisuScriptHandler(e,t)))},removeRisuScriptHandler:a.removeRisuScriptHandler,addRisuReplacer:async(e,t)=>{await s(`replacer`,`periodically`)&&(n.closed||(a.addRisuReplacer(e,t),n.add(()=>a.removeRisuReplacer(e,t))))},removeRisuReplacer:a.removeRisuReplacer,addRisuChatListener:async(e,t)=>{await s(`replacer`,`periodically`)&&(n.closed||(a.addRisuChatListener(e,t),n.add(()=>a.removeRisuChatListener(e,t))))},removeRisuChatListener:a.removeRisuChatListener,setDatabaseLite:e=>{if(e&&Object.hasOwn(e,`plugins`)){let t={...e};return delete t.plugins,a.setDatabaseLite(t)}return a.setDatabaseLite(e)},setDatabase:a.setDatabase,loadPlugins:a.loadPlugins,readImage:a.readImage,readInlay:async e=>await s(`inlay`,`periodically`)?await Me(e):null,createInlay:async(e,t)=>{if(!await s(`inlay`,`periodically`))return null;let n=typeof e==`object`&&!!e&&!(e instanceof Uint8Array)&&!(e instanceof ArrayBuffer)&&!ArrayBuffer.isView(e)&&!(typeof Blob<`u`&&e instanceof Blob)&&`data`in e,r=n?e.data:e,i=(n?e.name:void 0)??t?.name,a=(n?e.ext:void 0)??t?.ext,o,c;if(r instanceof Uint8Array)o=r;else if(r instanceof ArrayBuffer)o=new Uint8Array(r);else if(ArrayBuffer.isView(r))o=new Uint8Array(r.buffer,r.byteOffset,r.byteLength);else if(typeof Blob<`u`&&r instanceof Blob)o=new Uint8Array(await r.arrayBuffer()),r.type&&r.type.includes(`/`)&&(c=r.type.split(`/`)[1]?.split(`;`)[0]?.toLowerCase());else if(typeof r==`string`){let e=/^data:([^;,]+);base64,(.*)$/i.exec(r),t=e?e[2]:r;e?.[1]?.includes(`/`)&&(c=e[1].split(`/`)[1]?.toLowerCase());let n=atob(t);o=new Uint8Array(n.length);for(let e=0;e<n.length;e++)o[e]=n.charCodeAt(e)}else throw Error(`createInlay: unsupported data type`);c===`jpeg`&&(c=`jpg`);let l=(a?.replace(/^\./,``)||c||`png`).toLowerCase(),u=i&&i.includes(`.`)?i:`${i||`inlay`}.${l}`;return await Ne({name:u,data:o})},saveAsset:a.saveAsset,getDatabase:async(e=`all`)=>{if(!await s(`db`,`periodically`))return null;let n=A.db,r={};for(let t of $)(e===`all`||e.includes(t))&&(r[t]=i(n[t]));return await sa(r),await Sr(r),`pluginCustomStorage`in r&&(pa(t)?r[ua]=await Ii():Ha.has(t.name)||(Ha.add(t.name),console.warn(`[RisuAI Plugin: ${t.name}] getDatabase() returns an empty pluginCustomStorage on PocketRisu. Read other plugins' values with pluginStorage.getItem(key), or allow full storage access for this plugin in Settings > Plugins. See docs/en/plugin-storage.md.`))),r},installPlugin:uo,changeColorScheme:e=>{ot(e)},setColorScheme:e=>{for(let t of[`bgcolor`,`darkbg`,`borderc`,`selected`,`draculared`,`textcolor`,`textcolor2`,`darkBorderc`,`darkbutton`,`type`])if(typeof e[t]!=`string`)throw Error(`Invalid color scheme: missing or invalid '${t}'`);if(e.type!==`light`&&e.type!==`dark`)throw Error(`Invalid color scheme type: must be "light" or "dark"`);let t=A.db;t.colorSchemeName=`custom`,t.colorScheme=e,ct()},getColorScheme:()=>{let e=A.db;return{name:e.colorSchemeName,scheme:i(e.colorScheme)}},changeTextTheme:e=>{if(![`standard`,`highcontrast`].includes(e))throw Error(`Invalid text theme: ${e}`);let t=A.db;t.textTheme=e,lt()},setCustomTextTheme:e=>{for(let t of[`FontColorStandard`,`FontColorBold`,`FontColorItalic`,`FontColorItalicBold`,`FontColorQuote1`,`FontColorQuote2`])if(typeof e[t]!=`string`)throw Error(`Invalid text theme: missing or invalid '${t}'`);let t=A.db;t.textTheme=`custom`,t.customTextTheme=e,lt()},getTextTheme:()=>{let e=A.db;return{name:e.textTheme,customTheme:i(e.customTextTheme)}},getArg:a.getArg,setArg:a.setArg,getArgument:async e=>{let n=P();for(let r of n.plugins)if(r.name===t.name)return r.realArg[e]},setArgument:async(e,n)=>{let r=P();for(let i of r.plugins)i.name===t.name&&(i.realArg[e]=n)},getCharacterFromIndex:async e=>{let t=A.db,n=Object.keys(t.characters)[e];return n?await xr(await na(i(t.characters[n]))):null},setCharacterToIndex:(e,t)=>{let n=A.db,r=Object.keys(n.characters)[e];r&&Ar(Number(r),aa(t,n.characters[r]))},getChatFromIndex:async(e,t)=>{let n=A.db,r=Object.keys(n.characters)[e];if(r){let e=n.characters[r].chats?.[t];if(e)return e._placeholder?e.id?await Cr(n.characters[r].chaId,t,i(e)):null:i(e)}return null},parseRisuChat:async(e,t)=>{let n=A.db.characters[M()];if(!n)throw Error(`No character selected`);let r=n.chats?.[Ue(n)];if(!r)throw Error(`No active chat found`);let i=t?.messageIndex??-1;if(!Number.isInteger(i)||i<-1||i>=r.message.length)throw Error(`Invalid messageIndex: ${i}`);let a=t?.role,o={...a?{chatRole:a}:{},...t?.cbsConditions??{}},s=ke(e??``,{chara:n,chatID:i,role:a,runVar:t?.runVar,rmVar:t?.rmVar,tokenizeAccurate:t?.tokenizeAccurate,cbsConditions:o});return t?.processRegex?(await De(n,s,`editprocess`,i,o)).data:s},setChatToIndex:async(e,t,n)=>{let r=A.db,i=Object.keys(r.characters)[e];i&&await Lr(Number(i),t,n)},getCurrentCharacterIndex:()=>M(),getCurrentChatIndex:()=>{let e=A.db,t=M(),n=Ue(e.characters?.[t]);return typeof n==`number`?n:-1},getDeactivatedCharacterIds:async()=>await s(`db`,`periodically`)?(A.db.nodeOnlyArchivedCharacters??[]).filter(e=>e?.chaId&&!e.trashedAt).map(e=>e.chaId):null,getCurrentLorebookEntries:()=>{let e=M(),t=A.db.characters[e];if(!t)return[];let n=Ue(t),r=t.globalLore??[],a=t.chats?.[n]?.localLore??[],o=Ge(e,()=>ve(),n);return i(r.concat(a).concat(o))},getCharacter:c,setCharacter:l,showContainer:(n=`fullscreen`)=>{let r=an(e);switch(e.style.display=`block`,n){case`fullscreen`:e.parentElement!==document.body&&document.body.appendChild(e),e.style.position=`fixed`,e.style.top=`0`,e.style.left=`0`,e.style.width=`100%`,e.style.height=`100%`,e.style.border=`none`,on(e,r),dn(e,()=>Ka.schedule(t.name)),Ka.cancel(t.name),Ia(),Pa(e);break;default:return}},hideContainer:()=>{ln(e)},getRootDocument:async()=>await s(`mainDom`)?new va(document,t.name):null,registerSetting:(e,r,i=``,a=`none`,o)=>{if(a!==`html`&&a!==`img`&&a!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof e!=`string`||e.trim()===``)throw Error(`name must be a non-empty string`);if(n.closed)return null;let s=o||N(),c={id:s,name:e,icon:i,iconType:a,callback:()=>{try{let e=r();e&&typeof e.then==`function`&&Promise.resolve(e).catch(e=>{console.error(`[RisuAI Plugin: ${t.name}] Setting menu callback failed:`,e)})}catch(e){console.error(`[RisuAI Plugin: ${t.name}] Setting menu callback threw:`,e)}},pluginName:t.name},l=re.findIndex(e=>e.id===s);return l===-1?re.push(c):re[l]=c,m.has(s)||(m.add(s),n.add(Sa(s,re))),{id:s}},registerBodyIntercepter:async e=>{if(await s(`replacer`)===!1||n.closed)return null;let t=N();return ce.push({id:t,callback:e}),n.add(()=>{let e=ce.findIndex(e=>e.id===t);e!==-1&&ce.splice(e,1)}),{id:t}},unregisterBodyIntercepter:e=>{let t=ce.findIndex(t=>t.id===e);t!==-1&&ce.splice(t,1)},registerButton:(e,r)=>{if(n.closed)return null;let{name:i,icon:a,iconType:o,location:s,id:c}=e;if(s||=`action`,o!==`html`&&o!==`img`&&o!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof i!=`string`||i.trim()===``)throw Error(`name must be a non-empty string`);if(typeof a!=`string`)throw Error(`icon must be a string`);let l=c||N(),u={name:i,icon:a,iconType:o,callback:()=>{try{let e=r();e&&typeof e.then==`function`&&Promise.resolve(e).catch(e=>{console.error(`[RisuAI Plugin: ${t.name}] Button callback failed:`,e)})}catch(e){console.error(`[RisuAI Plugin: ${t.name}] Button callback threw:`,e)}},id:l,pluginName:t.name},d=[D,te,ie];for(let e of d){let t=e.findIndex(e=>e.id===l);if(t!==-1)return e[t]=u,h.has(l)||(h.add(l),n.add(Sa(l,e))),{id:l}}switch(s){case`action`:D.push(u),h.has(u.id)||(h.add(u.id),n.add(Sa(u.id,D)));break;case`hamburger`:te.push(u),h.has(u.id)||(h.add(u.id),n.add(Sa(u.id,te)));break;case`chat`:ie.push(u),h.has(u.id)||(h.add(u.id),n.add(Sa(u.id,ie)));break;default:throw Error(`Invalid location for button`)}return{id:l}},setChatPanel:(e,r={})=>{if(n.closed)return null;let i=r.id||`${t.name}:default`;if(e===null||e===``)return Ca(i),{id:i};if(typeof e!=`string`)throw Error(`content must be a string or null`);let a={id:i,pluginName:t.name,html:_e.sanitize(e),className:typeof r.className==`string`?_e.sanitize(r.className,{ALLOWED_TAGS:[],ALLOWED_ATTR:[]}):void 0},o=O.findIndex(e=>e.id===i);return o===-1?O.push(a):O[o]=a,p||(p=!0,n.add(()=>wa(t.name))),{id:i}},registerMCP:Ee,unregisterMCP:be,unregisterUIPart:e=>{let t=t=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)};t(re),t(D),t(te),t(ie),Ca(e)},log:e=>{},createMutationObserver(e){let r=new xa(e,t.name);return n.add(()=>{r.disconnect()}),r},onUnload:e=>{n.closed||n.add(e)},getFetchLogs:async()=>await s(`fetchLogs`)?(await xt()).map(e=>({url:Gr(e.url),body:e.requestBody??``,status:e.status,response:e.responseBody,timestamp:e.timestamp})):null,alert:e=>et(e),alertConfirm:e=>Qe(e),alertError:e=>F(e),getRuntimeInfo:()=>({apiVersion:`3.0`,platform:`web`,saveMethod:j.isAccount?`account`:`local`}),getLocalPluginStorage:()=>new zt(t.name),checkCharOrder:St,requestPluginPermission:e=>s(e===`createInlay`?`inlay`:e),_getOldKeys:()=>Object.keys(a),_getPropertiesForInitialization:()=>{let e={apiVersion:`3.0`,apiVersionCompatibleWith:[`3.0`]};return e.list=Object.keys(e),e},_getPluginStorage:async e=>await yi(e)??null,_setPluginStorage:async(e,n)=>{try{await Ci(e,n)}catch(n){return console.error(`[RisuAI Plugin: ${t.name}] pluginStorage.setItem("${e}") failed`,n),!1}Pt(`save`,e,t.name)},_removePluginStorage:async e=>{await wi(e),Nt(`save`,e)},_clearPluginStorage:async()=>{await Ti(),Ft(`save`)},_keyPluginStorage:Di,_keysPluginStorage:Ei,_lengthPluginStorage:Oi,_getSafeLocalStorage:a.safeLocalStorage.getItem,_setSafeLocalStorage:(e,n)=>{a.safeLocalStorage.setItem(e,n),Pt(`local`,e,t.name)},_removeSafeLocalStorage:e=>{a.safeLocalStorage.removeItem(e),Nt(`local`,e)},_clearSafeLocalStorage:()=>{a.safeLocalStorage.clear(),Ft(`local`)},_keySafeLocalStorage:e=>a.safeLocalStorage.key(e),_keysSafeLocalStorage:a.safeLocalStorage.keys,_lengthSafeLocalStorage:()=>a.safeLocalStorage.length,searchTranslationCache:async e=>xe(e),getTranslationCache:async e=>Te(e),_getAliases:()=>({pluginStorage:{getItem:`_getPluginStorage`,setItem:`_setPluginStorage`,removeItem:`_removePluginStorage`,clear:`_clearPluginStorage`,key:`_keyPluginStorage`,keys:`_keysPluginStorage`,length:`_lengthPluginStorage`},safeLocalStorage:{getItem:`_getSafeLocalStorage`,setItem:`_setSafeLocalStorage`,removeItem:`_removeSafeLocalStorage`,clear:`_clearSafeLocalStorage`,key:`_keySafeLocalStorage`,keys:`_keysSafeLocalStorage`,length:`_lengthSafeLocalStorage`}}),runLLMModel:async e=>pe({formated:e.messages,bias:{},staticModel:e.staticModel,blockPlugins:!e.allowPlugins},e.mode,e.abortSignal??null),sendChat:async e=>{if(!await s(`sendChat`))return!1;if(typeof e!=`string`)throw Error(`Message must be a string`);let t=r(k),n=A.db.characters[t];if(!n)throw Error(`No character selected`);let i=n.chats[n.chatPage];if(!i)throw Error(`No active chat found`);let a=ze(i.id);if(He(a))throw Error(`A chat is already in progress`);let o=Ht(i,`model`);if(o&&ut(o).id.startsWith(`pluginmodel:::`))throw Error(`Sending chat with plugin-based model is currently blocked`);e&&i.message.push({role:`user`,data:e,time:Date.now()});let c=new AbortController;Le(a,c);try{await le(-1,{signal:c.signal,target:{chaId:n.chaId,chatId:i.id},targetIndex:{charIndex:t,chatIndex:n.chatPage},toggles:ye()})}finally{Re(a,{controller:c})}return!0},addPluginChannelListener:(e,r)=>{ga.set(t.name+e,r),n.add(()=>{ga.delete(t.name+e)})},postPluginChannelMessage:(e,n,r)=>{let i=t.name,a=A.db.plugins.find(t=>t.name===e);if(!a){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to non-existent plugin '${e}' on channel '${n}'.`);return}if(!a.allowedIPC?.includes(i)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but receiver plugin does not allow IPC communication from this plugin. declare //@allowed-ipc ${i} in the reciver plugin script to allow IPC communication.`);return}if(!t.allowedIPC?.includes(a.name)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but the sender plugin does not allow IPC communication to this plugin. declare //@allowed-ipc ${a.name} in the sender plugin script to allow IPC communication.`);return}let o=ga.get(e+n);o&&o(r,{sender:i,channel:n})},saveSecretHeader:async(e,n)=>{console.warn(`[RisuAI Plugin: ${t.name}] saveServerSecret is not implemented yet. This API is intended for securely storing sensitive information like API keys with write-only access for plugins. Please avoid using this API until it is implemented.`)},downloadFile:async(e,t,n)=>{let r=((typeof e==`string`?e.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);if(t instanceof Blob)await I(r,t);else if(typeof t==`string`)await I(r,new Blob([t],{type:n||`text/plain;charset=utf-8`}));else if(t instanceof ArrayBuffer)await I(r,new Blob([t],{type:n||`application/octet-stream`}));else if(ArrayBuffer.isView(t)){let e=new Uint8Array(new Uint8Array(t.buffer,t.byteOffset,t.byteLength));await I(r,new Blob([e],{type:n||`application/octet-stream`}))}else throw Error(`Invalid data for downloadFile`);return!0}}},Q=[],Ha=new Set,Ua=0;async function Wa(e){let t=++Ua;if(await Promise.all([...Ta.values(),...[...Q].map(e=>Ea(e.name))]),t!==Ua)return;for(let e of Z)e.eventTarget.removeEventListener(e.type,e.listener,e.options);Z.length=0;let n=mt();if(n&&e.length>1){for(let n=0;n<e.length;n+=3){if(t!==Ua)return;let r=e.slice(n,n+3);await Promise.all(r.map(async e=>{try{await qa(e)}catch(t){console.error(`[plugin] failed to start`,e.name,t)}}))}return}let r=performance.now(),i=0;for(let a of e){let e=(a.script?.length??0)*2;if(!n&&i&&(i+e>2097152||performance.now()-r>=8)&&(await Vt(),r=performance.now(),i=0),t!==Ua)return;i+=e;try{await qa(a)}catch(e){console.error(`[plugin] failed to start`,a.name,e)}}}async function Ga(e){let t=Ua;await Ea(e.name),t===Ua&&await qa(e)}var Ka=Hi({live:()=>[...r(Be).values()].some(e=>e.kind===`live`),busy:e=>Q.find(t=>t.name===e)?.host?.busy()??!1,restart:async e=>{let t=A.db.plugins?.find(t=>t.name===e);t&&t.enabled!==!1&&Q.some(t=>t.name===e)&&(console.warn(`[RisuAI Plugin: ${e}] Restarting after the back key hid its screen.`),await Ga(t))}});async function qa(e){if(Q.find(t=>t.name===e.name))return;let t=Cn(e.name,String(e.version??`3.0`),(e.script?.length??0)*2),n=document.createElement(`iframe`);n.style.display=`none`,document.body.appendChild(n);let r=new Oe,i=new Nn(Va(n,{...e},r),e.name);Q.push({name:e.name,lifetime:r,host:i});try{if(i.run(n,e.script),mt()&&await new Promise(e=>{let t=()=>{clearTimeout(r),n.removeEventListener(`load`,t),e()},r=setTimeout(t,1200);n.addEventListener(`load`,t)}),r.closed)return;B(e.name,t)}catch(n){throw B(e.name,t,n),r.closed||await Ea(e.name),n}}function Ja(e){let t=0;for(let n of Z)n.pluginName===e&&t++;let n=Q.find(t=>t.name===e)?.host?.getRuntimeStats();return{listeners:t,liveInstances:n?.liveInstances??0,pendingCallbacks:n?.pendingCallbacks??0,callsInFlight:n?.callsInFlight??0,activeStreams:n?.activeStreams??0}}globalThis.__debugV3Plugin=(e,t=``)=>{if(e instanceof Function&&(e=`(${e.toString()})()`),t===``)return Q[0].host.executeInIframe(e);let n=Q.find(e=>e.name===t);if(!n)throw Error(`Plugin ${t} not found.`);return n.host.executeInIframe(e)},a();async function Ya(e){let{transform:t}=await o(async()=>{let{transform:e}=await import(`./esm-ChfxKITG.js`);return{transform:e}},__vite__mapDeps([19,5]));return t(e,{transforms:[`typescript`]}).code}var Xa=e=>e?.logCategory?e:{...e,logCategory:`other`,logSource:`plugin`},Za=(e,t)=>{let n=e.split(`.`).map(Number),r=t.split(`.`).map(Number),i=Math.max(n.length,r.length);for(let e=0;e<i;e++){let t=n[e]||0,i=r[e]||0;if(t>i)return 1;if(t<i)return-1}return 0},Qa=new Map,$a=async e=>{try{if(!e.updateURL)return;if(Qa.has(e.name)){let t=Qa.get(e.name);if(Za(t.version,e.versionOfPlugin||`0.0.0`)===1)return t}let t=await fetch(e.updateURL,{method:`GET`,headers:{Range:`bytes=0-512`}});if(t.status>=200&&t.status<300){let n=(await t.text()).match(/\/\/@version\s+([^\s]+)/);if(n&&n[1]){let t=n[1].trim();if(Za(t,e.versionOfPlugin||`0.0.0`)===1)return Qa.set(e.name,{version:t,updateURL:e.updateURL}),{version:t,updateURL:e.updateURL}}}}catch(e){console.warn(`Failed to check plugin update:`,e)}};async function eo(e){try{if(!e.updateURL)return!1;let t=await fetch(e.updateURL);if(t.status>=200&&t.status<300)return await no(await t.text(),{isUpdate:!0,originalPluginName:e.name}),!0;F(`Plugin update failed (${e.name}): HTTP ${t.status} ${t.statusText||``}`.trim())}catch(t){console.error(`Failed to update plugin:`,t);let n=t instanceof Error?t.message:String(t);F(`Plugin update failed (${e.name}): ${n}`)}return!1}function to(e,t){return Array.isArray(e)&&Array.isArray(t)?e.length===t.length&&e.every((e,n)=>e===t[n]):e===t}async function no(e=null,t={}){try{let n=``,r=P(),i=t.isUpdate||!1,a=t.originalPluginName||``,o=t.isTypescript||!1;if(e)n=e;else{let e=await tt([`js`,`ts`]);if(!e||e.length===0)return;await ro(e);return}let s=n.replace(/\r\n?/g,`
`).split(`
`),c=``;for(let e of s)if(e.startsWith(`//@name`)){c=e.slice(7).trim();break}let l=e=>{t.isHotReload?console.error(`Hot-reload plugin "${c}" error: ${e}`):F(e)},u,d={},f={},p={},m=[],h=``,g=``,_=`2.0`,v=[],b=[];for(let e of s){if(e.startsWith(`//@name`)){let t=e.slice(7).trim();if(t===``){l(`plugin name must be longer than 0, did you put it correctly?`);return}c=t}if(e.startsWith(`//@api`)){let t=e.slice(6).trim().split(/\s+/).filter(Boolean);v.push(...t);let n=[`2.0`,`2.1`,`3.0`];for(let e of t)if(n.includes(e)){_=e;break}else console.warn(`Plugin API version "${e}" is not supported.`)}if(e.startsWith(`//@display-name`)){let t=e.slice(16).trim();if(t===``){l(`plugin display name must be longer than 0, did you put it correctly?`);return}u=t}if(e.startsWith(`//@link`)){let t=(e.split(/\s+/)[1]??``).trim();if(!t||t===``){l(`plugin link is empty, did you put it correctly?`);return}if(!t.startsWith(`https`)){l(`plugin link must start with https, did you check it?`);return}let n=e.split(` `).slice(2).join(` `).trim();n===``?m.push({link:t,hoverText:void 0}):m.push({link:t,hoverText:n||void 0})}if(e.startsWith(`//@risu-arg`)||e.startsWith(`//@arg`)){let t=e.trim().split(` `);if(t.length<3){l(`plugin argument is incorrect, did you put space in argument name?`);return}let n=t[1];if(t[2]!==`int`&&t[2]!==`string`){l(`plugin argument type is "${t[2]}", which is an unknown type.`);return}if(t[2]===`int`?(d[n]=`int`,f[n]=0):t[2]===`string`&&(d[n]=`string`,f[n]=``),t.length>3){let e={},r=t.slice(3).join(` `).replace(/{{(.+?)(::?(.+?))?}}/g,(t,n,r,i)=>(e[n]=i||`1`,``)).trim();r&&(e.description=r),p[n]=e}}if(e.startsWith(`//@update-url`)){h=e.split(` `)[1];try{if(new URL(h).protocol!==`https:`){l(`plugin update URL must start with https, did you put it correctly?`);return}}catch{l(`plugin update URL is not a valid URL, did you put it correctly?`);return}}if(e.startsWith(`//@version`)){g=e.split(` `).slice(1).join(` `).trim();let t=n.indexOf(`//@version`);if(new TextEncoder().encode(n.slice(0,t)+e).length>500){l(`plugin version declaration must be within the first 512 Bytes of the file for proper parsing. move //@version line to the top of the file.`);return}}if(e.startsWith(`//@allowed-ipc`)){let t=e.trim().split(` `);if(t.length<2){l(`plugin allowed IPC declaration is incorrect, did you put space after //@allowed-ipc?`);return}let n=t.slice(1);b.push(...n)}}if(c.length===0){l(`plugin name not found, did you put it correctly?`);return}if(h&&g.length===0){l(`plugin version not found, did you put it correctly? It is required when update URL is provided.`);return}if(g&&Za(g,`0.0.1`)===-1){l(`plugin version must be at least 0.0.1`);return}if(o)try{n=await Ya(n)}catch(e){l(`Failed to transpile TypeScript code: `+(e instanceof Error?e.message:String(e)));return}if(v.length>0&&!v.some(e=>[`2.0`,`2.1`,`3.0`].includes(e))){l(`Unsupported plugin API version (${v.join(`, `)}). Supported versions: 3.0, 2.1, 2.0.`);return}let x=`2.1`;if(_===`2.1`){if(!A.db.allowV21Plugin){l(`This plugin requires API version 2.1. Enable "Allow API 2.1 plugins" in Plugin settings, or update the plugin to API 3.0.`);return}let e=await qt(n);if(!e.isSafe){for(se.errors=e.errors,se.open=!0;se.open;)await it(100);if(se.errors.length>0)return}x=`2.1`}else if(_===`2.0`){if(!A.db.allowV2Plugin){l(`This plugin has no //@api header or specifies API version 2.0. Enable "Allow API 2.0 plugins" in Plugin settings, or update the plugin to API 3.0.`);return}x=2}else _===`3.0`&&(x=`3.0`);if(x!==`3.0`&&t.isHotReload){l(`Only API version 3.0 plugins can be hot-reloaded.`);return}let S={name:c,script:n,realArg:f,arguments:d,displayName:u,version:x,customLink:m,argMeta:p,versionOfPlugin:g,updateURL:h,allowedIPC:b,enabled:!0};r.plugins??=[];let C=r.plugins.findIndex(e=>e.name===S.name),w=C===-1?void 0:r.plugins[C];if(a&&a!==S.name){l(`When updating plugin "${a}", the plugin name cannot be changed to "${S.name}". Please keep the original name to update.`);return}if(!i&&C!==-1&&!await Qe(y.duplicatePluginFoundUpdateIt))return`skipped`;if(C!==-1){S.folderId=w.folderId,S.nodeOnlyFullStorageAccess=w.nodeOnlyFullStorageAccess;for(let e of Object.keys(d))to(w.arguments?.[e],d[e])&&w.realArg&&e in w.realArg&&(f[e]=w.realArg[e]);i&&(S.enabled=w.enabled??!0),r.plugins[C]=S}else(!i||t.isHotReload)&&r.plugins.push(S);return t.isHotReload&&!ae.includes(S.name)&&ae.push(S.name),Ye(r),_t(),i&&w?.version===`3.0`&&x===`3.0`?await Ga(S):so(),!0}catch(e){console.error(e);let t=e instanceof Error?e.message:String(e);F(t?`${y.errors.noData}\n${t}`:y.errors.noData)}}async function ro(e){return he(e,async e=>{let t=await no(Buffer.from(e.data).toString(`utf-8`).replace(/^﻿/gm,``),{isTypescript:e.name.endsWith(`.ts`)});return t===`skipped`?`skipped`:t===!0})}var io=!1,ao=null;function oo(){for(let e of r(Be).values())if(e.kind===`live`)return!0;return!1}async function so(){if(oo())return ao||=(Ze(y.errors.pluginReloadAfterGeneration),new Promise(e=>{let t=null;t=Be.subscribe(ne(`plugin-reload-after-generation`,()=>{oo()||(queueMicrotask(()=>t?.()),ao=null,so().finally(e))}))})),ao;let e=P(),t=e.plugins.filter(t=>t.enabled&&(t.version===`3.0`||t.version===`2.1`||t.version===2&&e.allowV2Plugin)).map(e=>({...e,arguments:e.arguments?{...e.arguments}:e.arguments,realArg:e.realArg?{...e.realArg}:e.realArg})),n=t.filter(e=>e.version===2||e.version===`2.1`),r=t.filter(e=>e.version===`3.0`),i=!0;try{await Y(),n.length>0&&await Fi()}catch(e){i=!1,console.error(`[pluginStorage] init failed`,e)}i||n.length===0?(io=!1,await lo(n)):(io||(io=!0,F(y.pluginStorageV2PreloadFailed)),await lo([])),await Wa(r)}var $=[`characters`,`modules`,`enabledModules`,`moduleIntergration`,`pluginV2`,`personas`,`plugins`,`pluginCustomStorage`,`temperature`,`maxContext`,`maxResponse`,`frequencyPenalty`,`PresensePenalty`,`theme`,`textTheme`,`lineHeight`,`seperateModelsForAxModels`,`seperateModels`,`customCSS`,`guiHTML`,`colorSchemeName`,`selectedPersona`,`characterOrder`],co=()=>({risuFetch:(e,t)=>vt(e,Xa(t)),nativeFetch:(e,t)=>ht(e,Xa(t)),getArg:e=>{let t=P(),[n,r]=e.split(`::`);for(let e of t.plugins)if(e.name===n)return e.realArg[r]},getChar:()=>ra(Xe(M(),{snapshot:!0})),setChar:e=>{let t=P(),n=Ke(e?.chaId),r=t.characters[n],i=aa(e,r),a=Or(i,r);t.characters[n]=i,Ye(t),kr(t.characters[n]?.chaId??r?.chaId,a)},addProvider:(e,t,n)=>{let i=r(L);i.push(e),R.providers.set(e,t),R.providerOptions.set(e,n??{}),L.set(i)},addRisuScriptHandler:(e,t)=>{if(R[`edit`+e])R[`edit`+e].add(t);else throw`script handler named ${e} not found`},removeRisuScriptHandler:(e,t)=>{if(R[`edit`+e])R[`edit`+e].delete(t);else throw`script handler named ${e} not found`},addRisuReplacer:(e,t)=>{if(R[`replacer`+e])R[`replacer`+e].add(t);else throw`replacer handler named ${e} not found`},removeRisuReplacer:(e,t)=>{if(R[`replacer`+e])R[`replacer`+e].delete(t);else throw`replacer handler named ${e} not found`},addRisuChatListener:(e,t)=>{if(e===`output`)R.chatOutput.add(t);else throw`chat listener mode ${e} not found`},removeRisuChatListener:(e,t)=>{if(e===`output`)R.chatOutput.delete(t);else throw`chat listener mode ${e} not found`},onUnload:e=>{R.unload.add(e)},setArg:(e,t)=>{let n=P(),[r,i]=e.split(`::`);for(let e of n.plugins)e.name===r&&(e.realArg[i]=t)},safeGlobalThis:{},getSafeGlobalThis:()=>{if(Object.keys(globalThis.__pluginApis__.safeGlobalThis).length>0)return globalThis.__pluginApis__.safeGlobalThis;let e=Object.keys(globalThis),t={},n=[`console`,`TextEncoder`,`TextDecoder`,`URL`,`URLSearchParams`,`Blob`,`File`];for(let r of e)n.includes(r)&&(t[r]=globalThis[r]);return t.showDirectoryPicker=window.showDirectoryPicker,t.showSaveFilePicker=async e=>{let t=e?.suggestedName&&e.suggestedName.trim()||`download`,n=(e?.types?.[0]?.accept?Object.keys(e.types[0].accept)[0]:void 0)||`application/octet-stream`;return{kind:`file`,name:t,async createWritable(){let e=[],r=!1;return{async write(t){if(r)throw TypeError(`Writable stream is closed`);t&&typeof t==`object`&&`type`in t?t.type===`write`&&`data`in t&&e.push(t.data):e.push(t)},async close(){if(r)return;r=!0;let i=((typeof t==`string`?t.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);await I(i,new Blob(e,{type:n}))},async abort(){r=!0,e.length=0}}}}},t.downloadFile=(e,t,n)=>globalThis.__pluginApis__.downloadFile(e,t,n),t.DBState={db:yt(globalThis.__pluginApis__.getDatabase)},t.setInterval=(...e)=>globalThis.setInterval(...e),t.setTimeout=(...e)=>globalThis.setTimeout(...e),t.clearInterval=(...e)=>globalThis.clearInterval(...e),t.clearTimeout=(...e)=>globalThis.clearTimeout(...e),t.alert=globalThis.alert,t.confirm=globalThis.confirm,t.prompt=globalThis.prompt,t.innerWidth=window.innerWidth,t.innerHeight=window.innerHeight,t.getComputedStyle=window.getComputedStyle,t.navigator=window.navigator,t.localStorage=globalThis.__pluginApis__.safeLocalStorage,t.indexedDB=globalThis.__pluginApis__.safeIdbFactory,t.__pluginApis__=globalThis.__pluginApis__,t.Object=Object,t.Array=Array,t.String=String,t.Number=Number,t.Boolean=Boolean,t.Math=Math,t.Date=Date,t.RegExp=RegExp,t.Error=Error,t.Function=globalThis.__pluginApis__.SafeFunction,t.document=globalThis.__pluginApis__.safeDocument,t.addEventListener=(...e)=>{window.addEventListener(...e)},t.removeEventListener=(...e)=>{window.removeEventListener(...e)},t},safeLocalStorage:new Lt,safeIdbFactory:Rt,safeDocument:Bt,alertStore:{set:e=>{}},apiVersion:`2.1`,apiVersionCompatibleWith:[`2.0`,`2.1`],getDatabase:()=>{let e=A?.db;return e?new Proxy(e,{get(e,t){return t===`pluginCustomStorage`?da():typeof t==`string`&&$.includes(t)?e[t]:Li(t.toString())??void 0},set(e,t,n){if(typeof t==`string`&&ma(t,n))return!0;if(typeof t==`string`&&$.includes(t)){let r=t===`characters`?jr(n):null;return e[t]=la(t,n,e),r?.(),!0}return zi(t.toString(),n),!0},ownKeys(e){let t=Reflect.ownKeys(e).filter(e=>typeof e==`string`&&$.includes(e));return t.push(...Ei()),t},deleteProperty(e,t){return!1},getPrototypeOf(e){return Reflect.getPrototypeOf(e)}}):{}},pluginStorage:{getItem:e=>Li(e)||null,setItem:(e,t)=>{zi(e,t)},removeItem:e=>{Bi(e)},clear:()=>{Vi()},key:e=>Di(e),keys:()=>Ei(),length:()=>Oi()},setDatabaseLite:e=>{let t=P(),n=null;for(let r of Object.keys(e))ma(r,e[r])||($.includes(r)?(r===`characters`&&(n=jr(e[r])),t[r]=la(r,e[r],t)):zi(r,e[r]));A.db=t,n?.()},setDatabase:async e=>{let t=P(),n=null;for(let r of Object.keys(e))r===`plugins`?(console.warn(`[WARN] Plugin attempted to access plugin directly. this would be blocked in future versions. Instead, use the provided APIs to manage plugins. Attempting to handle plugin installation via plugin for new plugins in the provided database object.`),await ha(e.plugins,uo,{get:()=>t.plugins??[],set:e=>{t.plugins=e}})):ma(r,e[r])||($.includes(r)?(r===`characters`&&(n=jr(e[r])),t[r]=la(r,e[r],t)):zi(r,e[r]));st(t),n?.()},SafeFunction:new Proxy(Function,{construct(e,t){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}},apply(e,t,n){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}}}),loadPlugins:so,readImage:e=>{if(e.startsWith(`assets/`)&&(e=e.slice(7)),e.includes(`/`)||e.includes(`\\`))throw Error(`readImage path cannot contain '/' or '\\' for security reasons, except assets/ prefix.`);return nt(`assets/`+e)},saveAsset:e=>rt(e),downloadFile:async(e,t,n)=>{let r=((typeof e==`string`?e.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);if(t instanceof Blob)await I(r,t);else if(typeof t==`string`)await I(r,new Blob([t],{type:n||`text/plain;charset=utf-8`}));else if(t instanceof ArrayBuffer)await I(r,new Blob([t],{type:n||`application/octet-stream`}));else if(ArrayBuffer.isView(t)){let e=new Uint8Array(new Uint8Array(t.buffer,t.byteOffset,t.byteLength));await I(r,new Blob([e],{type:n||`application/octet-stream`}))}else throw Error(`Invalid data for downloadFile`);return!0}});async function lo(e){if(R.loaded){for(let e of R.unload)await e();R.providers.clear(),R.editdisplay.clear(),R.editoutput.clear(),R.editprocess.clear(),R.editinput.clear(),R.chatOutput.clear()}R.loaded=!0,globalThis.__pluginApis__=co();for(let t of e){mt()&&await new Promise(e=>setTimeout(e,16));let e=``,n=t.version||2,r=e=>(window.trustedTypes??{createPolicy:(e,t)=>t}).createPolicy(`plugin-policy`,{createScript:t=>`(async () => {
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
                    })();`}).createScript(e);if(n===`2.1`){let n=Cn(t.name,`2.1`,(t.script?.length??0)*2);e=(await qt(t.script)).modifiedCode;try{Function(r(e))(),B(t.name,n)}catch(e){B(t.name,n,e),console.error(e)}}else if(e=t.script,A.db.allowV2Plugin){let n=Cn(t.name,`2.0`,(t.script?.length??0)*2);try{Function(r(e))(),B(t.name,n)}catch(e){B(t.name,n,e),console.error(e)}console.warn(`Plugin 2.0 support is deprecated and disabled by default. Please update plugin "${t.name}" to API version 3.0`)}else console.warn(`Plugin 2.0 is disabled by default. Enable deprecated V2.0 plugin support in advanced settings to run plugin "${t.name}", and please update it to API version 3.0`)}}async function uo(e){let t=[];for(let n of e)if(A.db.plugins.find(e=>e.name===n.name&&e.script===n.script))console.warn(`Plugin "${n.name}" already exists, skipping installation via plugin.`);else{if(n.version!==`3.0`){console.warn(`Plugin "${n.name}" has version "${n.version}", which is not supported for installation via plugin. Only API version 3.0 plugins can be installed via plugin. Skipping installation of this plugin.`);continue}let e=A.db.plugins.some(e=>e.name===n.name)?y.confirmReplacePluginViaPlugin:y.confirmInstallPluginViaPlugin;await Qe(e.replace(`{plugin}`,n.name))&&t.push(n)}return t}export{vn as C,hn as E,Dn as S,En as T,Ci as _,no as a,ki as b,lo as c,La as d,Ra as f,wi as g,_i as h,uo as i,eo as l,Ei as m,$a as n,ro as o,yi as p,co as r,so as s,$ as t,Ja as u,Ai as v,xn as w,or as x,Ii as y};