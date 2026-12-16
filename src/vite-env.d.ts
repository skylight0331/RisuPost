/// <reference types="svelte" />
/// <reference types="vite/client" />

// This ORT version omits types from its subpath export map.
declare module 'onnxruntime-web/wasm' {
    export * from 'onnxruntime-common'
}

declare const __APP_VERSION__: string
declare const __RISUPOST_VERSION__: string
declare var Buffer: BufferConstructor
declare var safeStructuredClone: <T>(data: T) => T
declare var userScriptFetch: (url: string,arg:RequestInit) => Promise<Response>