<script lang="ts">
    import type { StageOverride, StageImage as Picture, Beat } from 'src/ts/story/novel'
    import { effectLabel } from 'src/ts/story/stageVocabulary'
    import { spoken, displaySpeaker } from 'src/ts/story/novel'
    import type { Standing } from 'src/ts/story/vnCast'
    import type { Guide } from 'src/ts/story/director'
    import { backdropDim, type Playbook } from 'src/ts/story/stageSettings'
    import { sceneFrom, titleOf } from 'src/ts/story/pixel/catalog'
    import StageImage from './StageImage.svelte'
    import StageCast from './StageCast.svelte'
    import PixelStage from './PixelStage.svelte'

    let {
        guide,
        current,
        standing,
        direction,
        art,
        baseArt,
        pixelCode,
        book
    }: {
        guide: Guide
        current: Beat
        standing: Standing[]
        direction: StageOverride
        art?: Picture
        baseArt?: string | false
        pixelCode?: string
        book: Playbook
    } = $props()
    const t = (a: string, b: string) => (guide.ko ? a : b)
    const actor = $derived(displaySpeaker(direction.name ?? current.actor))
    const where = $derived(sceneFrom(pixelCode))
    const frameNames: Record<string, string> = { solo: '단독', pair: '두 사람', setting: '풍경', ensemble: '여럿' }
    const depthNames: Record<string, string> = { front: '앞', middle: '가운데', back: '뒤' }
    const role = (name: string, set: Record<string, string>) => (guide.ko ? set[name] : name)
    const chips = $derived(
        [
            role(direction.frame, frameNames),
            effectLabel('camera', direction.camera, guide.ko),
            direction.motion !== 'none' && effectLabel('motion', direction.motion, guide.ko),
            direction.transition !== 'none' && effectLabel('transition', direction.transition, guide.ko),
            direction.events?.length ? t('문장 안 변화 ', 'Cues ') + direction.events.length : null
        ].filter(Boolean)
    )
    const people = $derived([...standing].sort((a, b) => a.side - b.side))
</script>

<div class="shot" class:tall={!guide.widescreen}>
    <div class="view">
        {#if where}
            <PixelStage code={pixelCode} config={guide.config} ko={guide.ko} sample />
            <div class="dim" style:opacity={backdropDim(guide.config, where.time)}></div>
        {:else if baseArt}
            <StageImage image={{ asset: baseArt }} name="" ko={guide.ko} />
            <div class="dim" style:opacity={backdropDim(guide.config)}></div>
        {/if}
        {#if standing.length}
            <StageCast
                cast={standing}
                material={guide.lib}
                ko={guide.ko}
                config={guide.config}
                token={current.token}
                cue={direction}
                still
                hide={false}
                text={spoken(current)}
                preview
                masks={book.masks}
            />
        {:else if art}
            <StageImage image={art} name="" ko={guide.ko} fit={!!art.person || !guide.config.fullCG} autoFit={!art.person} />
        {/if}
        {#if where}<small>{titleOf(where, guide.ko)}</small>{/if}
    </div>
    {#if people.length}
        <div class="blocking">
            {#each people as person}
                <div class:focus={person.active} style:grid-column={person.side + 2}>
                    <span>{person.pose === 'left' ? '← ' : ''}{person.name}{person.pose === 'right' ? ' →' : ''}</span>
                    {#if person.depth}<small>{role(person.depth, depthNames)}</small>{/if}
                </div>
            {/each}
        </div>
    {/if}
    <div class="caption">
        {#if chips.length}<div class="chips">
                {#each chips as name}<span>{name}</span>{/each}
            </div>{/if}
        <p>
            {#if actor}<b>{actor}</b>{/if}{spoken(current)}
        </p>
    </div>
</div>

<style>
    .shot {
        border-radius: 14px;
        overflow: hidden;
        border: 1px solid var(--st-line);
        background: var(--st-raise);
    }
    .view {
        position: relative;
        isolation: isolate;
        overflow: hidden;
        aspect-ratio: 1.86;
        background: linear-gradient(135deg, #101b31, #533546);
    }
    .view > .dim {
        position: absolute;
        inset: 0;
        background: #000;
        pointer-events: none;
    }
    .view > small {
        position: absolute;
        z-index: 3;
        left: 8px;
        top: 8px;
        padding: 4px 7px;
        border-radius: 5px;
        background: #050912ab;
        color: white;
        font-size: 10px;
    }
    .blocking {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        border-bottom: 1px solid var(--st-line);
    }
    .blocking > div {
        display: flex;
        flex-direction: column;
        text-align: center;
        color: var(--st-muted);
        font-size: 12px;
        line-height: 1.45;
        padding: 6px;
    }
    .blocking > div span,
    .blocking > div small {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }
    .blocking > div.focus {
        color: var(--st-tone);
        background: var(--st-tint);
        font-weight: 700;
    }
    .caption {
        padding: 11px 13px;
    }
    .chips {
        display: flex;
        gap: 5px;
        margin-bottom: 7px;
        flex-wrap: wrap;
    }
    .chips span {
        border: 1px solid var(--st-line);
        border-radius: 12px;
        padding: 2px 7px;
        font-size: 11px;
        color: var(--st-muted);
    }
    .caption p {
        font-size: 14px;
        line-height: 1.55;
        max-height: 6.2em;
        overflow: auto;
        overflow-wrap: anywhere;
    }
    .shot.tall {
        display: grid;
        grid-template-columns: minmax(108px, 39%) 1fr;
        grid-template-rows: min-content 1fr;
    }
    .tall .view {
        grid-row: 1/3;
        aspect-ratio: auto;
        min-height: 194px;
    }
    .tall .view > small {
        top: auto;
        bottom: 4px;
        left: 5px;
        right: 5px;
        text-align: center;
        text-wrap: balance;
    }
    .tall .blocking > div {
        padding: 6px 2px;
    }
    .tall .caption {
        padding: 11px;
        align-self: center;
    }
    .tall .caption p {
        max-height: 7.75em;
    }
    .caption b {
        margin-right: 6px;
    }
</style>
