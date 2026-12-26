// @vitest-environment node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LLMTokenizer } from "./model/types";

const { database, modelTokenizers, providerOptions, persisted } = vi.hoisted(() => ({
    database: {
        aiModel: "",
        customTokenizer: "",
        currentPluginProvider: "",
        googleClaudeTokenizing: false,
        useTokenizerCaching: false,
    },
    modelTokenizers: new Map<string, number>(),
    providerOptions: new Map<string, { tokenizer: string }>(),
    persisted: new Map<string, unknown>(),
}));

vi.mock("./storage/database.svelte", () => ({
    getDatabase: () => database,
    getCurrentCharacter: () => null,
}));
vi.mock("./model/modellist", () => ({
    LLMTokenizer,
    getModelInfo: (id: string) => ({ id, internalID: id, tokenizer: modelTokenizers.get(id) ?? LLMTokenizer.Unknown }),
}));
vi.mock("./plugins/plugins.svelte", () => ({
    pluginV2: { providerOptions },
}));
// tokenizer.ts reads pluginV2 from pluginRegistry (0.9.0 R5).
vi.mock("./plugins/pluginRegistry", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./plugins/pluginRegistry")>()),
    pluginV2: { providerOptions },
}));
vi.mock("./process/files/inlays", () => ({ supportsInlayImage: () => false }));
// 0.9.4: a running send's rotated main model (none here: db.aiModel decides).
vi.mock("./process/generationPin", () => ({ pinnedMainModel: () => undefined }));
vi.mock("./parser/parser.svelte", () => ({ risuChatParser: (data: string) => data }));
vi.mock("./process/models/local", () => ({ tokenizeGGUFModel: async () => [] }));
vi.mock("./globalApi.svelte", () => ({ globalFetch: async () => ({ ok: false }) }));
vi.mock("./storage/persistentKv", () => ({
    makeHashedStorageKey: async (prefix: string, key: string) => prefix + key,
    readPersistentJson: async (key: string) => persisted.get(key) ?? null,
    writePersistentJson: async (key: string, value: unknown) => { persisted.set(key, value); },
}));

// The UMD bundle exports nothing when Node loads it as an ES module; it
// attaches itself to globalThis.tokenizers instead, and needs a file URL
// location to find its wasm binding. The location must be an absolute file
// URL: the bundle passes it to createRequire(), and on Windows "file:///" has
// no drive letter, so it throws ERR_INVALID_ARG_VALUE and every test fails.
vi.mock("@mlc-ai/web-tokenizers", async (importOriginal) => {
    const { pathToFileURL } = await import("node:url");
    vi.stubGlobal("location", { href: pathToFileURL(process.cwd()).href + "/" });
    await importOriginal();
    return (globalThis as unknown as { tokenizers: unknown }).tokenizers;
});

// Vocab files are served from public/ in the app.
vi.stubGlobal("fetch", async (url: string) => {
    const file = await readFile(path.join(process.cwd(), "public", url));
    return {
        arrayBuffer: async () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
    };
});

import { ChatTokenizer, encode, encodeWithTokenizer, strongBan, tokenize } from "./tokenizer";

const sample = "안녕하세요, 오늘은 날씨가 정말 좋네요. 你好，世界。こんにちは。Hello, world!";
const ids = async (tokens: Promise<ArrayLike<number>>) => Array.from(await tokens);

beforeEach(() => {
    database.useTokenizerCaching = false;
    database.aiModel = "";
    database.customTokenizer = "";
    database.currentPluginProvider = "";
    database.googleClaudeTokenizing = false;
    modelTokenizers.clear();
    providerOptions.clear();
    persisted.clear();
});

it('shares only successful remote counts and honors an explicit cache opt-out', async () => {
    database.aiModel = 'gemini-remote'
    database.googleClaudeTokenizing = true
    database.useTokenizerCaching = true
    modelTokenizers.set(database.aiModel, LLMTokenizer.GoogleCloud)
    const fallback = (await encodeWithTokenizer(sample, 'gemma')).length
    const provider = vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ totalTokens: 888 }))
        .mockResolvedValueOnce(Response.json({ totalTokens: 777 }))
    try {
        expect(await tokenize(sample)).toBe(fallback)
        expect(await tokenize(sample)).toBe(888)
        expect(await tokenize(sample)).toBe(888)
        expect(await encode(sample)).toHaveLength(888)
        expect(provider).toHaveBeenCalledTimes(2)
        database.useTokenizerCaching = false
        expect(await tokenize(sample)).toBe(777)
        expect(provider).toHaveBeenCalledTimes(3)
    } finally {
        provider.mockRestore()
    }
})

it('keeps classic counts separate across model overrides, vocab changes and name/vision costs', async () => {
    database.useTokenizerCaching = true
    database.aiModel = 'openrouter'
    database.customTokenizer = 'llama'
    const message = { role: 'user' as const, content: sample, name: 'name' }
    const a = new ChatTokenizer(3, 'noName')
    const b = new ChatTokenizer(1, 'name', 'bound')
    modelTokenizers.set('bound', LLMTokenizer.Llama3)
    const llama = (await encodeWithTokenizer(sample, 'llama')).length
    const llama3 = (await encodeWithTokenizer(sample, 'llama3')).length
    expect(await a.tokenizeChat(message)).toBe(llama + 3)
    expect(await b.tokenizeChat(message)).toBe(llama3 + 2 + (await encodeWithTokenizer('name', 'llama3')).length)
    database.customTokenizer = 'llama3'
    expect(await tokenize(sample)).toBe(llama3)
    expect(await a.tokenizeChat(message)).toBe(llama3 + 3)
    expect(await ids(encode(sample))).toEqual(await ids(encodeWithTokenizer(sample, 'llama3')))
}, 20_000) // cold-loads two real tokenizer vocabularies

it('does not reuse a custom tokenizer count after a provider reload', async () => {
    database.useTokenizerCaching = true
    database.aiModel = 'custom'
    database.currentPluginProvider = 'provider'
    const tokenizerFunc = vi.fn().mockResolvedValueOnce([1, 2]).mockResolvedValueOnce([3])
    providerOptions.set('provider', { tokenizer: 'custom', tokenizerFunc } as any)
    expect(await tokenize('unchanged')).toBe(2)
    expect(await tokenize('unchanged')).toBe(1)
})

describe("encode tokenizer selection", () => {
    it("counts the llama3 custom tokenizer with the Llama 3 vocab", async () => {
        database.aiModel = "openrouter";
        database.customTokenizer = "llama3";

        const result = await ids(encode(sample));
        expect(result).toEqual(await ids(encodeWithTokenizer(sample, "llama3")));
        expect(result).not.toEqual(await ids(encodeWithTokenizer(sample, "llama")));
    });

    it("counts a plugin provider's llama3 tokenizer with the Llama 3 vocab", async () => {
        database.aiModel = "custom";
        database.currentPluginProvider = "provider";
        providerOptions.set("provider", { tokenizer: "llama3" });

        const result = await ids(encode(sample));
        expect(result).toEqual(await ids(encodeWithTokenizer(sample, "llama3")));
        expect(result).not.toEqual(await ids(encodeWithTokenizer(sample, "llama")));
    });

    it("counts Gemini models with the Gemma 3 vocab", async () => {
        database.aiModel = "gemini-test";
        modelTokenizers.set("gemini-test", LLMTokenizer.GoogleCloud);

        const result = await ids(encode(sample));
        expect(result).toEqual(await ids(encodeWithTokenizer(sample, "gemma")));
        expect(result).not.toEqual(await ids(encodeWithTokenizer(sample, "llama3")));
    });
});

describe("strongBan cache", () => {
    it("recomputes the banned ids when the tokenizer changes", async () => {
        database.aiModel = "openrouter";
        database.customTokenizer = "llama";
        const llamaBias = await strongBan("Hello", {});

        database.customTokenizer = "llama3";
        const llama3Bias = await strongBan("Hello", {});

        const [llama3Hello] = await ids(encodeWithTokenizer("Hello", "llama3"));
        expect(llama3Bias).not.toEqual(llamaBias);
        expect(llama3Bias[llama3Hello]).toBe(-100);
    });

    it("ignores ids persisted under the old text-only key", async () => {
        database.aiModel = "openrouter";
        database.customTokenizer = "llama3";
        persisted.set("cache/strong-ban/strongBan_Hi", { key: "strongBan_Hi", value: { 1: -100 } });

        const bias = await strongBan("Hi", {});

        const [llama3Hi] = await ids(encodeWithTokenizer("Hi", "llama3"));
        expect(bias).not.toEqual({ 1: -100 });
        expect(bias[llama3Hi]).toBe(-100);
    });
});

describe("gemma tokenizer", () => {
    it("uses the Gemma 3 vocab", async () => {
        // 9259 "Hello", 1902 "▁world" in the 262k Gemma 3 vocab
        expect(await ids(encodeWithTokenizer("Hello world", "gemma"))).toEqual([9259, 1902]);
    });
});

it('uses distinct preset vocabularies for content, names, and thoughts', async () => {
    const chat = { role: 'user' as const, content: sample, name: 'guest', thoughts: ['hello'] }
    database.useTokenizerCaching = true
    try {
        for (const vocab of ['llama3', 'llama', 'llama3'] as const) {
            const tokenizer = new ChatTokenizer(3, 'name', 'openrouter', vocab)
            const lengths = await Promise.all([sample, 'guest', 'hello'].map(t => encodeWithTokenizer(t, vocab)))
            expect(await tokenizer.tokenizeChat(chat, { countThoughts: true })).toBe(
                lengths.reduce((sum, ids) => sum + ids.length, 5))
        }
    } finally {
        database.useTokenizerCaching = false
    }
})

it('scales both image dimensions for vision presets', () => {
    const tokenizer = new ChatTokenizer(0, 'noName', undefined, undefined, true)
    for (const [width, height] of [[2048, 1024], [1024, 2048]]) {
        expect(tokenizer.tokenizeMultiModal({ width, height } as any)).toBe(85 + 2 * 3 * 2)
    }
})
