import { beginActivity } from '../notifications/modelActivity'
import { standaloneWeb, directHint } from '../web/standalone'
import { omitImagePayload } from './imageLog'
// globalFetch: JSON requests to other hosts (plain fetch, userscript fetch or
// the server's /proxy2), with the request log. Moved out of globalApi.svelte.ts
// (0.9.0 R1), which re-exports it.
import { getDatabase } from "../storage/databaseAccess.svelte";
import { DBState, bodyIntercepterStore } from "../stores.svelte";
import { currentYieldingHold, inLane } from "../process/generationPin";
import { isLocalNetworkUrl } from "./localNetwork";
import {
    recordRequestLog, fetchRequestLogs,
    extractLegacyUsage,
    type RequestLogCategory, type RequestLogSource,
} from "../requestLog";
import { forageStorage } from "../storage/forageStorage";
import { buildTimeoutSignal } from "./timeoutSignal";
import { noteAttemptStatus } from "./attemptStatus";

const knownHostes = ["localhost", "127.0.0.1", "0.0.0.0"];

/**
 * Interface representing the arguments for the global fetch function.
 * 
 * @interface GlobalFetchArgs
 * @property {boolean} [plainFetchForce] - Whether to force plain fetch.
 * @property {any} [body] - The body of the request.
 * @property {{ [key: string]: string }} [headers] - The headers of the request.
 * @property {boolean} [rawResponse] - Whether to return the raw response.
 * @property {'POST' | 'GET'} [method] - The HTTP method to use.
 * @property {AbortSignal} [abortSignal] - The abort signal to cancel the request.
 * @property {boolean} [useRisuToken] - Whether to use the Risu token.
 * @property {string} [chatId] - The chat ID associated with the request.
 */
interface GlobalFetchArgs {
    plainFetchForce?: boolean;
    /** A chargeable request must not be replayed if its response was blocked. */
    noProxyRetry?: boolean;
    plainFetchDeforce?: boolean;
    body?: any;
    headers?: { [key: string]: string };
    rawResponse?: boolean;
    method?: 'POST' | 'GET';
    abortSignal?: AbortSignal;
    useRisuToken?: boolean;
    chatId?: string;
    interceptor?: string;
    requestTimeoutMs?: number;
    networkRoute?: 'auto' | 'local_network';
    /** Request-log classification. Defaults to the neutral 'other'/'other';
     *  LLM call sites pass 'llm' plus the issuing part of the app so the log's
     *  default filter and the usage statistics can tell them apart. */
    logCategory?: RequestLogCategory;
    logSource?: RequestLogSource;
    logModel?: string;
    logPlugin?: string;
}

/**
 * Interface representing the result of the global fetch function.
 * 
 * @interface GlobalFetchResult
 * @property {boolean} ok - Whether the request was successful.
 * @property {any} data - The data returned from the request.
 * @property {{ [key: string]: string }} headers - The headers returned from the request.
 */
interface GlobalFetchResult {
    ok: boolean;
    data: any;
    headers: { [key: string]: string };
    status: number;
}

/**
 * Performs a global fetch request.
 * 
 * @param {string} url - The URL to fetch.
 * @param {GlobalFetchArgs} [arg={}] - The arguments for the fetch request.
 * @returns {Promise<GlobalFetchResult>} - The result of the fetch request.
 */
export async function globalFetch(url: string, arg: GlobalFetchArgs = {}): Promise<GlobalFetchResult> {
    // A model preset, image task or plugin already owns its card. Only
    // integrations that use this transport directly start an activity here.
    const kind = arg.logSource === 'memory' && arg.logCategory === 'embedding' ? 'memory'
        : arg.logSource === 'translate' && arg.logCategory === 'translate' ? 'translate'
        : undefined
    const card = kind && !arg.logPlugin && beginActivity({ kind }, arg.abortSignal)
    if (!card) return requestData(url, arg)
    try {
        const result = await requestData(url, { ...arg, abortSignal: card.signal })
        card.end(result.ok ? 'done' : 'failed')
        return result
    } catch (error) {
        card.end('failed')
        throw error
    }
}

async function requestData(url: string, arg: GlobalFetchArgs): Promise<GlobalFetchResult> {
    const interceptorHold = currentYieldingHold()
    try {
        const db = getDatabase();

        if (arg.abortSignal?.aborted) { return { ok: false, data: 'aborted', headers: {}, status: 400 }; }

        const urlHost = new URL(url).hostname
        const useLocalNetworkRoute = !standaloneWeb && arg.networkRoute === 'local_network' && isLocalNetworkUrl(url)
        const forcePlainFetch = standaloneWeb || ((knownHostes.includes(urlHost)) || db.usePlainFetch || arg.plainFetchForce) && !arg.plainFetchDeforce && !useLocalNetworkRoute

        if(arg.interceptor){
            for (const interceptor of bodyIntercepterStore) {
                try {
                    arg.body = await inLane(interceptorHold, () => interceptor.callback(arg.body, arg.interceptor)) || arg.body
                }
                catch (e) {
                    console.error(e)
                }
            }
        }

        const timeoutSignal = buildTimeoutSignal(arg.abortSignal, arg.requestTimeoutMs)
        const requestArg = timeoutSignal.signal === arg.abortSignal
            ? arg
            : { ...arg, abortSignal: timeoutSignal.signal }

        try {
            let result: GlobalFetchResult
            if (useLocalNetworkRoute) {
                result = await fetchWithProxy(url, requestArg);
            }
            else if (forcePlainFetch) {
                result = await fetchWithPlainFetch(url, requestArg);
                // When db.usePlainFetch is enabled on a server-backed app,
                // CORS-blocked endpoints (e.g. GitHub Copilot OAuth device flow
                // via Yumi Provider) fail plain fetch with a network TypeError.
                // Fall back to /proxy2 unless the caller explicitly forced plain fetch.
                if (!result.ok && !arg.noProxyRetry && !standaloneWeb && !arg.plainFetchForce && !knownHostes.includes(urlHost) && !arg.abortSignal?.aborted && result.status === 400 && typeof result.data === 'string' && /failed to fetch|networkerror|load failed|cors/i.test(result.data)) {
                    result = await fetchWithProxy(url, requestArg);
                }
            }
            //userScriptFetch is provided by userscript
            else if (window.userScriptFetch && !arg.plainFetchDeforce) {
                result = await fetchWithUSFetch(url, requestArg);
            }
            else {
                result = await fetchWithProxy(url, requestArg);
            }
            // A model request attempt that watches its status (0.9.4 rotation).
            noteAttemptStatus(arg.abortSignal, result?.status);
            return result;
        } finally {
            timeoutSignal.cleanup()
        }

    } catch (error) {
        console.error(error);
        return { ok: false, data: `${error}`, headers: {}, status: 400 };
    }
}

/**
 * Records a completed globalFetch request in the server request log.
 *
 * @param {any} response - The response data.
 * @param {boolean} success - Indicates if the fetch was successful.
 * @param {string} url - The URL of the fetch request.
 * @param {GlobalFetchArgs} arg - The arguments for the fetch request.
 * @param {number} started - Epoch ms when the request was issued, for duration.
 */
function addFetchLogInGlobalFetch(response: any, success: boolean, url: string, arg: GlobalFetchArgs, status: number | undefined, started: number) {
    // Opt-in, same rule as fetchNative: untagged call sites (TTS polling,
    // asset downloads, plugin traffic) are not worth a persisted row.
    if (!arg.logCategory) return
    const stringify = (value: unknown) => {
        try {
            if (typeof value === 'string') return value
            // Raw responses (images, audio) are byte arrays: JSON.stringify
            // writes one key per byte, turning 1MB into tens of MB of text.
            if (value instanceof ArrayBuffer) return `[ArrayBuffer: ${value.byteLength} bytes]`
            if (ArrayBuffer.isView(value)) return `[${value.constructor.name}: ${value.byteLength} bytes]`
            return JSON.stringify(value, arg.logCategory === 'image' ? omitImagePayload : undefined, 2)
        } catch {
            return `${value}`
        }
    }
    recordRequestLog({
        timestamp: started,
        category: arg.logCategory ?? 'other',
        source: arg.logSource ?? 'other',
        chatId: arg.chatId,
        model: arg.logModel,
        provider: arg.logPlugin,
        url,
        method: arg.method ?? 'POST',
        status,
        success,
        streaming: false,
        durationMs: Date.now() - started,
        ...(arg.logCategory === 'llm' ? extractLegacyUsage(response) : undefined),
        requestHeaders: stringify(arg.headers ?? {}),
        requestBody: stringify(arg.body),
        responseBody: stringify(response),
    })
}

/**
 * Performs a fetch request using plain fetch.
 * 
 * @param {string} url - The URL to fetch.
 * @param {GlobalFetchArgs} arg - The arguments for the fetch request.
 * @returns {Promise<GlobalFetchResult>} - The result of the fetch request.
 */
async function fetchWithPlainFetch(url: string, arg: GlobalFetchArgs): Promise<GlobalFetchResult> {
    try {
        const started = Date.now();
        const headers = { 'Content-Type': 'application/json', ...arg.headers };
        const address = new URL(url)
        if (standaloneWeb && (address.protocol !== 'https:' || address.origin === location.origin)) throw Error(directHint())
        const response = await fetch(address, { body: JSON.stringify(arg.body), headers, method: arg.method ?? "POST", signal: arg.abortSignal });
        const data = arg.rawResponse ? new Uint8Array(await response.arrayBuffer()) : await response.json();
        const ok = response.ok && response.status >= 200 && response.status < 300;
        addFetchLogInGlobalFetch(data, ok, url, arg, response.status, started);
        return { ok, data, headers: Object.fromEntries(response.headers), status: response.status };
    } catch (error) {
        return { ok: false, data: standaloneWeb && !arg.abortSignal?.aborted ? directHint() : String(error), headers: {}, status: 400 };
    }
}

/**
 * Performs a fetch request using userscript provided fetch.
 * 
 * @param {string} url - The URL to fetch.
 * @param {GlobalFetchArgs} arg - The arguments for the fetch request.
 * @returns {Promise<GlobalFetchResult>} - The result of the fetch request.
 */
async function fetchWithUSFetch(url: string, arg: GlobalFetchArgs): Promise<GlobalFetchResult> {
    try {
        const started = Date.now();
        const headers = { 'Content-Type': 'application/json', ...arg.headers };
        const response = await userScriptFetch(url, { body: JSON.stringify(arg.body), headers, method: arg.method ?? "POST", signal: arg.abortSignal });
        const data = arg.rawResponse ? new Uint8Array(await response.arrayBuffer()) : await response.json();
        const ok = response.ok && response.status >= 200 && response.status < 300;
        addFetchLogInGlobalFetch(data, ok, url, arg, response.status, started);
        return { ok, data, headers: Object.fromEntries(response.headers), status: response.status };
    } catch (error) {
        return { ok: false, data: `${error}`, headers: {}, status: 400 };
    }
}

/**
 * Performs a fetch request using a proxy.
 * 
 * @param {string} url - The URL to fetch.
 * @param {GlobalFetchArgs} arg - The arguments for the fetch request.
 * @returns {Promise<GlobalFetchResult>} - The result of the fetch request.
 */
async function fetchWithProxy(url: string, arg: GlobalFetchArgs): Promise<GlobalFetchResult> {
    try {
        const started = Date.now();
        const furl = `/proxy2`;
        const method = arg.method ?? "POST";
        const reqHeaders: { [key: string]: string } = { ...(arg.headers ?? {}) };
        const hasBody = !["GET", "HEAD"].includes(method) && arg.body !== undefined;
        if (hasBody) {
            reqHeaders["Content-Type"] ??= arg.body instanceof URLSearchParams ? "application/x-www-form-urlencoded" : "application/json";
        }
        const headers: { [key: string]: string } = {
            "risu-header": encodeURIComponent(JSON.stringify(reqHeaders)),
            "risu-url": encodeURIComponent(url),
            ...(hasBody ? { "Content-Type": arg.body instanceof URLSearchParams ? "application/x-www-form-urlencoded" : "application/json" } : {}),
            ...(arg.useRisuToken && { "x-risu-tk": "use" }),
            ...(DBState?.db?.requestLocation && { "risu-location": DBState.db.requestLocation }),
        };

        // Add risu-auth header for Node.js server
        headers["risu-auth"] = await forageStorage.createAuth();

        const body = !hasBody
            ? undefined
            : arg.body instanceof URLSearchParams
                ? arg.body.toString()
                : typeof arg.body === "string"
                    ? arg.body
                    : JSON.stringify(arg.body);

        // no-store: all targets share the /proxy2 URL (see fetchViaProxy2).
        const response = await fetch(furl, { ...(body !== undefined ? { body } : {}), headers, method, signal: arg.abortSignal, cache: 'no-store' });
        const isSuccess = response.ok && response.status >= 200 && response.status < 300;

        if (arg.rawResponse) {
            const data = new Uint8Array(await response.arrayBuffer());
            addFetchLogInGlobalFetch("Uint8Array Response", isSuccess, url, arg, response.status, started);
            return { ok: isSuccess, data, headers: Object.fromEntries(response.headers), status: response.status };
        }

        const text = await response.text();
        try {
            const data = JSON.parse(text);
            addFetchLogInGlobalFetch(data, isSuccess, url, arg, response.status, started);
            return { ok: isSuccess, data, headers: Object.fromEntries(response.headers), status: response.status };
        } catch (error) {
            const errorMsg = text.startsWith('<!DOCTYPE') ? "Responded HTML. Is your URL, API key, and password correct?" : text;
            addFetchLogInGlobalFetch(text, false, url, arg, response.status, started);
            return { ok: false, data: errorMsg, headers: Object.fromEntries(response.headers), status: response.status };
        }
    } catch (error) {
        return { ok: false, data: `${error}`, headers: {}, status: 400 };
    }
}


/**
 * Retrieves the most recent request logs. Kept for the plugin API (v3
 * getFetchLogs), which has always been Promise-returning, so moving the
 * storage server-side is invisible to plugins.
 */
export async function getFetchLogs(limit = 20) {
    return await fetchRequestLogs({ limit, bodies: true })
}
