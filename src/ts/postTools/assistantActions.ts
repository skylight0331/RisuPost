import { maskedSources } from '../process/memory/memoryStory'
import { v4 } from 'uuid'
import type { RisuModule } from '../process/modules'
import type { Database, character, Chat, loreBook, Message } from '../storage/databaseTypes'
import { locateSources, normalizeCard, type MemoryCard, sourceOf, sourcesCurrent } from '../process/memory/memoryBook'
import { setChatMemoryPreset } from '../process/memory/memoryPresets'

type Value = string | boolean | number
type Range = { min: number, max: number, step?: number }
type Rule = [string, string, Range | string[] | 'boolean']
const sendKeys = ['enter', 'ctrl-enter', 'shift-enter', 'button']

// This is deliberately a list of typed operations, never a JSON path or a
// patch supplied by the model. Provider URLs, keys and script fields cannot
// be read or written with these operations.
const options = {
    zoomsize: ['화면 크기 (%)', 'UI size (%)', { min: 70, max: 180 }],
    lineHeight: ['줄 간격', 'Line height', { min: .75, max: 3, step: .05 }],
    iconsize: ['아이콘 크기 (%)', 'Icon size (%)', { min: 50, max: 200 }],
    textAreaSize: ['입력창 크기', 'Composer size', { min: -5, max: 5 }],
    textAreaTextSize: ['입력 글자 크기', 'Composer font scale', { min: 0, max: 3 }],
    nodeOnlyStandardChatWidth: ['채팅 너비', 'Chat width', ['standard', 'wide', 'full']],
    sendKeyPC: ['PC 전송 키', 'Desktop send key', sendKeys],
    sendKeyMobile: ['모바일 전송 키', 'Mobile send key', sendKeys],
    streamingDisplayOptimizationMode: ['스트리밍 표시 최적화', 'Streaming display', ['off', 'balanced', 'strong']],
    chatLoadInitialPages: ['처음 보여 줄 메시지', 'Initial message count', { min: 1, max: 200 }],
    chatLoadAdditionalPages: ['추가로 읽을 메시지', 'Messages per load', { min: 1, max: 200 }],
    keepScrollPosition: ['읽는 위치 유지', 'Keep scroll position', 'boolean'],
    enableBookmark: ['북마크 사용', 'Enable bookmarks', 'boolean'],
    showInputActionBar: ['입력 도구 모음', 'Composer toolbar', 'boolean'],
    hideMessagePageCount: ['페이지 표시 숨김', 'Hide message page count', 'boolean'],
    autoScrollToNewMessage: ['새 메시지로 이동', 'Scroll to new messages', 'boolean'],
    clickToEdit: ['클릭해서 편집', 'Click to edit', 'boolean'],
    fixedChatTextarea: ['고정 입력창', 'Fixed composer', 'boolean'],
    confirmReroll: ['재생성 전 확인', 'Confirm reroll', 'boolean'],
    enableBlockPartialEdit: ['블록 부분 편집', 'Block editing', 'boolean'],
    enableDragPartialEdit: ['드래그로 부분 편집', 'Drag to edit', 'boolean'],
    longPressToPopupEditor: ['길게 눌러 편집', 'Long press editor', 'boolean'],
    alwaysScrollToNewMessage: ['항상 새 메시지로 이동', 'Always scroll to new messages', 'boolean'],
    nodeOnlyScrollButtonType: ['스크롤 버튼', 'Scroll buttons', ['four', 'two', 'off']],
    newMessageButtonStyle: ['새 메시지 버튼 위치', 'New message button', ['bottom-center','bottom-right','bottom-left','floating-circle','right-center','top-bar']],
    createFolderOnBranch: ['분기할 때 폴더 만들기', 'Create folder on branch', 'boolean'],
    roundIcons: ['둥근 아이콘', 'Round icons', 'boolean'],
    animationSpeed: ['애니메이션 속도', 'Animation speed', { min: 0, max: 1, step: .05 }],
    settingsCloseButtonSize: ['설정 닫기 버튼 크기', 'Settings close button size', { min: 16, max: 48 }],
    showMemoryLimit: ['메모리 경계 표시', 'Show memory limit', 'boolean'],
    showSavingIcon: ['저장 표시', 'Show save icon', 'boolean'],
    showRequestStatus: ['요청 상태 표시', 'Show request status', 'boolean'],
    showTranslationLoading: ['번역 중 표시', 'Show translation progress', 'boolean'],
    useAdditionalAssetsPreview: ['추가 에셋 미리보기', 'Additional asset previews', 'boolean'],
    showModelInSidebar: ['사이드바에 모델 표시', 'Sidebar model', 'boolean'],
    showPresetInSidebar: ['사이드바에 프리셋 표시', 'Sidebar preset', 'boolean'],
    showPersonaInSidebar: ['사이드바에 페르소나 표시', 'Sidebar persona', 'boolean'],
    nodeOnlyHideRecentChats: ['최근 채팅 숨기기', 'Hide recent chats', 'boolean'],
    nodeOnlyHideArchivedCharacters: ['비활성 캐릭터 숨기기', 'Hide archived characters', 'boolean'],
    disableMobileDragDrop: ['모바일 드래그 해제', 'Disable drag on mobile', 'boolean'],
    playMessage: ['응답 완료 알림음', 'Reply sound', 'boolean'],
    messageSoundVolume: ['응답 완료 음량', 'Reply volume', { min: 0, max: 100 }],
    translateSoundVolume: ['번역 완료 음량', 'Translation volume', { min: 0, max: 100 }],
    hideAllImages: ['이미지 숨김', 'Hide images', 'boolean'],
    nodeOnlyRestoreLastChat: ['마지막 채팅 열기', 'Restore last chat', 'boolean'],
    useStreaming: ['스트리밍', 'Streaming', 'boolean'],
    temperature: ['생성 온도 (100 = 1.0)', 'Temperature (100 = 1.0)', { min: 0, max: 200 }],
    maxResponse: ['최대 응답 토큰', 'Max response tokens', { min: 16, max: 32768 }],
    maxContext: ['최대 문맥 토큰', 'Max context tokens', { min: 1024, max: 2000000 }],
    loreBookDepth: ['로어북 검색 깊이', 'Lore scan depth', { min: 1, max: 100 }],
    loreBookToken: ['로어북 토큰 한도', 'Lore token budget', { min: 0, max: 32768 }],
} satisfies Partial<Record<keyof Database, Rule>>
const characterFields = {
    name: ['캐릭터 이름', 'Name'], desc: ['캐릭터 설명', 'Description'],
    firstMessage: ['첫 인사', 'Greeting'], personality: ['성격', 'Personality'],
    scenario: ['시나리오', 'Scenario'], exampleMessage: ['대화 예시', 'Example dialogue'],
    systemPrompt: ['캐릭터 시스템 프롬프트', 'Character system prompt'],
    postHistoryInstructions: ['작가 지시', 'Post-history instructions'],
    creatorNotes: ['제작자 노트', 'Creator notes'],
} satisfies Partial<Record<keyof character, string[]>>
const chatFields = { name: ['채팅 이름', 'Chat name'], note: ['작가의 노트', 'Author’s note'] }

export type AssistantScope = { db: Database, char?: character, chat?: Chat, ko: boolean }
export type Access = { character: boolean, history: boolean, library: boolean, settings: boolean }
export const noAccess: Access = { character: false, history: false, library: false, settings: false }
export interface AssistantChange {
    key: string
    label: string
    before: string
    after: string
    current: (undo: boolean) => boolean
    write: (undo: boolean) => void
    addedCharacter?: character
    memory?: { card: MemoryCard, turns: number[] }
}

// Captured at request time, including the identity of every editable target.
// No whole-character or whole-chat copies even when a bot contains large files.
export function assistantSnapshot(scope: AssistantScope, allow: Access) {
    const { db, char, chat } = scope
    function values<T extends object, K extends keyof T>(item: T, fields: K[]) {
        return Object.fromEntries(fields.map(key => [key, item[key]])) as Pick<T, K>
    }
    const settings = values(db, Object.keys(options) as (keyof typeof options)[])
    const profile = char && values(char, Object.keys(characterFields) as (keyof typeof characterFields)[])
    const room = chat && values(chat, ['name', 'note', 'memoryPresetId', 'supaMemory'])
    return {
        ...scope, allow: { ...allow }, settings, profile, room,
        seen: new Map<string, Set<string>>(),
        turns: new Map<number, { row: Message, text: string, hash: string, id: string }>(),
        lore: new Map<string, { row: loreBook, text: string, name: string, keys: string }>(),
        greetings: char?.alternateGreetings?.slice() ?? [],
        observe(key: string, value: unknown) {
            if (typeof value !== 'string') return
            if (!this.seen.has(key)) this.seen.set(key, new Set<string>())
            this.seen.get(key).add(value)
        },
        rememberTurn(index: number, shown = chat.message[index]?.data) {
            const row = chat.message[index]
            if (!row || typeof shown !== 'string') return
            this.observe('message.' + (index + 1), shown)
            if (!this.turns.has(index + 1)) this.turns.set(index + 1, { row, text: row.data, hash: sourceOf(row).hash, id: row.chatId })
        },
        rememberLore(index: number, shown: string, tool: 'lore' | 'localLore' = 'lore') {
            const row = (tool === 'localLore' ? chat.localLore : char.globalLore)?.[index]
            if (!row) return
            const key = tool + '.' + (index + 1)
            this.observe(key, shown)
            if (!this.lore.has(key)) this.lore.set(key, { row, text: row.content, name: row.comment, keys: row.key })
        }
    }
}
export type AssistantSnapshot = ReturnType<typeof assistantSnapshot>
const own = (obj: object, key: string) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key)

const settingRules = [
    ...Object.entries(options).flatMap(([name, [, , type]]) => typeof type === 'string' ? [] :
        name + '=' + (Array.isArray(type) ? type.join('|') : type.min + '..' + type.max + ('step' in type ? '/' + type.step : ''))),
    'boolean fields ' + Object.entries(options).filter(([, [, , type]]) => type === 'boolean').map(([name]) => name).join(' '),
].join(', ')

export function assistantSchema(s: AssistantSnapshot) {
    const tools = ['guide', 'findSetting']
    const changes = ['newCharacter {name,desc,firstMessage,personality?,scenario?}', 'newPersona {name,value}', 'newModule {name,description?,entries:[{name,keywords:string[],value}]} (inactive, lore only)']
    const rules = settingRules
    changes.push('setting {field,value} ' + rules + ' (temperature 100=1.0)')
    if (s.allow.library) tools.push('library', 'load')
    if (s.char && s.chat) {
        changes.push('addLore or addLocalLore {name,keywords:string[],value}', 'addGreeting {value}', 'addMemory {name,value,keywords:string[],turns?:number[]}')
        if (s.allow.character) {
            tools.push('character', 'lore', 'greetings')
            changes.push('character {field,value} ' + Object.keys(characterFields).join('|'), 'lore or greeting {index,value} (edit a read entry)')
        }
        if (s.allow.history) {
            tools.push('messages', 'memories', 'chat', 'localLore')
            changes.push('chat {field:name|note,value}', 'message or localLore {index,value} (edit a read entry)', 'bookmark {index} (read turn)')
        }
        if (s.allow.settings) changes.push('memoryPreset {value:"off"|"default"|preset id}')
    }
    if (s.allow.settings) tools.push('settings')
    return { tools, changes }
}

function validValue(value: unknown, rule: Rule[2]): value is Value {
    if (rule === 'boolean') return typeof value === 'boolean'
    if (Array.isArray(rule)) return typeof value === 'string' && rule.includes(value)
    return typeof value === 'number' && Number.isFinite(value) && value >= rule.min && value <= rule.max &&
        Math.abs(value / (rule.step ?? 1) - Math.round(value / (rule.step ?? 1))) < .00001
}

export function safeProse(value: unknown, max = 12000): value is string {
    if (typeof value !== 'string' || !value.trim() || value.length > max) return false
    const plain = value.replace(/\{\{(?:char|user)\}\}/gi, '')
    // Never turn an agent reply into a script, network image or active CBS.
    return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]|\{\{|\}\}|<\s*[!/?a-z]|!\[|(?:javascript|data):|^\s*@@/im.test(plain)
}

function fieldChange<T extends object, K extends keyof T>(key: string, label: string, obj: T, target: K,
    before: T[K], after: T[K], valid = () => true): AssistantChange | null {
    if (before === after) return null
    return { key, label, before: String(before ?? ''), after: String(after),
        current: undo => valid() && obj[target] === (undo ? after : before),
        write: undo => {
            if (undo && before === undefined) delete obj[target]
            else obj[target] = undo ? before : after
        } }
}

function appendChange<T>(key: string, label: string, after: string, list: () => T[], item: T,
    identify: (item: T) => boolean, valid = () => true): AssistantChange {
    const stamp = JSON.stringify(item)
    return {
        key, label, before: '', after,
        current(undo) {
            if (!valid()) return false
            const matches = list().filter(identify)
            return undo ? matches.length === 1 && JSON.stringify(matches[0]) === stamp : !matches.length
        },
        write(undo) {
            if (undo) list().splice(list().findIndex(identify), 1)
            else list().push(item)
        }
    }
}

type Proposal = Record<string, unknown>
/** A short match is valid only when it appeared verbatim in a delivered
 * excerpt AND only once in the original. String slices avoid $ substitution.
 * Unseen text stays byte-for-byte intact, including line breaks. */
function revise(s: AssistantSnapshot, key: string, before: string | undefined, p: Proposal, max = 12000): string | null {
    const seen = s.seen.get(key)
    const text = before ?? ''
    if (!seen || !safeProse(p.value, max)) return null
    if (p.find === undefined) return seen.has(text) ? p.value : null
    const find = p.find
    if (typeof find !== 'string' || !find.trim() || ![...seen].some(part => part.includes(find))) return null
    const start = text.indexOf(find)
    if (start < 0 || start !== text.lastIndexOf(find)) return null
    const result = text.slice(0, start) + p.value + text.slice(start + find.length)
    return safeProse(result, Math.max(text.length, max)) ? result : null
}

function loreEntry(row: Proposal): loreBook | null {
    const { name, value, keywords } = row
    if (!safeProse(name, 100) || !safeProse(value) || !Array.isArray(keywords) || !keywords.length ||
        keywords.length > 16 || !keywords.every(k => safeProse(k, 64))) return null
    return { id: v4(), comment: name, content: value, key: keywords.join(', '), secondkey: '', mode: 'normal',
        insertorder: 100, alwaysActive: false, selective: false }
}

function proposal(s: AssistantSnapshot, p: Proposal, blank?: () => character): AssistantChange | null {
    const { db, char, chat, ko, allow } = s
    const { action, field, value, name, index } = p
    const t = (k: string, e: string) => ko ? k : e
    if (action === 'setting' && typeof field === 'string' && own(options, field)) {
        const key = field as keyof typeof options
        const [k, e, type] = options[key]
        if (!validValue(value, type)) return null
        return fieldChange('setting.' + key, t(k, e), db, key, s.settings[key], value as Database[typeof key])
    }
    if (action === 'newModule' && safeProse(name, 120) && Array.isArray(p.entries) &&
        p.entries.length && p.entries.length <= 16 && (p.description == null || safeProse(p.description, 1800))) {
        const entries: loreBook[] = []
        for (const row of p.entries) {
            const next = row && typeof row === 'object' ? loreEntry(row) : null
            if (!next || entries.some(item => item.comment === next.comment)) return null
            entries.push(next)
        }
        const module: RisuModule = { id: v4(), name, description: String(p.description ?? ''), lorebook: entries }
        const change = appendChange('module.' + name, t('새 모듈 · 꺼짐', 'New module · disabled'),
            [name, module.description, ...entries.map(e => e.comment + ' · ' + e.key + '\n' + e.content)].filter(Boolean).join('\n\n'),
            () => db.modules, module, item => item.id === module.id || item.name === name)
        const check = change.current
        change.current = undo => check(undo) && (!undo || (!db.enabledModules?.includes(module.id) &&
            !db.characters.some(c => c.modules?.includes(module.id) || c.chats.some(r => r.modules?.includes(module.id)))))
        return change
    }
    if (action === 'newPersona' && safeProse(name, 120) && safeProse(value, 8000)) {
        const item = { id: v4(), name, personaPrompt: value, icon: '' }
        return appendChange('persona.' + name, t('새 페르소나', 'New persona'), name + '\n' + value,
            () => db.personas, item, other => other.id === item.id || other.name === name)
    }
    if (action === 'newCharacter' && blank && safeProse(name, 120) && safeProse(p.desc) && safeProse(p.firstMessage)) {
        if ((p.personality && !safeProse(p.personality)) || (p.scenario && !safeProse(p.scenario))) return null
        const bot = blank()
        Object.assign(bot, { name, desc: p.desc, firstMessage: p.firstMessage, personality: p.personality || '', scenario: p.scenario || '' })
        const change = appendChange('new.' + name, t('새 캐릭터', 'New character'),
            [name, bot.desc, bot.personality, bot.scenario, bot.firstMessage].filter(Boolean).join('\n\n'),
            () => db.characters, bot, other => other.chaId === bot.chaId || other.name === name)
        const write = change.write
        change.addedCharacter = bot
        change.write = undo => {
            write(undo)
            if (undo) db.characterOrder = db.characterOrder.filter(id => id !== bot.chaId)
            else db.characterOrder.push(bot.chaId)
        }
        return change
    }
    if (!char || !chat || chat._placeholder) return null
    if (action === 'character' && allow.character && typeof field === 'string' && own(characterFields, field)) {
        const key = field as keyof typeof characterFields
        const id = 'character.' + key
        const next = revise(s, id, s.profile[key], p, key === 'name' ? 120 : 12000)
        if (!next) return null
        return fieldChange(id, characterFields[key][ko ? 0 : 1], char, key, s.profile[key], next)
    }
    if (action === 'chat' && allow.history && typeof field === 'string' && own(chatFields, field)) {
        const key = field as keyof typeof chatFields
        const id = 'chat.' + key
        const next = revise(s, id, s.room[key], p, key === 'name' ? 120 : 8000)
        if (!next) return null
        return fieldChange(id, chatFields[key][ko ? 0 : 1], chat, key, s.room[key], next)
    }
    if (action === 'addGreeting' && Array.isArray(char.alternateGreetings) && safeProse(value)) {
        const greetings = char.alternateGreetings
        const change = appendChange('addGreeting', t('추가 인사말', 'New greeting'), value,
            () => greetings, value, text => text === value, () => greetings === char.alternateGreetings)
        const check = change.current
        change.current = undo => check(undo) && (!undo || (greetings.at(-1) === value &&
            char.firstMsgIndex !== greetings.length - 1 && !char.chats.some(c => c.fmIndex === greetings.length - 1)))
        return change
    }
    if (action === 'greeting' && allow.character && typeof index === 'number' &&
        Number.isInteger(index) && index >= 1 && index <= s.greetings.length) {
        const key = 'greeting.' + index
        const list = char.alternateGreetings
        const before = s.greetings[index - 1]
        const next = revise(s, key, before, p)
        if (!next || !list) return null
        return fieldChange(key, t('추가 인사말 ', 'Greeting ') + '#' + index, list, index - 1,
            before, next, () => char.alternateGreetings === list)
    }
    if (action === 'memoryPreset' && allow.settings && typeof value === 'string') {
        const preset = db.memoryPresets?.find(row => row.id === value)
        if ((!preset && value !== 'default' && value !== 'off') || value === s.room.memoryPresetId) return null
        const before = s.room.memoryPresetId
        const old = s.room.supaMemory
        let next: boolean
        return {
            key: 'preset', label: t('채팅 기억 프리셋', 'Chat memory preset'),
            before: db.memoryPresets?.find(row => row.id === before)?.name ?? before ?? t('상속', 'Inherit'),
            after: preset?.name ?? value,
            current: undo => chat.memoryPresetId === (undo ? value : before) && chat.supaMemory === (undo ? next : old) &&
                (!preset || db.memoryPresets.includes(preset)),
            write: undo => {
                if (undo) { chat.memoryPresetId = before; chat.supaMemory = old }
                else { setChatMemoryPreset(db, char, chat, value); next = chat.supaMemory }
            }
        }
    }
    if (((action === 'lore' && allow.character) || (action === 'localLore' && allow.history)) && typeof index === 'number') {
        const key = action + '.' + index
        const target = s.lore.get(key)
        if (!target || target.row.mode === 'folder') return null
        const next = revise(s, key, target.text, p)
        if (!next) return null
        const local = action === 'localLore'
        return fieldChange(key, (local ? t('채팅 로어 · ', 'Chat lore · ') : t('캐릭터 로어 · ', 'Character lore · ')) + target.name,
            target.row, 'content', target.text, next, () => (local ? chat.localLore : char.globalLore)?.[index - 1] === target.row &&
                target.name === target.row.comment && target.keys === target.row.key && target.row.mode !== 'folder')
    }
    if ((action === 'message' || action === 'bookmark') && allow.history && typeof index === 'number') {
        const target = s.turns.get(index)
        if (!target?.id) return null
        const { row, text, id } = target
        const valid = () => chat.message[index - 1] === row && row.chatId === id && !row.disabled && !row.isComment &&
            !maskedSources(chat.postMemory).has(id) && !chat.message.some((m, i) => i >= index && m.disabled === 'allBefore')
        if (action === 'bookmark') {
            return {
                key: 'bookmark.' + index, label: t('북마크 추가', 'Add bookmark'), before: '', after: '#' + index + ' ' + text.slice(0, 160),
                // Editing the bookmarked row in the same selection changes its text.
                // The bookmark is attached to the id, and undo only removes that unnamed mark.
                current: undo => valid() && (undo || row.data === text) && !!chat.bookmarks?.includes(id) === undo && !chat.bookmarkNames?.[id],
                write: undo => { chat.bookmarks = undo ? chat.bookmarks.filter(i => i !== id) : [...(chat.bookmarks ?? []), id] }
            }
        }
        const next = revise(s, 'message.' + index, text, p)
        if (!next || !safeProse(text, text.length)) return null
        const swipe = row.swipeId
        const active = row.swipes?.length ? row.swipes[swipe] : undefined
        if (row.swipes?.length && active !== text) return null
        const change = fieldChange('message.' + index, t('메시지 ', 'Message ') + '#' + index, row, 'data', text, next, valid)
        if (!change) return null
        const current = change.current
        change.current = undo => current(undo) && row.swipeId === swipe &&
            (active === undefined ? !row.swipes?.length : row.swipes?.[swipe] === (undo ? next : text))
        change.write = undo => {
            row.data = undo ? text : next
            if (active !== undefined) row.swipes[swipe] = row.data
        }
        return change
    }
    if ((action === 'addLore' || action === 'addLocalLore' || action === 'addMemory') && safeProse(name, 100) && safeProse(value) &&
        Array.isArray(p.keywords) && p.keywords.length <= 16 && p.keywords.every(k => safeProse(k, 64))) {
        const key = p.keywords.join(', ')
        const description = [name, key, value].filter(Boolean).join('\n')
        if (action === 'addLore' || action === 'addLocalLore') {
            const entry = loreEntry(p)
            const local = action === 'addLocalLore'
            const list = () => local ? chat.localLore : char.globalLore
            if (!entry || !Array.isArray(list())) return null
            return appendChange(action + '.' + name, local ? t('채팅 로어 추가', 'New chat lore') : t('캐릭터 로어 추가', 'New character lore'),
                description, list, entry, row => row.id === entry.id || row.comment === name)
        }
        if (action === 'addMemory') {
            if (p.turns != null && (!Array.isArray(p.turns) || p.turns.length > 12)) return null
            const turns = Array.isArray(p.turns) ? p.turns : []
            if (turns.some(i => !allow.history || !s.turns.get(i)?.id)) return null
            const sources = turns.map(i => ({ id: s.turns.get(i).id, hash: s.turns.get(i).hash }))
            const card = normalizeCard({ id: v4(), title: name, text: value, kind: 'fact',
                state: 'related', keywords: p.keywords, sources, updated: Date.now() })
            if (!card) return null
            const items = (): MemoryCard[] => chat.postMemory?.cards ?? []
            const c = appendChange('addMemory.' + name, t('기억 추가', 'New memory'),
                [description, turns.map(i => '#' + i).join(', ')].filter(Boolean).join('\n'), items, card,
                r => r.id === card.id || r.title === name)
            c.memory = { card, turns: [...turns] }
            const check = c.current
            c.current = undo => check(undo) && (undo || turns.every(i => {
                const turn = s.turns.get(i)
                return chat.message[i - 1] === turn.row && turn.text === turn.row.data &&
                    turn.id === turn.row.chatId && !turn.row.disabled && !maskedSources(chat.postMemory).has(turn.id)
            }))
            c.write = undo => {
                const cards = undo ? items().filter(m => m.id !== card.id) : [...items(), card]
                chat.postMemory = { ...chat.postMemory, cards }
            }
            return c
        }
    }
    return null
}

// Verify all cited messages in one history pass. An intervening cutoff,
// duplicated id or speaker edit invalidates evidence, even with identical text.
function currentSources(s: AssistantSnapshot, changes: AssistantChange[]) {
    const cards = changes.flatMap(c => c.memory?.turns.length ? [c.memory.card] : [])
    if (!cards.length) return changes
    const found = locateSources(s.chat.message, cards, [...maskedSources(s.chat.postMemory)])
    return changes.filter(c => !c.memory || sourcesCurrent(c.memory.card, found))
}

export function conflictingSource(selected: AssistantChange[]) {
    const keys = new Set(selected.map(c => c.key))
    for (const c of selected) {
        const turn = c.memory?.turns.find(i => keys.has('message.' + i))
        if (turn) return turn
    }
}

export function prepareChanges(s: AssistantSnapshot, raw: unknown, blank?: () => character) {
    const changes: AssistantChange[] = []
    if (!Array.isArray(raw)) return { changes, skipped: raw == null ? 0 : 1 }
    for (const item of raw.slice(0, 16)) {
        if (!item || typeof item !== 'object') continue
        const op = proposal(s, item, blank)
        if (op && !changes.some(c => c.key === op.key) && op.current(false)) changes.push(op)
    }
    const valid = currentSources(s, changes)
    return { changes: valid, skipped: raw.length - valid.length }
}

/** All comparisons precede any write. A stale batched plan is never partly
 * applied, and undo will never clobber a later hand edit or a new reply. */
export function commitChanges(s: AssistantSnapshot, selected: AssistantChange[], undo = false): boolean {
    if (!selected.length || s.chat?.isStreaming || s.chat?._placeholder ||
        (s.char && (!s.db.characters.includes(s.char) || s.char.chats[s.char.chatPage] !== s.chat)) ||
        !selected.every(c => c.current(undo))) return false
    if (!undo && (conflictingSource(selected) || currentSources(s, selected).length !== selected.length)) return false
    const context = selected.find(c => c.key === 'setting.maxContext')
    const reply = selected.find(c => c.key === 'setting.maxResponse')
    const target = undo ? 'before' : 'after'
    if ((context || reply) && Number(context?.[target] ?? s.db.maxContext) <= Number(reply?.[target] ?? s.db.maxResponse)) return false
    const done: AssistantChange[] = []
    try {
        for (const op of (undo ? [...selected].reverse() : selected)) { op.write(undo); done.push(op) }
        return true
    } catch {
        for (const op of done.reverse()) op.write(!undo)
        return false
    }
}
