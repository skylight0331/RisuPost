<script lang="ts">
    import { v4 } from 'uuid'
    import { UserRoundPlusIcon, UserRoundIcon, UsersRoundIcon, Trash2Icon, CheckIcon, ShirtIcon, PlusIcon, XIcon } from '@lucide/svelte'
    import ArtMaid from './ArtMaid.svelte'
    import { maidSource } from 'src/ts/postTools/artLoreData'
    import ArtForms from './ArtForms.svelte'
    import ArtReferences from './ArtReferences.svelte'
    import { isNaiV5, moveReferences, referenceOwner } from 'src/ts/postTools/artReference'
    import ArtMetadata from './ArtMetadata.svelte'
    import ArtLore from './ArtLore.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { appearanceNotes, type CardScope, type ScopedCard } from 'src/ts/postTools/artOptions'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { getUserName } from 'src/ts/util'
    import { castCards, maxCast, legacyCastLimit, maxOutfits, positions, appearance } from 'src/ts/postTools/artCast'
    import type { IllustrationLook } from 'src/ts/postTools/illustrations'

    let { ko, look = $bindable(), char, chat, separate }: {
        ko: boolean; look: IllustrationLook; char: character; chat: Chat; separate: boolean
    } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const maid = $derived(maidSource(char.globalLore))
    let reviewing = $state.raw<{ chat: Chat; source: string }>()
    let selected = $state('')
    let removing = $state('')
    const cards = $derived(look.characters as ScopedCard[])
    let person = $derived(cards.find(c => c.id === selected) ?? cards[0])
    const perImage = $derived(DBState.db.sdProvider === 'novelai' && isNaiV5(DBState.db.NAIImgModel) ? maxCast : legacyCastLimit)
    const active = $derived(cards.filter(p => p.enabled).length)
    const candidates = $derived([...new Set([char.name, getUserName()])].filter(n => n?.trim() && !cards.some(p => p.name === n)))
    const where = $derived({ auto: t('자동','Auto'), left: t('왼쪽','Left'), center: t('가운데','Center'), right: t('오른쪽','Right') })
    const scopes = $derived([
        { id:'chat', title:t('이 채팅만','This chat') },
        { id:'character', title:t('이 캐릭터만','This character') },
        { id:'global', title:t('전체 캐릭터','All characters') },
    ] as const)
    const notes = $derived(appearanceNotes(char,chat,DBState.db).filter(n => n.kind !== 'profile'))
    let query = $state('')
    let limit = $state(12)
    const hits = $derived(notes.filter(note => !query.trim() || [note.label,...note.keys].some(k => k.toLowerCase().includes(query.toLowerCase().trim()))))
    function full(scope: CardScope) {
        return cards.filter(c => (c.scope ?? 'chat') === scope).length >= maxCast
    }

    function add(value = '', aliases = '') {
        const scope = scopes.find(s => !full(s.id))?.id
        if (!scope) return
        const id = v4()
        cards.push({ ...castCards([{ id, name:value, aliases, enabled:true,persona:!!value&&value===getUserName()&&value!==char.name }])[0], scope })
        selected = id
        removing = ''
    }
    function changeScope(scope:CardScope) {
        moveReferences(DBState.db, referenceOwner(person,char,chat), referenceOwner(person,char,chat,scope))
        person.scope = scope
    }
    function discard() {
        if (removing !== person.id) { removing = person.id; return }
        moveReferences(DBState.db, referenceOwner(person,char,chat))
        look.characters = cards.filter(c => c.id !== person.id)
        removing = selected = ''
    }
    function dress() {
        if (person.outfits.length >= maxOutfits) return
        const id = v4()
        person.outfits.push({ id, name: '', tags: '' })
        person.outfit = id
    }
</script>

<section class="cast">
    {#if maid && reviewing?.chat === chat && reviewing.source === maid}
        <ArtMaid {ko} {cards} ownerName={char.name} source={maid}
            close={() => reviewing = undefined}
            change={(updated,focus) => {
                look.characters = updated
                selected = focus
                removing = ''
            }}/>
    {:else}
    {#if maid}
        <div class="from-maid line spread">
            <span class="sub">{t('이 캐릭터에 Asset Maid 인물 자료가 있습니다.', 'This character contains Asset Maid data.')}</span>
            <button class="pick" onclick={() => reviewing = {chat, source:maid}}><ShirtIcon size={15}/>{t('Asset Maid에서 인물 가져오기','Import cast from Asset Maid')}</button>
        </div>
    {/if}
    <div class="layout">
        <aside class="vflow">
            <div class="line spread">
                <h3 class="line"><UsersRoundIcon size={17}/>{t('등장인물','Cast')} <span class="num">{active} / {cards.length}</span></h3>
                <button class="link" disabled={cards.length >= 3 * maxCast} onclick={() => add()}><UserRoundPlusIcon size={15}/>{t('추가','Add')}</button>
            </div>
            {#if cards.length}
                <div class="roster">
                    {#each cards as c, i (c.id)}
                        <button class:pick={person === c} aria-pressed={person === c} onclick={() => {selected = c.id; removing = ''}}>
                            <span class="avatar">{c.name.trim().slice(0,1) || i + 1}</span>
                            <span class="card-text"><strong>{c.name || t('새 인물','New character')}</strong>
                                <small>{scopes.find(s => s.id === c.scope)?.title}{c.outfit ? ' · ' + c.outfits.find(o => o.id === c.outfit)?.name : ''}</small></span>
                            {#if c.enabled}<CheckIcon size={14}/>{/if}
                        </button>
                    {/each}
                </div>
            {/if}
            {#if candidates.length && cards.length < 3 * maxCast}
                <div class="line">
                    {#each candidates as candidate}
                        <button class="quick" onclick={() => add(candidate)}><PlusIcon size={14}/>{candidate}</button>
                    {/each}
                </div>
            {/if}
            {#if notes.length}
                <details class="fold">
                    <summary>{t('로어북에서 인물 찾기','Find cast in lore')}</summary>
                    <div class="compact-flow">
                        <input type="search" placeholder={t('키워드 검색','Search keywords')} aria-label={t('로어북 인물 검색','Find a character in lore')} bind:value={query}/>
                        <div class="lore-list scroll">
                            {#each hits.slice(0,limit) as note}
                                <button class="ghost" disabled={cards.length >= 3 * maxCast} onclick={() => {
                                    const row = cards.find(c => c.name === note.keys[0])
                                    if (row) selected = row.id
                                    else add(note.keys[0],note.keys.slice(1).join(', '))
                                }}><PlusIcon size={13}/>{note.label}</button>
                            {/each}
                            {#if hits.length > limit}<button class="link" onclick={() => limit += 12}>{t('더 보기','More')}</button>{/if}
                        </div>
                    </div>
                </details>
            {/if}
            <p class="sub">{t('현재 모델은 등장인물 목록에서 조건이 맞는 순서대로 최대 ' + perImage + '명을 사용합니다.', 'The current model uses the first ' + perImage + ' matching characters in list order.')}</p>
            <label>{t('모두에게 공통으로 적용','Shared details')}
                <textarea bind:value={look.cast} rows="2" maxlength="1600" placeholder={t('예) 짙은 남색 교복', 'e.g. navy school uniforms')}></textarea>
            </label>
            <p class="sub">{separate ? t('이 모델은 인물별 외형과 제외 요소를 분리해서 받습니다.', 'This model accepts individual character prompts and exclusions.') :
                t('이 모델에서는 인물 외형과 위치가 장면 프롬프트에 합쳐집니다.', 'Appearance and position are combined with the scene prompt for this model.')}</p>
        </aside>
        {#if person}
            <div class="vflow editor">
                <div class="line spread">
                    <h3>{person.name || t('새 인물','New character')}</h3>
                    <div class="line">
                        <label class="toggle"><input type="checkbox" bind:checked={person.enabled}/>{t('기본 등장','Include by default')}</label>
                        <button class="danger ghost" onclick={discard} aria-label={t('인물 삭제','Remove character')}><Trash2Icon size={15}/>
                            {#if removing === person.id}{t('삭제 확인','Confirm')}{/if}
                        </button>
                        {#if removing === person.id}<button class="ghost" onclick={() => removing = ''}>{t('취소','Cancel')}</button>{/if}
                    </div>
                </div>
                <div class="compact-flow">
                    <h4>{t('적용 범위','Use this character in')}</h4>
                    <div class="choice">
                        {#each scopes as s}
                            <button disabled={s.id !== person.scope && full(s.id)} aria-pressed={person.scope === s.id}
                                onclick={() => changeScope(s.id)}>{s.title}</button>
                        {/each}
                    </div>
                    <p class="sub">{t('범위마다 ' + maxCast + '명까지 저장합니다. 같은 이름은 이 채팅, 이 캐릭터, 전체 순으로 우선합니다.', 'Up to ' + maxCast + ' cards per scope. If names match, chat overrides character, then global.')}</p>
                </div>
                <div class="pair">
                    <label>{t('이름','Name')}<input maxlength="60" bind:value={person.name} placeholder={t('인물 이름','Character name')}/></label>
                    <label>{t('별칭 · 쉼표로 구분','Aliases · comma separated')}<input maxlength="180" bind:value={person.aliases} placeholder={t('선생님, 서 선생','Ann, Annie')}/></label>
                </div>
                <div class="pair specifics">
                    <label>{t('성별 (인원 수·태그 기준)','Gender (for count & gender tags)')}
                        <select value={person.sex ?? ''} onchange={e => {
                            const v = e.currentTarget.value
                            if (v === 'female' || v === 'male' || v === 'other') person.sex = v
                            else delete person.sex
                        }}>
                            <option value="">{t('자동 판단','Auto')}</option>
                            <option value="female">{t('여성 (girl)','Female (girl)')}</option>
                            <option value="male">{t('남성 (boy)','Male (boy)')}</option>
                            <option value="other">{t('기타 / 인외','Other')}</option>
                        </select>
                    </label>
                    <label class="toggle"><input type="checkbox" bind:checked={person.persona}/>{t('내 페르소나로 사용','Use as my persona')}</label>
                </div>
                {#key person.id}<ArtForms {char} {chat} {ko} bind:person/>{/key}
                {#key person.id + '/' + person.form}
                    <ArtLore {char} {chat} {ko} bind:person/>
                    <ArtMetadata {ko} {char} {chat} actor choices={[
                        {key:'prompt',label:t('캐릭터 프롬프트','Character prompt'),limit:1600},
                        {key:'description',label:t('고정 외형','Appearance'),limit:480},
                        {key:'negative',label:t('캐릭터 네거티브 태그','Character negative prompt'),limit:320}
                    ]} value={key=>person[key]} apply={(key,text)=>person[key]=text}/>
                {/key}
                <label>{t('캐릭터 프롬프트','Character prompt')}
                    <textarea maxlength="1600" rows="3" bind:value={person.prompt} placeholder={t('인물 고유 태그, 표정, 역할 등','Character tags, expression or role')}></textarea>
                </label>
                <label>{t('고정 외형','Appearance')}
                    <textarea maxlength="480" rows="2" bind:value={person.description} placeholder={t('헤어스타일, 눈동자, 체형 등 변하지 않는 특징', 'Hair, eyes and other consistent features')}></textarea>
                </label>
                <div class="pair specifics">
                    <label>{t('캐릭터 네거티브 태그','Character negative prompt')}<input maxlength="320" bind:value={person.negative} placeholder={t('예) 안경, 모자','e.g. glasses, hat')}/></label>
                    <div class="compact-flow">
                        <span>{t('화면 위치','Position')}</span>
                        <div class="choice">
                            {#each positions as p}
                                <button aria-pressed={person.position === p} onclick={() => {person.position = p; delete person.center}}>{where[p]}</button>
                            {/each}
                        </div>
                    </div>
                </div>
                {#key person.id + '/' + person.form}
                    <ArtReferences {ko} {char} {chat} {person}/>
                {/key}
                <div class="closet compact-flow">
                    <div class="line spread">
                        <h4 class="line"><ShirtIcon size={16}/>{t('옷장','Wardrobe')} <span class="num">{person.outfits.length} / {maxOutfits}</span></h4>
                        <button class="link" disabled={person.outfits.length >= maxOutfits} onclick={dress}><PlusIcon size={15}/>{t('의상 추가','Add outfit')}</button>
                    </div>
                    {#each person.outfits as outfit, i (outfit.id)}
                        <div class="outfit" class:worn={person.outfit === outfit.id}>
                            <button class:pick={person.outfit === outfit.id} aria-pressed={person.outfit === outfit.id} aria-label={t('의상 선택 ','Wear outfit ') + (i + 1)}
                                onclick={() => person.outfit = person.outfit === outfit.id ? '' : outfit.id}>
                                {#if person.outfit === outfit.id}<CheckIcon size={15}/>{:else}<ShirtIcon size={15}/>{/if}
                            </button>
                            <input aria-label={t('의상 이름 ','Outfit name ') + (i + 1)} bind:value={outfit.name} maxlength="48" placeholder={t('이름','Name')}/>
                            <input aria-label={t('의상 묘사 ','Outfit tags ') + (i + 1)} bind:value={outfit.tags} maxlength="320" placeholder={t('예) 흰 셔츠, 베이지 코트', 'e.g. white shirt, beige coat')}/>
                            <button class="ico" aria-label={t('의상 삭제 ','Remove outfit ') + (i + 1)}
                                onclick={() => { if (person.outfit === outfit.id) person.outfit = ''; person.outfits.splice(i, 1) }}>
                                <XIcon size={15}/>
                            </button>
                        </div>
                    {/each}
                    <p class="sub">{t('선택한 의상은 고정 외형에 더해집니다. 한 번 더 누르면 해제합니다.', 'The chosen outfit is added to the appearance. Click it again to clear.')}</p>
                </div>
                {#if person.enabled && appearance(person)}
                    <p class="callout">{appearance(person)}</p>
                {:else if person.enabled}
                    <p class="sub">{t('외형이나 의상 묘사를 입력하면 이미지 요청에 포함됩니다.', 'Add an appearance or outfit description to include this character in the image prompt.')}</p>
                {/if}
            </div>
        {:else}
            <div class="empty">
                <UserRoundIcon size={40}/><h3>{t('다음 장면에도 같은 인물로','Keep a consistent cast')}</h3>
                <p class="sub">{t('자주 그리는 인물의 외형을 저장하고 장면마다 의상만 바꿔 보세요.', 'Save a recurring character and change outfits between scenes.')}</p>
                <button class="solid" onclick={() => add()}><UserRoundPlusIcon size={16}/>{t('첫 인물 만들기','Add first character')}</button>
            </div>
        {/if}
    </div>
    {/if}
</section>

<style>
    .from-maid { background:var(--art-paper); padding:10px 14px; border:1px solid var(--edge); border-radius:12px; margin-bottom:16px }
    .cast { container-type: inline-size }
    .layout { display:grid; grid-template-columns:minmax(205px, 28%) 1fr; gap:26px }
    .cast aside { padding-right:24px; border-right:1px solid var(--edge) }
    .roster { display:grid; gap:6px; max-height:470px; overflow:auto; scrollbar-width:thin }
    .lore-list { display:grid; max-height:208px; gap:4px }
    .lore-list button { justify-content:flex-start; text-align:left; font-size:12px }
    .roster button { display:flex; gap:10px; width:100%; padding:10px; text-align:left; align-items:center; justify-content:flex-start }
    .avatar { display:grid; place-items:center; flex:none; width:34px; height:34px; border-radius:50%; font-size:14px; font-weight:700; background:var(--tint); color:var(--accent-ink) }
    .card-text { flex:1; min-width:0; display:grid; gap:1px }
    .card-text > * { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
    .card-text small { color:var(--soft); font-size:11px }
    .quick { max-width:100%; overflow-wrap:anywhere }
    .editor { gap:18px }
    .specifics { align-items:end }
    .specifics .compact-flow { gap:6px; font-size:13px; color:var(--soft) }
    .closet { border-top:1px solid var(--edge); padding-top:16px }
    .outfit { display:grid; grid-template-columns:36px minmax(80px, 24%) minmax(0,1fr) 32px; gap:8px; align-items:center }
    .outfit.worn { color:var(--accent-ink) }
    .empty { align-self:center }
    @container (max-width:740px) {
        .layout { grid-template-columns:minmax(0,1fr); gap:18px }
        .cast aside { border:0; border-bottom:1px solid var(--edge); padding:0 0 16px }
        .roster { display:flex; overflow:auto; padding:3px; margin:-3px 0 }
        .roster button { flex:0 0 auto; width:fit-content; max-width:180px }
    }
    @container (max-width:520px) {
        .editor .pair { grid-template-columns:minmax(0,1fr) }
        .outfit { grid-template-columns:36px minmax(0,1fr) 32px }
        .outfit input:nth-child(3) { grid-column:1/-1; grid-row:2 }
    }
</style>
