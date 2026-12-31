const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/PluginPermissionDialog-CfwsgcW6.js","assets/effects-KACuRwFt.js","assets/disclose-version-xihTtKlq.js","assets/client-DM4THYss.js","assets/lang-j4XRDxPr.js","assets/rolldown-runtime-sJBDdmOt.js","assets/preload-helper-Bk5ph38B.js","assets/index-client-j3uw87co.js","assets/stores.svelte-B54GEjcN.js","assets/index-client-CBVpqso_.js","assets/renderGuard-BRtnRp--.js","assets/ShDialog-B51bQiE2.js","assets/dialog-content-CuuEazO2.js","assets/RenderBoundary-DSU03qa1.js","assets/x-BRrbSaMQ.js","assets/Icon-DdQbHL6H.js","assets/ShButton-ByjuAOQB.js","assets/pluginPermissionCache-B5ki-0Jl.js","assets/GuardedRoot-CWKFg1CZ.js","assets/GuardedRoot-CGy9U-il.js","assets/esm-ChfxKITG.js"])))=>i.map(i=>d[i]);
import{a as e,t}from"./rolldown-runtime-sJBDdmOt.js";import{Et as n,st as r,tn as i}from"./effects-KACuRwFt.js";import"./index-client-CBVpqso_.js";import{n as a,t as o}from"./preload-helper-Bk5ph38B.js";import{K as s,W as c}from"./client-DM4THYss.js";import{A as l,D as u,E as d,F as f,H as p,I as m,L as h,M as g,N as _,O as v,P as y,R as b,U as x,V as S,W as C,j as w,k as T,m as E,z as ee}from"./lang-j4XRDxPr.js";import{$t as D,D as te,Et as O,F as ne,G as k,I as re,L as ie,P as ae,Q as oe,R as se,l as A,xt as ce,z as le}from"./stores.svelte-B54GEjcN.js";import{a as ue,n as de,r as fe}from"./pluginPermissionCache-B5ki-0Jl.js";import{O as pe,_ as me,a as he,g as ge,u as _e}from"./saveLoop.svelte-CJhaTLTt.js";import{L as ve,X as j,at as ye,et as be,tt as xe}from"./util-bNFyg3dH.js";import{C as Se,N as Ce,a as we,f as Te,s as Ee,v as De,w as Oe,x as ke}from"./generationState-BJUs4F2h.js";import{A as Ae,O as M,R as je,k as Me,s as Ne}from"./generationPin-CD6hJoyD.js";import{E as Pe,_ as Fe,b as N,d as Ie,i as P,t as Le}from"./databaseAccess.svelte-B_2owj5e.js";import{t as Re}from"./hasher-CSjSTTez.js";import{O as ze,j as Be,t as Ve}from"./forageStorage-BcE7sIk9.js";import{E as He,a as Ue,m as We,p as Ge,s as Ke}from"./alert-C9qPBwmK.js";import{t as qe}from"./yieldTask-CABfMrxB.js";import{d as Je,n as Ye,u as Xe}from"./colorscheme-DKIRYd6p.js";import{A as Ze,F as Qe,H as $e,L as F,P as I,R as et,Y as tt,j as nt}from"./presets-n0B9b14f.js";import{c as rt,l as it,s as at,u as ot}from"./types-UOP-ANk7.js";import{A as st,E as ct,N as lt,g as ut,k as dt,s as ft}from"./database.svelte-CN9KZk5e.js";import{n as pt}from"./assetManifestCache-lh3C9hLp.js";import{D as mt,Dt as ht,Et as gt,I as _t,Ot as vt,S as yt,Tt as bt,X as xt,Y as St,_r as Ct,dr as wt,gr as Tt,hr as Et,ir as Dt,ln as Ot,mr as kt,nr as At,o as jt,r as Mt,rr as Nt,tr as Pt}from"./translator-BuHmECxA.js";import{t as Ft}from"./batchImport-DeHxKIBp.js";import{c as It,f as Lt,o as Rt,u as zt}from"./persistentKv-CKjuOy0a.js";import{i as Bt,r as Vt,t as Ht}from"./pluginStorageMeta--vKiWqiq.js";import{a as Ut,i as Wt,n as Gt,r as Kt,t as qt}from"./pluginSafeClass-BAa87TVY.js";import{d as Jt}from"./contextMenuAction-CJDAGti2.js";import{R as Yt}from"./reasoning-RzVJCj5y.js";import{a as Xt,c as Zt,d as Qt,g as L,h as $t,i as en,m as tn,n as nn,o as rn,p as an,r as on,s as sn,t as cn,u as ln,v as un,y as dn}from"./pluginStorageStore-BNT2u1DY.js";import{i as fn,u as pn}from"./inlays-Dyvk1QPB.js";import{t as mn}from"./hypamemory-BredfUb5.js";import{n as hn,t as gn}from"./pluginModels-R_Ov8wtQ.js";function _n(e,t){if(!t||(t.method??`POST`).toUpperCase()!==`POST`)return!1;if(t.logCategory&&t.logCategory!==`other`)return!0;let n=``;try{n=new URL(e,`https://localhost`).pathname.replace(/\/+$/,``)}catch{return!1}if(/(?:\/(?:chat\/)?completions|\/(?:messages|responses|embeddings|complete|rerank|predict)|\/api\/(?:v\d+\/)?(?:chat|embeddings|generate|embed)|\/(?:audio\/(?:speech|transcriptions)|ai\/generate(?:-image(?:-stream)?)?|images\/(?:edits|generations)|sdapi\/v1\/(?:txt2img|img2img))|:(?:generateContent|streamGenerateContent|embedContent|predict|rawPredict|streamRawPredict))$/i.test(n))return!0;let r=t.body;if(typeof r==`string`){if(!/^\s*\{/.test(r)||r.length>524288)return!1;try{r=JSON.parse(r)}catch{return!1}}return!r||typeof r!=`object`||Array.isArray(r)||r instanceof ArrayBuffer||ArrayBuffer.isView(r)?!1:(typeof r.model==`string`||r.max_tokens!==void 0||r.generationConfig!==void 0)&&(Array.isArray(r.messages)||Array.isArray(r.contents)||typeof r.prompt==`string`||typeof r.input==`string`||Array.isArray(r.input))}function vn(e,t,n,r){try{if(!e.serving()&&_n(t,n))return lt({kind:`plugin`,source:e.name},r)}catch{}}function yn(e,t){if(!e?.ok||!e.body||e.body.locked||e.bodyUsed)return t.end(e?.ok?`done`:`failed`),e;let n=e.headers.get(`content-type`)??``,r=/(?:text\/event-stream|application\/(?:[a-z0-9.+-]*json|x-ndjson))/i.test(n)?new Tt:void 0,i=Ct(e.body,t,e=>{t.bytes(e.byteLength),r?.active&&(r.feed(e),r.known&&t.stats(r.counts()))}),a=new Response(i,{status:e.status,statusText:e.statusText,headers:e.headers});for(let t of[`url`,`redirected`,`type`])a[t]!==e[t]&&Object.defineProperty(a,t,{value:e[t]});return a}async function bn(e,t,n,r){let i=vn(e,t,n,n?.signal);try{let a=await r(t,i?{...n,signal:i.signal}:n),o=e.prepare?e.prepare(a):a;return i?yn(o,i):o}catch(e){throw i?.end(`failed`),e}}async function xn(e,t,n,r){let i=vn(e,t,n,n?.abortSignal);if(!i)return r(t,n);try{let e=await r(t,{...n,abortSignal:i.signal});return i.end(e?.ok?`done`:`failed`),e}catch(e){throw i.end(`failed`),e}}var R=new Map,Sn=new Map,Cn=[],wn=0,Tn=4;async function En(e){wn<Tn?wn++:await new Promise(e=>Cn.push(e));try{return await e()}finally{let e=Cn.shift();e?e():wn--}}var Dn=/^v?(\d+(?:\.\d+)*)(?:-([\da-z-]+(?:\.[\da-z-]+)*))?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i;function On(e,t){return e=e.replace(/^0+/,``),t=t.replace(/^0+/,``),e.length===t.length?e===t?0:e<t?-1:1:e.length<t.length?-1:1}function kn(e,t){let n=Dn.exec(e),r=Dn.exec(t),i=(e,t)=>t?t[1].split(`.`):e.split(`.`).map(e=>/^\d+$/.test(e)?e:`0`),a=i(e,n),o=i(t,r);for(let e=0;e<Math.max(a.length,o.length);e++){let t=On(a[e]??`0`,o[e]??`0`);if(t)return t}if(n?.[2]===r?.[2])return 0;if(!n?.[2]||!r?.[2])return n?.[2]?-1:1;let s=n[2].split(`.`),c=r[2].split(`.`);for(let e=0;e<Math.min(s.length,c.length);e++){if(s[e]===c[e])continue;let t=/^\d+$/.test(s[e]);if(t!==/^\d+$/.test(c[e]))return t?-1:1;if(!t)return s[e]<c[e]?-1:1;let n=On(s[e],c[e]);if(n)return n}return s.length===c.length?0:s.length<c.length?-1:1}async function An(e,t){if(new URL(e).protocol!==`https:`)throw Error(`HTTPS required`);let n=new AbortController,r=setTimeout(()=>n.abort(),t?12e3:45e3);try{let r=await fetch(e,{headers:t?{Range:`bytes=0-511`}:{},signal:n.signal,cache:`no-cache`,credentials:`omit`});if(r.status!==200&&!(t&&r.status===206))throw Error(`HTTP `+r.status);if(r.url&&new URL(r.url).protocol!==`https:`)throw Error(`HTTPS required`);if(!t||!r.body)return(await r.text()).replace(/^\uFEFF/,``);let i=r.body.getReader(),a=new Uint8Array(512),o=0;try{for(;o<a.length;){let{value:e,done:t}=await i.read();if(t)break;let n=e.subarray(0,a.length-o);a.set(n,o),o+=n.length}}finally{i.cancel().catch(()=>{})}return new TextDecoder().decode(a.subarray(0,o))}finally{clearTimeout(r)}}function jn(e,t){let n=Sn.get(e);if(n)return n;let r=R.get(e);if(!t&&r&&r.expires>Date.now())return Promise.resolve(r.version);let i=En(async()=>{let t=(await An(e,!0)).match(/^\/\/@version[ \t]+([^\s]+)/m)?.[1];if(!t||!Dn.test(t))throw Error(`Invalid //@version`);return R.size>=256&&R.delete(R.keys().next().value),R.set(e,{version:t,expires:Date.now()+6e4}),t}).finally(()=>Sn.delete(e));return Sn.set(e,i),i}async function Mn(e,t){if(!e.updateURL)return;if(e.versionOfPlugin&&!Dn.test(e.versionOfPlugin))throw Error(`Invalid installed //@version`);let n=await jn(e.updateURL,t);if(kn(n,e.versionOfPlugin||`0`)>0)return{version:n,updateURL:e.updateURL}}function Nn(e){return Mn(e,!1).catch(()=>void 0)}function Pn(e){return e instanceof Error?e.message:String(e)}async function Fn(e,t){let n={updated:[],failed:[],skipped:[],current:0,cancelled:!1,deferred:!1,reloadFailed:[]},r=e.filter(e=>e.updateURL).map(({name:e,displayName:t,script:n,versionOfPlugin:r,updateURL:i})=>({name:e,displayName:t,script:n,versionOfPlugin:r,updateURL:i})),i=r.length,a=0;t.progress({phase:`checking`,done:a,total:i});let o=(await Promise.all(r.map(async e=>{try{let t=await Mn(e,!0);if(t)return{target:e,version:t.version};n.current++}catch(t){n.failed.push({name:e.name,reason:Pn(t)})}finally{t.progress({phase:`checking`,done:++a,total:i})}}))).filter(e=>!!e);if(!o.length)return n;if(t.progress({phase:`confirming`,done:0,total:o.length}),!await t.confirm(o))return n.cancelled=!0,n;let s=[];a=0;for(let e of o){let{target:r,version:i}=e;t.progress({phase:`installing`,done:++a,total:o.length});try{let a=await An(r.updateURL,!1);if(!a.trim())throw Error(`Empty plugin`);let o=await t.prepare(e,a);if(!o){n.skipped.push(r.name);continue}if(o.name!==r.name||o.versionOfPlugin!==i)throw R.delete(r.updateURL),Error(`Plugin name or version changed after confirmation`);s.push([r,o])}catch(e){n.failed.push({name:r.name,reason:Pn(e)})}}for(let[e,r]of s)try{t.commit(e,r)?n.updated.push(e.name):n.skipped.push(e.name)}catch(t){n.failed.push({name:e.name,reason:Pn(t)})}return n.updated.length&&(t.progress({phase:`activating`,done:n.updated.length,total:n.updated.length}),await t.activate(n)),n}function In(e,t){return Array.isArray(e)&&Array.isArray(t)?e.length===t.length&&e.every((e,n)=>e===t[n]):e===t}function Ln(e,t,n){t.folderId=e.folderId,t.nodeOnlyFullStorageAccess=e.nodeOnlyFullStorageAccess,n&&(t.enabled=!!e.enabled);for(let n of Object.keys(t.arguments))In(e.arguments?.[n],t.arguments[n])&&e.realArg&&n in e.realArg&&(t.realArg[n]=e.realArg[n])}function Rn(e,t,n){let r=e.findIndex(e=>e.name===t.name),i=e[r];return!i||i.script!==t.script||i.updateURL!==t.updateURL||i.versionOfPlugin!==t.versionOfPlugin||n.name!==i.name||!n.versionOfPlugin||kn(n.versionOfPlugin,i.versionOfPlugin||`0`)<=0||e.some((e,t)=>t!==r&&e.name===i.name)?!1:(Ln(i,n,!0),e[r]=n,!0)}a();var zn=[{nodeType:`CallExpression`,identifierName:`eval`,message:`Usage of "eval()" is forbidden.`,userAlertKey:`eval`},{nodeType:`NewExpression`,identifierName:`Function`,message:`Usage of "new Function()" is forbidden.`,userAlertKey:`eval`},{nodeType:`Identifier`,identifierName:`sessionStorage`,message:`Access to "sessionStorage" is forbidden.`,userAlertKey:`storageAccess`},{nodeType:`Identifier`,identifierName:`cookieStore`,message:`Access to "cookieStore" is forbidden.`,userAlertKey:`storageAccess`}],Bn=3,Vn=new Map,Hn=`cache/plugin-safety/`;async function Un(e){let t=[],n=`safety-${await Re(new TextEncoder().encode(e))}`,r=Vn.get(n);if(r&&r.checkerVersion===Bn)return r;let i=await Rt(Hn,n),a=await It(i);if(a&&a.checkerVersion===Bn)return Vn.set(n,a),a;try{let[n,r]=await Promise.all([o(()=>import(`./acorn-CFcZn6Wb.js`),[]),o(()=>import(`./walk-BY19e3GR.js`),[])]),i=n.parse(e,{ecmaVersion:`latest`});r.ancestor(i,{CallExpression(e){e.callee?.type===`Identifier`&&Wn(e,`CallExpression`,e.callee.name,t)},NewExpression(e){e.callee?.type===`Identifier`&&Wn(e,`NewExpression`,e.callee.name,t)},Identifier(e,n,r){let i=e.name;switch(i){case`window`:case`global`:case`globalThis`:case`self`:case`top`:case`parent`:case`frames`:e.name=`safeGlobalThis`;return;case`localStorage`:e.name=`safeLocalStorage`;return;case`indexedDB`:e.name=`safeIdbFactory`;return;case`document`:e.name=`safeDocument`;return;case`Function`:e.name=`SafeFunction`;return;case`prototype`:e.name=`safePrototype`;return;case`ownerDocument`:e.name=`safeOwnerDocument`;return;case`constructor`:e.name=`safeConstructor`;return}zn.some(e=>e.nodeType===`Identifier`&&e.identifierName===i)&&Wn(e,`Identifier`,i,t)}});let{generate:a}=await o(async()=>{let{generate:e}=await import(`./astring-BHel296B.js`);return{generate:e}},[]);e=a(i)}catch(t){return{isSafe:!1,errors:[{message:`Error during code verification: ${t.message}`,userAlertKey:`errorInVerification`}],checkerVersion:Bn,modifiedCode:e}}t.push({message:`Code passed safety checks but may still be unsafe due to limitations in static analysis.`,userAlertKey:`errorInVerification`});let s={isSafe:t.length===0,errors:t,checkerVersion:Bn,modifiedCode:e};return Vn.set(n,s),await Lt(i,s),s}function Wn(e,t,n,r){let i=zn.find(e=>e.nodeType===t&&e.identifierName===n);i&&r.push({message:i.message,userAlertKey:i.userAlertKey})}var z=new Set,Gn=`RISUPOST_BACK`,Kn=`RISUPOST_CONTAINER_HIDDEN`,qn=2e3,Jn=new WeakMap,Yn=0,Xn=!1;function Zn(e){let t=Jn.get(e);return t||(t={lastId:null,waiting:!1,timer:null,unhandled:!1,presses:[]},Jn.set(e,t)),t}function Qn(e){let t=Jn.get(e);t&&(t.timer&&clearTimeout(t.timer),t.timer=null,t.waiting=!1,t.unhandled=!1,t.lastId=null)}function $n(e){return e.isConnected&&e.style.display!==`none`&&z.has(e)}function er(e){return $n(e)}function tr(e,t){z.add(e),t||Jt({restoreFocus:!1}),t||Qn(e)}function nr(){Xn||typeof window>`u`||(Xn=!0,window.addEventListener(`message`,e=>{let t=e.data;if(t&&t.type===`RISUPOST_BACK_RESULT`&&e.source)for(let n of z){if(n.contentWindow!==e.source)continue;let r=Jn.get(n);if(!r||r.lastId===null||r.lastId!==t.id)return;r.timer&&clearTimeout(r.timer),r.timer=null,r.waiting=!1,r.unhandled=t.handled!==!0;return}}))}function rr(){let e=null;for(let t of z)$n(t)&&(!e||e.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING)&&(e=t);return e}function ir(e){e.style.display=`none`,z.delete(e),Qn(e)}var ar=new WeakMap;function or(e,t){ar.set(e,t)}function sr(e){ir(e);try{e.contentWindow?.postMessage({type:Kn},`*`)}catch{}try{ar.get(e)?.()}catch(e){console.warn(`[RisuPost] plugin recovery after back failed`,e)}}var cr=null;function lr(e){cr=e}function ur(e=Date.now()){if(cr){let e=cr;return cr=null,e(),!0}let t=rr();if(!t)return!1;nr();let n=Zn(t);if(n.presses=n.presses.filter(t=>e-t<qn),n.presses.push(e),n.presses.length>=3||n.unhandled&&!n.waiting)return sr(t),!0;if(n.waiting)return!0;let r=`back-${++Yn}`;n.lastId=r,n.waiting=!0,n.unhandled=!1,n.timer=setTimeout(()=>{n.lastId===r&&n.waiting&&(n.waiting=!1,n.timer=null,n.unhandled=!0)},600);try{t.contentWindow?.postMessage({type:Gn,id:r},`*`)}catch{}return!0}function dr(e,t){let n=!1;try{let r=new e.CustomEvent(`risupostback`,{cancelable:!0});if(e.dispatchEvent(r),n=r.defaultPrevented,!n){let n=t.activeElement||t.body||t.documentElement,r={key:`Escape`,code:`Escape`,keyCode:27,which:27,bubbles:!0,cancelable:!0,composed:!0};n.dispatchEvent(new e.KeyboardEvent(`keydown`,r)),n.dispatchEvent(new e.KeyboardEvent(`keyup`,r))}}catch(e){console.warn(`[RisuPost] back key for plugin failed`,e)}return n}var fr=new Map,pr=n({snapshot:[],updatedAt:0}),mr=null;function hr(){mr||=setTimeout(()=>{mr=null,gr()},250)}function gr(){pr.snapshot=[...fr.values()].map(e=>({...e})).sort((e,t)=>t.errors-e.errors||t.maxExecMs-e.maxExecMs||e.name.localeCompare(t.name)),pr.updatedAt=Date.now()}function _r(e,t=`3.0`,n=0){let r=fr.get(e);return r?(t&&(r.apiVersion=t),n>0&&(r.scriptBytes=n)):(r={name:e,apiVersion:t,status:`stopped`,scriptBytes:n,loadMs:0,apiCalls:0,callbackCalls:0,totalExecMs:0,maxExecMs:0,errors:0,lastError:null,lastErrorAt:null,loadedAt:null},fr.set(e,r)),r}function vr(e,t,n){let r=_r(e,t,n);return r.status=`running`,r.loadedAt=Date.now(),typeof performance<`u`?performance.now():Date.now()}function B(e,t,n){let r=_r(e),i=typeof performance<`u`?performance.now():Date.now();r.loadMs=Math.max(0,Math.round((i-t)*10)/10),n?(r.status=`error`,r.errors+=1,r.lastError=n instanceof Error?n.message:String(n),r.lastErrorAt=Date.now()):r.status=`running`,hr()}function yr(e,t,n,r){if(!e)return;let i=_r(e),a=Math.max(0,Number.isFinite(n)?n:0);t===`api`?i.apiCalls+=1:i.callbackCalls+=1,i.totalExecMs+=a,a>i.maxExecMs&&(i.maxExecMs=Math.round(a*10)/10),r&&(i.errors+=1,i.lastError=r instanceof Error?r.message:String(r),i.lastErrorAt=Date.now()),hr()}function br(e){let t=fr.get(e);t&&(t.status=`stopped`,hr())}function xr(){fr.clear(),gr()}function Sr(e,t){return e.status===`error`||e.errors>0?`error`:e.loadMs>=1e3||e.maxExecMs>=500?`slow`:(t?.listeners??0)>50||(t?.liveInstances??0)>500?`warning`:`healthy`}var Cr=`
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
            const handled = (${dr.toString()})(window, document);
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
`;function wr(e){return`
            document.querySelector('meta#csp-meta')?.remove();
            (async () => {
                ${Cr}

                (async () => {
                    ${e}
                })()
            })();
        `}function Tr(e){return JSON.stringify(e).replace(/</g,`\\u003c`).replace(/\u2028/g,`\\u2028`).replace(/\u2029/g,`\\u2029`)}function Er(e,t,n){let r=Tr(wr(n)),i=typeof document<`u`&&document.documentElement?.style?.colorScheme===`light`?`light`:`dark`;return`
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
    `}function Dr(){let e=Promise.reject(new Et);return e.catch(()=>{}),e}var Or=class{iframe;apiFactory;pluginName;nonce=N();csp=`connect-src 'none'; script-src 'nonce-${this.nonce}' 'wasm-unsafe-eval'; frame-src 'none'; object-src 'none'; style-src * 'unsafe-inline'; default-src 'none'; img-src * data: blob:; font-src * data: blob:; media-src * data: blob:; base-uri 'none';`;instanceRegistry=new Map;refIdCounter=0;abortControllers=new Map;messageHandlerRef=null;callbackWrapperCache=new Map;pendingCallbacks=new Map;terminated=!1;activeStreamCleanups=new Set;callsInFlight=0;constructor(e,t){this.apiFactory=e,this.pluginName=t}getRuntimeStats(){return{liveInstances:this.instanceRegistry.size,pendingCallbacks:this.pendingCallbacks.size,callsInFlight:this.callsInFlight,activeStreams:this.activeStreamCleanups.size}}busy(){return this.callsInFlight>0||this.pendingCallbacks.size>0||this.activeStreamCleanups.size>0}executeInIframe(e){return new Promise((t,n)=>{let r=`exec_`+Math.random().toString(36).substring(2),i=e=>{if(e.source!==this.iframe.contentWindow)return;let a=e.data;a.type===`EXEC_RESULT`&&a.reqId===r&&(window.removeEventListener(`message`,i),a.error?n(Error(a.error)):t(a.result))};window.addEventListener(`message`,i),this.iframe.contentWindow?.postMessage({type:`EXECUTE_CODE`,reqId:r,code:e},`*`)})}collectTransferables(e,t=[]){return!e||typeof e!=`object`||(e instanceof ArrayBuffer||e instanceof MessagePort||e instanceof ImageBitmap||e instanceof WritableStream||e instanceof TransformStream||typeof OffscreenCanvas<`u`&&e instanceof OffscreenCanvas?t.push(e):ArrayBuffer.isView(e)&&e.buffer instanceof ArrayBuffer?t.push(e.buffer):Array.isArray(e)?e.forEach(e=>this.collectTransferables(e,t)):e.constructor===Object&&Object.values(e).forEach(e=>this.collectTransferables(e,t))),t}serialize(e){if(e&&(typeof e==`object`||typeof e==`function`)&&e.__classType===`REMOTE_REQUIRED`){if(e===null)return null;if(Array.isArray(e))return e;let t=`ref_`+ ++this.refIdCounter;return this.instanceRegistry.set(t,e),{__type:`REMOTE_REF`,id:t}}return e instanceof Response?{__type:`CALLBACK_STREAMS`,__specialType:`Response`,value:e.body,init:{status:e.status,statusText:e.statusText,headers:Array.from(e.headers.entries())}}:e instanceof WritableStream||e instanceof TransformStream?{__type:`CALLBACK_STREAMS`,__specialType:`none`,value:e}:e}deserializeArgs(e,t){return e.map(e=>{if(e&&e.__type===`CALLBACK_REF`){let t=e,n=this.callbackWrapperCache.get(t.id);if(n)return n;let r=(...e)=>{if(this.terminated)return Dr();let n=`cb_req_`+Math.random().toString(36).substring(2),r=new Promise((r,i)=>{this.pendingCallbacks.set(n,{resolve:r,reject:i,startedAt:typeof performance<`u`?performance.now():Date.now()});let a=e.map(e=>{if(e instanceof AbortSignal){let t=`abort_`+Math.random().toString(36).substring(2),n={__type:`ABORT_SIGNAL_REF`,abortId:t,aborted:e.aborted};return e.aborted||e.addEventListener(`abort`,()=>{try{this.iframe.contentWindow?.postMessage({type:`ABORT_SIGNAL`,abortId:t},`*`)}catch{}},{once:!0}),n}return this.serialize(e)}),o={type:`INVOKE_CALLBACK`,id:t.id,reqId:n,args:a},s=this.collectTransferables(o);this.iframe.contentWindow?.postMessage(o,`*`,s)}),i=this.pendingCallbacks.get(n);return i&&(i.call=r),r};return this.callbackWrapperCache.set(t.id,r),r}if(e&&e.__type===`REMOTE_REF`){let t=e,n=this.instanceRegistry.get(t.id);if(n)return n;throw Error(`Instance not found or released`)}if(e&&typeof e==`object`&&e.constructor===Object){let n=null;for(let[r,i]of Object.entries(e))if(i&&i.__type===`ABORT_SIGNAL_REF`){n||={...e};let a=i,o=new AbortController;a.aborted?o.abort():this.abortControllers.set(a.abortId,o),t?.push(a.abortId),n[r]=o.signal}if(n)return n}return e})}replaceStreamsWithPorts(e,t){let n=[],r=[],i=0;if(!e||typeof e!=`object`)return{result:e,ports:n,cleanups:r};let a=e=>{if(!(e instanceof ReadableStream))return e;let a=new MessageChannel;n.push(a.port2),i++;let o=e.getReader(),s=0,c=!1,l=!1,u=()=>{l||(l=!0,a.port1.onmessage=null,a.port1.close(),this.activeStreamCleanups.delete(d),i--,i===0&&t?.())},d=()=>{o.cancel().catch(()=>{}),u()};this.activeStreamCleanups.add(d),r.push(d);let f=async()=>{if(!(c||l)){c=!0;try{for(;s>0&&!l;){s--;let{done:e,value:t}=await o.read();if(l)return;if(e){a.port1.postMessage({done:!0}),u();return}a.port1.postMessage({done:!1,value:t})}}catch(e){try{a.port1.postMessage({done:!0,error:e.message})}catch{}u()}finally{c=!1}}};return a.port1.onmessage=e=>{e.data?.cancel?(o.cancel(),u()):e.data?.pull&&(s++,f())},{__type:`STREAM_PORT`,portIndex:n.length-1}};if(e instanceof ReadableStream)return{result:a(e),ports:n,cleanups:r};if(e.constructor===Object){let t={};for(let n of Object.keys(e))t[n]=a(e[n]);return{result:t,ports:n,cleanups:r}}return{result:e,ports:n,cleanups:r}}reconstructStreamsFromPorts(e,t){if(!e||typeof e!=`object`)return e;let n=e=>{if(e?.__type!==`STREAM_PORT`||typeof e.portIndex!=`number`)return e;let n=t[e.portIndex];if(!n)throw Error(`Stream port at index ${e.portIndex} not received`);let r=this.activeStreamCleanups,i=null,a=()=>{i&&=(r.delete(i),null)};return new ReadableStream({start(e){n.onmessage=t=>{t.data.done?(t.data.error?e.error(Error(t.data.error)):e.close(),n.onmessage=null,n.close(),a()):e.enqueue(t.data.value)},i=()=>{e.error(new Et),n.onmessage=null,n.close()},r.add(i)},pull(){n.postMessage({pull:!0})},cancel(){n.postMessage({cancel:!0}),n.onmessage=null,n.close(),a()}})};if(e.__type===`STREAM_PORT`)return n(e);if(e.constructor===Object){let t={};for(let r of Object.keys(e))t[r]=n(e[r]);return t}return e}closeActiveStreams(){for(let e of[...this.activeStreamCleanups])try{e()}catch{}this.activeStreamCleanups.clear()}run(e,t){e instanceof HTMLIFrameElement?this.iframe=e:(this.iframe=document.createElement(`iframe`),e.appendChild(this.iframe)),this.iframe.style.width=`100%`,this.iframe.style.height=`100%`,this.iframe.style.border=`none`,this.iframe.style.backgroundColor=`transparent`,this.iframe.setAttribute(`allowTransparency`,`true`),this.iframe.sandbox.add(`allow-scripts`),this.iframe.sandbox.add(`allow-modals`),this.iframe.sandbox.add(`allow-downloads`),this.iframe.sandbox.add(`allow-popups`),this.iframe.sandbox.add(`allow-popups-to-escape-sandbox`),this.iframe.setAttribute(`allow`,`screen-wake-lock`),this.iframe.setAttribute(`csp`,this.csp);let n=async e=>{if(e.source!==this.iframe.contentWindow)return;let t=e.data;if(t.type===`CALLBACK_RETURN`){let n=this.pendingCallbacks.get(t.reqId);if(n){let r=(typeof performance<`u`?performance.now():Date.now())-n.startedAt,i=t.error;if(t.error)n.reject(Error(t.error));else try{n.resolve(this.reconstructStreamsFromPorts(t.result,e.ports))}catch(e){i=e,n.reject(e)}yr(this.pluginName,`callback`,r,i),this.pendingCallbacks.delete(t.reqId)}}else if(t.type===`ABORT_SIGNAL`){let e=this.abortControllers.get(t.abortId);e&&(e.abort(),this.abortControllers.delete(t.abortId))}else if(t.type===`RELEASE_INSTANCE`){if(t.id&&this.instanceRegistry.delete(t.id),Array.isArray(t.ids))for(let e of t.ids)this.instanceRegistry.delete(e)}else if(t.type===`DOWNLOAD_FILE`){let e={type:`RESPONSE`,reqId:t.reqId};try{let n=((typeof t.filename==`string`?t.filename.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180),r=typeof t.mimeType==`string`&&t.mimeType?t.mimeType:``,i=t.data,a;if(i instanceof Blob)a=i;else if(i instanceof ArrayBuffer)a=new Blob([i],{type:r||`application/octet-stream`});else if(ArrayBuffer.isView(i)){let e=new Uint8Array(new Uint8Array(i.buffer,i.byteOffset,i.byteLength));a=new Blob([e],{type:r||`application/octet-stream`})}else if(typeof i==`string`)a=new Blob([i],{type:r||`text/plain;charset=utf-8`});else throw Error(`Invalid download payload`);await j(n,a),e.result=!0}catch(t){e.error=t?.message||String(t||`Host download failed`)}if(t.reqId)try{this.iframe.contentWindow?.postMessage(e,`*`)}catch{}}else if(t.type===`CALL_ROOT`||t.type===`CALL_INSTANCE`){let e={type:`RESPONSE`,reqId:t.reqId},n=typeof performance<`u`?performance.now():Date.now(),r;this.callsInFlight++;let i=[],a=[],o=[],s=()=>{for(let e of i)this.abortControllers.delete(e)},c=()=>{for(let e of o)try{e()}catch{}o=[]};try{let n=this.deserializeArgs(t.args||[],i),r;if(t.type===`CALL_ROOT`){let e=this.apiFactory[t.method];if(typeof e!=`function`)throw Error(`API method ${t.method} not found`);r=await e(...n)}else{let e=this.instanceRegistry.get(t.id);if(!e)throw Error(`Instance not found or released`);if(typeof e[t.method]!=`function`)throw Error(`Method ${t.method} missing on instance`);r=await e[t.method](...n)}e.result=this.serialize(r);let{result:c,ports:l,cleanups:u}=this.replaceStreamsWithPorts(e.result,s);e.result=c,o=u,a=this.collectTransferables(e,l)}catch(t){r=t,c(),delete e.result,e.error=t?.message||String(t||`Host execution error`)}finally{o.length===0&&s(),this.callsInFlight--;let e=(typeof performance<`u`?performance.now():Date.now())-n;yr(this.pluginName,`api`,e,r)}try{this.iframe.contentWindow?.postMessage(e,`*`,a)}catch(e){c(),s();try{this.iframe.contentWindow?.postMessage({type:`RESPONSE`,reqId:t.reqId,error:`Failed to post message to iframe: `+(e?.message||String(e||`Unknown error`))},`*`)}catch{}console.error(`Failed to post message to iframe:`,e)}}};return this.messageHandlerRef=n,window.addEventListener(`message`,this.messageHandlerRef),this.iframe.srcdoc=Er(this.csp,this.nonce,t),()=>{this.terminate()}}terminate(){this.terminated=!0,this.messageHandlerRef&&=(window.removeEventListener(`message`,this.messageHandlerRef),null),this.iframe&&(this.iframe instanceof HTMLIFrameElement&&ir(this.iframe),this.iframe.remove()),this.closeActiveStreams(),this.instanceRegistry.clear();for(let e of this.pendingCallbacks.values())e.call?.catch(()=>{}),e.reject(new Et);this.pendingCallbacks.clear(),this.abortControllers.clear(),this.callbackWrapperCache.clear()}},kr=t(((e,t)=>{function n(e){return this.__data__.set(e,`__lodash_hash_undefined__`),this}t.exports=n})),Ar=t(((e,t)=>{function n(e){return this.__data__.has(e)}t.exports=n})),jr=t(((e,t)=>{var n=m(),r=kr(),i=Ar();function a(e){var t=-1,r=e==null?0:e.length;for(this.__data__=new n;++t<r;)this.add(e[t])}a.prototype.add=a.prototype.push=r,a.prototype.has=i,t.exports=a})),Mr=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length;++n<r;)if(t(e[n],n,e))return!0;return!1}t.exports=n})),Nr=t(((e,t)=>{function n(e,t){return e.has(t)}t.exports=n})),Pr=t(((e,t)=>{var n=jr(),r=Mr(),i=Nr(),a=1,o=2;function s(e,t,s,c,l,u){var d=s&a,f=e.length,p=t.length;if(f!=p&&!(d&&p>f))return!1;var m=u.get(e),h=u.get(t);if(m&&h)return m==t&&h==e;var g=-1,_=!0,v=s&o?new n:void 0;for(u.set(e,t),u.set(t,e);++g<f;){var y=e[g],b=t[g];if(c)var x=d?c(b,y,g,t,e,u):c(y,b,g,e,t,u);if(x!==void 0){if(x)continue;_=!1;break}if(v){if(!r(t,function(e,t){if(!i(v,t)&&(y===e||l(y,e,s,c,u)))return v.push(t)})){_=!1;break}}else if(!(y===b||l(y,b,s,c,u))){_=!1;break}}return u.delete(e),u.delete(t),_}t.exports=s})),Fr=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e,r){n[++t]=[r,e]}),n}t.exports=n})),Ir=t(((e,t)=>{function n(e){var t=-1,n=Array(e.size);return e.forEach(function(e){n[++t]=e}),n}t.exports=n})),Lr=t(((e,t)=>{var n=p(),r=y(),i=C(),a=Pr(),o=Fr(),s=Ir(),c=1,l=2,u=`[object Boolean]`,d=`[object Date]`,f=`[object Error]`,m=`[object Map]`,h=`[object Number]`,g=`[object RegExp]`,_=`[object Set]`,v=`[object String]`,b=`[object Symbol]`,x=`[object ArrayBuffer]`,S=`[object DataView]`,w=n?n.prototype:void 0,T=w?w.valueOf:void 0;function E(e,t,n,p,y,C,w){switch(n){case S:if(e.byteLength!=t.byteLength||e.byteOffset!=t.byteOffset)return!1;e=e.buffer,t=t.buffer;case x:return!(e.byteLength!=t.byteLength||!C(new r(e),new r(t)));case u:case d:case h:return i(+e,+t);case f:return e.name==t.name&&e.message==t.message;case g:case v:return e==t+``;case m:var E=o;case _:var ee=p&c;if(E||=s,e.size!=t.size&&!ee)return!1;var D=w.get(e);if(D)return D==t;p|=l,w.set(e,t);var te=a(E(e),E(t),p,y,C,w);return w.delete(e),te;case b:if(T)return T.call(e)==T.call(t)}return!1}t.exports=E})),Rr=t(((e,t)=>{function n(e,t){for(var n=-1,r=t.length,i=e.length;++n<r;)e[i+n]=t[n];return e}t.exports=n})),zr=t(((e,t)=>{var n=Rr(),r=l();function i(e,t,i){var a=t(e);return r(e)?a:n(a,i(e))}t.exports=i})),Br=t(((e,t)=>{function n(e,t){for(var n=-1,r=e==null?0:e.length,i=0,a=[];++n<r;){var o=e[n];t(o,n,e)&&(a[i++]=o)}return a}t.exports=n})),Vr=t(((e,t)=>{function n(){return[]}t.exports=n})),Hr=t(((e,t)=>{var n=Br(),r=Vr(),i=Object.prototype.propertyIsEnumerable,a=Object.getOwnPropertySymbols;t.exports=a?function(e){return e==null?[]:(e=Object(e),n(a(e),function(t){return i.call(e,t)}))}:r})),Ur=t(((e,t)=>{t.exports=_()(Object.keys,Object)})),Wr=t(((e,t)=>{var n=g(),r=Ur(),i=Object.prototype.hasOwnProperty;function a(e){if(!n(e))return r(e);var t=[];for(var a in Object(e))i.call(e,a)&&a!=`constructor`&&t.push(a);return t}t.exports=a})),Gr=t(((e,t)=>{var n=d(),r=Wr(),i=T();function a(e){return i(e)?n(e):r(e)}t.exports=a})),Kr=t(((e,t)=>{var n=zr(),r=Hr(),i=Gr();function a(e){return n(e,i,r)}t.exports=a})),qr=t(((e,t)=>{var n=Kr(),r=1,i=Object.prototype.hasOwnProperty;function a(e,t,a,o,s,c){var l=a&r,u=n(e),d=u.length;if(d!=n(t).length&&!l)return!1;for(var f=d;f--;){var p=u[f];if(!(l?p in t:i.call(t,p)))return!1}var m=c.get(e),h=c.get(t);if(m&&h)return m==t&&h==e;var g=!0;c.set(e,t),c.set(t,e);for(var _=l;++f<d;){p=u[f];var v=e[p],y=t[p];if(o)var b=l?o(y,v,p,t,e,c):o(v,y,p,e,t,c);if(!(b===void 0?v===y||s(v,y,a,o,c):b)){g=!1;break}_||=p==`constructor`}if(g&&!_){var x=e.constructor,S=t.constructor;x!=S&&`constructor`in e&&`constructor`in t&&!(typeof x==`function`&&x instanceof x&&typeof S==`function`&&S instanceof S)&&(g=!1)}return c.delete(e),c.delete(t),g}t.exports=a})),Jr=t(((e,t)=>{t.exports=b()(x(),`DataView`)})),Yr=t(((e,t)=>{t.exports=b()(x(),`Promise`)})),Xr=t(((e,t)=>{t.exports=b()(x(),`Set`)})),Zr=t(((e,t)=>{t.exports=b()(x(),`WeakMap`)})),Qr=t(((e,t)=>{var n=Jr(),r=h(),i=Yr(),a=Xr(),o=Zr(),s=S(),c=ee(),l=`[object Map]`,u=`[object Object]`,d=`[object Promise]`,f=`[object Set]`,p=`[object WeakMap]`,m=`[object DataView]`,g=c(n),_=c(r),v=c(i),y=c(a),b=c(o),x=s;(n&&x(new n(new ArrayBuffer(1)))!=m||r&&x(new r)!=l||i&&x(i.resolve())!=d||a&&x(new a)!=f||o&&x(new o)!=p)&&(x=function(e){var t=s(e),n=t==u?e.constructor:void 0,r=n?c(n):``;if(r)switch(r){case g:return m;case _:return l;case v:return d;case y:return f;case b:return p}return t}),t.exports=x})),$r=t(((e,t)=>{var n=f(),r=Pr(),i=Lr(),a=qr(),o=Qr(),s=l(),c=v(),d=u(),p=1,m=`[object Arguments]`,h=`[object Array]`,g=`[object Object]`,_=Object.prototype.hasOwnProperty;function y(e,t,l,u,f,v){var y=s(e),b=s(t),x=y?h:o(e),S=b?h:o(t);x=x==m?g:x,S=S==m?g:S;var C=x==g,w=S==g,T=x==S;if(T&&c(e)){if(!c(t))return!1;y=!0,C=!1}if(T&&!C)return v||=new n,y||d(e)?r(e,t,l,u,f,v):i(e,t,x,l,u,f,v);if(!(l&p)){var E=C&&_.call(e,`__wrapped__`),ee=w&&_.call(t,`__wrapped__`);if(E||ee){var D=E?e.value():e,te=ee?t.value():t;return v||=new n,f(D,te,l,u,v)}}return T?(v||=new n,a(e,t,l,u,f,v)):!1}t.exports=y})),ei=t(((e,t)=>{var n=$r(),r=w();function i(e,t,a,o,s){return e===t?!0:e==null||t==null||!r(e)&&!r(t)?e!==e&&t!==t:n(e,t,a,o,i,s)}t.exports=i})),ti=t(((e,t)=>{var n=ei();function r(e,t){return n(e,t)}t.exports=r})),ni=0;function V(){ni++}function ri(e,t){if(t?.length===e.length&&t.pluginAccess===ni)return t;let n=new Set;for(let t=0;t<e.length;t++){let r=e[t];r.chaId||=N(),n.has(r.chaId)&&(console.warn(`Duplicate chaId found: ${r.chaId}. Assigning new ID.`),r.chaId=N()),n.add(r.chaId);for(let e=0;e<r.chats.length;e++){let t=r.chats[e];t&&(t.id||=N(),n.has(t.id)&&(console.warn(`Duplicate chat ID found: ${t.id}. Assigning new ID.`),t.id=N()),n.add(t.id),t.fmIndex??=r.firstMsgIndex??-1,t.localLore||=[])}}return{length:e.length,pluginAccess:ni}}var ii=[`name`,`lastDate`,`folderId`,`modules`],ai=new Set([`id`,...ii,`_placeholder`,`_stub`,`isStreaming`,`activeStreamingDisplayOptimizationMode`]);function H(e){return!!e&&typeof e==`object`&&e._placeholder===!0}function oi(e){let t=2166136261,n=16777619;for(let r=0;r<e.length;r++){let i=e.charCodeAt(r);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function si(e){let t={};for(let n of Object.keys(e))ai.has(n)||(t[n]=e[n]);return JSON.stringify(t)}function ci(e){return oi(si(e))}function li(e){for(let t of Object.keys(e)){if(ai.has(t))continue;let n=e[t];if(n!=null&&(t!==`message`&&t!==`localLore`||!Array.isArray(n)||n.length!==0)&&(t!==`note`||n!==``)&&(t!==`fmIndex`||n!==-1))return!1}return!0}function ui(e,t){for(let n of ii)n in t?e[n]=t[n]:n in e&&delete e[n]}function di(e,t={}){let n=t.cacheLimitBytes??100663296,r=new Map,i=0,a=new Map,o=new Map,s=(e,t)=>`${e}/${t}`;function c(e,t){let o=r.get(e);o&&(r.delete(e),i-=o.bytes),t.bytes<=n&&(r.set(e,t),i+=t.bytes);for(let[e,t]of r){if(i<=n)break;r.delete(e),i-=t.bytes}a.size>=8192&&!a.has(e)&&a.delete(a.keys().next().value),a.set(e,t.fp)}async function l(t,n,i){let a=s(t,i),l=r.get(a);if(l)return r.delete(a),r.set(a,l),l;let u=o.get(a);if(u)return u;let d=e(t,n,i).then(e=>{if(o.get(a)!==d||!e||!Array.isArray(e.message)||e.id&&e.id!==i)return null;e.id=i,e.isStreaming=!1,delete e._placeholder,delete e._stub;let t=si(e),n={body:e,fp:oi(t),bytes:t.length*2};return c(a,n),n});o.set(a,d);try{return await d}finally{o.get(a)===d&&o.delete(a)}}function u(e,t){let n={...t};return ui(n,e),n.id=e.id,n}return{async loadChat(e,t,n){if(!n?.id)return null;let r=await l(e,t,n.id);return r?u(n,r.body):null},async fillChats(e,t,n={}){let i={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e)||!t)return i;let o=n.loadBudgetBytes??1/0,c=Math.max(1,n.concurrency??6),d=[];for(let n=0;n<e.length;n++){let o=e[n];if(!H(o)||!o.id)continue;let c=r.get(s(t,o.id));c?(r.delete(s(t,o.id)),r.set(s(t,o.id),c),e[n]=u(o,c.body),a.set(s(t,o.id),c.fp),i.filled++):d.push(n)}let f=0;await Promise.all(Array.from({length:Math.min(c,d.length)},async()=>{for(;f<d.length;){if(i.loadedBytes>=o)return;let n=d[f++],r=e[n];try{let a=await l(t,n,r.id);a&&(e[n]=u(r,a.body),i.filled++,i.loadedBytes+=a.bytes)}catch(e){console.warn(`[plugin] failed to load a chat for a plugin copy`,e)}}}));for(let t of e)H(t)&&i.left++;return i},handedOutFingerprint(e,t){return a.get(s(e,t))},invalidate(e,t){if(e===void 0){r.clear(),o.clear(),i=0,a.clear();return}let n=t===void 0?`${e}/`:s(e,t);for(let e of o.keys())(t===void 0?e.startsWith(n):e===n)&&o.delete(e);for(let[e,a]of r)(t===void 0?e.startsWith(n):e===n)&&(r.delete(e),i-=a.bytes);for(let e of[...a.keys()])(t===void 0?e.startsWith(n):e===n)&&a.delete(e)},stats(){return{entries:r.size,bytes:i,handedOut:a.size}}}}function fi(e,t,n){if(!t)return{chat:e,outcome:`new`};let r=H(t);if(H(e))return li(e)||console.warn(`[plugin] edits to the body of a chat that was not loaded were ignored; read it with getChatFromIndex first`),ui(t,e),{chat:t,outcome:`unchanged`};if(t.id&&n.isGenerating?.(t.id))return!r&&n.equal(e,t)?{chat:t,outcome:`unchanged`}:{chat:t,outcome:`deferred`};if(r){let r=t.id?n.hydrator.handedOutFingerprint(n.chaId,t.id):void 0;return r!==void 0&&r===ci(e)?(ui(t,e),{chat:t,outcome:`unchanged`}):r===void 0&&(!Array.isArray(e.message)||e.message.length===0)?(console.warn(`[plugin] a chat that was not loaded was written back without messages — kept the stored chat (read it with getChatFromIndex first)`),{chat:t,outcome:`refused`}):(!e.id&&t.id&&(e.id=t.id),delete e._placeholder,{chat:e,outcome:`changed`})}return n.equal(e,t)?{chat:t,outcome:`unchanged`}:(!e.id&&t.id&&(e.id=t.id),{chat:e,outcome:`changed`})}function pi(e,t,n){let r=new Map;for(let e of t??[])e?.id&&!r.has(e.id)&&r.set(e.id,e);let i=new Set,a=[],o=[];for(let t of e){if(!t||typeof t!=`object`){a.push(t);continue}let e=t.id&&!i.has(t.id)?r.get(t.id):void 0;t.id&&i.add(t.id);let{chat:s,outcome:c}=e?fi(t,e,n):{chat:t,outcome:`new`};a.push(s),o.push({chatId:t.id,outcome:c,incoming:t})}return{chats:a,entries:o}}function mi(e){return e?.chatId?`id:${e.chatId}`:`v:${e?.role}\u0000${e?.time??``}\u0000${e?.data??``}`}function hi(e,t,n,r=6e4){let i=t.filter(e=>typeof e?.time==`number`&&e.time>=n-r);if(i.length===0)return e;let a=new Map(i.map(e=>[mi(e),e])),o=new Set,s=e.map(e=>{let t=mi(e),n=a.get(t);return n?(o.add(t),n):e});for(let e of i)o.has(mi(e))||s.push(e);return s}var gi=e(ti(),1),U=di((e,t,n)=>ze(e,t,n),{cacheLimitBytes:(Pe?32:96)*1024*1024});typeof window<`u`&&window.addEventListener(`risu-sync-data-arrived`,()=>U.invalidate());var _i=50331648;async function vi(e){return!e?.chaId||!Array.isArray(e.chats)||await U.fillChats(e.chats,e.chaId,{concurrency:Pe?2:6}),e}async function yi(e){let t={filled:0,left:0,loadedBytes:0};if(!Array.isArray(e.characters))return t;let n=A.db.characters?.[r(O)]?.chaId,i=[...e.characters].sort((e,t)=>Number(t?.chaId===n)-Number(e?.chaId===n));for(let e of i){if(!e?.chaId||!Array.isArray(e.chats))continue;let r=!!n&&e.chaId===n,i=await U.fillChats(e.chats,e.chaId,{concurrency:Pe?2:6,loadBudgetBytes:r?void 0:Math.max(0,_i-t.loadedBytes)});t.filled+=i.filled,t.left+=i.left,t.loadedBytes+=i.loadedBytes}return t.left>0&&console.warn(`[plugin] getDatabase(): ${t.left} chat(s) were not loaded (over the ${_i/1024/1024}MB read budget) and keep _placeholder: true — read them with getChatFromIndex`),t}async function bi(e,t,n){return U.loadChat(e,t,n)}function xi(e){return{chaId:e,hydrator:U,isGenerating:e=>ke(Ee(e)),equal:(e,t)=>(0,gi.default)(e,t)}}function Si(e,t){if(e!==r(O))return!1;let n=A.db.characters?.[e];return!!t&&n?.chats?.[n.chatPage]?.id===t}function Ci(e){return(A.db.characters??[]).findIndex(t=>t?.chaId===e)}function wi(e,t,n){for(let n of t)n.chatId&&(n.outcome===`changed`||n.outcome===`new`?(U.invalidate(e,n.chatId),me(e,n.chatId)):n.outcome===`deferred`&&ji(e,n.chatId,n.incoming).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)}));n.trackCharacter&&ge(e),_e()}function Ti(e,t){if(!e||typeof e!=`object`||!Array.isArray(e.chats)||!t?.chaId||e.chaId!==void 0&&e.chaId!==t.chaId)return[];let{chats:n,entries:r}=pi(e.chats,t.chats,xi(t.chaId));return e.chats=n.map(e=>e&&typeof e==`object`&&!H(e)?Fe(e):e),r}function Ei(e,t){if(V(),!e)return;let n=Ci(e);wi(e,t,{trackCharacter:n!==-1&&n!==r(O)})}function Di(e,t){let n=A.db.characters?.[e];if(!n)return;let r=Ti(t,n);A.db.characters[e]=t,Ei(A.db.characters[e]?.chaId??n.chaId,r)}function Oi(e){if(!Array.isArray(e))return()=>{};V();let t=new Map;for(let e of A.db.characters??[])e?.chaId&&!t.has(e.chaId)&&t.set(e.chaId,e);let n=[];for(let r of e){let e=r?.chaId?t.get(r.chaId):void 0;e&&r!==e&&n.push({chaId:e.chaId,entries:Ti(r,e)})}return()=>{for(let{chaId:e,entries:t}of n)Ei(e,t)}}var ki=9e5;function Ai(e){return new Promise(t=>{let n,r=!1,i=e=>{r||(r=!0,clearTimeout(a),queueMicrotask(()=>n?.()),t(e))},a=setTimeout(()=>i(!1),ki);n=De.subscribe(D(`plugin-chat-wait-generation`,t=>{t.has(e)||i(!0)}))})}async function ji(e,t,n){let i=Ee(t),a=r(De).get(i)?.startedAt??Date.now();if(ke(i)&&Se()){if(Se(i)&&!Oe(i)){Ni(e,t,n,a);return}Mi(e,t,n,i,a).catch(e=>{console.warn(`[plugin] a chat write held during generation was not applied`,e)})}else await Mi(e,t,n,i,a)}async function Mi(e,t,n,r,i){for(let e=0;e<8&&ke(r);e++){if(!await Ai(r))throw Error(`chat is still generating; the plugin write was dropped`);await Promise.resolve()}Ni(e,t,n,i)}function Ni(e,t,n,a){let o=Ci(e);if(o===-1)return;let s=A.db.characters[o],c=(s.chats??[]).findIndex(e=>e?.id===t);if(c===-1)return;let l=s.chats[c],u={...n,id:t};H(l)||(u.message=hi(Array.isArray(n.message)?n.message:[],i(l.message??[]),a));let{chat:d,outcome:f}=fi(u,l,{...xi(e),isGenerating:()=>!1});(f===`changed`||f===`new`)&&(V(),s.chats[c]=Fe(d)),wi(e,[{chatId:t,outcome:f,incoming:u}],{trackCharacter:o!==r(O)})}async function Pi(e,t,n){Ne();let a=A.db.characters?.[e],o=a?.chats?.[t];if(!a||!o||!n||typeof n!=`object`)return;!n.id&&o.id&&(n.id=o.id);let s=a.chaId;n.id&&n.id!==o.id&&!H(n)&&a.chats.some((e,r)=>r!==t&&e?.id===n.id)&&(n={...n,id:o.id||N()});let c=n.id===o.id;if(H(n)){if(!c||!li(n))throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);ui(o,n),wi(s,[],{trackCharacter:e!==r(O)});return}let{chat:l,outcome:u}=fi(n,c?o:void 0,xi(s));if(u===`refused`)throw Error(`setChatToIndex: this chat is not loaded; read it with getChatFromIndex first`);if(u===`deferred`){await ji(s,o.id,n);return}if(u===`unchanged`){wi(s,[],{trackCharacter:e!==r(O)});return}V(),a.chats[t]=Fe(l);let d=a.chats[t];!c&&o.id&&U.invalidate(s,o.id),d.id&&U.invalidate(s,d.id),!Si(e,d.id)&&d.id&&await Be(s,t,d.id,i(d)),wi(s,[],{trackCharacter:e!==r(O)})}function Fi(e,t,n){return async(r,i)=>{let a=t.begin(),o=n.begin(i),s=()=>{a.end(),o()};i?.addEventListener(`abort`,s,{once:!0});try{let t=await e(r,i);return o(),t&&t.content instanceof ReadableStream?{...t,content:a.wrapContent(t.content)}:(i?.removeEventListener(`abort`,s),a.end(),t)}catch(e){throw i?.removeEventListener(`abort`,s),o(),a.end(),e}}}function Ii(e,t){let n=e.fetchStarted();return t().then(e=>(n(e?.status),e))}var Li=3e3,Ri=1e4;function zi(e){let t=(e.headers?.get?.(`content-type`)??``).toLowerCase();return t.includes(`text/event-stream`)||t.includes(`ndjson`)}function Bi(){let e=`The plugin left this response open after its reply ended; closed by RisuPost.`;try{return new DOMException(e,`AbortError`)}catch{let t=Error(e);return t.name=`AbortError`,t}}function Vi(e=Li,t=Ri,n=Date.now){let r=0,i=new Set,a,o=e=>{a!==void 0&&clearTimeout(a),a=setTimeout(s,e)};function s(){if(a=void 0,r>0)return;let e=n(),s=1/0;for(let n of[...i]){let r=e-n.lastChunkAt;r<t?s=Math.min(s,t-r):(i.delete(n),n.close())}i.size>0&&s!==1/0&&o(Math.max(s,50))}let c=()=>{r=Math.max(0,r-1),!(r>0||i.size===0)&&o(e)};return{begin(){r++,a!==void 0&&(clearTimeout(a),a=void 0);let e=!1,t=()=>{e||(e=!0,c())};return{end:t,wrapContent(e){let n=e.getReader();return new ReadableStream({async pull(e){try{let r=await n.read();r.done?(t(),e.close()):e.enqueue(r.value)}catch(n){t(),e.error(n)}},cancel(e){return t(),n.cancel(e)}})}}},active:()=>r,openCount:()=>i.size,track(t,s){if(!s||!(t instanceof Response)||!t.body||!zi(t))return t;let c=t.body.getReader(),l=!1,u,d={lastChunkAt:n(),close(){if(!l){l=!0;try{u?.error(Bi())}catch{}c.cancel().catch(()=>{})}}},f=()=>{l=!0,i.delete(d)};i.add(d),r===0&&a===void 0&&o(e);let p=new ReadableStream({start(e){u=e},async pull(e){try{let t=await c.read();if(l)return;t.done?(f(),e.close()):(d.lastChunkAt=n(),e.enqueue(t.value))}catch(t){if(l)return;f();try{e.error(t)}catch{}}},cancel(e){return f(),c.cancel(e)}},{highWaterMark:0});return new Response(p,{status:t.status,statusText:t.statusText,headers:t.headers})}}}function Hi(e){if(typeof e!=`string`||!e)return``;try{let t=new URL(e);if(t.origin&&t.origin!==`null`)return t.origin+t.pathname}catch{}return e.split(/[?#]/,1)[0]}var Ui=`__partialKeys`,Wi={characters:`chaId`,modules:`id`},Gi={characters:`coldstorage`},Ki=[`__proto__`,`constructor`,`prototype`],qi=[`include`,`exclude`];function Ji(e){return typeof e==`object`&&!!e&&!Array.isArray(e)}function W(e){if(typeof e!=`object`||!e)return!1;let t=Object.getPrototypeOf(e);return t===Object.prototype||t===null}function Yi(e){return Object.hasOwn(Wi,e)}function Xi(e){try{return JSON.stringify(e),!0}catch{return!1}}function Zi(e){let t=Gi[e];return t?[Wi[e],t]:[Wi[e]]}function Qi(e,t){if(e==null)return;if(!W(e))throw Error(`getDatabase expects options to be an object`);let n=e[t];if(n!=null){if(!W(n))throw Error(`getDatabase expects "${t}" to be an object mapping database keys to arrays of field names`);return n}}function $i(e,t,n){let r=Qi(e,t)?.[n];if(r!=null){if(!Array.isArray(r)||!r.every(e=>typeof e==`string`))throw Error(`getDatabase expects "${t}" for "${n}" to be an array of field names`);return r}}function ea(e,t){for(let n of qi)for(let r of Object.keys(Qi(e,n)??{})){if(!t.includes(r))throw Error(`getDatabase cannot filter "${r}": it is not one of the allowed database keys`);$i(e,n,r)}if(!Ji(e))return;let n=Object.keys(e).find(e=>!qi.includes(e));if(n!==void 0)throw Error(`getDatabase does not support the "${n}" option: use "include" or "exclude"`)}function ta(e,t,n){let r=$i(n,`include`,e),i=$i(n,`exclude`,e);if(!r&&!i||typeof t!=`object`||!t)return{value:t,filtered:!1};let a=!1,o=(e,t=[])=>{let n=Object.keys(e),o=r??n.filter(e=>!i?.includes(e)),s={};for(let t of o)Object.hasOwn(e,t)&&(s[t]=e[t]);for(let n of t)Object.hasOwn(e,n)&&(s[n]=e[n]);return Object.keys(s).length<n.length&&(a=!0),s},s=Yi(e)?Zi(e):[],c=Array.isArray(t)?t.map(e=>Ji(e)?o(e,s):e):o(t);return a?{value:c,filtered:!0}:{value:t,filtered:!1}}function na(e){if(!Ji(e)||!Object.hasOwn(e,`__partialKeys`))return{db:e,dropped:[]};let{[Ui]:t,...n}=e,r=Array.isArray(t)?t.filter(e=>typeof e==`string`&&Object.hasOwn(n,e)):[];for(let e of r)delete n[e];return{db:n,dropped:r}}function ra(e){if(!Array.isArray(e)||e.length===0)return!1;for(let t=0;t<e.length;t++){let n=e[t],r=typeof n==`number`&&Number.isInteger(n)&&n>=0,i=typeof n==`string`&&!Ki.includes(n);if(!r&&!i)return!1}return!0}function G(e){return e.join(`.`)}function ia(e,t){return t.length<=e.length&&t.every((t,n)=>String(t)===String(e[n]))}function aa(e,t){return ia(e,t)||ia(t,e)}function oa(e){let t=[],n=``;for(let r of e)n+=`${JSON.stringify(String(r))}/`,t.push(n);return t}function sa(e,t){return Array.isArray(e)?typeof t==`number`&&t<e.length:W(e)&&Object.hasOwn(e,t)}function ca(e,t){let n=Error(`patchDatabase cannot find "${G(t)}"`),r=e;for(let e of t.slice(0,-1)){if(!sa(r,e))throw n;r=r[e]}if(!(Array.isArray(r)?sa(r,t[t.length-1]):W(r)))throw n;return r}function la(e){return Array.isArray(e)&&e.some(e=>W(e)&&e.op===`test`)}function ua(e,t,n){if(!Array.isArray(t))throw Error(`patchDatabase expects an array of operations`);let r=[],i=new Set,a=new Set;for(let o=0;o<t.length;o++){let s=t[o];if(!W(s)||!ra(s.path))throw Error(`patchDatabase operation ${o} needs a "path" made of field names and array indexes`);let c=s.path;if(typeof c[0]!=`string`||!n.allowedKeys.includes(c[0]))throw Error(`patchDatabase does not support "${c[0]}"`);if(s.op===`test`){let t=ca(e,c),n=c[c.length-1],r=sa(t,n)?t[n]:void 0;if(!(0,gi.default)(r,s.value))throw Error(`patchDatabase test failed at "${G(c)}"`);continue}if(s.op!==`replace`)throw Error(`patchDatabase operation ${o} needs "op" to be "replace" or "test"`);if(s.value===void 0||!Xi(s.value))throw Error(`patchDatabase cannot write "${G(c)}": it needs a value that can be encoded as JSON`);let l=n.readOnlyPaths.find(e=>aa(c,e));if(l)throw Error(`patchDatabase cannot write "${G(c)}": "${G(l)}" is read-only`);let u=oa(c),d=u[u.length-1];if(a.has(d)||u.some(e=>i.has(e)))throw Error(`patchDatabase cannot write "${G(c)}": another operation in the same patch already writes there`);let f=ca(e,c),p=c[c.length-1];if(!sa(f,p)&&p in f)throw Error(`patchDatabase cannot create "${G(c)}": every object already inherits a member with that name`);r.push({path:c,parent:f,value:s.value}),i.add(d);for(let e of u.slice(0,-1))a.add(e)}let o=new Set,s=()=>{for(let{path:t}of r){if(t[0]!==`characters`)continue;let n=t.length===1?e.characters:[e.characters?.[t[1]]];for(let e of Array.isArray(n)?n:[])W(e)&&typeof e[Wi.characters]==`string`&&o.add(e[Wi.characters])}};s();for(let{path:e,parent:t,value:n}of r)t[e[e.length-1]]=n;return s(),{characterIds:[...o]}}var da=`pluginCustomStorage`;function fa(e,t,n){let r=new Map;if(Array.isArray(t))for(let i of t){if(!Array.isArray(i?.path))continue;let[t,a]=i.path;if(n.includes(t)){if(t===da)r.set(t,dn());else{let n=e[t];Array.isArray(n)&&Number.isInteger(a)?r.set(`${t}:${a}`,n[a]):r.set(t,n)}}}return[...r.values()]}async function pa(e,t,n,r,i){if(!Array.isArray(t))throw Error(`patchDatabase expects an array of operations`);let a=new Set,o=new Set,s=[];for(let e of t){if(!Array.isArray(e?.path))continue;let[t,n]=e.path;if(t===da){if(typeof n!=`string`)throw Error(`patchDatabase needs an individual plugin storage key`);(e.op===`test`||e.path.length>2)&&a.add(n),e.op===`replace`&&o.add(n)}e.op===`replace`&&s.push(e.path)}let c=Object.create(null);if(a.size){let e=dn();if(await Promise.all([...a].map(async e=>{let t=await on(e);t!==null&&(c[e]=structuredClone(t))})),i?.(),e!==dn())throw Error(`Plugin storage changed during patchDatabase. Read the data again and retry.`)}Ne();let l=e(),u=new Map;for(let e of s){let[t,n,r,i,a]=e;if(t===`characters`){if(e.length<3||r===`chaId`||r===`additionalAssetManifest`)throw Error(`patchDatabase must address an individual character field`);let t=l.characters[n];if(r===`additionalAssets`&&t?.additionalAssetManifest)throw Error(`Use getCharacterFromIndex and setCharacterToIndex to edit assets stored on the server`);if(r===`chats`){let n=t?.chats?.[i];if(!n?.id||n._placeholder||n._stub||e.length<5||a===`id`||a===`_placeholder`||a===`_stub`)throw Error(`Use getChatFromIndex and setChatToIndex to replace a chat or edit an unopened chat`);let r=Ee(n.id);if(ke(r)&&!Se(r))throw Error(`patchDatabase cannot edit a generating chat. Use setChatToIndex or wait for the reply.`);let o=u.get(t.chaId)??new Set;o.add(n.id),u.set(t.chaId,o)}}if(t===`modules`||t===`personas`){let a=t===`modules`?l.modules?.[n]:l.personas?.[n]?.embeddedModule,o=t===`modules`?r:i;if(e.length<3||o===`assetManifest`||a?.assetManifest&&(o===`assets`||t===`personas`&&r===`embeddedModule`&&i==null))throw Error(`Use a complete database snapshot to replace modules, personas or server-backed asset lists`)}}let d=a.size||o.size?{...l,pluginCustomStorage:c}:l,{characterIds:f}=ua(d,t,{allowedKeys:n,readOnlyPaths:[[`plugins`]]});if(d!==l){for(let[e,t]of s)t===void 0&&(l[e]=d[e]);for(let e of o)L(e,c[e]),r?.(e)}f.length&&V();for(let e of f)ge(e);for(let[e,t]of u)for(let n of t)me(e,n);return!0}function ma(e,t,n){async function r(r,a,o,s=!1){if(!t())return o;let c,l=()=>{if(c)return;let e=i(r());c=()=>(0,gi.default)(e,r())},u=[e(`dbWrite`,`periodically`,l)];if(s&&u.push(e(`db`,`periodically`,l)),!(await Promise.all(u)).every(Boolean)||!t())return o;let d=()=>{if(!t())throw Error(`The plugin was unloaded before its write completed.`);if(c&&!c())throw n(),Error(`The target changed during permission approval. Read the data again and retry the write.`)};return d(),a(d)}function a(e,t){return(...n)=>r(()=>e(...n),()=>t(...n),void 0)}return{run:r,setter:a}}function ha(e){if(!Array.isArray(e))throw TypeError(`Expected an array of strings`);let t=new Set;for(let n of e){if(typeof n!=`string`)throw TypeError(`Expected an array of strings`);t.add(n)}return[...t]}var ga=class{__classType=`REMOTE_REQUIRED`;#e;#t;#n=new Set;#r=Promise.resolve();constructor(e,t){this.#e=e,this.#t=t}addText(e){let t=this.#r.then(async()=>{if(!await this.#t())return;let t=ha(e).filter(e=>!this.#n.has(e));if(t.length)try{await this.#e.addText(t);for(let e of t)this.#n.add(e)}catch(e){for(let e of this.#e.vectors)this.#n.add(e.content);throw e}});return this.#r=t.catch(()=>{}),t}async similaritySearchScored(e){if(await this.#r,!await this.#t())return[];if(typeof e!=`string`)throw TypeError(`query must be a string`);return this.#n.size?this.#e.similaritySearchScored(e):[]}};function _a(e,t){return{async similaritySearchScored(n,r){if(!await e())return[];if(typeof n!=`string`)throw TypeError(`query must be a string`);let i=ha(r);if(!i.length)return[];let a=t();return await a.addText(i),await e()?a.similaritySearchScored(n):[]},async createEmbeddingIndex(){return await e()?new ga(t(),e):null}}}function va(e){let t=e.now??(()=>Date.now()),n=new Map;function r(r){if(n.has(r))return;let i=t(),a=null,o=null,s=!1,c=()=>{s=!0,o&&clearTimeout(o),o=null,n.get(r)===c&&n.delete(r)},l=()=>{if(o=null,s)return;let n=t(),u=n-i<3e4&&e.busy(r);e.live()||u?a=null:a===null&&(a=n),a!==null&&n-a>=2e3?(c(),Promise.resolve().then(()=>e.restart(r)).catch(e=>{console.error(`[RisuAI Plugin: ${r}] Restart after back failed:`,e)})):o=setTimeout(l,250)};n.set(r,c),l()}function i(e){n.get(e)?.()}return{schedule:r,cancel:i,pending:e=>n.has(e)}}var ya=67108864,K=new Map,ba=0;function xa(e){let t=K.get(e);if(t)return K.delete(e),K.set(e,t),t.items;let n=pt(e);return n&&wa(e,n),n??void 0}var Sa=Symbol(`risu.plugin.hydrated`);function Ca(e,t){Object.defineProperty(e,Sa,{value:t,enumerable:!1,configurable:!0,writable:!0})}function wa(e,t){let n=0;for(let e of t)for(let t of e)n+=t.length*2;if(n>ya)return;let r=K.get(e);r&&(K.delete(e),ba-=r.bytes),K.set(e,{items:t,bytes:n}),ba+=n;for(let[e,t]of K){if(ba<=ya)break;K.delete(e),ba-=t.bytes}}async function Ta(e){let t=xa(e.id);if(t)return t;let n=await ut(e);return wa(e.id,n),n}var Ea=4096,q=new Map;function Da(e){let t=2166136261,n=16777619,r=e.map(e=>e.join(`\0`)).join(``);for(let e=0;e<r.length;e++){let i=r.charCodeAt(e);t=Math.imul(t^i,16777619),n=Math.imul(n^i,789269053)+2654435769}return`${e.length}:${(t>>>0).toString(16)}:${(n>>>0).toString(16)}`}function Oa(e,t){q.size>=Ea&&q.delete(q.keys().next().value),q.set(e,Da(t))}function ka(e,t){let n=q.get(e.id);if(n!==void 0)return n===Da(t);let r=xa(e.id);return!!r&&Na(r,t)}function Aa(e,t,n,r,i){if(ka(e,n))return`restore`;let a=t[Sa];return a!==void 0&&a!==e.id?(console.warn(`[plugin] ${i} asset list was written from a stale read (manifest ${a} → ${e.id}) — keeping the stored manifest, discarding the write`),`discard`):a===e.id||!r&&q.has(e.id)?`inline`:(console.warn(`[plugin] ${i} asset list was written from a lazy (never hydrated) read — keeping the stored manifest, discarding the write`),`discard`)}async function ja(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;try{let t=await Ta(e.additionalAssetManifest);Oa(e.additionalAssetManifest.id,t),Ca(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest}catch(e){console.warn(`[plugin] failed to load character assets for plugin snapshot`,e)}return e}function Ma(e){if(!e||Array.isArray(e.additionalAssets)||!e.additionalAssetManifest)return e;let t=xa(e.additionalAssetManifest.id);return t&&(Oa(e.additionalAssetManifest.id,t),Ca(e,e.additionalAssetManifest.id),e.additionalAssets=t.map(e=>[...e]),delete e.additionalAssetManifest),e}function Na(e,t){if(e.length!==t.length)return!1;for(let n=0;n<e.length;n++){let r=e[n],i=t[n];if(r.length!==i.length)return!1;for(let e=0;e<r.length;e++)if(r[e]!==i[e])return!1}return!0}function Pa(e,t){let n=t?.additionalAssetManifest;return!e||!n||!Array.isArray(e.additionalAssets)||(Aa(n,e,e.additionalAssets,!!e.additionalAssetManifest,`character`)===`inline`?delete e.additionalAssetManifest:(delete e.additionalAssets,e.additionalAssetManifest=n)),e}async function Fa(e){if(!e||Array.isArray(e.assets)||!e.assetManifest)return e;try{let t=await Ta(e.assetManifest);Oa(e.assetManifest.id,t),Ca(e,e.assetManifest.id),e.assets=t.map(e=>[...e]),delete e.assetManifest}catch(e){console.warn(`[plugin] failed to load module assets for plugin snapshot`,e)}return e}async function Ia(e){let t=[...Array.isArray(e.modules)?e.modules:[],...Array.isArray(e.personas)?e.personas.map(e=>e?.embeddedModule):[]],n=Array.isArray(e.characters)?e.characters:[];await Promise.all([...t.map(e=>Fa(e)),...n.map(e=>ja(e))])}function La(e,t){let n=t?.assetManifest;return!e||!n||!Array.isArray(e.assets)||(Aa(n,e,e.assets,!!e.assetManifest,`module`)===`inline`?delete e.assetManifest:(delete e.assets,e.assetManifest=n)),e}function Ra(e,t,n){if(!Array.isArray(t)||!n)return t;if(e===`characters`){let e=new Map((n.characters??[]).map(e=>[e?.chaId,e]));for(let n of t)n&&n.chaId!==void 0&&Pa(n,e.get(n.chaId))}else if(e===`modules`){let e=new Map((n.modules??[]).map(e=>[e?.id,e]));for(let n of t)n&&La(n,e.get(n.id))}else if(e===`personas`){let e=new Map((n.personas??[]).map(e=>[e?.id,e]));t.forEach((t,r)=>{let i=(t?.id===void 0?void 0:e.get(t.id))??n.personas?.[r];t?.embeddedModule&&i?.embeddedModule&&La(t.embeddedModule,i.embeddedModule)})}return t}var za=`pluginCustomStorage`;function Ba(){return new Proxy({},{get(e,t){if(typeof t==`string`)return en(t)??void 0},set(e,t,n){return typeof t==`string`&&L(t,n),!0},deleteProperty(e,t){return typeof t==`string`&&tn(t),!0},has(e,t){return typeof t==`string`&&Xt(t)},ownKeys(){return Zt()},getOwnPropertyDescriptor(e,t){if(typeof t==`string`&&Xt(t))return{value:en(t)??void 0,writable:!0,enumerable:!0,configurable:!0}}})}function Va(e){if(e&&typeof e==`object`)for(let[t,n]of Object.entries(e))L(t,n)}function Ha(e){return e?.nodeOnlyFullStorageAccess===!0}function Ua(e,t){return e===`pluginCustomStorage`&&(Va(t),!0)}async function Wa(e,t,n){let r=await t(e),i=[...n.get()];for(let e of r){let t=i.findIndex(t=>t.name===e.name);t===-1?i.push(e):i[t]=e}n.set(i)}a();var Ga=new Map,J=[],Ka=class e{#e;#t;pluginName;__classType=`REMOTE_REQUIRED`;constructor(e,t=``,n){if(e.getAttribute(`freezed`))throw Error(`This element cannot be accessed by SafeELement`);this.#e=e,this.#t=n??e,this.pluginName=t}appendChild(e){this.#e.appendChild(e.#e)}removeChild(e){this.#e.removeChild(e.#e)}replaceChild(e,t){this.#e.replaceChild(e.#e,t.#e)}replaceWith(e){this.#e.replaceWith(e.#e)}cloneNode(t=!1){let n=this.#e.cloneNode(t);return new e(n,this.pluginName)}prepend(e){this.#e.prepend(e.#e)}remove(){this.#e.remove()}innerText(){return this.#e.innerText}textContent(){return this.#e.textContent}setTextContent(e){this.#e.textContent=e}setInnerText(e){this.#e.innerText=e}setAttribute(e,t){if(!e.startsWith(`x-`))throw Error(`Can only set attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);this.#e.setAttribute(e,t)}getAttribute(e){if(!e.startsWith(`x-`))throw Error(`Can only get attributes starting with 'x-' for security reasons. for other attributes, use dedicated methods.`);return this.#e.getAttribute(e)}setStyle(e,t){this.#e.style[e]=t}getStyle(e){return this.#e.style[e]}getStyleAttribute(){return this.#e.getAttribute(`style`)||``}setStyleAttribute(e){this.#e.setAttribute(`style`,e)}addClass(e){this.#e.classList.add(e)}removeClass(e){this.#e.classList.remove(e)}setClassName(e){this.#e.className=e}getClassName(){return this.#e.className}hasClass(e){return this.#e.classList.contains(e)}focus(){this.#e.focus()}getChildren(){let t=[];return this.#e.childNodes.forEach(n=>{n instanceof HTMLElement&&t.push(new e(n,this.pluginName))}),new Ja(t)}getParent(){return this.#e.parentElement?new e(this.#e.parentElement,this.pluginName):null}getInnerHTML(){return this.#e.innerHTML}getOuterHTML(){return this.#e.outerHTML}clientHeight(){return this.#e.clientHeight}clientWidth(){return this.#e.clientWidth}clientTop(){return this.#e.clientTop}clientLeft(){return this.#e.clientLeft}nodeName(){return this.#e.nodeName}nodeType(){return this.#e.nodeType}querySelectorAll(t){let n=this.#e.querySelectorAll(t),r=[];return n.forEach(t=>{t instanceof HTMLElement&&r.push(new e(t,this.pluginName))}),new Ja(r)}querySelector(t){let n=this.#e.querySelector(t);return n instanceof HTMLElement?new e(n,this.pluginName):null}getElementById(e){return this.querySelector(`#`+e)}getElementsByClassName(e){return this.querySelectorAll(`.`+e)}getClientRects(){return this.#e.getClientRects()}getBoundingClientRect(){return this.#e.getBoundingClientRect()}setInnerHTML(e){let t=Nt.sanitize(e);this.#e.innerHTML=t}setOuterHTML(e){let t=Nt.sanitize(e);this.#e.outerHTML=t}scrollIntoView(e){this.#e.scrollIntoView(e)}#n=new Map;async addEventListener(e,t,n){let r=typeof n==`boolean`?{capture:n}:n||{};e===`wheel`&&(r={...r,passive:!0});let i=[`click`,`dblclick`,`contextmenu`,`mousedown`,`mouseup`,`mousemove`,`mouseover`,`mouseleave`,`pointercancel`,`pointerdown`,`pointerenter`,`pointerleave`,`pointermove`,`pointerout`,`pointerover`,`pointerup`,`scroll`,`scrollend`,`wheel`],a=[`keydown`,`keyup`,`keypress`],o=N(),s=e=>e instanceof MouseEvent?{type:e.type,clientX:e.clientX,clientY:e.clientY,button:e.button,buttons:e.buttons,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:e instanceof KeyboardEvent?{type:e.type,key:e.key,code:e.code,repeat:e.repeat,altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey}:{type:e.type};if(i.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{t(s(e))},options:r};return this.#n.set(o,n),J.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}if(a.includes(e)){let n={pluginName:this.pluginName,eventTarget:this.#t,type:e,listener:e=>{let n=0;try{n=crypto.getRandomValues(new Uint32Array(1))[0]/100%100}catch{}setTimeout(()=>{t(s(e))},n)},options:r};return this.#n.set(o,n),J.push(n),n.eventTarget.addEventListener(n.type,n.listener,n.options),o}throw Error(`Event listener of type '${e}' is not allowed for security reasons.`)}removeEventListener(e,t,n){let r=this.#n.get(t);if(r){r.eventTarget.removeEventListener(r.type,r.listener,r.options);let e=J.indexOf(r);e!==-1&&J.splice(e,1),this.#n.delete(t)}}matches(e){return this.#e.matches(e)}},qa=class extends Ka{__classType=`REMOTE_REQUIRED`;constructor(e,t=``){super(e.documentElement,t,e)}createElement(e){return Ut.includes(e.toLowerCase())||(console.warn(`Creation of <${e}> elements is restricted. Creating a <div> instead.`),e=`div`),e.toLowerCase()===`a`&&console.warn(`<a> can be created but href attribute cannot be set directly for security reasons. Use .createAnchorElement(href: string) to create safe anchor elements.`),new Ka(document.createElement(e),this.pluginName)}createAnchorElement(e){let t=document.createElement(`a`);try{let n=new URL(e);if(n.protocol!==`http:`&&n.protocol!==`https:`)throw Error(`Invalid protocol`);t.setAttribute(`href`,n.toString())}catch{console.warn(`Invalid URL provided for anchor element: ${e}. Setting href to '#' instead.`),t.setAttribute(`href`,`#`)}return new Ka(t,this.pluginName)}},Ja=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e=[]){this.#e=e}at(e){return this.#e.at(e)}length(){return this.#e.length}push(e){this.#e.push(e)}},Ya=class{__classType=`REMOTE_REQUIRED`;#e;#t;#n;#r;constructor(e,t,n,r){this.#e=e,this.#t=t,this.#n=new Ja(n),this.#r=new Ja(r)}getType(){return this.#e}getTarget(){return this.#t}getAddedNodes(){return this.#n}getRemovedNodes(){return this.#r}},Xa=class{#e;__classType=`REMOTE_REQUIRED`;constructor(e,t=``){this.#e=new MutationObserver(n=>{let r=n.flatMap(e=>{let n=e.target.nodeType===Node.ELEMENT_NODE?e.target:e.target.parentElement;if(!n)return[];let r=e=>{let n=[];return e.forEach(e=>{e instanceof HTMLElement&&n.push(new Ka(e,t))}),n};return[{type:e.type,target:new Ka(n,t),addedNodes:r(e.addedNodes),removedNodes:r(e.removedNodes)}]}),i=new Ja([]);for(let e of r)i.push(new Ya(e.type,e.target,e.addedNodes,e.removedNodes));e(i)})}observe(e,t){let n=N();e.setAttribute(`x-identifier`,n);let r=document.querySelector(`[x-identifier="${n}"]`);r&&(this.#e.observe(r,t),e.setAttribute(`x-identifier`,``))}disconnect(){this.#e.disconnect()}},Za=(e,t)=>()=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)},Qa=e=>{let t=k.findIndex(t=>t.id===e);t!==-1&&k.splice(t,1)},$a=e=>{for(let t=k.length-1;t>=0;t--)k[t].pluginName===e&&k.splice(t,1)},eo=new Map;function to(e){let t=eo.get(e);if(t)return t;let n=Y.findIndex(t=>t.name===e);if(n===-1)return Promise.resolve();let[r]=Y.splice(n,1),i=no(r).finally(()=>eo.delete(e));return eo.set(e,i),i}async function no(e){let t=e.name,n=e.lifetime.close();if(n.length){let e=[];for(let r of n)try{let t=r();t instanceof Promise&&e.push(t)}catch(e){console.error(`Error in unload callback for plugin ${t}:`,e)}e.length>0&&await Promise.any([Promise.allSettled(e),ye(1e3)])}for(let e=J.length-1;e>=0;e--){let n=J[e];n.pluginName===t&&(n.eventTarget.removeEventListener(n.type,n.listener,n.options),J.splice(e,1))}try{e?.host?.terminate()}catch(e){console.error(`Error terminating plugin ${t}:`,e)}br(t)}var ro=`cache/plugin-permissions/state.json`,io=!1,ao=e=>new Promise(t=>{let n=!1,r,i=()=>{n||(n=!0,r?.(),e.removeEventListener(`abort`,i),t())};e.addEventListener(`abort`,i),r=se.subscribe(D(`plugin-permission-wait-alert`,e=>{e.type===`none`&&i()})),n&&r()}),oo=de({read:()=>It(ro),write:e=>Lt(ro,e),remove:()=>zt(ro),prompt:async e=>{let{default:t}=await o(async()=>{let{default:e}=await import(`./PluginPermissionDialog-CfwsgcW6.js`);return{default:e}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17])),{default:n}=await o(async()=>{let{default:e}=await import(`./GuardedRoot-CWKFg1CZ.js`);return{default:e}},__vite__mapDeps([18,19,1,2,3,13,6,5,4,7,10]));if(await ao(e.signal),e.signal.aborted)return null;io=!0,uo();try{return await new Promise(r=>{let i=!1,a=e=>{i||(i=!0,lr(null),r(e),setTimeout(()=>{s(o)},300))},o=c(n,{target:document.body,props:{component:t,props:{prompt:e,onDone:a},where:`plugin-permission`,onfail:()=>{i||(i=!0,lr(null),r(null))},ondismiss:()=>{s(o)}}});lr(()=>a(null))})}finally{lr(null),io=!1,uo()}},onDenied:e=>We(E.pluginPermissionDenyGuide.replace(`{}`,e.join(`", "`)))});typeof window<`u`&&window.addEventListener(`pagehide`,()=>oo.cancelAll());var so=!1,co=!1;function lo(e){e.style.zIndex=so||io?`40`:`1000`}function uo(){for(let e of z)lo(e)}function fo(){co||(co=!0,se.subscribe(D(`plugin-alert-layer`,e=>{so=e.type!==`none`;for(let e of z)lo(e)})))}async function po(){await oo.resetAll()}async function mo(e){let t=A.db.plugins?.find(t=>t.name===e);t?.script&&await oo.resetScript(await Re(new TextEncoder().encode(t.script)))}var ho=[`risuai.xyz`,`risuai.net`,`sionyw.com`],go=[`x-api-key`,`authorization`,`proxy-authorization`];function _o(e,t){if(!t||e!==`characters`&&e!==`modules`)return t;let n=e===`characters`?`additionalAssets`:`assets`,r=e===`characters`?`additionalAssetManifest`:`assetManifest`,i=t.include?.[e],a=t.exclude?.[e];return i?.includes(n)?{include:{[e]:[...i,r]}}:a?.includes(n)?{exclude:{[e]:[...a,r]}}:t}var vo=(e,t,n)=>{let a=Po({name:t.name,serving:()=>_.active()>0,prepare:Dt}),o=!0,s=fe(t.script,Re),c=async(e,r=!1,i)=>{if(n.closed)return!1;let a=await s();return!n.closed&&await oo.request(t.name,a,e,r,i)&&!n.closed},l=ma(c,()=>!n.closed,()=>He(E.pluginWriteTargetChanged.replace(`{}`,t.name))),u=e=>{let t=A.db;return Object.keys(e??{}).map(e=>e!==`pluginCustomStorage`&&$.includes(e)?t[e]:dn())},d=e=>{let{db:n,dropped:r}=na(e);for(let e of r)console.warn(`[RisuPost: ${t.name}] Ignored a partial "${e}" write. Use patchDatabase to change individual fields.`);return n},f=async()=>{let e=A.db.characters?.[M()];return await vi(await ja(e&&i(e)))},p=e=>A.db.characters?.[Ae(e?.chaId)],m=e=>{let t=A.db.characters;return t[Object.keys(t)[e]]},h=l.setter(p,e=>{a.setChar(Pa(e,p(e)))}),g=e=>({...e??{},...e?.logCategory?{}:{logCategory:`other`,logSource:`plugin`},logPlugin:t.name}),_=Vi(),v=$e(),y=!1,b=new Set,x=new Set;return{..._a(()=>c(`embedding`,`periodically`),()=>new mn),risuFetch:(e,t)=>{console.error(`[DEPRECATION WARNING] risuFetch is deprecated and will be removed in future versions. Please use nativeFetch instead.`);for(let t of ho)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)go.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to only work with nativeFetch.`);return Ii(v,()=>a.risuFetch(e,g(t)))},nativeFetch:(e,t)=>{for(let t of ho)if(e.toLowerCase().includes(t))throw Error(`Requests to ${t} are blocked for security reasons.`);let n=t?.headers||{};for(let e in n)go.includes(e.toLowerCase())&&console.warn(`Request contains potentially sensitive header '${e}'. handling of such headers may be changed to use server-side approch with write-only api access in the future for better security.`);let r=_.active()>0;return Ii(v,()=>a.nativeFetch(e,g(t))).then(wt).then(e=>_.track(e,r))},getChar:f,setChar:h,addProvider:(e,i,a)=>{if(n.closed)return;console.warn(`[WARN] addProvider is a powerful API that can potentially be unsafe if used incorrectly. addProvider's functionality might be limited or changed in future updates to ensure security. please use other APIs if possible.`);let o=r(I);o.push(e);let s=async(e,n)=>await c(`provider`,`periodically`)?(e.mode=`v3`,l(e,n)):{success:!1,content:`Provider permission denied for plugin '${t.name}'`},l=Fi(i,_,v);F.providers.set(e,s),F.providerOptions.set(e,a??{}),I.set(o);let u={id:`pluginmodel:::${e}`,name:a?.model?.name??e,shortName:a?.model?.shortName??e,fullName:a?.model?.fullName??e,internalID:a?.model?.internalID??`pluginmodel:::${e}`,provider:it.AsIs,format:rt.Plugin,flags:a?.model?.flags??[at.hasFullSystemPrompt],parameters:a?.model?.parameters??[`temperature`,`top_p`,`frequency_penalty`,`presence_penalty`,`repetition_penalty`,`min_p`,`top_a`,`top_k`,`thinking_tokens`],tokenizer:a?.model?.tokenizer??ot.Unknown};Qe.push(u),n.add(()=>{let t=F.providers.get(e);(t===s||t===void 0)&&(F.providers.delete(e),F.providerOptions.delete(e));let n=r(I),i=n.indexOf(e);i!==-1&&(n.splice(i,1),I.set(n));let a=Qe.indexOf(u);a!==-1&&Qe.splice(a,1)})},addTTSPreprocessor:async e=>{gt(e),n.add(()=>vt(e))},addTTSPostprocessor:async e=>{bt(e),n.add(()=>ht(e))},addRisuScriptHandler:(e,t)=>{n.closed||(a.addRisuScriptHandler(e,t),n.add(()=>a.removeRisuScriptHandler(e,t)))},removeRisuScriptHandler:a.removeRisuScriptHandler,addRisuReplacer:async(e,t)=>{await c(`replacer`,`periodically`)&&(n.closed||(a.addRisuReplacer(e,t),n.add(()=>a.removeRisuReplacer(e,t))))},removeRisuReplacer:a.removeRisuReplacer,addRisuChatListener:async(e,t)=>{await c(`replacer`,`periodically`)&&(n.closed||(a.addRisuChatListener(e,t),n.add(()=>a.removeRisuChatListener(e,t))))},removeRisuChatListener:a.removeRisuChatListener,setDatabaseLite:l.setter(u,e=>{if(e=d(e),e&&Object.hasOwn(e,`plugins`)){let t={...e};return delete t.plugins,a.setDatabaseLite(t)}return a.setDatabaseLite(e)}),setDatabase:l.setter(u,e=>a.setDatabase(d(e))),loadPlugins:a.loadPlugins,readImage:a.readImage,readInlay:async e=>await c(`inlay`,`periodically`)?await fn(e):null,createInlay:async(e,t)=>{if(!await c(`inlay`,`periodically`))return null;let n=typeof e==`object`&&!!e&&!(e instanceof Uint8Array)&&!(e instanceof ArrayBuffer)&&!ArrayBuffer.isView(e)&&!(typeof Blob<`u`&&e instanceof Blob)&&`data`in e,r=n?e.data:e,i=(n?e.name:void 0)??t?.name,a=(n?e.ext:void 0)??t?.ext,o,s;if(r instanceof Uint8Array)o=r;else if(r instanceof ArrayBuffer)o=new Uint8Array(r);else if(ArrayBuffer.isView(r))o=new Uint8Array(r.buffer,r.byteOffset,r.byteLength);else if(typeof Blob<`u`&&r instanceof Blob)o=new Uint8Array(await r.arrayBuffer()),r.type&&r.type.includes(`/`)&&(s=r.type.split(`/`)[1]?.split(`;`)[0]?.toLowerCase());else if(typeof r==`string`){let e=/^data:([^;,]+);base64,(.*)$/i.exec(r),t=e?e[2]:r;e?.[1]?.includes(`/`)&&(s=e[1].split(`/`)[1]?.toLowerCase());let n=atob(t);o=new Uint8Array(n.length);for(let e=0;e<n.length;e++)o[e]=n.charCodeAt(e)}else throw Error(`createInlay: unsupported data type`);s===`jpeg`&&(s=`jpg`);let l=(a?.replace(/^\./,``)||s||`png`).toLowerCase(),u=i&&i.includes(`.`)?i:`${i||`inlay`}.${l}`;return await pn({name:u,data:o})},saveAsset:a.saveAsset,getDatabase:async(e=`all`,n)=>{if(ea(n,$),!await c(`db`,`periodically`))return null;let r=A.db,a={},o=new Set;for(let t of $){if(e!==`all`&&!e.includes(t))continue;let s=ta(t,r[t],_o(t,n));s.filtered&&o.add(t),a[t]=i(s.value)}if(await Ia(a),await yi(a),`pluginCustomStorage`in a&&(Ha(t)?a[za]=await un():yo.has(t.name)||(yo.add(t.name),console.warn(`[RisuAI Plugin: ${t.name}] getDatabase() returns an empty pluginCustomStorage on PocketRisu. Read other plugins' values with pluginStorage.getItem(key), or allow full storage access for this plugin in Settings > Plugins. See docs/en/plugin-storage.md.`))),n)for(let e of Object.keys(a)){let t=ta(e,a[e],n);t.filtered&&o.add(e),a[e]=t.value}return o.size&&(a[Ui]=[...o]),a},patchDatabase:e=>l.run(()=>fa(A.db,e,$),n=>pa(()=>A.db,e,$,e=>Vt(`save`,e,t.name),n),!1,la(e)),installPlugin:Io,changeColorScheme:e=>{Ye(e)},setColorScheme:e=>{for(let t of[`bgcolor`,`darkbg`,`borderc`,`selected`,`draculared`,`textcolor`,`textcolor2`,`darkBorderc`,`darkbutton`,`type`])if(typeof e[t]!=`string`)throw Error(`Invalid color scheme: missing or invalid '${t}'`);if(e.type!==`light`&&e.type!==`dark`)throw Error(`Invalid color scheme type: must be "light" or "dark"`);let t=A.db;t.colorSchemeName=`custom`,t.colorScheme=e,Xe()},getColorScheme:()=>{let e=A.db;return{name:e.colorSchemeName,scheme:i(e.colorScheme)}},changeTextTheme:e=>{if(![`standard`,`highcontrast`].includes(e))throw Error(`Invalid text theme: ${e}`);let t=A.db;t.textTheme=e,Je()},setCustomTextTheme:e=>{for(let t of[`FontColorStandard`,`FontColorBold`,`FontColorItalic`,`FontColorItalicBold`,`FontColorQuote1`,`FontColorQuote2`])if(typeof e[t]!=`string`)throw Error(`Invalid text theme: missing or invalid '${t}'`);let t=A.db;t.textTheme=`custom`,t.customTextTheme=e,Je()},getTextTheme:()=>{let e=A.db;return{name:e.textTheme,customTheme:i(e.customTextTheme)}},getArg:a.getArg,setArg:a.setArg,getArgument:async e=>{let n=P();for(let r of n.plugins)if(r.name===t.name)return r.realArg[e]},setArgument:async(e,n)=>{let r=P();for(let i of r.plugins)i.name===t.name&&!Object.is(i.realArg[e],n)&&(i.realArg[e]=n,o&&(o=!1,await he()))},getCharacterFromIndex:async e=>{let t=A.db,n=Object.keys(t.characters)[e];return n?await vi(await ja(i(t.characters[n]))):null},setCharacterToIndex:l.setter(m,(e,t)=>{let n=A.db,r=Object.keys(n.characters)[e];r&&Di(Number(r),Pa(t,n.characters[r]))}),getChatFromIndex:async(e,t)=>{let n=A.db,r=Object.keys(n.characters)[e];if(r){let e=n.characters[r].chats?.[t];if(e)return e._placeholder?e.id?await bi(n.characters[r].chaId,t,i(e)):null:i(e)}return null},parseRisuChat:async(e,t)=>{let n=A.db.characters[M()];if(!n)throw Error(`No character selected`);let r=n.chats?.[Me(n)];if(!r)throw Error(`No active chat found`);let i=t?.messageIndex??-1;if(!Number.isInteger(i)||i<-1||i>=r.message.length)throw Error(`Invalid messageIndex: ${i}`);let a=t?.role,o={...a?{chatRole:a}:{},...t?.cbsConditions??{}},s=yt(e??``,{chara:n,chatID:i,role:a,runVar:t?.runVar,rmVar:t?.rmVar,tokenizeAccurate:t?.tokenizeAccurate,cbsConditions:o});return t?.processRegex?(await mt(n,s,`editprocess`,i,o)).data:s},setChatToIndex:l.setter((e,t)=>{let n=m(e);return[n?.chaId,n?.chats?.[t]]},async(e,t,n)=>{let r=A.db,i=Object.keys(r.characters)[e];i&&await Pi(Number(i),t,n)}),getCurrentCharacterIndex:()=>M(),getCurrentChatIndex:()=>{let e=A.db,t=M(),n=Me(e.characters?.[t]);return typeof n==`number`?n:-1},getDeactivatedCharacterIds:async()=>await c(`db`,`periodically`)?(A.db.nodeOnlyArchivedCharacters??[]).filter(e=>e?.chaId&&!e.trashedAt).map(e=>e.chaId):null,getCurrentLorebookEntries:()=>{let e=M(),t=A.db.characters[e];if(!t)return[];let n=Me(t),r=t.globalLore??[],a=t.chats?.[n]?.localLore??[],o=je(e,()=>Ot(),n);return i(r.concat(a).concat(o))},getCharacter:f,setCharacter:h,showContainer:(n=`fullscreen`)=>{let r=er(e);switch(e.style.display=`block`,n){case`fullscreen`:e.parentElement!==document.body&&document.body.appendChild(e),e.style.position=`fixed`,e.style.top=`0`,e.style.left=`0`,e.style.width=`100%`,e.style.height=`100%`,e.style.border=`none`,tr(e,r),or(e,()=>So.schedule(t.name)),So.cancel(t.name),fo(),lo(e);break;default:return}},hideContainer:()=>{ir(e)},getRootDocument:async()=>await c(`mainDom`)?new qa(document,t.name):null,registerSetting:(e,r,i=``,a=`none`,o)=>{if(a!==`html`&&a!==`img`&&a!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof e!=`string`||e.trim()===``)throw Error(`name must be a non-empty string`);if(n.closed)return null;let s=o||N(),c={id:s,name:e,icon:i,iconType:a,callback:()=>{try{let e=r();e&&typeof e.then==`function`&&Promise.resolve(e).catch(e=>{console.error(`[RisuAI Plugin: ${t.name}] Setting menu callback failed:`,e)})}catch(e){console.error(`[RisuAI Plugin: ${t.name}] Setting menu callback threw:`,e)}},pluginName:t.name},l=ie.findIndex(e=>e.id===s);return l===-1?ie.push(c):ie[l]=c,b.has(s)||(b.add(s),n.add(Za(s,ie))),{id:s}},registerBodyIntercepter:async e=>{if(await c(`replacer`)===!1||n.closed)return null;let t=N();return le.push({id:t,callback:e}),n.add(()=>{let e=le.findIndex(e=>e.id===t);e!==-1&&le.splice(e,1)}),{id:t}},unregisterBodyIntercepter:e=>{let t=le.findIndex(t=>t.id===e);t!==-1&&le.splice(t,1)},registerButton:(e,r)=>{if(n.closed)return null;let{name:i,icon:a,iconType:o,location:s,id:c}=e;if(s||=`action`,o!==`html`&&o!==`img`&&o!==`none`)throw Error(`iconType must be 'html', 'img' or 'none'`);if(typeof i!=`string`||i.trim()===``)throw Error(`name must be a non-empty string`);if(typeof a!=`string`)throw Error(`icon must be a string`);let l=c||N(),u={name:i,icon:a,iconType:o,callback:()=>{try{let e=r();e&&typeof e.then==`function`&&Promise.resolve(e).catch(e=>{console.error(`[RisuAI Plugin: ${t.name}] Button callback failed:`,e)})}catch(e){console.error(`[RisuAI Plugin: ${t.name}] Button callback threw:`,e)}},id:l,pluginName:t.name},d=[ne,re,ae];for(let e of d){let t=e.findIndex(e=>e.id===l);if(t!==-1)return e[t]=u,x.has(l)||(x.add(l),n.add(Za(l,e))),{id:l}}switch(s){case`action`:ne.push(u),x.has(u.id)||(x.add(u.id),n.add(Za(u.id,ne)));break;case`hamburger`:re.push(u),x.has(u.id)||(x.add(u.id),n.add(Za(u.id,re)));break;case`chat`:ae.push(u),x.has(u.id)||(x.add(u.id),n.add(Za(u.id,ae)));break;default:throw Error(`Invalid location for button`)}return{id:l}},setChatPanel:(e,r={})=>{if(n.closed)return null;let i=r.id||`${t.name}:default`;if(e===null||e===``)return Qa(i),{id:i};if(typeof e!=`string`)throw Error(`content must be a string or null`);let a={id:i,pluginName:t.name,html:Nt.sanitize(e),className:typeof r.className==`string`?Nt.sanitize(r.className,{ALLOWED_TAGS:[],ALLOWED_ATTR:[]}):void 0},o=k.findIndex(e=>e.id===i);return o===-1?k.push(a):k[o]=a,y||(y=!0,n.add(()=>$a(t.name))),{id:i}},registerMCP:Pt,unregisterMCP:At,unregisterUIPart:e=>{let t=t=>{let n=t.findIndex(t=>t.id===e);n!==-1&&t.splice(n,1)};t(ie),t(ne),t(re),t(ae),Qa(e)},log:e=>{},createMutationObserver(e){let r=new Xa(e,t.name);return n.add(()=>{r.disconnect()}),r},onUnload:e=>{n.closed||n.add(e)},getFetchLogs:async()=>await c(`fetchLogs`)?(await dt()).map(e=>({url:Hi(e.url),body:e.requestBody??``,status:e.status,response:e.responseBody,timestamp:e.timestamp})):null,alert:e=>Ge(e),alertConfirm:e=>Ue(e),alertError:e=>Ke(e),getRuntimeInfo:()=>({apiVersion:`3.0`,platform:`web`,saveMethod:Ve.isAccount?`account`:`local`}),getLocalPluginStorage:()=>new Kt(t.name),checkCharOrder:ft,requestPluginPermission:async e=>{let t=ue(e);return t?c(t):!1},_getOldKeys:()=>Object.keys(a),_getPropertiesForInitialization:()=>{let e={apiVersion:`3.0`,apiVersionCompatibleWith:[`3.0`]};return e.list=Object.keys(e),e},_getPluginStorage:async e=>await on(e)??null,_setPluginStorage:async(e,n)=>{try{await $t(e,n)}catch(n){return console.error(`[RisuAI Plugin: ${t.name}] pluginStorage.setItem("${e}") failed`,n),!1}Vt(`save`,e,t.name)},_removePluginStorage:async e=>{await an(e),Bt(`save`,e)},_clearPluginStorage:async()=>{await cn(),Ht(`save`)},_keyPluginStorage:sn,_keysPluginStorage:Zt,_lengthPluginStorage:ln,_getSafeLocalStorage:a.safeLocalStorage.getItem,_setSafeLocalStorage:(e,n)=>{a.safeLocalStorage.setItem(e,n),Vt(`local`,e,t.name)},_removeSafeLocalStorage:e=>{a.safeLocalStorage.removeItem(e),Bt(`local`,e)},_clearSafeLocalStorage:()=>{a.safeLocalStorage.clear(),Ht(`local`)},_keySafeLocalStorage:e=>a.safeLocalStorage.key(e),_keysSafeLocalStorage:a.safeLocalStorage.keys,_lengthSafeLocalStorage:()=>a.safeLocalStorage.length,searchTranslationCache:async e=>jt(e),getTranslationCache:async e=>Mt(e),_getAliases:()=>({pluginStorage:{getItem:`_getPluginStorage`,setItem:`_setPluginStorage`,removeItem:`_removePluginStorage`,clear:`_clearPluginStorage`,key:`_keyPluginStorage`,keys:`_keysPluginStorage`,length:`_lengthPluginStorage`},safeLocalStorage:{getItem:`_getSafeLocalStorage`,setItem:`_setSafeLocalStorage`,removeItem:`_removeSafeLocalStorage`,clear:`_clearSafeLocalStorage`,key:`_keySafeLocalStorage`,keys:`_keysSafeLocalStorage`,length:`_lengthSafeLocalStorage`}}),listLLMModels:async()=>await c(`db`,`periodically`)?hn(P(),Qe,Ze):null,runLLMModel:async e=>{if(e.modelPresetId!==void 0){if(e.staticModel!==void 0||typeof e.modelPresetId!=`string`||!e.modelPresetId.trim())return{type:`fail`,result:`Expected one model preset ID without staticModel.`};if(!await c(`db`,`periodically`))return{type:`fail`,result:`Model preset access denied.`}}return gn(e.staticModel,P(),Qe)?{type:`fail`,result:`The selected model is no longer registered.`}:_t({formated:e.messages,activity:{kind:`plugin`,source:t.name},bias:{},staticModel:e.staticModel,staticModelPresetId:e.modelPresetId,blockPlugins:!e.allowPlugins},e.mode,e.abortSignal??null)},sendChat:async e=>{if(!await c(`sendChat`))return!1;if(typeof e!=`string`)throw Error(`Message must be a string`);let t=r(O),n=A.db.characters[t];if(!n)throw Error(`No character selected`);let i=n.chats[n.chatPage];if(!i)throw Error(`No active chat found`);let a=Ee(i.id);if(ke(a))throw Error(`A chat is already in progress`);let o=Yt(i,`model`);if(o&&nt(o).id.startsWith(`pluginmodel:::`))throw Error(`Sending chat with plugin-based model is currently blocked`);e&&i.message.push({role:`user`,data:e,time:Date.now()});let s=new AbortController;Ce(a,s);try{await St(-1,{signal:s.signal,target:{chaId:n.chaId,chatId:i.id},targetIndex:{charIndex:t,chatIndex:n.chatPage},toggles:xt()})}finally{Te(a,{controller:s})}return!0},addPluginChannelListener:(e,r)=>{Ga.set(t.name+e,r),n.add(()=>{Ga.delete(t.name+e)})},postPluginChannelMessage:(e,n,r)=>{let i=t.name,a=A.db.plugins.find(t=>t.name===e);if(!a){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to non-existent plugin '${e}' on channel '${n}'.`);return}if(!a.allowedIPC?.includes(i)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but receiver plugin does not allow IPC communication from this plugin. declare //@allowed-ipc ${i} in the reciver plugin script to allow IPC communication.`);return}if(!t.allowedIPC?.includes(a.name)){console.warn(`[RisuAI Plugin: ${i}] Attempted to send message to plugin '${e}' but the sender plugin does not allow IPC communication to this plugin. declare //@allowed-ipc ${a.name} in the sender plugin script to allow IPC communication.`);return}let o=Ga.get(e+n);o&&o(r,{sender:i,channel:n})},saveSecretHeader:async(e,n)=>{console.warn(`[RisuAI Plugin: ${t.name}] saveServerSecret is not implemented yet. This API is intended for securely storing sensitive information like API keys with write-only access for plugins. Please avoid using this API until it is implemented.`)},downloadFile:async(e,t,n)=>{let r=((typeof e==`string`?e.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);if(t instanceof Blob)await j(r,t);else if(typeof t==`string`)await j(r,new Blob([t],{type:n||`text/plain;charset=utf-8`}));else if(t instanceof ArrayBuffer)await j(r,new Blob([t],{type:n||`application/octet-stream`}));else if(ArrayBuffer.isView(t)){let e=new Uint8Array(new Uint8Array(t.buffer,t.byteOffset,t.byteLength));await j(r,new Blob([e],{type:n||`application/octet-stream`}))}else throw Error(`Invalid data for downloadFile`);return!0}}},Y=[],yo=new Set,X=0;async function bo(e){let t=++X;if(await Promise.all([...eo.values(),...[...Y].map(e=>to(e.name))]),t!==X)return;for(let e of J)e.eventTarget.removeEventListener(e.type,e.listener,e.options);J.length=0;let n=tt();if(n&&e.length>1){for(let n=0;n<e.length;n+=3){if(t!==X)return;let r=e.slice(n,n+3);await Promise.all(r.map(async e=>{try{await Co(e)}catch(t){console.error(`[plugin] failed to start`,e.name,t)}}))}return}let r=performance.now(),i=0;for(let a of e){let e=(a.script?.length??0)*2;if(!n&&i&&(i+e>2097152||performance.now()-r>=8)&&(await qe(),r=performance.now(),i=0),t!==X)return;i+=e;try{await Co(a)}catch(e){console.error(`[plugin] failed to start`,a.name,e)}}}async function xo(e){let t=X;await to(e.name),t===X&&await Co(e)}var So=va({live:()=>[...r(De).values()].some(e=>e.kind===`live`),busy:e=>Y.find(t=>t.name===e)?.host?.busy()??!1,restart:async e=>{let t=A.db.plugins?.find(t=>t.name===e);t&&t.enabled!==!1&&Y.some(t=>t.name===e)&&(console.warn(`[RisuAI Plugin: ${e}] Restarting after the back key hid its screen.`),await xo(t))}});async function Co(e){if(Y.find(t=>t.name===e.name))return;let t=vr(e.name,String(e.version??`3.0`),(e.script?.length??0)*2),n=document.createElement(`iframe`);n.style.display=`none`,document.body.appendChild(n);let r=new kt,i=new Or(vo(n,{...e},r),e.name);Y.push({name:e.name,lifetime:r,host:i});try{if(i.run(n,e.script),tt()&&await new Promise(e=>{let t=()=>{clearTimeout(r),n.removeEventListener(`load`,t),e()},r=setTimeout(t,1200);n.addEventListener(`load`,t)}),r.closed)return;B(e.name,t)}catch(n){throw B(e.name,t,n),r.closed||await to(e.name),n}}function wo(e){let t=0;for(let n of J)n.pluginName===e&&t++;let n=Y.find(t=>t.name===e)?.host?.getRuntimeStats();return{listeners:t,liveInstances:n?.liveInstances??0,pendingCallbacks:n?.pendingCallbacks??0,callsInFlight:n?.callsInFlight??0,activeStreams:n?.activeStreams??0}}globalThis.__debugV3Plugin=(e,t=``)=>{if(e instanceof Function&&(e=`(${e.toString()})()`),t===``)return Y[0].host.executeInIframe(e);let n=Y.find(e=>e.name===t);if(!n)throw Error(`Plugin ${t} not found.`);return n.host.executeInIframe(e)},a();async function To(e){let{transform:t}=await o(async()=>{let{transform:e}=await import(`./esm-ChfxKITG.js`);return{transform:e}},__vite__mapDeps([20,5]));return t(e,{transforms:[`typescript`]}).code}var Eo=e=>e?.logCategory?e:{...e,logCategory:`other`,logSource:`plugin`},Z=n({progress:null,report:null});async function Do(e,t){if(Z.progress)return;Z.report=null;let n=new Set,i=!1;try{let a=await Fn(e,{confirm:t,progress:e=>{Z.progress=e},async prepare({target:e},t){let n,r=``,i=await ko(t,{isUpdate:!0,originalPluginName:e.name,isTypescript:/\.ts$/i.test(new URL(e.updateURL).pathname),prepareUpdate:e=>{n=e},onError:e=>{r=e}});if(r)throw Error(r);if(i!==`skipped`){if(!n||i!==!0)throw Error(`Plugin validation failed`);return n}},commit(e,t){let r=P().plugins??[],a=r.find(t=>t.name===e.name);return Rn(r,e,t)?(t.enabled&&(n.add(t.name),(a?.version!==`3.0`||t.version!==`3.0`)&&(i=!0)),!0):!1},async activate(e){if(Ie(P()),_e(),!n.size||r(te))return;let t=()=>{e.deferred=!0,Q().catch(e=>console.error(`Deferred plugin reload failed`,e))};if(No())return t();if(i)try{await Q()}catch{e.reloadFailed.push(...n)}else for(let r of n){if(No())return t();let n=P().plugins?.find(e=>e.name===r);if(n?.enabled&&n.version===`3.0`)try{await xo(n)}catch{e.reloadFailed.push(r)}}}});return a.cancelled||(Z.report=a),a}finally{Z.progress=null}}async function Oo(e){let t=await Do([e],async()=>!0);return t?.failed.length&&Ke(`Plugin update failed (${e.name})\n${t.failed[0].reason}`),t?.updated.includes(e.name)??!1}async function ko(e=null,t={}){try{let n=``,r=P(),i=t.isUpdate||!1,a=t.originalPluginName||``,o=t.isTypescript||!1;if(e)n=e;else{let e=await ve([`js`,`ts`]);if(!e||e.length===0)return;await Ao(e);return}let s=n.replace(/\r\n?/g,`
`).split(`
`),c=``;for(let e of s)if(e.startsWith(`//@name`)){c=e.slice(7).trim();break}let l=e=>{if(t.onError)return t.onError(e);t.isHotReload?console.error(`Hot-reload plugin "${c}" error: ${e}`):Ke(e)},u,d={},f={},p={},m=[],h=``,g=``,_=`2.0`,v=[],y=[];for(let e of s){if(e.startsWith(`//@name`)){let t=e.slice(7).trim();if(t===``){l(`plugin name must be longer than 0, did you put it correctly?`);return}c=t}if(e.startsWith(`//@api`)){let t=e.slice(6).trim().split(/\s+/).filter(Boolean);v.push(...t);let n=[`2.0`,`2.1`,`3.0`];for(let e of t)if(n.includes(e)){_=e;break}else console.warn(`Plugin API version "${e}" is not supported.`)}if(e.startsWith(`//@display-name`)){let t=e.slice(16).trim();if(t===``){l(`plugin display name must be longer than 0, did you put it correctly?`);return}u=t}if(e.startsWith(`//@link`)){let t=(e.split(/\s+/)[1]??``).trim();if(!t||t===``){l(`plugin link is empty, did you put it correctly?`);return}if(!t.startsWith(`https`)){l(`plugin link must start with https, did you check it?`);return}let n=e.split(` `).slice(2).join(` `).trim();n===``?m.push({link:t,hoverText:void 0}):m.push({link:t,hoverText:n||void 0})}if(e.startsWith(`//@risu-arg`)||e.startsWith(`//@arg`)){let t=e.trim().split(` `);if(t.length<3){l(`plugin argument is incorrect, did you put space in argument name?`);return}let n=t[1];if(t[2]!==`int`&&t[2]!==`string`){l(`plugin argument type is "${t[2]}", which is an unknown type.`);return}if(t[2]===`int`?(d[n]=`int`,f[n]=0):t[2]===`string`&&(d[n]=`string`,f[n]=``),t.length>3){let e={},r=t.slice(3).join(` `).replace(/{{(.+?)(::?(.+?))?}}/g,(t,n,r,i)=>(e[n]=i||`1`,``)).trim();r&&(e.description=r),p[n]=e}}if(e.startsWith(`//@update-url`)){h=e.trim().split(/\s+/)[1];try{if(new URL(h).protocol!==`https:`){l(`plugin update URL must start with https, did you put it correctly?`);return}}catch{l(`plugin update URL is not a valid URL, did you put it correctly?`);return}}if(e.startsWith(`//@version`)){g=e.slice(10).trim();let t=n.indexOf(`//@version`);if(new TextEncoder().encode(n.slice(0,t)+e).length>500){l(`plugin version declaration must be within the first 512 Bytes of the file for proper parsing. move //@version line to the top of the file.`);return}}if(e.startsWith(`//@allowed-ipc`)){let t=e.trim().split(` `);if(t.length<2){l(`plugin allowed IPC declaration is incorrect, did you put space after //@allowed-ipc?`);return}let n=t.slice(1);y.push(...n)}}if(c.length===0){l(`plugin name not found, did you put it correctly?`);return}if(h&&g.length===0){l(`plugin version not found, did you put it correctly? It is required when update URL is provided.`);return}if(g&&kn(g,`0.0.1`)===-1){l(`plugin version must be at least 0.0.1`);return}if(o)try{n=await To(n)}catch(e){l(`Failed to transpile TypeScript code: `+(e instanceof Error?e.message:String(e)));return}if(v.length>0&&!v.some(e=>[`2.0`,`2.1`,`3.0`].includes(e))){l(`Unsupported plugin API version (${v.join(`, `)}). Supported versions: 3.0, 2.1, 2.0.`);return}let b=`2.1`;if(_===`2.1`){if(!A.db.allowV21Plugin){l(`This plugin requires API version 2.1. Enable "Allow API 2.1 plugins" in Plugin settings, or update the plugin to API 3.0.`);return}let e=await Un(n);if(!e.isSafe){for(ce.errors=e.errors,ce.open=!0;ce.open;)await ye(100);if(ce.errors.length>0)return`skipped`}b=`2.1`}else if(_===`2.0`){if(!A.db.allowV2Plugin){l(`This plugin has no //@api header or specifies API version 2.0. Enable "Allow API 2.0 plugins" in Plugin settings, or update the plugin to API 3.0.`);return}b=2}else _===`3.0`&&(b=`3.0`);if(b!==`3.0`&&t.isHotReload){l(`Only API version 3.0 plugins can be hot-reloaded.`);return}let x={name:c,script:n,realArg:f,arguments:d,displayName:u,version:b,customLink:m,argMeta:p,versionOfPlugin:g,updateURL:h,allowedIPC:y,enabled:!0};if(t.prepareUpdate){if(a!==x.name){l(`Plugin name changed during update`);return}return t.prepareUpdate(x),!0}r.plugins??=[];let S=r.plugins.findIndex(e=>e.name===x.name),C=S===-1?void 0:r.plugins[S];if(a&&a!==x.name){l(`When updating plugin "${a}", the plugin name cannot be changed to "${x.name}". Please keep the original name to update.`);return}return!i&&S!==-1&&!await Ue(E.duplicatePluginFoundUpdateIt)?`skipped`:(S===-1?(!i||t.isHotReload)&&r.plugins.push(x):(Ln(C,x,i),r.plugins[S]=x),t.isHotReload&&!oe.includes(x.name)&&oe.push(x.name),Ie(r),_e(),i&&C?.version===`3.0`&&b===`3.0`?await xo(x):Q(),!0)}catch(e){console.error(e);let n=e instanceof Error?e.message:String(e);t.onError?t.onError(n||E.errors.noData):Ke(n?`${E.errors.noData}\n${n}`:E.errors.noData)}}async function Ao(e){return Ft(e,async e=>{let t=await ko(Buffer.from(e.data).toString(`utf-8`).replace(/^﻿/gm,``),{isTypescript:e.name.endsWith(`.ts`)});return t===`skipped`?`skipped`:t===!0})}var jo=!1,Mo=null;function No(){for(let e of r(De).values())if(e.kind===`live`)return!0;return!1}async function Q(){if(No())return Mo||=(He(E.errors.pluginReloadAfterGeneration),new Promise(e=>{let t=null;t=De.subscribe(D(`plugin-reload-after-generation`,()=>{No()||(queueMicrotask(()=>t?.()),Mo=null,Q().finally(e))}))})),Mo;let e=P(),t=e.plugins.filter(t=>t.enabled&&(t.version===`3.0`||t.version===`2.1`||t.version===2&&e.allowV2Plugin)).map(e=>({...e,arguments:e.arguments?{...e.arguments}:e.arguments,realArg:e.realArg?{...e.realArg}:e.realArg})),n=t.filter(e=>e.version===2||e.version===`2.1`),r=t.filter(e=>e.version===`3.0`);if(t.length===0){jo=!1,await Fo([]),await bo([]);return}let i=!0;try{await rn(),n.length>0&&await Qt()}catch(e){i=!1,console.error(`[pluginStorage] init failed`,e)}i||n.length===0?(jo=!1,await Fo(n)):(jo||(jo=!0,Ke(E.pluginStorageV2PreloadFailed)),await Fo([])),await bo(r)}var $=[`characters`,`modules`,`enabledModules`,`moduleIntergration`,`pluginV2`,`personas`,`plugins`,`pluginCustomStorage`,`temperature`,`maxContext`,`maxResponse`,`frequencyPenalty`,`PresensePenalty`,`theme`,`textTheme`,`lineHeight`,`seperateModelsForAxModels`,`seperateModels`,`customCSS`,`guiHTML`,`colorSchemeName`,`selectedPersona`,`characterOrder`],Po=(e={serving:()=>we().length>0})=>({risuFetch:(t,n)=>xn(e,t,Eo(n),st),nativeFetch:(t,n)=>bn(e,t,Eo(n),et),getArg:e=>{let t=P(),[n,r]=e.split(`::`);for(let e of t.plugins)if(e.name===n)return e.realArg[r]},getChar:()=>Ma(Le(M(),{snapshot:!0})),setChar:e=>{let t=P(),n=Ae(e?.chaId),r=t.characters[n],i=Pa(e,r),a=Ti(i,r);t.characters[n]=i,Ie(t),Ei(t.characters[n]?.chaId??r?.chaId,a)},addProvider:(e,t,n)=>{let i=r(I);i.push(e),F.providers.set(e,t),F.providerOptions.set(e,n??{}),I.set(i)},addRisuScriptHandler:(e,t)=>{if(F[`edit`+e])F[`edit`+e].add(t);else throw`script handler named ${e} not found`},removeRisuScriptHandler:(e,t)=>{if(F[`edit`+e])F[`edit`+e].delete(t);else throw`script handler named ${e} not found`},addRisuReplacer:(e,t)=>{if(F[`replacer`+e])F[`replacer`+e].add(t);else throw`replacer handler named ${e} not found`},removeRisuReplacer:(e,t)=>{if(F[`replacer`+e])F[`replacer`+e].delete(t);else throw`replacer handler named ${e} not found`},addRisuChatListener:(e,t)=>{if(e===`output`)F.chatOutput.add(t);else throw`chat listener mode ${e} not found`},removeRisuChatListener:(e,t)=>{if(e===`output`)F.chatOutput.delete(t);else throw`chat listener mode ${e} not found`},onUnload:e=>{F.unload.add(e)},setArg:(e,t)=>{let n=P(),[r,i]=e.split(`::`);for(let e of n.plugins)e.name===r&&(e.realArg[i]=t)},safeGlobalThis:{},getSafeGlobalThis:()=>{if(Object.keys(globalThis.__pluginApis__.safeGlobalThis).length>0)return globalThis.__pluginApis__.safeGlobalThis;let e=Object.keys(globalThis),t={},n=[`console`,`TextEncoder`,`TextDecoder`,`URL`,`URLSearchParams`,`Blob`,`File`];for(let r of e)n.includes(r)&&(t[r]=globalThis[r]);return t.showDirectoryPicker=window.showDirectoryPicker,t.showSaveFilePicker=async e=>{let t=e?.suggestedName&&e.suggestedName.trim()||`download`,n=(e?.types?.[0]?.accept?Object.keys(e.types[0].accept)[0]:void 0)||`application/octet-stream`;return{kind:`file`,name:t,async createWritable(){let e=[],r=!1;return{async write(t){if(r)throw TypeError(`Writable stream is closed`);t&&typeof t==`object`&&`type`in t?t.type===`write`&&`data`in t&&e.push(t.data):e.push(t)},async close(){if(r)return;r=!0;let i=((typeof t==`string`?t.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);await j(i,new Blob(e,{type:n}))},async abort(){r=!0,e.length=0}}}}},t.downloadFile=(e,t,n)=>globalThis.__pluginApis__.downloadFile(e,t,n),t.DBState={db:ct(globalThis.__pluginApis__.getDatabase)},t.setInterval=(...e)=>globalThis.setInterval(...e),t.setTimeout=(...e)=>globalThis.setTimeout(...e),t.clearInterval=(...e)=>globalThis.clearInterval(...e),t.clearTimeout=(...e)=>globalThis.clearTimeout(...e),t.alert=globalThis.alert,t.confirm=globalThis.confirm,t.prompt=globalThis.prompt,t.innerWidth=window.innerWidth,t.innerHeight=window.innerHeight,t.getComputedStyle=window.getComputedStyle,t.navigator=window.navigator,t.localStorage=globalThis.__pluginApis__.safeLocalStorage,t.indexedDB=globalThis.__pluginApis__.safeIdbFactory,t.__pluginApis__=globalThis.__pluginApis__,t.Object=Object,t.Array=Array,t.String=String,t.Number=Number,t.Boolean=Boolean,t.Math=Math,t.Date=Date,t.RegExp=RegExp,t.Error=Error,t.Function=globalThis.__pluginApis__.SafeFunction,t.document=globalThis.__pluginApis__.safeDocument,t.addEventListener=(...e)=>{window.addEventListener(...e)},t.removeEventListener=(...e)=>{window.removeEventListener(...e)},t},safeLocalStorage:new Wt,safeIdbFactory:Gt,safeDocument:qt,alertStore:{set:e=>{}},apiVersion:`2.1`,apiVersionCompatibleWith:[`2.0`,`2.1`],getDatabase:()=>{let e=A?.db;return e?new Proxy(e,{get(e,t){return t===`pluginCustomStorage`?Ba():typeof t==`string`&&$.includes(t)?(t===`characters`&&V(),e[t]):en(t.toString())??void 0},set(e,t,n){if(typeof t==`string`&&Ua(t,n))return!0;if(typeof t==`string`&&$.includes(t)){let r=t===`characters`?Oi(n):null;return e[t]=Ra(t,n,e),r?.(),!0}return L(t.toString(),n),!0},ownKeys(e){let t=Reflect.ownKeys(e).filter(e=>typeof e==`string`&&$.includes(e));return t.push(...Zt()),t},deleteProperty(e,t){return!1},getPrototypeOf(e){return Reflect.getPrototypeOf(e)}}):{}},pluginStorage:{getItem:e=>en(e)||null,setItem:(e,t)=>{L(e,t)},removeItem:e=>{tn(e)},clear:()=>{nn()},key:e=>sn(e),keys:()=>Zt(),length:()=>ln()},setDatabaseLite:e=>{let t=P(),n=null;for(let r of Object.keys(e))Ua(r,e[r])||($.includes(r)?(r===`characters`&&(n=Oi(e[r])),t[r]=Ra(r,e[r],t)):L(r,e[r]));A.db=t,n?.()},setDatabase:async e=>{let t=P(),n=null;for(let r of Object.keys(e))r===`plugins`?(console.warn(`[WARN] Plugin attempted to access plugin directly. this would be blocked in future versions. Instead, use the provided APIs to manage plugins. Attempting to handle plugin installation via plugin for new plugins in the provided database object.`),await Wa(e.plugins,Io,{get:()=>t.plugins??[],set:e=>{t.plugins=e}})):Ua(r,e[r])||($.includes(r)?(r===`characters`&&(n=Oi(e[r])),t[r]=Ra(r,e[r],t)):L(r,e[r]));pe(t),n?.()},SafeFunction:new Proxy(Function,{construct(e,t){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}},apply(e,t,n){return function(){return globalThis.__pluginApis__.getSafeGlobalThis()}}}),loadPlugins:Q,readImage:e=>{if(e.startsWith(`assets/`)&&(e=e.slice(7)),e.includes(`/`)||e.includes(`\\`))throw Error(`readImage path cannot contain '/' or '\\' for security reasons, except assets/ prefix.`);return be(`assets/`+e)},saveAsset:e=>xe(e),downloadFile:async(e,t,n)=>{let r=((typeof e==`string`?e.trim():``).replace(/[\r\n\0\\/]+/g,`_`).replace(/^\.+$/,``)||`download`).slice(0,180);if(t instanceof Blob)await j(r,t);else if(typeof t==`string`)await j(r,new Blob([t],{type:n||`text/plain;charset=utf-8`}));else if(t instanceof ArrayBuffer)await j(r,new Blob([t],{type:n||`application/octet-stream`}));else if(ArrayBuffer.isView(t)){let e=new Uint8Array(new Uint8Array(t.buffer,t.byteOffset,t.byteLength));await j(r,new Blob([e],{type:n||`application/octet-stream`}))}else throw Error(`Invalid data for downloadFile`);return!0}});async function Fo(e){if(F.loaded){for(let e of F.unload)await e();F.providers.clear(),F.editdisplay.clear(),F.editoutput.clear(),F.editprocess.clear(),F.editinput.clear(),F.chatOutput.clear()}F.loaded=!0,globalThis.__pluginApis__=Po();for(let t of e){tt()&&await new Promise(e=>setTimeout(e,16));let e=``,n=t.version||2,r=e=>(window.trustedTypes??{createPolicy:(e,t)=>t}).createPolicy(`plugin-policy`,{createScript:t=>`(async () => {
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
                    })();`}).createScript(e);if(n===`2.1`){let n=vr(t.name,`2.1`,(t.script?.length??0)*2);e=(await Un(t.script)).modifiedCode;try{Function(r(e))(),B(t.name,n)}catch(e){B(t.name,n,e),console.error(e)}}else if(e=t.script,A.db.allowV2Plugin){let n=vr(t.name,`2.0`,(t.script?.length??0)*2);try{Function(r(e))(),B(t.name,n)}catch(e){B(t.name,n,e),console.error(e)}console.warn(`Plugin 2.0 support is deprecated and disabled by default. Please update plugin "${t.name}" to API version 3.0`)}else console.warn(`Plugin 2.0 is disabled by default. Enable deprecated V2.0 plugin support in advanced settings to run plugin "${t.name}", and please update it to API version 3.0`)}}async function Io(e){let t=[];for(let n of e)if(A.db.plugins.find(e=>e.name===n.name&&e.script===n.script))console.warn(`Plugin "${n.name}" already exists, skipping installation via plugin.`);else{if(n.version!==`3.0`){console.warn(`Plugin "${n.name}" has version "${n.version}", which is not supported for installation via plugin. Only API version 3.0 plugins can be installed via plugin. Skipping installation of this plugin.`);continue}let e=A.db.plugins.some(e=>e.name===n.name)?E.confirmReplacePluginViaPlugin:E.confirmInstallPluginViaPlugin;await Ue(e.replace(`{plugin}`,n.name))&&t.push(n)}return t}export{pr as _,Ao as a,ur as b,Z as c,wo as d,po as f,Sr as g,ti as h,ko as i,Oo as l,ri as m,Po as n,Q as o,mo as p,Io as r,Fo as s,$ as t,Do as u,gr as v,Nn as x,xr as y};