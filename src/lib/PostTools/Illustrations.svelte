<script lang="ts">
    import { onDestroy, onMount } from 'svelte'
    import { v4 } from 'uuid'
    import { Settings2Icon, XIcon, PlayIcon, Trash2Icon } from '@lucide/svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { DBState } from 'src/ts/stores.svelte'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { downloadFile } from 'src/ts/storage/fileIO'
    import { isShown } from 'src/ts/postTools/model'
    import { beginTool } from 'src/ts/postTools/activity'
    import { artJobs, nextReference } from 'src/ts/postTools/artActivity'
    import { closePostPanel, type ArtTarget } from 'src/ts/postTools/panel'
    import { getInlayAssetBlob, setInlayAsset } from 'src/ts/process/files/inlays'
    import { allowsScene, sourceOf } from 'src/ts/postTools/sceneSources'
    import { pendingRun } from 'src/ts/postTools/artPlan'
    import { discardRun, requestIllustration, saveArtChanges } from 'src/ts/postTools/illustrationRun'
    import type { ComicPage, renderComic } from 'src/ts/postTools/comic'
    import { artId, artSupport, gallery, decodeIllustrationBytes, normalizeLook, saveIllustration,
        removeIllustration, inlineIllustration, type Illustration } from 'src/ts/postTools/illustrations'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import ArtRecovery from './ArtRecovery.svelte'
    import ArtDesk from './ArtDesk.svelte'
    import ArtGallery from './ArtGallery.svelte'
    import './illustration.css'

    let { char, chat, ko, turn, art }: {
        char: character, chat: Chat, ko: boolean, turn?: number, art?: ArtTarget
    } = $props()
    const t = (a: string, b: string) => ko ? a : b
    const items = $derived(gallery(chat).reverse())
    const canReference = $derived(artSupport(DBState.db.sdProvider).reference)
    const reference = $derived(nextReference.get(chat))
    const job = $derived(artJobs.get(chat))
    const pending = $derived(chat.postArt?.pending)
    const pendingAt = $derived(pending?.source?.id ? chat.message.findIndex(m => m.chatId === pending.source.id) : -1)
    const run = $derived(pendingAt >= 0 ? pendingRun(chat,pendingAt) : undefined)
    let composing=$state<{at:number;paragraph?:number;original?:Illustration}>()
    let target = $state(1)
    let picked = $state('')
    let busy = $state.raw<AbortController>()
    let files = $state<HTMLInputElement>()
    let error = $state('')
    let status = $state('')
    let confirming = $state(false)
    const locked = $derived(!!busy || screenRest.resting || !!chat.isStreaming)
    onMount(() => {
        target = turn != null && chat.message[turn] ? turn + 1 : Math.max(chat.message.length, 1)
        if(art?.compose&&turn!=null&&chat.message[turn]){
            const current=items.find(item=>item.ref===art.ref&&!item.comic&&!item.stageTarget&&
                item.source?.id===chat.message[turn].chatId&&item.source.hash===sourceOf(chat.message[turn]).hash)
            composing={at:turn,paragraph:art.paragraph,original:current}
        }
        if (art?.ref) picked = art.ref
        else if (turn != null) picked = inlineIllustration(chat, chat.message[turn])?.ref ?? ''
    })
    onDestroy(() => busy?.abort())

    async function commit(change: (signal: AbortSignal) => void | Promise<void>) {
        if (locked || !isShown(char,chat)) return false
        const ctrl = busy = new AbortController()
        const release = beginTool('illustration', ctrl.signal)
        status = error = ''
        try {
            await change(ctrl.signal)
            ctrl.signal.throwIfAborted()
            await saveArtChanges(char,chat)
            return true
        } catch {
            if (!ctrl.signal.aborted) error = t('저장 여부를 확인할 수 없습니다. 연결과 저장 공간을 확인하세요.', 'Save unconfirmed. Check your connection and available space.')
            return false
        } finally { release(); busy = undefined }
    }
    function revise(item: Illustration, change: Pick<Illustration,'favorite' | 'caption'>) {
        void commit(() => {
            chat.postArt = { ...chat.postArt, items: gallery(chat).map(i => i.ref === item.ref ? { ...i, ...change } : i) }
        })
    }
    function link(item: Illustration, on: boolean, placement?: number) {
        const at = target - 1
        if (on && !allowsScene(chat, at)) return
        void commit(() => {
            if (!saveIllustration(chat, { ...item, attached: on, paragraph: on ? placement : item.paragraph,
                source: on ? sourceOf(chat.message[at]) : item.source })) throw Error()
        })
    }
    function forget(item: Illustration) {
        void commit(() => {
            if (reference?.item.ref === item.ref) nextReference.delete(chat)
            removeIllustration(chat, item.ref)
            picked = ''
        })
    }
    async function download(item: Illustration) {
        try {
            const img = await getInlayAssetBlob(artId(item.ref))
            if (!img || img.type !== 'image' || !/^(png|jpg|jpeg|webp|avif)$/i.test(img.ext)) throw new Error()
            await downloadFile('RisuPost-' + item.at + '.' + img.ext, await img.data.arrayBuffer())
        } catch { error = t('그림 원본을 찾을 수 없습니다.', 'The original image is unavailable.') }
    }
    async function addImage(item: Illustration, image: Awaited<ReturnType<typeof decodeIllustrationBytes>>, signal: AbortSignal) {
        const id = v4()
        await setInlayAsset(id, { ...image, type:'image', name: item.caption || 'RisuPost' }, { charId:char.chaId, chatId:chat.id })
        signal.throwIfAborted()
        if (!isShown(char,chat) || screenRest.resting) throw Error()
        item.ref = '{{inlay::' + id + '}}'
        item.width = image.width
        item.height = image.height
        item.at = Date.now()
        if (!saveIllustration(chat,item)) saveIllustration(chat,{ ...item, attached:false })
        return item.ref
    }
    function reletter(item: Illustration, comic: ComicPage, image: Awaited<ReturnType<typeof renderComic>>) {
        return commit(async signal => {
            const caption = ((item.caption || t('만화','Comic')).slice(0,68) + t(' 사본',' copy'))
            picked = await addImage({ ...item, caption, comic, favorite:false }, image, signal)
        })
    }
    async function importImages() {
        const entries = Array.from(files.files ?? [])
        files.value = ''
        if (!entries.length) return
        await commit(async signal => {
            let saved = 0
            for (const [index,file] of entries.entries()) {
                if (signal.aborted || !isShown(char,chat) || screenRest.resting) break
                status = t('그림 가져오는 중','Importing') + ' · ' + (index + 1) + ' / ' + entries.length
                try {
                    if (file.size > 32 * 1024 * 1024) continue
                    const image = await decodeIllustrationBytes(new Uint8Array(await file.arrayBuffer()),signal)
                    const ref = await addImage({ ...normalizeLook(), ref:'', width:0, height:0, provider:'local',
                        scene:'', caption:file.name.slice(0,80), at:0, attached:false }, image, signal)
                    if (entries.length === 1) picked = ref
                    saved++
                } catch { signal.throwIfAborted() }
            }
            status = t('가져온 그림','Imported') + ' · ' + saved + ' / ' + entries.length
            if (saved !== entries.length) error = t('일부 파일을 열지 못했습니다. 32 MiB 이하의 PNG, JPEG, WebP, AVIF를 지원합니다.', 'Some files could not be opened. Use PNG, JPEG, WebP or AVIF up to 32 MiB.')
        })
    }
</script>

<div class="art-ui gallery">
    {#if composing}
        <ArtDesk {char} {chat} {ko} {...composing} onback={ref=>{if(ref)picked=ref;composing=undefined}}/>
    {:else}
    <ArtRecovery {chat} {char} {ko} done={item=>picked=item.ref}/>
    <input type="file" hidden multiple bind:this={files} accept="image/png,image/jpeg,image/webp,image/avif" onchange={importImages}/>
    <div class="bar line">
        <div class="flexible line">
            {#if job}
                <span class="num" role="status">{t('삽화 생성 중', 'Generating')} {job.current} / {job.total}</span>
                <button disabled={job.stage === 'save'} onclick={() => job.ctrl.abort()}>{t('중지', 'Stop')}</button>
            {:else if pending}
                <span class="num">{run?.awaiting ? t('다음 그림 대기 중','Ready to continue') : t('미완료 작업','Unfinished work')} {run ? run.frames.filter(f => f.ref).length + ' / ' + run.frames.length : t('· 원문 변경됨','· Source changed')}</span>
                {#if run}<button class="pick" disabled={locked} onclick={() => requestIllustration(char,chat,pendingAt,'resume')}><PlayIcon size={13}/>{run.awaiting ? run.options.output === 'comic' ? t('만화 그리기','Draw comic') : run.mode === 'beats' ? t('준비한 삽화 그리기','Draw planned illustrations') : t('다음 시안 그리기','Draw next variation') : t('이어 그리기','Resume')}</button>{/if}
                <button class="ghost danger" disabled={locked} onclick={() => {
                    if (confirming) { confirming = false; void discardRun(char,chat) }
                    else confirming = true
                }}><Trash2Icon size={14}/>{confirming ? t('작업 지우기 확인','Confirm discard') : t('작업 지우기','Discard')}</button>
                {#if confirming}<button class="ghost" onclick={() => confirming = false}>{t('취소','Cancel')}</button>{/if}
            {:else}
                <span class="num">{t('이 채팅의 그림','Images in this chat')} · {items.length}</span>
            {/if}
            {#if status}<span class="sub" role="status">{status}</span>{/if}
        </div>
        <button class="ghost" disabled={locked} onclick={() => { if (closePostPanel()) openSettings(SettingsRoute.Illustration) }}><Settings2Icon size={15}/>{t('삽화 설정','Illustration settings')}</button>
    </div>
    {#if error}<div class="bar bad" role="alert">{error}</div>{/if}
    {#if reference}
        <div class="bar line callout">
            <span>{t('다음 수동 생성에 한 번 참조','Next manual request only')} · {reference.item.caption || reference.item.scene.slice(0,28)}</span>
            <label class="line">{t('변화 강도','Change')}<input type="range" min=".05" max=".95" step=".05" value={reference.strength}
                oninput={e => nextReference.set(chat,{ ...reference, strength:e.currentTarget.valueAsNumber })}/>{Math.round(reference.strength*100)}%</label>
            <button class="ghost" onclick={() => nextReference.delete(chat)}><XIcon size={14}/>{t('참조 해제','Clear reference')}</button>
        </div>
    {/if}
    <ArtGallery {chat} {ko} {items} bind:picked bind:target {locked} {canReference} {revise} {download} {link} {forget} {reletter}
        redraw={(original,at)=>composing={at,original}} upload={() => files.click()} useReference={item => nextReference.set(chat,{ item, strength:.6 })}/>
    {/if}
</div>
<style>
    .gallery { flex:1; min-height:0; display:flex; flex-direction:column }
    .bar { flex:none; border-bottom:1px solid var(--edge); padding:7px 22px; font-size:13px }
    .bar.callout { border-radius:0 }
    .bar input[type=range] { width:110px; padding:0 }
    @media (max-width:650px) { .bar { padding:5px 12px } }
</style>
