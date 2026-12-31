<script lang="ts">
    import { BrainCircuitIcon, RefreshCwIcon } from '@lucide/svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { artModels, artModelInfo, selectArtRoute } from 'src/ts/postTools/artLanguage'
    import { artSlots, entryKey, searchArtRoutes, isArtSlot } from 'src/ts/postTools/artRoute'
    import { studioModel } from 'src/ts/postTools/model'

    let {
        char,
        chat,
        ko,
        disabled = false
    }: { char: character; chat: Chat; ko: boolean; disabled?: boolean } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let revision = $state(0)
    let query = $state('')
    let ephemeral = $state(false)
    const meta = $derived.by(() => {
        void revision
        return artModelInfo(char, chat)
    })
    const list = $derived.by(() => {
        void revision
        return artModels()
    })
    const shown = $derived(searchArtRoutes(list, query, meta.key))
    const groups = $derived({
        plugin: t('플러그인', 'Plugins'),
        preset: t('모델 프리셋', 'Model presets'),
        custom: t('사용자 모델', 'Custom models'),
        builtin: t('기본 모델', 'Built-in models')
    })
    const slots = $derived(
        Object.entries(artSlots).map(([id, pair]) => ({
            id,
            label: pair[ko ? 0 : 1],
            active: isArtSlot(id) ? studioModel(chat, id) : undefined
        }))
    )
</script>

<details class="art-route">
    <summary
        ><BrainCircuitIcon size={15} /><span>{t('삽화 분석 모델', 'Art planning model')}</span>
        <strong class:missing={!meta.id}>{meta.id ? meta.label : t('다시 선택', 'Select again')}</strong></summary
    >
    <div class="compact-flow">
        <div class="line">
            <input
                class="flexible"
                type="search"
                aria-label={t('삽화 분석 모델 검색', 'Search planning models')}
                placeholder={t('이름 · 모델 ID 검색', 'Name or model ID')}
                bind:value={query}
            />
            <button
                type="button"
                class="ico"
                aria-label={t('모델 목록 새로고침', 'Refresh models')}
                onclick={() => revision++}><RefreshCwIcon size={15} /></button
            >
        </div>
        <select
            aria-label={t('삽화 분석 모델 선택', 'Select planning model')}
            value={meta.key}
            {disabled}
            onchange={(e) => {
                ephemeral = !selectArtRoute(char, chat, e.currentTarget.value)
                query = ''
            }}
        >
            {#if !isArtSlot(meta.key) && !meta.id}<option disabled value={meta.key}
                    >{t('사용할 수 없는 모델', 'Unavailable model')}</option
                >{/if}
            <optgroup label={t('이 채팅의 연결을 따라가기', 'Follow current chat')}>
                {#each slots as slot}<option value={slot.id}>{slot.label} · {slot.active?.label || '—'}</option>{/each}
            </optgroup>
            {#each Object.entries(groups) as [kind, label]}
                {@const rows = shown.filter((row) => row.kind === kind)}
                {#if rows.length}
                    <optgroup {label}
                        >{#each rows as row}<option value={entryKey(row)}
                                >{row.name}{row.id === row.name ? '' : ' · ' + row.id}</option
                            >{/each}</optgroup
                    >
                {/if}
            {/each}
        </select>
        <small class="sub"
            >{t(
                '이 기기의 이 채팅에만 저장해요. 삽화 묘사와 태그 분석에 사용하고 채팅 모델은 유지해요.',
                'Only for art prompts and tag analysis in this chat on this device. Chat model settings stay the same.'
            )}</small
        >
        {#if ephemeral}<small role="status"
                >{t('다시 시작할 때까지 이 선택을 써요.', 'Using this choice until restart.')}</small
            >{/if}
    </div>
</details>

<style>
    .art-route {
        min-width: 0;
        width: 100%;
        overflow: hidden;
    }
    .art-route summary {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        cursor: pointer;
        min-width: 0;
        font-size: 13px;
    }
    summary span {
        flex-shrink: 0;
    }
    summary strong {
        margin-left: auto;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--accent-ink);
        font-weight: 550;
    }
    summary::after {
        content: '⌄';
        color: var(--soft);
    }
    details[open] summary::after {
        transform: rotate(180deg);
    }
    summary strong.missing {
        color: var(--danger, var(--accent-ink));
    }
    .compact-flow {
        padding-top: 10px;
        min-width: 0;
    }
    .art-route select {
        width: 100%;
        min-width: 0;
        text-overflow: ellipsis;
    }
</style>
