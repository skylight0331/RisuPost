import type { CastMember, Outfit } from './artCast'
import type { ScopedCard, CardScope } from './artOptions'

export const baseForm = 'base'
export const maxForms = 6
export type ArtCenter = { x: number; y: number }
export type BodyForm = {
    form: string
    formName: string
    description: string
    prompt: string
    negative: string
    outfits: Outfit[]
    outfit: string
}
export type FormPin = { scope: CardScope; id: string; form: string; outfit: string }

export function safeCenter(value: unknown): ArtCenter | undefined {
    const point = value as ArtCenter
    if (!point || ![point.x, point.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) return
    const coord = (n: number) => Math.min(0.98, Math.max(0.02, Math.round(n * 100) / 100))
    return { x: coord(point.x), y: coord(point.y) }
}

function field(text: unknown, max: number) {
    return typeof text === 'string' ? text.slice(0, max) : ''
}
function id(value: unknown, fallback: string, seen?: Set<string>) {
    let key = typeof value === 'string' && /^[\w-]{1,80}$/.test(value) ? value : fallback
    let i = 0
    while (seen?.has(key)) key = fallback + '-' + ++i
    seen?.add(key)
    return key
}

export function readForm(value: Partial<BodyForm>, initial = baseForm, seen?: Set<string>): BodyForm {
    const ids = new Set<string>()
    const outfits = Array.isArray(value?.outfits)
        ? value.outfits.slice(0, 6).map((item, i) => ({
              id: id(item?.id, 'card-' + i, ids),
              name: field(item?.name, 48),
              tags: field(item?.tags, 320)
          }))
        : []
    return {
        form: id(value?.form, initial, seen),
        formName: field(value?.formName, 48),
        description: field(value?.description, 480),
        prompt: field(value?.prompt, 1600),
        negative: field(value?.negative, 320),
        outfits,
        outfit: ids.has(value?.outfit) ? value.outfit : ''
    }
}

/** The active form is flat so older readers still understand the selected
 * prompt. Only alternate forms are stored in the drawer. */
export function readWardrobe(person: Partial<CastMember>) {
    const seen = new Set<string>()
    const current = readForm(person, baseForm, seen)
    const forms: BodyForm[] = []
    if (Array.isArray(person?.forms)) {
        for (const entry of person.forms.slice(0, maxForms - 1)) {
            if (!entry || typeof entry !== 'object' || seen.has(entry.form)) continue
            forms.push(readForm(entry, 'form-' + (forms.length + 1), seen))
        }
    }
    return { ...current, forms }
}

export function formOptions(person: CastMember) {
    return [readForm(person), ...(person.forms ?? [])].sort(
        (a, b) => Number(b.form === baseForm) - Number(a.form === baseForm)
    )
}
export function wear<T extends CastMember>(card: T, form?: string, outfit?: string): T {
    const present = card.form || baseForm
    const choice = form && form !== present && card.forms?.find((item) => item.form === form)
    if (form && form !== present && !choice) return card
    const next = choice
        ? { ...card, ...readForm(choice), forms: card.forms.map((item) => (item === choice ? readForm(card) : item)) }
        : card
    if (outfit === undefined) return next
    return { ...next, outfit: next.outfits?.some((row) => row.id === outfit) ? outfit : '' }
}
export function newForm<T extends CastMember>(card: T, key: string, label: string, copy: boolean): T {
    if (
        !key ||
        key === baseForm ||
        key === card.form ||
        card.forms?.some((c) => c.form === key) ||
        (card.forms?.length ?? 0) >= maxForms - 1
    )
        return card
    const profile = readForm({ ...(copy ? readForm(card) : {}), form: key, formName: label })
    return { ...card, ...profile, forms: [...(card.forms ?? []), readForm(card)] }
}
export function dropForm<T extends CastMember>(card: T): T {
    if (!card.form || card.form === baseForm || !card.forms?.length) return card
    const restored = wear(card, card.forms.find((f) => f.form === baseForm)?.form ?? card.forms[0].form)
    return { ...restored, forms: restored.forms.filter((f) => f.form !== card.form) }
}

export const sameActor = (pin: FormPin, person: ScopedCard) =>
    !!pin && pin.id === person.id && pin.scope === (person.scope ?? 'chat')
export function pinnedWardrobe(person: ScopedCard, pins?: FormPin[]): ScopedCard {
    if (!Array.isArray(pins)) return person
    const pin = pins.find((p) => sameActor(p, person))
    if (!pin || typeof pin.form !== 'string' || typeof pin.outfit !== 'string') return person
    const actor = wear(person, pin.form)
    if ((actor.form || baseForm) !== pin.form || (pin.outfit && !actor.outfits?.some((o) => o.id === pin.outfit)))
        return person
    return wear(actor, pin.form, pin.outfit)
}
export function pinWardrobe(pins: FormPin[] | undefined, person: ScopedCard, enabled: boolean) {
    const rows = Array.isArray(pins) ? pins.filter((p) => p && !sameActor(p, person)) : []
    if (enabled && person.id)
        rows.unshift({
            id: person.id,
            scope: person.scope ?? 'chat',
            form: person.form || baseForm,
            outfit: person.outfit || ''
        })
    return rows.slice(0, 66)
}

/** Inactive variants don't belong in a saved image or its request. */
export function activeForm(person: CastMember) {
    const { forms: _forms, ...current } = person
    return current
}
