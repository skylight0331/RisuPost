<script lang="ts">
    import { SaveIcon, DownloadIcon, UploadIcon, Trash2Icon, ChevronDownIcon, BookmarkIcon } from '@lucide/svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import ArtImage from './ArtImage.svelte'
    import ArtCover from './ArtCover.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { pickImports } from 'src/ts/importFiles'
    import { downloadFile } from 'src/ts/storage/fileIO'
    import { tagPresets, tagFile, readTagFile, mergeTagFiles, type TagPreset } from 'src/ts/postTools/artTags'

    let { ko, chat, value = $bindable() }: { ko:boolean, chat:Chat, value:string } = $props()
    const t = (a:string,b:string) => ko ? a : b
    const presets = $derived(tagPresets(DBState.db.illustrationTagPresets))
    const active = $derived(presets.find(p => p.tags === value.trim()))
    let name = $state('')
    let open = $state(false)
    let removing = $state(false)
    let feedback = $state('')
    const existing = $derived(presets.find(p => p.name === name.trim()))
    function choose(p?: TagPreset) {
        if (!p) return
        value = p.tags
        name = p.name
        removing = false
        feedback = ''
    }
    function save() {
        if (!name.trim() || !value.trim()) return
        DBState.db.illustrationTagPresets = [{name:name.trim(),tags:value.trim(),...(existing?.cover?{cover:existing.cover}:{})}, ...presets.filter(p => p !== existing)]
        removing = false
        feedback = t('모든 채팅에서 사용할 수 있습니다.', 'Available in all chats.')
    }
    function remove() {
        if (!existing) return
        if (!removing) { removing = true; return }
        DBState.db.illustrationTagPresets = presets.filter(p => p !== existing)
        name = ''
        feedback = ''
        removing = false
    }
    async function importTags() {
        const report = await pickImports(['json'], async file => {
            const incoming = readTagFile(new TextDecoder().decode(file.data))
            if (!incoming.length) throw Error(t('그림체 태그 프리셋 파일이 아닙니다.', 'Invalid art style tag file.'))
            const merged = mergeTagFiles(presets,incoming)
            if (merged.length === presets.length) return 'skipped'
            DBState.db.illustrationTagPresets = merged
            return true
        })
        if (report) feedback = t('가져온 파일','Imported files') + ' · ' + report.ok
    }
</script>

<div class="styles compact-flow">
    <div class="line spread">
        <h4 class="line"><BookmarkIcon size={15}/>{t('그림체 프리셋','Style tag presets')}</h4>
        <button class="link" aria-expanded={open} onclick={() => { open = !open; name = active?.name || ''; removing = false; feedback = '' }}>
            {t('저장·관리','Save & manage')}<ChevronDownIcon size={14}/>
        </button>
    </div>
    {#if presets.length}
        <div class="line buttons">
            {#each presets.slice(0,6) as p (p.name)}
                <button class:pick={active?.name === p.name} title={p.tags} aria-pressed={active?.name === p.name} onclick={() => choose(p)} class:with-art={!!p.cover}>
                    {#if p.cover}<span class="thumb"><ArtImage {ko} compact item={{ref:p.cover,width:120,height:100,scene:p.name}}/></span>{/if}
                    {p.name}
                </button>
            {/each}
        </div>
        {#if presets.length > 6 || open}
            <select aria-label={t('저장한 그림체','Saved style tags')} value={active?.name ?? ''} onchange={e => choose(presets.find(p => p.name === e.currentTarget.value))}>
                <option value="" disabled>{t('저장한 그림체 선택','Choose saved tags')} · {presets.length}</option>
                {#each presets as p}<option value={p.name}>{p.name}</option>{/each}
            </select>
        {/if}
    {/if}
    {#if open}
        <div class="manage compact-flow">
            <p class="sub">{t('아래 그림체 태그만 저장합니다. 다른 태그와 인물 설정은 유지됩니다.', 'Only the art style field is saved. Other tags and cast stay unchanged.')}</p>
            <div class="line">
                <input class="flexible" maxlength="60" aria-label={t('그림체 이름','Style name')} placeholder={t('그림체 이름','Style name')} bind:value={name}
                    oninput={() => { removing = false; feedback = '' }} onkeydown={e => { if (e.key === 'Enter' && !e.isComposing) save() }}/>
                <button class="solid" disabled={!name.trim() || !value.trim() || existing?.tags === value.trim()} onclick={save}>
                    <SaveIcon size={14}/>{existing ? t('덮어쓰기','Update') : t('그림체 저장','Save tags')}
                </button>
                {#if existing}<button class="ico danger" aria-label={t('그림체 삭제','Delete style')} onclick={remove}><Trash2Icon size={15}/>{removing ? t('삭제 확인','Confirm') : ''}</button>{/if}
            </div>
            {#if existing}
                {#key existing.name}
                    <ArtCover {chat} {ko} preset={existing}/>
                {/key}
            {/if}
            <div class="line">
                <button onclick={importTags}><UploadIcon size={14}/>{t('그림체 가져오기','Import styles')}</button>
                <button disabled={!presets.length} onclick={() => downloadFile('RisuPost-style-tags.json',tagFile(presets))}>
                    <DownloadIcon size={14}/>{t('전체 내보내기','Export all')}
                </button>
            </div>
            {#if feedback}<p role="status" class="sub">{feedback}</p>{/if}
        </div>
    {/if}
</div>

<style>
    .styles.compact-flow { gap:7px }
    .styles .buttons { gap:6px }
    .buttons button { padding:5px 10px; min-height:30px; max-width:100%; word-break:break-word; border-radius:8px; font-size:12px }
    .styles .buttons:has(.with-art) {display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px}
    .buttons:has(.with-art) button {flex-direction:column;min-height:100%;padding:5px;justify-content:center}
    .thumb {width:100%;min-width:0;display:block;overflow:hidden}
    .thumb :global(.frame img) {object-position:50% 12%}
    .thumb :global(.frame) {border-radius:6px}
    .manage { padding:12px; border-radius:10px; background:var(--base); border:1px solid var(--edge) }
    .manage button { padding:6px 10px; font-size:12px; min-height:33px }
</style>
