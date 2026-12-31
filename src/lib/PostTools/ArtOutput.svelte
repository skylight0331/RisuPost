<script lang="ts">
    import { BookOpenIcon, ImageIcon, RectangleHorizontalIcon, RectangleVerticalIcon, ScanIcon, SquareIcon } from '@lucide/svelte'
    import { sequences } from 'src/ts/postTools/storyboard'
    import { panelGrid } from 'src/ts/postTools/comic'
    import { comicLayout, maxPanels, panelLabel, panelRange, readingOrder } from 'src/ts/postTools/panelOptions'
    import type { IllustrationLook } from 'src/ts/postTools/illustrations'
    import { sceneCountLabel, sceneCountRange, type ArtOptions } from 'src/ts/postTools/artOptions'

    let { ko, options = $bindable(), look = $bindable(), shape }: {
        ko:boolean, options:ArtOptions, look:IllustrationLook, shape:boolean
    } = $props()
    const t = (a:string,b:string) => ko ? a : b
    const layouts = $derived([
        ['auto',t('자동','Auto')], ['page',t('페이지','Page')], ['vertical',t('세로 스크롤','Vertical')], ['strip',t('가로 한 줄','Strip')],
    ] as const)
    const sizes = $derived([
        { key:undefined, label:t('기본','Default'), icon:ScanIcon },
        { key:'landscape', label:t('가로','Wide'), icon:RectangleHorizontalIcon },
        { key:'portrait', label:t('세로','Tall'), icon:RectangleVerticalIcon },
        { key:'square', label:t('정방형','Square'), icon:SquareIcon },
    ] as const)
    const comic = $derived(options.output === 'comic')
    const counts = Array.from({ length:maxPanels }, (_,i) => i + 1)
    const autoCount = $derived(options.panels === 'auto')
    const range = $derived(panelRange(options.panels))
    let custom = $state({ min:2, max:4 })
    const autoScenes = $derived(options.sceneCount === 'auto')
    const sceneRange = $derived(sceneCountRange(options.sceneCount))
    let customScenes = $state({ min:1, max:3 })
    const previewCount = $derived(Math.max(range.min,Math.min(3,range.max)))
    const grid = $derived(panelGrid({
        layout: comicLayout(options.layout, previewCount, look.orientation),
        reading: readingOrder(options.reading,''), frames:{ length:previewCount },
    }))
    function setBound(side: 'min'|'max', event: Event) {
        const n = Number((event.currentTarget as HTMLSelectElement).value)
        options.panels = side === 'min' ? { min:n, max:Math.max(n,range.max) } : { min:Math.min(n,range.min), max:n }
    }
    function countMode(auto: boolean) {
        if (auto === autoCount) return
        if (auto) {
            custom = { ...range }
            options.panels = 'auto'
        } else options.panels = { ...custom }
    }
    function setSceneBound(side: 'min'|'max', event: Event) {
        const n = Number((event.currentTarget as HTMLSelectElement).value)
        const next = side === 'min' ? { min:n, max:Math.max(n,sceneRange.max) } : { min:Math.min(n,sceneRange.min), max:n }
        options.sceneCount = next
        options.moments = next.min === next.max ? next.min : 0
    }
    function sceneMode(auto: boolean) {
        if (auto === autoScenes) return
        if (auto) {
            customScenes = { ...sceneRange }
            options.sceneCount = 'auto'
            options.moments = 0
        } else {
            options.sceneCount = { ...customScenes }
            options.moments = customScenes.min === customScenes.max ? customScenes.min : 0
        }
    }
</script>

<div class="vflow output">
    <div class="compact-flow">
        <h4>{t('출력 방식','Output')}</h4>
        <div class="choice type">
            <button aria-pressed={!comic} onclick={() => options.output = 'image'}><ImageIcon size={16}/>{t('삽화','Illustration')}</button>
            <button aria-pressed={comic} onclick={() => options.output = 'comic'}><BookOpenIcon size={16}/>{t('만화','Comic')}</button>
        </div>
    </div>
    {#if comic}
        <div class="compact-flow">
            <div class="line spread">
                <h4>{t('컷 수','Panels')}</h4>
                <span class="range-count" aria-live="polite">{panelLabel(options.panels)}{t('컷',range.max === 1 ? ' panel' : ' panels')}</span>
            </div>
            <div class="choice" role="group" aria-label={t('컷 수','Panels')}>
                <button aria-pressed={autoCount} onclick={() => countMode(true)}>{t('자동','Auto')}</button>
                <button aria-pressed={!autoCount} onclick={() => countMode(false)}>{t('범위 지정','Set range')}</button>
            </div>
            {#if !autoCount}
                <div class="pair">
                    <label>{t('최소 컷 수','Min panels')}
                        <select value={range.min} onchange={e => setBound('min',e)}>
                            {#each counts as n}<option value={n}>{n}{t('컷','')}</option>{/each}
                        </select>
                    </label>
                    <label>{t('최대 컷 수','Max panels')}
                        <select value={range.max} onchange={e => setBound('max',e)}>
                            {#each counts as n}<option value={n}>{n}{t('컷','')}</option>{/each}
                        </select>
                    </label>
                </div>
                <p class="sub">{t('이 범위에서 장면에 맞춰 정합니다. 두 값을 같게 두면 고정됩니다.', 'Choose within this range to fit the scene. Set both limits equal for a fixed count.')}</p>
            {:else}
                <p class="sub">{t('대사와 장면 전환에 맞춰 컷 수를 정합니다.', 'Fit the panel count to the dialogue and scene changes.')}</p>
            {/if}
        </div>
        <div class="board">
            <div class="order">
                <svg viewBox={'0 0 ' + grid.width + ' ' + grid.height} role="img" aria-label={t('만화 읽는 순서','Panel order')}>
                    {#each grid.boxes as b,i}
                        <rect x={b.x+10} y={b.y+10} width={b.width-20} height={b.height-20} rx="24" fill={i ? 'var(--art-paper)' : 'var(--tint)'} stroke="var(--accent-ink)" stroke-width="13"/>
                        <text x={b.x+b.width/2} y={b.y+b.height/2} text-anchor="middle" dominant-baseline="central" font-size="265" fill="var(--accent-ink)">{i+1}</text>
                    {/each}
                </svg>
                {#if range.min !== range.max}<small class="sub">{ko ? previewCount + '컷 예시' : 'Sample · ' + previewCount}</small>{/if}
            </div>
            <div class="compact-flow">
                <label>{t('컷 배치','Layout')}
                    <select bind:value={options.layout}>{#each layouts as l}<option value={l[0]}>{l[1]}</option>{/each}</select>
                </label>
                <label>{t('읽는 방향','Read from')}
                    <select bind:value={options.reading}><option value="auto">{t('자동','Auto')}</option><option value="ltr">{t('왼쪽부터','Left')}</option><option value="rtl">{t('오른쪽부터','Right')}</option></select>
                </label>
            </div>
        </div>
        <label>{t('컷 연출','Shot sequence')}
            <select bind:value={options.sequence}>{#each sequences as seq}<option value={seq[0]}>{seq[ko ? 1 : 2]}</option>{/each}</select>
        </label>
        <div class="compact-flow">
            <label class="toggle"><input type="checkbox" bind:checked={options.bubbles}/>{t('원문 대사로 말풍선 넣기','Add balloons from quoted dialogue')}</label>
            <p class="sub">{t('대사는 보관함에서 고칠 수 있습니다. 컷마다 이미지를 한 번씩 요청합니다.', 'Edit dialogue later in the gallery. Each panel uses one image request.')}</p>
        </div>
    {:else}
        <div class="compact-flow">
            <h4>{t('삽화 버튼을 누르면','When you press Illustrate')}</h4>
            <div class="choice modes">
                <button aria-pressed={options.creation==='instant'} onclick={()=>options.creation='instant'}>{t('자동 바로 생성','Auto draw')}</button>
                <button aria-pressed={options.creation==='review'} onclick={()=>options.creation='review'}>{t('보고 그리기','Review')}</button>
                <button aria-pressed={options.creation==='series'} onclick={()=>options.creation='series'}>{t('문단별 편집','Edit beats')}</button>
            </div>
            {#if options.creation==='review'}
                <small class="sub">{t('그리기 전에 구도, 표정, 옷, 참조 이미지와 실제 보낼 내용을 확인해요.','Check the shot, expressions, outfits, references, and prompt before drawing.')}</small>
            {:else}
                <div class="compact-flow">
                    <div class="line spread">
                        <h4>{t('삽화 장수 범위','Image count')}</h4>
                        <span class="range-count" aria-live="polite">{sceneCountLabel(options.sceneCount)}{t('장',sceneRange.max === 1 ? ' image' : ' images')}</span>
                    </div>
                    <div class="choice" role="group" aria-label={t('삽화 장수 범위','Image count')}>
                        <button aria-pressed={!autoScenes} onclick={() => sceneMode(false)}>{t('범위 지정','Set range')}</button>
                        <button aria-pressed={autoScenes} onclick={() => sceneMode(true)}>{t('자동 · 1–6','Auto · 1–6')}</button>
                    </div>
                    {#if !autoScenes}
                        <div class="pair">
                            <label>{t('최소 장수','Min images')}
                                <select aria-label={t('최소 장수','Min images')} value={sceneRange.min} onchange={e => setSceneBound('min',e)}>
                                    {#each counts as n}<option value={n}>{n}{t('장','')}</option>{/each}
                                </select>
                            </label>
                            <label>{t('최대 장수','Max images')}
                                <select aria-label={t('최대 장수','Max images')} value={sceneRange.max} onchange={e => setSceneBound('max',e)}>
                                    {#each counts as n}<option value={n}>{n}{t('장','')}</option>{/each}
                                </select>
                            </label>
                        </div>
                    {/if}
                    {#if options.creation==='instant'}
                        <small class="sub">{t('버튼 한 번으로 AI가 1회 호출해 삽입 문단·구도·등장인물·의상을 정하고, 설정한 장수 범위대로 삽화를 바로 생성합니다. 두 값을 같게 두면 장수가 고정됩니다.','One click calls the AI once to pick insertion paragraphs, framing, cast, and outfits within this range, then generates and places all images automatically.')}</small>
                    {:else}
                        <small class="sub">{t('문단별 편집에서 AI가 1회 호출로 고를 장면 수 범위입니다. 연출을 확인한 뒤 한 장씩 또는 한번에 그릴 수 있어요.','Range for single-call scene planning in the beat editor. Review and draw one by one or all at once.')}</small>
                    {/if}
                </div>
                {#if options.creation==='instant' && !autoScenes && sceneRange.min === 1 && sceneRange.max === 1}
                    <h4>{t('1장 시안 수','Variations')}</h4>
                    <div class="choice">
                        {#each [1,2,3,4] as n}<button aria-pressed={options.variants === n} onclick={() => options.variants = n}>{n}{t('장','')}</button>{/each}
                    </div>
                    {#if options.variants > 1}<p class="sub">{t('첫 그림만 해당 문단에 붙이고 모두 보관함에 저장합니다.','The first attaches to the paragraph. All are saved to the gallery.')}</p>{/if}
                {/if}
            {/if}
        </div>
    {/if}
    <div class="compact-flow inline-width">
        <div class="line spread">
            <h4>{t('채팅에 표시할 너비','Width in chat')}</h4>
            <button class="ghost" disabled={!options.inlineWidth} onclick={()=>options.inlineWidth=0}>{t('기본 크기','Reset width')}</button>
        </div>
        <label class="line">
            <input class="flexible" type="range" min="30" max="100" step="5" aria-label={t('채팅 삽화 너비','Inline image width')}
                value={options.inlineWidth||75} oninput={e=>options.inlineWidth=e.currentTarget.valueAsNumber}/>
            <span class="num">{options.inlineWidth?options.inlineWidth+'%':t('자동','Auto')}</span>
        </label>
        <small class="sub">{t('이 채팅의 삽화와 만화에 적용돼요. 원본 해상도는 유지돼요.','Applies to illustrations and comics in this chat. Full resolution is preserved.')}</small>
    </div>
    {#if shape}
        <div class="compact-flow">
            <h4>{comic ? t('각 컷의 방향','Panel orientation') : t('그림 방향','Image orientation')}</h4>
            <div class="choice sizes">
                {#each sizes as size}
                    <button aria-pressed={look.orientation === size.key} onclick={() => look.orientation = size.key}><size.icon size={16}/>{comic && !size.key ? t('자동','Auto') : size.label}</button>
                {/each}
            </div>
        </div>
    {/if}
</div>
<style>
    .output .inline-width {gap:5px}
    .inline-width button {font-size:12px;padding:3px 6px;min-height:26px}
    .inline-width input[type=range] {width:100%;padding:0}
    .inline-width .num {min-width:42px;font-weight:600;text-align:right}
    .output .type button { flex:1 1 auto; font-size:13px; padding:10px 4px; white-space:nowrap; gap:5px }
    .output .sizes button { flex-direction:column; padding:8px 3px }
    .board { display:grid; grid-template-columns:minmax(72px,40%) minmax(0,1fr); gap:14px; align-items:center }
    .range-count { font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; color:var(--accent-ink) }
    .order { display:grid; gap:4px; text-align:center; background:var(--base); border-radius:10px; padding:8px }
    .order .sub { font-size:11px }
    .board svg { width:100%; height:104px }
    .board .compact-flow { gap:7px }
</style>
