import { expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

it('renders formatted notes without activating external markup or images', () => {
    const html = renderMarkdown('# Intro\n\n- **봇 설명**\n- `**literal**`\n\n[link](https://example.org/a__b__c)\n<script>alert(1)</script>\n![pic](https://example.org/img)\n[bad](javascript:alert(1))')
    expect(html).toContain('<h4>Intro</h4>')
    expect(html).toContain('<li><strong>봇 설명</strong>')
    expect(html).toContain('<code>**literal**</code>')
    expect(html).toContain('href="https://example.org/a__b__c"')
    expect(html).not.toMatch(/<script|<img|href="javascript:/i)
})
