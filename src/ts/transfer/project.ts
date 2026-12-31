import { createBotPresetTemplate, defaultSdDataFunc } from '../storage/databaseDefaults'
import type { PromptItem } from '../process/prompt'
import { normalizePromptTemplate } from '../storage/promptTemplateNormalize'
import { array, isObject, str, type Raw, type Extra } from './catalog'
import type { character, Chat, loreBook, Message, themePreset } from '../storage/databaseTypes'

const num = (v: any, defaultValue?: number) => (Number.isFinite(v) ? v : defaultValue)
const strings = (a: unknown) =>
    array(a)
        .filter((t) => typeof t === 'string')
        .map(prose)
const allowed =
    /^(?:user|char|bot|name|date|time|slot|persona|newline|blank|br|none|emotion|random|roll|img|image|audio|video|asset|inlay|inlayed|inlayeddata)(?:::[^{}<>]*)?$/i

/** Keep prose and passive substitutions. Do not execute source macros, network
 * embeds, triggers or custom CSS in an existing destination session. */
export function prose(value: unknown) {
    let s = str(value)
    if (!s) return ''
    if (s.includes('<')) {
        s = s
            .replace(/<(script|style|iframe|object|svg|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
            .replace(/<(?:img|embed|audio|video|source|link|meta|base|input|button|form|a)\b[^>]*>/gi, '')
            .replace(/<([a-z][\w-]*)\s[^>]*>/gi, '<$1>')
    }
    if (s.includes('![')) {
        s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '[$1]')
    }
    if (s.includes('{{')) {
        s = s
            .replace(/\{\{([^{}]*)\}\}/g, (token, key: string) => (allowed.test(key) ? token : '｛｛' + key + '｝｝'))
            .replace(/\{\{(?![^{}]*\}\})/g, '｛｛')
    }
    return s
}
function lore(v: unknown): loreBook[] {
    return array(v)
        .filter(isObject)
        .map((item) => ({
            key: prose(item.key),
            secondkey: prose(item.secondkey),
            insertorder: num(item.insertorder, 100),
            content: prose(item.content),
            comment: prose(item.comment),
            mode: ['multiple', 'constant', 'normal', 'child', 'folder'].includes(item.mode) ? item.mode : 'normal',
            alwaysActive: item.alwaysActive === true,
            selective: item.selective === true,
            disabled: item.disabled === true || item.useRegex === true,
            useRegex: false,
            activationPercent: num(item.activationPercent),
            bookVersion: num(item.bookVersion),
            id: str(item.id) || undefined,
            folder: str(item.folder) || undefined,
            extentions: { risu_case_sensitive: item.extentions?.risu_case_sensitive === true }
        }))
}
function tuples(input: any, width: number) {
    return array(input)
        .filter((t) => Array.isArray(t) && typeof t[0] === 'string' && typeof t[1] === 'string')
        .map((t) => Array.from({ length: width }, (_, i) => str(t[i])))
}
export function projectCard(raw: Raw, id: string): character {
    return {
        type: 'character',
        name: prose(raw.name),
        chaId: id,
        desc: prose(raw.desc),
        image: str(raw.image),
        firstMessage: prose(raw.firstMessage),
        notes: prose(raw.notes),
        viewScreen: raw.viewScreen === 'emotion' ? 'emotion' : 'none',
        chats: [],
        chatFolders: [],
        chatPage: 0,
        emotionImages: tuples(raw.emotionImages, 2) as [string, string][],
        additionalAssets: tuples(raw.additionalAssets, 3) as [string, string, string][],
        globalLore: lore(raw.globalLore),
        alternateGreetings: strings(raw.alternateGreetings),
        firstMsgIndex:
            Number.isInteger(raw.firstMsgIndex) &&
            raw.firstMsgIndex >= 0 &&
            raw.firstMsgIndex < array(raw.alternateGreetings).length
                ? raw.firstMsgIndex
                : -1,
        bias: [],
        tags: strings(raw.tags),
        customscript: [],
        triggerscript: [],
        sdData: defaultSdDataFunc(),
        creator: prose(raw.creator),
        creatorNotes: prose(raw.creatorNotes),
        characterVersion: str(raw.characterVersion),
        personality: prose(raw.personality),
        scenario: prose(raw.scenario),
        exampleMessage: prose(raw.exampleMessage),
        systemPrompt: prose(raw.systemPrompt),
        postHistoryInstructions: prose(raw.postHistoryInstructions),
        utilityBot: false,
        replaceGlobalNote: prose(raw.replaceGlobalNote),
        additionalText: prose(raw.additionalText)
    }
}

function message(raw: Raw, owner: string, sourceOwner: string, id: string): Message {
    const m: Message = { chatId: id, role: raw.role, data: prose(raw.data) }
    if (raw.role !== 'char' && raw.role !== 'user') throw new Error('unsupported')
    if (Number.isFinite(raw.time)) m.time = raw.time
    if (typeof raw.name === 'string') m.name = prose(raw.name)
    if (raw.saying === sourceOwner) m.saying = owner
    if (raw.disabled === true || raw.disabled === 'allBefore') m.disabled = raw.disabled
    if (raw.isComment === true) m.isComment = true
    if (raw.otherUser === true) m.otherUser = true
    const swipes = strings(raw.swipes)
    if (swipes.length) {
        m.swipes = swipes
        m.swipeId =
            Number.isInteger(raw.swipeId) && raw.swipeId >= 0 && raw.swipeId < swipes.length
                ? raw.swipeId
                : Math.max(swipes.indexOf(m.data), 0)
    }
    return m
}

export function projectRoom(raw: Raw, id: string, owner: string, sourceOwner: string, nextId: () => string) {
    const map = new Map<string, string>()
    const chat: Chat = {
        id,
        name: prose(raw.name),
        note: prose(raw.note),
        localLore: lore(raw.localLore),
        message: [],
        lastDate: num(raw.lastDate),
        fmIndex: num(raw.fmIndex),
        firstMessageDisabled: raw.firstMessageDisabled === true
    }
    for (const m of raw.message) {
        const fresh = nextId()
        const old = str(m.chatId)
        if (old && map.has(old)) throw new Error('ambiguous')
        if (old) map.set(old, fresh)
        chat.message.push(message(m, owner, sourceOwner, fresh))
    }
    if (Array.isArray(raw.bookmarks)) {
        chat.bookmarks = raw.bookmarks.map((id: string) => map.get(id)).filter(Boolean)
        chat.bookmarkNames = Object.fromEntries(
            raw.bookmarks
                .filter((old: string) => map.has(old) && typeof raw.bookmarkNames?.[old] === 'string')
                .map((old: string) => [map.get(old), prose(raw.bookmarkNames[old])])
        )
    }
    if (Array.isArray(raw.toolHiddenTurns))
        chat.toolHiddenTurns = raw.toolHiddenTurns.map((old: string) => map.get(old)).filter(Boolean)
    return { chat, map }
}

function prompt(raw: Raw, id: string) {
    const out = createBotPresetTemplate()
    out.id = id
    out.name = prose(raw.name)
    for (const key of ['mainPrompt', 'jailbreak', 'globalNote', 'autoSuggestPrompt', 'autoSuggestPrefix'] as const) {
        if (typeof raw[key] === 'string') out[key] = prose(raw[key])
    }
    for (const key of [
        'temperature',
        'maxContext',
        'maxResponse',
        'frequencyPenalty',
        'PresensePenalty',
        'top_p',
        'min_p',
        'top_k'
    ] as const) {
        if (Number.isFinite(raw[key])) out[key] = raw[key]
    }
    const order = array(raw.formatingOrder).filter(
        (k) => typeof k === 'string' && out.formatingOrder.includes(k as any)
    )
    if (order.length) out.formatingOrder = order
    if (Array.isArray(raw.promptTemplate)) {
        const props = [
            'type',
            'type2',
            'role',
            'role2',
            'text',
            'name',
            'innerFormat',
            'defaultText',
            'rangeStart',
            'rangeEnd',
            'chatAsOriginalOnSystem',
            'depth'
        ]
        const kinds = [
            'plain',
            'jailbreak',
            'cot',
            'chatML',
            'persona',
            'description',
            'lorebook',
            'postEverything',
            'memory',
            'authornote',
            'chat',
            'cache'
        ]
        out.promptTemplate = normalizePromptTemplate(
            raw.promptTemplate
                .filter((v: Raw) => v && kinds.includes(v.type))
                .map(
                    (v: Raw) =>
                        Object.fromEntries(
                            props
                                .filter((k) => ['string', 'number', 'boolean'].includes(typeof v[k]))
                                .map((k) => [k, typeof v[k] === 'string' ? prose(v[k]) : v[k]])
                        ) as unknown as PromptItem
                )
        )
    }
    return out
}

export type ThemeReader = (value: unknown, name: string) => themePreset
export function projectExtra(item: Extra, id: string, theme: ThemeReader): Raw {
    const raw = item.raw,
        name = prose(item.name)
    switch (item.kind) {
        case 'modules':
            return {
                id,
                name,
                description: prose(raw.description),
                lorebook: lore(raw.lorebook),
                assets: tuples(raw.assets, 3),
                icon: str(raw.icon),
                lowLevelAccess: false,
                regex: [],
                trigger: []
            }
        case 'loreBook':
            return { id, name, data: lore(raw.data) }
        case 'personas':
            return {
                id,
                name,
                icon: str(raw.icon),
                personaPrompt: prose(raw.personaPrompt),
                note: prose(raw.note),
                largePortrait: raw.largePortrait === true
            }
        case 'botPresets':
            return { ...prompt(raw, id), image: str(raw.image) }
        case 'themePresets': {
            const preset = theme(raw, name)
            for (const set of [preset.colorScheme, preset.customTextTheme])
                for (const [k, v] of Object.entries(set)) {
                    if (typeof v === 'string' && /[;{}@\\]|url\s*\(/i.test(v)) throw new Error('unsupported')
                }
            return {
                ...preset,
                id,
                name,
                hideApiKey: true,
                guiHTML: '',
                customCSS: '',
                customFont: '',
                customBackground: str(raw.customBackground)
            }
        }
    }
}
