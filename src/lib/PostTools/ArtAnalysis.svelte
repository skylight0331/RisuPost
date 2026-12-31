<script lang="ts">
    import { ScanTextIcon } from '@lucide/svelte'
    import type { planArtScenes } from 'src/ts/postTools/artDirector'
    let {
        ko,
        plan,
        people,
        multiple,
        includePeople = $bindable(),
        disabled
    }: {
        ko: boolean
        multiple: boolean
        plan: (scope: 'single' | 'picked' | 'all') => ReturnType<typeof planArtScenes>
        people: boolean
        includePeople: boolean
        disabled: boolean
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    let open = $state(false)
    let mode = $state<'single' | 'picked' | 'all'>('single')
    const preview = $derived(open ? plan(!multiple && mode === 'picked' ? 'single' : mode) : undefined)
</script>

<section class="policy compact-flow">
    {#if people}
        <label class="toggle">
            <input type="checkbox" {disabled} bind:checked={includePeople} />
            {t('인물·외형·의상 이름 전달', 'Include cast and outfit labels')}
        </label>
    {/if}
    <details bind:open>
        <summary><ScanTextIcon size={14} />{t('분석에 보낼 내용', 'What the planner sees')}</summary>
        {#if open}
            <div class="compact-flow">
                <div class="choice">
                    <button
                        aria-pressed={mode === 'single' || (!multiple && mode === 'picked')}
                        onclick={() => (mode = 'single')}>{t('이 문단', 'Current')}</button
                    >
                    {#if multiple}<button aria-pressed={mode === 'picked'} onclick={() => (mode = 'picked')}
                            >{t('선택', 'Picked')}</button
                        >{/if}
                    <button aria-pressed={mode === 'all'} onclick={() => (mode = 'all')}>{t('전체', 'All')}</button>
                </div>
                {#if preview}
                    {@const data = preview.input}
                    {#if preview.omitted}
                        <p class="sub">
                            {t(
                                '긴 답변에서 앞뒤와 중간을 고르게 골라요. 제외한 문단',
                                'Sampled across the full reply. Omitted'
                            )} · {preview.omitted}
                        </p>
                    {/if}
                    {#if data.earlier.length}
                        <p class="num">{t('직전 메시지', 'Earlier messages')} · {data.earlier.length}</p>
                        {#each data.earlier as row}<p>{row.text}</p>{/each}
                    {/if}
                    {#each data.paragraphs as row}<p><b>{row.paragraph}</b> {row.text}</p>{/each}
                    {#if data.cast.length}<p>
                            {t('인물', 'Cast')} · {data.cast.map((row) => row.name).join(', ')}
                        </p>{/if}
                    <details>
                        <summary>{t('입력 원문', 'Raw input')}</summary>
                        <pre>{JSON.stringify(preview.wireInput ?? data, null, 2)}</pre>
                    </details>
                {/if}
            </div>
        {/if}
    </details>
    <p class="sub">
        {t(
            '연출을 요청하면 선택한 모델에 본문과 메모를 보내요. 그림은 따로 생성해요.',
            'Directing shares story text and your note with the selected model. Drawing is separate.'
        )}
    </p>
</section>

<style>
    .policy {
        font-size: 12px;
    }
    .policy label {
        font-size: 12px;
    }
    .policy summary {
        display: flex;
        gap: 6px;
        align-items: center;
        cursor: pointer;
        color: var(--accent-ink);
        min-height: 28px;
    }
    .policy summary::-webkit-details-marker {
        display: none;
    }
    .policy p,
    .policy pre {
        white-space: pre-wrap;
        word-break: normal;
        overflow-wrap: anywhere;
        user-select: text;
        line-height: 1.6;
    }
    .policy b {
        color: var(--accent-ink);
    }
</style>
