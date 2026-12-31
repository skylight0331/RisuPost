<script lang="ts">
    import { FileImageIcon, DownloadIcon, CheckIcon } from '@lucide/svelte'
    import { onDestroy, untrack } from 'svelte'
    import { getInlayAssetBlob } from 'src/ts/process/files/inlays'
    import { downloadFile } from 'src/ts/storage/fileIO'
    import { artId, type Illustration } from 'src/ts/postTools/illustrations'
    import type { ArtNotes } from 'src/ts/postTools/artMetadata'
    import { shareFields, shareImage } from 'src/ts/postTools/artPng'

    let { item, ko, locked }: { item: Illustration; ko: boolean; locked: boolean } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    // This component is keyed on the image in the gallery. Scope all choices,
    // edits and pending work to that single export, never to the next item.
    const fields = untrack(() => shareFields(item))
    let kind = $state<'none' | 'style' | 'select'>('none')
    let style = $state(fields.style)
    let scene = $state(fields.scene)
    let negative = $state(fields.negative)
    let selected = $state<number[]>([])
    let includeNegative = $state(false)
    let includeSeed = $state(false)
    let includePosition = $state(false)
    let pending = $state<AbortController>()
    let done = $state(false)
    let problem = $state('')
    let opened = $state(false)
    const notes = $derived.by((): ArtNotes | undefined => {
        if (kind === 'none') return
        if (kind === 'style') return { prompt: style, negative: '', people: [] }
        const linked = fields.people.filter((_, i) => selected.includes(i))
        const positions = includePosition
            ? linked.flatMap((p, i) => (p.center ? [{ number: i + 1, center: p.center }] : []))
            : []
        return {
            prompt: scene,
            negative: includeNegative ? negative : '',
            people: linked.map((p) => ({ prompt: p.prompt, negative: includeNegative ? p.negative : '' })),
            ...(includeSeed ? { seed: fields.seed } : {}),
            ...(positions.length ? { positions } : {})
        }
    })
    const disabled = $derived(locked || !!pending)
    const missing = $derived(notes && !notes.prompt.trim() && !notes.people.length)
    function clearMessage() {
        done = false
        problem = ''
    }
    function reset() {
        pending?.abort()
        kind = 'none'
        selected = []
        includeNegative = includeSeed = includePosition = false
        style = fields.style
        scene = fields.scene
        negative = fields.negative
        clearMessage()
    }
    onDestroy(() => pending?.abort())
    async function save() {
        if (disabled || missing) return
        const request = new AbortController()
        pending = request
        clearMessage()
        try {
            const file = await getInlayAssetBlob(artId(item.ref))
            if (file?.type !== 'image') throw new Error('missing')
            const png = await shareImage(file.data, notes, request.signal)
            request.signal.throwIfAborted()
            await downloadFile(kind === 'none' ? 'RisuPost.png' : 'RisuPost-tags.png', png)
            done = true
        } catch (error) {
            if (!request.signal.aborted)
                problem =
                    error?.message === 'limit'
                        ? t(
                              '내용이 128 KiB를 넘어요. 태그나 인물을 줄여 주세요.',
                              'Notes exceed 128 KiB. Shorten the tags or select fewer people.'
                          )
                        : error?.message === 'size'
                          ? t('1,600만 화소 이하의 그림을 선택해 주세요.', 'Choose an image up to 16 megapixels.')
                          : t(
                                'PNG 사본을 만들 수 없어요. 원본이 있는지 확인해 주세요.',
                                'Could not create a PNG. Check the original image.'
                            )
        } finally {
            if (pending === request) pending = undefined
        }
    }
</script>

<details
    class="fold share"
    bind:open={opened}
    ontoggle={(e) => {
        if (!e.currentTarget.open) reset()
    }}
>
    <summary><FileImageIcon size={16} />{t('공유용 PNG 저장', 'Save a PNG for sharing')}</summary>
    {#if opened}
        <div class="compact-flow body" oninput={clearMessage}>
            <div class="modes" role="group" aria-label={t('PNG에 담을 정보', 'Information to include')}>
                {#each ['none', 'style', 'select'] as mode, i}
                    <button
                        {disabled}
                        class:pick={kind === mode}
                        aria-pressed={kind === mode}
                        onclick={() => {
                            kind = mode as typeof kind
                            clearMessage()
                        }}
                    >
                        {[t('그림만', 'Image only'), t('그림체만', 'Style tags'), t('직접 선택', 'Choose fields')][i]}
                    </button>
                {/each}
            </div>
            {#if kind === 'none'}
                <p>
                    {t(
                        '원본에 있던 생성 기록을 빼고 저장해요. 그림에 보이는 글자와 말풍선은 남아요.',
                        'Removes generation notes. Text and bubbles visible in the drawing stay in the image.'
                    )}
                </p>
            {:else}
                <p>
                    {t(
                        '아래에서 고른 내용은 PNG를 받은 사람도 읽을 수 있어요. 참조 사진과 원본 생성 기록은 넣지 않아요.',
                        'Recipients can read the selected text. Reference photos and the original generation record stay out.'
                    )}
                </p>
                {#if kind === 'style'}
                    <label class="entry"
                        >{t('공유할 그림체 태그', 'Style tags to share')}
                        <textarea
                            {disabled}
                            maxlength="32000"
                            rows="3"
                            bind:value={style}
                            placeholder={t(
                                '알려 주고 싶은 태그만 적어 주세요.',
                                'Enter just the tags you want to share.'
                            )}
                        ></textarea>
                    </label>
                {:else}
                    <label class="entry"
                        >{t('공유할 장면·기본 태그', 'Scene and base tags to share')}
                        <textarea {disabled} maxlength="32000" rows="4" bind:value={scene}></textarea>
                    </label>
                    {#if fields.people.length}
                        <div class="cast">
                            <strong>{t('인물 태그', 'Character tags')}</strong>
                            {#each fields.people as person, i}
                                <label>
                                    <input
                                        type="checkbox"
                                        {disabled}
                                        value={i}
                                        bind:group={selected}
                                        aria-label={t('인물 ', 'Character ') + (i + 1) + t(' 태그 포함', ' tags')}
                                    />
                                    <span
                                        ><b>{i + 1}</b>
                                        {person.prompt}
                                        {#if selected.includes(i) && includeNegative && person.negative}
                                            <small>{t('제외', 'Exclude')} · {person.negative}</small>
                                        {/if}
                                        {#if selected.includes(i) && person.center}
                                            <small
                                                >{t('위치', 'Position')} · {Math.round(person.center.x * 100)}%, {Math.round(
                                                    person.center.y * 100
                                                )}%</small
                                            >
                                        {/if}
                                    </span>
                                </label>
                            {/each}
                        </div>
                        {#if fields.people.some((p, i) => p.center && selected.includes(i))}
                            <label
                                ><input type="checkbox" {disabled} bind:checked={includePosition} />{t(
                                    '선택한 인물 위치 포함',
                                    'Include selected positions'
                                )}</label
                            >
                        {/if}
                    {/if}
                    {#if negative || fields.negative || fields.people.some((p, i) => p.negative && selected.includes(i))}
                        <label
                            ><input type="checkbox" {disabled} bind:checked={includeNegative} />{t(
                                '네거티브 태그 포함',
                                'Include negative tags'
                            )}</label
                        >
                        {#if includeNegative && fields.negative}
                            <textarea
                                {disabled}
                                aria-label={t('공유할 네거티브 태그', 'Negative tags to share')}
                                maxlength="32000"
                                rows="2"
                                bind:value={negative}
                            ></textarea>
                        {/if}
                    {/if}
                    {#if fields.seed != null}
                        <label
                            ><input type="checkbox" {disabled} bind:checked={includeSeed} />{t(
                                '시드 포함',
                                'Include seed'
                            )} · {fields.seed}</label
                        >
                    {/if}
                {/if}
                {#if missing}<small
                        >{t('공유할 태그를 적거나 인물을 선택해 주세요.', 'Add tags or choose a character.')}</small
                    >{/if}
            {/if}
            <button class="solid save" disabled={disabled || missing} onclick={save}>
                {#if done}<CheckIcon size={16} />{:else}<DownloadIcon size={16} />{/if}
                {pending
                    ? t('사본 만드는 중…', 'Preparing…')
                    : kind === 'none'
                      ? t('그림만 PNG로 저장', 'Save image only')
                      : t('태그를 담아 PNG로 저장', 'Save PNG with tags')}
            </button>
            {#if done}<small role="status">{t('PNG 사본 다운로드를 시작했어요.', 'PNG download started.')}</small>{/if}
            {#if problem}<small role="alert">{problem}</small>{/if}
        </div>
    {/if}
</details>

<style>
    .share {
        max-width: 100%;
        min-width: 0;
    }
    .body {
        font-size: 13px;
        line-height: 1.55;
        overflow-wrap: anywhere;
    }
    .modes {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 4px;
    }
    .modes button {
        font-size: 12px;
        min-width: 0;
        padding: 8px 3px;
        white-space: normal;
        word-break: keep-all;
        line-height: 1.35;
    }
    .body p,
    .body small {
        color: var(--soft);
        margin: 0;
        display: block;
    }
    .body .entry {
        display: grid;
        gap: 4px;
    }
    .body label {
        display: flex;
        gap: 7px;
        align-items: flex-start;
        cursor: pointer;
        min-height: 28px;
    }
    .body input[type='checkbox'] {
        flex-shrink: 0;
        margin-top: 3px;
    }
    .cast {
        display: grid;
        gap: 6px;
        border-block: 1px solid var(--edge);
        padding: 8px 0;
    }
    .cast b {
        font-variant-numeric: tabular-nums;
        color: var(--soft);
    }
    .save {
        width: 100%;
        min-height: 37px;
    }
</style>
