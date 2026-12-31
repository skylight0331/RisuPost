<script lang="ts">
    import { ImagesIcon, XIcon } from '@lucide/svelte'
    import type { StyleRequest, TagPreset } from 'src/ts/postTools/artTags'
    import type { Illustration } from 'src/ts/postTools/illustrations'
    import type { StoredReference } from 'src/ts/postTools/artReference'
    import ArtImage from './ArtImage.svelte'

    let {
        refs,
        excluded = $bindable(),
        style = $bindable(),
        cover,
        v5,
        original,
        clear,
        strength,
        ko,
        disabled
    }: {
        ko: boolean
        disabled: boolean
        refs: StoredReference[]
        excluded: string[]
        style?: StyleRequest
        cover?: TagPreset
        v5: boolean
        original?: { item: Illustration; strength: number }
        clear: () => void
        strength: (value: number) => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const key = (r: StoredReference) => JSON.stringify([r.owner, r.ref])
    const label = $derived({
        character: t('인물', 'Character'),
        style: t('화풍', 'Style'),
        'character&style': t('인물 · 화풍', 'Character & style'),
        costume: t('의상', 'Costume')
    })
</script>

{#if original}
    <div class="pin compact-flow">
        <h4 class="line spread">
            {t('한 번만 참조', 'One-time reference')}
            <button {disabled} class="ghost" onclick={clear}><XIcon size={14} />{t('해제', 'Clear')}</button>
        </h4>
        <div class="row">
            <ArtImage item={original.item} {ko} compact />
            <label
                >{t('변화 강도', 'Change')}
                {Math.round(original.strength * 100)}%
                <input
                    {disabled}
                    type="range"
                    min=".05"
                    max=".95"
                    step=".05"
                    value={original.strength}
                    oninput={(e) => strength(e.currentTarget.valueAsNumber)}
                />
            </label>
        </div>
        <small class="sub"
            >{t(
                '이 그림만 참조하고 인물 참조 이미지는 보내지 않아요.',
                'This request sends only this image. Character references are paused.'
            )}</small
        >
    </div>
{:else if refs.length}
    <div class="pin compact-flow">
        <h4 class="line">
            <ImagesIcon size={16} />{t('함께 보낼 참조', 'Included references')}
            <span class="num">{refs.filter((r) => !excluded.includes(key(r))).length} / {refs.length}</span>
        </h4>
        {#each refs as r}
            <label class="row">
                <ArtImage {ko} item={{ ref: r.ref, scene: r.title || label[r.type], width: 90, height: 90 }} compact />
                <span
                    >{r.title || label[r.type]}<small
                        >{label[r.type]} · {Math.round(r.strength * 100)}%{r.sourceRef
                            ? t(' · 자른 영역', ' · cropped')
                            : ''}</small
                    ></span
                >
                <input
                    {disabled}
                    type="checkbox"
                    checked={!excluded.includes(key(r))}
                    onchange={(e) =>
                        (excluded = e.currentTarget.checked
                            ? excluded.filter((k) => k !== key(r))
                            : [...excluded, key(r)])}
                />
            </label>
        {/each}
        <small class="sub"
            >{t(
                '여기에서 체크를 풀어도 등록한 원본은 유지돼요.',
                'Unchecking an image keeps it in the reference library.'
            )}</small
        >
    </div>
{/if}
{#if cover?.cover && !original}
    <div class="pin compact-flow">
        <h4>{t('그림체 참조', 'Style reference')}</h4>
        <label class="row">
            <ArtImage {ko} compact item={{ ref: cover.cover, scene: cover.name, width: 120, height: 100 }} />
            <span>{cover.name}<small>{t('이번 한 장에만 전송', 'Send for one image')}</small></span>
            <input
                type="checkbox"
                aria-label={t('대표 이미지를 화풍 참조로 전송', 'Send cover as style reference')}
                {disabled}
                checked={style?.ref === cover.cover}
                onchange={(e) =>
                    (style = e.currentTarget.checked ? { name: cover.name, ref: cover.cover, strength: 1 } : undefined)}
            />
        </label>
        {#if style && cover.cover === style.ref}
            <label class="line"
                >{t('강도', 'Strength')}
                <input
                    class="flexible"
                    type="range"
                    min=".05"
                    max={v5 ? 5 : 1}
                    step=".05"
                    bind:value={style.strength}
                    {disabled}
                />{style.strength}</label
            >
            <small class="sub"
                >{t('참조를 사용하면 추가 요금이 발생할 수 있어요.', 'Reference charges may apply.')}</small
            >
        {/if}
    </div>
{/if}

<style>
    .row :global(.frame img) {
        object-position: 50% 12%;
    }
    .pin {
        border-top: 1px solid var(--edge);
        padding-top: 12px;
    }
    .row {
        display: grid;
        grid-template-columns: 62px minmax(0, 1fr) auto;
        gap: 10px;
        align-items: center;
        cursor: pointer;
    }
    .row small {
        display: block;
        color: var(--soft);
        font-size: 11px;
        font-weight: 400;
    }
    .row span {
        font-size: 13px;
        color: var(--ink);
    }
    .row input[type='range'] {
        width: 100%;
        min-width: 0;
        padding: 0;
    }
</style>
