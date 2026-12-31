<script lang="ts">
    import { directorRoutes, type DirectorRoute } from 'src/ts/story/directorRoute'
    import { studioModel } from 'src/ts/postTools/model'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    let {
        ko,
        chat,
        value,
        choose,
        disabled = false
    }: {
        ko: boolean
        chat: Chat
        value: DirectorRoute
        choose: (next: DirectorRoute) => void
        disabled?: boolean
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const entries = Object.keys(directorRoutes) as DirectorRoute[]
    const routes = $derived(entries.map((id) => ({ id, title: directorRoutes[id][ko ? 0 : 1], ...modelFor(id) })))
    const selected = $derived(routes.find((r) => r.id === value))
    function modelFor(slot: DirectorRoute) {
        const result = studioModel(chat, slot)
        return { model: result.id, label: result.label }
    }
    const shared = $derived(
        value !== 'model' && value !== 'submodel' && selected?.model && selected.model === routes[0].model
    )
</script>

<div class="route">
    <label
        >{t('연출 모델', 'Director model')}
        <select {disabled} {value} onchange={(e) => choose(e.currentTarget.value as DirectorRoute)}>
            {#each routes as entry}
                <option value={entry.id}>{entry.title} · {entry.label || t('연결 안 됨', 'Not connected')}</option>
            {/each}
        </select>
    </label>
    {#if selected?.model === 'classic/echo_model' || !selected?.model}
        <small class="st-warning"
            >{t(
                '이 슬롯에 연결된 언어 모델이 없어요. 다른 슬롯을 고르거나 모델 설정을 확인하세요.',
                'Connect a language model or choose a different slot.'
            )}</small
        >
    {:else if shared}
        <small
            >{t(
                '이 채팅에서는 보조 모델과 같은 모델을 사용해요.',
                'This chat resolves this slot to the submodel.'
            )}</small
        >
    {:else if value === 'model'}
        <small>{t('일반 채팅 답변에 쓰는 모델로 연출해요.', 'Uses the same model as chat replies.')}</small>
    {/if}
</div>

<style>
    .route,
    .route label {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
        min-width: 0;
        width: 100%;
    }
    .route label {
        font-size: 14px;
    }
    .route select {
        width: 100%;
        min-width: 0;
        max-width: 100%;
        text-overflow: ellipsis;
    }
    .route small {
        font-size: 12px;
        line-height: 1.48;
        opacity: 0.8;
    }
</style>
