import { describe, expect, it, vi } from 'vitest'

vi.mock('./alert', () => ({
    alertConfirm: async () => true,
    alertError: () => {},
    alertStore: { set: () => {} },
    alertWait: () => {},
    notifySuccess: () => {},
}))
vi.mock('./characterCards', () => ({
    exportCharacterCard: async () => {},
    importCharacterProcess: async () => 0,
}))
vi.mock('./globalApi.svelte', () => ({
    LocalWriter: class {},
    VirtualWriter: class {},
    readImage: async () => new Uint8Array(),
    checkCharOrder: () => {},
    flushSaves: async () => true,
    trackCharacterForSave: () => {},
    trackChatForSave: () => {},
}))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('./storage/database.svelte', () => ({
    getDatabase: () => ({ personas: [], characters: [] }),
    setDatabase: () => {},
    saveImage: async () => '',
    normalizeChat: (c: any) => c,
}))
vi.mock('./storage/chatStorage', () => ({ fetchChatFromServer: async () => null }))
vi.mock('./util', () => ({ selectSingleFile: async () => null }))
vi.mock('./characters', () => ({ createBlankChar: () => ({ chats: [] }) }))
vi.mock('./process/processzip', () => ({ CharXWriter: class {} }))
vi.mock('./process/files/inlays', () => ({
    getInlayAsset: async () => null,
    setInlayAsset: async () => {},
    getInlayInfosBatch: async () => ({}),
    reencodeImage: async (b: Uint8Array) => b,
}))
vi.mock('./process/files/inlayMeta', () => ({
    getInlayMeta: async () => null,
    setInlayMeta: async () => {},
}))
vi.mock('./pngChunk', () => ({ PngChunk: {} }))

const { scanCharacterInlayIds } = await import('./characterPackage')

describe('scanCharacterInlayIds', () => {
    it('scans message data, swipes, nested scriptstate, and postArt illustration refs', () => {
        const char: any = {
            chaId: 'char-1',
            chats: [
                {
                    id: 'chat-1',
                    scriptstate: {
                        portrait: '{{inlay::state-top}}',
                        nested: { gallery: ['plain', '{{inlayed::state-nested}}'] },
                    },
                    postArt: {
                        items: [
                            { ref: '{{inlay::art-1}}', scene: 'park', width: 512, height: 512 },
                            { ref: '{{inlayeddata::art-2}}', scene: 'night', width: 512, height: 512 },
                        ],
                    },
                    message: [
                        {
                            role: 'char',
                            data: 'Hello {{inlay::msg-main}}',
                            swipes: ['Hello {{inlay::msg-main}}', 'Alt {{inlayed::msg-swipe}}'],
                        },
                    ],
                },
            ],
        }

        const ids = [...scanCharacterInlayIds(char)].sort()
        expect(ids).toEqual([
            'art-1',
            'art-2',
            'msg-main',
            'msg-swipe',
            'state-nested',
            'state-top',
        ])
    })
})
