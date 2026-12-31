<script lang="ts">
    import { Columns2Icon } from '@lucide/svelte'
    import type { Illustration } from 'src/ts/postTools/illustrations'
    import ArtImage from './ArtImage.svelte'
    let { item, previous, ko }: { item: Illustration; previous?: Illustration; ko: boolean } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let left = $state(50)
    const similar = $derived(previous && Math.abs(item.width / item.height - previous.width / previous.height) < 0.03)
</script>

{#if previous && similar}
    <div class="wipe">
        <ArtImage {item} {ko} />
        <div class="under" style:clip-path={'inset(0 ' + (100 - left) + '% 0 0)'}>
            <ArtImage item={previous} {ko} />
        </div>
        <span class="label old">{t('이전', 'Before')}</span><span class="label fresh">{t('새 그림', 'After')}</span>
        <span class="grip" style:left={left + '%'}><i><Columns2Icon size={16} /></i></span>
        <input
            type="range"
            min="0"
            max="100"
            aria-label={t('이전 그림과 비교', 'Compare with previous image')}
            bind:value={left}
        />
    </div>
{:else if previous}
    <div class="side">
        <div><ArtImage item={previous} {ko} /><span class="label old">{t('이전', 'Before')}</span></div>
        <div><ArtImage {item} {ko} /><span class="label fresh">{t('새 그림', 'After')}</span></div>
    </div>
{:else}
    <ArtImage {item} {ko} />
{/if}

<style>
    .wipe,
    .side > div {
        position: relative;
        min-width: 0;
        overflow: hidden;
        border-radius: 10px;
    }
    .side {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
        align-items: center;
    }
    .under,
    .wipe input {
        position: absolute;
        inset: 0;
    }
    .under :global(.frame) {
        height: 100%;
    }
    .wipe .grip {
        position: absolute;
        inset-block: 0;
        width: 2px;
        background: #fffc;
        box-shadow: 0 0 10px #0008;
        pointer-events: none;
    }
    .grip i {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 30px;
        height: 30px;
        display: grid;
        place-items: center;
        border-radius: 50%;
        background: #222c;
        color: white;
        border: 1px solid #fff9;
    }
    .label {
        position: absolute;
        top: 9px;
        color: white;
        background: #111b;
        padding: 4px 8px;
        border-radius: 8px;
        font-size: 12px;
        font-weight: 600;
    }
    .old {
        left: 9px;
    }
    .fresh {
        right: 9px;
    }
    .wipe input[type='range'] {
        width: 100%;
        height: 100%;
        margin: 0;
        cursor: ew-resize;
        opacity: 0;
        touch-action: pan-y;
    }
    .wipe:focus-within {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
    }
</style>
