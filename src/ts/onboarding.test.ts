import { describe, expect, test } from 'vitest'
import {
    createOnboarding,
    createOnboardingQuestion,
    getActiveOnboarding,
    getOptionValue,
    isOnboardingPending,
    isQuestionAnswered,
    normalizeOnboarding,
    parseMultipleValue,
    toggleMultipleValue,
} from './onboarding'
import type { character, Chat } from './storage/database.svelte'

describe('onboarding schema & helpers', () => {
    test('returns undefined when a card has no onboarding', () => {
        expect(normalizeOnboarding(undefined)).toBeUndefined()
        expect(normalizeOnboarding('form')).toBeUndefined()
    })

    test('createOnboarding initializes all form, HTML, custom layout, and floating button fields', () => {
        const ob = createOnboarding()
        expect(ob).toEqual({
            enabled: true,
            mode: 'form',
            title: '',
            description: '',
            questions: [],
            html: '',
            fullCustomHTML: false,
            floatingButton: false,
            floatingButtonHTML: '',
        })
        const q = createOnboardingQuestion()
        expect(q.id).not.toBe('')
        expect(q.type).toBe('single')
        expect(q.options).toHaveLength(1)
    })

    test('keeps a well-formed onboarding and preserves legacy + new fields', () => {
        const legacy = {
            enabled: true,
            mode: 'form' as const,
            title: 'Start',
            description: 'Pick one',
            html: '',
            floatingButton: true,
            questions: [{
                id: 'q1',
                title: 'Class',
                description: '',
                type: 'multiple' as const,
                varName: 'class',
                required: true,
                placeholder: '',
                options: [{ label: 'Hunter', value: 'hunter' }],
            }],
        }
        expect(normalizeOnboarding(legacy)).toEqual({
            ...legacy,
            fullCustomHTML: false,
            floatingButtonHTML: '',
        })

        const custom = normalizeOnboarding({
            enabled: true,
            mode: 'html',
            title: 'Custom',
            html: '<div risu-change-var-name="role" risu-change-var-value="mage">Mage</div>',
            fullCustomHTML: true,
            floatingButton: true,
            floatingButtonHTML: '<button>Setup</button>',
        })
        expect(custom?.fullCustomHTML).toBe(true)
        expect(custom?.floatingButtonHTML).toBe('<button>Setup</button>')
    })

    test('coerces malformed fields instead of dropping the onboarding', () => {
        const normalized = normalizeOnboarding({
            enabled: 'yes',
            mode: 'popup',
            title: 3,
            questions: [null, { type: 'slider', options: [null, { label: 'A' }] }],
        })
        expect(normalized).toMatchObject({
            enabled: false,
            mode: 'form',
            title: '',
            fullCustomHTML: false,
            floatingButton: false,
            floatingButtonHTML: '',
        })
        expect(normalized!.questions).toHaveLength(1)
        expect(normalized!.questions[0]).toMatchObject({
            type: 'single',
            varName: '',
            required: false,
            options: [{ label: 'A', value: '' }],
        })
        expect(normalized!.questions[0].id).not.toBe('')
    })

    test('getActiveOnboarding and isOnboardingPending check mode, content, and chat status', () => {
        const char = {
            type: 'character',
            name: 'Aria',
            onboarding: {
                ...createOnboarding(),
                mode: 'html' as const,
                html: '<div>Welcome</div>',
            },
        } as unknown as character
        const chat = { id: 'c1', message: [], note: '', name: '', localLore: [] } as unknown as Chat

        expect(getActiveOnboarding(char)).not.toBeNull()
        expect(isOnboardingPending(char, chat)).toBe(true)
        expect(isOnboardingPending(char, { ...chat, _placeholder: true })).toBe(false)
        expect(isOnboardingPending(char, { ...chat, onboardingDone: true })).toBe(false)

        char.onboarding!.html = '   '
        expect(getActiveOnboarding(char)).toBeNull()
    })

    test('multiple choice helpers toggle and check answered state cleanly', () => {
        let cur = toggleMultipleValue(undefined, 'a')
        expect(parseMultipleValue(cur)).toEqual(['a'])
        cur = toggleMultipleValue(cur, 'b')
        expect(parseMultipleValue(cur)).toEqual(['a', 'b'])
        cur = toggleMultipleValue(cur, 'a')
        expect(parseMultipleValue(cur)).toEqual(['b'])

        expect(getOptionValue({ label: 'Warrior', value: '' })).toBe('Warrior')
        expect(getOptionValue({ label: 'Warrior', value: 'war' })).toBe('war')

        const multiQ = { ...createOnboardingQuestion(), type: 'multiple' as const, varName: 'tags', required: true }
        expect(isQuestionAnswered(multiQ, {})).toBe(false)
        expect(isQuestionAnswered(multiQ, { tags: '[]' })).toBe(false)
        expect(isQuestionAnswered(multiQ, { tags: '["magic"]' })).toBe(true)
    })
})
