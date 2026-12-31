<script lang="ts">
    import { v4 } from 'uuid'
    import { getPersonaPrompt, getUserName } from 'src/ts/util'
    import { cleanSceneText } from 'src/ts/postTools/sceneSources'
    import { maxOutfits } from 'src/ts/postTools/artCast'
    import { readOutfits,wardrobePrompt,type AppearanceNote } from 'src/ts/postTools/artOptions'
    import { onDestroy, untrack } from 'svelte'
    import { BookOpenTextIcon, CheckIcon, LoaderCircleIcon, SparklesIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import type { ScopedCard } from 'src/ts/postTools/artOptions'
    import { appearanceSources, appearanceNotes, appearancePrompt, appearanceTags, readAppearance } from 'src/ts/postTools/artOptions'
    import { parseModelJson } from 'src/ts/postTools/model'
    import { askIllustrator } from 'src/ts/postTools/artLanguage'
    import { beginTool } from 'src/ts/postTools/activity'

    let { char, chat, person = $bindable(), ko }: { char:character, chat:Chat, person:ScopedCard, ko:boolean } = $props()
    const t = (k:string,e:string) => ko ? k : e
    const matched = $derived(appearanceSources(char,chat,person,DBState.db))
    let showAll = $state(false)
    let search = $state('')
    const all = $derived(appearanceNotes(char,chat,DBState.db))
    let addPersona=$state(false)
    const personaText=$derived(person.persona?cleanSceneText(getPersonaPrompt()||'').slice(0,1600):'')
    const pool = $derived.by(()=>{
        const notes=showAll?all:matched
        if(!addPersona||!personaText)return notes
        return [{kind:'profile',keys:[],label:t('현재 페르소나','Current persona')+' · '+getUserName(),text:personaText} as AppearanceNote,...notes].slice(0,showAll?undefined:8)
    })
    let outfits=$state<ReturnType<typeof readOutfits>>([])
    const kinds = $derived({ chat:t('이 채팅','This chat'), character:t('캐릭터','Character'), global:t('공용','Global'), profile:t('프로필','Profile') })
    let selected = $state<number[]>([])
    const notes = $derived(selected.map(i => pool[i]).filter(Boolean))
    const hits = $derived(pool.map((note,i) => ({ note,i })).filter(({note}) =>
        !search.trim() || [note.label,...note.keys].some(k => k.toLowerCase().includes(search.toLowerCase().trim()))))
    const localTags = $derived(appearanceTags(notes))
    let ctrl = $state.raw<AbortController>()
    let error = $state('')
    let result = $state('')
    let limit = $state(12)
    $effect(() => {
        const available = pool
        untrack(() => {
            ctrl?.abort()
            outfits=[]
            selected = showAll ? [] : available.map((_,i) => i)
            result = search = error = ''
            limit = 12
        })
    })
    onDestroy(() => ctrl?.abort())
    async function generate(wardrobe=false) {
        if (ctrl || !notes.length || !person.name.trim()) return
        const run = ctrl = new AbortController()
        const release = beginTool('illustration',run.signal)
        error = result = ''
        try {
            outfits=[]
            const message=wardrobe?wardrobePrompt(notes,person.name,person.formName,ko):appearancePrompt(notes,person.name)
            const output = await askIllustrator(char,chat,message,run.signal,wardrobe?1000:360)
            run.signal.throwIfAborted()
            const parsed=parseModelJson(output)
            result = readAppearance(parsed)
            if(wardrobe)outfits=readOutfits(parsed).filter(o=>!person.outfits.some(p=>p.tags.trim().toLowerCase()===o.tags.toLowerCase()))
            if (!result&&!outfits.length) error = t('자료에서 외형을 찾지 못했습니다. 항목을 다시 골라 주세요.','No visible traits were found. Check the selected notes.')
        } catch {
            if (!run.signal.aborted) error = t('태그를 만들지 못했습니다. 보조 모델 설정과 선택한 자료를 확인하세요.','Could not extract tags. Check the auxiliary model and selected notes.')
        } finally { release(); if (ctrl === run) ctrl = undefined }
    }
</script>

<section class="notes compact-flow">
    <div class="line spread">
        <h4 class="line"><BookOpenTextIcon size={16}/>{t('로어북에서 외형 읽기','Read appearance from lore')}</h4>
        <button class="pick" disabled={!!ctrl || !person.name.trim() || !notes.length} onclick={()=>generate()}>
            {#if ctrl}<LoaderCircleIcon size={15} class="animate-spin"/>{:else}<SparklesIcon size={15}/>{/if}
            {t('태그 자동 생성','Generate tags')}
        </button>
    </div>
    {#if personaText}
        <label class="toggle"><input type="checkbox" bind:checked={addPersona} disabled={!!ctrl}/>{t('현재 페르소나 설명도 자료에 포함','Include current persona description')}</label>
    {/if}
    <button class="ghost" disabled={!!ctrl || !person.name.trim() || !notes.length} onclick={()=>generate(true)}>{t('외형과 의상 분리해서 읽기 · 1회','Extract traits and outfits separately · 1 call')}</button>
    <div class="sub">
        {#if !person.name.trim()}{t('먼저 인물의 이름을 입력하세요.', 'Enter the name first.')}
        {:else if !showAll && !pool.length}{t('일치하는 이름이나 별칭이 없습니다. 전체에서 직접 선택할 수 있어요.','No matching names or aliases. You can select other entries.')}
        {:else}{t('선택한 자료만 보조 모델에 보냅니다. 결과를 확인한 후 적용하세요.','Only the selected notes go to the auxiliary model. Review the result before applying it.')}{/if}
    </div>
    <details class="sources" open={showAll || !pool.length || addPersona}>
        <summary>{t('참고 자료','Sources')} · {notes.length} / 8 {showAll ? '' : t(' · 이름과 별칭으로 자동 선택',' · Matched by name and aliases')}</summary>
        <div class="line">
            <button disabled={!!ctrl} class="link" onclick={() => showAll = !showAll}>{showAll ? t('자동 선택 복원','Match by name') : t('전체 로어북에서 선택','Browse all lore')}</button>
            {#if showAll}<input class="flexible" type="search" aria-label={t('자료 검색','Search notes')} placeholder={t('이름, 키워드','Name or keyword')} bind:value={search}/>{/if}
        </div>
        <div class="pool scroll">
            {#each hits.slice(0,limit) as { note,i }}
                <label>
                    <input type="checkbox" checked={selected.includes(i)} onchange={e => {
                        selected = e.currentTarget.checked ? [...selected, i] : selected.filter(n => n !== i)
                        result = '';outfits=[]
                    }} disabled={!!ctrl || (!selected.includes(i) && selected.length >= 8)}/>
                    <span><strong>{kinds[note.kind]} · {note.label}</strong><span class="sub">{note.text}</span></span>
                </label>
            {/each}
            {#if hits.length > limit}<button class="link" onclick={() => limit += 24}>{t('더 보기','Show more')}</button>{/if}
        </div>
    </details>
    {#if ctrl}<button disabled={ctrl.signal.aborted} onclick={() => ctrl.abort()}>{t('중지','Stop')}</button>
    {:else if localTags && !result}
        <button class="ghost" onclick={() => { result = localTags; error = '' }}>{t('모델 없이 외형 태그 추출','Extract labeled traits locally')}</button>
    {/if}
    {#if error}<p role="alert" class="bad">{error}</p>{/if}
    {#each outfits as row,i}
        <div class="compact-flow">
            <div class="line">
                <input class="flexible" aria-label={t('추천 의상 이름','Suggested outfit name')+' '+(i+1)} bind:value={row.name} maxlength="48"/>
                <button disabled={!row.tags.trim()||!row.name.trim()||person.outfits.length>=maxOutfits} onclick={()=>{
                    person.outfits.push({id:v4(),name:row.name,tags:row.tags});outfits.splice(i,1)
                }}>{t('옷장에 추가','Add to wardrobe')}</button>
                <button class="ghost" onclick={()=>outfits.splice(i,1)}>{t('제외','Skip')}</button>
            </div>
            <input aria-label={t('추천 의상 태그','Suggested outfit tags')+' '+(i+1)} bind:value={row.tags} maxlength="320"/>
        </div>
    {/each}
    {#if result}
        <label>{t('추천 태그','Suggested tags')}<textarea rows="2" maxlength="480" bind:value={result}></textarea></label>
        <div class="line">
            <button class="solid" disabled={!result.trim()} onclick={() => { person.description = result.trim(); result = '' }}><CheckIcon size={14}/>{t('외형에 적용','Apply traits')}</button>
            {#if person.description.trim()}
                <button disabled={result.length + person.description.length + 2 > 480} onclick={() => { person.description += ', ' + result; result = '' }}>{t('기존 태그에 추가','Append')}</button>
            {/if}
            <button class="ghost" onclick={() => result = ''}>{t('취소','Cancel')}</button>
        </div>
    {/if}
</section>
<style>
    .notes { background:color-mix(in srgb,var(--accent) 5%,var(--surface)); border:1px solid var(--edge); border-radius:12px; padding:14px }
    .sources summary { cursor:pointer; color:var(--soft); font-size:12px }
    .pool { max-height:222px; display:grid; gap:10px; margin-top:8px }
    .pool label { grid-template-columns:auto minmax(0,1fr); align-items:start; cursor:pointer; gap:9px; padding:6px }
    .pool strong { color:var(--ink); display:block; font-weight:550 }
    .pool .sub { display:block; white-space:normal; user-select:text }
</style>
