<script lang="ts">
    import { ClipboardIcon, ScanTextIcon } from '@lucide/svelte'
    import type { artRequest } from 'src/ts/postTools/illustrations'

    let { ko, request, expanded = false }: { ko: boolean, request: ReturnType<typeof artRequest>, expanded?: boolean } = $props()
    const t = (a: string, b: string) => ko ? a : b
    let copied = $state('')
    async function copy() {
        const value = request.portraits?.length
            ? JSON.stringify(request, null, 2)
            : [request.prompt, request.negative ? 'Negative prompt: ' + request.negative : ''].filter(Boolean).join('\n')
        try {
            await navigator.clipboard.writeText(value)
            copied = t('복사했습니다','Copied')
        } catch {
            copied = t('텍스트를 선택해 복사해 주세요.','Select the text to copy it.')
        }
    }
</script>

<details class="fold preview" open={expanded} ontoggle={() => copied = ''}>
    <summary><ScanTextIcon size={16}/>{t('최종 프롬프트','Final prompt')} <span class="num">{request.prompt.length}{t('자',' chars')}</span></summary>
    <div class="compact-flow">
        <p>{request.prompt || '—'}</p>
        {#if request.negative}<p class="sub">{t('제외', 'Exclude')} · {request.negative}</p>{/if}
        {#each request.portraits ?? [] as p, i}
            <div>
                <strong>{t('인물 ', 'Character ')}{i+1} · {({auto:t('자동','Auto'),left:t('왼쪽','Left'),center:t('가운데','Center'),right:t('오른쪽','Right')})[p.position]}{#if p.center} · {Math.round(p.center.x*100)}%, {Math.round(p.center.y*100)}%{/if}</strong>
                <p>{p.prompt}</p>
                {#if p.negative}<p class="sub">{t('제외','Exclude')} · {p.negative}</p>{/if}
            </div>
        {/each}
        <div class="line">
            <button class="link" disabled={!request.prompt} onclick={copy}><ClipboardIcon size={15}/>{t('프롬프트 복사','Copy prompt')}</button>
            {#if copied}<small role="status">{copied}</small>{/if}
        </div>
    </div>
</details>

<style>
    .preview .compact-flow { font-size:13px; line-height:1.65; user-select:text }
    .preview p { white-space:pre-wrap; overflow-wrap:anywhere }
    .preview strong { font-size:12px; color:var(--accent-ink) }
</style>
