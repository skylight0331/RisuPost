import { describe, expect, test } from 'vitest'
import { normalizeEmotionName, pickEmotionIndex } from './emotionPick'

// The earlier inline matching in process/index.svelte.ts, kept here to check
// that every answer it matched still picks the same emotion.
function oldPick(answer: string, names: string[]): number {
    const emotion = answer.replace(/ |\n/g, '').trim().toLocaleLowerCase()
    let i = names.findIndex((n) => n === emotion)
    if (i !== -1) return i
    i = names.findIndex((n) => emotion.includes(n))
    if (i !== -1) return i
    return names.indexOf('neutral')
}

describe('pickEmotionIndex', () => {
    test('names with capitals or spaces match (they never did)', () => {
        const names = ['Happy', 'very sad', 'Angry Face']
        expect(oldPick('Happy', names)).toBe(-1)
        expect(pickEmotionIndex('Happy', names)).toBe(0)
        expect(pickEmotionIndex('happy\n', names)).toBe(0)
        expect(pickEmotionIndex('Very Sad', names)).toBe(1)
        expect(pickEmotionIndex(' very  sad ', names)).toBe(1)
        expect(pickEmotionIndex('The answer is: Angry Face.', names)).toBe(2)
    })

    test('Korean names: lower-casing changes nothing', () => {
        const names = ['기쁨', '슬픔', '화남']
        expect(normalizeEmotionName('슬픔')).toBe('슬픔')
        expect(pickEmotionIndex('슬픔', names)).toBe(1)
        expect(pickEmotionIndex('화남\n', names)).toBe(2)
        expect(pickEmotionIndex('감정: 기쁨', names)).toBe(0)
    })

    test('an exact name wins over one the answer only contains', () => {
        expect(pickEmotionIndex('smile', ['mile', 'smile'])).toBe(1)
        expect(pickEmotionIndex('Smile', ['mile', 'Smile'])).toBe(1)
    })

    test('neutral as the fallback, compared the same way', () => {
        expect(pickEmotionIndex('???', ['happy', 'neutral'])).toBe(1)
        expect(pickEmotionIndex('???', ['happy', 'Neutral'])).toBe(1)
        expect(pickEmotionIndex('???', ['happy', 'sad'])).toBe(-1)
    })

    test('an empty name never matches every answer', () => {
        expect(pickEmotionIndex('happy', ['', 'happy'])).toBe(1)
        expect(pickEmotionIndex('zzz', ['', 'neutral'])).toBe(1)
        expect(pickEmotionIndex('', ['happy'])).toBe(-1)
    })

    test('reasoning blocks are removed first, closed or cut off', () => {
        const names = ['sad', 'happy']
        expect(pickEmotionIndex('<Thoughts>\nuser is sad\n</Thoughts>\nhappy', names)).toBe(1)
        expect(pickEmotionIndex('<thoughts>sad?</thoughts> Happy', names)).toBe(1)
        expect(pickEmotionIndex('<Thoughts>\nthe user seems sad, so', names)).toBe(-1)
        expect(pickEmotionIndex('<Thoughts>\nthe user seems sad, so', [...names, 'neutral'])).toBe(2)
    })

    test('an empty answer picks only neutral, never an empty name', () => {
        expect(pickEmotionIndex('', ['', 'happy'])).toBe(-1)
        expect(pickEmotionIndex(' \n', ['', 'neutral'])).toBe(1)
    })

    test('tabs and full-width spaces in the answer', () => {
        expect(pickEmotionIndex('\tvery　sad\t', ['happy', 'very sad'])).toBe(1)
        expect(pickEmotionIndex('　happy', ['happy'])).toBe(0)
    })

    test('a name equal after normalizing wins over one the answer contains', () => {
        expect(pickEmotionIndex('sadness', ['sad', 'Sadness'])).toBe(1)
    })

    test('every answer the earlier matching resolved with lower-case names picks the same', () => {
        const names = ['happy', 'sad', 'angry', 'neutral', '기쁨', '슬픔', 'shy']
        const answers = ['happy', 'Happy', 'SAD', 'angry\n', ' shy ', '기쁨', '슬픔\n', 'very happy', 'neutral', 'unknown', 'sadness', 'i feel shy and happy', '']
        for (const a of answers) expect(pickEmotionIndex(a, names)).toBe(oldPick(a, names))
    })
})
