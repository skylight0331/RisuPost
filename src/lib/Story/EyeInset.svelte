<script lang="ts">
    import type { Artist } from 'src/ts/story/stageSettings'
    import type { Bounds } from 'src/ts/story/matte'
    import { faceCrop } from 'src/ts/story/stagePose'
    let {
        source,
        bounds,
        profile,
        asset,
        mirror,
        actor
    }: {
        source: HTMLCanvasElement
        bounds: Bounds
        profile: Artist
        asset: string
        mirror: boolean
        actor: string
    } = $props()
    let view = $state<HTMLCanvasElement>()
    let w = $state(0),
        h = $state(0)
    $effect(() => {
        const ctx = view?.getContext('2d')
        if (!ctx || !w || !h || !source.width || !source.height) return
        const dpi = Math.min(2, window.devicePixelRatio || 1)
        view.width = Math.round(w * dpi)
        view.height = Math.round(h * dpi)
        const crop = faceCrop(source.width, source.height, w, h, bounds, profile, asset)
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        if (mirror) ctx.setTransform(-1, 0, 0, 1, view.width, 0)
        ctx.drawImage(source, crop.left, crop.top, crop.width, crop.height, 0, 0, view.width, view.height)
    })
</script>

<div class="dim" aria-hidden="true"></div>
<div class="eye-cut" data-actor={actor} aria-hidden="true">
    <div class="window">
        <canvas bind:this={view} bind:clientWidth={w} bind:clientHeight={h}></canvas>
    </div>
</div>

<style>
    .dim {
        position: absolute;
        inset: -6%;
        z-index: 6;
        background: #0a0613b8;
        backdrop-filter: blur(11px);
        animation: shade 1350ms both;
        pointer-events: none;
    }
    @keyframes shade {
        0%,
        100% {
            opacity: 0;
        }
        14%,
        76% {
            opacity: 1;
        }
        100% {
            visibility: hidden;
        }
    }
    .eye-cut {
        position: absolute;
        top: 25%;
        height: 40%;
        left: -1%;
        right: -1%;
        overflow: hidden;
        pointer-events: none;
        background: var(--vn-accent);
        z-index: 7;
        animation: iris-in 1350ms both;
        isolation: isolate;
        clip-path: polygon(0% 15%, 100% 1%, 100% 85%, 0% 99%);
    }
    .window {
        position: absolute;
        inset: 2px 0;
        background: linear-gradient(98deg, #27182b, #b26162 52%, #27182b);
        clip-path: polygon(0% 15%, 100% 1%, 100% 85%, 0% 99%);
        overflow: hidden;
    }
    canvas {
        display: block;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        animation: approach 1.3s ease-out both;
    }
    .window:before,
    .window:after {
        content: '';
        position: absolute;
        inset: -20% -5%;
        z-index: 1;
    }
    .window:before {
        background: repeating-conic-gradient(
            from 31deg,
            #fff8de00 0deg 4deg,
            #fff4d296 4.2deg 4.46deg,
            #fff7 4.52deg 4.65deg,
            #fff0 4.79deg 7.5deg
        );
        mask-image: radial-gradient(ellipse 54% 72%, transparent 37%, #000);
        animation: lines 0.65s ease-out 2;
    }
    .window:after {
        background: linear-gradient(109deg, transparent 35%, #ffffe79c 52%, transparent 56%);
        animation: streak 0.78s ease both;
    }
    @media (max-aspect-ratio: 4/5) {
        .eye-cut {
            top: 26%;
            height: 29%;
        }
    }
    @keyframes iris-in {
        0%,
        100% {
            opacity: 0;
            transform: scaleY(0.08) translateX(-9%);
        }
        14%,
        75% {
            opacity: 1;
            transform: none;
        }
        100% {
            visibility: hidden;
            transform: scaleY(0.16) translateX(32%);
        }
    }
    @keyframes lines {
        from {
            scale: 0.93;
        }
        to {
            scale: 1.13;
        }
    }
    @keyframes approach {
        from {
            scale: 1.05;
            translate: 1% 0;
        }
        to {
            scale: 1.17;
            translate: -1% 1%;
        }
    }
    @keyframes streak {
        from {
            translate: -72%;
        }
        to {
            translate: 72%;
        }
    }
</style>
