import { describe, expect, it } from 'vitest'
import { cardSlots, changedMessageCount, chatSlots, countSlots, messageIndexOfPath, moduleSlots, revertSlots, rewriteSlots } from './scan'
import { applyListOps, appendOps, chunkOps, normalizeTuple, reinsertOps, removeOps, renameOps, type Tuple } from './listOps'

const map = new Map([['smile', 'grin']])

function makeChar() {
    return {
        name: '{{image::smile}}', // name is not a text slot
        desc: 'd {{image::smile}}',
        firstMessage: '{{raw::smile}} {{raw::smile_big}}',
        alternateGreetings: ['plain', '<img src="smile">'],
        group_only_greetings: ['{{img::smile}}'],
        depth_prompt: { depth: 1, prompt: '{{asset::smile}}' },
        globalLore: [{ key: 'smile', content: '{{image::smile}}' }, { key: 'k', content: 'none' }],
        customscript: [{ in: '{{image::smile}}', out: '{{image::smile}}', type: 'editdisplay', comment: '' }],
        triggerscript: [{ effect: [{ type: 'v2SetVar', value: '{{image::smile}}', nested: { code: 'x = "{{bgm::smile}}"' } }] }],
        backgroundHTML: '<div style="background:url({{raw::smile}})"></div>',
        chats: [{ message: [{ data: '{{image::smile}}' }] }],
    }
}

describe('cardSlots', () => {
    it('covers card fields, lorebook content, regex out and deep trigger strings, but not name, keys, regex in or chats', () => {
        const char = makeChar()
        const { changes, refs } = rewriteSlots(cardSlots(char), map)
        expect(refs).toBe(10)
        expect(changes.map((c) => c.path)).toEqual([
            'desc', 'firstMessage', 'backgroundHTML', 'alternateGreetings.1', 'group_only_greetings.0', 'depth_prompt.prompt',
            'globalLore.0.content', 'customscript.0.out', 'triggerscript.0.effect.0.value', 'triggerscript.0.effect.0.nested.code',
        ])
        expect(char.name).toBe('{{image::smile}}')
        expect(char.globalLore[0].key).toBe('smile')
        expect(char.customscript[0].in).toBe('{{image::smile}}')
        expect(char.chats[0].message[0].data).toBe('{{image::smile}}')
        expect(char.firstMessage).toBe('{{raw::grin}} {{raw::smile_big}}')
        expect(char.triggerscript[0].effect[0].nested.code).toBe('x = "{{bgm::grin}}"')
    })

    it('dry run reports without writing', () => {
        const char = makeChar()
        const { changes } = rewriteSlots(cardSlots(char), map, {}, true)
        expect(changes.length).toBeGreaterThan(0)
        expect(char.desc).toBe('d {{image::smile}}')
    })

    it('revert restores only slots still holding the rewritten text', () => {
        const char = makeChar()
        const { changes } = rewriteSlots(cardSlots(char), map)
        char.desc = 'edited since'
        const r = revertSlots(cardSlots(char), changes)
        expect(r.skipped).toBe(1)
        expect(r.restored).toBe(changes.length - 1)
        expect(char.desc).toBe('edited since')
        expect(char.firstMessage).toBe('{{raw::smile}} {{raw::smile_big}}')
    })

    it('tolerates missing fields', () => {
        expect(cardSlots({})).toEqual([])
        expect(cardSlots({ desc: 5, globalLore: null, triggerscript: 'x' })).toEqual([])
    })
})

describe('chatSlots', () => {
    it('covers message data, swipes, note and chat lorebook, counting messages once', () => {
        const chat = {
            message: [
                { data: '{{image::smile}}', swipes: ['{{image::smile}}', 'x'] },
                { data: 'plain smile' },
                { data: '{{image::smile_big}}' },
                { data: '<img src="Smile">' },
            ],
            note: '{{image::smile}}',
            localLore: [{ content: '{{image::smile}}' }],
        }
        const { changes, refs } = rewriteSlots(chatSlots(chat), map)
        expect(refs).toBe(5)
        expect(changes.map((c) => c.path)).toEqual(['message.0.data', 'message.0.swipes.0', 'message.3.data', 'note', 'localLore.0.content'])
        expect(changedMessageCount(changes)).toBe(4)
        expect(chat.message[1].data).toBe('plain smile')
        expect(chat.message[2].data).toBe('{{image::smile_big}}')
        expect(messageIndexOfPath('message.12.swipes.1')).toBe(12)
        expect(messageIndexOfPath('note')).toBe(-1)
    })

    it('placeholder chats (no messages) have only chat-level slots', () => {
        expect(chatSlots({ message: [], note: '', localLore: [] }).map((s) => s.path)).toEqual(['note'])
    })
})

describe('moduleSlots and countSlots', () => {
    it('covers lorebook, regex out, triggers and background embedding', () => {
        const mod = {
            lorebook: [{ content: '{{image::smile}}' }],
            regex: [{ in: 'smile', out: '<img src="smile">' }],
            trigger: [{ effect: [{ value: '{{raw::smile}}' }] }],
            backgroundEmbedding: '{{raw::smile}} {{raw::other}}',
            description: '{{image::smile}}',
        }
        const counts = countSlots(moduleSlots(mod), new Set(['smile', 'other']))
        expect(counts.get('smile')).toBe(4)
        expect(counts.get('other')).toBe(1)
    })
})

describe('listOps', () => {
    const list: Tuple[] = [['a', 'k1', 'png'], ['b', 'k2', 'png'], ['c', 'k3', 'png'], ['d', 'k4', 'mp3']]

    it('rename, replace and append', () => {
        const next = applyListOps(list, [
            ...renameOps(new Map([[2, 'C'], [0, 'A']])),
            { type: 'replace', index: 1, item: ['b', 'k9', 'webp'] },
            ...appendOps([['e', 'k5', 'png']]),
        ])
        expect(next.map((t) => t.join('|'))).toEqual(['A|k1|png', 'b|k9|webp', 'C|k3|png', 'd|k4|mp3', 'e|k5|png'])
        expect(list[0][0]).toBe('a') // input untouched
    })

    it('remove then reinsert restores the original order', () => {
        const removedIdx = [3, 0, 2]
        const removed = removedIdx.map((index) => ({ index, item: list[index] }))
        const after = applyListOps(list, removeOps(removedIdx))
        expect(after.map((t) => t[0])).toEqual(['b'])
        const back = applyListOps(after, reinsertOps(removed))
        expect(back).toEqual(list)
    })

    it('rejects bad indices like the server', () => {
        expect(() => applyListOps(list, [{ type: 'remove', index: 4 }])).toThrow()
        expect(() => applyListOps(list, [{ type: 'rename', index: -1, name: 'x' }])).toThrow()
        expect(applyListOps(list, [{ type: 'insert', index: 4, item: ['z', 'k', 'png'] }]).length).toBe(5)
    })

    it('chunks into batches of at most 1000', () => {
        const ops = appendOps(Array.from({ length: 2345 }, (_, i) => [`n${i}`, `k${i}`, 'png'] as Tuple))
        expect(chunkOps(ops).map((c) => c.length)).toEqual([1000, 1000, 345])
        expect(chunkOps([])).toEqual([])
    })

    it('normalizeTuple fills a missing extension', () => {
        expect(normalizeTuple(['a', 'assets/x.webp'])).toEqual(['a', 'assets/x.webp', 'webp'])
        expect(normalizeTuple(['a', 'assets/x.webp', 'png'])).toEqual(['a', 'assets/x.webp', 'png'])
    })
})
