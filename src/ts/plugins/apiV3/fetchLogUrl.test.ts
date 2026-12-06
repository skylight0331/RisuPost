import { describe, expect, test } from 'vitest'
import { sanitizeFetchLogUrl } from './fetchLogUrl'

describe('sanitizeFetchLogUrl', () => {
    test('strips query string and fragment from standard http(s) URLs', () => {
        expect(
            sanitizeFetchLogUrl('https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent?key=AIzaSecret#frag')
        ).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent')
        expect(
            sanitizeFetchLogUrl('http://127.0.0.1:8080/v1/chat/completions?token=abc')
        ).toBe('http://127.0.0.1:8080/v1/chat/completions')
    })

    test('strips embedded credentials from http(s) URLs', () => {
        expect(
            sanitizeFetchLogUrl('https://user:secret@api.example.com/v1/chat?foo=bar')
        ).toBe('https://api.example.com/v1/chat')
    })

    test('handles custom provider plugin:// URLs with brackets, spaces, and colons without throwing', () => {
        expect(
            sanitizeFetchLogUrl('plugin://[PM] Google: gemini-2.5-pro')
        ).toBe('plugin://[PM] Google: gemini-2.5-pro')
        expect(
            sanitizeFetchLogUrl('plugin://[PM] Google: gemini-2.5-pro?key=secret#section')
        ).toBe('plugin://[PM] Google: gemini-2.5-pro')
    })

    test('preserves non-special scheme URLs whose WHATWG URL origin is "null"', () => {
        expect(sanitizeFetchLogUrl('plugin://yumi-provider')).toBe('plugin://yumi-provider')
        expect(sanitizeFetchLogUrl('plugin://yumi-provider/v1?key=secret')).toBe('plugin://yumi-provider/v1')
    })

    test('handles empty, malformed, and non-string values safely', () => {
        expect(sanitizeFetchLogUrl('')).toBe('')
        expect(sanitizeFetchLogUrl(null)).toBe('')
        expect(sanitizeFetchLogUrl(undefined)).toBe('')
        expect(sanitizeFetchLogUrl('not a url?secret=1')).toBe('not a url')
    })
})
