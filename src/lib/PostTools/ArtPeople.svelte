<script lang="ts">
    import { UserRoundIcon, UsersRoundIcon, ChevronDownIcon } from '@lucide/svelte'
    import { formOptions, wear } from 'src/ts/postTools/artForms'
    import type { CastMember } from 'src/ts/postTools/artCast'
    import { actorFor, placeActor, type ArtBeat } from 'src/ts/postTools/artBoard'
    import ArtBlockingImport from './ArtBlockingImport.svelte'
    import ArtPositions from './ArtPositions.svelte'
    let {
        beat = $bindable(),
        previous,
        cards,
        ko,
        precise,
        disabled,
        limit,
        seedSupported,
        coordsMode,
        onToggleCoords
    }: {
        beat: ArtBeat
        previous?: ArtBeat
        cards: CastMember[]
        ko: boolean
        precise: boolean
        disabled: boolean
        limit: number
        seedSupported: boolean
        coordsMode?: 'auto' | 'fixed'
        onToggleCoords?: () => void
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    let opened = $state('')
    const active = $derived(opened || beat.people[0]?.id)
    const selected = (c: CastMember) => beat.people.find((person) => person.id === c.id)
    const title = (card: CastMember, i: number) => card.name || t('인물 ', 'Character ') + (i + 1)
    const carried = $derived(
        (previous?.people ?? [])
            .filter((p) =>
                actorFor(
                    cards.find((c) => c.id === p.id),
                    p
                )
            )
            .slice(0, limit)
    )
    function toggle(card: CastMember) {
        if (disabled) return
        if (selected(card)) {
            beat.people = beat.people.filter((p) => p.id !== card.id)
            if (opened === card.id) opened = ''
        } else if (beat.people.length < limit) {
            beat.people.push(placeActor(card))
            opened = card.id
        }
    }
</script>

<section class="people compact-flow">
    <div class="line spread">
        <h4 class="line">
            <UsersRoundIcon size={15} />{t('등장인물', 'Cast')}<span class="num">{beat.people.length} / {limit}</span>
        </h4>
        <button
            class="ghost"
            disabled={disabled || !beat.people.length}
            onclick={() => {
                beat.people = []
                opened = ''
            }}>{t('인물 없이', 'No cast')}</button
        >
    </div>
    {#if !cards.length}
        <small class="sub"
            >{t(
                '삽화 설정에서 인물을 등록하면 장면별로 외형과 옷, 위치를 바꿀 수 있어요.',
                'Add people in Illustration settings to place and dress them per scene.'
            )}</small
        >
    {/if}
    {#if cards.length}
        <div class="chips">
            {#each cards as card, i (card.id)}
                <button
                    class:pick={!!selected(card)}
                    disabled={disabled || (!selected(card) && beat.people.length >= limit)}
                    aria-pressed={!!selected(card)}
                    onclick={() => toggle(card)}
                >
                    <UserRoundIcon size={13} />{title(card, i)}
                </button>
            {/each}
        </div>
        {#if carried.length}
            <button
                class="link carry"
                {disabled}
                onclick={() => {
                    beat.people = carried.map((mark) => ({
                        ...mark,
                        center: mark.center ? { ...mark.center } : undefined,
                        action: ''
                    }))
                    opened = ''
                }}
            >
                {t('앞 장면의 인물·옷·배치 가져오기', 'Use previous cast and blocking')}
            </button>
        {/if}
    {/if}
    {#if cards.length || beat.people.length}
        <ArtPositions bind:beat {cards} {ko} {precise} {disabled} {coordsMode} {onToggleCoords} select={(id) => (opened = id)} />
        {#if cards.length}
            <ArtBlockingImport bind:beat {cards} {ko} {disabled} {seedSupported} />
        {/if}
        {#each beat.people as mark, i (mark.id)}
            {@const base = cards.find((row) => row.id === mark.id)}
            {@const person = actorFor(base, mark)}
            {#if person}
                {@const forms = formOptions(base)}
                <div class="actor" class:active={active === mark.id}>
                    <button
                        class="strip"
                        aria-expanded={active === mark.id}
                        onclick={() => (opened = active === mark.id ? '-' : mark.id)}
                    >
                        <b>{title(person, i)}</b><small
                            >{[person.formName, person.outfits.find((o) => o.id === person.outfit)?.name]
                                .filter(Boolean)
                                .join(' · ')}</small
                        ><ChevronDownIcon size={14} />
                    </button>
                    {#if active === mark.id}
                        <div class="detail compact-flow">
                            {#if forms.length > 1}
                                <label
                                    >{t('외형', 'Form')}
                                    <select
                                        aria-label={title(person, i) + t(' 외형', ' form')}
                                        {disabled}
                                        value={mark.form}
                                        onchange={(e) => {
                                            const next = wear(base, e.currentTarget.value)
                                            mark.form = next.form
                                            mark.outfit = next.outfit
                                        }}
                                    >
                                        {#each forms as profile}<option value={profile.form}
                                                >{profile.formName || t('기본 외형', 'Default form')}</option
                                            >{/each}
                                    </select>
                                </label>
                            {/if}
                            {#if person.outfits.length}
                                <label
                                    >{t('의상', 'Outfit')}
                                    <select
                                        {disabled}
                                        aria-label={title(person, i) + t(' 의상', ' outfit')}
                                        bind:value={mark.outfit}
                                    >
                                        <option value="">{t('의상 태그 제외', 'No outfit tags')}</option>
                                        {#each person.outfits as o, n}<option value={o.id}
                                                >{o.name || t('의상 ', 'Outfit ') + (n + 1)}</option
                                            >{/each}
                                    </select>
                                </label>
                            {/if}
                            <label
                                >{t('표정과 동작', 'Expression & action')}<textarea
                                    {disabled}
                                    aria-label={title(person, i) + t(' 표정과 동작', ' expression and action')}
                                    rows="2"
                                    maxlength="320"
                                    placeholder={t('이 장면에서만 적용해요', 'Only in this scene')}
                                    bind:value={mark.action}
                                ></textarea></label
                            >
                            {#if mark.center}<small class="sub"
                                    >{t('가로', 'X')}
                                    {Math.round(mark.center.x * 100)}% · {t('세로', 'Y')}
                                    {Math.round(mark.center.y * 100)}%</small
                                >{/if}
                        </div>
                    {/if}
                </div>
            {:else if mark.guest}
                <div class="actor" class:active={active === mark.id}>
                    <button
                        class="strip"
                        aria-expanded={active === mark.id}
                        onclick={() => (opened = active === mark.id ? '-' : mark.id)}
                    >
                        <b>{mark.guest.name || t('임시 인물 ', 'Guest ') + (i + 1)}</b><small>{t('AI 생성 인물', 'AI guest')}</small><ChevronDownIcon size={14} />
                    </button>
                    {#if active === mark.id}
                        <div class="detail compact-flow">
                            <label
                                >{t('고정 외형 태그', 'Appearance tags')}<textarea
                                    {disabled}
                                    rows="2"
                                    maxlength="480"
                                    bind:value={mark.guest.tags}
                                ></textarea></label
                            >
                            <label
                                >{t('표정과 동작', 'Expression & action')}<textarea
                                    {disabled}
                                    rows="2"
                                    maxlength="320"
                                    bind:value={mark.action}
                                ></textarea></label
                            >
                            <button class="ghost" {disabled} onclick={() => (beat.people = beat.people.filter((p) => p !== mark))}
                                >{t('이 장면에서 제외', 'Remove from scene')}</button
                            >
                        </div>
                    {/if}
                </div>
            {:else}
                <button class="bad" {disabled} onclick={() => (beat.people = beat.people.filter((p) => p !== mark))}
                    >{t('없는 외형 · 눌러서 제외', 'Unavailable form · click to remove')}</button
                >
            {/if}
        {/each}
    {/if}
</section>

<style>
    .people button.carry {
        align-self: flex-start;
        min-height: 26px;
        padding: 2px;
        font-size: 12px;
    }
    .people .line button {
        min-height: 25px;
        font-size: 12px;
    }
    .chips {
        display: flex;
        gap: 5px;
        flex-wrap: wrap;
    }
    .chips button {
        min-height: 30px;
        max-width: 100%;
        font-size: 12px;
        padding: 5px 10px;
        border-radius: 17px;
    }
    .actor {
        border: 1px solid var(--edge);
        border-radius: 10px;
        overflow: hidden;
    }
    .actor.active {
        border-color: color-mix(in srgb, var(--accent) 52%, var(--edge));
    }
    .actor .strip {
        display: flex;
        gap: 6px;
        justify-content: space-between;
        border: none;
        width: 100%;
        border-radius: 0;
        background: var(--art-paper);
        padding: 8px 10px;
    }
    .actor .strip small {
        margin-left: auto;
        white-space: nowrap;
        text-overflow: ellipsis;
        overflow: hidden;
        color: var(--soft);
    }
    .detail {
        padding: 10px;
    }
    .detail label {
        font-size: 12px;
        gap: 4px;
    }
    .actor b {
        font-weight: 600;
        min-width: 35px;
    }
</style>
