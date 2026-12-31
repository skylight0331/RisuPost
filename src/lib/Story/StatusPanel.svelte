<script lang="ts">
    import { PinIcon, PinOffIcon, XIcon, ChevronRightIcon, PlusIcon, ListFilterIcon } from '@lucide/svelte'
    import { panelNames, type Readout, type PanelHint } from 'src/ts/story/stageStatus'
    import type { Shelf } from 'src/ts/story/library.svelte'
    let {
        ko,
        items,
        hints,
        shelf,
        tags,
        pins,
        jump
    }: {
        ko: boolean
        items: Readout[]
        hints: PanelHint[]
        shelf: Shelf
        tags: string[]
        pins: string[]
        jump: (index: number) => void
    } = $props()
    const t = (koTitle: string, en: string) => (ko ? koTitle : en)
    let label = $state('')
    const valid = $derived(panelNames([label])[0])
    const addable = $derived(!!valid && !tags.includes(valid) && tags.length < 12)
    const title = (tag: string) =>
        hints.find((h) => h.tag === tag)?.name ??
        (/^(?:inventory|소지품)$/.test(tag)
            ? t('소지품', 'Inventory')
            : /^quest/.test(tag)
              ? t('퀘스트', 'Quests')
              : tags.includes(tag)
                ? tag
                : t('현재 상태', 'Current status'))
    function toggle(id: string) {
        const next = pins.includes(id) ? pins.filter((k) => k !== id) : [...pins, id].slice(0, 3)
        shelf.change({ statusPins: next })
    }
    function include(name: string) {
        const next = panelNames([...tags, name])
        shelf.change({ statusTags: next })
        label = ''
    }
</script>

{#each items as entry}
    <section class="report">
        <header>
            <h3>{entry.title || title(entry.tag)}</h3>
            <button onclick={() => jump(entry.beat)} title={t('해당 문장으로', 'Go to line')}
                >#{entry.at + 1}<ChevronRightIcon size={14} /></button
            >
        </header>
        {#each entry.fields as row}
            {@const selected = pins.includes(row.id)}
            <div class="stat">
                <div class="value">
                    <div class="pair">
                        {#if row.label}<span>{row.label}</span>{/if}
                        <strong>{row.value}</strong>
                        {#if row.difference}
                            <em class:loss={row.difference < 0}>{row.difference > 0 ? '+' : ''}{row.difference}</em>
                        {/if}
                    </div>
                    {#if row.ratio != null}
                        <span class="meter"><span style:width={row.ratio * 100 + '%'}></span></span>
                    {/if}
                    {#if row.before && row.difference == null}
                        <small class="st-muted">{t('이전', 'Was')} · {row.before}</small>
                    {/if}
                </div>
                {#if row.label}
                    <button
                        aria-label={row.label + ' ' + t('고정', 'pin')}
                        aria-pressed={selected}
                        disabled={!selected && pins.length >= 3}
                        onclick={() => toggle(row.id)}
                    >
                        {#if selected}<PinOffIcon size={15} />{:else}<PinIcon size={15} />{/if}
                    </button>
                {/if}
            </div>
        {/each}
        {#if entry.prior != null}<small class="st-muted">{t('직전 기록', 'Compared with')} · #{entry.prior + 1}</small
            >{/if}
    </section>
{:else}
    <p class="st-quote">
        {t(
            '아직 상태 기록이 없어요. 상태창이 있는 답변을 마지막 문장까지 읽으면 여기에 나타나요.',
            'Reach the end of a reply containing a status block to see it here.'
        )}
    </p>
{/each}

{#if items.length || pins.length}
    <div class="pin-options">
        <small>{t('화면에 고정', 'Pinned on stage')} · {pins.length} / 3</small>
        {#if pins.length}<button onclick={() => shelf.change({ statusPins: [] })}>{t('모두 해제', 'Unpin all')}</button
            >{/if}
    </div>
{/if}
<details open={!items.length} class="vn-group">
    <summary><ListFilterIcon size={15} />{t('표시할 태그 관리', 'Status sources')}</summary>
    <p class="st-muted">
        {t(
            '이 채팅에서만 써요. 기본 상태창 외에 봇이나 모듈의 태그를 추가할 수 있어요.',
            'Add literal bot or module tags for this chat. Standard status blocks are included.'
        )}
    </p>
    {#if tags.length}
        <div class="chips">
            {#each tags as tag}
                <button
                    onclick={() =>
                        shelf.change({
                            statusTags: tags.filter((k) => k !== tag),
                            statusPins: pins.filter((p) => !p.startsWith(tag + '\n'))
                        })}>{tag}<XIcon size={12} /></button
                >
            {/each}
        </div>
    {/if}
    {#each hints.filter((h) => !tags.includes(h.tag)) as hint}
        <button class="candidate" disabled={tags.length >= 12} onclick={() => include(hint.tag)}>
            <PlusIcon size={14} /><span
                >{hint.name}<small class="st-muted">{hint.from} · &lt;{hint.tag}&gt;</small></span
            >
        </button>
    {/each}
    <form
        onsubmit={(e) => {
            e.preventDefault()
            if (addable) include(valid)
        }}
    >
        <input
            aria-label={t('상태 태그 이름', 'Status tag')}
            placeholder={t('태그 이름만 입력', 'Tag name only')}
            maxlength={48}
            bind:value={label}
        />
        <button disabled={!addable}>{t('추가', 'Add')}</button>
    </form>
    {#if label && !addable}<small
            >{t(
                '이미 있거나 사용할 수 없는 이름이에요. 태그는 최대 12개까지 추가해요.',
                'Already in use or unsupported. Up to 12 tags.'
            )}</small
        >{/if}
    <small class="st-muted"
        >{t(
            '짝이 맞는 태그 안의 글자와 숫자만 읽어요. 원본 HTML이나 플러그인 명령은 실행하지 않아요.',
            'Reads text and numbers from paired tags. HTML and plugin commands stay inactive.'
        )}</small
    >
</details>

<style>
    .report {
        background: var(--st-raise);
        border-radius: 16px;
        padding: 12px 15px;
        display: grid;
        gap: 4px;
    }
    .report header,
    .stat,
    .pair,
    .pin-options,
    .chips,
    summary,
    form {
        display: flex;
        gap: 9px;
        align-items: center;
    }
    .report header,
    .pin-options {
        justify-content: space-between;
    }
    .pair,
    .chips {
        flex-wrap: wrap;
    }
    .stat {
        border-top: 1px solid var(--st-line);
        padding: 11px 0;
        gap: 14px;
    }
    .stat button,
    header button,
    .pin-options button {
        font-size: 12px;
        min-height: 34px;
        padding: 6px 9px;
    }
    header button,
    .stat button[aria-pressed='false'] {
        background: var(--st-bg);
        color: var(--st-muted);
    }
    .value {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
        display: grid;
        gap: 7px;
    }
    .pair {
        gap: 5px;
        font-size: 14px;
    }
    .pair span {
        font-size: 13px;
        color: var(--st-muted);
        margin-right: auto;
    }
    .pair em {
        font-style: normal;
        font-size: 11px;
        color: var(--st-muted);
        border: 1px solid var(--st-line);
        padding: 2px 5px;
        line-height: 1.2;
        border-radius: 6px;
    }
    .pair em.loss {
        color: var(--st-tone);
    }
    .meter {
        width: 100%;
        height: 6px;
        display: block;
        border-radius: 10px;
        background: var(--st-line);
        overflow: hidden;
    }
    .meter span {
        background: var(--st-tone);
        height: 100%;
        display: block;
        border-radius: 10px;
    }
    .report > small {
        font-size: 11px;
        line-height: 1.5;
    }
    summary {
        font-weight: 650;
        font-size: 14px;
        cursor: pointer;
        min-height: 28px;
    }
    details p {
        font-size: 13px;
        line-height: 1.6;
    }
    .candidate {
        justify-content: flex-start;
        text-align: start;
        width: 100%;
    }
    .candidate small {
        display: block;
    }
    form input {
        flex: 1;
        width: 0;
    }
    details > :not(summary) {
        margin-top: 10px;
    }
    details small {
        display: block;
    }
    .chips button {
        font-size: 12px;
        min-height: 30px;
        overflow-wrap: anywhere;
    }
</style>
