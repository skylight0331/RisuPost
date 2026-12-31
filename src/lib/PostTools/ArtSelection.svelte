<script lang="ts">
    import { CheckIcon, ChevronDownIcon, SearchIcon, PlusIcon, XIcon } from '@lucide/svelte'
    import type { Moment } from 'src/ts/postTools/sceneSources'
    import type { ArtBeat } from 'src/ts/postTools/artBoard'
    import { maxScenes } from 'src/ts/postTools/storyboard'

    let {
        lines,
        beats,
        selected,
        ko,
        disabled,
        choose,
        remove,
        add
    }: {
        lines: Moment[]
        beats: ArtBeat[]
        selected: number
        ko: boolean
        disabled: boolean
        choose: (n: number) => void
        remove: (n: number) => void
        add: (n: number) => void
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    let search = $state('')
    let expand = $state(false)
    let possible = $state(30)
    const hits = $derived(
        lines.filter(
            (row) =>
                !search || String(row.paragraph) === search || row.text.toLowerCase().includes(search.toLowerCase())
        )
    )
    const present = (p: number) => beats.some((row) => row.paragraph === p)
</script>

<div class="compact-flow pick-source">
    <div class="spread line">
        <h4>{t('그릴 문단', 'Moments')}</h4>
        <small class="num">{beats.filter((b) => b.result).length} / {beats.length} {t('저장', 'saved')}</small>
    </div>
    <div class="mini-list">
        {#each beats as beat (beat.paragraph)}
            {@const n = beat.paragraph}
            <div class="moment" class:chosen={n === selected}>
                <button
                    {disabled}
                    class="choose"
                    aria-label={n + t('문단 연출', ' · direct paragraph')}
                    aria-pressed={selected === n}
                    onclick={() => choose(n)}
                >
                    <b
                        >{n}{t('문단', '¶')}{#if beat.result}<CheckIcon size={13} />{/if}</b
                    >
                    <span>{lines[n - 1]?.text}</span>
                </button>
                {#if beats.length > 1}<button
                        class="ico"
                        {disabled}
                        aria-label={n + t('문단 계획에서 빼기', ' · remove from plan')}
                        onclick={() => remove(n)}><XIcon size={14} /></button
                    >{/if}
            </div>
        {/each}
    </div>
    <button class="browse" {disabled} aria-expanded={expand} onclick={() => (expand = !expand)}>
        <PlusIcon size={15} />{t('본문에서 고르기', 'Pick from the reply')}<ChevronDownIcon size={14} />
    </button>
    {#if expand}
        <div class="browse-lines compact-flow">
            <label class="query"
                ><SearchIcon size={14} /><input
                    type="search"
                    aria-label={t('문단 찾기', 'Search paragraphs')}
                    placeholder={t('문단 번호 또는 본문', 'Number or text')}
                    bind:value={search}
                    oninput={() => (possible = 30)}
                /></label
            >
            <div class="results scroll">
                {#each hits.slice(0, possible) as row}
                    {@const n = row.paragraph}
                    <button
                        disabled={disabled || (!present(n) && beats.length >= maxScenes)}
                        class:pick={present(n)}
                        aria-label={n + (present(n) ? t('문단 보기', ' · view') : t('문단 추가', ' · add'))}
                        onclick={() => {
                            present(n) ? choose(n) : add(n)
                            expand = false
                        }}
                    >
                        <b>{n}</b><span>{row.text}</span>
                    </button>
                {:else}
                    <small>{t('일치하는 문단이 없어요.', 'No matches.')}</small>
                {/each}
                {#if hits.length > possible}<button onclick={() => (possible += 40)}>{t('더 보기', 'Show more')}</button
                    >{/if}
            </div>
            <small class="sub"
                >{beats.length >= maxScenes
                    ? t(
                          '여섯 장을 골랐어요. 문단 하나를 빼면 새로 고를 수 있어요.',
                          'Six selected. Remove one to add another.'
                      )
                    : t('최대 여섯 문단을 고를 수 있어요.', 'Select up to six paragraphs.')}</small
            >
        </div>
    {/if}
</div>

<style>
    .pick-source {
        min-width: 0;
    }
    .mini-list {
        display: grid;
        gap: 6px;
        min-width: 0;
        grid-template-columns: minmax(0, 1fr);
    }
    .moment {
        border: 1px solid var(--edge);
        border-radius: 10px;
        display: flex;
        gap: 2px;
        align-items: center;
        min-width: 0;
        background: var(--surface);
    }
    .moment.chosen {
        border-color: var(--accent);
        background: var(--tint);
    }
    .moment .choose {
        display: grid;
        justify-content: stretch;
        flex: 1;
        min-width: 0;
        gap: 3px;
        background: transparent;
        border: 0;
        text-align: left;
        padding: 9px 10px;
    }
    .moment .ico {
        padding: 1px;
        min-width: 28px;
        margin-right: 4px;
    }
    .moment b {
        font-size: 12px;
        display: flex;
        align-items: center;
        gap: 4px;
        color: var(--soft);
    }
    .moment.chosen b {
        color: var(--accent-ink);
    }
    .moment span,
    .results span {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
        overflow: hidden;
        font-weight: 400;
        font-size: 12px;
        line-height: 1.6;
    }
    .query {
        display: flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
    }
    .query input {
        min-width: 0;
        font-size: 12px;
    }
    .results {
        max-height: 265px;
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .results button {
        flex: none;
        display: grid;
        grid-template-columns: 26px minmax(0, 1fr);
        align-items: baseline;
        padding: 7px;
        text-align: left;
    }
    .results b {
        color: var(--soft);
        font-size: 11px;
    }
    @media (max-width: 780px) {
        .mini-list {
            display: flex;
            gap: 6px;
            overflow-x: auto;
            scrollbar-width: thin;
        }
        .moment {
            flex: 0 0 142px;
        }
        .moment:only-child {
            flex-basis: 100%;
        }
        .moment span {
            -webkit-line-clamp: 1;
            line-clamp: 1;
        }
        .moment .choose {
            padding: 6px 9px;
            gap: 1px;
        }
        .pick-source .browse {
            min-height: 32px;
            padding: 4px;
        }
    }
</style>
