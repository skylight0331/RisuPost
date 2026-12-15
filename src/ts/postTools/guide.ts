// Only published user guides ship here. Keep development notes, local logs
// and arbitrary Markdown in the checkout out of the assistant's context.
const guides = import.meta.glob<string>([
    '../../../docs/ko/{bot-writing,deactivate-characters,long-memory,migration,mobile-handoff,phone-server,plugin-storage,remote,post-tools,web}.md',
    '../../../docs/en/{bot-writing,deactivate-characters,migration,plugin-storage,remote,post-tools,web}.md',
], { query: '?raw', import: 'default' })

import { languageEnglish } from '../../lang/en'
import { languageKorean } from '../../lang/ko'

type Passage = { title: string, section: string, text: string, en: boolean, key?: string, names?: string[] }
type IndexedPassage = Passage & { heading: string, body: string }

function helpPassages(): Passage[] {
    const english = languageEnglish as Record<string, unknown>
    const korean = languageKorean as Record<string, unknown>
    return Object.entries(languageEnglish.help).flatMap(([key, value]) => {
        const translated = languageKorean.help[key]
        const label = typeof english[key] === 'string' ? english[key] as string : key
        const section = typeof korean[key] === 'string' ? korean[key] as string : label
        const rows: Passage[] = [{ key, title: 'Settings help', section: label, en: true, text: value }]
        if (typeof translated === 'string') rows.push({ key, title: '설정 도움말', section, en: false, text: translated })
        return rows
    })
}

// Read only the built-in descriptions, using inert placeholders. Never call a
// macro, parse its example in a chat or enumerate user scripts and plugin code.
async function syntaxPassages(): Promise<Passage[]> {
    const { defaultCBSRegisterArg, registerCBS } = await import('../cbs')
    const rows = new Map<string, Passage>()
    registerCBS({
        ...defaultCBSRegisterArg,
        registerFunction({ name, description, alias, deprecated, internalOnly }) {
            if (internalOnly || !description) return
            const names = [...new Set([name, ...alias].map(n => n.toLowerCase()))]
            const note = deprecated ? 'Deprecated. ' + deprecated.message + ' ' : ''
            const others = names.length > 1 ? '\nAliases: ' + names.slice(1).join(', ') : ''
            rows.set(name, { title: 'CBS', section: name, names, en: true, text: note + description + others })
        },
    })
    return [...rows.values()]
}

function indexPassages(rows: Passage[]): IndexedPassage[] {
    return rows.map(row => ({
        ...row, heading: (row.names?.join(' ') ?? (row.key ? row.key + ' ' + row.section : row.title + ' ' + row.section)).toLowerCase(),
        body: row.text.toLowerCase(),
    }))
}
const topics: Passage[] = [
    { title: 'RisuPost', section: 'PostMemory', en: true, text: 'Use the chat tools → PostMemory to choose a memory mode, manage cards, pin important facts, mute a turn or check what was recalled. Open any message menu to start from that turn. Memory cards need a PostMemory preset. AI extraction is optional and uses the auxiliary model. Balanced is a good start.' },
    { title: 'RisuPost', section: 'Illustrations · 삽화', en: true, text: 'Chat menu or message menu → Illustrate. Configure an image provider in settings. Enter a prompt or ask the auxiliary model to describe the scene, review, then generate. Chat illustrations are stored separately from dialogue.' },
    { title: 'RisuPost', section: 'Assistant · AI 도우미', en: true, text: 'Open the assistant from Home or the chat menu. Turn on only the data needed under context. You can search settings, explain the app, draft a reply, plan changes, create a character or persona, add lore, bookmarks and memories. Review changes and apply selected proposals. Undo is available in this panel until you leave. No access to credentials, script execution or file deletion.' },
    { title: 'RisuPost', section: '긴 대화 · 성능 · Performance', en: false, text: '긴 채팅에서 화면이 느릴 때 처음 표시할 메시지 수와 추가 로딩 개수를 줄이고 스트리밍 표시 최적화를 사용하세요. 성능은 메모리 모드, 채팅 렌더링, 플러그인, 모듈의 스크립트와 에셋에도 영향을 받습니다. 대화 기록을 지울 필요는 없습니다.' },
]
let loaded: Promise<IndexedPassage[]> | undefined
async function passages() {
    loaded ??= Promise.all([syntaxPassages().catch(() => []), ...Object.entries(guides).map(async ([path, read]) => {
        const md = await read()
        const title = md.match(/^#\s+(.+)$/m)?.[1] ?? path.split('/').at(-1)
        return md.replace(/^\s*\x60\x60\x60.*?^\s*\x60\x60\x60/gms, '').split(/^#{2,}\s+/m).flatMap(part => {
            const [heading, ...lines] = part.split('\n')
            const text = lines.join('\n').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim()
            if (!text) return []
            return [{ title, section: heading.replace(/^#\s*/, '').trim(), text, en: path.includes('/en/') }]
        })
    })]).then(rows => indexPassages([...topics, ...rows.flat(), ...helpPassages()]))
        .catch(() => { loaded = undefined; return indexPassages([...topics, ...helpPassages()]) })
    return loaded
}

export function queryTerms(input: string) {
    const short = new Map([['폰','휴대폰'], ['렉','성능'], ['랙','성능'], ['봇','캐릭터'], ['짤','삽화'], ['그림','삽화'], ['pc','기기'], ['버벅임','성능'], ['느려요','성능'], ['렉걸려','성능'], ['매크로','cbs'], ['함수','cbs'], ['정규식','regex']])
    const parts = input.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}._-]{1,48}/gu) ?? []
    const terms = parts.flatMap(word => {
        const trimmed = word.replace(/(으로|에서|하는|까지|이랑|하고|하고싶어|입니다|해주세요|해줘|인가요|하는법|[을를은는이가에와과도])$/u, '')
        const term = trimmed.length === 1 && !short.has(trimmed) ? word : trimmed
        const alias = short.get(term)
        if (alias) return term.length > 1 ? [term, alias] : [alias]
        return term.length > 1 && !['the','and','for','what','how','can','you','this','어떻게','방법','알려줘'].includes(term) ? [term] : []
    })
    return [...new Set(terms)].slice(0, 8)
}

export async function findGuides(input: string, ko: boolean, limit = 3) {
    const needle = input.normalize('NFKC').toLowerCase().trim()
    const terms = queryTerms(needle)
    const macros = new Set([...needle.matchAll(/\{\{\s*([^:\s{}]+|:[^:\s{}]+)/gu)].map(m => m[1]))
    if (!terms.length && !macros.size) return []
    const seen = new Set<string>()
    const ranked = (await passages()).map(p => {
        const { heading, body } = p
        let score = 0
        let start = Infinity
        for (const term of terms) {
            if (heading.includes(term)) score += 4
            if (!p.key && !p.names && p.section.toLowerCase().startsWith(term + ' ')) score += 4
            const at = body.indexOf(term)
            if (at !== -1) { score += 2; start = Math.min(start, at) }
        }
        if (p.names) {
            // Prefer the literal function or alias for queries such as {{getvar::score}}.
            if (p.names.some(name => macros.has(name) || needle === name)) score += 18
            else if (p.names.some(name => terms.includes(name) || terms.includes(name.replace(/^[:#]/, '')))) score += 8
        }
        if (score && p.en !== ko) score += 2
        if (p.key && (p.key.toLowerCase() === needle || p.section.toLowerCase() === needle)) score += 6
        const offset = start < Infinity ? Math.max(0, start - 120) : 0
        return { score, offset, p }
    }).filter(row => row.score).sort((a, b) => b.score - a.score)
    const out: { from:string, text:string }[] = []
    for (const {p,offset} of ranked) {
        if (out.length >= limit) break
        if (p.key && seen.has(p.key)) continue
        if (p.key) seen.add(p.key)
        out.push({ from: p.title + (p.title === p.section ? '' : ' · ' + p.section),
            text: (offset ? '…' : '') + p.text.slice(offset, offset + 520) + (p.text.length > offset + 520 ? '…' : '') })
    }
    return out
}
