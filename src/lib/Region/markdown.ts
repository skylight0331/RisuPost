import MarkdownIt from 'markdown-it'

// Card notes are untrusted. Keep HTML as text and avoid third-party image requests.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
md.validateLink = raw => {
    try {
        const url = new URL(raw)
        return /^https?:$/.test(url.protocol) && !url.username && !url.password
    } catch { return false }
}
md.renderer.rules.image = (tokens, i) => md.utils.escapeHtml(tokens[i].content)
md.renderer.rules.link_open = (tokens, i, options, _env, renderer) => {
    tokens[i].attrSet('target', '_blank')
    tokens[i].attrSet('rel', 'noopener noreferrer')
    return renderer.renderToken(tokens, i, options)
}
for (const rule of ['heading_open', 'heading_close']) {
    md.renderer.rules[rule] = (tokens, i, options, _env, renderer) => {
        tokens[i].tag = 'h' + Math.min(6, Number(tokens[i].tag.slice(1)) + 3)
        return renderer.renderToken(tokens, i, options)
    }
}

export function renderMarkdown(raw: string) {
    return md.render(raw.replace(/^# +`(?:ko|en|ja|zh(?:-Hant)?|cn|xx)`[ \t]*$/gim, ''))
}
