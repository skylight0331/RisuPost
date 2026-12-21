import { describe, expect, it } from 'vitest'
import { buildBranchTree, hasAnyBranches, parseBranchedFromComment, recordBranchLink } from './branchTree'
import type { Chat } from 'src/ts/storage/databaseTypes'

function mkChat(id: string, name: string, extra: Partial<Chat> = {}): Chat {
    return { id, name, note: '', message: [], localLore: [], ...extra }
}

describe('branchTree', () => {
    it('builds parent-child hierarchy from character.chatBranches even for unhydrated stubs', () => {
        const chats = [
            mkChat('b1', 'Branch 1', { _placeholder: true }),
            mkChat('b2', 'Branch 1-1', { _placeholder: true }),
            mkChat('root', 'Main Chat', { _placeholder: true }),
        ]
        const chara: { chatBranches?: Record<string, { parentId: string; fromIndex?: number }> } = {}
        recordBranchLink(chara, 'b1', { parentId: 'root', fromIndex: 4 })
        recordBranchLink(chara, 'b2', { parentId: 'b1', fromIndex: 9 })

        expect(hasAnyBranches(chats, chara.chatBranches)).toBe(true)
        const rows = buildBranchTree(chats, chara.chatBranches)
        expect(rows.map(r => [r.chat.id, r.depth, r.fromIndex])).toEqual([
            ['root', 0, undefined],
            ['b1', 1, 4],
            ['b2', 2, 9],
        ])
    })

    it('falls back to legacy branchedfrom comments when chatBranches lacks an entry', () => {
        const root = mkChat('root', 'Root')
        const child = mkChat('child', 'Child', {
            message: [
                { role: 'user', data: 'hi', chatId: 'm0' },
                {
                    role: 'char',
                    data: '{{specialcomment::branchedfrom::root::Root::m0::}}',
                    isComment: true,
                    disabled: true,
                    chatId: 'm1',
                },
            ],
        })
        expect(parseBranchedFromComment(child)).toEqual({
            parentId: 'root',
            fromMsgId: 'm0',
            fromIndex: 0,
        })
        const rows = buildBranchTree([child, root])
        expect(rows.map(r => [r.chat.id, r.depth])).toEqual([
            ['root', 0],
            ['child', 1],
        ])
    })

    it('safely handles cycles and missing parents without dropping chats', () => {
        const chats = [mkChat('a', 'A'), mkChat('b', 'B'), mkChat('c', 'C')]
        const branches = {
            a: { parentId: 'b' },
            b: { parentId: 'a' },
            c: { parentId: 'deleted-parent' },
        }
        const rows = buildBranchTree(chats, branches)
        expect(rows).toHaveLength(3)
        expect(new Set(rows.map(r => r.chat.id))).toEqual(new Set(['a', 'b', 'c']))
        expect(rows.find(r => r.chat.id === 'c')?.depth).toBe(0)
    })

    it('floats pinned root chats first', () => {
        const chats = [mkChat('r1', 'One'), mkChat('r2', 'Two')]
        const rows = buildBranchTree(chats, undefined, new Set(['r2']))
        expect(rows.map(r => r.chat.id)).toEqual(['r2', 'r1'])
    })
})
