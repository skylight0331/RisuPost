<script lang="ts">
    import { EyeIcon, HeartIcon, UsersIcon, ArrowUpRightIcon, UserPlusIcon, PenLineIcon } from '@lucide/svelte'
    import { contacts, dossiers } from 'src/ts/process/memory/storyPeople'
    import type { storyBoard } from 'src/ts/process/memory/storyBoard'
    import { kindName, type MemoryCard } from 'src/ts/process/memory/memoryBook'
    import { phaseName, storyKey } from 'src/ts/process/memory/memoryStory'
    let { ko, board, viewpoint, chooseView, jump, edit, create, pending }: {
        ko: boolean, board: ReturnType<typeof storyBoard>, viewpoint?: string,
        chooseView: (name: string) => void, jump: (at: number) => void, edit: (c: MemoryCard) => void,
        create: (name?: string) => void, pending: boolean
    } = $props()
    const t = (a: string,b: string) => ko ? a : b
    const people = $derived(dossiers(board))
    let selected = $state('')
    let peer = $state('')
    let view = $state('all')
    let limit = $state(16)
    const person = $derived(people.find(p => p.key === selected) ?? people[0])
    const related = $derived(person ? contacts(person) : [])
    const pair = $derived(related.find(item => storyKey(item.name) === peer))
    const entries = $derived(person ? view === 'known' ? person.known :
        view === 'bonds' ? person.rows.filter(r => r.card.kind === 'relationship') :
        view === 'feelings' ? person.rows.filter(r => r.card.feeling) :
        view === 'open' ? person.rows.filter(r => r.card.phase === 'open') :
        pair?.rows ?? person.rows : [])
    const groups = $derived([
        ['all', t('기록','Notes')], ['bonds', t('관계','Bonds')], ['feelings', t('감정','Emotions')],
        ['open', t('남은 일','Open')], ['known', t('아는 사실','Knows')],
    ])
    function inspect(group = 'all', other = '') {
        view = group
        peer = other
        limit = 16
    }
</script>

{#if pending}
    <p class="rp-muted" role="status">{t('연결된 원문을 확인하고 있어요.', 'Checking linked messages…')}</p>
{:else if person}
    <div class="rp-row">
        <select aria-label={t('인물 선택','Choose person')} class="rp-grow" value={person.key} onchange={e => { selected = e.currentTarget.value; inspect() }}>
            {#each people as p}<option value={p.key}>{p.name} · {p.rows.length}</option>{/each}
        </select>
        <button onclick={() => create()}><UserPlusIcon size={16}/>{t('인물 추가', 'Add person')}</button>
    </div>
    <section class="pm-box dossier">
        <div class="rp-row">
            <span class="portrait">{Array.from(person.name)[0]}</span>
            <div class="rp-grow">
                <h3>{person.name}</h3>
                <span class="rp-muted">{person.profile?.card.keywords.join(' · ') || t('연결된 기록', 'Linked notes') + ' ' + person.rows.length}</span>
            </div>
            <button class:rp-picked={storyKey(viewpoint) === person.key}
                onclick={() => { selected = person.key; chooseView(storyKey(viewpoint) === person.key ? '' : person.name) }}>
                <EyeIcon size={15}/>{storyKey(viewpoint) === person.key ? t('시점 해제', 'Clear viewpoint') : t('이 인물 시점으로', 'Use viewpoint')}
            </button>
        </div>
        {#if person.profile}<p class="rp-copy">{person.profile.card.text}</p>{/if}
        <div class="rp-row">
            <button class="rp-link" onclick={() => create(person.name)}><PenLineIcon size={14}/>{t('이 인물에 기록 추가', 'Add a note')}</button>
            {#if person.profile}<button class="rp-link" onclick={() => edit(person.profile.card)}>{t('인물 수정','Edit profile')}</button>{/if}
        </div>
    </section>
    {#if related.length}
        <section class="pm-box">
            <div class="rp-row"><UsersIcon size={17}/><h4>{t('함께 등장한 인물','People in common')}</h4></div>
            <div class="rp-row">
                {#each related.slice(0,20) as other}
                    <button class:rp-picked={pair === other} onclick={() => inspect('all', pair === other ? '' : storyKey(other.name))}>
                        {#if other.bond}<HeartIcon size={14}/>{/if}{other.name} · {other.rows.length}
                    </button>
                {/each}
                {#if related.length > 20}
                    <select class="rp-grow" aria-label={t('함께 등장한 인물','People in common')} value={peer} onchange={e => inspect('all', e.currentTarget.value)}>
                        <option value="">{t('모두 보기','All')}</option>
                        {#each related as other}<option value={storyKey(other.name)}>{other.name}</option>{/each}
                    </select>
                {/if}
            </div>
            {#if pair}
                <p class="rp-copy">{pair.bond?.card.text || t('같은 기록에 등장하지만 관계를 명시한 카드는 없어요.', 'They share a note without an explicit relationship.')}</p>
                <button class="rp-link" onclick={() => { selected = peer; inspect() }}>{pair.name} <ArrowUpRightIcon size={14}/></button>
            {:else}<p class="rp-muted">{t('이름을 누르면 두 사람이 함께 나온 기록을 봐요. 하트는 관계 기록이 있다는 뜻이에요.', 'Choose a name for shared notes. A heart marks an explicit relationship note.')}</p>{/if}
        </section>
    {/if}
    <div class="rp-row filters">
        {#each groups as group}
            <button class:rp-picked={group[0] === view} aria-pressed={group[0] === view} onclick={() => inspect(group[0])}>{group[1]}</button>
        {/each}
    </div>
    {#if view === 'known'}
        <p class="rp-muted">{t('이 인물을 ‘아는 사람’으로 직접 지정한 사실 중 현재 시점에 허용된 것만 보여요. 등장만으로 알고 있다고 가정하지 않아요.',
            'Explicit, visible knowledge only. A person mentioned in a scene is not automatically a witness.')}</p>
    {/if}
    {#each entries.slice(0,limit) as r (r.card.id)}
        {@const c = r.card}
        <article class="pm-box">
            <div class="rp-row">
                <strong class="rp-grow">{c.title || kindName(c.kind, ko)}</strong>
                {#if r.at >= 0}<button class="rp-link" onclick={() => jump(r.at)}>#{r.at+1}<ArrowUpRightIcon size={14}/></button>{/if}
                <button class="rp-icon" aria-label={t('수정','Edit')} onclick={() => edit(c)}><PenLineIcon size={15}/></button>
            </div>
            {#if c.phase || c.storyTime || c.place || c.feeling}
                <p class="meta">{[c.phase && phaseName(c.phase,ko), c.storyTime, c.place, c.feeling].filter(Boolean).join(' · ')}</p>
            {/if}
            <p class="rp-copy">{c.text}</p>
            {#if c.cause}<p class="rp-muted">{t('계기','Reason')} · {c.cause}</p>{/if}
        </article>
    {:else}
        <p class="rp-muted">{t('이 항목에서 확인할 수 있는 기록이 없어요.', 'No visible notes for this filter.')}</p>
    {/each}
    {#if entries.length > limit}<button onclick={() => limit += 16}>{t('더 보기','More')}</button>{/if}
{:else}
    <section class="rp-empty rp-stack">
        <UsersIcon size={32}/>
        <h3>{t('첫 인물을 기록해 보세요', 'Start with a person')}</h3>
        <p class="rp-muted">{t('인물 카드를 쓰거나 기억에 관련 인물을 적으면 관계와 감정의 변화를 함께 볼 수 있어요.', 'Add a profile or tag participants on notes to follow their relationships and emotions.')}</p>
        <button class="rp-primary" onclick={() => create()}><UserPlusIcon size={16}/>{t('인물 추가','Add a person')}</button>
    </section>
{/if}
<style>
    .dossier { background: linear-gradient(125deg, var(--tint), transparent), var(--paper) }
    .dossier h3 { font-size: 20px; line-height: 1.4 }
    .portrait { width: 44px; height: 44px; display: grid; place-items: center; font-weight: 700; font-size: 18px;
        border-radius: 50%; background: var(--tint); color: var(--accent-ink); border: 1px solid var(--edge) }
    .filters { gap: 5px }
    .filters button { flex: 1 1 auto; padding-inline: 9px }
    .meta { color: var(--iris); font-size: 13px }
</style>
