<script lang="ts">
    import { MoveDiagonal2Icon, PlusIcon, Trash2Icon, Undo2Icon } from '@lucide/svelte'
    import {
        contacts,
        silhouetteBounds,
        contactStyle,
        patchContacts,
        constrainContact,
        moveContact,
        zoneNames,
        maxContacts,
        type Contact
    } from 'src/ts/story/touchRegions'
    import type { Artist, MarkStroke } from 'src/ts/story/stageSettings'
    import type { Zone } from 'src/ts/story/novel'
    import { crowd } from 'src/ts/story/vnCast'
    import { frameBounds, type Matte, type Bounds } from 'src/ts/story/matte'
    import PortraitArt from './PortraitArt.svelte'
    import StandIn from './StandIn.svelte'
    let {
        ko,
        name,
        asset,
        opt,
        strokes,
        profile,
        update
    }: {
        ko: boolean
        name: string
        asset: string
        opt: Matte
        strokes: MarkStroke[]
        profile: Artist
        update: (value: Artist) => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let info = $state.raw<{ aspect: number; bounds: Bounds }>()
    const ratio = $derived(info?.aspect ?? 400 / 740)
    const defaults = $derived(info?.bounds ?? (asset ? frameBounds : silhouetteBounds))
    const rows = $derived(contacts(profile, asset, defaults, ratio))
    let at = $state(0)
    let kind = $state<Zone>('hands')
    const current = $derived(rows[at])
    let stage: HTMLDivElement
    let drag = $state.raw<{ id: number; start: Contact; resize: boolean; x: number; y: number; w: number; h: number }>()
    let active = $state<Contact>()
    function save(list: Contact[] | undefined) {
        update(patchContacts(profile, asset, list))
    }
    function start(e: PointerEvent, index: number, resize = false) {
        if (drag || e.button !== 0) return
        const box = stage.getBoundingClientRect()
        if (!box.height || !box.width) return
        const node = e.currentTarget as HTMLElement
        node.setPointerCapture(e.pointerId)
        at = index
        active = rows[index]
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, w: box.width, h: box.height, start: active, resize }
    }
    function move(e: PointerEvent) {
        if (!drag || drag.id !== e.pointerId) return
        active = moveContact(drag.start, (e.clientX - drag.x) / drag.w, (e.clientY - drag.y) / drag.h, drag.resize)
    }
    function stop(e: PointerEvent) {
        if (!drag || drag.id !== e.pointerId) return
        if (e.type === 'pointerup') {
            move(e)
            if (JSON.stringify(active) !== JSON.stringify(drag.start)) save(rows.map((c, i) => (i === at ? active : c)))
        }
        drag = undefined
        active = undefined
    }
    function key(e: KeyboardEvent, index: number, resize = false) {
        if (!['ArrowUp', 'ArrowRight', 'ArrowLeft', 'ArrowDown'].includes(e.key)) return
        e.stopPropagation()
        e.preventDefault()
        const d = e.altKey ? 0.002 : 0.01
        const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0
        const dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0
        at = index
        save(rows.map((box, i) => (index === i ? moveContact(box, dx, dy, resize || e.shiftKey) : box)))
    }
    function add() {
        if (rows.length >= maxContacts) return
        at = rows.length
        save([...rows, constrainContact(kind, 0.38, 0.46, 0.23, 0.14)])
    }
    function remove() {
        const next = rows.filter((_, i) => i !== at)
        at = Math.max(0, at - 1)
        save(next)
    }
    function tune(what: 'w' | 'h', value: number) {
        const c = current
        const patch = moveContact(c, what === 'w' ? value - c.w : 0, what === 'h' ? value - c.h : 0, true)
        save(rows.map((item, i) => (i === at ? patch : item)))
    }
</script>

<div class="touch-editor">
    <div class="surface" style:width={'min(100%, ' + ratio * 44 + 'dvh)'} style:aspect-ratio={ratio} bind:this={stage}>
        {#if asset}
            <PortraitArt {asset} {name} {opt} {strokes} report={(aspect, bounds) => (info = { aspect, bounds })} />
        {:else}<StandIn kind={profile.shape ?? crowd(name)} look={profile.clothes} {name} />{/if}
        {#if info || !asset}
            {#each rows as row, i}
                {@const rect = i === at && active ? active : row}
                <button
                    class="box"
                    class:selected={at === i}
                    data-zone={row.zone}
                    style={contactStyle(rect)}
                    aria-pressed={i === at}
                    aria-label={zoneNames[row.zone][ko ? 0 : 1] + ' ' + (i + 1)}
                    onclick={() => (at = i)}
                    onkeydown={(e) => key(e, i)}
                    onpointerdown={(e) => start(e, i)}
                    onpointermove={move}
                    onpointerup={stop}
                    onpointercancel={stop}
                >
                    <span>{zoneNames[row.zone][ko ? 0 : 1]}</span>
                </button>
            {/each}
            {#if current}
                {@const selected = active ?? current}
                <button
                    class="handle"
                    aria-label={t('영역 크기', 'Region size')}
                    style:left={(selected.x + selected.w) * 100 + '%'}
                    style:top={(selected.y + selected.h) * 100 + '%'}
                    onkeydown={(e) => key(e, at, true)}
                    onpointerdown={(e) => start(e, at, true)}
                    onpointermove={move}
                    onpointerup={stop}
                    onpointercancel={stop}><MoveDiagonal2Icon size={13} /></button
                >
            {/if}
        {/if}
    </div>
    {#if info || !asset}
        <small class="st-muted"
            >{t(
                '그림 원본 위에서 영역을 옮겨요. 무대의 크기와 좌우 반전은 자동 반영돼요.',
                'Drag on the original artwork. Regions follow size changes and mirroring on stage.'
            )}</small
        >
        <div class="st-row">
            <select aria-label={t('추가할 부위', 'Part to add')} bind:value={kind}>
                {#each Object.entries(zoneNames) as [value, title]}<option {value}>{title[ko ? 0 : 1]}</option>{/each}
            </select>
            <button disabled={rows.length >= maxContacts} onclick={add}><PlusIcon size={14} />{t('추가', 'Add')}</button
            >
            <button disabled={!current} onclick={remove}><Trash2Icon size={14} />{t('삭제', 'Remove')}</button>
            <button
                class="st-push"
                onclick={() => {
                    at = 0
                    save(undefined)
                }}><Undo2Icon size={14} />{t('초기화', 'Reset')}</button
            >
        </div>
        {#if current}
            <div class="tune">
                {#each ['w', 'h'] as dim}
                    {@const size = dim === 'w' ? 'w' : 'h'}
                    <label
                        >{size === 'w' ? t('폭', 'Width') : t('높이', 'Height')}
                        <output>{Math.round((active ?? current)[size] * 100)}%</output>
                        <input
                            type="range"
                            min={size === 'w' ? 0.044 : 0.034}
                            max={1 - (size === 'w' ? current.x : current.y)}
                            step=".002"
                            value={current[size]}
                            oninput={(e) => tune(size, e.currentTarget.valueAsNumber)}
                        />
                    </label>
                {/each}
            </div>
        {:else}
            <small>{t('이 그림의 터치 반응을 모두 껐어요.', 'Touch is disabled for this image.')}</small>
        {/if}
    {/if}
</div>

<style>
    .touch-editor {
        display: grid;
        gap: 0.65rem;
        min-width: 0;
    }
    .surface {
        position: relative;
        margin: 0 auto;
        background-color: #252837;
        background-image: repeating-linear-gradient(130deg, #2c2e3e 0 6px, transparent 6px 12px);
        border-radius: 10px;
    }
    .surface button {
        margin: 0;
        display: grid;
        place-items: center;
        position: absolute;
        padding: 0;
        min-height: 0;
        min-width: 0;
        touch-action: none;
        user-select: none;
        box-shadow: none;
    }
    .surface .box {
        color: white;
        cursor: move;
        background: #07102229;
        border: 1.4px dashed #fffd;
        box-shadow: 0 0 0 1px #1a141977;
        border-radius: 12%;
    }
    .box span {
        font-size: 11px;
        font-weight: 650;
        text-shadow: 0 1px 5px #181118;
        background: #161625b0;
        padding: 1px 4px;
        border-radius: 5px;
        white-space: nowrap;
        pointer-events: none;
    }
    .surface .selected {
        border: 2px solid var(--st-accent);
        background: color-mix(in srgb, var(--st-accent) 25%, transparent);
        z-index: 1;
    }
    .surface .handle {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 1px solid white;
        color: white;
        background: var(--st-accent);
        cursor: nwse-resize;
        transform: translate(-50%, -50%);
        z-index: 2;
    }
    .tune {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.68rem;
    }
    .tune label {
        display: grid;
        grid-template-columns: 1fr auto;
    }
    .tune input {
        grid-column: 1/-1;
        width: 100%;
        min-width: 0;
    }
    .touch-editor .st-row {
        flex-wrap: wrap;
    }
</style>
