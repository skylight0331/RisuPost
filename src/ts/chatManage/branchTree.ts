import type { Chat, ChatBranchMeta, character } from 'src/ts/storage/databaseTypes'

export interface BranchTreeRow {
    chat: Chat
    index: number
    depth: number
    parentId: string | null
    fromIndex?: number
    createdAt?: number
    childCount: number
    isLastSibling: boolean
    /** True for each ancestor level (0..depth-1) that still has more siblings below. */
    guides: boolean[]
}

const BRANCH_COMMENT_RE = /\{\{specialcomment::branchedfrom::([^:]+)::([^:]*)::([^:]*)::\}\}/

/**
 * Extracts parent chat metadata from a hydrated chat's `branchedfrom` special comment,
 * allowing legacy branches (created before `chatBranches` existed) to join the tree.
 */
export function parseBranchedFromComment(chat: Chat | undefined): ChatBranchMeta | null {
    if (!chat || chat._placeholder || !Array.isArray(chat.message)) return null
    for (let i = chat.message.length - 1; i >= 0; i--) {
        const msg = chat.message[i]
        if (!msg?.isComment || typeof msg.data !== 'string') continue
        const m = BRANCH_COMMENT_RE.exec(msg.data)
        if (m) {
            return {
                parentId: m[1],
                fromMsgId: m[3] || undefined,
                fromIndex: i > 0 ? i - 1 : undefined,
            }
        }
    }
    return null
}

/** Records a child -> parent branch link on the character object. */
export function recordBranchLink(
    chara: Pick<character, 'chatBranches'>,
    childChatId: string | undefined,
    meta: ChatBranchMeta,
) {
    if (!childChatId || !meta.parentId || childChatId === meta.parentId) return
    chara.chatBranches ??= {}
    chara.chatBranches[childChatId] = meta
}

/**
 * Builds a flat, depth-annotated branch tree from a character's chat list.
 * Safe against cycles, missing parent ids, duplicate ids, and unhydrated stubs.
 */
export function buildBranchTree(
    chats: Chat[],
    chatBranches?: Record<string, ChatBranchMeta>,
    pins?: Set<string>,
): BranchTreeRow[] {
    if (!chats || chats.length === 0) return []

    // Map first occurrence of each chat id to its array index.
    const idToIndex = new Map<string, number>()
    for (let i = 0; i < chats.length; i++) {
        const id = chats[i]?.id
        if (id && !idToIndex.has(id)) idToIndex.set(id, i)
    }

    // Resolve parent metadata for each index.
    const metaByIndex = new Map<number, ChatBranchMeta>()
    const parentIndexByIndex = new Map<number, number>()
    for (let i = 0; i < chats.length; i++) {
        const c = chats[i]
        if (!c) continue
        const stored = c.id ? chatBranches?.[c.id] : undefined
        const inferred = stored ?? parseBranchedFromComment(c)
        if (!inferred?.parentId) continue
        const pIdx = idToIndex.get(inferred.parentId)
        if (pIdx === undefined || pIdx === i) continue
        metaByIndex.set(i, inferred)
        parentIndexByIndex.set(i, pIdx)
    }

    // Break any cycles defensively (walk ancestors; if a node loops back to itself, detach it).
    for (const idx of [...parentIndexByIndex.keys()]) {
        const seen = new Set<number>([idx])
        let cur = parentIndexByIndex.get(idx)
        while (cur !== undefined) {
            if (seen.has(cur)) {
                parentIndexByIndex.delete(idx)
                metaByIndex.delete(idx)
                break
            }
            seen.add(cur)
            cur = parentIndexByIndex.get(cur)
        }
    }

    const childrenMap = new Map<number, number[]>()
    const roots: number[] = []
    for (let i = 0; i < chats.length; i++) {
        const pIdx = parentIndexByIndex.get(i)
        if (pIdx === undefined) {
            roots.push(i)
        } else {
            let list = childrenMap.get(pIdx)
            if (!list) {
                list = []
                childrenMap.set(pIdx, list)
            }
            list.push(i)
        }
    }

    // Order roots so pinned chats float to top while preserving original order within each group.
    const sortByPin = (indices: number[]) => {
        if (!pins || pins.size === 0) return indices
        const pinned: number[] = []
        const rest: number[] = []
        for (const idx of indices) {
            const id = chats[idx]?.id
            if (id && pins.has(id)) pinned.push(idx)
            else rest.push(idx)
        }
        return [...pinned, ...rest]
    }

    const rows: BranchTreeRow[] = []
    const walk = (indices: number[], depth: number, guides: boolean[]) => {
        const ordered = depth === 0 ? sortByPin(indices) : indices
        for (let k = 0; k < ordered.length; k++) {
            const idx = ordered[k]
            const isLast = k === ordered.length - 1
            const kids = childrenMap.get(idx) ?? []
            const meta = metaByIndex.get(idx)
            rows.push({
                chat: chats[idx],
                index: idx,
                depth,
                parentId: meta?.parentId ?? null,
                fromIndex: meta?.fromIndex,
                createdAt: meta?.createdAt,
                childCount: kids.length,
                isLastSibling: isLast,
                guides,
            })
            if (kids.length > 0) {
                walk(kids, depth + 1, depth === 0 ? [] : [...guides, !isLast])
            }
        }
    }

    walk(roots, 0, [])
    return rows
}

export function hasAnyBranches(
    chats: Chat[],
    chatBranches?: Record<string, ChatBranchMeta>,
): boolean {
    if (!chats || chats.length < 2) return false
    const ids = new Set(chats.map(c => c?.id).filter(Boolean))
    if (chatBranches) {
        for (const [childId, meta] of Object.entries(chatBranches)) {
            if (ids.has(childId) && meta?.parentId && ids.has(meta.parentId) && childId !== meta.parentId) {
                return true
            }
        }
    }
    return chats.some(c => {
        const inferred = parseBranchedFromComment(c)
        return !!inferred && ids.has(inferred.parentId) && inferred.parentId !== c.id
    })
}
