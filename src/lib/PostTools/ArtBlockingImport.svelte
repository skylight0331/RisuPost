<script lang="ts">
    import { onDestroy } from 'svelte'
    import { FileImageIcon, RotateCcwIcon } from '@lucide/svelte'
    import { readArtNotes, type ArtNotes } from 'src/ts/postTools/artMetadata'
    import type { ArtBeat } from 'src/ts/postTools/artBoard'
    import type { CastMember } from 'src/ts/postTools/artCast'
    import type { ArtCenter } from 'src/ts/postTools/artForms'

    let {
        beat = $bindable(),
        cards,
        ko,
        disabled,
        seedSupported
    }: {
        beat: ArtBeat
        cards: CastMember[]
        ko: boolean
        disabled: boolean
        seedSupported: boolean
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    let picker = $state<HTMLInputElement>()
    let source = $state.raw<Pick<ArtNotes, 'positions' | 'frame' | 'seed' | 'assetMaid'> & { file: string }>()
    let busy = $state.raw<AbortController>()
    let feedback = $state('')
    let targets = $state<string[]>([])
    let withSeed = $state(false)
    let withShape = $state(false)
    const label = (p: ArtBeat['people'][number], i: number) =>
        cards.find((c) => c.id === p.id)?.name || t('인물 ', 'Actor ') + (i + 1)
    const frame = $derived(
        source?.frame === 'portrait'
            ? t('세로', 'Portrait')
            : source?.frame === 'landscape'
              ? t('가로', 'Landscape')
              : t('정사각형', 'Square')
    )
    const changes = $derived(
        (source?.positions ?? []).flatMap((p, i) => {
            const target = beat.people.find((entry) => entry.id === targets[i])
            return target ? [{ target, point: p.center }] : []
        })
    )
    const disabledApply = $derived(
        !source ||
            (!changes.length && !(seedSupported && withSeed && source.seed != null) && !(withShape && source.frame))
    )
    const snapshotKey = () => JSON.stringify([beat.seed, beat.shape, beat.people.map((p) => [p.id, p.center])])
    let history = $state.raw<{
        after: string
        seed: string
        shape: ArtBeat['shape']
        points: (ArtCenter | undefined)[]
    }>()
    const pickName = (n: number) => t('원본 인물 ', 'Source ') + n + t('의 위치', ' position')
    async function read() {
        const file = picker.files?.[0]
        picker.value = ''
        if (!file || disabled || busy) return
        const ctrl = (busy = new AbortController())
        source = undefined
        feedback = ''
        withShape = withSeed = false
        targets = []
        try {
            const notes = await readArtNotes(file, ctrl.signal)
            ctrl.signal.throwIfAborted()
            if (!notes || (!notes.positions?.length && !notes.frame && (!seedSupported || notes.seed == null)))
                throw Error()
            const { positions, seed, frame, assetMaid } = notes
            source = { positions, seed, frame, assetMaid, file: file.name }
            targets = (positions ?? []).map((p) => beat.people[p.number - 1]?.id ?? '')
        } catch {
            if (!ctrl.signal.aborted)
                feedback = t(
                    '이 PNG에 사용할 수 있는 위치나 비율, 시드가 없어요.',
                    'No usable positions, framing or seed in this PNG.'
                )
        } finally {
            busy = undefined
        }
    }
    function assign(i: number, v: string) {
        const duplicate = targets.indexOf(v)
        if (v && duplicate >= 0 && duplicate !== i) targets[duplicate] = targets[i]
        targets[i] = v
    }
    function apply() {
        if (disabledApply || disabled || busy) return
        const prior = {
            seed: beat.seed,
            shape: beat.shape,
            points: beat.people.map((p) => (p.center ? { ...p.center } : undefined))
        }
        for (const row of changes) row.target.center = { ...row.point }
        if (withSeed && seedSupported && source.seed != null) beat.seed = String(source.seed)
        if (withShape && source.frame) beat.shape = source.frame
        history = { after: snapshotKey(), ...prior }
        source = undefined
        feedback = t('이 장면에 적용했어요.', 'Applied to this scene.')
    }
    function undo() {
        if (!history || disabled || history.after !== snapshotKey()) return
        beat.people.forEach((p, i) => (p.center = history.points[i]))
        beat.shape = history.shape
        beat.seed = history.seed
        history = undefined
        feedback = ''
    }
    onDestroy(() => busy?.abort())
</script>

<div class="import-pose compact-flow">
    <input
        type="file"
        hidden
        accept="image/png"
        bind:this={picker}
        onchange={read}
        aria-label={t('구도를 읽을 PNG', 'PNG for framing')}
    />
    <div class="line">
        <button class="link" disabled={disabled || !!busy} onclick={() => picker.click()}
            ><FileImageIcon size={14} />{t('PNG에서 구도 가져오기', 'Import framing from PNG')}</button
        >
        {#if busy}<button class="link" onclick={() => busy.abort()}>{t('중지', 'Stop')}</button>{/if}
    </div>
    {#if source}
        <div class="pose compact-flow">
            <p>{source.assetMaid ? 'Asset Maid · ' : ''}{source.file}</p>
            <small class="sub"
                >{t(
                    '지금 고른 인물에 위치만 옮겨요. 원본과 태그는 전송하지 않아요.',
                    'Copy positions to your cast locally. The file and tags stay on this device.'
                )}</small
            >
            {#each source.positions ?? [] as row, i}
                <label>
                    <span
                        >{pickName(row.number)} · {Math.round(row.center.x * 100)}%, {Math.round(
                            row.center.y * 100
                        )}%</span
                    >
                    <select
                        aria-label={pickName(row.number)}
                        {disabled}
                        value={targets[i]}
                        onchange={(e) => assign(i, e.currentTarget.value)}
                    >
                        <option value="">{t('옮기지 않음', 'Skip')}</option>
                        {#each beat.people as p, j (p.id)}<option value={p.id}>{label(p, j)}</option>{/each}
                    </select>
                </label>
            {:else}
                <small class="sub">{t('기록된 인물 위치 없음', 'No explicit positions')}</small>
            {/each}
            {#if source.frame}<label class="line"
                    ><input type="checkbox" {disabled} bind:checked={withShape} />{t('비율도 적용', 'Include framing')} ·
                    {frame}</label
                >{/if}
            {#if seedSupported && source.seed != null}<label class="line"
                    ><input type="checkbox" {disabled} bind:checked={withSeed} />{t('시드도 적용', 'Include seed')} · {source.seed}</label
                >{/if}
            <div class="line">
                <button class="pick" disabled={disabled || disabledApply} onclick={apply}
                    >{t('이 장면에 적용', 'Apply to scene')}</button
                >
                <button class="ghost" onclick={() => (source = undefined)}>{t('취소', 'Cancel')}</button>
            </div>
        </div>
    {/if}
    {#if feedback}<small role="status" class="sub">{feedback}</small>{/if}
    {#if history && history.after === snapshotKey() && !source}
        <button class="link" {disabled} onclick={undo}
            ><RotateCcwIcon size={13} />{t('구도 가져오기 취소', 'Undo framing import')}</button
        >
    {/if}
</div>

<style>
    .import-pose button.link {
        justify-self: start;
        align-self: start;
        min-height: 28px;
        padding: 2px;
        font-size: 12px;
    }
    .pose {
        font-size: 12px;
        background: var(--base);
        border: 1px solid var(--edge);
        border-radius: 9px;
        padding: 10px;
    }
    .pose p {
        font-weight: 600;
        overflow-wrap: anywhere;
    }
    .pose label {
        font-size: 12px;
    }
    .pose label.line {
        display: flex;
        flex-direction: row;
        align-items: center;
    }
    .pose button {
        font-size: 12px;
        min-height: 30px;
    }
</style>
