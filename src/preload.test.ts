import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

// This recovery path needs to run even if none of the JS modules can be
// parsed. Exercise the plain script in the actual HTML with no app globals.
function firstPaint(language: string, userAgent: string) {
    const html = readFileSync('index.html', 'utf8')
    // Keep the sample detached so no startup resources are requested.
    const template = document.createElement('template')
    template.innerHTML = html.slice(html.indexOf('<div id="preloading"'), html.indexOf('<script type="module"'))
    const doc = template.content
    const script = doc.querySelector('#preloading + script')!
    const reload = vi.fn()
    const later = vi.fn<(fn: () => void, delay: number) => void>()
    const origin = 'http://127.0.0.1:6117'
    const events = new EventTarget()
    const fail = (file: string) => events.dispatchEvent(new ErrorEvent('error', {filename: origin + file, message: 'Uncaught SyntaxError: Unexpected token'}))
    runInNewContext(script.textContent!, {
        document: doc, navigator: { language, userAgent }, setTimeout: later, location: {origin},
        window: {location: {reload}, addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events)},
    })
    expect(later).toHaveBeenCalledOnce()
    const [timeout, delay] = later.mock.calls[0]
    expect(delay).toBeGreaterThanOrEqual(10_000)
    return { doc, timeout, reload, fail, button: doc.getElementById('startup-retry') as HTMLButtonElement }
}

describe('startup recovery', () => {
    it('shows Android update options on an old engine when the application cannot be parsed', () => {
        const { doc, button, fail, reload } = firstPaint('ko-KR', 'Android 11; wv Chrome/83.0.4103.120')
        fail('/other.js')
        expect(button.hidden).toBe(true)
        fail('/assets/index-app.js')
        expect(button.hidden).toBe(false)
        expect(doc.getElementById('startup-help')?.textContent).toContain('83')
        expect(doc.getElementById('startup-update')?.hidden).toBe(false)
        expect(doc.querySelectorAll('#startup-update a[href^="https://play.google.com/"]')).toHaveLength(2)
        expect(reload).not.toHaveBeenCalled()
    })

    it('does not suggest a store update just because current Android starts slowly', () => {
        const { doc, timeout, fail } = firstPaint('ko-KR', 'Android 14; wv Chrome/131.0.0.0')
        fail('/assets/index-app.js')
        timeout()
        expect(doc.getElementById('startup-update')?.hidden).toBe(true)
    })

    it('keeps a normally mounted app untouched', () => {
        const { doc, button, timeout, reload } = firstPaint('ko-KR', 'Android')
        expect(button.hidden).toBe(true)
        doc.getElementById('preloading')!.remove()
        timeout()
        expect(button.hidden).toBe(true)
        expect(reload).not.toHaveBeenCalled()
    })

    it.each([['ko', 'Android', 'WebView', '새로고침'], ['en', 'Windows NT', 'WebView2', 'Reload'],
        ['en-US', 'iPhone', 'iOS', 'Reload']])('offers manual recovery for %s on %s', (language, ua, hint, retry) => {
        const { doc, timeout, button, reload } = firstPaint(language, ua)
        expect(button.hidden).toBe(true)
        timeout()
        expect(button.hidden).toBe(false)
        expect(button.textContent).toBe(retry)
        expect(doc.getElementById('startup-help')?.textContent).toContain(hint)
        expect(reload).not.toHaveBeenCalled()
        button.click()
        expect(reload).toHaveBeenCalledOnce()
    })
})
