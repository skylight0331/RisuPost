<script lang="ts">
    import type { StageOverride } from 'src/ts/story/novel'
    import { lastCue } from 'src/ts/story/cueTiming'
    let {
        cue,
        token,
        reached,
        power,
        paused
    }: {
        cue: StageOverride
        token: string
        reached: number
        power: number
        paused: boolean
    } = $props()
    const count = $derived(cue.foreground === 'rain' ? 24 : cue.foreground === 'petals' ? 14 : 16)
</script>

{#if power > 0}
    <div class="film" aria-hidden="true" class:paused style:--amount={power}>
        {#if cue.foreground && cue.foreground !== 'none'}
            <div class="air" data-foreground={cue.foreground}>
                {#each Array(count) as _, i}
                    <i
                        style:--x={((i * 71 + 16) % 119) - 8 + '%'}
                        style:--turn={((i * 379) % 360) + 'deg'}
                        style:--wind={((i * 83) % 30) - 13 + 'vw'}
                        style:--gap={((i * 463) % 100) / 100}
                        style:--rate={0.67 + ((i * 391) % 81) / 100}
                        style:--size={0.6 + ((i * 619) % 83) / 79}
                    ></i>
                {/each}
            </div>
        {/if}
        {#if cue.accent && cue.accent !== 'none'}
            {#key token + '/' + lastCue(cue, reached, 'accent')}
                <div class="accent" data-accent={cue.accent}>
                    {#if cue.accent === 'shatter'}
                        <svg viewBox="0 0 530 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                            <path
                                d="M0 36 176 99 189 118 223 123 255 159 269 166 295 136 309 135 381 61 457 0M255 159 253 116 207 0M269 166 261 157 158 182 141 202 0 239M269 166 179 263 167 283 163 322M269 166 311 188 334 226 480 320M269 166 422 133 449 151 530 143M209 130 180 173 194 194 224 214 282 230 309 188 304 156 286 132 251 118 223 123Z"
                            />
                        </svg>
                    {/if}
                </div>
            {/key}
        {/if}
        {#if cue.transition && cue.transition !== 'none'}
            {#key token + '/' + lastCue(cue, reached, 'transition')}
                <div class="change" data-transition={cue.transition}><b></b><b></b></div>
            {/key}
        {/if}
    </div>
{/if}

<style>
    .film,
    .film div,
    .change b,
    .accent svg {
        position: absolute;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
    }
    .film {
        z-index: -1;
        opacity: var(--amount);
        isolation: isolate;
        contain: strict;
    }
    .air i {
        position: absolute;
        top: -9%;
        left: var(--x);
        height: 5px;
        width: 5px;
        display: block;
        background: #fffcf6;
        border-radius: 50%;
        scale: var(--size);
        rotate: var(--turn);
        will-change: transform, opacity;
        animation: drift calc(var(--rate) * var(--travel)) linear infinite;
        animation-delay: calc(var(--travel) * var(--rate) * var(--gap) * -1);
    }
    .air {
        --travel: 7.4s;
    }
    [data-foreground='snow'] i {
        background: radial-gradient(circle, #ffffff 35%, #edfbff88 70%, transparent 100%);
        width: 7px;
        height: 7px;
    }
    [data-foreground='petals'] i {
        width: 12px;
        height: 7px;
        border-radius: 40% 10% 60% 14%;
        background: linear-gradient(43deg, #ed8eac, #fff3ee);
    }
    [data-foreground='rain'] {
        --travel: 0.87s;
    }
    [data-foreground='rain'] i {
        height: 7.3%;
        width: 1px;
        background: linear-gradient(transparent, #d3f3ff);
        animation-name: rain;
        rotate: 12deg;
        scale: 1;
    }
    [data-foreground='embers'] {
        --travel: 4.8s;
    }
    [data-foreground='embers'] i {
        width: 5px;
        height: 8px;
        background: radial-gradient(circle, #fff0d4 35%, #fd6639aa 75%, transparent 100%);
        animation-name: rise;
    }
    [data-foreground='dust'] {
        --travel: 15s;
    }
    [data-foreground='dust'] i {
        width: 5px;
        height: 5px;
        background: radial-gradient(circle, #fff2cbcc 35%, #ffe3c366 75%, transparent 100%);
        animation-name: rise;
    }
    .change {
        animation: end 0.82s both;
    }
    .change b {
        background: #100e16;
        animation: reveal 0.75s ease-in-out both;
    }
    .change b + b {
        display: none;
    }
    [data-transition='white'] b {
        background: #fff8dc;
        opacity: 0.36;
    }
    [data-transition='blink'] b,
    [data-transition='curtain'] b {
        animation-name: up;
    }
    [data-transition='blink'] b + b,
    [data-transition='curtain'] b + b {
        animation-name: down;
        display: block;
    }
    [data-transition='curtain'] b {
        animation-name: left;
    }
    [data-transition='curtain'] b + b {
        animation-name: right;
    }
    [data-transition='iris'] b {
        border-radius: 50%;
        box-shadow: 0 0 0 120vmax #100e16;
        background: none;
        animation-name: iris;
    }
    [data-transition='wipeLeft'] b {
        animation-name: wipe;
    }
    [data-transition='wipeRight'] b {
        animation-name: wipe;
        scale: -1 1;
    }
    [data-transition='blinds'] b {
        mask-image: repeating-linear-gradient(0deg, black 0 8.1%, transparent 8.1% 8.33%);
        animation-name: blinds;
    }
    [data-transition='break'] b {
        clip-path: polygon(0 30%, 100% 10%, 100% 70%, 0 90%);
        border-inline: 8px solid var(--vn-accent);
        animation-name: slide;
    }
    .accent {
        animation: accent 0.68s both;
    }
    [data-accent='lines'] {
        background: repeating-conic-gradient(
            from 11deg at 50% 43%,
            transparent 0deg 3deg,
            #fffa 3.04deg 3.35deg,
            transparent 3.45deg 5deg,
            #fcdec376 5.21deg 6deg,
            transparent 6.03deg 11deg
        );
        mask-image: radial-gradient(ellipse at 50% 43%, transparent 26%, #000 75%);
        animation-name: rays;
    }
    [data-accent='impact'] {
        background: radial-gradient(circle, #fff3 7%, transparent 35%, #fffcccac 39%, transparent 41%);
        animation-name: rays;
    }
    [data-accent='flash'] {
        background: radial-gradient(ellipse, #fffde596, #fffcf921);
        animation-duration: 0.52s;
    }
    [data-accent='glitch'] {
        background: repeating-linear-gradient(
            transparent 0 11px,
            #0007 12px 13px,
            #3efffb76 13px 14px,
            transparent 14px 29px
        );
        clip-path: polygon(
            0 11%,
            100% 11%,
            100% 20%,
            0 20%,
            0 43%,
            100% 43%,
            100% 51%,
            0 51%,
            0 77%,
            100% 77%,
            100% 95%,
            0 95%
        );
        backdrop-filter: hue-rotate(43deg);
    }
    [data-accent='pulse'] {
        box-shadow: inset 0 0 29vmin #cb2040;
        animation: pulse 1.28s both;
    }
    [data-accent='dizzy'] {
        backdrop-filter: blur(4px);
        background: radial-gradient(ellipse, transparent 21%, #a7d3ff7a);
        animation-duration: 1.16s;
    }
    [data-accent='inset'] {
        background: linear-gradient(
            transparent 26%,
            #fff 26.2%,
            #131124d8 27%,
            transparent 32%,
            transparent 62%,
            #1d1425db 66%,
            #fff 66.6%,
            transparent 66.8%
        );
        transform: skewY(-6deg);
        animation-duration: 1.06s;
    }
    [data-accent='slash'] {
        background: linear-gradient(155deg, transparent 47%, #fbb5b7a1 49.4%, #fff 50%, transparent 51%);
        animation-name: slash;
    }
    [data-accent='damage'] {
        background: radial-gradient(ellipse at 29% 62%, transparent 38%, #8c0a2bc7);
    }
    [data-accent='shatter'] svg {
        width: 100%;
        height: 100%;
        fill: none;
        stroke: #f0fbffbd;
        stroke-width: 0.72;
        filter: drop-shadow(1px 2px 0 #24243f80);
    }
    [data-accent='quake'] {
        background: linear-gradient(0deg, #d3b49970, transparent 33%);
        animation-name: rays;
    }
    [data-accent='chroma'] {
        background: linear-gradient(90deg, #ec2f7b89, transparent 25%, transparent 75%, #0cbee59c);
        backdrop-filter: saturate(1.8);
    }
    .paused .air i {
        animation-play-state: paused;
    }
    @keyframes drift {
        0% {
            translate: 0 0;
            opacity: 0;
        }
        15%,
        83% {
            opacity: 0.89;
        }
        50% {
            translate: var(--wind) 57dvh;
            transform: rotate(160deg) scaleY(0.41);
        }
        100% {
            translate: 5vw 116dvh;
            transform: rotate(370deg);
            opacity: 0;
        }
    }
    @keyframes rain {
        from {
            translate: 13dvh -13dvh;
            opacity: 0.25;
        }
        to {
            translate: -13dvh 117dvh;
            opacity: 0.9;
        }
    }
    @keyframes rise {
        0% {
            translate: 0 115dvh;
            opacity: 0;
        }
        35% {
            opacity: 0.86;
        }
        100% {
            translate: var(--wind) -5dvh;
            opacity: 0;
        }
    }
    @keyframes end {
        90% {
            opacity: 1;
        }
        100% {
            opacity: 0;
            visibility: hidden;
        }
    }
    @keyframes reveal {
        from {
            opacity: 0.95;
        }
        to {
            opacity: 0;
        }
    }
    @keyframes iris {
        0% {
            scale: 0;
        }
        100% {
            scale: 1.6;
        }
    }
    @keyframes up {
        from {
            translate: 0 -50%;
        }
        to {
            translate: 0 -101%;
        }
    }
    @keyframes down {
        from {
            translate: 0 50%;
        }
        to {
            translate: 0 101%;
        }
    }
    @keyframes left {
        from {
            translate: -50%;
        }
        to {
            translate: -101%;
        }
    }
    @keyframes right {
        from {
            translate: 50%;
        }
        to {
            translate: 101%;
        }
    }
    @keyframes wipe {
        from {
            clip-path: polygon(0 0, 126% 0, 100% 100%, 0 100%);
        }
        to {
            clip-path: polygon(0 0, 0 0, -26% 100%, 0 100%);
        }
    }
    @keyframes blinds {
        to {
            mask-size: 100% 2%;
            opacity: 0;
        }
    }
    @keyframes slide {
        0% {
            translate: -100%;
        }
        28%,
        62% {
            translate: 0;
        }
        100% {
            translate: 100%;
        }
    }
    @keyframes accent {
        0%,
        100% {
            opacity: 0;
        }
        19% {
            opacity: 0.94;
        }
        100% {
            visibility: hidden;
        }
    }
    @keyframes rays {
        0% {
            opacity: 0;
            scale: 0.77;
        }
        27% {
            opacity: 0.93;
        }
        100% {
            opacity: 0;
            scale: 1.36;
            visibility: hidden;
        }
    }
    @keyframes pulse {
        0%,
        100% {
            opacity: 0;
        }
        24% {
            opacity: 0.72;
        }
        41% {
            opacity: 0.2;
        }
        57% {
            opacity: 0.6;
        }
        100% {
            visibility: hidden;
        }
    }
    @keyframes slash {
        0% {
            translate: -64% 20%;
            opacity: 0;
        }
        40% {
            opacity: 1;
        }
        100% {
            translate: 60% -24%;
            opacity: 0;
            visibility: hidden;
        }
    }
</style>
