<script lang="ts">
    import { resolveInlayPlaceholders } from 'src/ts/parser/parser.svelte'

    let { html }: { html: string } = $props()
    let host = $state<HTMLDivElement>()

    const BASE_SHADOW_CSS = `
:host {
    display: block;
    color: var(--page-text, var(--risu-theme-textcolor, inherit));
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    line-height: 1.5;
    font-size: 13px;
}
*, *::before, *::after {
    box-sizing: border-box;
}
.chattext {
    width: 100%;
    max-width: 100%;
    overflow-wrap: anywhere;
}
.chattext :where(img) {
    max-width: 100%;
    height: auto;
    border-radius: 10px;
}
.chattext :where(table:not([class])) {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
}
.chattext :where(table:not([class]) th, table:not([class]) td) {
    border: 1px solid var(--st-line, rgba(128, 128, 128, 0.25));
    padding: 5px 8px;
    text-align: start;
}
.chattext :where(details:not([class])) {
    border: 1px solid var(--st-line, rgba(128, 128, 128, 0.25));
    border-radius: 8px;
    padding: 6px 10px;
}
.chattext :where(details:not([class]) > summary) {
    cursor: pointer;
    font-weight: 650;
}
.chattext .x-risu-story-stats-plain,
.chattext .story-stats-plain {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.chattext .x-risu-story-stats-plain-label,
.chattext .story-stats-plain-label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--st-tone, var(--accent, inherit));
}
.chattext .x-risu-story-stats-plain-text,
.chattext .story-stats-plain-text {
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 13px;
}
`

    function collectScopedChatStyles(): string[] {
        if (typeof document === 'undefined') return []
        const seen = new Set<string>()
        const styles: string[] = []
        for (const el of document.querySelectorAll('[data-story-background] style')) {
            const css = el.textContent ?? ''
            if (!css) continue
            // Only clone BackgroundDom / module scoped styles targeting .chattext or .x-risu-
            if (!css.includes('.chattext') && !css.includes('.x-risu-')) continue
            if (seen.has(css)) continue
            seen.add(css)
            styles.push(css)
        }
        return styles
    }

    $effect(() => {
        const el = host
        const markup = html
        if (!el) return
        const shadow = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
        shadow.replaceChildren()

        const baseStyle = document.createElement('style')
        baseStyle.textContent = BASE_SHADOW_CSS
        shadow.appendChild(baseStyle)

        for (const css of collectScopedChatStyles()) {
            const st = document.createElement('style')
            st.textContent = css
            shadow.appendChild(st)
        }

        const container = document.createElement('div')
        container.className = 'chattext'
        container.innerHTML = markup
        for (const el of container.querySelectorAll('script, iframe, form, object, embed, audio, video, link')) el.remove()
        for (const el of container.querySelectorAll('[href], [src], [srcset]')) {
            el.removeAttribute('href')
            el.removeAttribute('srcset')
            if (!el.getAttribute('src')?.startsWith('blob:')) el.removeAttribute('src')
        }
        shadow.appendChild(container)

        for (const el of container.querySelectorAll('[data-inlay-id]')) {
            if (!/^[a-f0-9-]{36}$/i.test(el.getAttribute('data-inlay-id') ?? '')) el.remove()
        }
        if (container.querySelector('[data-inlay-id], [data-inlay-pending]')) {
            resolveInlayPlaceholders(container)
        }
    })
</script>

<div class="story-stats-shadow-host" bind:this={host}></div>

<style>
    .story-stats-shadow-host {
        display: block;
        width: 100%;
    }
</style>
