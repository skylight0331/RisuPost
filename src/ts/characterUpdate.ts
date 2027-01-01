import { hash64 } from './storage/chatFingerprint'
import type { Chat, character, customscript, loreBook, triggerscript } from './storage/databaseTypes'

export type UpdateUnit = 'field' | 'lore' | 'regex' | 'trigger' | 'asset' | 'emotion'
export type ListUnit = Exclude<UpdateUnit, 'field'>
export type ItemKind = 'update' | 'mine' | 'conflict' | 'extra'
export type ChangeType = 'added' | 'removed' | 'changed'
export type ItemChoice = 'inc' | 'cur' | 'merge'

export interface UpdateBaseline {
    version: 1
    savedAt: number
    characterVersion: string
    fields: Record<string, string>
    lists: Record<ListUnit, [string, string][]>
}

export interface UpdateItem {
    id: string
    unit: UpdateUnit
    label: string
    displayName: string
    kind: ItemKind
    changeType: ChangeType
    keepByDefault: boolean
    isLua?: boolean
    canMergeLore?: boolean
    current?: unknown
    incoming?: unknown
}

export interface UpdatePlan {
    hasBase: boolean
    items: UpdateItem[]
    listKeyOrder: Record<ListUnit, { current: string[]; incoming: string[] }>
}

export interface DiffPart {
    op: 'same' | 'add' | 'del'
    text: string
}

export interface LoreMergeResult {
    ok: boolean
    text: string
    added: number
    skipped: number
}

export interface UpdateCandidate {
    index: number
    chaId: string
    name: string
    score: number
    confidence: 'high' | 'medium' | 'low'
    reasons: string[]
    assetCount: number
    loreCount: number
}

export interface PlanSummary {
    tiles: {
        update: number
        added: number
        removed: number
        keptMine: number
        conflict: number
    }
    texts: string[]
    others: string[]
    lore: { added: number; removed: number; changed: number }
    regex: { added: number; removed: number; changed: number }
    triggersChanged: boolean
    luaTriggers: number
    assets: { added: number; removed: number; changed: number; from: number; to: number }
    chats: number
}

/** Personal runtime & device fields that must NEVER be overwritten by a card update. */
export const PROTECTED_FIELDS = new Set<string>([
    'chaId',
    'type',
    'chats',
    'chatFolders',
    'chatPage',
    'chatBranches',
    'pinnedChats',
    'scriptstate',
    'memoryPresetId',
    'supaMemory',
    'lastInteraction',
    'modules',
    'translatorNote',
    'coldstorage',
    'coldStoragedChats',
    'private',
    'trashTime',
    'illustrationCast',
    'ttsMode',
    'ttsSpeech',
    'oaiVoice',
    'vits',
    'elevenLabVoice',
    'novelaiVoice',
    'fishSpeechVoice',
    'gptSoVitsConfig',
    'autoAudio',
    'memoryData',
    'hypaV2Data',
    'hypaV3Data',
    'additionalAssetManifest',
    'lowLevelAccess'
])

const LIST_DEFS: { unit: ListUnit; field: keyof character }[] = [
    { unit: 'lore', field: 'globalLore' },
    { unit: 'regex', field: 'customscript' },
    { unit: 'trigger', field: 'triggerscript' },
    { unit: 'asset', field: 'additionalAssets' },
    { unit: 'emotion', field: 'emotionImages' }
]

const LIST_FIELD_SET = new Set<string>(LIST_DEFS.map((d) => String(d.field)))

const TEXT_FIELDS = new Set<string>([
    'name',
    'desc',
    'firstMessage',
    'alternateGreetings',
    'personality',
    'scenario',
    'exampleMessage',
    'systemPrompt',
    'replaceGlobalNote',
    'notes',
    'creatorNotes',
    'additionalText',
    'nickname',
    'depth_prompt',
    'backgroundHTML',
    'defaultVariables',
    'onboarding'
])

const FIELD_LABELS_KO: Record<string, string> = {
    name: '이름',
    desc: '설명',
    firstMessage: '첫 메시지',
    alternateGreetings: '대체 인사말',
    personality: '성격',
    scenario: '시나리오',
    exampleMessage: '예시 대화',
    systemPrompt: '시스템 프롬프트',
    replaceGlobalNote: '글로벌 노트 덮어쓰기',
    notes: '제작자 메모',
    creatorNotes: '제작자 노트',
    additionalText: '추가 텍스트',
    nickname: '별명',
    characterVersion: '버전',
    creator: '제작자',
    tags: '태그',
    backgroundHTML: '배경 HTML',
    image: '대표 이미지',
    depth_prompt: '깊이 프롬프트',
    onboarding: '온보딩',
    defaultVariables: '기본 변수',
    utilityBot: '유틸리티 봇',
    viewScreen: '화면 표시 모드',
    bias: '바이어스',
    sdData: '이미지 생성 설정',
    newGenData: '이미지 생성 설정(신규)',
    prebuiltAssetCommand: '프리빌트 에셋 명령',
    prebuiltAssetExclude: '프리빌트 에셋 제외',
    prebuiltAssetStyle: '프리빌트 에셋 스타일',
    ccAssets: 'CCv3 에셋 목록',
    license: '라이선스',
    extentions: '확장 메타데이터'
}

const FIELD_LABELS_EN: Record<string, string> = {
    name: 'Name',
    desc: 'Description',
    firstMessage: 'First Message',
    alternateGreetings: 'Alternate Greetings',
    personality: 'Personality',
    scenario: 'Scenario',
    exampleMessage: 'Example Message',
    systemPrompt: 'System Prompt',
    replaceGlobalNote: 'Post-History / Global Note',
    notes: 'Author Notes',
    creatorNotes: 'Creator Notes',
    additionalText: 'Additional Text',
    nickname: 'Nickname',
    characterVersion: 'Version',
    creator: 'Creator',
    tags: 'Tags',
    backgroundHTML: 'Background HTML',
    image: 'Avatar Image',
    depth_prompt: 'Depth Prompt',
    onboarding: 'Onboarding',
    defaultVariables: 'Default Variables',
    utilityBot: 'Utility Bot',
    viewScreen: 'View Screen',
    bias: 'Bias',
    ccAssets: 'CCv3 Assets',
    license: 'License',
    extentions: 'Extensions'
}

export function fieldLabel(key: string, ko: boolean): string {
    return (ko ? FIELD_LABELS_KO[key] : FIELD_LABELS_EN[key]) ?? key
}

function stableStringify(value: unknown): string {
    if (value === null || value === undefined) return 'null'
    if (typeof value !== 'object') return JSON.stringify(value)
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
    const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + stableStringify(v)).join(',') + '}'
}

function valueHash(value: unknown): string {
    return hash64(stableStringify(value))
}

function clone<T>(value: T): T {
    if (value === undefined || value === null || typeof value !== 'object') return value
    return JSON.parse(JSON.stringify(value)) as T
}

export function isLuaTrigger(entry: unknown): boolean {
    if (!entry || typeof entry !== 'object') return false
    const t = entry as triggerscript
    return Array.isArray(t.effect) && t.effect.some((e) => e?.type === 'triggerlua')
}

export function countLuaTriggers(triggers: unknown): number {
    if (!Array.isArray(triggers)) return 0
    return triggers.filter(isLuaTrigger).length
}

function normalizeName(name: unknown): string {
    return String(name ?? '')
        .normalize('NFKC')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
}

function stripVersionSuffix(name: string): string {
    return normalizeName(name)
        .replace(/(?:[\s_\-.]*(?:v(?:er)?\.?\s*\d+(?:\.\d+)*|\(\s*\d+\s*\)|\[\s*[^\]]*\]|rev\.?\s*\d+))+$/gi, '')
        .trim()
}

export function normalizedFileKey(name: string): string {
    return 'c:' + stripVersionSuffix(name.replace(/\.(?:charx|png|jpe?g|json)$/i, ''))
}

function itemRawLabel(unit: ListUnit, entry: unknown, index: number): string {
    if (unit === 'lore') {
        const l = entry as loreBook
        const name = (l?.comment || l?.key || '').trim()
        return name || `(로어북 #${index + 1})`
    }
    if (unit === 'regex') {
        const r = entry as customscript
        const name = (r?.comment || r?.in || '').trim()
        return name || `(정규식 #${index + 1})`
    }
    if (unit === 'trigger') {
        const t = entry as triggerscript
        const name = (t?.comment || t?.type || '').trim()
        return name || `(트리거 #${index + 1})`
    }
    if (unit === 'asset' || unit === 'emotion') {
        const tuple = entry as string[]
        const name = String(tuple?.[0] ?? '').trim()
        return name || `(${unit} #${index + 1})`
    }
    return `#${index + 1}`
}

function itemCompareValue(unit: ListUnit, entry: unknown): unknown {
    if (unit === 'asset') {
        const tuple = entry as string[]
        return [String(tuple?.[0] ?? ''), String(tuple?.[1] ?? ''), String(tuple?.[2] ?? '')]
    }
    if (unit === 'emotion') {
        const tuple = entry as string[]
        return [String(tuple?.[0] ?? ''), String(tuple?.[1] ?? '')]
    }
    return entry
}

interface IndexedRow {
    id: string
    label: string
    displayName: string
    hash: string
    item: unknown
}

function indexList(char: Partial<character>, unit: ListUnit, field: keyof character): IndexedRow[] {
    const arr = char?.[field]
    if (!Array.isArray(arr)) return []
    const counts = new Map<string, number>()
    return arr.map((entry, idx) => {
        const rawLabel = itemRawLabel(unit, entry, idx)
        const baseKey = normalizeName(rawLabel) || `#${idx}`
        const seq = (counts.get(baseKey) ?? 0) + 1
        counts.set(baseKey, seq)
        const uniqueLabel = seq === 1 ? baseKey : `${baseKey}#${seq}`
        const displayName = seq === 1 ? rawLabel : `${rawLabel} (${seq})`
        return {
            id: `${unit}:${uniqueLabel}`,
            label: uniqueLabel,
            displayName,
            hash: valueHash(itemCompareValue(unit, entry)),
            item: entry
        }
    })
}

export function extractCardFields(char: Partial<character>): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(char ?? {})) {
        if (PROTECTED_FIELDS.has(k) || v === undefined) continue
        out[k] = v
    }
    return out
}

export function createBaseline(char: Partial<character>, savedAt = Date.now()): UpdateBaseline {
    const fields: Record<string, string> = {}
    const extracted = extractCardFields(char)
    for (const [k, v] of Object.entries(extracted)) {
        if (LIST_FIELD_SET.has(k)) continue
        fields[k] = valueHash(v)
    }
    const lists = {} as Record<ListUnit, [string, string][]>
    for (const def of LIST_DEFS) {
        lists[def.unit] = indexList(char, def.unit, def.field).map((row) => [row.label, row.hash])
    }
    return {
        version: 1,
        savedAt,
        characterVersion: String(char.characterVersion ?? ''),
        fields,
        lists
    }
}

export function isValidBaseline(value: unknown): value is UpdateBaseline {
    if (!value || typeof value !== 'object') return false
    const b = value as UpdateBaseline
    return b.version === 1 && typeof b.fields === 'object' && typeof b.lists === 'object'
}

export function canMergeLoreItem(item: UpdateItem | null | undefined): boolean {
    if (!item || item.unit !== 'lore') return false
    const cur = item.current as loreBook | undefined
    const inc = item.incoming as loreBook | undefined
    return (
        typeof cur?.content === 'string' &&
        typeof inc?.content === 'string' &&
        cur.content.trim().length > 0 &&
        inc.content.trim().length > 0 &&
        cur.content !== inc.content
    )
}

export function buildUpdatePlan(
    current: character,
    incoming: character,
    baseline?: UpdateBaseline | null
): UpdatePlan {
    const hasBase = isValidBaseline(baseline)
    const curFields = extractCardFields(current)
    const incFields = extractCardFields(incoming)
    const items: UpdateItem[] = []
    const listKeyOrder = {} as Record<ListUnit, { current: string[]; incoming: string[] }>

    const scalarKeys = new Set<string>([
        ...Object.keys(curFields).filter((k) => !LIST_FIELD_SET.has(k)),
        ...Object.keys(incFields).filter((k) => !LIST_FIELD_SET.has(k))
    ])

    for (const key of scalarKeys) {
        const curVal = curFields[key]
        const incVal = incFields[key]
        const curHash = valueHash(curVal)
        const incHash = valueHash(incVal)
        if (curHash === incHash) continue

        // Skip undefined incoming field unless it exists in baseline (author removed)
        if (!(key in incFields) && (!hasBase || !(key in baseline.fields))) continue

        const changeType: ChangeType =
            curVal === undefined ? 'added' : incVal === undefined ? 'removed' : 'changed'

        let kind: ItemKind = 'update'
        let keepByDefault = false

        if (hasBase) {
            const baseHash = baseline.fields[key] ?? valueHash(undefined)
            const curChanged = curHash !== baseHash
            const incChanged = incHash !== baseHash
            if (curChanged && !incChanged) {
                kind = 'mine'
                keepByDefault = true
            } else if (!curChanged && incChanged) {
                kind = 'update'
                keepByDefault = false
            } else if (curChanged && incChanged) {
                kind = 'conflict'
                keepByDefault = false
            }
        } else if (incVal === undefined) {
            kind = 'extra'
            keepByDefault = false
        }

        items.push({
            id: `field:${key}`,
            unit: 'field',
            label: key,
            displayName: key,
            kind,
            changeType,
            keepByDefault,
            current: curVal !== undefined ? clone(curVal) : undefined,
            incoming: incVal !== undefined ? clone(incVal) : undefined
        })
    }

    for (const def of LIST_DEFS) {
        const curRows = indexList(current, def.unit, def.field)
        const incRows = indexList(incoming, def.unit, def.field)
        listKeyOrder[def.unit] = {
            current: curRows.map((r) => r.id),
            incoming: incRows.map((r) => r.id)
        }

        const curMap = new Map(curRows.map((r) => [r.label, r]))
        const incMap = new Map(incRows.map((r) => [r.label, r]))
        const baseMap = new Map<string, string>(hasBase ? (baseline.lists[def.unit] ?? []) : [])

        const allLabels = new Set<string>([...incMap.keys(), ...curMap.keys()])
        for (const label of allLabels) {
            const curRow = curMap.get(label)
            const incRow = incMap.get(label)
            const baseHash = baseMap.get(label)

            if (curRow && incRow) {
                if (curRow.hash === incRow.hash) continue
                let kind: ItemKind = 'update'
                let keepByDefault = false
                if (hasBase) {
                    const curChanged = baseHash === undefined || curRow.hash !== baseHash
                    const incChanged = baseHash === undefined || incRow.hash !== baseHash
                    if (curChanged && !incChanged) {
                        kind = 'mine'
                        keepByDefault = true
                    } else if (!curChanged && incChanged) {
                        kind = 'update'
                        keepByDefault = false
                    } else {
                        kind = 'conflict'
                        keepByDefault = false
                    }
                }
                const entry: UpdateItem = {
                    id: curRow.id,
                    unit: def.unit,
                    label,
                    displayName: incRow.displayName || curRow.displayName,
                    kind,
                    changeType: 'changed',
                    keepByDefault,
                    isLua: def.unit === 'trigger' && (isLuaTrigger(curRow.item) || isLuaTrigger(incRow.item)),
                    current: clone(curRow.item),
                    incoming: clone(incRow.item)
                }
                entry.canMergeLore = canMergeLoreItem(entry)
                items.push(entry)
            } else if (incRow && !curRow) {
                let kind: ItemKind = 'update'
                let keepByDefault = false
                if (hasBase && baseHash !== undefined) {
                    // User deleted an item that existed in baseline
                    if (incRow.hash === baseHash) {
                        kind = 'mine'
                        keepByDefault = true
                    } else {
                        kind = 'conflict'
                        keepByDefault = false
                    }
                }
                items.push({
                    id: incRow.id,
                    unit: def.unit,
                    label,
                    displayName: incRow.displayName,
                    kind,
                    changeType: 'added',
                    keepByDefault,
                    isLua: def.unit === 'trigger' && isLuaTrigger(incRow.item),
                    incoming: clone(incRow.item)
                })
            } else if (curRow && !incRow) {
                const lua = def.unit === 'trigger' && isLuaTrigger(curRow.item)
                let kind: ItemKind = 'extra'
                let keepByDefault = false
                if (hasBase) {
                    if (baseHash === undefined) {
                        // User added this item locally after baseline!
                        kind = 'mine'
                        keepByDefault = !lua
                    } else if (curRow.hash !== baseHash) {
                        // User edited it, author removed it -> conflict
                        kind = 'conflict'
                        keepByDefault = false
                    } else {
                        // Author removed an unmodified item
                        kind = 'update'
                        keepByDefault = false
                    }
                }
                items.push({
                    id: curRow.id,
                    unit: def.unit,
                    label,
                    displayName: curRow.displayName,
                    kind,
                    changeType: 'removed',
                    keepByDefault,
                    isLua: lua,
                    current: clone(curRow.item)
                })
            }
        }
    }

    return { hasBase, items, listKeyOrder }
}

export function resolveKeepSet(
    plan: UpdatePlan,
    choices: ReadonlyMap<string, ItemChoice>,
    keepExistingOnly: boolean
): Set<string> {
    const keep = new Set<string>()
    for (const item of plan.items) {
        const picked = choices.get(item.id)
        if (picked) {
            if (picked === 'cur') keep.add(item.id)
            continue
        }
        const defaultKeep =
            item.keepByDefault ||
            (!plan.hasBase && keepExistingOnly && item.kind === 'extra' && item.unit !== 'field' && !item.isLua)
        if (defaultKeep) keep.add(item.id)
    }
    return keep
}

/** Smart lorebook merge: preserves current text while appending new blocks/paragraphs from incoming. */
export function mergeLoreContent(currentText: string, incomingText: string): LoreMergeResult {
    const cur = String(currentText ?? '')
    const inc = String(incomingText ?? '')
    if (!cur.trim() || !inc.trim() || cur === inc) {
        return { ok: false, text: cur || inc, added: 0, skipped: 0 }
    }
    const splitBlocks = (s: string) =>
        s
            .split(/\r?\n\s*\r?\n/)
            .map((b) => b.trim())
            .filter(Boolean)
    const curBlocks = splitBlocks(cur)
    const incBlocks = splitBlocks(inc)
    const normBlock = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
    const tokenSet = (s: string) =>
        new Set((s.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? []).filter(Boolean))
    const curNorm = normBlock(cur)
    const curSet = new Set(curBlocks.map(normBlock))
    const curTokenSets = curBlocks.map(tokenSet)

    const additions: string[] = []
    let skipped = 0
    for (const block of incBlocks) {
        const key = normBlock(block)
        if (curSet.has(key)) continue
        if (key.length >= 4 && curNorm.includes(key)) {
            skipped++
            continue
        }
        const incTokens = tokenSet(block)
        if (incTokens.size > 0) {
            let maxRatio = 0
            for (const cSet of curTokenSets) {
                let shared = 0
                for (const tok of incTokens) if (cSet.has(tok)) shared++
                const ratio = shared / incTokens.size
                if (ratio > maxRatio) maxRatio = ratio
            }
            if (maxRatio >= 0.65) {
                skipped++
                continue
            }
        }
        additions.push(block)
    }
    if (!additions.length) {
        return { ok: false, text: cur, added: 0, skipped }
    }
    return {
        ok: true,
        text: cur.trimEnd() + '\n\n' + additions.join('\n\n'),
        added: additions.length,
        skipped
    }
}

function isPlaceholderChat(chat: Chat | null | undefined): boolean {
    if (!chat) return true
    const raw = chat as Chat & { _stub?: boolean }
    return raw._placeholder === true || (raw._stub === true && (!Array.isArray(chat.message) || chat.message.length === 0))
}

/** Remap each chat's fmIndex so existing conversations still point to their original greeting. */
export function remapChatGreetings(current: character, merged: character): number {
    const oldAlts = Array.isArray(current.alternateGreetings) ? current.alternateGreetings : []
    const incomingAlts = Array.isArray(merged.alternateGreetings) ? [...merged.alternateGreetings] : [...oldAlts]
    const chats = Array.isArray(current.chats) ? current.chats : []

    const hasPlaceholders = chats.some(isPlaceholderChat)
    let nextAlts = incomingAlts
    // If unloaded placeholder chats exist and greeting slots shifted, preserve slot order first.
    if (hasPlaceholders && oldAlts.some((g, idx) => nextAlts[idx] !== g)) {
        const extra = nextAlts
        nextAlts = [...oldAlts]
        for (const g of extra) {
            if (!nextAlts.includes(g)) nextAlts.push(g)
        }
    }

    const oldGreetingOf = (chat: Chat): string | undefined => {
        if (isPlaceholderChat(chat)) return undefined
        if (chat.fmIndex === -1) return current.firstMessage
        if (typeof chat.fmIndex === 'number' && chat.fmIndex >= 0 && chat.fmIndex < oldAlts.length) {
            return oldAlts[chat.fmIndex]
        }
        return undefined
    }

    for (const chat of chats) {
        const g = oldGreetingOf(chat)
        if (g !== undefined && g !== merged.firstMessage && !nextAlts.includes(g)) {
            nextAlts.push(g)
        }
    }

    merged.alternateGreetings = nextAlts
    let remapped = 0
    for (const chat of chats) {
        const g = oldGreetingOf(chat)
        if (g === undefined) continue
        const targetIndex = g === merged.firstMessage ? -1 : nextAlts.indexOf(g)
        if (targetIndex !== chat.fmIndex) {
            chat.fmIndex = targetIndex
            remapped++
        }
    }
    return remapped
}

export function applyCharacterUpdate(
    current: character,
    incoming: character,
    plan: UpdatePlan,
    choices: ReadonlyMap<string, ItemChoice>,
    keepExistingOnly: boolean
): {
    merged: character
    remappedGreetings: number
    luaTriggers: number
    summaryParts: string[]
    baseline: UpdateBaseline
} {
    const keep = resolveKeepSet(plan, choices, keepExistingOnly)
    const itemMap = new Map(plan.items.map((item) => [item.id, item]))
    const result: character = { ...current }
    const resultMap = result as unknown as Record<string, unknown>
    const currentMap = current as unknown as Record<string, unknown>

    // 1. Apply scalar fields
    const curFields = extractCardFields(current)
    const incFields = extractCardFields(incoming)
    const scalarKeys = new Set<string>([
        ...Object.keys(curFields).filter((k) => !LIST_FIELD_SET.has(k)),
        ...Object.keys(incFields).filter((k) => !LIST_FIELD_SET.has(k))
    ])

    for (const key of scalarKeys) {
        const id = `field:${key}`
        if (keep.has(id)) {
            if (key in curFields) resultMap[key] = clone(curFields[key])
            continue
        }
        if (key in incFields) {
            resultMap[key] = clone(incFields[key])
        } else if (itemMap.has(id)) {
            delete resultMap[key]
        }
    }

    // 2. Apply list fields preserving relative order + user additions + lore merge
    for (const def of LIST_DEFS) {
        const curRows = indexList(current, def.unit, def.field)
        const incRows = indexList(incoming, def.unit, def.field)
        const curMap = new Map(curRows.map((r) => [r.id, r]))
        const incMap = new Map(incRows.map((r) => [r.id, r]))

        const nextList: unknown[] = []
        for (const incRow of incRows) {
            const picked = choices.get(incRow.id)
            const curRow = curMap.get(incRow.id)
            if (picked === 'merge' && curRow && def.unit === 'lore') {
                const curLore = curRow.item as loreBook
                const incLore = incRow.item as loreBook
                const mergedText = mergeLoreContent(curLore.content, incLore.content)
                nextList.push(clone({ ...incLore, content: mergedText.ok ? mergedText.text : curLore.content }))
                continue
            }
            if (keep.has(incRow.id)) {
                if (curRow) nextList.push(clone(curRow.item))
                // else: user chose to reject an added item -> skip
                continue
            }
            nextList.push(clone(incRow.item))
        }

        // Preserve kept items that only exist in current (extra / user-added)
        for (const curRow of curRows) {
            if (!incMap.has(curRow.id) && keep.has(curRow.id)) {
                nextList.push(clone(curRow.item))
            }
        }

        resultMap[def.field] = nextList
    }

    // 3. Re-assert protected fields & safety flags
    for (const key of PROTECTED_FIELDS) {
        if (key in current) {
            resultMap[key] = currentMap[key]
        }
    }
    delete (result as Partial<character> & { additionalAssetManifest?: unknown }).additionalAssetManifest
    result.realmId = incoming.realmId || current.realmId
    result.lowLevelAccess = false

    // 4. Remap alternate greetings indices across existing chats
    const remappedGreetings = remapChatGreetings(current, result)
    const luaTriggers = countLuaTriggers(result.triggerscript)

    const summary = summarizePlan(plan, choices, keepExistingOnly, current, incoming, result)
    const summaryParts = [
        summary.tiles.update && `새 버전 ${summary.tiles.update}`,
        summary.tiles.keptMine && `내 것 유지 ${summary.tiles.keptMine}`,
        summary.tiles.conflict && `충돌 ${summary.tiles.conflict}`,
        summary.tiles.added && `추가 ${summary.tiles.added}`,
        summary.tiles.removed && `삭제 ${summary.tiles.removed}`,
        remappedGreetings && `인사말 번호 맞춤 ${remappedGreetings}`
    ].filter(Boolean) as string[]

    return {
        merged: result,
        remappedGreetings,
        luaTriggers,
        summaryParts,
        baseline: createBaseline(incoming)
    }
}

export function summarizePlan(
    plan: UpdatePlan,
    choices: ReadonlyMap<string, ItemChoice>,
    keepExistingOnly: boolean,
    current: character,
    incoming: character,
    previewMerged?: character
): PlanSummary {
    const keep = resolveKeepSet(plan, choices, keepExistingOnly)
    const tiles = { update: 0, added: 0, removed: 0, keptMine: 0, conflict: 0 }
    const texts: string[] = []
    const others: string[] = []
    const lore = { added: 0, removed: 0, changed: 0 }
    const regex = { added: 0, removed: 0, changed: 0 }
    const assets = {
        added: 0,
        removed: 0,
        changed: 0,
        from: (current.additionalAssets?.length ?? 0) + (current.emotionImages?.length ?? 0),
        to: (current.additionalAssets?.length ?? 0) + (current.emotionImages?.length ?? 0)
    }
    let triggersChanged = false

    for (const item of plan.items) {
        if (item.kind === 'conflict') tiles.conflict++
        const kept = keep.has(item.id)
        if (kept) {
            tiles.keptMine++
            continue
        }
        if (item.changeType === 'added') tiles.added++
        else if (item.changeType === 'removed') tiles.removed++
        else tiles.update++

        if (item.unit === 'field') {
            if (TEXT_FIELDS.has(item.label)) texts.push(item.label)
            else others.push(item.label)
        } else if (item.unit === 'lore') {
            lore[item.changeType]++
        } else if (item.unit === 'regex') {
            regex[item.changeType]++
        } else if (item.unit === 'trigger') {
            triggersChanged = true
        } else if (item.unit === 'asset' || item.unit === 'emotion') {
            assets[item.changeType]++
        }
    }

    assets.to = Math.max(0, assets.from + assets.added - assets.removed)

    // Estimate resulting Lua triggers cleanly
    let luaTriggers = 0
    if (previewMerged) {
        luaTriggers = countLuaTriggers(previewMerged.triggerscript)
    } else {
        const curRows = indexList(current, 'trigger', 'triggerscript')
        const incRows = indexList(incoming, 'trigger', 'triggerscript')
        const curMap = new Map(curRows.map((r) => [r.id, r]))
        const incMap = new Map(incRows.map((r) => [r.id, r]))
        for (const row of incRows) {
            const kept = keep.has(row.id)
            const eff = kept ? curMap.get(row.id)?.item : row.item
            if (isLuaTrigger(eff)) luaTriggers++
        }
        for (const row of curRows) {
            if (!incMap.has(row.id) && keep.has(row.id) && isLuaTrigger(row.item)) luaTriggers++
        }
    }

    return {
        tiles,
        texts,
        others,
        lore,
        regex,
        triggersChanged,
        luaTriggers,
        assets,
        chats: Array.isArray(current.chats) ? current.chats.length : 0
    }
}

export function matchUpdateCandidates(
    incoming: character,
    characters: (character | { type?: string; trashTime?: number; coldstorage?: boolean; chaId?: string; name?: string })[],
    rememberedChaId?: string | null,
    ko = true
): UpdateCandidate[] {
    const t = (k: string, e: string) => (ko ? k : e)
    const incName = normalizeName(incoming.name)
    const incBase = stripVersionSuffix(incoming.name)
    const incCreator = normalizeName(incoming.creator)
    const incLoreKeys = new Set(
        (incoming.globalLore ?? []).map((l) => normalizeName(l?.comment || l?.key)).filter(Boolean)
    )
    const incAssetKeys = new Set(
        [...(incoming.additionalAssets ?? []), ...(incoming.emotionImages ?? [])]
            .map((a) => normalizeName(a?.[0]))
            .filter(Boolean)
    )

    const candidates: UpdateCandidate[] = []
    characters.forEach((raw, index) => {
        if (!raw || raw.type !== 'character' || raw.trashTime || (raw as character).coldstorage) return
        const c = raw as character
        if (c.chaId === incoming.chaId) return
        let score = 0
        const reasons: string[] = []

        if (rememberedChaId && c.chaId === rememberedChaId) {
            score += 1000
            reasons.push(t('지난번에 이 파일로 업데이트함', 'Updated from this file previously'))
        }
        if (incoming.realmId && c.realmId && incoming.realmId === c.realmId) {
            score += 400
            reasons.push(t('같은 RisuRealm 봇', 'Same RisuRealm bot'))
        }
        const curName = normalizeName(c.name)
        const curBase = stripVersionSuffix(c.name)
        if (incName && curName === incName) {
            score += 120
            reasons.push(t('이름이 같음', 'Exact name match'))
        } else if (incBase && curBase && curBase === incBase) {
            score += 90
            reasons.push(t('버전 표시를 빼면 이름이 같음', 'Matches base name'))
        } else if (incBase && curBase && (curBase.includes(incBase) || incBase.includes(curBase)) && Math.min(curBase.length, incBase.length) >= 3) {
            score += 45
            reasons.push(t('이름이 비슷함', 'Similar name'))
        }

        if (incCreator && normalizeName(c.creator) === incCreator) {
            score += 30
            reasons.push(t('제작자가 같음', 'Same creator'))
        }

        let sharedLore = 0
        if (incLoreKeys.size > 0 && Array.isArray(c.globalLore)) {
            for (const l of c.globalLore) {
                if (incLoreKeys.has(normalizeName(l?.comment || l?.key))) sharedLore++
            }
        }
        let sharedAssets = 0
        if (incAssetKeys.size > 0) {
            for (const a of [...(c.additionalAssets ?? []), ...(c.emotionImages ?? [])]) {
                if (incAssetKeys.has(normalizeName(a?.[0]))) sharedAssets++
            }
        }
        const overlap = sharedLore + sharedAssets
        if (overlap >= 3) {
            score += Math.min(80, overlap * 8)
            reasons.push(t(`로어북·에셋 ${overlap}개 일치`, `${overlap} shared lore/assets`))
        }

        if (score > 0) {
            const confidence: UpdateCandidate['confidence'] = score >= 120 ? 'high' : score >= 60 ? 'medium' : 'low'
            candidates.push({
                index,
                chaId: c.chaId,
                name: c.name,
                score,
                confidence,
                reasons,
                assetCount: (c.additionalAssets?.length ?? 0) + (c.emotionImages?.length ?? 0),
                loreCount: c.globalLore?.length ?? 0
            })
        }
    })

    return candidates.sort((a, b) => b.score - a.score)
}

export function formatItemValue(unit: UpdateUnit, value: unknown): string {
    if (value === undefined || value === null) return ''
    if (typeof value === 'string') return value
    if (unit === 'lore') {
        const l = value as loreBook
        const header = [
            l.comment ? `이름: ${l.comment}` : '',
            l.key ? `키워드: ${l.key}` : '',
            l.secondkey ? `보조 키워드: ${l.secondkey}` : '',
            l.alwaysActive ? '항상 활성' : ''
        ]
            .filter(Boolean)
            .join(' · ')
        return (header ? header + '\n\n' : '') + (l.content ?? '')
    }
    if (unit === 'regex') {
        const r = value as customscript
        return [
            r.comment ? `이름: ${r.comment}` : '',
            `타입: ${r.type ?? ''}`,
            `IN: ${r.in ?? ''}`,
            `OUT: ${r.out ?? ''}`,
            r.ableFlag ? `FLAG: ${r.flag ?? ''}` : ''
        ]
            .filter(Boolean)
            .join('\n')
    }
    if (unit === 'trigger') {
        const t = value as triggerscript
        const luaEffect = Array.isArray(t.effect)
            ? t.effect.find((e): e is { type: 'triggerlua'; code: string } => e?.type === 'triggerlua')
            : undefined
        const lua = luaEffect?.code
        if (typeof lua === 'string') {
            return `${t.comment || 'Lua 트리거'}\n\n${lua}`
        }
        return JSON.stringify(t, null, 2)
    }
    if (unit === 'asset' || unit === 'emotion') {
        const tuple = value as string[]
        return tuple.filter(Boolean).join(' · ')
    }
    if (Array.isArray(value)) {
        if (value.every((v) => typeof v === 'string')) {
            return (value as string[]).map((v, i) => `[#${i + 1}]\n${v}`).join('\n\n---\n\n')
        }
        return JSON.stringify(value, null, 2)
    }
    try {
        return JSON.stringify(value, null, 2)
    } catch {
        return String(value)
    }
}

const MAX_WORD_DIFF_CHARS = 16000
const DIFF_CONTEXT_CHARS = 1800

function tokenize(text: string): string[] {
    return text.match(/\s+|[\p{L}\p{N}\p{M}_]+|[^\s]/gu) ?? []
}

function lcsRow(a: string[], b: string[]): Uint32Array {
    const row = new Uint32Array(b.length + 1)
    for (const x of a) {
        let prev = 0
        for (let j = 1; j <= b.length; j++) {
            const cur = row[j]
            row[j] = x === b[j - 1] ? prev + 1 : Math.max(row[j], row[j - 1])
            prev = cur
        }
    }
    return row
}

function hirschberg(a: string[], b: string[]): string[] {
    if (!a.length || !b.length) return []
    if (a.length === 1) return b.includes(a[0]) ? [a[0]] : []
    const mid = Math.floor(a.length / 2)
    const left = lcsRow(a.slice(0, mid), b)
    const right = lcsRow(a.slice(mid).reverse(), [...b].reverse())
    let split = 0
    let best = -1
    for (let j = 0; j <= b.length; j++) {
        const score = left[j] + right[b.length - j]
        if (score > best) {
            best = score
            split = j
        }
    }
    return [...hirschberg(a.slice(0, mid), b.slice(0, split)), ...hirschberg(a.slice(mid), b.slice(split))]
}

function mergeDiffParts(parts: DiffPart[]): DiffPart[] {
    const out: DiffPart[] = []
    for (const part of parts) {
        if (!part.text) continue
        const last = out.at(-1)
        if (last && last.op === part.op) last.text += part.text
        else out.push({ ...part })
    }
    return out
}

export function wordDiff(oldText: string, newText: string): { parts: DiffPart[]; cut: boolean } {
    const a = String(oldText ?? '')
    const b = String(newText ?? '')
    const minLen = Math.min(a.length, b.length)
    let prefix = 0
    let suffix = 0
    while (prefix < minLen && a[prefix] === b[prefix]) prefix++
    while (suffix < minLen - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++

    const start = Math.max(0, prefix - DIFF_CONTEXT_CHARS)
    const endTrim = Math.max(0, suffix - DIFF_CONTEXT_CHARS)
    const aSlice = a.slice(start, a.length - endTrim)
    const bSlice = b.slice(start, b.length - endTrim)

    if (aSlice.length <= MAX_WORD_DIFF_CHARS && bSlice.length <= MAX_WORD_DIFF_CHARS) {
        const ta = tokenize(aSlice)
        const tb = tokenize(bSlice)
        if (ta.length * tb.length <= 2_500_000) {
            let p = 0
            let ae = ta.length
            let be = tb.length
            const head: DiffPart[] = []
            while (p < ae && p < be && ta[p] === tb[p]) {
                head.push({ op: 'same', text: ta[p++] })
            }
            const tail: DiffPart[] = []
            while (ae > p && be > p && ta[ae - 1] === tb[be - 1]) {
                tail.unshift({ op: 'same', text: ta[--ae] })
                be--
            }
            const common = hirschberg(ta.slice(p, ae), tb.slice(p, be))
            const mid: DiffPart[] = []
            let i = p
            let j = p
            for (const tok of common) {
                while (i < ae && ta[i] !== tok) mid.push({ op: 'del', text: ta[i++] })
                while (j < be && tb[j] !== tok) mid.push({ op: 'add', text: tb[j++] })
                mid.push({ op: 'same', text: tok })
                i++
                j++
            }
            while (i < ae) mid.push({ op: 'del', text: ta[i++] })
            while (j < be) mid.push({ op: 'add', text: tb[j++] })
            return { parts: mergeDiffParts([...head, ...mid, ...tail]), cut: start > 0 || endTrim > 0 }
        }
    }

    const delChunk = a.slice(prefix, a.length - suffix)
    const addChunk = b.slice(prefix, b.length - suffix)
    const parts: DiffPart[] = []
    if (prefix > start) parts.push({ op: 'same', text: a.slice(start, prefix) })
    if (delChunk) parts.push({ op: 'del', text: delChunk.slice(0, MAX_WORD_DIFF_CHARS) })
    if (addChunk) parts.push({ op: 'add', text: addChunk.slice(0, MAX_WORD_DIFF_CHARS) })
    if (suffix > endTrim) parts.push({ op: 'same', text: a.slice(a.length - suffix, a.length - endTrim) })
    return {
        parts: mergeDiffParts(parts),
        cut: start > 0 || endTrim > 0 || delChunk.length > MAX_WORD_DIFF_CHARS || addChunk.length > MAX_WORD_DIFF_CHARS
    }
}
