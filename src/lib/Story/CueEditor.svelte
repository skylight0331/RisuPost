<script lang="ts">
    import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, Trash2Icon } from '@lucide/svelte'
    import { type Intervention, type StageOverride } from 'src/ts/story/novel'
    import type { Costume } from 'src/ts/story/vnCast'
    import { boundaries } from 'src/ts/story/pagination'
    import { effectLabel, filmFields } from 'src/ts/story/stageVocabulary'
    import EffectPicker from './EffectPicker.svelte'
    let {
        ko,
        speech,
        subject,
        names,
        faces,
        changes = $bindable()
    }: {
        ko: boolean
        speech: string
        subject: string
        names: string[]
        faces: Costume[]
        changes: StageOverride
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const fields = ['motion', 'camera', 'light', 'sound', ...filmFields] as const
    let editing = $state(-1),
        picked = $state(0)
    const events = $derived(changes.events ?? [])
    const row = $derived(events[editing])
    const offsets = $derived(boundaries(speech))
    const position = $derived(row?.at ?? picked)
    const step = $derived(
        Math.max(
            0,
            offsets.findLastIndex((i) => i <= position)
        )
    )
    const options = $derived([
        ...new Set(
            [subject, ...(changes.listeners ?? []).map((x) => x.name), ...names, ...events.map((e) => e.target)].filter(
                Boolean
            )
        )
    ])
    const available = $derived(faces.filter((p) => p.owner === (row?.target || subject)))
    const words = $derived(
        [...speech.matchAll(/\S+/gu)].map((m) => ({ word: m[0], at: m.index + m[0].length, from: m.index }))
    )
    function setCue(action: Intervention) {
        const result = [...events]
        if (row) result[editing] = action
        else result.push(action)
        result.sort((a, b) => a.at - b.at)
        editing = result.indexOf(action)
        picked = action.at
        changes.events = result
    }
    function change(delta: Partial<Intervention>) {
        if (row) setCue({ ...row, ...delta })
    }
    function choose(at: number) {
        picked = at
        if (row) change({ at })
    }
    function add() {
        editing = -1
        setCue({ at: picked, motion: 'nod' })
    }
    function select(i: number) {
        picked = events[i].at
        editing = i === editing ? -1 : i
    }
    function remove(i: number) {
        if (i === editing) editing = -1
        else if (editing > i) editing--
        changes.events = events.filter((_, idx) => idx !== i)
    }
    function anchor(at: number) {
        const start = offsets[Math.max(0, offsets.findLastIndex((i) => i <= at) - 12)]
        return at ? (start ? '…' : '') + speech.slice(start, at).trimEnd() : t('맨 처음', 'At start')
    }
    function describe(e: Intervention) {
        const face = faces.find((f) => f.key === e.face)?.name
        const name =
            e.target ||
            (e.camera === 'rack'
                ? t('듣는 인물에 초점', 'Focus listener')
                : e.motion || e.face || e.bubble
                  ? subject
                  : '')
        return [
            name,
            face,
            e.bubble,
            ...fields.filter((k) => e[k]).map((k) => effectLabel(k, e[k], ko)),
            e.mode === 'whisper' ? t('속삭임', 'Whisper') : e.mode === 'shout' ? t('외침', 'Shout') : ''
        ]
            .filter(Boolean)
            .join(' · ')
    }
</script>

<details class="word-cues">
    <summary>{t('단어에 맞춰 연출하기', 'Time cues to words')} <small>{events.length}</small></summary>
    <div class="inside">
        {#if events.length}
            <div class="rows">
                {#each events as item, i}
                    <div class="row">
                        <button class="brief" aria-pressed={editing === i} onclick={() => select(i)}>
                            <span>{anchor(item.at)}</span><small>{describe(item) || t('변화 없음', 'No changes')}</small
                            >
                        </button>
                        <button
                            class="remove"
                            aria-label={anchor(item.at) + ' · ' + t('연출 삭제', 'Remove cue')}
                            onclick={() => remove(i)}><Trash2Icon size={16} /></button
                        >
                    </div>
                {/each}
            </div>
        {/if}
        <p>
            {row
                ? t('단어를 누르면 선택한 연출이 그 뒤로 이동해요.', 'Tap a word to move this cue to its end.')
                : t('어느 단어 뒤에 반응할지 골라 주세요.', 'Choose a word to act after.')}
        </p>
        <div class="words">
            {#each words as part}
                <button aria-pressed={part.from < position && part.at >= position} onclick={() => choose(part.at)}
                    >{part.word}</button
                >
            {/each}
        </div>
        <div class="nudge">
            <button
                disabled={step === 0}
                aria-label={t('한 글자 앞으로', 'One character earlier')}
                onclick={() => choose(offsets[step - 1])}><ChevronLeftIcon size={16} /></button
            >
            <p aria-live="polite">
                {anchor(position)}<b>│</b>{speech.slice(position, offsets[step + 9] ?? speech.length)}
            </p>
            <button
                disabled={step >= offsets.length - 1}
                aria-label={t('한 글자 뒤로', 'One character later')}
                onclick={() => choose(offsets[step + 1])}><ChevronRightIcon size={16} /></button
            >
        </div>
        {#if row}
            <section>
                <label class="vn-field"
                    >{t('반응할 인물', 'Actor')}
                    <select
                        value={row.target ?? ''}
                        onchange={(e) => change({ target: e.currentTarget.value || undefined, face: undefined })}
                    >
                        <option value=""
                            >{row.camera === 'rack'
                                ? t('자동 · 듣는 인물에 초점', 'Auto · focus on listener')
                                : subject || t('인물 지정 안 함', 'No actor')}</option
                        >
                        {#each options.filter((n) => n !== subject || row.target === subject || row.camera === 'rack') as name}<option
                                value={name}>{name}</option
                            >{/each}
                    </select>
                </label>
                {#if available.length}
                    <label class="vn-field"
                        >{t('바뀔 표정', 'New expression')}
                        <select
                            value={row.face ?? ''}
                            onchange={(e) => change({ face: e.currentTarget.value || undefined })}
                        >
                            <option value="">{t('그대로', 'Keep')}</option>
                            {#each available as face}<option value={face.key}>{face.name}</option>{/each}
                        </select>
                    </label>
                {/if}
                {#each fields as field}
                    <EffectPicker
                        {ko}
                        {field}
                        selected={row[field]}
                        empty={t('그대로', 'Keep')}
                        pick={(v) => change({ [field]: v })}
                    />
                {/each}
                <label class="vn-field"
                    >{t('어조', 'Tone')}
                    <select
                        value={row.mode ?? ''}
                        onchange={(e) => change({ mode: (e.currentTarget.value as Intervention['mode']) || undefined })}
                    >
                        <option value="">{t('그대로', 'Keep')}</option><option value="regular"
                            >{t('평소', 'Regular')}</option
                        >
                        <option value="whisper">{t('속삭임', 'Whisper')}</option><option value="shout"
                            >{t('외침', 'Shout')}</option
                        >
                    </select>
                </label>
                <label class="vn-field"
                    >{t('반응 말풍선', 'Emote')}<input
                        value={row.bubble ?? ''}
                        maxlength="16"
                        placeholder="?!　…　♪"
                        oninput={(e) => change({ bubble: e.currentTarget.value || undefined })}
                    /></label
                >
                <button
                    onclick={() => {
                        editing = -1
                        picked = 0
                    }}>{t('다른 위치 선택', 'Pick another position')}</button
                >
            </section>
        {/if}
        {#if !row}
            <button class="add" onclick={add}><PlusIcon size={16} />{t('이 위치에 반응 추가', 'Add a cue here')}</button
            >
        {/if}
    </div>
</details>

<style>
    summary {
        cursor: pointer;
        font-size: 14px;
        font-weight: 650;
        padding-block: 7px;
    }
    summary small {
        font-variant-numeric: tabular-nums;
        border-radius: 8px;
        padding: 2px 6px;
        margin-left: 4px;
        background: var(--st-raise);
    }
    .inside,
    .rows,
    section {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 11px;
    }
    .inside {
        padding: 9px 0 14px;
    }
    .inside p {
        font-size: 13px;
        color: inherit;
        opacity: 0.8;
        overflow-wrap: anywhere;
        margin: 0;
    }
    .rows {
        gap: 5px;
    }
    .row,
    .nudge {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
    }
    .inside .brief {
        min-width: 0;
        flex: 1;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        align-items: center;
        justify-items: start;
        text-align: left;
        gap: 3px;
        padding: 9px 12px;
    }
    .brief :is(span, small) {
        white-space: nowrap;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .brief small {
        color: inherit;
        opacity: 0.8;
        font-size: 12px;
    }
    .words {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }
    .words button {
        display: inline-block;
        text-align: left;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        min-width: 0;
        max-width: 100%;
        padding: 6px 8px;
        min-height: 32px;
        font-size: 14px;
    }
    .nudge p {
        flex: 1;
        text-align: center;
        color: inherit;
        font-weight: 600;
        opacity: 1;
        font-size: 14px;
    }
    .nudge b {
        color: var(--vn-accent);
    }
    .inside :is(.nudge button, .remove) {
        min-width: 37px;
        min-height: 37px;
        padding: 5px;
        justify-content: center;
    }
    .inside section {
        padding: 12px;
        border: 1px solid var(--st-line);
        border-radius: 12px;
    }
    .inside input {
        width: 55%;
    }
    button.add {
        justify-content: center;
    }
</style>
