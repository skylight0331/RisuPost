<script lang="ts">
    import { onDestroy } from 'svelte'
    import { v4 } from 'uuid'
    import { DBState } from 'src/ts/stores.svelte'
    import { setInlayAsset } from 'src/ts/process/files/inlays'
    import { tagPresets, type TagPreset } from 'src/ts/postTools/artTags'
    import { decodeIllustrationBytes, gallery } from 'src/ts/postTools/illustrations'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import ArtImage from './ArtImage.svelte'

    let { chat, ko, preset }: { chat: Chat; ko: boolean; preset: TagPreset } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    const controller = new AbortController()
    const signal = controller.signal
    let files = $state<HTMLInputElement>()
    let enlarged = $state(false)
    let busy = $state(false),
        browse = $state(false),
        more = $state(12)
    let error = $state('')
    const recent = $derived(browse ? gallery(chat).reverse() : [])
    function change(cover?: string) {
        if (signal.aborted) return
        DBState.db.illustrationTagPresets = tagPresets(DBState.db.illustrationTagPresets).map((s) =>
            s.name === preset.name && s.tags === preset.tags
                ? { name: s.name, tags: s.tags, ...(cover ? { cover } : {}) }
                : s
        )
        error = ''
        browse = false
    }
    async function add() {
        const file = files.files?.[0]
        files.value = ''
        if (!file || busy) return
        busy = true
        error = ''
        try {
            if (file.size > 32 * 1024 * 1024) throw Error()
            const image = await decodeIllustrationBytes(new Uint8Array(await file.arrayBuffer()), signal)
            const id = v4()
            signal.throwIfAborted()
            await setInlayAsset(id, { ...image, type: 'image', name: preset.name })
            signal.throwIfAborted()
            change('{{inlay::' + id + '}}')
        } catch {
            if (!signal.aborted)
                error = t(
                    '32 MiB 이하의 PNG, JPEG, WebP, AVIF를 골라 주세요.',
                    'Choose a PNG, JPEG, WebP or AVIF image up to 32 MiB.'
                )
        } finally {
            busy = false
        }
    }
    onDestroy(() => controller.abort())
</script>

<section class="covers compact-flow">
    <input
        hidden
        bind:this={files}
        type="file"
        aria-label={t('대표 이미지 파일', 'Style cover file')}
        accept="image/png,image/jpeg,image/webp,image/avif"
        onchange={add}
    />
    <div class="line">
        {#if preset.cover}
            <button
                class="sample"
                aria-label={t('대표 이미지 확대', 'View cover')}
                aria-expanded={enlarged}
                onclick={() => (enlarged = !enlarged)}
                ><ArtImage
                    {ko}
                    compact
                    item={{ ref: preset.cover, scene: preset.name, width: 160, height: 120 }}
                /></button
            >
        {/if}
        <div class="flexible">
            <h4>{t('대표 이미지', 'Style cover')} · {preset.name}</h4>
            <p class="sub">
                {t(
                    '프리셋을 식별하는 그림이에요. 태그 파일 내보내기와 자동 생성에는 포함되지 않아요.',
                    'Identifies this preset. Excluded from tag exports and automatic generation.'
                )}
            </p>
        </div>
    </div>
    {#if enlarged && preset.cover}
        <button class="full" aria-label={t('대표 이미지 접기', 'Collapse cover')} onclick={() => (enlarged = false)}
            ><ArtImage {ko} item={{ ref: preset.cover, scene: preset.name, width: 3, height: 4 }} /></button
        >
    {/if}
    <div class="line">
        <button disabled={busy} onclick={() => files.click()}
            >{preset.cover ? t('대표 이미지 교체', 'Change cover') : t('대표 이미지 등록', 'Add cover')}</button
        >
        <button disabled={busy} class:pick={browse} aria-expanded={browse} onclick={() => (browse = !browse)}
            >{t('보관함에서 고르기', 'Choose from gallery')}</button
        >
        {#if preset.cover}<button class="ghost" disabled={busy} onclick={() => change()}
                >{t('대표 이미지 해제', 'Clear cover')}</button
            >{/if}
    </div>
    {#if browse}
        <div class="mini scroll">
            {#each recent.slice(0, more) as item, i}
                <button
                    disabled={busy}
                    class:pick={item.ref === preset.cover}
                    aria-label={t('대표 이미지로 지정 ', 'Set as cover ') + (i + 1)}
                    onclick={() => change(item.ref)}
                >
                    <ArtImage {item} {ko} compact />
                </button>
            {:else}
                <small class="sub">{t('이 채팅 보관함이 비어 있어요.', 'This chat has no images.')}</small>
            {/each}
            {#if recent.length > more}<button onclick={() => (more += 24)}>{t('더 보기', 'Show more')}</button>{/if}
        </div>
    {/if}
    {#if error}<small class="bad">{error}</small>{/if}
</section>

<style>
    .covers {
        padding-block: 10px;
        border-block: 1px solid var(--edge);
    }
    .covers .sample {
        width: 82px;
        flex: none;
        display: block;
        border: 0;
        padding: 0;
        cursor: zoom-in;
    }
    .sample :global(.frame img) {
        object-position: 50% 12%;
    }
    .covers .full {
        width: min(100%, 330px);
        align-self: center;
        border: 0;
        padding: 0;
        display: block;
        cursor: zoom-out;
    }
    .mini {
        display: grid;
        gap: 6px;
        grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
        max-height: 290px;
    }
    .mini button {
        padding: 3px;
    }
    .mini small {
        grid-column: 1/-1;
    }
    .covers button {
        font-size: 12px;
        padding: 5px 8px;
    }
</style>
