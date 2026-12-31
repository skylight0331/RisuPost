<script lang="ts">
    import type { Curtain } from 'src/ts/story/stageSettings'
    import type { StageImage as Picture } from 'src/ts/story/novel'
    import StageImage from './StageImage.svelte'
    import { ArrowRightIcon, SquareIcon } from '@lucide/svelte'
    let {
        ko,
        title,
        cast,
        art,
        look,
        still,
        excerpt,
        number,
        waiting,
        action
    }: {
        ko: boolean
        title: string
        cast: { name: string; image?: Picture }[]
        art?: string
        look: Curtain
        still: boolean
        excerpt: string
        number: number
        waiting?: string
        action: () => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
</script>

<div class="curtain" class:still data-look={look}>
    {#if art}<div class="backdrop"><StageImage image={{ asset: art }} name="" {ko} /></div>{/if}
    <div class="content">
        <small
            >EP. {String(number).padStart(2, '0')}　　{waiting
                ? t('다음 장면', 'NEXT SCENE')
                : t('비주얼노벨', 'VISUAL NOVEL')}</small
        >
        {#if look === 'lineup'}
            <div class="roster">
                {#each cast.slice(0, 4) as role}
                    <div class="cast-tile">
                        {#if role.image}<StageImage image={role.image} name={role.name} {ko} />{:else}<b
                                >{role.name.slice(0, 1)}</b
                            >{/if}
                        <span>{role.name}</span>
                    </div>
                {/each}
            </div>
        {/if}
        {#if look === 'book'}
            <svg
                class="plate"
                viewBox="0 0 236 80"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                stroke-linecap="round"
            >
                <circle cx="118" cy="38" r="32" /><circle
                    cx="118"
                    cy="38"
                    r="27"
                    stroke-dasharray="0.3 3.235"
                    stroke-width="2.5"
                />
                <path
                    d="M118 1v16m0 42v16M81 38h16m42 0h16M109 9l-2-5m22 0-2 5M109 67l-2 5m22 0-2-5M71 31H20m51 7H5m66 7H20m145-14h51m-51 7h66m-66 7h51"
                />
                <path d="m118 16 3.3 18L136 38l-14.7 4-3.3 18-3.3-18L100 38l14.7-4Z" fill="currentColor" />
                <path d="m74 38 4-4 4 4-4 4zm80 0 4-4 4 4-4 4z" /><circle cx="118" cy="38" r="2.4" fill="#fff7ec" />
            </svg>
        {/if}
        <h1>{title}</h1>
        {#if look === 'archive'}
            <div class="credits">
                {#each cast as role, index}<div>
                        <span>{String(index + 1).padStart(2, '0')}</span>{role.name}
                    </div>{/each}
            </div>
        {/if}
        {#if excerpt}<blockquote>{excerpt}</blockquote>{/if}
        {#if waiting}
            <strong role="status">{waiting}<span class="beat"></span></strong>
            <button onclick={action}><SquareIcon size={15} />{t('중지', 'Stop')}</button>
        {:else}
            <button class="start" onclick={action}>{t('이야기 시작', 'Begin')}<ArrowRightIcon size={18} /></button>
        {/if}
    </div>
</div>

<style>
    .curtain {
        position: absolute;
        inset: 0;
        z-index: 3;
        isolation: isolate;
        display: grid;
        place-items: center;
        overflow: auto;
        padding: 22px;
        color: #fef5e8;
        background: linear-gradient(145deg, #17162b99, #0e0d19dc);
        backdrop-filter: blur(4px);
    }
    .backdrop {
        position: absolute;
        inset: 0;
        z-index: -1;
        opacity: 0.39;
        mask-image: linear-gradient(#000, transparent);
    }
    .content {
        width: min(780px, 94%);
        display: flex;
        flex-direction: column;
        gap: clamp(12px, 3.5vh, 40px);
        align-items: center;
        text-align: center;
    }
    .curtain:not(.still) .content {
        animation: arrive 0.68s cubic-bezier(0.1, 0.8, 0.4, 1) both;
    }
    small {
        letter-spacing: 0.2em;
        font-weight: 630;
        opacity: 0.76;
        font-size: 12px;
    }
    h1 {
        font-family: 'KoPub Batang', 'Noto Serif KR', Batang, serif;
        font-weight: 680;
        letter-spacing: -0.04em;
        font-size: clamp(28px, 5vw, 64px);
        color: inherit;
        word-break: keep-all;
        line-height: 1.27;
    }
    .curtain .content button {
        min-width: 125px;
        min-height: 44px;
        background: transparent;
        color: inherit;
        border: 1px solid #bbb7;
        border-radius: 3em;
        gap: 12px;
        padding: 8px 22px;
        font-size: 15px;
    }
    .curtain .content button.start {
        background: var(--vn-accent);
        border: none;
        color: #1f1824;
        font-weight: 720;
    }
    .roster {
        display: flex;
        gap: 8px;
        justify-content: center;
        width: 100%;
    }
    .cast-tile {
        width: min(26vw, 168px, 21vh);
        aspect-ratio: 0.65;
        position: relative;
        background: #fff1;
        display: grid;
        place-items: center;
        overflow: hidden;
        border-radius: 10px;
    }
    .cast-tile b {
        font-size: clamp(18px, 6vw, 56px);
        opacity: 0.28;
    }
    .cast-tile span {
        position: absolute;
        bottom: 0;
        width: 100%;
        background: #171220bf;
        padding: 7px;
        font-size: 13px;
    }
    blockquote {
        display: -webkit-box;
        -webkit-line-clamp: 3;
        line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
        width: min(440px, 100%);
        word-break: keep-all;
        line-height: 1.97;
        margin: 0;
    }
    [data-look='book'] {
        background: radial-gradient(ellipse, #20152e99, #161121c9);
    }
    [data-look='book'] .content {
        max-width: 465px;
        width: min(91%, calc(68vh + 15px));
        position: relative;
        isolation: isolate;
        border-radius: 8px 4px 4px 8px;
        color: #34251f;
        background: linear-gradient(
            90deg,
            #462f31,
            #763f3d 3%,
            #562f30 6%,
            #915d4f 6.4%,
            #ecd6af 7%,
            #fbefd8 10%,
            #fff7e8 47%,
            #fbeed6 99%,
            #b49369
        );
        padding: clamp(36px, 7vh, 65px) 8% clamp(36px, 7vh, 65px) 12%;
        gap: clamp(14px, 4vh, 34px);
        box-shadow:
            inset 1px 0 #eddb8f80,
            1px 1px 0 #674631,
            2px 3px 0 #f4e5c8,
            2px 4px #aa8e70,
            3px 6px #ecdbba,
            4px 8px #463131,
            20px 24px 64px #0c071a88;
    }
    [data-look='book'] .content:before {
        content: '';
        position: absolute;
        inset: 14px 14px 14px calc(7% + 12px);
        outline: 1px solid #ad895780;
        outline-offset: 4px;
        border: 1px solid #ad8957;
        border-radius: 2px;
        z-index: -1;
        background:
            radial-gradient(circle at 0 0, #af875a 6px, transparent 7px),
            radial-gradient(circle at 100% 0, #af875a 6px, transparent 7px),
            radial-gradient(circle at 0 100%, #af875a 6px, transparent 7px),
            radial-gradient(circle at 100% 100%, #af875a 6px, transparent 7px);
    }
    [data-look='book'] h1 {
        font-size: clamp(26px, 4.6vw, 47px);
        text-wrap: balance;
        line-height: 1.4;
        max-width: 100%;
        overflow-wrap: anywhere;
    }
    [data-look='book'] .content small {
        color: #745638;
        opacity: 1;
        font-size: clamp(10px, 1.1vw, 13px);
        letter-spacing: 0.13em;
    }
    [data-look='book'] .content .plate {
        color: #a37843;
        width: 82%;
        max-height: 87px;
    }
    [data-look='book'] .content button.start {
        background: #533533;
        color: #fce7c2;
        border-radius: 4px;
        box-shadow:
            inset 0 0 0 3px #533533,
            inset 0 0 0 4px #d5b686;
    }
    @media (min-width: 650px) {
        [data-look='book'] .content {
            padding-inline: 66px 46px;
        }
    }
    @media (max-height: 480px) {
        [data-look='book'] .content {
            padding-block: 24px;
            gap: 12px;
            width: min(460px, 94%);
        }
        [data-look='book'] .content .plate {
            display: none;
        }
        [data-look='book'] h1 {
            font-size: 24px;
        }
    }
    [data-look='archive'] .content {
        align-items: flex-start;
        text-align: left;
        padding: 14px;
    }
    .credits {
        border-top: 1px solid #fff6;
        max-height: 30vh;
        overflow: auto;
        width: 100%;
    }
    .credits div {
        display: flex;
        gap: 22px;
        padding-block: 10px;
        border-bottom: 1px solid #fff3;
    }
    .credits span {
        opacity: 0.6;
    }
    [data-look='minimal'] {
        background: #0c0c12b8;
        backdrop-filter: none;
    }
    [data-look='minimal'] h1 {
        font-family: inherit;
        font-size: clamp(23px, 2.6vw, 43px);
        font-weight: 430;
    }
    [data-look='cover'] h1:after {
        content: '';
        display: block;
        margin: 28px auto 4px;
        width: 2.25em;
        border-top: 1px solid currentColor;
    }
    .beat {
        display: inline-block;
        margin-left: 12px;
        border-radius: 50%;
        width: 6px;
        height: 6px;
        background: currentColor;
    }
    .curtain:not(.still) .beat {
        animation: pulse 0.82s ease-in-out infinite alternate;
    }
    @keyframes arrive {
        from {
            opacity: 0;
            translate: 0 12px;
        }
    }
    @keyframes pulse {
        from {
            opacity: 0.18;
        }
    }
</style>
