<script lang="ts">
    import { standingPose } from 'src/ts/story/stagePose'
    import EyeInset from './EyeInset.svelte'
    import { reactionsFor } from 'src/ts/story/stageReplies'
    import { onDestroy } from 'svelte'
    import { perform, lens } from 'src/ts/story/stageActing'
    import { leaving } from 'src/ts/story/stageVocabulary'
    import { lastCue } from 'src/ts/story/cueTiming'
    import { placement, maskId, frameBounds, trimSettings, bounded, type Bounds } from 'src/ts/story/matte'
    import type { StageSettings, MarkStroke } from 'src/ts/story/stageSettings'
    import type { StageOverride, Zone } from 'src/ts/story/novel'
    import { actionFor, bubbleFor } from 'src/ts/story/performance'
    import { findAsset, resolveName, type Library, type Standing } from 'src/ts/story/vnCast'
    import { contacts, contactStyle, zoneNames, silhouetteBounds } from 'src/ts/story/touchRegions'
    import PortraitArt from './PortraitArt.svelte'
    import StandIn from './StandIn.svelte'
    let {
        ko,
        config,
        cast,
        material,
        token,
        text,
        cue,
        still,
        hide,
        poses,
        masks = {},
        debut,
        preview = false,
        reached = 0,
        lensCue = { key: '', camera: 'still', power: 0 }
    }: {
        ko: boolean
        config: StageSettings
        cast: Standing[]
        material: Library
        token: string
        text: string
        cue: StageOverride
        poses?: ReadonlyMap<string, StageOverride['motion']>
        still: boolean
        hide: boolean
        masks?: Record<string, MarkStroke[]>
        debut?: boolean
        preview?: boolean
        reached?: number
        lensCue?: Parameters<typeof lens>[1]
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let width = $state(0),
        height = $state(0)
    let dimensions = $state.raw<Record<string, { aspect: number; bounds: Bounds }>>({})
    let poked = $state<{ who: string; key: string; message: string; face?: string }>()
    let timer: ReturnType<typeof setTimeout>
    let motionTimer: ReturnType<typeof setTimeout>
    let count = 0
    let jumped = $state('')
    const taps = new Set<string>()
    const camera = $derived(config.camera ? cue.camera : 'still')
    const energy = $derived(!still ? config.effects / 100 : 0)
    const zoom = $derived(
        1 +
            ((camera === 'near'
                ? 0.25
                : camera === 'far'
                  ? -0.14
                  : camera === 'close'
                    ? 0.57
                    : camera === 'push'
                      ? 0.32
                      : camera === 'punch'
                        ? 0.45
                        : 0) *
                config.effects) /
                100
    )
    const sprites = $state<Record<string, ReturnType<typeof PortraitArt>>>({})
    const primary = $derived(cast.find((c) => c.active))
    const focus = $derived(
        (config.camera && cue.focus && cast.find((c) => c.name === cue.focus)) ||
            (camera === 'rack' && cast.find((c) => !c.active)) ||
            primary
    )
    const closeUp = $derived.by(() => {
        if (!config.camera || !energy || hide || preview || cue.accent !== 'inset') return
        const target = cue.events?.findLast((e) => e.at <= reached && e.accent)?.target
        const actor = target ? cast.find((c) => c.name === resolveName(target, material)) : (focus ?? primary)
        const asset = actor?.face?.asset
        if (!asset || poses?.get(actor.name) === 'silhouette' || leaving(actor.motion)) return
        const source = sprites[maskId(actor.name)]?.snapshot()
        if (source)
            return {
                source,
                asset,
                actor: actor.name,
                profile: actor.profile,
                mirror: actor.profile.mirror ?? actor.pose === 'left',
                bounds: dimensions[asset]?.bounds ?? frameBounds
            }
    })
    const mentioned = $derived(cast.find((c) => text.includes(c.name)))
    function measure(key: string, aspect: number, bounds: Bounds) {
        dimensions = { ...dimensions, [key]: { aspect, bounds } }
    }
    function place(row: Standing, source: string) {
        const flip = row.profile.mirror ?? row.pose === 'left'
        const old = dimensions[source] ?? {
            aspect: row.face?.asset ? 0.73 : 400 / 740,
            bounds: row.face ? frameBounds : silhouetteBounds
        }
        const scale = config.camera && row.depth === 'front' ? 1.17 : config.camera && row.depth === 'back' ? 0.8 : 1
        const d = placement(
            width,
            height,
            old.aspect,
            old.bounds,
            row.profile,
            config,
            row.side,
            row.active,
            cast.length,
            flip,
            zoom * scale
        )
        return { ...d, flip }
    }
    function areas(who: Standing, source: string) {
        const rect = dimensions[source]
        return contacts(
            who.profile,
            source,
            rect?.bounds ?? (source ? frameBounds : silhouetteBounds),
            rect?.aspect ?? (source ? 0.73 : 400 / 740)
        )
    }
    function press(e: MouseEvent, who: Standing, zone?: Zone) {
        if (hide || preview) return
        const button = e.currentTarget as HTMLElement
        const node = button.closest<HTMLElement>('.figure') ?? button
        if (!still && config.react) {
            clearTimeout(motionTimer)
            jumped = who.name
            node.animate?.(
                [
                    { translate: '0 0' },
                    { translate: '0 -13px', offset: 0.32 },
                    { translate: '0 2px', offset: 0.82 },
                    { translate: '0 0' }
                ],
                { duration: 260 }
            )
            motionTimer = setTimeout(() => (jumped = ''), 290)
        }
        if (!config.touch || !zone) return
        const key = JSON.stringify([token, who.name, zone])
        const reply = reactionsFor(cue, who.name, who.active)[zone]
        const line = (taps.has(key) && reply?.again) || reply?.first
        const message = line || who.bubble || { head: '…?', face: '?!', shoulder: '!', hands: '…' }[zone]
        taps.add(key)
        clearTimeout(timer)
        poked = { who: who.name, key: token, message, face: reply?.face }
        const guard = ++count
        timer = setTimeout(
            () => {
                if (guard === count) poked = undefined
            },
            Math.max(2100, Math.min(6700, message.length * 94))
        )
    }
    onDestroy(() => {
        clearTimeout(timer)
        clearTimeout(motionTimer)
    })
</script>

<div
    class="cast-field"
    use:lens={lensCue}
    bind:clientWidth={width}
    bind:clientHeight={height}
    class:preview
    class:still
    data-lens={camera}
    style:--power={config.body / 100}
    style:--energy={energy}
>
    {#each cast as row (row.name)}
        {@const tap = poked?.key === token && poked?.who === row.name ? poked : undefined}
        {@const face = tap?.face ? (findAsset(material, row.name, tap.face) ?? row.face) : row.face}
        {@const source = face?.asset ?? ''}
        {@const size = place(row, source)}
        {@const attention = !focus || row === focus}
        {@const blur = attention
            ? 0
            : config.listenBlur +
              (camera === 'near' ||
              camera === 'focus' ||
              camera === 'rack' ||
              camera === 'close' ||
              (config.camera && row.depth && focus?.depth !== row.depth)
                  ? config.depthBlur
                  : 0)}
        {@const bodyMotion =
            config.gestures || leaving(row.motion)
                ? (row.motion ?? (row.active || (!primary && row === mentioned) ? actionFor(text) : 'none'))
                : 'none'}
        {@const pose = config.gestures ? (poses?.get(row.name) ?? bodyMotion) : undefined}
        {@const actorKey = token + '/' + lastCue(cue, reached, 'motion', row.name, primary?.name)}
        {@const bubble = tap?.message || (config.bubbles && (row.bubble ?? (row.active ? bubbleFor(text) : '')))}
        <div
            class="stand"
            data-depth={config.camera ? row.depth : undefined}
            class:active={row.active}
            class:attention
            class:muted={!attention}
            class:exit={leaving(bodyMotion)}
            inert={leaving(bodyMotion)}
            class:opaque={dimensions[source]?.bounds.opaque}
            style:width={size.width + 'px'}
            style:height={size.height + 'px'}
            style:left={size.left + 'px'}
            style:top={size.top + 'px'}
            style:--brightness={attention ? 1 : config.inactive / 100}
            style:--blur={blur + 'px'}
            style:--fade={config.fade + '%'}
            style:--flip={size.flip ? -1 : 1}
            style:--key={row.side}
            data-name={row.name}
        >
            <div class="orbit" class:sway={config.sway} class:tilt={config.tilt}>
                <div class="breath" class:pulse={config.breathing}>
                    <div
                        class="stance"
                        data-pose={pose}
                        style:transform={standingPose(pose, bodyMotion, row.side, energy)}
                    >
                        <div
                            class="gesture"
                            use:perform={{
                                key: actorKey,
                                motion: bodyMotion,
                                side: row.side,
                                power: config.gestures ? energy : 0
                            }}
                        >
                            <div class="figure" data-motion={bodyMotion} class:jumped={jumped === row.name}>
                                {#if source}
                                    <PortraitArt
                                        bind:this={sprites[maskId(row.name)]}
                                        name={row.name}
                                        asset={source}
                                        opt={trimSettings(config, row.profile)}
                                        strokes={masks[maskId(source)]}
                                        report={(aspect, bounds) => measure(source, aspect, bounds)}
                                    />
                                {:else}
                                    <StandIn kind={row.outline} name={row.name} look={row.profile.clothes} />
                                {/if}
                                {#if !preview && !hide && config.touch}
                                    {#each areas(row, source) as area}
                                        <button
                                            class="target contact"
                                            class:marked={config.showContacts}
                                            data-touch={area.zone}
                                            aria-label={row.name + ' · ' + zoneNames[area.zone][ko ? 0 : 1]}
                                            style={contactStyle(area)}
                                            onclick={(e) => press(e, row, area.zone)}
                                        ></button>
                                    {/each}
                                {/if}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            {#if !preview && !hide && !config.touch && config.react}
                <button
                    class="target"
                    aria-label={row.name + ' · ' + t('반응 보기', 'React')}
                    onclick={(e) => press(e, row)}
                    style:clip-path={'inset(0 ' + (source ? '8%' : '14%') + ' 0)'}
                ></button>
            {/if}
        </div>
        {#if !hide}
            {@const hx = size.left + size.center}
            {@const hy = size.top + size.head}
            {@const narrow = width < height * 0.86 && cast.length > 1}
            {@const side = cast.length > 2 && narrow ? row.side || 1 : hx > width * 0.52 ? -1 : 1}
            {@const gap = narrow ? (cast.length === 2 ? 0.143 : 0.088) : 0.25}
            {#if !leaving(bodyMotion) && bubble}
                {#key token + row.name + bubble + lastCue(cue, reached, 'bubble', row.name, primary?.name)}
                    <span
                        class="bubble"
                        class:sentence={!!tap?.message && tap.message.length > 3}
                        role="status"
                        style:left={bounded(
                            hx + side * Math.min(width * gap, size.height * 0.16),
                            narrow ? 23 : 44,
                            width - (narrow ? 23 : 44)
                        ) + 'px'}
                        style:top={(tap?.message && tap.message.length > 3
                            ? Math.max(42, Math.min(height * 0.17, size.top + size.height * 0.055))
                            : Math.max(34, hy * (narrow ? 0.54 : 0.68))) + 'px'}>{bubble}</span
                    >
                {/key}
            {/if}
            {#if config.nameCard && debut && row.active && !preview}
                {#key token}<span
                        class="namecard"
                        style:left={bounded(hx, 63, width - 63) + 'px'}
                        style:top={Math.min(height * 0.56, hy + height * 0.21) + 'px'}>{row.name}</span
                    >{/key}
            {/if}
        {/if}
    {/each}
    {#if closeUp}
        {#key token + '/' + lastCue(cue, reached, 'accent')}
            <EyeInset {...closeUp} />
        {/key}
    {/if}
</div>

<style>
    .cast-field {
        position: absolute;
        inset: 0;
        z-index: -1;
        isolation: isolate;
        pointer-events: none;
        overflow: hidden;
        --roll: 0deg;
        --drift: 0%;
    }
    .cast-field.preview {
        z-index: 0;
    }
    .stand,
    .orbit,
    .breath,
    .stance,
    .gesture,
    .figure {
        position: absolute;
        inset: 0;
    }
    .stand {
        inset: auto;
        transition:
            top 0.36s ease,
            left 0.38s ease,
            width 0.4s,
            height 0.4s;
        isolation: isolate;
    }
    .stand.attention {
        z-index: 1;
    }
    .stand[data-depth='back'] {
        z-index: 0;
    }
    .stand[data-depth='front'] {
        z-index: 2;
    }
    .stance,
    .gesture {
        transform-origin: center 78%;
    }
    .stand .stance[data-pose='comm'] .figure {
        filter: grayscale(1) sepia(0.95) hue-rotate(136deg) saturate(2.6) brightness(1.09)
            drop-shadow(0 0 5px #79e4fa75);
        mask-image:
            linear-gradient(to bottom, #000 0 64%, transparent 98%),
            repeating-linear-gradient(transparent 0 1px, #000 1.4px 4.8px);
        mask-composite: intersect;
        opacity: 0.9;
    }
    .cast-field:not(.still) .stance[data-pose='comm'] .figure {
        animation: scan 2.36s linear infinite;
    }
    @keyframes scan {
        from {
            mask-position:
                0 0,
                0 0;
        }
        to {
            mask-position:
                0 0,
                0 9.6px;
        }
    }
    .stand .stance[data-pose='silhouette'] .figure {
        filter: brightness(0.09) saturate(0) drop-shadow(0 0 3px #ded7ff46);
    }
    .cast-field:not(.still)[data-lens='push'] .stand {
        transition-duration: 1.8s;
    }
    .cast-field:not(.still)[data-lens='punch'] .stand {
        transition-duration: 0.18s;
    }
    .stand.opaque .figure {
        border-radius: 8px;
        overflow: hidden;
    }
    .stand button.target {
        display: block;
        position: absolute;
        inset: 0;
        padding: 0;
        margin: 0;
        width: 100%;
        height: 100%;
        pointer-events: auto;
        cursor: pointer;
        border: 0;
        background: transparent;
        box-shadow: none;
        color: inherit;
        outline-offset: -5px;
    }
    .stand button.contact {
        inset: auto;
        border-radius: 22%;
        min-width: 0;
        min-height: 0;
    }
    .stand button.contact:is(:focus-visible, .marked) {
        box-shadow:
            inset 0 0 0 1.6px #fff9,
            0 0 0 1.5px #17162187;
        background: #eddff814;
    }
    .stand button.contact.marked:after {
        content: '';
        display: block;
        position: absolute;
        left: 50%;
        top: 50%;
        width: 7px;
        height: 7px;
        transform: translate(-50%, -50%);
        background: white;
        box-shadow: 0 1px 3px #17152590;
        border-radius: 50%;
    }
    .stand.exit button.target {
        pointer-events: none;
    }
    .figure {
        filter: brightness(var(--brightness)) blur(var(--blur));
        transition: filter 0.25s;
        scale: var(--flip) 1;
        transform-origin: 50% 50%;
        mask-image: linear-gradient(to bottom, #000 0 calc(100% - var(--fade)), transparent 100%);
    }
    .stand.muted .figure {
        filter: brightness(var(--brightness)) saturate(0.79) blur(var(--blur));
    }
    .orbit,
    .breath {
        transform-origin: center 80%;
    }
    .tilt {
        --roll: 0.56deg;
    }
    .sway {
        --drift: 1.1%;
    }
    .cast-field:not(.still) .orbit {
        animation: rock 5.9s ease-in-out infinite alternate;
        animation-delay: calc(-6s + var(--key) * 1.5s);
    }
    .cast-field:not(.still) .pulse {
        animation: breathe 2.1s ease-in-out infinite alternate;
        animation-delay: calc(-2s + var(--key) * 0.4s);
    }
    .bubble,
    .namecard {
        position: absolute;
        z-index: 3;
        transform: translate(-50%, -50%);
        font-weight: 700;
        background: #fff8ee;
        color: #251e2b;
        line-height: 1.38;
        border-radius: 20px 18px 19px 4px;
        padding: 7px 14px;
        box-shadow: 0 3px 15px #100a1b44;
        font-size: clamp(18px, 2.6vw, 31px);
        animation: pop 2.3s ease-out both;
    }
    .bubble.sentence {
        font-size: 15px;
        max-width: min(230px, 53%);
        left: 50% !important;
        min-width: 9em;
        animation: none;
        overflow-wrap: anywhere;
    }
    .namecard {
        border-radius: 3px;
        color: white;
        font-size: 17px;
        padding: 8px 26px;
        background: #191224dd;
        letter-spacing: 0.12em;
        border-left: 3px solid var(--vn-accent);
    }
    .still :is(.bubble, .namecard) {
        animation: none;
    }
    .still .stand,
    .still .figure {
        transition: none;
    }
    @keyframes rock {
        0% {
            transform: translateX(calc(var(--drift) * var(--power) * -1)) rotate(calc(var(--roll) * var(--power) * -1));
        }
        100% {
            transform: translateX(calc(var(--drift) * var(--power))) rotate(calc(var(--roll) * var(--power)));
        }
    }
    @keyframes breathe {
        100% {
            transform: scaleY(calc(1 + 0.016 * var(--power)));
        }
    }
    @keyframes pop {
        0% {
            opacity: 0;
            scale: 0.75;
        }
        12%,
        75% {
            opacity: 1;
            scale: 1;
        }
        100% {
            opacity: 0;
            translate: 0 -13px;
        }
    }
</style>
