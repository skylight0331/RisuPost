<script lang="ts">
    import { onDestroy } from 'svelte'
    import { ImagePlusIcon, ImagesIcon, ScanFaceIcon, UserRoundIcon, XIcon } from '@lucide/svelte'
    import { v4 } from 'uuid'
    import { DBState } from 'src/ts/stores.svelte'
    import { readImage } from 'src/ts/globalApi.svelte'
    import { setInlayAsset } from 'src/ts/process/files/inlays'
    import { gallery, decodeIllustrationBytes } from 'src/ts/postTools/illustrations'
    import { baseForm, formOptions } from 'src/ts/postTools/artForms'
    import { getUserIcon } from 'src/ts/util'
    import { matchesReference,isNaiV5, preciseSupported, referenceOwner, savedReferences, type StoredReference } from 'src/ts/postTools/artReference'
    import type { ScopedCard } from 'src/ts/postTools/artOptions'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import ArtCrop from './ArtCrop.svelte'
    import ArtImage from './ArtImage.svelte'

    let { ko, char, chat, person }: { ko: boolean, char: character, chat: Chat, person: ScopedCard } = $props()
    const t = (a:string,b:string) => ko ? a : b
    const model = $derived(DBState.db.sdProvider === 'novelai' ? DBState.db.NAIImgModel : '')
    const supported = $derived(preciseSupported(model))
    const v5 = $derived(isNaiV5(model))
    const profileImage=$derived(person.persona?getUserIcon():char.image)
    const profiles=$derived(formOptions(person))
    const links=$derived(profiles.flatMap(form=>{
        const label=form.formName||t('기본 외형','Default form')
        return [{key:form.form,form:form.form,outfit:undefined as string|undefined,label},...form.outfits.map((o,i)=>({
            key:form.form+'/'+o.id,form:form.form,outfit:o.id,label:label+' · '+(o.name||t('의상 ','Outfit ')+(i+1))
        }))]
    }))
    const linkKey=(ref:StoredReference)=>ref.form?ref.form+(ref.outfit?'/'+ref.outfit:''):''
    const owner = $derived(referenceOwner(person, char, chat))
    const entries = $derived(savedReferences(DBState.db).filter(r => r.owner === owner))
    const active = $derived(entries.filter(r => r.enabled && matchesReference(r,person) && (v5 || r.type !== 'costume')).length)
    const library = $derived(gallery(chat).reverse().filter(i => !entries.some(r => r.ref === i.ref||r.sourceRef===i.ref)))
    let picker: HTMLInputElement
    let cropping=$state('')
    let choosing = $state(false)
    let busy = $state(false)
    let error = $state('')
    let limit = $state(12)
    const controller = new AbortController()
    const signal = controller.signal
    onDestroy(() => controller.abort())

    function change(ref:string, patch?:Partial<StoredReference>) {
        DBState.db.illustrationReferences = savedReferences(DBState.db).flatMap(r =>
            r.owner !== owner || r.ref !== ref ? [r] : patch ? [{...r, ...patch}] : [])
    }
    function add(ref:string, title:string) {
        if (!owner || entries.some(r => r.ref === ref||r.sourceRef===ref)) return
        DBState.db.illustrationReferences = [...savedReferences(DBState.db), {
            owner, ref, title:title.slice(0,90), type:'character', strength:1, fidelity:1, sameOutfit:false,
            ...(person.form!==baseForm||person.forms?.length?{form:person.form||baseForm}:{}), enabled: !entries.some(r=>matchesReference(r,person)),
        }]
        choosing = false
    }
    async function importFiles(profile = false) {
        const files = profile ? [] : Array.from(picker.files ?? [])
        picker.value = ''
        if (!owner || busy || (!profile && !files.length)) return
        busy = true
        error = ''
        let failed = 0
        try {
            for (const file of profile ? [null] : files) {
                try {
                    signal.throwIfAborted()
                    if (file && file.size > 32 * 1024 * 1024) throw Error()
                    const bytes = file ? new Uint8Array(await file.arrayBuffer()) : await readImage(profileImage)
                    const image = await decodeIllustrationBytes(bytes,signal)
                    const id = v4()
                    const name = file?.name || person.name
                    await setInlayAsset(id, { ...image, type:'image', name })
                    signal.throwIfAborted()
                    add('{{inlay::' + id + '}}',name)
                } catch {
                    if (signal.aborted) return
                    failed++
                }
            }
            if (failed) error = t('읽지 못한 이미지 ' + failed + '개. 32 MiB 이하의 PNG, JPEG, WebP, AVIF를 선택하세요.',
                failed + ' image(s) could not be opened. Choose PNG, JPEG, WebP or AVIF up to 32 MiB.')
        } finally { busy = false }
    }
</script>

<section class="references compact-flow">
    <div class="line spread">
        <h4 class="line"><ScanFaceIcon size={17}/>{t('캐릭터 참조','Character reference')}</h4>
        {#if supported && person.enabled && active}
            <span class="num">{active}{t('장 사용 · 그림당 ',' active · ')}+{active * 5} ImageAnlas</span>
        {/if}
    </div>
    {#if supported}
        <p class="sub">{t('이 인물이 등장하는 컷에만 보냅니다. 이미지마다 5 ImageAnlas가 추가되고, 여러 인물을 참조하면 특징이 섞일 수 있습니다.', 'Used only in scenes with this character. Each reference adds 5 ImageAnlas per image. Multiple characters may blend together.')}</p>
    {:else}
        <p class="sub">{t('NovelAI V5 또는 V4.5에서 사용할 수 있습니다. 다른 모델에는 참조 이미지를 보내지 않습니다.', 'Available with NovelAI V5 and V4.5. These images stay out of other requests.')}</p>
    {/if}
    <input hidden type="file" multiple accept="image/png,image/jpeg,image/webp,image/avif" bind:this={picker} onchange={() => importFiles()}/>
    <div class="line">
        <button disabled={!owner || busy} onclick={() => picker.click()}><ImagePlusIcon size={15}/>{t('참조 이미지 추가','Add references')}</button>
        {#if profileImage}
            <button disabled={!owner || busy} onclick={() => importFiles(true)}><UserRoundIcon size={15}/>{t('프로필 사용','Use profile')}</button>
        {/if}
        {#if library.length}
            <button disabled={!owner || busy} class:pick={choosing} aria-expanded={choosing} onclick={() => choosing = !choosing}><ImagesIcon size={15}/>{t('보관함에서 선택','From gallery')}</button>
        {/if}
    </div>
    {#if error}<p class="sub bad" role="alert">{error}</p>{/if}
    {#if busy}<p class="sub" role="status">{t('이미지 저장 중…','Saving images…')}</p>{/if}
    {#if choosing && library.length}
        <div class="library scroll">
            {#each library.slice(0,limit) as item (item.ref)}
                <button title={item.scene} onclick={() => add(item.ref,item.scene)}><ArtImage {item} {ko} compact/></button>
            {/each}
            {#if library.length > limit}<button onclick={() => limit += 12}>{t('더 보기','More')}</button>{/if}
        </div>
    {/if}
    {#each entries as r, i (r.ref)}
        {@const outfitOnly = r.type === 'costume' && !v5}
        {@const max = v5 ? 5 : 1}
        <div class="entry" class:on={r.enabled && !outfitOnly && supported && matchesReference(r,person)}>
            <div class="thumb">
                <ArtImage {ko} compact item={{ref:r.ref, scene:r.title ?? '', width:80,height:80}}/>
                <button class="link" aria-expanded={cropping===r.ref} aria-label={t('참조 영역 편집 ','Edit reference area ')+(i+1)} onclick={()=>cropping=cropping===r.ref?'':r.ref}>
                    {r.sourceRef?t('자른 영역','Edit crop'):t('자르기','Crop')}
                </button>
            </div>
            <div class="compact-flow">
                <div class="line head">
                    <label class="toggle flexible">
                        <input type="checkbox" checked={r.enabled} disabled={outfitOnly} aria-label={t('참조 사용 ','Use reference ') + (i+1)}
                            onchange={e => change(r.ref,{enabled:e.currentTarget.checked})}/>
                        <span title={r.title}>{r.title || t('참조 이미지','Reference image')}</span>
                    </label>
                    <button class="ico danger" title={t('연결 해제','Unlink')} aria-label={t('참조 해제 ','Unlink reference ') + (i+1)}
                        onclick={() => change(r.ref)}><XIcon size={15}/></button>
                </div>
                <div class="fields">
                    <label>{t('참조 대상','Reference type')}
                        <select value={r.type} onchange={e => {
                            const type = e.currentTarget.value as StoredReference['type']
                            change(r.ref,{type,sameOutfit:type === 'character&style'})
                        }}>
                            <option value="character">{t('인물','Character')}</option>
                            <option value="character&style">{t('인물과 그림체','Character & style')}</option>
                            <option value="style">{t('그림체','Style')}</option>
                            {#if v5 || outfitOnly}<option value="costume">{t('의상만','Outfit only')}</option>{/if}
                        </select>
                    </label>
                    <label>{t('참조 강도','Strength')}
                        <input type="number" min="0" {max} step="0.05" value={Math.min(r.strength,max)}
                            onchange={e => {
                                if (e.currentTarget.validity.valid && Number.isFinite(e.currentTarget.valueAsNumber))
                                    change(r.ref,{strength:e.currentTarget.valueAsNumber})
                                else e.currentTarget.value = String(Math.min(r.strength,max))
                            }}/>
                    </label>
                </div>
                <label>{t('이 참조를 보낼 때','Use reference with')}
                    <select value={linkKey(r)} onchange={e=>{
                        const row=links.find(l=>l.key===e.currentTarget.value)
                        change(r.ref,{form:row?.form,outfit:row?.outfit})
                    }}>
                        <option value="">{t('모든 외형과 의상','All forms and outfits')}</option>
                        {#if linkKey(r)&&!links.some(l=>l.key===linkKey(r))}<option disabled value={linkKey(r)}>{t('삭제된 외형 또는 의상 · 전송 안 함','Removed form or outfit · skipped')}</option>{/if}
                        {#each links as link}<option value={link.key}>{link.label}</option>{/each}
                    </select>
                </label>
                {#if r.enabled && !matchesReference(r,person)}<small class="sub">{t('현재 외형에서는 건너뛰어요.','Skipped for this appearance.')}</small>{/if}
                {#if outfitOnly}
                    <p class="sub">{t('의상만 참조하려면 V5가 필요합니다. 현재 모델에서는 건너뜁니다.', 'Outfit only requires V5. Skipped on this model.')}</p>
                {:else if v5 && (r.type === 'character' || r.type === 'character&style')}
                    <label class="toggle"><input type="checkbox" checked={!!r.sameOutfit} onchange={e => change(r.ref,{sameOutfit:e.currentTarget.checked})}/>{t('같은 의상 우선','Prefer same outfit')}</label>
                {:else if supported && !v5}
                    <label class="line">{t('충실도','Fidelity')}
                        <input type="range" min="0" max="1" step="0.05" value={r.fidelity} oninput={e => change(r.ref,{fidelity:e.currentTarget.valueAsNumber})}/>
                        <span class="num">{Math.round(r.fidelity*100)}%</span>
                    </label>
                {/if}
            </div>
            {#if cropping===r.ref}
                <ArtCrop item={r} {ko} close={()=>cropping=''} apply={patch=>{
                    if(entries.some(entry=>entry.ref===r.ref)&&!entries.some(entry=>entry.ref!==r.ref&&entry.ref===patch.ref)){
                        change(r.ref,patch)
                        cropping=''
                    }
                }}/>
            {/if}
        </div>
    {/each}
    {#if entries.length}
        <p class="sub">{t('적용 범위를 따라갑니다. 보관함에서 다음 그림의 원본을 지정하면 그 한 번은 인물 참조를 건너뜁니다.', 'Follows the card’s scope. A gallery image chosen for the next request takes precedence.')}</p>
    {/if}
</section>

<style>
    .references { border-top:1px solid var(--edge); padding-top:16px; container-type:inline-size }
    .entry { border-radius:12px; padding:10px; border:1px solid var(--edge); display:grid; grid-template-columns:90px minmax(0,1fr); gap:13px }
    .entry.on { border-color:color-mix(in srgb,var(--accent) 45%,var(--edge)); background:color-mix(in srgb,var(--tint) 32%,transparent) }
    .thumb { align-self:start; padding-top:4px }
    .thumb button.link {font-size:12px;min-height:32px;width:100%;padding:5px 1px}
    .thumb :global(.frame.compact) { aspect-ratio:1 !important }
    .thumb :global(.frame.compact img) { object-fit:contain }
    .head { flex-wrap:nowrap }
    .head span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
    .fields { display:grid; grid-template-columns:minmax(0,1fr) 86px; gap:8px }
    .fields :is(input,select) { padding:6px 7px }
    .library { display:grid; grid-template-columns:repeat(auto-fill,minmax(88px,1fr)); max-height:240px; gap:6px }
    .library button { padding:3px }
    .entry input[type=range] { flex:1; min-width:60px; padding:0 }
    @container(max-width:390px) {
        .entry { grid-template-columns:60px minmax(0,1fr); gap:8px }
        .fields { grid-template-columns:minmax(0,1fr) }
    }
</style>
