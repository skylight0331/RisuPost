<script lang="ts">
    import { textRequest, type ModelInput } from 'src/ts/story/assist'
    import { EyeIcon, ChevronDownIcon } from '@lucide/svelte'
    let {
        ko,
        model,
        requests
    }: { ko: boolean; model: { key: string; label: string; same: boolean }; requests: ModelInput[] } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let n = $state(0)
    const rows = $derived(requests[n] ?? requests[0])
</script>

<div class="st-stack preview">
    <div class="st-row">
        <strong>{model.label || t('모델을 연결해 주세요', 'Connect a model')}</strong>
        {#if model.same}<small>{t('주 모델과 같음', 'Same as main model')}</small>{/if}
        <span class="st-tag st-push">{requests.length}{t('회 · 비용 미상', ' requests · price unknown')}</span>
    </div>
    {#if rows}
        <details>
            <summary
                ><EyeIcon size={15} />{t('보낼 내용 미리 보기', 'Review request')}
                <ChevronDownIcon size={14} /></summary
            >
            {#if requests.length > 1}
                <label
                    >{t('묶음', 'Batch')}<select bind:value={n}
                        >{#each requests as _, i}<option value={i}>{i + 1} / {requests.length}</option>{/each}</select
                    ></label
                >
            {/if}
            {#each textRequest(rows) as row}
                <small>{row.role} · {row.content.length.toLocaleString()}{t('자', ' chars')}</small>
                <pre>{row.role === 'user' ? JSON.stringify(rows.payload, null, 2) : row.content}</pre>
            {/each}
        </details>
    {/if}
    <small
        >{t(
            '선택한 모델의 공급자와 요청 로그에 내용이 남을 수 있어요. 이미 보낸 요청은 중지해도 과금될 수 있어요.',
            'Your provider and request logs may retain this text. Stopping a request may still incur charges.'
        )}</small
    >
</div>

<style>
    .preview {
        gap: 7px;
        padding: 12px;
        border-radius: 12px;
        background: var(--st-raise);
    }
    pre {
        font:
            12px/1.6 ui-monospace,
            monospace;
        max-height: 13rem;
        overflow: auto;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        background: var(--st-bg);
        padding: 10px;
        border-radius: 8px;
    }
    summary {
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        font-size: 13px;
        color: var(--st-tone);
        padding-block: 5px;
    }
</style>
