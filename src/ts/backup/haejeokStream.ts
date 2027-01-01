// Compatibility decoder for HaejeokRisuai (해적리스) streaming `.bin` / `.risubackup`
// backups (`database.stream/manifest.risudat`, `database.stream/<12-digit>.risudat`,
// `inlay_<uuid>.risuinlay`, and `haejeokBranchGraphs`).
import { decompressSync, gunzipSync } from 'fflate'
import { Unpackr } from 'msgpackr/index-no-eval'

export const STREAM_PREFIX = 'database.stream/'
export const STREAM_MANIFEST_NAME = `${STREAM_PREFIX}manifest.risudat`
const STREAM_FRAGMENT_RE = /^database\.stream\/([0-9]{12})\.risudat$/
const HAEJEOK_INLAY_RE =
    /^inlay_([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\.risuinlay$/

const STREAM_ENCRYPTION_MAGIC = new TextEncoder().encode('RISUDBE1')
const LEGACY_RISUSAVE_MAGIC = new TextEncoder().encode('\0RISUSAVE\0')
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })
const utf8DecoderLoose = new TextDecoder('utf-8')
const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype'])

const STREAM_EXCLUDED_SETTING_KEYS = new Set([
    '__proto__',
    'constructor',
    'prototype',
    'isSql',
    'moduleFolders',
])

export function isStreamEntryName(name: string): boolean {
    return name === STREAM_MANIFEST_NAME || STREAM_FRAGMENT_RE.test(name)
}

export function parseStreamFragmentIndex(name: string): number | null {
    const m = STREAM_FRAGMENT_RE.exec(name)
    if (!m) return null
    const index = Number(m[1])
    return Number.isSafeInteger(index) && index > 0 ? index : null
}

export function parseHaejeokInlayId(name: string): string | null {
    const m = HAEJEOK_INLAY_RE.exec(name)
    return m ? m[1] : null
}

export function isEncryptedStreamEntry(bytes: Uint8Array): boolean {
    if (bytes.byteLength < STREAM_ENCRYPTION_MAGIC.byteLength) return false
    for (let i = 0; i < STREAM_ENCRYPTION_MAGIC.byteLength; i++) {
        if (bytes[i] !== STREAM_ENCRYPTION_MAGIC[i]) return false
    }
    return true
}

function matchesPrefix(bytes: Uint8Array, prefix: Uint8Array): boolean {
    if (bytes.byteLength < prefix.byteLength) return false
    for (let i = 0; i < prefix.byteLength; i++) {
        if (bytes[i] !== prefix[i]) return false
    }
    return true
}

/**
 * Decodes a single `database.stream/*.risudat` entry (legacy RisuSave
 * `\0RISUSAVE\0` + `0x07`/`0x08`/`0x09` msgpack, raw msgpack, or JSON).
 */
export function decodeStreamEntry(bytes: Uint8Array): unknown {
    const unpackr = new Unpackr({ int64AsType: 'number', useRecords: false })
    if (bytes.byteLength >= 11 && matchesPrefix(bytes, LEGACY_RISUSAVE_MAGIC)) {
        const kind = bytes[10]
        const payload = bytes.subarray(11)
        if (kind === 7) return unpackr.decode(payload)
        if (kind === 8) return unpackr.decode(decompressSync(payload))
        if (kind === 9) return unpackr.decode(gunzipSync(payload))
    }
    if (bytes.byteLength > 0 && (bytes[0] === 0x7b || bytes[0] === 0x5b)) {
        try {
            return JSON.parse(utf8Decoder.decode(bytes))
        } catch { /* fall through */ }
    }
    try {
        return unpackr.decode(bytes)
    } catch { /* try compressed fallback */ }
    const inflated = decompressSync(bytes)
    try {
        return JSON.parse(utf8Decoder.decode(inflated))
    } catch {
        return unpackr.decode(inflated)
    }
}

export interface HaejeokStreamFragment {
    index: number
    records: Record<string, unknown>[]
}

export interface HaejeokStreamManifest {
    revision: number
    totalFragments: number
    totalRecords: number
    counts: Record<string, number>
}

export function parseStreamFragment(value: unknown, expectedIndex?: number): HaejeokStreamFragment | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const obj = value as Record<string, unknown>
    const fmt = obj.format
    if (fmt !== 'haejeok-stream-fragment' && fmt !== 'risu-portable-database-fragment') return null
    const index = obj.index
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index <= 0) return null
    if (expectedIndex !== undefined && index !== expectedIndex) return null
    if (!Array.isArray(obj.records)) return null
    const records: Record<string, unknown>[] = []
    for (const r of obj.records) {
        if (!r || typeof r !== 'object' || Array.isArray(r) || typeof (r as any).type !== 'string') {
            return null
        }
        records.push(r as Record<string, unknown>)
    }
    return { index, records }
}

export function parseStreamManifest(value: unknown): HaejeokStreamManifest | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const obj = value as Record<string, unknown>
    const fmt = obj.format
    if (fmt === 'haejeok-stream-manifest') {
        if (obj.complete === false) return null
    } else if (fmt === 'risu-portable-database-stream') {
        if (obj.version !== 1 || obj.complete !== true) return null
    } else {
        return null
    }
    const revision = typeof obj.revision === 'number' && Number.isSafeInteger(obj.revision) && obj.revision >= 0
        ? obj.revision
        : 0
    const totalFragments = obj.totalFragments
    const totalRecords = obj.totalRecords
    if (typeof totalFragments !== 'number' || !Number.isSafeInteger(totalFragments) || totalFragments < 0) return null
    if (typeof totalRecords !== 'number' || !Number.isSafeInteger(totalRecords) || totalRecords < 0) return null
    const counts: Record<string, number> = {}
    if (obj.counts && typeof obj.counts === 'object' && !Array.isArray(obj.counts)) {
        for (const [k, v] of Object.entries(obj.counts as Record<string, unknown>)) {
            if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) counts[k] = v
        }
    }
    return { revision, totalFragments, totalRecords, counts }
}

interface BranchNode {
    id: string
    chatId?: string
    parentBranchId?: string
    forkMessageId?: string
    headMessageId?: string
    reason?: string
    createdAt?: number
}

interface GraphLink {
    messageId: string
    position: number
    parentMessageId?: string | null
    originBranchId?: string
}

interface PortableBranchGraph {
    branches: BranchNode[]
    activeBranchId?: string | null
    messages: Record<string, unknown>[]
    links: GraphLink[]
}

interface PendingCharacter {
    position: number
    value: Record<string, unknown>
}

interface PendingChat {
    characterId: string
    position: number
    value: Record<string, unknown>
}

interface PendingGraph {
    branches: BranchNode[]
    activeBranchId?: string
    messages: Array<{ position: number, value: Record<string, unknown> }>
    links: Array<{ position: number, value: GraphLink }>
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === 'object' && !Array.isArray(v)
}

function cleanChatRuntimeFields(chat: Record<string, unknown>): Record<string, unknown> {
    delete chat.branch
    delete chat.branchState
    delete chat.activeBranchId
    delete chat.activeStreamingDisplayOptimizationMode
    delete chat.messagesLoaded
    delete chat.messagesFullyLoaded
    delete chat.messageOffset
    delete chat.messageTotal
    delete chat.detailsLoaded
    chat.isStreaming = false
    return chat
}

function findRootBranch(branches: BranchNode[]): BranchNode | undefined {
    const ids = new Set(branches.map(b => b.id).filter(Boolean))
    return (
        branches.find(b => b.reason === 'root') ??
        branches.find(b => b.id && (!b.parentBranchId || !ids.has(b.parentBranchId))) ??
        branches[0]
    )
}

function traceBranchPath(graph: PortableBranchGraph, branchId: string): Record<string, unknown>[] {
    const branch = graph.branches.find(b => b.id === branchId)
    if (!branch) return []
    const byId = new Map<string, Record<string, unknown>>()
    for (const m of graph.messages) {
        if (typeof m.chatId === 'string' && m.chatId) byId.set(m.chatId, m)
    }
    const parentById = new Map<string, string | null | undefined>()
    for (const link of graph.links) {
        parentById.set(link.messageId, link.parentMessageId)
    }
    const reversed: Record<string, unknown>[] = []
    const seen = new Set<string>()
    let cur: string | null | undefined = branch.headMessageId || branch.forkMessageId
    while (cur && !seen.has(cur)) {
        seen.add(cur)
        const msg = byId.get(cur)
        if (!msg) break
        reversed.push(msg)
        cur = parentById.get(cur)
    }
    return reversed.reverse()
}

function cloneWithFreshIds(
    messages: Record<string, unknown>[],
    idFactory: () => string,
): { messages: Record<string, unknown>[], idMap: Map<string, string> } {
    const idMap = new Map<string, string>()
    const cloned = messages.map(m => {
        const copy = structuredClone(m)
        const oldId = typeof copy.chatId === 'string' ? copy.chatId : ''
        const newId = idFactory()
        if (oldId) idMap.set(oldId, newId)
        copy.chatId = newId
        return copy
    })
    return { messages: cloned, idMap }
}

function remapChatBookmarks(chat: Record<string, unknown>, idMap: Map<string, string>) {
    if (!Array.isArray(chat.bookmarks)) return
    const names = isPlainObj(chat.bookmarkNames) ? chat.bookmarkNames : {}
    const next: unknown[] = []
    const nextNames: Record<string, string> = {}
    for (const item of chat.bookmarks) {
        if (typeof item === 'string') {
            const mapped = idMap.get(item)
            if (mapped) {
                next.push(mapped)
                if (typeof names[item] === 'string') nextNames[mapped] = names[item] as string
            }
        } else if (isPlainObj(item) && typeof item.messageId === 'string') {
            const mapped = idMap.get(item.messageId)
            if (mapped) {
                next.push({ ...item, messageId: mapped })
            }
        }
    }
    chat.bookmarks = next
    if (Object.keys(nextNames).length > 0) chat.bookmarkNames = nextNames
    else delete chat.bookmarkNames
}

function expandOneChatGraph(
    source: Record<string, unknown>,
    graph: PortableBranchGraph | undefined,
    idFactory: () => string,
): { chats: Record<string, unknown>[], activeIndex: number } {
    const branches = Array.isArray(graph?.branches) ? graph.branches : []
    if (!graph || branches.length === 0) {
        const chat = cleanChatRuntimeFields({ ...source })
        if (graph && graph.messages.length > 0) {
            chat.message = graph.messages.map(m => ({ ...m }))
        }
        return { chats: [chat], activeIndex: 0 }
    }

    if (branches.length === 1) {
        const chat = cleanChatRuntimeFields({ ...source })
        const targetId = (typeof graph.activeBranchId === 'string' && graph.activeBranchId) || branches[0].id
        const traced = traceBranchPath(graph, targetId)
        if (traced.length > 0) {
            chat.message = traced.map(m => ({ ...m }))
        } else if (graph.messages.length > 0) {
            chat.message = graph.messages.map(m => ({ ...m }))
        } else if (!Array.isArray(chat.message)) {
            chat.message = []
        }
        return { chats: [chat], activeIndex: 0 }
    }

    const root = findRootBranch(branches)
    const ordered = [...branches].sort((a, b) => {
        if (a.id === root?.id) return -1
        if (b.id === root?.id) return 1
        return Number(a.createdAt || 0) - Number(b.createdAt || 0)
    })

    let branchNum = 0
    let rerollNum = 0
    const baseName = typeof source.name === 'string' && source.name ? source.name : 'Chat'
    const chats = ordered.map((branch, idx) => {
        const isRoot = branch.id === root?.id
        let suffix = ''
        if (!isRoot) {
            if (branch.reason === 'reroll') {
                rerollNum++
                suffix = ` (Reroll ${rerollNum})`
            } else {
                branchNum++
                suffix = ` (Branch ${branchNum})`
            }
        }
        const pathMsgs = traceBranchPath(graph, branch.id)
        const chat = cleanChatRuntimeFields(structuredClone(source))
        chat.name = `${baseName}${suffix}`
        if (idx === 0) {
            chat.message = pathMsgs.map(m => structuredClone(m))
        } else {
            chat.id = idFactory()
            const remapped = cloneWithFreshIds(pathMsgs, idFactory)
            chat.message = remapped.messages
            remapChatBookmarks(chat, remapped.idMap)
        }
        return chat
    })
    const activeIndex = Math.max(0, ordered.findIndex(b => b.id === graph.activeBranchId))
    return { chats, activeIndex }
}

/**
 * Expands `haejeokBranchGraphs` on a decoded database snapshot (e.g. from a
 * legacy-mode HaejeokRisuai `database.risudat` or assembled stream) and
 * normalizes persona mirror fields.
 */
export function normalizeHaejeokDatabase(
    database: Record<string, unknown>,
    idFactory: () => string,
): Record<string, unknown> {
    const rawGraphs = isPlainObj(database.haejeokBranchGraphs)
        ? (database.haejeokBranchGraphs as Record<string, PortableBranchGraph>)
        : null
    delete database.haejeokBranchGraphs
    delete database.isSql
    delete database.moduleFolders

    if (Array.isArray(database.characters)) {
        for (const char of database.characters) {
            if (!isPlainObj(char)) continue
            delete char.additionalAssetFolders
            delete char.additionalAssetFolderAssignments
            delete char.detailsLoaded
            if (!Array.isArray(char.chats)) continue

            if (rawGraphs) {
                const nextChats: Record<string, unknown>[] = []
                let nextChatPage = 0
                const origPage = Number(char.chatPage || 0)
                for (let i = 0; i < char.chats.length; i++) {
                    const chat = char.chats[i]
                    if (!isPlainObj(chat)) continue
                    const chatId = typeof chat.id === 'string' ? chat.id : ''
                    const graph = chatId && Object.hasOwn(rawGraphs, chatId) ? rawGraphs[chatId] : undefined
                    const expanded = graph
                        ? expandOneChatGraph(chat, graph, idFactory)
                        : { chats: [cleanChatRuntimeFields({ ...chat })], activeIndex: 0 }
                    if (i === origPage) nextChatPage = nextChats.length + expanded.activeIndex
                    nextChats.push(...expanded.chats)
                }
                char.chats = nextChats
                char.chatPage = Math.min(Math.max(0, nextChatPage), Math.max(0, nextChats.length - 1))
            } else {
                for (const chat of char.chats) {
                    if (isPlainObj(chat)) cleanChatRuntimeFields(chat)
                }
            }
        }
    }

    // Mirror active persona fields skipped by HaejeokRisuai SQL stream exports.
    if (Array.isArray(database.personas) && database.personas.length > 0) {
        const personas = database.personas.filter(isPlainObj)
        if (personas.length > 0) {
            const idx = typeof database.selectedPersona === 'number' &&
                Number.isInteger(database.selectedPersona) &&
                personas[database.selectedPersona]
                ? database.selectedPersona
                : 0
            database.selectedPersona = idx
            const active = personas[idx]
            if (database.username == null && typeof active.name === 'string') database.username = active.name
            if (database.userIcon == null && typeof active.icon === 'string') database.userIcon = active.icon
            if (database.userNote == null && typeof active.note === 'string') database.userNote = active.note
            if (database.personaPrompt == null && typeof active.personaPrompt === 'string') {
                database.personaPrompt = active.personaPrompt
            }
        }
    }

    if (!Array.isArray(database.characters)) database.characters = []
    if (!Array.isArray(database.botPresets)) database.botPresets = []
    if (typeof database.botPresetsId !== 'number') database.botPresetsId = 0
    if (!isPlainObj(database.pluginCustomStorage)) database.pluginCustomStorage = {}

    return database
}

export class HaejeokStreamCollector {
    private readonly database: Record<string, unknown> = {}
    private readonly characters = new Map<string, PendingCharacter>()
    private readonly chatsByChar = new Map<string, PendingChat[]>()
    private readonly graphs = new Map<string, PendingGraph>()
    private readonly seenFragments = new Set<number>()
    private readonly moduleEntries: Array<{ position: number, value: unknown }> = []
    private readonly pluginEntries: Array<{ position: number, value: unknown }> = []
    private readonly presetEntries: Array<{ position: number, id: string, value: unknown }> = []
    private totalRecords = 0

    private getGraph(chatId: string): PendingGraph {
        let g = this.graphs.get(chatId)
        if (!g) {
            g = { branches: [], messages: [], links: [] }
            this.graphs.set(chatId, g)
        }
        return g
    }

    addFragment(fragment: HaejeokStreamFragment): void {
        if (this.seenFragments.has(fragment.index)) {
            throw new Error(`Duplicate streaming database fragment ${fragment.index}`)
        }
        this.seenFragments.add(fragment.index)
        for (const rec of fragment.records) {
            this.totalRecords++
            this.acceptRecord(rec)
        }
    }

    private acceptRecord(rec: Record<string, unknown>): void {
        switch (rec.type) {
            case 'meta':
                break
            case 'author-note': {
                const list = Array.isArray(this.database.globalAuthorNotes)
                    ? (this.database.globalAuthorNotes as unknown[])
                    : []
                list.push(rec.data)
                this.database.globalAuthorNotes = list
                break
            }
            case 'author-note-settings':
                this.database.globalAuthorNoteSettings = {
                    allowScriptWrite: Boolean(rec.allowScriptWrite),
                }
                break
            case 'setting': {
                const key = rec.key
                if (typeof key === 'string' && key && !STREAM_EXCLUDED_SETTING_KEYS.has(key)) {
                    this.database[key] = rec.value
                }
                break
            }
            case 'plugin-storage': {
                const key = rec.key
                if (typeof key === 'string' && key && !forbiddenKeys.has(key)) {
                    const storage = isPlainObj(this.database.pluginCustomStorage)
                        ? (this.database.pluginCustomStorage as Record<string, unknown>)
                        : {}
                    storage[key] = rec.value
                    this.database.pluginCustomStorage = storage
                }
                break
            }
            case 'module':
                this.moduleEntries.push({
                    position: typeof rec.position === 'number' ? rec.position : this.moduleEntries.length,
                    value: isPlainObj(rec.data) && typeof rec.id === 'string' && !rec.data.id
                        ? { ...rec.data, id: rec.id }
                        : rec.data,
                })
                break
            case 'plugin':
                if (isPlainObj(rec.data)) {
                    this.pluginEntries.push({
                        position: typeof rec.position === 'number' ? rec.position : this.pluginEntries.length,
                        value: {
                            ...rec.data,
                            script: typeof rec.script === 'string' ? rec.script : (rec.data.script ?? ''),
                        },
                    })
                }
                break
            case 'preset':
                this.presetEntries.push({
                    position: typeof rec.position === 'number' ? rec.position : this.presetEntries.length,
                    id: typeof rec.id === 'string' ? rec.id : '',
                    value: rec.data,
                })
                break
            case 'character': {
                const id = typeof rec.id === 'string' ? rec.id : ''
                if (!id || !isPlainObj(rec.data)) break
                this.characters.set(id, {
                    position: typeof rec.position === 'number' ? rec.position : this.characters.size,
                    value: {
                        ...rec.data,
                        chaId: id,
                        chats: [],
                    },
                })
                break
            }
            case 'chat': {
                const id = typeof rec.id === 'string' ? rec.id : ''
                const characterId = typeof rec.characterId === 'string' ? rec.characterId : ''
                if (!id || !characterId || !isPlainObj(rec.data)) break
                let list = this.chatsByChar.get(characterId)
                if (!list) {
                    list = []
                    this.chatsByChar.set(characterId, list)
                }
                list.push({
                    characterId,
                    position: typeof rec.position === 'number' ? rec.position : list.length,
                    value: {
                        ...rec.data,
                        id,
                        message: Array.isArray(rec.data.message) ? rec.data.message : [],
                    },
                })
                break
            }
            case 'branch': {
                const chatId = typeof rec.chatId === 'string' ? rec.chatId : ''
                if (!chatId || !isPlainObj(rec.data)) break
                const data = rec.data
                if (typeof data.id === 'string' && data.id) {
                    this.getGraph(chatId).branches.push(data as unknown as BranchNode)
                }
                break
            }
            case 'active-branch': {
                const chatId = typeof rec.chatId === 'string' ? rec.chatId : ''
                const branchId = typeof rec.branchId === 'string' ? rec.branchId : ''
                if (chatId && branchId) {
                    this.getGraph(chatId).activeBranchId = branchId
                }
                break
            }
            case 'message': {
                const chatId = typeof rec.chatId === 'string' ? rec.chatId : ''
                const id = typeof rec.id === 'string' ? rec.id : ''
                if (!chatId || !id || !isPlainObj(rec.data)) break
                const position = typeof rec.position === 'number' ? rec.position : 0
                const g = this.getGraph(chatId)
                g.messages.push({
                    position,
                    value: { ...rec.data, chatId: id },
                })
                g.links.push({
                    position,
                    value: {
                        messageId: id,
                        position,
                        parentMessageId: typeof rec.parentMessageId === 'string' ? rec.parentMessageId : null,
                        originBranchId: typeof rec.originBranchId === 'string' ? rec.originBranchId : undefined,
                    },
                })
                break
            }
            default:
                // Forward-compatible: ignore unknown future record types while still counting them.
                break
        }
    }

    finish(manifest: HaejeokStreamManifest | null, idFactory: () => string): Record<string, unknown> {
        if (manifest) {
            if (manifest.totalFragments !== this.seenFragments.size) {
                throw new Error(
                    `Streaming database is incomplete (${this.seenFragments.size}/${manifest.totalFragments} fragments)`,
                )
            }
            for (let i = 1; i <= manifest.totalFragments; i++) {
                if (!this.seenFragments.has(i)) {
                    throw new Error(`Streaming database fragment ${i} is missing`)
                }
            }
            if (manifest.totalRecords !== this.totalRecords) {
                throw new Error(
                    `Streaming database record count mismatch (${this.totalRecords}/${manifest.totalRecords})`,
                )
            }
        } else if (this.seenFragments.size === 0) {
            throw new Error('Streaming database contains no fragments')
        }

        const serializedGraphs: Record<string, PortableBranchGraph> = {}
        for (const [chatId, g] of this.graphs) {
            serializedGraphs[chatId] = {
                branches: g.branches,
                activeBranchId: g.activeBranchId ?? null,
                messages: [...g.messages].sort((a, b) => a.position - b.position).map(m => m.value),
                links: [...g.links].sort((a, b) => a.position - b.position).map(l => l.value),
            }
        }

        this.database.characters = [...this.characters.entries()]
            .sort((a, b) => a[1].position - b[1].position)
            .map(([chaId, entry]) => {
                const chats = (this.chatsByChar.get(chaId) ?? [])
                    .sort((a, b) => a.position - b.position)
                    .map(c => c.value)
                entry.value.chats = chats
                return entry.value
            })

        this.database.modules = [...this.moduleEntries]
            .sort((a, b) => a.position - b.position)
            .map(e => e.value)

        if (this.pluginEntries.length > 0) {
            this.database.plugins = [...this.pluginEntries]
                .sort((a, b) => a.position - b.position)
                .map(e => e.value)
        }

        const sortedPresets = [...this.presetEntries].sort((a, b) => a.position - b.position)
        this.database.botPresets = sortedPresets.map(e => e.value)
        const activePresetId = this.database.activeBotPresetId
        this.database.botPresetsId = typeof activePresetId === 'string'
            ? Math.max(0, sortedPresets.findIndex(p => p.id === activePresetId))
            : 0
        delete this.database.activeBotPresetId

        if (Object.keys(serializedGraphs).length > 0) {
            this.database.haejeokBranchGraphs = serializedGraphs
        }

        return normalizeHaejeokDatabase(this.database, idFactory)
    }
}

export interface DecodedHaejeokInlay {
    id: string
    meta: {
        name: string
        ext: string
        type: 'image' | 'video' | 'audio' | 'signature'
        width?: number
        height?: number
    }
    data: string
    rawBytes?: Uint8Array
}

function bytesToBase64(bytes: Uint8Array): string {
    const chunk = 0x8000
    let binary = ''
    for (let i = 0; i < bytes.byteLength; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    return btoa(binary)
}

/**
 * Decodes HaejeokRisuai `inlay_<uuid>.risuinlay` container payload:
 * `[u32le metadataLen][metadata JSON UTF-8][raw payload bytes]`.
 */
export function decodeHaejeokInlay(
    bytes: Uint8Array,
    id: string,
    maxBytes: number,
): DecodedHaejeokInlay {
    if (bytes.byteLength < 4) {
        throw new Error(`Invalid inlay backup payload for '${id}'`)
    }
    const metaLen = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true)
    if (metaLen === 0 || metaLen > 1024 * 1024 || 4 + metaLen > bytes.byteLength) {
        throw new Error(`Invalid inlay backup metadata length for '${id}'`)
    }
    const parsed: unknown = JSON.parse(utf8DecoderLoose.decode(bytes.subarray(4, 4 + metaLen)))
    if (!isPlainObj(parsed)) {
        throw new Error(`Invalid inlay backup metadata for '${id}'`)
    }
    const type = parsed.type
    if (type !== 'image' && type !== 'video' && type !== 'audio' && type !== 'signature') {
        throw new Error(`Unsupported inlay type '${String(type)}' for '${id}'`)
    }
    const dataType = parsed.dataType
    if (dataType !== 'blob' && dataType !== 'text') {
        throw new Error(`Invalid inlay dataType for '${id}'`)
    }
    const ext = typeof parsed.ext === 'string' && parsed.ext ? parsed.ext.toLowerCase() : 'bin'
    const name = typeof parsed.name === 'string' && parsed.name ? parsed.name : id
    const payload = bytes.subarray(4 + metaLen)

    let data: string
    let rawBytes: Uint8Array | undefined
    if (dataType === 'text') {
        data = utf8DecoderLoose.decode(payload)
    } else {
        if (payload.byteLength > maxBytes) {
            throw new Error(`Inlay '${id}' exceeds size limit`)
        }
        rawBytes = payload
        const suffix = ext === 'jpg' ? 'jpeg' : ext === 'mp3' ? 'mpeg' : ext
        const mime = typeof parsed.mime === 'string' && parsed.mime ? parsed.mime : `${type}/${suffix}`
        data = `data:${mime};base64,${bytesToBase64(payload)}`
    }
    return {
        id,
        meta: {
            name,
            ext,
            type,
            ...(typeof parsed.width === 'number' ? { width: parsed.width } : {}),
            ...(typeof parsed.height === 'number' ? { height: parsed.height } : {}),
        },
        data,
        rawBytes,
    }
}
