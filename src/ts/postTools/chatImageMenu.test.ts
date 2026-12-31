import { describe, expect, it } from 'vitest'
import { inlayIdFromUrl, removeImageFromMessageData } from './chatImageMenu'

describe('chatImageMenu helpers', () => {
    it('extracts inlay IDs from full, thumbnail, and hex-encoded asset URLs', () => {
        expect(inlayIdFromUrl('/api/asset/inlay/abc-123_def.png')).toBe('abc-123_def.png')
        expect(inlayIdFromUrl('http://127.0.0.1:16001/api/asset/inlay_thumb/img_99?v=2')).toBe('img_99')
        const hexFull = Buffer.from('inlay/550e8400-e29b-41d4-a716-446655440000', 'utf-8').toString('hex')
        const hexThumb = Buffer.from('inlay_thumb/pic_01.webp', 'utf-8').toString('hex')
        const hexOther = Buffer.from('assets/not-an-inlay.png', 'utf-8').toString('hex')
        expect(inlayIdFromUrl('/api/asset/' + hexFull)).toBe('550e8400-e29b-41d4-a716-446655440000')
        expect(inlayIdFromUrl('http://127.0.0.1:16001/api/asset/' + hexThumb + '?t=1')).toBe('pic_01.webp')
        expect(inlayIdFromUrl('/api/asset/' + hexOther)).toBeUndefined()
        expect(inlayIdFromUrl('https://example.com/photo.png')).toBeUndefined()
        expect(inlayIdFromUrl('')).toBeUndefined()
    })

    it('removes inlay tokens without corrupting surrounding paragraphs', () => {
        const raw = '첫 문단입니다.\n\n{{inlay::pic-42}}\n\n다음 문단입니다.'
        const res = removeImageFromMessageData(raw, { inlayId: 'pic-42' })
        expect(res.removed).toBe(true)
        expect(res.next).toBe('첫 문단입니다.\n\n다음 문단입니다.')

        const res2 = removeImageFromMessageData('앞 {{inlayed::abc_1}} 뒤', { inlayId: 'abc_1' })
        expect(res2.removed).toBe(true)
        expect(res2.next).toBe('앞  뒤')

        const res3 = removeImageFromMessageData('{{inlayeddata::xyz}}', { inlayId: 'xyz' })
        expect(res3.removed).toBe(true)
        expect(res3.next).toBe('')
    })

    it('removes markdown images, HTML img tags, and CBS img macros cleanly', () => {
        const md = '장면 시작\n\n![노을](https://cdn.example.com/sunset.webp "title")\n\n끝'
        const mdRes = removeImageFromMessageData(md, { src: 'https://cdn.example.com/sunset.webp' })
        expect(mdRes.removed).toBe(true)
        expect(mdRes.next).toBe('장면 시작\n\n끝')

        const html = '본문 <img class="art" src="https://cdn.example.com/a.png" alt="art"> 이후'
        const htmlRes = removeImageFromMessageData(html, { src: 'https://cdn.example.com/a.png' })
        expect(htmlRes.removed).toBe(true)
        expect(htmlRes.next).toBe('본문  이후')

        const cbs = '{{img::smile_01}}반가워!'
        const cbsRes = removeImageFromMessageData(cbs, { alt: 'smile_01' })
        expect(cbsRes.removed).toBe(true)
        expect(cbsRes.next).toBe('반가워!')
    })

    it('returns removed=false for plugin-injected or unmatched images without mutating text', () => {
        const original = '일반 텍스트만 있는 답변입니다.'
        const res = removeImageFromMessageData(original, {
            inlayId: 'missing',
            src: 'blob:http://localhost/1234',
            alt: 'plugin-overlay'
        })
        expect(res.removed).toBe(false)
        expect(res.next).toBe(original)
    })
})
