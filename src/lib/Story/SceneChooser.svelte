<script lang="ts">
    import { SearchIcon, MapPinIcon, SunriseIcon, CloudSunIcon } from '@lucide/svelte'
    import {
        defaults,
        sceneFrom,
        sceneKey,
        families,
        locations,
        localName,
        times,
        weather,
        type Place,
        type Time,
        type Weather
    } from 'src/ts/story/pixel/catalog'
    import { backdropDim, type StageSettings } from 'src/ts/story/stageSettings'
    import PixelStage from './PixelStage.svelte'
    let {
        code,
        config,
        ko,
        choose,
        hide = false
    }: {
        code: string
        config: StageSettings
        ko: boolean
        choose: (scene: string) => void
        hide?: boolean
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const scene = $derived(sceneFrom(code) ?? defaults)
    let family = $state(''),
        query = $state('')
    const name = (id: string, label: string) => localName(id, label, ko)
    const filtered = $derived(
        locations.filter((loc) => {
            if (family && loc.family !== family) return false
            const q = query.toLowerCase().trim()
            return (
                !q ||
                [loc.label, ...loc.cues, loc.id, loc.id.replaceAll('-', ' ')].some((s) => s.toLowerCase().includes(q))
            )
        })
    )
    const current = $derived(locations.find((l) => l.id === scene.place))
</script>

<div class="choice">
    {#if !hide}
        <div class="preview" style:--scene-dim={backdropDim(config, scene.time)}>
            <PixelStage {ko} code={sceneKey(scene)} {config} sample />
            <strong><MapPinIcon size={13} />{name(current.id, current.label)}</strong>
        </div>
    {/if}
    <div class="row">
        <label class="search"
            ><SearchIcon size={15} /><input
                type="search"
                placeholder={t('이름으로 찾기', 'Find a place')}
                aria-label={t('장소 검색', 'Search places')}
                bind:value={query}
            /></label
        >
        <select aria-label={t('장소 분류', 'Type of place')} bind:value={family}>
            <option value="">{t('전체', 'All')} · {locations.length}</option>
            {#each Object.entries(families) as [id, label]}<option value={id}>{name(id, label)}</option>{/each}
        </select>
    </div>
    {#if filtered.length}
        <div class="locations">
            {#each filtered as loc}
                <button
                    aria-pressed={loc.id === scene.place}
                    onclick={() => choose(sceneKey({ ...scene, place: loc.id as Place }))}
                    >{name(loc.id, loc.label)}</button
                >
            {/each}
        </div>
    {:else}
        <div class="row">
            <span>{t('일치하는 장소가 없어요.', 'No matching places.')}</span>
            <button
                onclick={() => {
                    query = ''
                    family = ''
                }}>{t('모두 보기', 'Show all')}</button
            >
        </div>
    {/if}
    <div class="row">
        <label
            ><span><SunriseIcon size={15} />{t('시간대', 'Time')}</span>
            <select
                aria-label={t('시간대', 'Time')}
                value={scene.time}
                onchange={(e) => choose(sceneKey({ ...scene, time: e.currentTarget.value as Time }))}
            >
                {#each Object.entries(times) as [id, label]}<option value={id}>{name(id, label)}</option>{/each}
            </select>
        </label>
        <label
            ><span><CloudSunIcon size={15} />{t('날씨와 효과', 'Weather & effects')}</span>
            <select
                aria-label={t('날씨와 효과', 'Weather & effects')}
                value={scene.weather}
                onchange={(e) => choose(sceneKey({ ...scene, weather: e.currentTarget.value as Weather }))}
            >
                {#each Object.entries(weather) as [id, label]}<option value={id}>{name(id, label)}</option>{/each}
            </select>
        </label>
    </div>
</div>

<style>
    .choice {
        display: grid;
        gap: 10px;
        min-width: 0;
    }
    .preview {
        position: relative;
        width: 100%;
        aspect-ratio: 2;
        overflow: hidden;
        border-radius: 12px;
        background: #191724;
    }
    .preview::after {
        content: '';
        position: absolute;
        inset: 0;
        pointer-events: none;
        background: rgb(0 0 0 / var(--scene-dim));
    }
    .preview strong,
    .choice span {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .preview strong {
        z-index: 1;
        position: absolute;
        left: 9px;
        bottom: 8px;
        background: #141121ba;
        color: #fff;
        padding: 5px 9px;
        font-size: 12px;
        border-radius: 7px;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
    }
    .choice .row label {
        display: grid;
        gap: 6px;
        min-width: 0;
        flex: 1;
        font-size: 13px;
    }
    .row select {
        min-width: 0;
        width: 100%;
        flex: 1;
    }
    .choice .row .search {
        position: relative;
        flex: 1.3;
    }
    .search :global(svg) {
        position: absolute;
        top: 50%;
        left: 9px;
        transform: translateY(-50%);
        opacity: 0.6;
    }
    .choice .row .search input {
        width: 100%;
        padding-left: 30px;
        min-width: 0;
    }
    .locations {
        display: flex;
        align-content: flex-start;
        flex-wrap: wrap;
        gap: 5px;
        max-height: 154px;
        overflow: auto;
        scrollbar-width: thin;
    }
    .choice .locations button {
        min-height: 34px;
        font-size: 13px;
        padding: 5px 9px;
        flex: auto;
    }
</style>
