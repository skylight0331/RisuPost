<script lang="ts">
    import { Search, SlidersHorizontal, X, BookmarkPlus, BookmarkCheck, Link2 } from './icons'
    import { compose, parseFields, validQuery, words, toggleWord, scopes, scopedQuery, searchDraft, type Scope, type Field } from './search'

    let { ko, q, run, save, saved, share, home, focusKey = 0 }: {
        ko: boolean, q: string, run: (q: string) => void, save: (q: string) => void,
        saved: (q: string) => boolean, share: (q: string) => void, home: boolean, focusKey?: number
    } = $props()
    let expanded = $state(false)
    let draft = $state('')
    let scope = $state<Scope>('text')
    const labels = $derived(ko ? { text: '전체', name: '이름', desc: '설명', author: '제작자' }
        : { text: 'All', name: 'Name', desc: 'Description', author: 'Creator' })
    const fieldsOrder: Field[] = ['name', 'desc', 'author', 'exclude', 'excludeTags', 'tags']
    const quickTags = ['female', 'male', 'OC', 'fantasy', 'romance', 'simulation', 'rpg', 'anime', 'multiple-characters', 'comedy', 'slice-of-life', 'sci-fi']
    let input = $state<HTMLInputElement>()
    let fields = $state(parseFields(''))
    const query = $derived(expanded ? compose(fields) : scopedQuery(scope, draft))
    const valid = $derived(validQuery(query))
    const pinned = $derived(saved(query))
    const titles: Record<Field, [string, string, string]> = $derived({
        tags: ['포함 태그', 'Include tags', 'fantasy, OC'],
        excludeTags: ['제외 태그', 'Exclude tags', 'horror, gore'],
        exclude: ['제외 단어', 'Exclude words', 'drama, angst'],
        author: ['제작자', 'Creator', 'yuzu'],
        name: ['이름', 'Name', 'Alice'],
        desc: ['설명 키워드', 'Description', ko ? '에셋, 퍼메' : 'assets, lore']
    })
    function toggleQuickTag(t: string) {
        const list = fields.tags.split(/[,\s]+/).map(s => s.trim()).filter(Boolean)
        const idx = list.findIndex(x => x.toLowerCase() === t.toLowerCase())
        if (idx >= 0) list.splice(idx, 1)
        else list.push(t)
        fields.tags = list.join(', ')
    }
    function hasQuickTag(t: string) {
        return fields.tags.split(/[,\s]+/).some(x => x.trim().toLowerCase() === t.toLowerCase())
    }
    $effect(() => { set(q) })
    $effect(() => { if (focusKey) input?.focus() })
    export function value() { return query }
    export function clear() { set(''); expanded = false }
    function remove(term: string) {
        const next = toggleWord(query, term)
        const apply = query === q && !expanded
        set(next)
        if (apply) run(next)
    }
    function set(value: string) {
        const next = searchDraft(value)
        scope = next.scope
        draft = next.text
        fields = parseFields(value)
    }
    function submit() {
        if (!valid) return
        const value = query
        set(value)
        expanded = false
        run(value)
    }
    function edit() {
        set(query)
        expanded = !expanded
    }
</script>

<form class="rr-form" onsubmit={(e) => { e.preventDefault(); submit() }}>
    <div class="rr-search">
        {#if expanded}
            <Search size={17}/>
            <input bind:this={input} aria-label={ko ? '일반 검색어' : 'Keywords'} placeholder={ko ? '일반 검색어' : 'Keywords'} bind:value={fields.text}/>
        {:else}
            <select class="rr-scope" aria-label={ko ? '검색 범위' : 'Search in'} value={scope} onchange={e => scope = e.currentTarget.value as Scope}>
                {#each scopes as key}<option value={key}>{labels[key]}</option>{/each}
            </select>
            <input bind:this={input} aria-label={ko ? '검색어' : 'Search'} placeholder={scope === 'text'
                ? (ko ? '캐릭터 검색 또는 링크 붙여넣기' : 'Search characters or paste a link')
                : (ko ? labels[scope] + ' 검색' : 'Search by ' + labels[scope].toLowerCase())} bind:value={draft}/>
        {/if}
        {#if query}
            <button type="button" class="rr-icon" title={ko ? '입력 지우기' : 'Clear input'} onclick={() => { set(''); input.focus() }}><X size={17}/></button>
        {/if}
        <button type="button" class="rr-filter" aria-expanded={expanded} title={ko ? '상세 검색' : 'Advanced search'} onclick={edit}>
            <SlidersHorizontal size={17}/>
        </button>
        <button type="submit" class="rr-go" aria-label={ko ? '검색' : 'Search'} disabled={!valid}><Search size={18}/></button>
    </div>
    {#if expanded}
        <div class="rr-fields">
            {#each fieldsOrder as key}
                <label>{titles[key][ko ? 0 : 1]}<input bind:value={fields[key]} placeholder={titles[key][2]} /></label>
            {/each}
            <div class="rr-adv-chips" aria-label={ko ? '빠른 태그 선택' : 'Quick tags'}>
                <small style="width:100%;margin-bottom:2px">{ko ? '빠른 태그 토글' : 'Quick tag toggles'}</small>
                {#each quickTags as qt}
                    <button type="button" aria-pressed={hasQuickTag(qt)} onclick={() => toggleQuickTag(qt)}>#{qt}</button>
                {/each}
            </div>
            <div class="rr-row">
                <small>{ko ? '여러 단어는 공백이나 쉼표로 구분 · 제외 태그는 !tag: 형태로 적용돼요.' : 'Separate terms with spaces or commas · Exclude tags apply as !tag:.'}</small>
                <div class="rr-spacer"></div>
                <button type="button" onclick={() => set('')}>{ko ? '초기화' : 'Reset'}</button>
                <button class="rr-primary" disabled={!valid}>{ko ? '검색 적용' : 'Apply'}</button>
            </div>
        </div>
    {/if}
    {#if !valid}
        <div class="rr-error" role="alert">{ko ? '최대 10단어, 200자까지 검색할 수 있어요. &&와 ==는 사용할 수 없어요.' : 'Use up to 10 terms and 200 characters. && and == are reserved.'}</div>
    {/if}
    {#if expanded || (!home && query)}
        <div class="rr-tokens">
            {#each words(query) as token}
                <button type="button" class:negative={token.startsWith('!')} onclick={() => remove(token)}>{token}<X size={12}/></button>
            {/each}
            {#if expanded}<small>{words(query).length}/10 · {query.length}/200</small>{/if}
            <div class="rr-spacer"></div>
            {#if query && valid}
                <button type="button" aria-pressed={pinned} onclick={() => save(query)}>
                    {#if pinned}<BookmarkCheck size={15}/>{ko ? '저장됨' : 'Saved'}{:else}<BookmarkPlus size={15}/>{ko ? '검색 저장' : 'Save search'}{/if}
                </button>
                <button type="button" title={ko ? '검색 링크 복사' : 'Copy search link'} onclick={() => share(query)}><Link2 size={16}/></button>
            {/if}
        </div>
    {/if}
</form>
