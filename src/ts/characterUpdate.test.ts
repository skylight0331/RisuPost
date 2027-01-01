import { describe, expect, it } from 'vitest'
import {
    applyCharacterUpdate,
    buildUpdatePlan,
    createBaseline,
    matchUpdateCandidates,
    mergeLoreContent,
    remapChatGreetings,
    summarizePlan,
    wordDiff,
    type ItemChoice
} from './characterUpdate'
import { buildRestoredCharacter, type CharacterUpdateBackup } from './characterUpdateStore.svelte'
import type { character } from './storage/databaseTypes'

function makeChar(overrides: Partial<character> = {}): character {
    return {
        type: 'character',
        chaId: 'char-1',
        name: '세라',
        desc: '초기 설명',
        firstMessage: '안녕!',
        alternateGreetings: ['인사 A', '인사 B'],
        notes: '',
        globalLore: [
            { key: '세계관', secondkey: '', insertorder: 100, comment: '세계관', content: '도시 설정', mode: 'normal', alwaysActive: false, selective: false }
        ],
        customscript: [
            { comment: '출력 정리', in: 'foo', out: 'bar', type: 'editdisplay', ableFlag: false }
        ],
        triggerscript: [
            { comment: '기본 트리거', type: 'start', conditions: [], effect: [{ type: 'v2ConsoleLog', sourceType: 'var', source: 'x', indent: 0 }] }
        ],
        additionalAssets: [['smile', 'asset-1', 'png']],
        emotionImages: [['happy', 'emo-1']],
        chats: [
            { id: 'c1', name: 'Chat 1', note: 'my note', localLore: [], message: [], fmIndex: 0 },
            { id: 'c2', name: 'Chat 2', note: '', localLore: [], message: [], fmIndex: 1 }
        ],
        chatFolders: [],
        pinnedChats: ['c1'],
        chatPage: 0,
        modules: ['mod-1'],
        scriptstate: { gold: 99 },
        ttsMode: 'webspeech',
        lowLevelAccess: false,
        ...overrides
    } as unknown as character
}

describe('characterUpdate (dusk-style selective diff & 3-way merge)', () => {
    it('keeps user-added lore/assets on 2-way update when keepExistingOnly is on, but excludes extra Lua triggers', () => {
        const current = makeChar({
            globalLore: [
                { key: '세계관', secondkey: '', insertorder: 100, comment: '세계관', content: '도시 설정', mode: 'normal', alwaysActive: false, selective: false },
                { key: '내메모', secondkey: '', insertorder: 100, comment: '내 추가 로어', content: '직접 추가함', mode: 'normal', alwaysActive: false, selective: false }
            ],
            triggerscript: [
                { comment: '구버전 Lua', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'old()' }] },
                { comment: '내 일반 트리거', type: 'start', conditions: [], effect: [{ type: 'v2ConsoleLog', sourceType: 'var', source: 'y', indent: 0 }] }
            ],
            additionalAssets: [
                ['smile', 'asset-1', 'png'],
                ['custom_bg', 'asset-custom', 'png']
            ]
        })
        const incoming = makeChar({
            chaId: 'char-new',
            desc: '새 버전 설명',
            triggerscript: [
                { comment: '신버전 Lua', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'new()' }] }
            ],
            lowLevelAccess: true
        })

        const plan = buildUpdatePlan(current, incoming, null)
        expect(plan.hasBase).toBe(false)
        const applied = applyCharacterUpdate(current, incoming, plan, new Map(), true)

        expect(applied.merged.desc).toBe('새 버전 설명')
        expect(applied.merged.lowLevelAccess).toBe(false)
        expect(applied.merged.chats).toBe(current.chats)
        expect(applied.merged.scriptstate).toBe(current.scriptstate)
        expect(applied.merged.ttsMode).toBe('webspeech')
        // User-added lore & asset & non-Lua trigger preserved
        expect(applied.merged.globalLore.map((l) => l.comment)).toContain('내 추가 로어')
        expect(applied.merged.additionalAssets?.map((a) => a[0])).toContain('custom_bg')
        expect(applied.merged.triggerscript.map((t) => t.comment)).toContain('내 일반 트리거')
        // Extra old Lua trigger NOT auto-kept alongside new Lua trigger!
        expect(applied.merged.triggerscript.map((t) => t.comment)).not.toContain('구버전 Lua')
        expect(applied.merged.triggerscript.map((t) => t.comment)).toContain('신버전 Lua')
        expect(applied.luaTriggers).toBe(1)
    })

    it('uses 3-way baseline to auto-preserve user edits, apply author updates, and flag conflicts', () => {
        const baseCard = makeChar({
            desc: '원본 설명',
            notes: '원본 노트',
            systemPrompt: '원본 프롬프트'
        })
        const baseline = createBaseline(baseCard)

        const current = makeChar({
            desc: '내가 고친 설명', // user edited only -> mine (keepByDefault: true)
            notes: '원본 노트', // untouched -> author changed -> update
            systemPrompt: '내가 바꾼 프롬프트' // both changed -> conflict
        })
        const incoming = makeChar({
            chaId: 'inc',
            desc: '원본 설명',
            notes: '제작자가 고친 노트',
            systemPrompt: '제작자가 바꾼 프롬프트'
        })

        const plan = buildUpdatePlan(current, incoming, baseline)
        expect(plan.hasBase).toBe(true)
        const byLabel = new Map(plan.items.map((i) => [i.label, i]))
        expect(byLabel.get('desc')).toMatchObject({ kind: 'mine', keepByDefault: true })
        expect(byLabel.get('notes')).toMatchObject({ kind: 'update', keepByDefault: false })
        expect(byLabel.get('systemPrompt')).toMatchObject({ kind: 'conflict', keepByDefault: false })

        const applied = applyCharacterUpdate(current, incoming, plan, new Map(), true)
        expect(applied.merged.desc).toBe('내가 고친 설명')
        expect(applied.merged.notes).toBe('제작자가 고친 노트')
        expect(applied.merged.systemPrompt).toBe('제작자가 바꾼 프롬프트')

        // User can override conflict to keep mine
        const customChoices = new Map<string, ItemChoice>([['field:systemPrompt', 'cur']])
        const override = applyCharacterUpdate(current, incoming, plan, customChoices, true)
        expect(override.merged.systemPrompt).toBe('내가 바꾼 프롬프트')
    })

    it('merges edited lorebook content while keeping user edits and appending new blocks', () => {
        const curText = '첫 번째 설정 (내가 수정함)\n\n기존 인물 소개'
        const incText = '첫 번째 설정\n\n기존 인물 소개\n\n새로 추가된 2장 던전 정보'
        const merged = mergeLoreContent(curText, incText)
        expect(merged.ok).toBe(true)
        expect(merged.added).toBe(1)
        expect(merged.text).toContain('내가 수정함')
        expect(merged.text).toContain('새로 추가된 2장 던전 정보')

        const current = makeChar({
            globalLore: [{ key: '세계관', secondkey: '', insertorder: 100, comment: '세계관', content: curText, mode: 'normal', alwaysActive: false, selective: false }]
        })
        const incoming = makeChar({
            chaId: 'inc',
            globalLore: [{ key: '세계관', secondkey: '', insertorder: 100, comment: '세계관', content: incText, mode: 'normal', alwaysActive: false, selective: false }]
        })
        const plan = buildUpdatePlan(current, incoming, null)
        const loreItem = plan.items.find((i) => i.unit === 'lore')!
        expect(loreItem.canMergeLore).toBe(true)

        const applied = applyCharacterUpdate(current, incoming, plan, new Map([[loreItem.id, 'merge']]), true)
        expect(applied.merged.globalLore[0].content).toContain('내가 수정함')
        expect(applied.merged.globalLore[0].content).toContain('새로 추가된 2장 던전 정보')
    })

    it('remaps chat fmIndex when alternateGreetings reorder or delete active greetings', () => {
        const current = makeChar({
            firstMessage: '기본 인사',
            alternateGreetings: ['인사 A', '인사 B'],
            chats: [
                { id: 'c1', name: 'C1', note: '', localLore: [], message: [], fmIndex: 0 }, // 인사 A
                { id: 'c2', name: 'C2', note: '', localLore: [], message: [], fmIndex: 1 } // 인사 B
            ] as any
        })
        const merged = makeChar({
            firstMessage: '인사 B', // 인사 B became firstMessage (-1)
            alternateGreetings: ['새 인사 C', '인사 A'] // 인사 A moved to index 1
        })
        const count = remapChatGreetings(current, merged)
        expect(count).toBe(2)
        expect(current.chats[0].fmIndex).toBe(1) // 인사 A
        expect(current.chats[1].fmIndex).toBe(-1) // 인사 B -> firstMessage

        // Deleted greeting still referenced by a chat is preserved at the end
        const current2 = makeChar({
            alternateGreetings: ['사라진 인사'],
            chats: [{ id: 'c3', name: 'C3', note: '', localLore: [], message: [], fmIndex: 0 }] as any
        })
        const merged2 = makeChar({ alternateGreetings: ['완전 새 인사'] })
        remapChatGreetings(current2, merged2)
        expect(merged2.alternateGreetings).toEqual(['완전 새 인사', '사라진 인사'])
        expect(current2.chats[0].fmIndex).toBe(1)
    })

    it('ranks auto-match candidates by remembered target, realmId, name and shared lore/assets', () => {
        const incoming = makeChar({ chaId: 'inc', name: '세라 v2.1', realmId: 'realm-99' })
        const chars = [
            makeChar({ chaId: 'a', name: '전혀 다른 봇', globalLore: [], additionalAssets: [], emotionImages: [] }),
            makeChar({ chaId: 'b', name: '세라 v1.0' }),
            makeChar({ chaId: 'c', name: '세라 리뉴얼', realmId: 'realm-99' }),
            makeChar({ chaId: 'd', name: '기억된 봇' })
        ]
        const hits = matchUpdateCandidates(incoming, chars, 'd', true)
        expect(hits[0].chaId).toBe('d')
        expect(hits[1].chaId).toBe('c')
        expect(hits[2].chaId).toBe('b')
        expect(hits[0].confidence).toBe('high')
    })

    it('computes word-level diff, plan summary and restores backups without touching current chats', () => {
        const diff = wordDiff('푸른 하늘 아래 걸었다.', '붉은 하늘 아래 뛰었다.')
        expect(diff.parts.some((p) => p.op === 'del' && p.text.includes('푸른'))).toBe(true)
        expect(diff.parts.some((p) => p.op === 'add' && p.text.includes('붉은'))).toBe(true)

        const current = makeChar({ desc: 'old' })
        const incoming = makeChar({ chaId: 'inc', desc: 'new' })
        const plan = buildUpdatePlan(current, incoming, null)
        const sum = summarizePlan(plan, new Map(), true, current, incoming)
        expect(sum.tiles.update).toBeGreaterThan(0)
        expect(sum.chats).toBe(2)

        const backup: CharacterUpdateBackup = {
            id: 'bk1',
            chaId: current.chaId,
            name: current.name,
            createdAt: Date.now(),
            source: 'v2.charx',
            summary: '새 버전 1',
            snapshot: { name: '세라', desc: 'old' }
        }
        const afterUpdate = makeChar({
            desc: 'new',
            chats: [...current.chats, { id: 'c-after', name: 'New Chat', note: '', localLore: [], message: [] } as any]
        })
        const restored = buildRestoredCharacter(afterUpdate, backup)
        expect(restored.desc).toBe('old')
        expect(restored.chats).toHaveLength(3)
        expect(restored.chats[2].id).toBe('c-after')
    })
})
