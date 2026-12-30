<script lang="ts">
    import { CheckIcon, MinusIcon, PlusIcon, Settings2Icon, Trash2Icon } from '@lucide/svelte'
    import { untrack } from 'svelte'
    import { prefs, preferences, books, paperNames, sameLook, type ReaderLook } from 'src/ts/story/preferences'
    import type { Desk } from 'src/ts/story/desk'
    import { tapZones } from 'src/ts/story/pagination'
    import { loadLocalFont } from 'src/ts/story/font'
    let { desk, look }: { desk: Desk; look: ReaderLook } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const before = untrack(() => ({ reader: $prefs.reader, custom: desk.shelf.data.custom }))
    let source = $state('')
    let editing = $state(-1)
    let rename = $state('')
    let remove = $state(false)
    const currentName = $derived(
        source ||
            $prefs.looks.find((x) => active(x.look))?.name ||
            paperNames[books.findIndex(active)]?.[ko ? 0 : 1] ||
            ''
    )
    const changed = $derived(
        !!currentName &&
            !active(
                books[paperNames.findIndex((x) => x.some((label) => label === currentName))] ??
                    $prefs.looks.find((x) => x.name === currentName)?.look
            )
    )
    function loadStyle(value: ReaderLook, title: string) {
        source = title
        editing = -1
        error = ''
        if (scoped) desk.shelf.change({ custom: { ...value } })
        else preferences({ reader: { ...value } })
    }
    function duplicate(value: string, index = -1) {
        const label = value.trim().normalize('NFC').toLocaleLowerCase()
        return (
            !label ||
            paperNames.some((pair) => pair.some((s) => s.toLocaleLowerCase() === label)) ||
            $prefs.looks.some((v, i) => i !== index && v.name.normalize('NFC').toLocaleLowerCase() === label)
        )
    }
    function changeSaved(action: 'rename' | 'replace' | 'duplicate' | 'delete') {
        const item = $prefs.looks[editing]
        if (!item) return
        const looks = $prefs.looks.slice()
        if (action === 'delete') {
            looks.splice(editing, 1)
            if (source === item.name) source = ''
        } else if (action === 'duplicate') {
            let suffix = 2
            let title = item.name.slice(0, 27) + ' ' + suffix
            while (duplicate(title)) title = item.name.slice(0, 27) + ' ' + ++suffix
            looks.push({ ...item, name: title })
        } else if (action === 'rename') {
            if (duplicate(rename, editing)) {
                error = t('다른 이름을 입력하세요.', 'Use a different name.')
                return
            }
            looks[editing] = { ...item, name: rename.trim() }
            if (source === item.name) source = rename.trim()
        } else {
            looks[editing] = { ...item, look: { ...look } }
            source = item.name
        }
        preferences({ looks })
        error = ''
        editing = -1
    }
    let name = $state('')
    let tested = $state('')
    let error = $state('')
    let fontStatus = $state('')
    const scoped = $derived(!!desk.shelf.data.custom)
    function update(next: Partial<ReaderLook>) {
        const value = { ...look, ...next }
        if (scoped) desk.shelf.change({ custom: value })
        else preferences({ reader: value })
    }
    function saveStyle() {
        const next = name.trim()
        if (duplicate(next)) {
            error = t('다른 이름을 입력하세요.', 'Use a different name.')
            return
        }
        preferences({ looks: [...$prefs.looks, { name: next, look: { ...look } }] })
        source = next
        name = ''
        error = ''
        editing = -1
    }
    async function useFont(file: File) {
        if (!file) return
        try {
            await loadLocalFont(file)
            update({ font: 'custom' })
            fontStatus = file.name
        } catch {
            fontStatus = t(
                '글꼴을 불러올 수 없어 기기 글꼴로 표시해요.',
                'Unable to load font. Using a local fallback.'
            )
        }
    }
    const colors = $derived([
        ['cream', t('종이', 'Paper')],
        ['ink', t('먹빛', 'Ink')],
        ['white', t('흰색', 'White')],
        ['black', t('검정', 'Black')],
        ['theme', t('테마', 'Theme')]
    ] as const)
    const controls = $derived([
        ['size', t('글자 크기', 'Font size'), 12, 38, 1, 'px'],
        ['leading', t('줄 간격', 'Line height'), 1.3, 2.2, 0.1, ''],
        ['gap', t('문단 간격', 'Paragraph gap'), 0.2, 1.8, 0.1, 'em'],
        ['spacing', t('자간', 'Letter spacing'), -0.03, 0.08, 0.01, 'em'],
        ['margin', t('여백', 'Margin'), 8, 80, 4, 'px'],
        ['width', t('본문 너비', 'Column width'), 320, 920, 20, 'px']
    ] as const)
    const names = $derived({ prev: t('이전', 'Previous'), next: t('다음', 'Next'), tools: t('도구', 'Tools') })
    const zones = $derived(tapZones(look))
    const fontNames = $derived({
        serif: t('명조', 'Serif'),
        sans: t('고딕', 'Sans'),
        system: t('기기', 'System'),
        custom: t('내 글꼴', 'My font')
    })
    function active(v?: ReaderLook) {
        return !!v && sameLook(look, v)
    }
</script>

<div class="looks st-stack">
    <div class="st-row">
        <h3>{t('내 모양', 'Presets')}</h3>
        <select
            class="st-push"
            aria-label={t('적용 범위', 'Scope')}
            value={scoped ? 'chat' : 'device'}
            onchange={(e) => {
                source = ''
                desk.shelf.change({ custom: e.currentTarget.value === 'chat' ? { ...look } : undefined })
            }}
        >
            <option value="device">{t('이 기기 기본', 'Device default')}</option>
            <option value="chat">{t('이 채팅만', 'This chat')}</option>
        </select>
    </div>
    {#if currentName}<small>{currentName}{changed ? t(' · 변경됨', ' · Modified') : ''}</small>{/if}
    <div class="gridbook">
        {#each books as value, i}
            <button
                class="pick"
                data-paper={value.paper}
                aria-pressed={active(value)}
                onclick={() => loadStyle(value, paperNames[i][ko ? 0 : 1])}
            >
                <span
                    >{paperNames[i][ko ? 0 : 1]}
                    {#if active(value)}<CheckIcon size={15} />{/if}</span
                >
                <small
                    >{fontNames[value.font]}
                    {value.size} · {value.hand === 'left'
                        ? t('왼손', 'Left')
                        : value.spread === 'two'
                          ? t('두 쪽', 'Spread')
                          : t('기본', 'Default')}</small
                >
            </button>
        {/each}
    </div>
    {#each $prefs.looks as saved, i}
        <div class="st-row">
            <button class="st-fill" aria-pressed={active(saved.look)} onclick={() => loadStyle(saved.look, saved.name)}
                >{saved.name}</button
            >
            <button
                aria-expanded={editing === i}
                aria-label={t('모양 관리', 'Manage style') + ' ' + saved.name}
                onclick={() => {
                    editing = editing === i ? -1 : i
                    rename = saved.name
                    remove = false
                    error = ''
                }}><Settings2Icon size={16} /></button
            >
        </div>
        {#if editing === i}
            <div class="st-stack st-card">
                {#if remove}
                    <span>{saved.name} · {t('저장한 모양을 삭제할까요?', 'Remove this saved style?')}</span>
                    <div class="st-row">
                        <button onclick={() => (remove = false)}>{t('취소', 'Cancel')}</button>
                        <button class="st-push" onclick={() => changeSaved('delete')}>{t('삭제', 'Remove')}</button>
                    </div>
                {:else}
                    <div class="st-row">
                        <input
                            class="st-fill"
                            maxlength="32"
                            aria-label={t('새 이름', 'New name')}
                            bind:value={rename}
                        />
                        <button
                            disabled={!rename.trim() || rename.trim() === saved.name}
                            onclick={() => changeSaved('rename')}>{t('이름 변경', 'Rename')}</button
                        >
                    </div>
                    <div class="st-row">
                        <button onclick={() => changeSaved('duplicate')}>{t('복제', 'Duplicate')}</button>
                        <button disabled={active(saved.look)} onclick={() => changeSaved('replace')}
                            >{t('지금 모양으로 변경', 'Update from current')}</button
                        >
                        <button
                            class="st-push"
                            aria-label={t('모양 삭제', 'Remove style')}
                            onclick={() => (remove = true)}><Trash2Icon size={16} /></button
                        >
                    </div>
                {/if}
            </div>
        {/if}
    {/each}
    <div class="st-row">
        <input
            class="st-fill"
            maxlength="32"
            placeholder={t('모양 이름', 'Style name')}
            aria-label={t('모양 이름', 'Style name')}
            bind:value={name}
        />
        <button disabled={!name.trim()} onclick={saveStyle}>{t('새 모양으로 저장', 'Save a copy')}</button>
    </div>
    {#if error}<small role="alert">{error}</small>{/if}
    <div class="rule st-row">
        {#each colors as [v, label]}
            <button
                class="swatch"
                aria-pressed={look.paper === v}
                onclick={() => update({ paper: v, textColor: undefined, accent: undefined })}
                ><i data-paper={v}></i>{label}</button
            >
        {/each}
    </div>
    <label
        >{t('글꼴', 'Typeface')}
        <select value={look.font} onchange={(e) => update({ font: e.currentTarget.value as ReaderLook['font'] })}>
            {#each Object.entries(fontNames) as [id, label]}<option value={id}>{label}</option>{/each}
        </select>
    </label>
    {#if look.font === 'custom'}
        <input
            type="file"
            accept=".ttf,.otf"
            aria-label={fontNames.custom}
            onchange={(e) => useFont(e.currentTarget.files?.[0])}
        />
        <small
            >{fontStatus ||
                t(
                    '이 기기에 보관합니다. 없을 때는 기기 글꼴을 씁니다.',
                    'Stored locally with a system fallback.'
                )}</small
        >
    {/if}
    {#each controls as [key, label, min, max, step, suffix]}
        <div class="stepper">
            <span>{label}</span>
            <button
                aria-label={label + ' −'}
                disabled={look[key] <= min}
                onclick={() => update({ [key]: Math.max(min, +(look[key] - step).toFixed(2)) })}
                ><MinusIcon size={15} /></button
            >
            <span>{look[key]}{suffix}</span>
            <button
                aria-label={label + ' +'}
                disabled={look[key] >= max}
                onclick={() => update({ [key]: Math.min(max, +(look[key] + step).toFixed(2)) })}
                ><PlusIcon size={15} /></button
            >
        </div>
    {/each}
    <label
        >{t('유저 턴 숨기기', 'Hide user turns')}<input
            type="checkbox"
            checked={!!look.hideUserTurns}
            onchange={(e) => update({ hideUserTurns: e.currentTarget.checked })}
        /></label
    >
    <label
        >{t('끝 페이지에 상태창 표시', 'Show status panel on last page')}<input
            type="checkbox"
            checked={look.showStatsOnEnd ?? true}
            onchange={(e) => update({ showStatsOnEnd: e.currentTarget.checked })}
        /></label
    >
    <details>
        <summary>{t('글과 삽화', 'Text & pictures')}</summary>
        <div class="st-stack">
            <label
                >{t('화자 이름', 'Speaker names')}
                <select
                    value={look.names}
                    onchange={(e) => update({ names: e.currentTarget.value as ReaderLook['names'] })}
                >
                    <option value="change">{t('바뀔 때', 'On change')}</option><option value="always"
                        >{t('매 문단', 'Each paragraph')}</option
                    ><option value="never">{t('숨기기', 'Hide')}</option>
                </select>
            </label>
            <label
                >{t('삽화', 'Pictures')}
                <select
                    value={look.images ? (look.imageSize ?? 'fit') : 'off'}
                    onchange={(e) =>
                        update({
                            images: e.currentTarget.value !== 'off',
                            imageSize: e.currentTarget.value === 'small' ? 'small' : 'fit'
                        })}
                >
                    <option value="fit">{t('너비 맞춤', 'Fit width')}</option><option value="small"
                        >{t('작게', 'Small')}</option
                    ><option value="off">{t('숨기기', 'Hide')}</option>
                </select>
            </label>
            {#each [['bold', t('굵은 글씨', 'Bold')], ['vertical', t('세로쓰기', 'Vertical')], ['progress', t('쪽 번호', 'Page numbers')]] as [key, title]}
                <label
                    >{title}<input
                        type="checkbox"
                        checked={!!look[key]}
                        onchange={(e) => update({ [key]: e.currentTarget.checked })}
                    /></label
                >
            {/each}
            <label
                >{t('첫 줄 들여쓰기', 'First line')}
                <select
                    value={Number(look.indent)}
                    onchange={(e) =>
                        update({ indent: e.currentTarget.value === '0.5' ? 0.5 : e.currentTarget.value === '1' })}
                >
                    <option value={0}>{t('없음', 'None')}</option><option value={0.5}>{t('0.5자', '0.5 em')}</option
                    ><option value={1}>{t('1자', '1 em')}</option>
                </select>
            </label>
            <label
                >{t('양쪽 정렬', 'Justify')}<input
                    type="checkbox"
                    checked={look.align === 'justify'}
                    onchange={(e) => update({ align: e.currentTarget.checked ? 'justify' : 'start' })}
                /></label
            >
            <label
                >{t('글자색', 'Text')}<input
                    type="color"
                    value={look.textColor ?? '#342823'}
                    onchange={(e) => update({ textColor: e.currentTarget.value })}
                /></label
            >
            <label
                >{t('강조색', 'Accent')}<input
                    type="color"
                    value={look.accent ?? '#955445'}
                    onchange={(e) => update({ accent: e.currentTarget.value })}
                /></label
            >
            <button onclick={() => update({ textColor: undefined, accent: undefined })}
                >{t('기본 대비로', 'Restore contrast')}</button
            >
        </div>
    </details>
    <details>
        <summary>{t('쪽 넘기기', 'Page turns')}</summary>
        <div class="st-stack">
            <label
                >{t('펼침', 'Layout')}
                <select
                    value={look.spread}
                    onchange={(e) => update({ spread: e.currentTarget.value as ReaderLook['spread'] })}
                >
                    <option value="auto">{t('자동', 'Auto')}</option><option value="one">{t('한 쪽', 'Single')}</option
                    ><option value="two">{t('넓을 때 두 쪽', 'Spread if space allows')}</option>
                </select>
            </label>
            <div class="st-row">
                {#each ['center', 'left', 'right', 'buttons'] as const as hand, i}
                    <button
                        aria-pressed={look.hand === hand}
                        onclick={() => {
                            update({
                                hand,
                                taps: hand === 'left' ? ['next', 'tools', 'prev'] : ['prev', 'tools', 'next']
                            })
                            tested = ''
                        }}
                    >
                        {(ko ? ['기본', '왼손', '오른손', '버튼만'] : ['Default', 'Left', 'Right', 'Buttons'])[i]}
                    </button>
                {/each}
            </div>
            {#if look.hand !== 'buttons'}
                {#if look.hand !== 'center'}<label
                        >{t('넓은 쪽', 'Wide zone')}
                        {look.zone}%<input
                            type="range"
                            min="35"
                            max="55"
                            value={look.zone}
                            oninput={(e) => update({ zone: +e.currentTarget.value })}
                        /></label
                    >{/if}
                <div class="test">
                    {#each zones as zone, i}<button
                            style:width={zone + '%'}
                            onclick={() => (tested = names[look.taps[i]])}>{names[look.taps[i]]}<br />{zone}%</button
                        >{/each}
                </div>
                <small aria-live="polite"
                    >{t('눌러서 시험하기 · ', 'Try tapping · ')}{tested ||
                        t('책장은 그대로예요.', 'No pages will turn.')}</small
                >
                <label
                    >{t('밀어서 넘기기', 'Swipe')}<input
                        type="checkbox"
                        checked={look.swipe}
                        onchange={(e) => update({ swipe: e.currentTarget.checked })}
                    /></label
                >
            {/if}
            <label
                >{t('동작 줄이기', 'Reduce motion')}<input
                    type="checkbox"
                    checked={look.reduced}
                    onchange={(e) => update({ reduced: e.currentTarget.checked })}
                /></label
            >
        </div>
    </details>
    <div class="st-row">
        <button
            onclick={() => {
                source = ''
                desk.shelf.change({ custom: before.custom })
                preferences({ reader: before.reader })
            }}>{t('원래대로', 'Revert')}</button
        >
        <button class="st-push" onclick={() => loadStyle(books[0], paperNames[0][ko ? 0 : 1])}
            >{t('기본값 복원', 'Restore defaults')}</button
        >
    </div>
</div>

<style>
    .gridbook {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 9px;
    }
    .gridbook .pick {
        display: grid;
        justify-content: stretch;
        gap: 5px;
        align-items: center;
        text-align: start;
        border: 1px solid var(--st-line);
        color: var(--page-text);
        background: var(--paper);
        padding: 13px;
        font-size: 14px;
    }
    .pick[aria-pressed='true'] {
        box-shadow: 0 0 0 2px var(--st-tone);
    }
    .pick span {
        display: flex;
        justify-content: space-between;
        font-weight: 700;
    }
    .gridbook small {
        font-size: 12px;
        color: inherit;
        opacity: 0.86;
    }
    .looks select {
        font-size: 14px;
    }
    .looks label {
        justify-content: space-between;
        min-height: 35px;
    }
    .stepper {
        display: grid;
        grid-template-columns: minmax(65px, 1fr) 38px 68px 38px;
        align-items: center;
    }
    .stepper span:nth-child(3) {
        text-align: center;
        font-variant-numeric: tabular-nums;
        font-size: 13px;
    }
    .stepper button {
        background: transparent;
    }
    details,
    .rule {
        border-top: 1px solid var(--st-line);
        padding-top: 12px;
    }
    summary {
        cursor: pointer;
        font-weight: 620;
        padding: 8px 0;
    }
    details > div {
        margin: 14px 0;
    }
    .test {
        display: flex;
        gap: 2px;
        height: 86px;
    }
    .test button {
        font-size: 12px;
        padding: 4px 0;
    }
    .looks .swatch {
        font-size: 11px;
        padding: 4px;
        background: none;
        border-radius: 7px;
        gap: 4px;
        flex-direction: column;
        flex: 1;
    }
    .swatch i {
        width: 26px;
        height: 26px;
        border: 1px solid var(--st-line);
        border-radius: 50%;
        background: var(--paper);
    }
    .rule {
        gap: 3px;
    }
</style>
