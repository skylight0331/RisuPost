import { v4 } from 'uuid'
import { castCards, maxCast, maxOutfits } from './artCast'
import { baseForm, formOptions, maxForms, type BodyForm } from './artForms'
import { inactiveMarker } from './artLoreData'
import type { CardScope, ScopedCard } from './artOptions'

// Asset Maid 0.9.94.1 RisuPost r2, semantic portable v1. Treat all input as
// untrusted data. Never follow entity locators, read plugin storage or run CBS.
type Row = Record<string, unknown>
type Problem = 'conflict' | 'invalid' | 'unsupported' | 'large' | 'empty'
interface Suit {
    name: string
    tags: string
    take: boolean
    primary: boolean
}
interface Form {
    name: string
    prompt: string
    negative: string
    take: boolean
    outfits: Suit[]
}
export interface MaidActor {
    name: string
    aliases: string
    take: boolean
    append: boolean
    forms: Form[]
}
export type MaidReview = { people: MaidActor[]; limited: boolean; error?: Problem }

const parts = ['head', 'top', 'bottom', 'legs', 'feet']
const traits = [
    'identity.character_tag',
    'hair.color',
    'hair.length',
    'hair.style',
    'head.other',
    'eyes.color',
    'eyes.structure',
    'body.skin',
    'body.build',
    'body.proportions',
    'body.breast_size',
    'body.breast_other',
    'marks.distinctive',
    'nonhuman.features',
    'custom'
]
const obj = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v)
const record = (v: unknown): Row => (obj(v) ? v : {})
const key = (name: string) => name.normalize('NFKC').trim().toLowerCase()
const raw = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
function unique(tags: string[]) {
    const seen = new Set<string>()
    return tags.filter((tag) => {
        const k = key(tag)
        if (!k || seen.has(k)) return false
        seen.add(k)
        return true
    })
}

/** Import visual text only. Source ids, generation settings, descriptions,
 * photos, asset references and order hints never enter the preview. */
export function readMaidCast(source: string, ownerName: string): MaidReview {
    const failed = (error: Problem) => ({ people: [], limited: false, error })
    if (source === 'conflict') return failed('conflict')
    if (typeof source !== 'string' || !source.startsWith(inactiveMarker)) return failed('invalid')
    if (source.length > 8 * 1024 * 1024) return failed('large')
    let doc: Row
    try {
        doc = record(JSON.parse(source.slice(inactiveMarker.length)))
    } catch {
        return failed('invalid')
    }
    if (
        doc.schema !== 'asset-maid.portable' ||
        doc.version !== 1 ||
        doc.scope !== 'character' ||
        !obj(doc.entities) ||
        !obj(doc.features) ||
        Object.hasOwn(doc, 'config')
    )
        return failed('unsupported')
    const features = doc.features
    let limited = false
    function list(v: unknown, max: number): unknown[] {
        if (!Array.isArray(v)) return []
        if (v.length > max) limited = true
        return v.slice(0, max)
    }
    function line(v: unknown, max: number) {
        const s = raw(v).replace(/\s+/gu, ' ')
        if (s.length > max) limited = true
        return s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')
    }
    function texts(v: unknown) {
        return list(v, 96)
            .map((t) => line(t, 1600))
            .filter(Boolean)
    }
    function grouped(v: unknown) {
        const data = record(v)
        return unique(traits.flatMap((k) => texts(data[k]))).join(', ')
    }
    const byTarget = (feature: string, field = 'target') => {
        const result = new Map<string, Row>()
        for (const row of list(record(features[feature]).entries, 512)) {
            if (!obj(row)) continue
            const id = raw(row[field])
            if (!id || result.has(id)) {
                limited = true
                continue
            }
            result.set(id, row)
        }
        return result
    }
    const custom = byTarget('characters', 'id')
    const forms = byTarget('characterForms')
    const prompts = byTarget('prompts')
    const wardrobes = byTarget('outfits')
    const lore = record(doc.entities.lorebooks)
    const people: MaidActor[] = []
    let total = 0
    for (const target of new Set([...forms.keys(), ...prompts.keys(), ...wardrobes.keys()])) {
        if (people.length >= 128 || total >= 1536) {
            limited = true
            break
        }
        const self = target === 'self' || target === 'description:self'
        const actor = target.startsWith('custom:') ? custom.get(target.slice(7)) : undefined
        if (!self && !actor && !(/^lore:\d+$/.test(target) && Object.hasOwn(lore, target))) {
            limited = true
            continue
        }
        const profile = forms.get(target)
        const prompt = prompts.get(target)
        const keys = record(profile?.matchingKeys ?? prompt?.matchingKeys)
        const names = unique([...(keys.mode === 'replace' ? [] : texts(actor?.recognitionKeys)), ...texts(keys.values)])
        const name = line(self ? ownerName : raw(actor?.title) || raw(record(lore[target]).name) || names[0], 60)
        const aliases = line(names.filter((n) => key(n) !== key(name)).join(', '), 180)
        const collection: Form[] = []
        const takeForm = (input: Row, positive: string, negative: unknown, active: boolean) => {
            const outfits: Suit[] = []
            let available = maxOutfits
            const chosen = raw(input.defaultOutfitId)
            const clothes = list(input.outfits, 128).filter(obj)
            if (chosen) clothes.sort((a, b) => Number(b.id === chosen) - Number(a.id === chosen))
            for (const outfit of clothes) {
                if (++total > 1536) {
                    limited = true
                    break
                }
                const fields = record(outfit.parts)
                const tags = line(unique(parts.map((p) => raw(fields[p]))).join(', '), 320)
                if (!tags) continue
                const primary = !!chosen && outfit.id === chosen
                const take = (primary || outfit.candidateEnabled !== false) && available > 0
                if (take) available--
                outfits.push({ name: line(outfit.label, 48), tags, primary, take })
            }
            if (!positive && !outfits.length) return
            collection.push({
                name: line(input.label, 48),
                prompt: line(positive, 1600),
                negative: line(negative, 320),
                take: active,
                outfits
            })
        }
        if (profile) {
            const choices = list(profile.forms, 64).filter(obj)
            choices.sort((a, b) => Number(b.id === profile.defaultFormId) - Number(a.id === profile.defaultFormId))
            for (const form of choices) {
                if (++total > 1536) {
                    limited = true
                    break
                }
                takeForm(form, grouped(form.basePromptGroups), form.negativePrompt, collection.length < maxForms)
            }
        } else {
            const positive = record(prompt?.positive)
            const tags =
                positive.kind === 'text'
                    ? raw(positive.value)
                    : positive.kind === 'structured'
                      ? grouped(positive.groups)
                      : ''
            takeForm(wardrobes.get(target) ?? {}, tags, prompt?.negative, true)
        }
        if (collection.length) people.push({ name, aliases, take: false, append: false, forms: collection })
    }
    return people.length ? { people, limited } : failed('empty')
}

export type MaidIssue = 'name' | 'duplicate' | 'existing' | 'other' | 'capacity' | 'forms' | 'outfits' | 'none' | 'same'
type Change = { id?: string; name: string; aliases: string; forms: MaidActor['forms'] }

/** Build an all-or-nothing change list, without allocating ids while the
 * user is still editing. Existing roles, references and pinned forms survive. */
export function reviewMaidSelection(people: MaidActor[], cards: ScopedCard[], scope: CardScope) {
    const changes: Change[] = []
    const used = new Set<string>()
    let room = maxCast - cards.filter((c) => (c.scope ?? 'chat') === scope).length
    const fail = (issue: MaidIssue, index: number) => ({ issue, index, changes: [] as Change[] })
    for (const [index, row] of people.entries()) {
        if (!row.take) continue
        const label = row.name.trim()
        const normalized = key(label)
        if (!normalized) return fail('name', index)
        if (used.has(normalized)) return fail('duplicate', index)
        used.add(normalized)
        const matches = cards.filter((c) => key(c.name) === normalized)
        const local = matches.filter((c) => (c.scope ?? 'chat') === scope)
        const prior = local.length === 1 ? local[0] : undefined
        if (matches.length && !prior?.id) return fail('other', index)
        if (prior && !row.append) return fail('existing', index)
        if (!prior && --room < 0) return fail('capacity', index)
        const forms = row.forms
            .filter((f) => f.take)
            .map((form) => ({
                ...form,
                outfits: form.outfits.filter((o) => o.take)
            }))
        const old = prior ? formOptions(prior) : []
        if (!forms.length || forms.length + old.length > maxForms) return fail('forms', index)
        for (const f of forms) {
            if (f.outfits.length > maxOutfits) return fail('outfits', index)
            if (!f.prompt && !f.outfits.length) return fail('none', index)
            if (
                old.some(
                    (form) =>
                        (form.prompt || form.description) === f.prompt &&
                        !(form.prompt && form.description) &&
                        form.negative === f.negative &&
                        form.outfits.length === f.outfits.length &&
                        form.outfits.every(
                            (o, i) =>
                                o.tags === f.outfits[i].tags &&
                                o.name === f.outfits[i].name &&
                                (form.outfit === o.id) === f.outfits[i].primary
                        )
                )
            )
                return fail('same', index)
        }
        changes.push({ id: prior?.id, name: label, aliases: row.aliases, forms })
    }
    return { issue: undefined as MaidIssue | undefined, index: -1, changes }
}

export function applyMaidSelection(people: MaidActor[], cards: ScopedCard[], scope: CardScope, enabled: boolean) {
    const { changes } = reviewMaidSelection(people, cards, scope)
    if (!changes.length) return
    const result = cards.slice()
    const ids: string[] = []
    for (const change of changes) {
        const pos = change.id ? cards.findIndex((card) => card.id === change.id) : -1
        const prior = cards[pos]
        const names = new Set(prior ? formOptions(prior).map((f) => key(f.formName)) : [])
        const chosen: BodyForm[] = change.forms.map((f, i) => {
            const outfits = f.outfits.map((o) => ({ id: v4(), name: o.name, tags: o.tags }))
            const fallback = f.name || 'Asset Maid'
            let formName = fallback
            for (let n = 2; names.has(key(formName)); n++) formName = fallback.slice(0, 42) + ' (' + n + ')'
            names.add(key(formName))
            return {
                form: !prior && i === 0 ? baseForm : v4(),
                formName,
                prompt: f.prompt.length > 480 ? f.prompt : '',
                description: f.prompt.length <= 480 ? f.prompt : '',
                negative: f.negative,
                outfit: outfits[f.outfits.findIndex((o) => o.primary)]?.id ?? '',
                outfits
            }
        })
        if (prior) {
            result[pos] = { ...prior, forms: [...(prior.forms ?? []), ...chosen] }
            ids.push(prior.id)
        } else {
            const id = v4()
            const [card] = castCards([
                { id, name: change.name, aliases: change.aliases, enabled, ...chosen[0], forms: chosen.slice(1) }
            ])
            result.push({ ...card, scope })
            ids.push(id)
        }
    }
    return { cards: result, ids }
}
