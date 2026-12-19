import { afterEach, describe, expect, test, vi } from 'vitest'
import { SandboxHost, buildGuestScript, buildSandboxDocument, scriptSafeStringLiteral } from './factory'

// collectTransferables() checks `instanceof ImageBitmap`, which happy-dom lacks.
if (typeof ImageBitmap === 'undefined') vi.stubGlobal('ImageBitmap', class {})

// A host whose iframe is a stub: callbacks from the plugin come back as
// wrappers that post INVOKE_CALLBACK and wait for CALLBACK_RETURN, which a
// stub never sends — the state of a plugin that was unloaded mid-call.
function hostWithCallback() {
    const host = new SandboxHost({})
    const postMessage = vi.fn()
    ;(host as any).iframe = { contentWindow: { postMessage }, remove: vi.fn() }
    const [callback] = (host as any).deserializeArgs([{ __type: 'CALLBACK_REF', id: 'cb1' }])
    return { host, callback: callback as (...args: any[]) => Promise<unknown>, postMessage }
}

const unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => { unhandled.push(reason) }

afterEach(() => {
    process.off('unhandledRejection', onUnhandled)
    unhandled.length = 0
})

describe('SandboxHost.terminate', () => {
    test('rejects a callback still waiting on the iframe', async () => {
        const { host, callback, postMessage } = hostWithCallback()
        const call = callback('x')
        expect(postMessage).toHaveBeenCalledTimes(1)

        host.terminate()

        await expect(call).rejects.toThrow('Sandbox terminated')
    })

    test('fails a callback called after termination without posting it', async () => {
        const { host, callback, postMessage } = hostWithCallback()
        host.terminate()

        await expect(callback('x')).rejects.toThrow('Sandbox terminated')
        expect(postMessage).not.toHaveBeenCalled()
    })

    test('a call nobody awaits does not become an unhandled rejection', async () => {
        process.on('unhandledRejection', onUnhandled)
        const { host, callback } = hostWithCallback()

        callback('pending at terminate')
        host.terminate()
        callback('after terminate')
        await new Promise((r) => setTimeout(r, 10))

        expect(unhandled).toEqual([])
    })
})

// D7: the plugin's code used to be pasted into the srcdoc's <script> as is,
// so `</script>` anywhere in it (an HTML string, a regex) ended the element
// and the plugin never ran. The document must keep the code away from the
// HTML parser and still hand the JS engine exactly the same text.
describe('buildSandboxDocument', () => {
    const tricky = [
        `const html = '<div>panel</div><script>void 0</script>'`,
        `const a = "</script>"; const b = '</SCRIPT >'; const c = \`</script\${'>'}\``,
        `const re = /<\/script>/i; const re2 = /<!--|-->/u`,
        `const raw = String.raw\`<\/script> </script> <!-- <script>\``,
        `// <!-- <script> a comment that would enter the double-escaped state\nconst x = 1 <!--y\n`,
        `const s = '<!-- <script> </script> -->'`,
        `const t = 'line\u2028sep\u2029para'`,
        `const q = "\\"</script><script>alert(1)</script>"`,
    ]

    function parse(html: string) {
        return new DOMParser().parseFromString(html, 'text/html')
    }

    // The loader's string literal, evaluated as JS (the way the iframe will).
    function guestSource(doc: Document): string {
        const loader = doc.querySelectorAll('script')
        expect(loader.length).toBe(1)
        const m = /guest\.textContent = (".*");\n/.exec(loader[0].textContent!)
        expect(m).not.toBeNull()
        return new Function('return ' + m![1])()
    }

    test.each(tricky)('keeps the plugin code intact: %s', (code) => {
        const html = buildSandboxDocument("script-src 'nonce-n1'", 'n1', code)
        const doc = parse(html)
        const scripts = doc.querySelectorAll('script')
        expect(scripts.length).toBe(1)
        expect(scripts[0].getAttribute('nonce')).toBe('n1')
        // nothing of the plugin's code is left for the HTML parser to read
        expect(scripts[0].textContent).not.toMatch(/</)
        const source = guestSource(doc)
        expect(source).toBe(buildGuestScript(code))
        expect(source).toContain(code)
    })

    test('the string literal round-trips and carries no "<"', () => {
        for (const code of tricky) {
            const lit = scriptSafeStringLiteral(code)
            expect(lit).not.toMatch(/[<\u2028\u2029]/)
            expect(JSON.parse(lit)).toBe(code)
            expect(new Function('return ' + lit)()).toBe(code)
        }
    })

    test('the guest script still carries the bridge and its back-key handling', () => {
        const source = buildGuestScript('/*user*/')
        expect(source).toContain("document.querySelector('meta#csp-meta')?.remove();")
        expect(source).toContain('RISUPOST_BACK')
        expect(source).toContain('DOWNLOAD_FILE')
        expect(source).toContain('showSaveFilePicker')
        expect(source.indexOf('RISUPOST_BACK')).toBeLessThan(source.indexOf('/*user*/'))
        expect(source.indexOf('DOWNLOAD_FILE')).toBeLessThan(source.indexOf('/*user*/'))
    })

    test('keeps the CSP meta and the nonce on the loader', () => {
        const csp = "script-src 'nonce-abc' 'wasm-unsafe-eval'; default-src 'none';"
        const doc = parse(buildSandboxDocument(csp, 'abc', ''))
        expect(doc.querySelector('meta#csp-meta')?.getAttribute('content')).toBe(csp)
        const loader = doc.querySelector('script')!
        expect(loader.getAttribute('nonce')).toBe('abc')
        expect(loader.textContent).toContain(`guest.setAttribute('nonce', "abc")`)
    })
})
