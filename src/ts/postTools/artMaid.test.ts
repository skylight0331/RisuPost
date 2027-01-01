import { describe, expect, it } from 'vitest'
import type { character, Chat, loreBook } from '../storage/databaseTypes'
import { maidSource, reservedArtLore, skipArtLore } from './artLoreData'
import { applyMaidSelection, readMaidCast, reviewMaidSelection } from './artMaid'
import { appearanceNotes, splitCards, type ScopedCard } from './artOptions'
import { castCards, matchCast, maxCast } from './artCast'
import { wear } from './artForms'
import { selectedLore } from '../story/director'

const marker = '@@dont_activate\n'
function outfit(name: string) {
    return {
        id: 'source-' + name,
        label: name,
        description: 'private notes',
        parts: { feet: 'boots', head: 'red hat', top: name, bottom: 'skirt', legs: 'socks', other: 'private' },
        reference: { asset: 'private-photo' }
    }
}
function form(label: string) {
    return {
        id: 'source-' + label,
        label,
        description: 'private form notes',
        basePromptGroups: {
            'eyes.color': ['amber eyes'],
            'hair.color': ['Black Hair'],
            custom: ['black hair', 'freckles'],
            otherOrder: ['private'],
            private: ['private']
        },
        negativePrompt: 'glasses',
        reference: { asset: 'private-photo' },
        defaultOutfitId: 'source-Blue',
        outfits: [outfit('Red'), outfit('Blue'), { ...outfit('White'), candidateEnabled: false }]
    }
}
function sample() {
    return {
        schema: 'asset-maid.portable',
        version: 1,
        scope: 'character',
        entities: { assets: { private: 'private-photo' }, lorebooks: { 'lore:2': { fingerprint: 'private' } } },
        features: {
            characters: {
                entries: [
                    {
                        id: 'character_01',
                        title: '가을',
                        recognitionKeys: ['가을', 'Gaeul', '가을이'],
                        appearanceDescription: 'private'
                    }
                ]
            },
            characterForms: {
                entries: [
                    { target: 'custom:character_01', defaultFormId: 'source-Day', forms: [form('Night'), form('Day')] }
                ]
            },
            prompts: {
                entries: [
                    {
                        target: 'description:self',
                        positive: { kind: 'text', value: 'short hair' },
                        negative: 'earrings'
                    },
                    {
                        target: 'lore:2',
                        positive: { kind: 'structured', groups: { 'eyes.color': ['brown eyes'] } },
                        matchingKeys: { mode: 'replace', values: ['리나', 'Rina'] }
                    }
                ]
            },
            outfits: { entries: [{ target: 'description:self', outfits: [outfit('Grey')] }] },
            generation: { overrides: { fixedPositivePrompt: 'private' } },
            regexDetectors: { entries: [{ value: 'private' }] }
        }
    }
}
const text = (data: unknown) => marker + JSON.stringify(data)
const source = (values: Partial<loreBook> = {}) =>
    ({
        id: 'asset-maid:data',
        comment: '__ASSET_MAID_DATA__',
        content: text(sample()),
        key: '가을',
        ...values
    }) as loreBook
const review = () => readMaidCast(text(sample()), '주인공').people
const picked = () => {
    const p = review()
    p[0].take = true
    return p
}

describe('Asset Maid portable cast', () => {
    it('distinguishes live storage, duplicate records and quarantine from regular lore', () => {
        const original = source()
        const backup = source({ id: 'asset-maid:quarantine:0', comment: '__ASSET_MAID_BACKUP__' })
        const ordinary = source({ id: 'ordinary', comment: '가을', content: '가을은 시인이다.' })
        expect(maidSource([backup, ordinary])).toBeUndefined()
        expect(maidSource([original, backup, ordinary])).toBe(original.content)
        expect(maidSource([source({ id: 'renumbered' })])).toBe(original.content)
        expect(maidSource([source({ comment: '' })])).toBe(original.content)
        expect(maidSource([original, source()])).toBe('conflict')
        expect(maidSource([source({ content: '{}' })])).toBe('invalid')
        expect(reservedArtLore(ordinary)).toBe(false)
        const off = { ...ordinary, content: '  @@dont_activate\nprivate' }
        const custom = { ...ordinary, content: '@@dont_activate_after_match\npublic' }
        expect(skipArtLore(custom)).toBe(false)
        const lore = [original, backup, off, ordinary]
        expect(selectedLore(lore, '가을은')).toEqual(['가을은 시인이다.'])
        expect(appearanceNotes({ globalLore: lore } as character, {} as Chat).map((n) => n.label)).toEqual(['가을'])
    })
    it('rejects broken, legacy, wrong-scope and excessive data without guessing', () => {
        for (const s of ['{}', marker + '{', 'invalid']) expect(readMaidCast(s, '').error).toBe('invalid')
        expect(readMaidCast('conflict', '').error).toBe('conflict')
        for (const extra of [
            { scope: 'group' },
            { schema: 'asset-maid.generation' },
            { version: 2 },
            { config: {} },
            { entities: null }
        ])
            expect(readMaidCast(text({ ...sample(), ...extra }), '').error).toBe('unsupported')
        expect(readMaidCast(text({ ...sample(), features: {} }), '').error).toBe('empty')
        expect(readMaidCast(marker + ' '.repeat(8 * 1024 * 1024), '').error).toBe('large')
    })
    it('recognizes structured and simple prompts, keeps visual tags in anatomical order, and never exposes private records', () => {
        const items = review()
        expect(items.map((i) => i.name)).toEqual(['가을', '주인공', '리나'])
        expect(items.every((i) => !i.take)).toBe(true)
        expect(items[0].aliases).toBe('Gaeul, 가을이')
        expect(items[0].forms.map((f) => f.name)).toEqual(['Day', 'Night'])
        expect(items[0].forms[0]).toMatchObject({ prompt: 'Black Hair, amber eyes, freckles', negative: 'glasses' })
        expect(items[0].forms[0].outfits[0]).toMatchObject({
            tags: 'red hat, Blue, skirt, socks, boots',
            primary: true
        })
        expect(items[0].forms[0].outfits[2].take).toBe(false)
        expect(items[1].forms[0]).toMatchObject({ prompt: 'short hair', negative: 'earrings' })
        expect(items[2]).toMatchObject({ aliases: 'Rina', forms: [{ prompt: 'brown eyes' }] })
        expect(JSON.stringify(items)).not.toMatch(/private|source-|character_01|lore:2/)
    })
    it('uses a named lore entity without loading its source module or exposing its fingerprints', () => {
        const data = sample()
        Object.assign(data.entities.lorebooks['lore:2'], { name: '유리', module: 'private-source' })
        const result = readMaidCast(text(data), '희진')
        expect(result.people[2]).toMatchObject({ name: '유리', aliases: '리나, Rina' })
        expect(JSON.stringify(result.people)).not.toContain('private')
    })
    it('keeps unknown entities out, asks for a name for unidentified lore targets and reports text limits', () => {
        const data = sample()
        data.features.characterForms.entries[0].target = 'custom:missing'
        data.features.prompts.entries[0].positive.value = 'a'.repeat(1601)
        data.features.prompts.entries[1].matchingKeys = undefined
        const result = readMaidCast(text(data), '희진')
        expect(result.limited).toBe(true)
        const [owner, other] = result.people
        expect(owner.forms[0].prompt.length).toBe(1600)
        expect(other.name).toBe('')
        other.take = true
        expect(reviewMaidSelection([other], [], 'chat').issue).toBe('name')
        other.name = '봄'
        owner.take = true
        const cards = applyMaidSelection([other, owner], [], 'chat', false).cards
        expect(cards[1].prompt.length).toBe(1600)
        expect(cards[1].enabled).toBe(false)
    })
    it('applies only chosen cards, forms, outfits and scope with new stable ids and preserves the source', () => {
        const people = picked()
        const p = people[0]
        p.forms[0].outfits[1].take = false
        p.forms[1].take = false
        const before = structuredClone(people)
        const update = applyMaidSelection(people, [], 'character', true)
        expect(people).toEqual(before)
        const split = splitCards(update.cards)
        const who = split.character[0]
        expect(split.global).toHaveLength(0)
        expect(split.chat).toHaveLength(0)
        expect(split.character).toHaveLength(1)
        expect(who.forms).toEqual([])
        expect(who.id).toBe(update.ids[0])
        expect(who.outfits).toHaveLength(1)
        expect(who.outfit).toBe(who.outfits[0].id)
        expect(matchCast([who], 'Gaeul opened the door')).toEqual([{ id: who.id }])
        expect(JSON.stringify(split)).not.toMatch(/Night|White|Red|private|source-|리나/)
        p.forms[0].outfits[0].take = false
        const plain = applyMaidSelection(people, [], 'chat', true).cards[0]
        expect(plain.outfit).toBe('')
        expect(plain.outfits).toEqual([])
    })
    it('requires explicit append in the matching scope without replacing the active outfit, prompt, visibility or aliases', () => {
        const person = picked()
        const cards: ScopedCard[] = [
            {
                ...castCards([
                    {
                        name: '가을',
                        id: 'prev',
                        aliases: '별명',
                        enabled: false,
                        persona: true,
                        description: 'previous',
                        outfits: [{ id: 'original', tags: 'gold', name: 'day' }],
                        outfit: 'original'
                    }
                ])[0],
                scope: 'character'
            }
        ]
        const original = structuredClone(cards)
        expect(reviewMaidSelection(person, cards, 'character').issue).toBe('existing')
        person[0].append = true
        expect(reviewMaidSelection(person, cards, 'chat').issue).toBe('other')
        const next = applyMaidSelection(person, cards, 'character', true)
        expect(next.ids).toEqual(['prev'])
        expect(cards).toEqual(original)
        expect(next.cards).toHaveLength(1)
        const actor = next.cards[0]
        expect({ ...actor, forms: [] }).toEqual(original[0])
        const night = wear(actor, actor.forms[1].form)
        expect(night.formName).toBe('Night')
        expect(night.outfits[0].name).toBe('Blue')
        expect(night.outfit).toBe(night.outfits[0].id)
        expect(reviewMaidSelection(person, next.cards, 'character').issue).toBe('same')
    })
    it('blocks the entire selection if a duplicate, empty form or capacity overflow would silently lose data', () => {
        const people = picked()
        people[1].take = true
        people[0].name = 'Ｐ'
        people[1].name = 'p'
        expect(reviewMaidSelection(people, [], 'chat').issue).toBe('duplicate')
        expect(applyMaidSelection(people, [], 'chat', true)).toBeUndefined()
        people[1].name = 'second'
        const existing = castCards(Array.from({ length: maxCast - 1 }, (_, i) => ({ name: 'C' + i })))
        expect(reviewMaidSelection(people, existing, 'chat').issue).toBe('capacity')
        expect(reviewMaidSelection(people, existing, 'global').changes).toHaveLength(2)
        people[1].forms[0].take = false
        expect(reviewMaidSelection(people, [], 'chat').issue).toBe('forms')
        const f = people[1].forms[0]
        f.take = true
        f.prompt = ''
        f.outfits[0].take = false
        expect(reviewMaidSelection(people, [], 'chat').issue).toBe('none')
        f.outfits[0].take = true
        f.outfits = Array.from({ length: 12 }, (_, idx) => ({
            ...f.outfits[0],
            name: 'Outfit ' + idx,
            tags: 'dress-' + idx
        }))
        people[1].forms = Array.from({ length: 10 }, (_, idx) => ({
            ...f,
            name: 'Form ' + idx,
            prompt: 'hair-' + idx
        }))
        expect(reviewMaidSelection([people[1]], [], 'chat').issue).toBeUndefined()
        const unlimited = applyMaidSelection([people[1]], [], 'chat', true)
        expect(unlimited?.cards[0].forms).toHaveLength(9)
        expect(unlimited?.cards[0].outfits).toHaveLength(12)
    })
})
