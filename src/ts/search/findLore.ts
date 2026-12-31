import type { loreBook } from '../storage/databaseTypes'
import { FindIndex, lineOf, type FindHit } from './findText'

export type LoreField = 'comment' | 'key' | 'secondkey' | 'content'
export type LoreSource = { label: string; books: loreBook[] }
export type LoreRef = {
    source: LoreSource
    book: loreBook
    index: number
    field: LoreField
    parents: Map<string, loreBook>
}
export const loreFindContext = Symbol('lorebook-find')
export interface LoreFindState {
    manual: Set<loreBook>
    visible: Set<loreBook> | null
    open: Set<loreBook>
    current: LoreRef | null
    dismiss: () => void
}

/** Same editable sources as the shown chat. Do not disclose private cards or
 * search unrelated characters, their chats, or disabled modules. */
export function chatLoreSources(
    char: { type?: string; license?: string; globalLore?: loreBook[] } | undefined,
    chat: { localLore?: loreBook[] } | undefined,
    pages: { name: string; data: loreBook[] }[] | undefined,
    modules: { name: string; lorebook?: loreBook[] }[],
    ko: boolean
) {
    const result: LoreSource[] = []
    const known = new Set<loreBook[]>()
    function add(label: string, books?: loreBook[]) {
        if (!Array.isArray(books) || !books.length || known.has(books)) return
        known.add(books)
        result.push({ label, books })
    }
    if (char?.license !== 'private') {
        add(ko ? '캐릭터' : 'Character', char?.globalLore)
        add(ko ? '이 채팅' : 'This chat', chat?.localLore)
    }
    for (const page of pages ?? []) {
        if (page) add((ko ? '전역 · ' : 'Global · ') + page.name, page.data)
    }
    for (const mod of modules) {
        if (mod) add((ko ? '모듈 · ' : 'Module · ') + mod.name, mod.lorebook)
    }
    return result
}

const labels = {
    comment: ['이름', 'Name'],
    key: ['키워드', 'Key'],
    secondkey: ['보조 키워드', 'Secondary key'],
    content: ['본문', 'Content']
}
export function fieldLabel(field: LoreField, ko: boolean) {
    return labels[field][ko ? 0 : 1]
}

export function lorePath({ parents, book }: LoreRef) {
    const seen = new Set<loreBook>()
    let node: loreBook | undefined = book
    while (node && !seen.has(node)) {
        seen.add(node)
        node = (node.folder && parents.get(node.folder)) || undefined
    }
    return seen
}

export function describeLore(hit: FindHit<LoreRef>, ko: boolean) {
    const { book, field, source } = hit.ref
    const path = Array.from(lorePath(hit.ref))
        .reverse()
        .map((b) => b.comment || (b.mode !== 'folder' && b.key) || (ko ? '이름 없음' : 'Unnamed'))
    const line = lineOf(hit.text, hit.start)
    return [
        source.label,
        path.join(' › '),
        fieldLabel(field, ko),
        field === 'content' && (ko ? line + '행' : 'Line ' + line),
        book.disabled && (ko ? '비활성' : 'Disabled')
    ]
        .filter(Boolean)
        .join(' · ')
}

const fields: LoreField[] = ['comment', 'key', 'secondkey', 'content']
const folderFields: LoreField[] = ['comment']

/** Build the match set and its ancestor closure once, instead of walking the
 * entire collection recursively for every folder on every keypress. */
export function findLore(sources: LoreSource[], query: string) {
    const index = new FindIndex<LoreRef>(query)
    const visible = new Set<loreBook>()
    if (index.query)
        for (const source of sources) {
            const parents = new Map<string, loreBook>()
            const books = source.books
            for (const book of books) if (book?.mode === 'folder' && book.key) parents.set(book.key, book)
            for (let i = 0; i < books.length; i++) {
                const book = books[i]
                // 'child' records are id-only activation links, not editable duplicates.
                if (!book || book.mode === 'child') continue
                let matched = false
                for (const field of book.mode === 'folder' ? folderFields : fields) {
                    const text = book[field]
                    if (text && index.add({ source, book, index: i, field, parents }, text)) matched = true
                }
                if (!matched) continue
                let node: loreBook | undefined = book
                while (node && !visible.has(node)) {
                    visible.add(node)
                    node = node.folder ? parents.get(node.folder) : undefined
                }
            }
        }
    return { index, visible }
}
