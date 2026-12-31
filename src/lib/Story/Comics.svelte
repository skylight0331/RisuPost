<script lang="ts">
    import { tick, untrack, onDestroy } from 'svelte'
    import { v4 } from 'uuid'
    import {
        ArrowLeftIcon,
        BookOpenIcon,
        ChevronLeftIcon,
        ChevronRightIcon,
        CopyIcon,
        GalleryHorizontalEndIcon,
        ImagesIcon,
        ListIcon,
        PlusIcon,
        ScissorsIcon,
        SlidersHorizontalIcon,
        SparklesIcon,
        Trash2Icon,
        Undo2Icon,
        XIcon
    } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import type { Desk } from 'src/ts/story/desk'
    import { roomKey } from 'src/ts/story/library.svelte'
    import { sourceIndex } from 'src/ts/story/evidence'
    import {
        type Episode,
        type Cut,
        type Studio,
        alternate,
        copy,
        validCut,
        unfinished,
        cutSources,
        panelSets,
        splitLetter,
        letter
    } from 'src/ts/story/edition'
    import { studioFor, saveWorks } from 'src/ts/story/editionService'
    import type { PageIssue } from 'src/ts/story/ink'
    import { type Sheet, sheets } from 'src/ts/story/comicLayout'
    import { jobError } from 'src/ts/story/assist'
    import { gallery } from 'src/ts/postTools/illustrations'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { inChat, leaveStory } from 'src/ts/story/navigation'
    import ArtImage from '../PostTools/ArtImage.svelte'
    import ComicCanvas from './ComicCanvas.svelte'
    import ComicQueue from './ComicQueue.svelte'
    import ComicBridge from './ComicBridge.svelte'
    import { spliceComic } from 'src/ts/story/comicBridge'
    import { freshFraming, replaceArt, keepAlternative, camera } from 'src/ts/story/comicArt'
    import ComicVersions from './ComicVersions.svelte'
    import ComicSource from './ComicSource.svelte'
    import ScriptCheck from './ScriptCheck.svelte'
    import { compareScript } from 'src/ts/story/lettering'
    import ComicReader from './ComicReader.svelte'
    import PanelOptions from './PanelOptions.svelte'
    import { afterEpisode, passageOrder } from 'src/ts/story/comicContinuity'
    import NewEpisode from './NewEpisode.svelte'
    let { desk }: { desk: Desk } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const room = $derived(roomKey(desk.char.chaId, desk.chat.id))
    const book = $derived(studioFor(room))
    const index = $derived(sourceIndex(desk.lines, Infinity).rows)
    const ranked = $derived(passageOrder(desk.lines))
    const hidden = $derived(DBState.db.hideAllImages)
    let scene = $state(untrack(() => (desk.page.at != null ? 'new' : 'library')))
    let work = $state<Episode>()
    let carry = $state.raw<Episode>()
    let n = $state(0)
    let chosen = $state('')
    let side = $state('properties')
    let mode = $state(0)
    let status = $state('')
    let error = $state('')
    let remove = $state('')
    let busy = $state(false)
    let width = $state(1000)
    let frame = $state<HTMLDivElement>()
    let strip: HTMLDivElement
    let pending: Promise<boolean>
    let version = 0,
        saved = '',
        previous = '',
        timeout: ReturnType<typeof setTimeout>
    let queueIds = $state.raw<string[]>([])
    let undo = $state.raw<string[]>([])
    let issues = $state.raw<PageIssue[]>([])
    const small = $derived(width < 860)
    const valid = $derived(!!work && work.cuts.every((c) => validCut(c, index)))
    const current = $derived(work?.cuts[n])
    const sources = $derived(current ? cutSources(current, index) : [])
    const page = $derived(work?.format === 'manga')
    const pages = $derived(work ? sheets(work) : [])
    const sheetIndex = $derived(pages.findIndex((p) => p.frames.some((item) => item.cut.id === current?.id)))
    const sheet = $derived(pages[sheetIndex])
    const groups = $derived(work ? panelSets(work.cuts, work.min, work.max) : [])
    const tooShort = $derived(groups.some((items) => items.length < work.min))
    const comparison = $derived(work ? compareScript(work, index) : [])
    const warnings = $derived(comparison.filter((i) => i.status === 'missing' || i.status === 'duplicate').length)
    function jump(i: number, token?: string, tab = 1) {
        scene = 'edit'
        go(i)
        chosen = token || ''
        mode = tab
        side = 'properties'
        void tick().then(reveal)
    }
    const drawings = $derived(work?.cuts.filter((c) => c.ref && !c.textOnly).length)
    const missing = $derived(work?.cuts.filter(unfinished).length)
    const list = $derived(
        gallery(desk.chat)
            .filter(
                (item) =>
                    !item.source || desk.lines.some((p) => p.id === item.source.id && p.version === item.source.hash)
            )
            .reverse()
    )
    const label = (work: Episode) => (work.format === 'webtoon' ? t('세로 웹툰', 'Webtoon') : t('일본식 망가', 'Manga'))
    const tabNames = $derived([t('그림', 'Art'), t('대사', 'Text'), t('배치', 'Layout')])
    const problem = (type: string) =>
        ({
            overlap: t('말풍선이나 보호 영역이 겹쳐요.', 'Lettering overlaps.'),
            missing: t('원화를 찾을 수 없어요.', 'Missing artwork.'),
            overflow: t('대사를 나누거나 풍선 폭을 늘려 주세요.', 'Split the text or widen the balloon.')
        })[type]
    function watch(snapshot: string) {
        if (previous !== snapshot && previous && scene !== 'read' && work.complete) {
            work.complete = false
            return
        }
        if (previous !== snapshot) {
            if (previous && scene !== 'read') undo = [...undo.slice(-17), previous]
            previous = snapshot
        }
        clearTimeout(timeout)
        if (snapshot !== saved) {
            status = t('수정 중', 'Edited')
            timeout = setTimeout(() => void persist(), 430)
        }
    }
    $effect(() => {
        if (!work) return
        const snapshot = JSON.stringify(work)
        untrack(() => watch(snapshot))
    })
    async function persist(): Promise<boolean> {
        clearTimeout(timeout)
        if (pending && !(await pending)) return false
        if (!work || saved === JSON.stringify(work)) return true
        if (version !== book.data.version) {
            error = t(
                '다른 창에서 바뀌었어요. 사본으로 저장해 주세요.',
                'Another window edited this project. Save a copy.'
            )
            return false
        }
        const snapshot = JSON.stringify(work)
        const data = JSON.parse(snapshot) as Episode
        data.updated = Date.now()
        const prior = book.data
        status = t('저장 중', 'Saving')
        const job = saveWorks(desk, { ...prior, works: [data, ...prior.works.filter((w) => w.id !== data.id)] }).then(
            () => {
                version = book.data.version
                saved = snapshot
                status = t('이 기기에 저장됨', 'Saved locally')
                error = ''
                return true
            },
            (e) => {
                error = jobError(e, ko)
                status = ''
                return false
            }
        )
        pending = job
        const ok = await job
        if (job === pending) pending = undefined
        return ok
    }
    async function create(data: Episode, read = false) {
        if (work && !(await persist())) return
        const clone = copy(data)
        version = book.data.version
        saved = book.data.works.some((w) => w.id === data.id) ? JSON.stringify(clone) : ''
        previous = JSON.stringify(clone)
        undo = []
        remove = ''
        error = ''
        status = ''
        chosen = ''
        side = 'properties'
        mode = 0
        n = Math.max(
            0,
            clone.cuts.findIndex((c) => c.id === clone.last)
        )
        work = clone
        scene = read ? 'read' : 'edit'
        if (!saved) await persist()
        await tick()
        reveal()
    }
    async function settings() {
        if (!(await persist())) return
        leaveStory()
        openSettings(SettingsRoute.Illustration)
    }
    async function publish() {
        work.complete = true
        return await persist()
    }
    async function removeWork(id: string) {
        if (remove !== id) {
            remove = id
            return
        }
        try {
            const prior = book.data
            await saveWorks(desk, { ...prior, works: prior.works.filter((w) => w.id !== id) })
            remove = ''
            error = ''
        } catch (e) {
            error = jobError(e, ko)
        }
    }
    async function back() {
        if (busy) return
        if (scene === 'edit') {
            if (!(await persist())) return
            work = undefined
            scene = 'library'
        } else scene = work ? 'edit' : 'library'
        await tick()
        reveal()
    }
    function copyConflict() {
        version = book.data.version
        work.id = v4()
        work.title += t(' 사본', ' copy')
        work.complete = false
        void persist()
    }
    function reveal() {
        const target = strip?.querySelector<HTMLElement>('[aria-current=true]')
        if (
            target &&
            (target.offsetTop < strip.scrollTop ||
                target.offsetTop + target.offsetHeight > strip.scrollTop + strip.clientHeight)
        )
            strip.scrollTop = target.offsetTop - 10
        if (!frame) return
        const here = sheet?.frames.find((f) => f.cut.id === current.id)
        if (here) {
            const y = (here.box.y * frame.clientWidth) / sheet.w
            if (page || y < frame.scrollTop || y > frame.scrollTop + frame.clientHeight * 0.8)
                frame.scrollTop = Math.max(0, y - 12)
        }
    }
    function go(next: number) {
        if (!work?.cuts[next] || next === n) return
        n = next
        chosen = ''
        issues = []
        remove = ''
        void tick().then(reveal)
    }
    function select(id: string, letter?: string) {
        go(work.cuts.findIndex((c) => c.id === id))
        if (letter) {
            chosen = letter
            mode = 1
            side = 'properties'
        }
    }
    function move(id: string, token: string, x: number, y: number) {
        const b = work.cuts.find((c) => c.id === id)?.letters.find((l) => l.id === token)
        if (b) {
            b.auto = false
            b.x = x
            b.y = y
        }
    }
    function attach(ref: string, id = current.id) {
        const cut = work.cuts.find((c) => c.id === id)
        if (!cut) return
        Object.assign(cut, replaceArt(cut, freshFraming(ref, undefined, cut.fit)))
    }
    function reorder(d: number) {
        const j = n + d
        if (!work.cuts[j]) return
        const arr = work.cuts.slice()
        ;[arr[n], arr[j]] = [arr[j], arr[n]]
        work.cuts = arr
        go(j)
    }
    function split() {
        const cut = current
        if (cut.letters.length === 1) splitLetter(cut, 0)
        const next = copy(cut)
        next.id = v4()
        next.gap = 96
        next.breakBefore = false
        next.letters = cut.letters.splice(Math.ceil(cut.letters.length / 2))
        next.ref = undefined
        next.past = undefined
        next.crop = undefined
        next.textOnly = false
        next.shot = 'reaction'
        next.visual = ''
        next.custom = false
        if (cut.sources.length > 1) next.sources = cut.sources.splice(Math.ceil(cut.sources.length / 2))
        work.cuts.splice(n + 1, 0, next)
        go(n + 1)
    }
    function join() {
        const next = work.cuts[n + 1]
        if (!next) return
        if (next.ref && next.ref !== current.ref && remove !== 'combine') {
            remove = 'combine'
            return
        }
        for (const art of [...(next.past ?? [])].reverse()) keepAlternative(current, art)
        if (next.ref) keepAlternative(current, camera(next))
        current.letters.push(...next.letters)
        current.sources.push(...next.sources)
        current.visual = [current.visual, next.visual].filter(Boolean).join(' ')
        current.custom = true
        work.cuts.splice(n + 1, 1)
        remove = ''
    }
    function drop() {
        if (work.cuts.length < 2) return
        const old = n
        n = Math.min(n, work.cuts.length - 2)
        work.cuts.splice(old, 1)
        chosen = ''
        remove = ''
    }
    function applyBridge(
        start: number,
        removeCount: number,
        cuts: Cut[],
        queue: boolean,
        slot?: Episode['directorSlot']
    ) {
        n = spliceComic(work, start, removeCount, cuts)
        if (slot) work.directorSlot = slot
        queueIds = queue ? cuts.map((c) => c.id) : []
        chosen = ''
        remove = ''
        issues = []
        side = 'properties'
        mode = 0
        scene = queue ? 'queue' : 'edit'
        void tick().then(reveal)
    }
    function revert() {
        if (!undo.length) return
        const old = undo.at(-1)
        undo = undo.slice(0, -1)
        previous = old
        const draft = JSON.parse(old)
        n = Math.min(n, draft.cuts.length - 1)
        work = draft
        chosen = ''
    }
    function report(list: PageIssue[]) {
        issues = list.filter((i) => i.type !== 'empty')
    }
    $effect(() => {
        const handler = (event: Event) => {
            if (scene === 'library' && !work) return
            event.preventDefault()
            void back()
        }
        window.addEventListener('risupost:story-back', handler)
        return () => window.removeEventListener('risupost:story-back', handler)
    })
    onDestroy(() => {
        clearTimeout(timeout)
        if (work) void persist()
    })
</script>

{#snippet navigator()}
    <div class="panel-nav st-stack">
        <div class="st-row">
            <strong>{t('콘티', 'Storyboard')}</strong><button class="st-push" onclick={() => (scene = 'board')}
                ><SparklesIcon size={15} />{t('다듬기', 'Refine')}</button
            >
        </div>
        <div class="cut-list" bind:this={strip}>
            {#each work.cuts as c, i (c.id)}
                <button
                    class="cut-select"
                    aria-current={n === i}
                    onclick={() => {
                        go(i)
                        if (small) side = 'properties'
                    }}
                >
                    <span>{String(i + 1).padStart(2, '0')}</span>
                    <div>
                        <strong>{c.letters[0]?.text || c.visual || t('무대사', 'Silent')}</strong>
                        <small
                            >#{cutSources(c, index)[0]?.at + 1}　{c.textOnly
                                ? t('글 컷', 'Text')
                                : c.ref
                                  ? t('그림 있음', 'Drawn')
                                  : c.composition
                                    ? t('구도 스케치', 'Framing guide')
                                    : t('빈 칸', 'Empty')}</small
                        >
                    </div>
                </button>
            {/each}
        </div>
        <div class="st-row tools">
            <button aria-label={t('앞으로', 'Earlier')} disabled={n === 0} onclick={() => reorder(-1)}
                ><ChevronLeftIcon size={16} /></button
            >
            <button aria-label={t('뒤로', 'Later')} disabled={n === work.cuts.length - 1} onclick={() => reorder(1)}
                ><ChevronRightIcon size={16} /></button
            >
            <button onclick={split}><ScissorsIcon size={14} />{t('나누기', 'Split')}</button>
            <button disabled={n === work.cuts.length - 1} onclick={join}
                >{remove === 'combine' ? t('첫 원화만 유지', 'Keep first art') : t('합치기', 'Join')}</button
            >
            <button aria-label={t('컷 삭제', 'Remove panel')} disabled={work.cuts.length < 2} onclick={drop}
                ><Trash2Icon size={15} /></button
            >
        </div>
        <details class="source-text" open>
            <summary>{t('이 컷의 원문', 'Panel sources')}</summary>
            {#each sources as p}
                {#if p}
                    <button onclick={() => inChat('show', { spot: p })}>#{p.at + 1} · ¶{p.paragraph}　{p.text}</button>
                {:else}
                    <small class="st-warning">{t('원문이 바뀐 구간이에요.', 'The source has changed.')}</small>
                {/if}
            {/each}
        </details>
        {#if list.length && !hidden}
            <div class="thumbs">
                {#each list.slice(0, 8) as item}
                    <button
                        draggable="true"
                        aria-label={t('선택한 컷에 사용', 'Use on panel')}
                        ondragstart={(e) => e.dataTransfer.setData('application/x-rp-art', item.ref)}
                        onclick={() => attach(item.ref)}
                    >
                        <ArtImage {item} {ko} compact />
                    </button>
                {/each}
            </div>
        {/if}
    </div>
{/snippet}
{#snippet properties()}
    <div class="panel-props">
        <div class="st-tabs">
            {#each tabNames as item, i}<button aria-pressed={mode === i} onclick={() => (mode = i)}>{item}</button
                >{/each}
            <button class="st-push" onclick={() => (scene = 'style')}>{t('설정', 'Style')}</button>
        </div>
        <div class="st-scroll">
            <PanelOptions
                {ko}
                bind:work
                {n}
                bind:chosen
                {mode}
                chooseArt={() => (scene = 'gallery')}
                history={() => (scene = 'versions')}
                generate={() => (scene = 'generate')}
            />
        </div>
    </div>
{/snippet}
<div class="comic" bind:clientWidth={width}>
    {#if error}
        <div class="st-row st-warning" role="alert">
            {error}
            {#if work}<button onclick={copyConflict}>{t('사본으로 저장', 'Save a copy')}</button>{/if}
        </div>
    {/if}
    {#if !book.ready}<p class="st-message">{t('회차 목록을 여는 중…', 'Opening your library…')}</p>
    {:else if book.failed}<button onclick={() => book.reload()}
            >{t('기기 저장소 다시 열기', 'Retry device storage')}</button
        >
    {:else if !work}
        <div class="st-scroll st-stack">
            {#if scene === 'new' || !book.data.works.length}
                {#if book.data.works.length}<div>
                        <button onclick={() => (scene = 'library')}
                            ><ArrowLeftIcon size={15} />{t('내 회차', 'Episodes')}</button
                        >
                    </div>{/if}
                <NewEpisode {desk} {create} count={book.data.works.length} previous={carry} />
            {:else}
                <div class="st-row">
                    <h3>{t('이 채팅의 회차', 'Episodes in this chat')}</h3>
                    <button
                        class="st-primary st-push"
                        onclick={() => {
                            carry = undefined
                            scene = 'new'
                        }}><PlusIcon size={16} />{t('새 회차', 'New episode')}</button
                    >
                </div>
                {#each book.data.works as w}
                    {@const available = w.cuts.every((c) => validCut(c, index))}
                    <div class="st-card st-row library-card">
                        {#if available}
                            <div class="st-fill">
                                <strong>{w.title}</strong>
                                <small
                                    >{label(w)} · {w.cuts.length}{t('컷', ' panels')} · {w.complete
                                        ? t('완성', 'Complete')
                                        : t('초안', 'Draft')} · {new Date(w.updated).toLocaleDateString()}</small
                                >
                            </div>
                            {#if afterEpisode(w, desk.lines, ranked) >= 0}
                                <button
                                    onclick={() => {
                                        carry = w
                                        scene = 'new'
                                    }}>{t('다음 회차', 'Continue')}</button
                                >
                            {/if}
                            <button onclick={() => create(w)}>{t('편집', 'Edit')}</button>
                            <button onclick={() => create(w, true)}
                                ><BookOpenIcon size={15} />{t('읽기', 'Read')}</button
                            >
                            <button onclick={() => create(alternate(w))}
                                ><CopyIcon size={15} />{w.format === 'manga'
                                    ? t('웹툰 사본', 'Webtoon copy')
                                    : t('망가 사본', 'Manga copy')}</button
                            >
                        {:else}
                            <small class="st-fill"
                                >{t(
                                    '원문이나 활성 답변이 달라져 보류 중이에요. 원래 답변으로 돌아가면 다시 열 수 있어요.',
                                    'Source unavailable. Restore the original reply to reopen.'
                                )}</small
                            >
                        {/if}
                        <button onclick={() => removeWork(w.id)}
                            ><Trash2Icon size={15} />{remove === w.id
                                ? t('회차 삭제 확인', 'Confirm deletion')
                                : t('삭제', 'Delete')}</button
                        >
                    </div>
                {/each}
                <small
                    >{t(
                        '회차 구성과 식자는 이 기기에 저장해요. 원화는 이 채팅의 삽화 보관함에서 관리해요.',
                        'Layout and lettering stay on this device. Artwork is kept in the chat gallery.'
                    )}</small
                >
            {/if}
        </div>
    {:else if !valid}
        <div class="st-message">
            <p>
                {t(
                    '선택했던 원문이나 답변 후보가 바뀌었어요. 이 판본은 잠시 숨겼어요.',
                    'The original text or reply variant changed. This edition is hidden.'
                )}
            </p>
            <button
                onclick={() => {
                    work = undefined
                    scene = 'library'
                }}>{t('회차 목록', 'Library')}</button
            >
        </div>
    {:else if scene === 'read'}
        <ComicReader
            {warnings}
            check={() => (scene = 'script')}
            {ko}
            bind:work
            initial={n}
            close={back}
            {publish}
            locate={go}
            repair={(panel, letters) => jump(panel, undefined, letters ? 1 : 0)}
        />
    {:else if scene === 'script'}
        <ScriptCheck {ko} bind:work panel={n} items={comparison} close={back} {jump} />
    {:else if scene === 'versions'}
        <div class="st-scroll">
            <ComicVersions {desk} bind:work {n} {sheet} close={back} />
        </div>
    {:else if scene === 'bridge'}
        <div class="st-scroll">
            <ComicBridge {desk} {work} {n} {sheet} bind:busy close={back} apply={applyBridge} />
        </div>
    {:else if scene === 'queue'}
        <div class="st-scroll">
            <ComicQueue {desk} initial={queueIds} bind:work bind:busy {persist} close={back} {settings} />
        </div>
    {:else if scene !== 'edit'}
        <div class="st-scroll">
            {#key scene}
                <ComicSource
                    {desk}
                    bind:work
                    {n}
                    {sheet}
                    mode={scene}
                    close={back}
                    {attach}
                    {persist}
                    {settings}
                    bind:busy
                />
            {/key}
        </div>
    {:else}
        <header class="bar st-row">
            <button aria-label={t('내 회차', 'Library')} onclick={back}><GalleryHorizontalEndIcon size={16} /></button>
            <input class="st-fill" bind:value={work.title} aria-label={t('회차 제목', 'Title')} maxlength="100" />
            {#if !small}
                <small>{label(work)} · {drawings}{t('컷 그림', ' drawn')} · {missing}{t('개 빈 칸', ' empty')}</small>
                <button onclick={() => create(alternate(work))}
                    ><CopyIcon size={15} />{page
                        ? t('웹툰 사본', 'Webtoon copy')
                        : t('망가 사본', 'Manga copy')}</button
                >
            {/if}
            <button aria-label={t('되돌리기', 'Undo')} disabled={!undo.length} onclick={revert}
                ><Undo2Icon size={15} /></button
            >
            <button class="st-primary" onclick={() => (scene = 'read')}
                ><BookOpenIcon size={16} />{t('읽기 · 저장', 'Read & save')}</button
            >
        </header>
        <div class="studio" class:small>
            {#if !small}{@render navigator()}{/if}
            <div class="stage">
                {#if current.composition && !current.ref && !current.textOnly}
                    <small class="st-muted" style="text-align:center;padding:4px 8px;font-size:12px"
                        >{t(
                            '구도 스케치 · 인물과 소품은 예시예요. 저장본에는 들어가지 않아요.',
                            'Camera guide · Example cast and props. Excluded from export.'
                        )}</small
                    >
                {/if}
                <div class="artboard" bind:this={frame}>
                    <div class="artwidth" class:page>
                        {#key sheet.frames[0].cut.id}
                            <ComicCanvas
                                {sheet}
                                look={work}
                                {ko}
                                editing
                                active={current.id}
                                letter={chosen}
                                {select}
                                {move}
                                {report}
                                drop={(id, ref) => {
                                    if (list.some((item) => item.ref === ref)) attach(ref, id)
                                }}
                            />
                        {/key}
                    </div>
                </div>
                <div class="st-row bar switch">
                    {#if small}
                        <button
                            aria-label={t('콘티', 'Storyboard')}
                            aria-pressed={side === 'list'}
                            onclick={() => (side = side === 'list' ? '' : 'list')}><ListIcon size={16} /></button
                        >
                        <button
                            aria-label={t('속성', 'Properties')}
                            aria-pressed={side === 'properties'}
                            onclick={() => (side = side === 'properties' ? '' : 'properties')}
                            ><SlidersHorizontalIcon size={16} /></button
                        >
                    {/if}
                    <button aria-label={t('이전 컷', 'Previous panel')} disabled={n === 0} onclick={() => go(n - 1)}
                        ><ChevronLeftIcon size={16} /></button
                    >
                    <small>{n + 1} / {work.cuts.length}{t('컷', ' panels')} · {sheetIndex + 1} / {pages.length}</small>
                    <button
                        aria-label={t('다음 컷', 'Next panel')}
                        disabled={n === work.cuts.length - 1}
                        onclick={() => go(n + 1)}><ChevronRightIcon size={16} /></button
                    >
                    <button
                        onclick={() => (scene = 'bridge')}
                        aria-label={page ? t('쪽 추가', 'Insert pages') : t('사이 장면 추가', 'Insert sequence')}
                        title={page ? t('쪽 추가', 'Insert pages') : t('사이 장면 추가', 'Insert sequence')}
                    >
                        <PlusIcon size={16} />
                        {#if width > 650}{page ? t('쪽 추가', 'Insert pages') : t('사이 장면', 'Insert sequence')}{/if}
                    </button>
                </div>
                {#if issues.length}
                    <button
                        class="warning"
                        onclick={() => {
                            select(issues[0].id)
                            mode = 1
                            side = 'properties'
                        }}>{problem(issues[0].type)}</button
                    >
                {/if}
            </div>
            {#if !small || side === 'properties'}{@render properties()}{:else if side === 'list'}{@render navigator()}{/if}
        </div>
        <footer class="st-row bar">
            <small role="status">{status || t('기기 보관함', 'Device library')}</small>
            {#if tooShort}<small
                    >{t('최소 컷 수에 못 미치는 묶음이 있어요.', 'A group is below the selected minimum.')}</small
                >{/if}
            {#if !small}<small
                    >{groups.length}{t('묶음', ' groups')} · {t(
                        '자동 이미지 요청 없음',
                        'No automatic image requests'
                    )}</small
                >{/if}
            {#if !hidden && work.cuts.some((c) => !c.ref && !c.textOnly)}
                <button
                    class="st-push"
                    onclick={() => {
                        queueIds = []
                        scene = 'queue'
                    }}>{t('빈칸 이어 그리기', 'Draw empty panels')}</button
                >
            {/if}
            <button class="compare" onclick={() => (scene = 'script')}
                >{t('원문 대조', 'Check script')}{warnings ? ' · ' + warnings : ''}</button
            >
        </footer>
    {/if}
</div>

<style>
    .comic,
    .panel-props,
    .stage,
    .panel-nav {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        min-width: 0;
    }
    .studio {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(200px, 24%) minmax(0, 1fr) minmax(274px, 31%);
        grid-template-rows: minmax(0, 1fr);
    }
    .studio.small {
        display: flex;
        flex-direction: column;
    }
    .bar {
        padding: 8px 16px;
        gap: 7px;
        border-bottom: 1px solid var(--st-line);
    }
    button.compare {
        padding: 4px 10px;
        min-height: 30px;
        font-size: 12px;
    }
    footer.bar {
        border-top: 1px solid var(--st-line);
    }
    .bar input {
        min-width: 3em;
    }
    .bar button {
        padding: 6px 10px;
    }
    .stage {
        background: var(--st-raise);
    }
    .artboard {
        flex: 1;
        overflow: auto;
        overscroll-behavior: contain;
        padding: 12px;
        container-type: size;
    }
    .artwidth {
        margin: auto;
        max-width: 530px;
        box-shadow: 0 5px 20px #0002;
    }
    .artwidth.page {
        width: min(100%, 70.3cqh);
    }
    .bar.switch {
        justify-content: center;
        padding: 5px;
    }
    .panel-nav {
        border-right: 1px solid var(--st-line);
        padding: 12px;
        gap: 10px;
        overflow: auto;
    }
    .panel-props {
        border-left: 1px solid var(--st-line);
    }
    .panel-props .st-scroll {
        padding: 14px;
    }
    .panel-props .st-tabs {
        gap: 14px;
        padding-inline: 14px;
    }
    .panel-props .st-tabs button {
        padding-block: 10px;
        flex: none;
    }
    .panel-nav .cut-list {
        flex: 1;
        min-height: 100px;
        position: relative;
        overflow: auto;
        scrollbar-width: thin;
    }
    .cut-select {
        width: 100%;
        justify-content: start;
        text-align: start;
        margin-bottom: 3px;
        padding: 8px 10px;
    }
    .cut-select > span {
        flex: none;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
        color: var(--st-muted);
    }
    .cut-select > div {
        flex: 1;
        min-width: 0;
    }
    .cut-select strong {
        font-weight: 550;
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .tools {
        gap: 4px;
    }
    .tools button {
        padding: 5px;
        min-width: 30px;
        font-size: 12px;
    }
    .source-text {
        font-size: 12px;
        max-height: 19dvh;
        overflow: auto;
    }
    .source-text summary {
        cursor: pointer;
    }
    .source-text button {
        width: 100%;
        text-align: start;
        justify-content: start;
        font-weight: 400;
    }
    .thumbs {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 4px;
        max-height: 130px;
        overflow-y: auto;
    }
    .thumbs button {
        padding: 0;
        height: 54px;
        overflow: hidden;
    }
    .library-card small {
        display: block;
        margin-top: 5px;
    }
    .library-card > div {
        min-width: min(100%, 190px);
    }
    .warning {
        padding: 4px 10px;
        color: var(--st-tone);
    }
    .small .panel-props,
    .small .panel-nav {
        flex: 0 0 43%;
        border-top: 1px solid var(--st-line);
        border-left: none;
        min-height: 0;
    }
    @media (max-width: 650px) {
        .bar {
            padding: 7px 10px;
            gap: 4px;
        }
        .bar button {
            padding-inline: 8px;
        }
        .bar input {
            width: 100px;
        }
        .bar.switch {
            gap: 2px;
        }
        .bar.switch button {
            width: 40px;
        }
        footer.bar {
            padding: 4px 10px;
        }
    }
</style>
