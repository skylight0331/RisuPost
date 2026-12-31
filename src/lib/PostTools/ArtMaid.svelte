<script lang="ts">
    import { untrack, tick } from 'svelte'
    import { BookOpenIcon, CheckIcon, ShirtIcon, Undo2Icon } from '@lucide/svelte'
    import { applyMaidSelection, readMaidCast, reviewMaidSelection, type MaidIssue } from 'src/ts/postTools/artMaid'
    import type { CardScope, ScopedCard } from 'src/ts/postTools/artOptions'
    import { maxCast } from 'src/ts/postTools/artCast'

    let {
        source,
        ownerName,
        ko,
        cards,
        close,
        change
    }: {
        source: string
        ownerName: string
        ko: boolean
        cards: ScopedCard[]
        close: () => void
        change: (cards: ScopedCard[], focus: string) => void
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    const title = (name: string, i: number) => name.trim() || t('이름 없음 ', 'Unnamed ') + (i + 1)
    // The caller keys the sheet by source and chat. Only parse on an explicit open.
    const review = $state(untrack(() => readMaidCast(source, ownerName)))
    let focus = $state(0)
    let filter = $state('')
    let scope = $state<CardScope>('chat')
    let enabled = $state(true)
    let before = $state.raw<ScopedCard[]>()
    let saved = $state<string[]>([])
    let anchor: HTMLElement
    const row = $derived(review.people[focus])
    const taken = $derived(review.people.filter((p) => p.take).length)
    const room = $derived(maxCast - cards.filter((c) => (c.scope ?? 'chat') === scope).length)
    const plan = $derived(reviewMaidSelection(review.people, cards, scope))
    const same = (v: string) => v?.normalize('NFKC').trim().toLowerCase()
    const matches = $derived(
        review.people
            .map((person, i) => ({ person, i }))
            .filter(
                ({ person }) =>
                    !filter.trim() || [person.name, person.aliases].some((label) => same(label).includes(same(filter)))
            )
    )
    const checked = $derived(matches.length > 0 && matches.every(({ person }) => person.take))
    const hidden = $derived(taken - matches.filter(({ person }) => person.take).length)
    function search(value: string) {
        filter = value
        if (matches.length && !matches.some((m) => m.i === focus)) focus = matches[0].i
    }
    const current = $derived(
        row?.name?.trim() && cards.find((c) => same(c.name) === same(row.name) && (c.scope ?? 'chat') === scope)
    )
    const issues = $derived({
        name: t('먼저 이름을 적어 주세요.', 'Enter a name.'),
        duplicate: t('선택한 인물끼리 이름이 겹칩니다.', 'Two selections have the same name.'),
        existing: t(
            '기존 인물에 외형을 추가하거나 이름을 바꿔 주세요.',
            'Append to the existing character or change the name.'
        ),
        other: t(
            '이미 쓰는 이름입니다. 이름이나 적용 범위를 바꿔 주세요.',
            'Name in use. Change the name or the scope.'
        ),
        capacity: t('이 범위에 빈자리가 부족합니다.', 'Too many new characters for this scope.'),
        forms: t('기존 외형을 포함해 1~6개를 골라 주세요.', 'Choose 1–6 forms, including existing ones.'),
        outfits: t('외형마다 의상을 여섯 벌까지 고를 수 있습니다.', 'Select up to six outfits per form.'),
        none: t('외형 태그가 없으면 의상을 하나 이상 고르세요.', 'Choose at least one outfit for a form without tags.'),
        same: t(
            '같은 외형과 의상이 이미 있습니다. 중복된 외형을 빼 주세요.',
            'Deselect the form already in the wardrobe.'
        )
    } satisfies Record<MaidIssue, string>)
    const failures = $derived({
        unsupported: t(
            '이 버전의 자료는 읽을 수 없습니다. Asset Maid에서 최신 형식으로 저장해 주세요.',
            'Save the character in Asset Maid using the current format.'
        ),
        conflict: t(
            '저장 기록이 둘 이상입니다. Asset Maid에서 사용할 기록을 먼저 확인하세요.',
            'Resolve duplicate records in Asset Maid first.'
        ),
        invalid: t(
            '인물 기록을 읽을 수 없습니다. 원본은 그대로 유지됩니다.',
            'Unreadable document. The original has been preserved.'
        ),
        large: t(
            '인물 자료가 너무 큽니다. PNG에서 태그를 가져올 수도 있습니다.',
            'Too much data. You can import tags from PNG instead.'
        ),
        empty: t('저장된 인물 태그나 의상 정보가 없습니다.', 'No saved visual tags or outfits found.')
    })
    function chooseScope() {
        review.people.forEach((p) => (p.append = false))
    }
    async function jump(index: number) {
        filter = ''
        focus = index
        await tick()
        if (!before) anchor?.querySelector<HTMLElement>('.actors .active button')?.focus()
        else anchor?.scrollIntoView({ block: 'nearest' })
    }
    async function apply() {
        if (before) return
        const updated = applyMaidSelection(review.people, cards, scope, enabled)
        if (!updated) return
        before = cards
        saved = plan.changes.map((c) => c.name)
        change(updated.cards, updated.ids[0])
        await jump(focus)
    }
    function undo() {
        if (!before) return
        change(before, before[0]?.id ?? '')
        before = undefined
        saved = []
    }
</script>

<section class="transfer vflow" bind:this={anchor}>
    <div class="line spread">
        <h3 class="line"><BookOpenIcon size={17} />Asset Maid <span>{t('인물과 옷장', 'Cast & wardrobe')}</span></h3>
        {#if !before}<button class="ghost" onclick={close}>{t('닫기', 'Close')}</button>{/if}
    </div>
    {#if before}
        <div class="complete compact-flow">
            <strong class="line"><CheckIcon size={17} />{t('가져왔습니다', 'Imported')}</strong>
            <p>{saved.join(' · ')}</p>
            <div class="line">
                <button class="solid" onclick={close}>{t('인물 확인', 'View cast')}</button>
                <button onclick={undo}><Undo2Icon size={14} />{t('가져오기 되돌리기', 'Undo import')}</button>
            </div>
        </div>
    {:else if review.error}
        <p role="status" class="sub">{failures[review.error]}</p>
    {:else}
        <p class="sub">
            {t(
                '체크한 인물과 외형, 의상 태그만 복사합니다. 참조 사진과 연결 설정은 제외합니다. 원본 변경이나 모델 호출은 없습니다.',
                'Copies selected cast, appearance and outfit tags locally. Photos and connections stay out. No model call or changes to the source.'
            )}
        </p>
        {#if review.limited}<p class="bad" role="status">
                {t(
                    '일부 자료가 길거나 연결을 확인할 수 없어 생략했습니다. 아래에 보이는 내용만 가져옵니다.',
                    'Some data was too long or could not be matched. Only previewed fields will be imported.'
                )}
            </p>{/if}
        <div class="line spread scope">
            <label
                >{t('저장 범위', 'Save to')}
                <select
                    aria-label={t('가져올 인물의 저장 범위', 'Import scope')}
                    bind:value={scope}
                    onchange={chooseScope}
                >
                    <option value="chat">{t('이 채팅만', 'This chat')}</option>
                    <option value="character">{t('이 캐릭터만', 'This character')}</option>
                    <option value="global">{t('전체 캐릭터', 'All characters')}</option>
                </select>
                <span class="num">{t('남은 자리 ', 'Free slots ')}{room}</span>
            </label>
            <label class="toggle"
                ><input type="checkbox" bind:checked={enabled} />{t(
                    '새 인물 기본 등장',
                    'Enable new cast by default'
                )}</label
            >
        </div>
        <div class="columns">
            <div class="compact-flow">
                <div class="line spread">
                    <strong>{t('인물', 'Cast')} <span class="num">{taken} / {review.people.length}</span></strong>
                    <button
                        class="link"
                        disabled={!matches.length}
                        onclick={() => {
                            const value = !checked
                            for (const { person } of matches) person.take = value
                        }}
                    >
                        {filter.trim()
                            ? checked
                                ? t('검색 결과 해제', 'Clear matches')
                                : t('검색 결과 선택', 'Select matches')
                            : checked
                              ? t('선택 해제', 'Clear all')
                              : t('전체 선택', 'Select all')}
                    </button>
                </div>
                {#if review.people.length > 6}
                    <input
                        type="search"
                        aria-label={t('가져올 인물 검색', 'Search import list')}
                        placeholder={t('이름이나 별칭 검색', 'Name or alias')}
                        value={filter}
                        oninput={(e) => search(e.currentTarget.value)}
                    />
                    {#if hidden > 0}<button class="link" onclick={() => search('')}
                            >{t('검색 밖에서 선택한 인물 ', 'Selected outside search ')}{hidden} · {t(
                                '전체 보기',
                                'Show all'
                            )}</button
                        >{/if}
                    {#if !matches.length}<p role="status" class="sub">
                            {t('일치하는 인물이 없습니다.', 'No matching characters.')}
                        </p>{/if}
                {/if}
                <div class="scroll actors">
                    {#each matches as { person, i } (i)}
                        <div class:active={i === focus}>
                            <input
                                type="checkbox"
                                aria-label={t('인물 선택 ', 'Select character ') + (i + 1)}
                                bind:checked={person.take}
                                onchange={(e) => {
                                    if (e.currentTarget.checked) focus = i
                                }}
                            />
                            <button aria-pressed={i === focus} onclick={() => (focus = i)}>
                                <strong>{title(person.name, i)}</strong>
                                <span class="num"
                                    >{t('외형 ', 'Forms ')}{person.forms.filter((f) => f.take).length} · {t(
                                        '의상 ',
                                        'Outfits '
                                    )}{person.forms
                                        .filter((f) => f.take)
                                        .reduce((n, f) => n + f.outfits.filter((o) => o.take).length, 0)}</span
                                >
                            </button>
                        </div>
                    {/each}
                </div>
            </div>
            <div class="compact-flow detail">
                <div class="pair">
                    <label
                        >{t('가져올 이름', 'Character name')}<input
                            bind:value={row.name}
                            maxlength="60"
                            oninput={() => (row.append = false)}
                        /></label
                    >
                    <label
                        >{t('별칭', 'Aliases')}<input
                            bind:value={row.aliases}
                            disabled={!!current && row.append}
                            maxlength="180"
                        /></label
                    >
                </div>
                {#if current}
                    <label class="toggle extra"
                        ><input type="checkbox" bind:checked={row.append} />{t(
                            '기존 인물에 외형만 추가',
                            'Append forms to existing character'
                        )} · {1 + (current.forms?.length ?? 0)} / 6</label
                    >
                    <p class="sub">
                        {t(
                            '기존 인물의 별칭, 기본 외형과 현재 의상은 유지됩니다.',
                            'The existing aliases, form and current outfit are preserved.'
                        )}
                    </p>
                {/if}
                <div class="scroll forms compact-flow">
                    {#each row.forms as form, i}
                        <section class:off={!form.take}>
                            <div class="line spread">
                                <label class="toggle"
                                    ><input
                                        type="checkbox"
                                        aria-label={t('외형 선택 ', 'Select form ') + (i + 1)}
                                        bind:checked={form.take}
                                    /><strong>{form.name || t('기본 외형', 'Default form')}</strong></label
                                >
                                <span class="num"
                                    ><ShirtIcon size={13} />{form.outfits.filter((o) => o.take).length} / {form.outfits
                                        .length}</span
                                >
                            </div>
                            {#if form.prompt}<p class="tags">{form.prompt}</p>{/if}
                            {#if form.negative}<p class="tags"><b>{t('제외', 'Exclude')}</b> {form.negative}</p>{/if}
                            {#each form.outfits as o, j}
                                <label class="suit">
                                    <input
                                        type="checkbox"
                                        disabled={!form.take}
                                        aria-label={t('의상 선택 ', 'Select outfit ') + (i + 1) + '-' + (j + 1)}
                                        bind:checked={o.take}
                                    />
                                    <span
                                        >{o.name || t('의상 ', 'Outfit ') + (j + 1)}
                                        {#if o.primary}<b>{t('기본', 'Default')}</b>{/if}
                                        <small class="sub">{o.tags}</small>
                                    </span>
                                </label>
                            {/each}
                        </section>
                    {/each}
                </div>
            </div>
        </div>
        <footer class="line spread">
            {#if plan.issue}
                <button class="link danger" onclick={() => jump(plan.index)}
                    >{title(review.people[plan.index].name, plan.index)} · {issues[plan.issue]}</button
                >
            {:else}
                <span class="sub"
                    >{taken
                        ? t(
                              '새 인물은 선택한 첫 외형을 기본으로 씁니다.',
                              'First selected form becomes the default on new cards.'
                          )
                        : t('체크박스로 가져올 인물을 고르세요.', 'Check the people you want to import.')}</span
                >
            {/if}
            <button class="solid" disabled={!plan.changes.length} onclick={apply}
                ><CheckIcon size={15} />{t('선택한 인물 가져오기', 'Import selected')} · {taken}</button
            >
        </footer>
    {/if}
</section>

<style>
    .transfer {
        container-type: inline-size;
        padding: 16px;
        border: 1px solid var(--edge);
        border-radius: 14px;
        background: var(--surface);
        gap: 12px;
    }
    .transfer h3 span {
        font-weight: 500;
        color: var(--soft);
    }
    .scope {
        border-block: 1px solid var(--edge);
        padding: 10px 0;
    }
    .scope label {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 13px;
    }
    .scope select {
        width: auto;
    }
    .columns {
        display: grid;
        grid-template-columns: minmax(170px, 30%) minmax(0, 1fr);
        gap: 18px;
    }
    .actors {
        display: grid;
        gap: 6px;
        max-height: 425px;
    }
    .actors > div {
        display: flex;
        align-items: center;
        padding: 0 0 0 10px;
        min-width: 0;
        gap: 4px;
        border: 1px solid var(--edge);
        border-radius: 10px;
    }
    .actors .active,
    .extra {
        background: var(--tint);
        border-color: var(--accent);
    }
    .actors button {
        flex-direction: column;
        flex: 1;
        gap: 1px;
        padding: 9px;
        border: none;
        align-items: flex-start;
        background: none;
        text-align: left;
    }
    .actors strong {
        width: 100%;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }
    .extra {
        padding: 8px 10px;
        border-radius: 9px;
    }
    .forms {
        max-height: clamp(255px, 48vh, 530px);
    }
    .forms section {
        padding: 13px;
        background: var(--art-paper);
        border-radius: 10px;
        border: 1px solid var(--edge);
    }
    .forms .num {
        display: flex;
        align-items: center;
        gap: 5px;
    }
    .forms b {
        margin-left: 3px;
        padding: 2px 5px;
        border-radius: 5px;
        font-size: 11px;
        color: var(--accent-ink);
        background: var(--tint);
    }
    .forms .off {
        background: transparent;
        color: var(--soft);
    }
    .tags {
        color: var(--soft);
        margin: 6px 0 0 24px;
        font-size: 13px;
        user-select: text;
    }
    .suit {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        margin-top: 10px;
        padding-top: 10px;
        align-items: start;
        gap: 9px;
        cursor: pointer;
        border-top: 1px solid var(--edge);
    }
    .suit input {
        margin-top: 4px;
    }
    .suit small {
        display: block;
        user-select: text;
    }
    footer {
        border-top: 1px solid var(--edge);
        padding-top: 12px;
    }
    footer :first-child {
        flex: 1 1 170px;
        justify-content: flex-start;
        text-align: left;
    }
    .complete {
        background: var(--tint);
        border-radius: 10px;
        padding: 14px;
    }
    @container (max-width:560px) {
        .columns {
            grid-template-columns: minmax(0, 1fr);
            gap: 12px;
        }
        .actors {
            max-height: 144px;
            grid-template-columns: repeat(auto-fit, minmax(min(144px, 100%), 1fr));
        }
        .scope {
            gap: 10px;
        }
        .detail .pair {
            gap: 8px;
        }
        .forms section {
            padding: 10px;
        }
        footer button.solid {
            width: 100%;
        }
    }
    @container (max-width:330px) {
        .detail .pair {
            grid-template-columns: minmax(0, 1fr);
        }
    }
</style>
