<script lang="ts">
    import { SlidersHorizontalIcon, DicesIcon } from '@lucide/svelte'
    import ArtImage from './ArtImage.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { tagPresets } from 'src/ts/postTools/artTags'
    import { imageSeed, artSupport, type IllustrationLook } from 'src/ts/postTools/illustrations'
    import type { ArtBeat } from 'src/ts/postTools/artBoard'
    import { lighting, shots } from 'src/ts/postTools/artDirection'
    let {
        look = $bindable(),
        beat = $bindable(),
        ko,
        disabled,
        support
    }: {
        look: IllustrationLook
        beat: ArtBeat
        ko: boolean
        disabled: boolean
        support: ReturnType<typeof artSupport>
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    const presets = $derived(tagPresets(DBState.db.illustrationTagPresets))
    const selected = $derived(presets.find((p) => p.tags === look.extra?.trim()))
    const fields = $derived([
        ['extra', t('그림체 태그', 'Style tags')],
        ['subTags', t('서브 태그', 'Sub tags')],
        ['auxiliaryTags', t('보조 태그', 'Auxiliary tags')],
        ['negative', t('네거티브 태그', 'Negative tags')]
    ] as const)
</script>

<div class="choices" class:pair-only={!support.shape}>
    <label
        >{t('카메라', 'Camera')}
        <select {disabled} bind:value={beat.shot}>
            {#each shots as entry}<option value={entry[0]}>{entry[ko ? 1 : 2]}</option>{/each}
        </select>
    </label>
    <label
        >{t('조명', 'Lighting')}
        <select {disabled} bind:value={beat.light}>
            {#each lighting as entry}<option value={entry[0]}>{entry[ko ? 1 : 2]}</option>{/each}
        </select>
    </label>
    {#if support.shape}
        <label
            >{t('비율', 'Shape')}
            <select {disabled} bind:value={beat.shape}>
                <option value={undefined}>{t('기본', 'Default')}</option>
                <option value="portrait">{t('세로', 'Portrait')}</option>
                <option value="landscape">{t('가로', 'Landscape')}</option>
                <option value="square">{t('정사각', 'Square')}</option>
            </select>
        </label>
    {/if}
</div>
{#if support.seed}
    <div class="seed line">
        <label class="line flexible"
            >{t('시드', 'Seed')}
            <input
                class="flexible"
                {disabled}
                type="text"
                inputmode="numeric"
                aria-invalid={Number.isNaN(imageSeed(beat.seed))}
                maxlength="10"
                placeholder={t('무작위', 'Random')}
                bind:value={beat.seed}
            />
        </label>
        <button class="ghost" disabled={disabled || !beat.seed} onclick={() => (beat.seed = '')}
            ><DicesIcon size={16} />{t('새 시드', 'Reroll')}</button
        >
    </div>
{/if}
{#if presets.length}
    <div class="line preset-row">
        {#if selected?.cover}<span class="mini"
                ><ArtImage
                    {ko}
                    compact
                    item={{ ref: selected.cover, scene: selected.name, width: 132, height: 100 }}
                /></span
            >{/if}
        <label class="presets flexible"
            >{t('그림체 프리셋', 'Style preset')}
            <select
                {disabled}
                aria-label={t('그림체 프리셋', 'Style preset')}
                value={selected?.tags ?? ''}
                onchange={(e) => (look.extra = e.currentTarget.value)}
            >
                <option value="" disabled>{t('직접 입력', 'Custom')}</option>
                {#each presets as preset}<option value={preset.tags}>{preset.name}</option>{/each}
            </select>
        </label>
    </div>
{/if}
<details class="fold">
    <summary><SlidersHorizontalIcon size={15} />{t('이 답변의 공통 태그', 'Tags for this reply')}</summary>
    <div class="compact-flow">
        {#each fields as field}
            {#if field[0] !== 'negative' || support.negative}
                <label
                    >{field[1]}<textarea {disabled} maxlength="1600" rows="2" bind:value={look[field[0]]}
                    ></textarea></label
                >
            {/if}
        {/each}
        <small class="sub"
            >{t(
                '이 답변에서 고른 문단들에만 써요. 채팅 기본값은 유지돼요.',
                'Shared by these moments only. Your chat defaults stay the same.'
            )}</small
        >
    </div>
</details>

<style>
    .mini :global(.frame img) {
        object-position: 50% 12%;
    }
    .mini {
        width: 76px;
        flex: none;
        align-self: flex-end;
    }
    .choices {
        display: grid;
        gap: 8px;
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .choices.pair-only {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .choices :is(select, label),
    .seed label,
    .seed input,
    .presets select {
        font-size: 13px;
        min-width: 0;
    }
    .seed {
        gap: 5px;
    }
    .seed label {
        flex-wrap: nowrap;
    }
    .seed input {
        min-height: 32px;
        padding-block: 5px;
        font-variant-numeric: tabular-nums;
    }
    .seed button {
        font-size: 12px;
    }
    @media (max-width: 430px) {
        .choices select {
            padding-inline: 4px;
        }
    }
</style>
