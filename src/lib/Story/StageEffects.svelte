<script lang="ts">
    import { schools } from 'src/ts/story/performance'
    import type { StageSettings, SpellKind } from 'src/ts/story/stageSettings'
    import type { StageOverride } from 'src/ts/story/novel'
    let {
        cue,
        config,
        token,
        skill,
        still
    }: { cue: StageOverride; config: StageSettings; token: string; skill: SpellKind; still: boolean } = $props()
    const lighting = $derived(config.camera && cue.light)
    const look = $derived(skill && config.spellFx && config.spells ? config.spellLooks[skill] : 'off')
    const art = $derived(look && look !== 'off' && config.spellStrength > 0)
    const seed = $derived([...token].reduce((a, b) => a + b.charCodeAt(0), 0))
    const ink = $derived(config.spellColor === 'gold' ? '#ffde93' : schools[skill]?.[2])
</script>

{#if lighting}
    <div aria-hidden="true" class="lighting" data-light={lighting} style:opacity={config.effects / 100}></div>
{/if}
{#if art && !still}
    {#key token}
        <div
            aria-hidden="true"
            class="spell"
            data-look={look}
            style:--color={ink}
            style:--pace={100 / config.spellSpeed + 's'}
            style:--amount={config.spellStrength / 100}
        >
            {#if look === 'halo'}
                {#each [0, 1, 2] as r}<i style:--step={r}></i>{/each}
            {:else if look !== 'mist'}
                {#each Array(22) as _, i}
                    <i
                        style:--step={i}
                        style:--dx={((i * 311 + seed) % 104) + '%'}
                        style:--dy={((i * i * 193 + seed) % 98) + '%'}
                        style:--delay={((i * 193) % 811) / 1000}
                        style:--detail={1 + (i % 4) * 0.4}
                    ></i>
                {/each}
            {/if}
        </div>
    {/key}
{/if}

<style>
    .lighting,
    .spell {
        position: absolute;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
        z-index: -1;
        contain: strict;
    }
    [data-light='dusk'] {
        background: linear-gradient(135deg, #ffc16275, #e0634322 52%, #c04a7c47);
        mix-blend-mode: soft-light;
    }
    [data-light='moon'] {
        background: linear-gradient(145deg, #648bdc40, #09265a75);
        mix-blend-mode: multiply;
    }
    [data-light='day'] {
        background: radial-gradient(ellipse at 82% -20%, #fff9df88, transparent 71%);
        mix-blend-mode: screen;
    }
    [data-light='dream'] {
        background: linear-gradient(40deg, #c785cb48, #a7f6f738);
        mix-blend-mode: screen;
    }
    [data-light='danger'] {
        box-shadow: inset 0 0 16vmin #c63240a8;
        background: #dc372015;
    }
    [data-light='memory'] {
        background: #c2937257;
        backdrop-filter: sepia(0.72) contrast(0.78);
    }
    [data-light='spot'] {
        background: radial-gradient(ellipse at 50% 34%, #fff1c858 3%, transparent 22%, #080417b1 63%, #03030b 98%);
    }
    [data-light='noir'] {
        backdrop-filter: grayscale(1) contrast(1.25);
        background: linear-gradient(24deg, #05071757, transparent 72%);
    }
    [data-light='silhouette'] {
        backdrop-filter: brightness(0.57) contrast(1.8);
        background: radial-gradient(ellipse at top, #fff7d740, transparent 78%);
    }
    [data-light='dark'] {
        background: radial-gradient(ellipse, #08071335, #05050d 88%);
    }
    .spell {
        animation: screen ease-out both;
        animation-duration: calc(var(--pace) * 2.3);
        mix-blend-mode: screen;
    }
    i {
        position: absolute;
        display: block;
        top: var(--dy);
        left: var(--dx);
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: radial-gradient(circle, #fff 20%, var(--color) 65%, transparent 100%);
        opacity: 0;
        will-change: transform, opacity;
        animation: stars calc(var(--pace) * 1.5) both;
        animation-delay: calc(var(--delay) * var(--pace));
    }
    [data-look='rain'] i {
        height: 8%;
        width: 1px;
        animation-name: rain;
    }
    [data-look='burst'] i {
        top: 43%;
        left: 50%;
        rotate: calc(var(--step) * 10.58deg);
        width: 22vmin;
        background: linear-gradient(90deg, transparent, var(--color));
        animation-name: burst;
        animation-duration: calc(var(--pace) * 0.84);
    }
    [data-look='stars'] i {
        clip-path: polygon(50% 0, 60% 38%, 100% 50%, 60% 61%, 50% 100%, 39% 60%, 0 50%, 38% 39%);
        height: 12px;
        width: 12px;
    }
    [data-look='halo'] i {
        top: 44%;
        left: 50%;
        width: 60vmin;
        height: 60vmin;
        background: none;
        border: 2px solid var(--color);
        border-radius: 50%;
        animation: halo calc(var(--pace) * 1.6) both;
        animation-delay: calc(var(--step) * var(--pace) * 0.2);
    }
    [data-look='mist'] {
        background: radial-gradient(ellipse at 45% 112%, var(--color), transparent 62%);
    }
    @keyframes screen {
        0%,
        100% {
            opacity: 0;
        }
        14%,
        66% {
            opacity: var(--amount);
        }
    }
    @keyframes rain {
        0% {
            opacity: 0;
            transform: translate(5vw, -45vh) rotate(12deg);
        }
        35% {
            opacity: 0.7;
        }
        100% {
            transform: translate(-11vw, 45vh) rotate(12deg);
        }
    }
    @keyframes stars {
        0% {
            opacity: 0;
            transform: translateY(0) scale(0.3);
        }
        40% {
            opacity: 0.87;
            scale: var(--detail);
        }
        100% {
            transform: translateY(-15vh);
            opacity: 0;
        }
    }
    @keyframes burst {
        0% {
            transform: translateX(5vmin) scaleX(0.3);
        }
        25% {
            opacity: 0.94;
        }
        100% {
            transform: translateX(59vmin);
            opacity: 0;
        }
    }
    @keyframes halo {
        0% {
            transform: translate(-50%, -50%) scale(0.55);
        }
        25% {
            opacity: 0.86;
        }
        100% {
            transform: translate(-50%, -50%) scale(1.8);
            opacity: 0;
        }
    }
</style>
