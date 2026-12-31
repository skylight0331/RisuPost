import { describe, expect, it } from 'vitest'
import type { character } from '../storage/databaseTypes'
import { readingInNovel, registerReader, useCharacterVoice, voiceRoute } from './voice'

describe('narration session', () => {
    const person = {
        chaId: 'keeper',
        ttsMode: 'openai',
        name: '서윤',
        oaiTTSConfig: { apiKey: 'private-token', enabled: true, voice: 'a', baseURL: 'https://example.invalid/v1' }
    } as unknown as character
    it('requires an opt-in for the specific character and service', () => {
        const route = voiceRoute(person)
        const grant = { key: route.key, mode: 'character' as const }
        expect(route.key).not.toContain('private-token')
        expect(useCharacterVoice(undefined, route, '서윤', '서윤', false)).toBe(false)
        expect(useCharacterVoice(grant, route, '서윤', '서윤', false)).toBe(true)
        expect(useCharacterVoice(grant, route, '경비', '서윤', false)).toBe(false)
        expect(useCharacterVoice(grant, route, '서윤', '서윤', true)).toBe(false)
        expect(useCharacterVoice(grant, voiceRoute({ ...person, chaId: 'other' }), '서윤', '서윤', false)).toBe(false)
        const alternate = voiceRoute({
            ...person,
            oaiTTSConfig: { ...person.oaiTTSConfig, baseURL: 'https://other.invalid' }
        })
        expect(useCharacterVoice(grant, alternate, '서윤', '서윤', false)).toBe(false)
        expect(voiceRoute({ ...person, ttsMode: 'webspeech' })).toBeUndefined()
    })
    it('never sends the user, and respects the dialogue-only preference', () => {
        for (const dialogueOnly of [false, true]) {
            const route = voiceRoute({ ...person, ttsReadOnlyQuoted: dialogueOnly })
            const all = { key: route.key, mode: 'all' as const }
            expect(useCharacterVoice(all, route, '', '서윤', false)).toBe(!dialogueOnly)
            expect(useCharacterVoice(all, route, '나', '서윤', true)).toBe(false)
            expect(useCharacterVoice(all, route, '경비', '서윤', false)).toBe(true)
        }
    })
    it('suppresses duplicate auto speech only for the open room', () => {
        const a = registerReader('pier'),
            b = registerReader('pier')
        expect(readingInNovel('pier')).toBe(true)
        expect(readingInNovel('library')).toBe(false)
        a()
        a()
        expect(readingInNovel('pier')).toBe(true)
        b()
        expect(readingInNovel('pier')).toBe(false)
    })
})
