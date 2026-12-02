import { afterEach, describe, expect, it, vi } from 'vitest'
import { releaseMediaElement, releaseRemovedMedia } from './mediaRelease'

describe('releaseRemovedMedia', () => {
    afterEach(() => { document.body.innerHTML = '' })

    const chatMessage = () => {
        const wrap = document.createElement('div')
        wrap.innerHTML = '<p><audio controls autoplay loop><source src="/api/asset/61" type="audio/mpeg"></audio>'
            + '<video src="/api/asset/62" autoplay muted loop></video></p>'
        document.body.appendChild(wrap)
        return wrap
    }

    it('empties the sources of media in a removed subtree and reloads them (stops the download)', () => {
        const wrap = chatMessage()
        const audio = wrap.querySelector('audio')!
        const video = wrap.querySelector('video')!
        const loads = [vi.spyOn(audio, 'load'), vi.spyOn(video, 'load')]
        wrap.remove()
        releaseRemovedMedia(wrap)
        expect(audio.querySelector('source')!.hasAttribute('src')).toBe(false)
        expect(video.hasAttribute('src')).toBe(false)
        for (const l of loads) expect(l).toHaveBeenCalledTimes(1)
    })

    it('leaves media that is back in the document (moved, not removed)', () => {
        const wrap = chatMessage()
        const video = wrap.querySelector('video')!
        const load = vi.spyOn(video, 'load')
        wrap.remove()
        document.body.appendChild(wrap)
        releaseRemovedMedia(wrap)
        expect(video.getAttribute('src')).toBe('/api/asset/62')
        expect(load).not.toHaveBeenCalled()
    })

    it('handles a removed media element itself, and ignores text nodes', () => {
        const wrap = chatMessage()
        const video = wrap.querySelector('video')!
        video.remove()
        releaseRemovedMedia(video)
        expect(video.hasAttribute('src')).toBe(false)
        expect(() => releaseRemovedMedia(document.createTextNode('x'))).not.toThrow()
    })

    it('does nothing to a connected element', () => {
        const wrap = chatMessage()
        const video = wrap.querySelector('video')!
        releaseMediaElement(video)
        expect(video.getAttribute('src')).toBe('/api/asset/62')
    })
})
