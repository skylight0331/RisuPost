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
    import { actionFor, bubbleFor, emoteKindFromBubble } from 'src/ts/story/performance'
    import { findAsset, resolveName, actorDisplayName, type Library, type Standing } from 'src/ts/story/vnCast'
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
        speaking = false,
        paused = false,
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
        speaking?: boolean
        paused?: boolean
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
    const lastFaces = new Map<string, string>()
    const figureNodes = new Map<string, HTMLElement>()
    function trackFigure(node: HTMLElement, actorName: string) {
        figureNodes.set(actorName, node)
        return {
            destroy() {
                if (figureNodes.get(actorName) === node) figureNodes.delete(actorName)
            }
        }
    }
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

    // Trigger subtle expression-breath via WAAPI without remounting PortraitArt
    // (preserving 250ms 2D/WebGL crossfade, EyeInset snapshots, and WebGL2 contexts!)
    $effect(() => {
        if (still) return
        for (const row of cast) {
            const src = row.face?.asset ?? ''
            const prev = lastFaces.get(row.name)
            if (prev && src && prev !== src && (!row.motion || row.motion === 'none')) {
                figureNodes.get(row.name)?.animate?.(
                    [
                        { transform: 'translateY(0) scale(1)' },
                        { transform: 'translateY(-0.8%) scale(1.012)', offset: 0.4 },
                        { transform: 'translateY(0) scale(1)' }
                    ],
                    { duration: 480, easing: 'ease-out' }
                )
            }
            if (src) lastFaces.set(row.name, src)
        }
    })

    function measure(key: string, aspect: number, bounds: Bounds) {
        const prev = dimensions[key]
        if (
            prev &&
            prev.aspect === aspect &&
            prev.bounds.top === bounds.top &&
            prev.bounds.bottom === bounds.bottom &&
            prev.bounds.left === bounds.left &&
            prev.bounds.right === bounds.right &&
            prev.bounds.center === bounds.center &&
            prev.bounds.head === bounds.head &&
            prev.bounds.opaque === bounds.opaque
        )
            return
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
        const sprite = sprites[maskId(who.name)]
        // Alpha-accurate hit test in non-touch mode: clicking transparent sprite margins
        // lets the click pass through cleanly to advance the dialogue!
        if (!zone && sprite) {
            const rect = button.getBoundingClientRect()
            if (rect.width > 0 && rect.height > 0) {
                const flip = who.profile.mirror ?? who.pose === 'left'
                const rawX = (e.clientX - rect.left) / rect.width
                const normX = flip ? 1 - rawX : rawX
                const normY = (e.clientY - rect.top) / rect.height
                if (!sprite.opaqueAt(normX, normY)) return
            }
        }
        e.stopPropagation()
        const node = button.closest<HTMLElement>('.figure') ?? button
        if (!still && config.react) {
            clearTimeout(motionTimer)
            jumped = who.name
            // Squash-and-stretch boing tap reaction
            node.animate?.(
                [
                    { transform: 'scale(1, 1) translateY(0)' },
                    { transform: 'scale(1.06, 0.94) translateY(2px)', offset: 0.16 },
                    { transform: 'scale(0.96, 1.05) translateY(-14px)', offset: 0.42 },
                    { transform: 'scale(1.02, 0.98) translateY(2px)', offset: 0.76 },
                    { transform: 'scale(1, 1) translateY(0)' }
                ],
                { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            )
            motionTimer = setTimeout(() => (jumped = ''), 440)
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
    class:faded={config.fade > 0}
    data-lens={camera}
    style:--power={config.body / 100}
    style:--energy={energy}
    style:--fade={config.fade + '%'}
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
        {@const emoteKind = !tap?.message ? emoteKindFromBubble(bubble || undefined) : undefined}
        {@const usePuppet = config.puppet && !!source && !still}
        {@const shownName = actorDisplayName(material, row.name)}
        <div
            class="stand"
            data-depth={config.camera ? row.depth : undefined}
            class:active={row.active}
            class:attention
            class:muted={!attention}
            class:blurred={blur > 0}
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
            <div
                class="orbit"
                class:sway={config.sway && !usePuppet}
                class:tilt={config.tilt && !usePuppet}
            >
                <div class="breath" class:pulse={config.breathing && !usePuppet}>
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
                            <div
                                class="figure"
                                use:trackFigure={row.name}
                                class:speaking={row.active && speaking && !still}
                                data-motion={bodyMotion}
                                class:jumped={jumped === row.name}
                            >
                                {#if source}
                                    <PortraitArt
                                        bind:this={sprites[maskId(row.name)]}
                                        name={shownName}
                                        asset={source}
                                        opt={trimSettings(config, row.profile)}
                                        strokes={masks[maskId(source)]}
                                        puppet={config.puppet}
                                        power={config.body / 100}
                                        breath={config.breathing}
                                        sway={config.sway}
                                        head={config.tilt}
                                        speaking={row.active && speaking}
                                        {still}
                                        {paused}
                                        report={(aspect, bounds) => measure(source, aspect, bounds)}
                                    />
                                {:else}
                                    <StandIn kind={row.outline} name={shownName} look={row.profile.clothes} />
                                {/if}
                                {#if !preview && !hide && config.touch}
                                    {#each areas(row, source) as area}
                                        <button
                                            class="target contact"
                                            class:marked={config.showContacts}
                                            data-touch={area.zone}
                                            aria-label={shownName + ' · ' + zoneNames[area.zone][ko ? 0 : 1]}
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
                    aria-label={shownName + ' · ' + t('반응 보기', 'React')}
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
                        class:emote={!!emoteKind}
                        class:flip-tail={side < 0}
                        class:sentence={!!tap?.message && tap.message.length > 3}
                        data-emote={emoteKind}
                        role="status"
                        style:left={bounded(
                            hx + side * Math.min(width * gap, size.height * 0.16),
                            narrow ? 28 : 48,
                            width - (narrow ? 28 : 48)
                        ) + 'px'}
                        style:top={(tap?.message && tap.message.length > 3
                            ? Math.max(42, Math.min(height * 0.17, size.top + size.height * 0.055))
                            : Math.max(38, hy * (narrow ? 0.54 : 0.68))) + 'px'}
                    >
                        {#if emoteKind === 'sweat'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <path class="em-drop" d="M18 5C18 5 9 16 9 22.5a9 9 0 0 0 18 0C27 16 18 5 18 5Z" fill="#5cc8ff" stroke="#1b6fa8" stroke-width="2" />
                                <path d="M14.5 22a3.5 3.5 0 0 1 1.5-4" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none" />
                            </svg>
                        {:else if emoteKind === 'exclaim'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <g class="em-pop">
                                    <rect x="15" y="5" width="6" height="17" rx="3" fill="#ff5468" />
                                    <circle cx="18" cy="28" r="3.4" fill="#ff5468" />
                                </g>
                            </svg>
                        {:else if emoteKind === 'question'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <g class="em-sway">
                                    <path d="M12.5 13.5a5.5 5.5 0 1 1 8.5 4.6c-1.8 1.2-3 2.3-3 4.4" stroke="#3b82f6" stroke-width="4" stroke-linecap="round" fill="none" />
                                    <circle cx="18" cy="28.5" r="2.8" fill="#3b82f6" />
                                </g>
                            </svg>
                        {:else if emoteKind === 'anger'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <g class="em-pulse" stroke="#ef4444" stroke-width="3.2" stroke-linecap="round" fill="none">
                                    <path d="M14 7c0 4-3 7-7 7" />
                                    <path d="M22 7c0 4 3 7 7 7" />
                                    <path d="M14 29c0-4-3-7-7-7" />
                                    <path d="M22 29c0-4 3-7 7-7" />
                                </g>
                            </svg>
                        {:else if emoteKind === 'heart'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <path class="em-float" d="M18 30s-11-6.8-11-15a6.5 6.5 0 0 1 11-4.5A6.5 6.5 0 0 1 29 15c0 8.2-11 15-11 15Z" fill="#ff6b9d" />
                            </svg>
                        {:else if emoteKind === 'music'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <g class="em-sway" fill="#f59e0b">
                                    <path d="M15 24V10l12-3v14" stroke="#f59e0b" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none" />
                                    <ellipse cx="12" cy="25" rx="4" ry="3" />
                                    <ellipse cx="24" cy="22" rx="4" ry="3" />
                                </g>
                            </svg>
                        {:else if emoteKind === 'silence'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <circle class="em-dot d1" cx="10" cy="18" r="3" fill="#64748b" />
                                <circle class="em-dot d2" cx="18" cy="18" r="3" fill="#64748b" />
                                <circle class="em-dot d3" cx="26" cy="18" r="3" fill="#64748b" />
                            </svg>
                        {:else if emoteKind === 'idea'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <g class="em-pulse">
                                    <path d="M18 7a8 8 0 0 0-5 14.2V24h10v-2.8A8 8 0 0 0 18 7Z" fill="#fbbf24" stroke="#d97706" stroke-width="1.8" />
                                    <rect x="14" y="26" width="8" height="3" rx="1.5" fill="#92400e" />
                                </g>
                            </svg>
                        {:else if emoteKind === 'gloom'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <g class="em-drop" stroke="#6366f1" stroke-width="3" stroke-linecap="round">
                                    <line x1="11" y1="7" x2="11" y2="28" />
                                    <line x1="18" y1="5" x2="18" y2="30" />
                                    <line x1="25" y1="9" x2="25" y2="26" />
                                </g>
                            </svg>
                        {:else if emoteKind === 'sparkle'}
                            <svg viewBox="0 0 36 36" aria-hidden="true">
                                <path class="em-pulse" d="M18 4l3.2 10.8L32 18l-10.8 3.2L18 32l-3.2-10.8L4 18l10.8-3.2Z" fill="#fbbf24" />
                            </svg>
                        {:else}
                            {bubble}
                        {/if}
                    </span>
                {/key}
            {/if}
            {#if config.nameCard && debut && row.active && !preview}
                {#key token}<span
                        class="namecard"
                        style:left={bounded(hx, 63, width - 63) + 'px'}
                        style:top={Math.min(height * 0.56, hy + height * 0.21) + 'px'}>{shownName}</span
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
        contain: layout style paint;
        --roll: 0deg;
        --drift: 0%;
    }
    .cast-field.faded {
        mask-image: linear-gradient(to bottom, #000 0 calc(100% - var(--fade, 8%)), transparent 100%);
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
        contain: layout style;
        transition:
            top 0.36s cubic-bezier(0.2, 0.78, 0.2, 1),
            left 0.38s cubic-bezier(0.2, 0.78, 0.2, 1),
            width 0.4s cubic-bezier(0.2, 0.78, 0.2, 1),
            height 0.4s cubic-bezier(0.2, 0.78, 0.2, 1);
        isolation: isolate;
        animation: cast-enter 0.42s cubic-bezier(0.2, 0.85, 0.3, 1) both;
    }
    .still .stand {
        animation: none;
    }
    @keyframes cast-enter {
        from {
            opacity: 0;
            translate: 0 2.5%;
        }
    }
    .stand.attention {
        z-index: 2;
    }
    .stand[data-depth='back'] {
        z-index: 0;
    }
    .stand[data-depth='front'] {
        z-index: 3;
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
        scale: var(--flip) 1;
        transform-origin: 50% 50%;
    }
    .stand.blurred .figure {
        filter: blur(var(--blur));
    }
    .figure.speaking {
        animation: talk-pulse 0.55s ease-in-out infinite alternate;
    }
    @keyframes talk-pulse {
        from {
            transform: translateY(0);
        }
        to {
            transform: translateY(calc(-0.35% * max(0.4, var(--power))));
        }
    }
    .stand.muted .figure {
        filter: brightness(var(--brightness)) saturate(0.74);
        transition: filter 0.25s ease;
    }
    .stand.muted.blurred .figure {
        filter: brightness(var(--brightness)) saturate(0.74) blur(var(--blur));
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
    .cast-field:not(.still) .orbit.sway,
    .cast-field:not(.still) .orbit.tilt {
        animation: rock 5.9s ease-in-out infinite alternate;
        animation-delay: calc(-6s + var(--key) * 1.5s);
    }
    .cast-field:not(.still) .pulse {
        animation: breathe 2.4s ease-in-out infinite alternate;
        animation-delay: calc(-2s + var(--key) * 0.4s);
    }
    .bubble,
    .namecard {
        position: absolute;
        z-index: 4;
        transform: translate(-50%, -50%);
        font-weight: 700;
        background: #fffdf8;
        color: #251e2b;
        line-height: 1.38;
        border-radius: 20px 18px 19px 4px;
        padding: 7px 14px;
        box-shadow: 0 5px 18px #100a1b55;
        font-size: clamp(18px, 2.6vw, 31px);
        animation: pop 1.9s cubic-bezier(0.18, 1.3, 0.35, 1) both;
    }
    .bubble.emote {
        width: clamp(44px, 5vw, 56px);
        height: clamp(44px, 5vw, 56px);
        padding: 7px;
        display: grid;
        place-items: center;
        border-radius: 50% 50% 50% 10px;
        border: 2px solid #ffffff;
    }
    .bubble.emote.flip-tail {
        border-radius: 50% 50% 10px 50%;
    }
    .bubble.emote svg {
        width: 100%;
        height: 100%;
        overflow: visible;
    }
    .bubble.emote[data-emote='anger'] {
        box-shadow: 0 5px 20px #ef444455;
    }
    .bubble.emote[data-emote='heart'] {
        box-shadow: 0 5px 20px #ff6b9d55;
    }
    .bubble.emote[data-emote='idea'],
    .bubble.emote[data-emote='sparkle'] {
        box-shadow: 0 5px 20px #fbbf2455;
    }
    .bubble.emote[data-emote='gloom'] {
        background: #eef0ff;
        box-shadow: 0 5px 20px #6366f155;
    }
    .em-drop {
        animation: em-drop 0.9s ease-in-out infinite alternate;
    }
    .em-pop {
        transform-origin: center;
        animation: em-pop 0.45s cubic-bezier(0.2, 1.5, 0.4, 1) both;
    }
    .em-sway {
        transform-origin: center bottom;
        animation: em-sway 0.9s ease-in-out infinite alternate;
    }
    .em-pulse {
        transform-origin: center;
        animation: em-pulse 0.7s ease-in-out infinite alternate;
    }
    .em-float {
        transform-origin: center;
        animation: em-float 0.85s ease-in-out infinite alternate;
    }
    .em-dot {
        animation: em-dot 1.2s ease-in-out infinite;
    }
    .em-dot.d2 {
        animation-delay: 0.2s;
    }
    .em-dot.d3 {
        animation-delay: 0.4s;
    }
    @keyframes em-drop {
        from {
            transform: translateY(-1.5px);
        }
        to {
            transform: translateY(2.5px);
        }
    }
    @keyframes em-pop {
        from {
            transform: scale(0.4);
        }
        to {
            transform: scale(1);
        }
    }
    @keyframes em-sway {
        from {
            transform: rotate(-8deg);
        }
        to {
            transform: rotate(8deg);
        }
    }
    @keyframes em-pulse {
        from {
            transform: scale(0.92);
        }
        to {
            transform: scale(1.1);
        }
    }
    @keyframes em-float {
        from {
            transform: translateY(1.5px) scale(0.95);
        }
        to {
            transform: translateY(-2.5px) scale(1.06);
        }
    }
    @keyframes em-dot {
        0%,
        80%,
        100% {
            opacity: 0.25;
            transform: translateY(0);
        }
        40% {
            opacity: 1;
            transform: translateY(-2px);
        }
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
    .still :is(.bubble, .namecard, .figure) {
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
            scale: 0.55;
        }
        14%,
        78% {
            opacity: 1;
            scale: 1;
        }
        100% {
            opacity: 0;
            translate: 0 -11px;
        }
    }
</style>
