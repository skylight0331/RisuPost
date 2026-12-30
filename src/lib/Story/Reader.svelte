<script lang="ts">
    import { onMount, tick, untrack } from 'svelte'
    import {
        ArrowLeftIcon,
        BookOpenIcon,
        BookmarkIcon,
        BookmarkCheckIcon,
        ChevronLeftIcon,
        ChevronRightIcon,
        ClapperboardIcon,
        ListIcon,
        MessageCircleIcon,
        PencilIcon,
        SearchIcon,
        XIcon
    } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { prefs } from 'src/ts/story/preferences'
    import {
        layoutBook,
        pageFor,
        spreadSlots,
        spreadStart,
        tapAt,
        textMeter,
        type Sheet,
        type Fragment
    } from 'src/ts/story/pagination'
    import { loadLocalFont, lowContrast } from 'src/ts/story/font'
    import StatsShadowView from './StatsShadowView.svelte'
    import type { ReaderArt } from 'src/ts/story/inlayArt'
    import type { StorySpoilerRef } from 'src/ts/story/passages'
    import { inlineIllustrations } from 'src/ts/postTools/illustrations'
    import { anchor, locate, linesForTurns, type Anchor } from 'src/ts/story/passages'
    import { inChat, openMode, storyBack } from 'src/ts/story/navigation'
    import type { ReaderDesk } from 'src/ts/story/desk'
    import StageImage from './StageImage.svelte'
    import BookLooks from './BookLooks.svelte'
    import ArtImage from '../PostTools/ArtImage.svelte'

    let { desk }: { desk: ReaderDesk } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const lines = $derived(desk.lines)
    const pos = $derived(desk.chapterPos)
    const chapter = $derived(desk.chapters[pos])
    const nextChapter = $derived(desk.chapters[pos + 1])
    const episode = (n: number) => ko ? '제 ' + n + '화' : 'Episode ' + n
    const chat = $derived(desk.chat)
    const shelf = $derived(desk.shelf)
    const look = $derived(shelf.data.custom ?? $prefs.reader)
    let width = $state(0),
        height = $state(0)
    let pages = $state.raw<Sheet[]>([])
    let current = $state(0)
    let meter = $state<HTMLElement>(),
        frame = $state<HTMLElement>()
    let tools = $state(true)
    let overlay = $state<'look' | 'toc' | 'more' | 'image' | 'spoiler' | ''>('')
    let query = $state('')
    let listTab = $state<'toc' | 'books'>('toc')
    let image = $state.raw<ReaderArt>()
    let spoiler = $state.raw<StorySpoilerRef>()
    let low = $state(false)
    let pending = $state(true)
    let fontError = $state(false)
    let fontTick = $state(0)
    let index = $state(untrack(() => desk.focus))
    let offset = $state(untrack(() => desk.focusOffset))
    let temporary = $state.raw<Anchor>(untrack(() => desk.returnSpot))
    let cap = $state.raw<{ index: number; offset: number }>()
    let initialized = false
    let notice = $state(untrack(() => desk.missing))
    let pointer: { x: number; y: number; time: number; token: number }
    let skipClick = false
    let turning = false
    const vertical = $derived(!!look.vertical && CSS.supports('writing-mode', 'vertical-rl'))
    const two = $derived(
        !vertical &&
            look.spread !== 'one' &&
            width >= (look.spread === 'two' ? 790 : 1000) &&
            width / 2 - 2 * look.margin >= look.size * 14
    )
    const cellWidth = $derived(
        Math.max(
            120,
            Math.floor(width / (two ? 2 : 1)) - 2 * Math.min(look.margin, Math.floor(width * 0.13)) - (two ? 32 : 0)
        )
    )
    const textWidth = $derived(Math.min(cellWidth, look.width))
    const capacity = $derived(Math.max(55, height - 12))
    const font = $derived(
        look.font === 'serif'
            ? '"KoPub Batang","Noto Serif KR","Batang",serif'
            : look.font === 'sans'
              ? '"Pretendard","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif'
              : look.font === 'custom'
                ? '"RisuPost Local Reader",system-ui,sans-serif'
                : 'system-ui,sans-serif'
    )
    const art = $derived.by(() => {
        const map = new Map<number, ReaderArt[]>()
        if (!look.images || DBState.db.hideAllImages) return map
        for (let start = 0; start < lines.length;) {
            const at = lines[start].at
            let end = start
            while (lines[end + 1]?.at === at) end++
            const seen = new Set<string>()
            const add = (i: number, item?: ReaderArt) => {
                if (!item || seen.has(item.ref)) return
                seen.add(item.ref)
                map.set(i, [...(map.get(i) ?? []), item])
            }
            for (const item of inlineIllustrations(chat, chat.message[at])) {
                const slot = item.paragraph
                    ? lines.slice(start, end + 1).findIndex(p => p.sourceParagraph === item.paragraph)
                    : -1
                add(slot < 0 ? end : start + slot, item)
            }
            for (let i = start; i <= end; i++) {
                for (const ref of lines[i].images ?? []) add(i, desk.inlays.get(ref.id))
            }
            start = end + 1
        }
        return map
    })
    const part = $derived(lines[index] ?? lines[0])
    // ParagraphTools addresses the original, not the rendered paragraph ordinal.
    const sourceSpot = $derived(part.sourceParagraph == null ? undefined
        : { ...anchor(part, offset), paragraph: part.sourceParagraph })
    const slots = $derived(spreadSlots(current, pages.length, two))
    const shown = $derived(pages.slice(current, current + slots.length))
    let ending = $state(false)
    const isBusy = $derived(pending)
    const nextPage = $derived(current + shown.length)
    const bookmarked = $derived(shelf.mark.bookmarks?.some((b) => locate(lines, b.spot) === index))
    const toc = $derived.by(() => {
        if (overlay !== 'toc') return []
        const entries: { pos: number; label: string; spot?: Anchor }[] = []
        const value = query.trim().toLocaleLowerCase()
        const bookmarks = new Map<string, number>()
        for (const [j, ch] of desk.chapters.entries()) {
            const turns = look.hideUserTurns ? ch.charTurns : ch.turns
            if (listTab === 'books') {
                for (const at of turns) bookmarks.set(chat.message[at].chatId, j)
            } else if (!value) {
                entries.push({ pos: j, label: ch.lastAt <= desk.end ? ch.leadSpeaker : t('읽지 않은 곳', 'Unread') })
            } else {
                // Search only on demand. Never evaluate CBS for search or expose unread text.
                const read = turns.filter(at => at <= desk.end)
                for (const p of linesForTurns(chat, { user: '', char: '' }, read)) {
                    if (/@(?:Hidden|히든|숨겨진)|<(?:stats|status|lb-)|\[LBDATA START\]/i.test(chat.message[p.at].data)) continue
                    const hit = p.text.toLocaleLowerCase().indexOf(value)
                    if (hit >= 0) entries.push({ pos: j, spot: anchor(p, hit), label: p.text.slice(Math.max(0, hit - 20), hit + 54) })
                }
            }
        }
        if (listTab === 'books') {
            for (const b of shelf.mark.bookmarks ?? []) {
                const j = bookmarks.get(b.spot.id)
                if (j == null) continue
                const read = desk.chapters[j].lastAt <= desk.end
                entries.push({ pos: j, spot: b.spot, label: read ? b.name || t('책갈피', 'Bookmark') : t('읽지 않은 곳', 'Unread') })
            }
        }
        return entries
    })
    function jump(j: number, spot?: Anchor) {
        if (pos === j) moveTo(spot ?? anchor(lines[0]), true)
        else desk.openChapter(j, { spot, returnSpot: temporary ?? anchor(part, offset) })
    }
    function setOverlay(panel: typeof overlay) {
        if (panel === 'look' && overlay !== 'look') {
            const tail = shown.at(-1)?.at(-1)
            if (tail) cap = { index: tail.index, offset: tail.end }
        }
        if (overlay === 'look' && panel !== 'look') cap = undefined
        overlay = panel
        tools = true
    }
    function closeTop() {
        if (overlay) setOverlay('')
        else storyBack()
    }
    function moveTo(spot: Anchor, remember = false) {
        const i = locate(lines, spot)
        if (i < 0) {
            const j = desk.chapters.findIndex(ch => ch.turns.some(at => chat.message[at].chatId === spot.id))
            if (j >= 0 && j !== pos) {
                desk.openChapter(j, { spot })
                return
            }
            notice = true
            return
        }
        if (remember && !temporary) temporary = anchor(part, offset)
        ending = false
        index = i
        offset = spot.offset
        current = spreadStart(pageFor(pages, i, offset), two)
        setOverlay('')
        if (!remember) shelf.note(part, offset, false)
    }
    function markPages() {
        shelf.read(
            shown.flat().flatMap((f) => {
                const p = lines[f.index]
                if (!p || f.picture || f.spoiler || f.timeSkip) return []
                let next = f.index + 1
                while (lines[next]?.at === p.at && !lines[next].text) next++
                return [{ p, start: f.start, end: f.end, last: lines[next]?.at !== p.at }]
            })
        )
    }
    function turn(direction: number) {
        if (!pages.length || isBusy || turning || overlay) return
        if (direction < 0 && !ending && !current && pos > 0) {
            desk.openChapter(pos - 1, { fromEnd: true })
            return
        }
        if (ending) {
            if (direction < 0) ending = false
            else if (nextChapter) desk.openChapter(pos + 1)
            return
        }
        const page = direction < 0 ? spreadStart(current - 1, two) : nextPage
        if (direction > 0) markPages()
        if (page >= pages.length) {
            if (slots.end && nextChapter) {
                desk.openChapter(pos + 1)
                return
            }
            ending = !slots.end
            tools = true
            return
        }
        if (page === current) return
        turning = true
        requestAnimationFrame(() => (turning = false))
        current = page
        const first = pages[page].find((x) => !x.picture) ?? pages[page][0]
        index = first.index
        offset = first.start
        shelf.note(lines[index], offset, false)
        if (!look.reduced && !matchMedia('(prefers-reduced-motion:reduce)').matches)
            frame?.animate?.(
                [
                    { opacity: 0.5, transform: 'translateX(' + direction * 7 + 'px)' },
                    { opacity: 1, transform: 'translateX(0)' }
                ],
                { duration: 140 }
            )
    }
    function openFragment(f: Fragment) {
        index = f.index
        offset = f.start
        if (f.spoiler) {
            spoiler = lines[index].spoilers[f.spoilerIndex]
            setOverlay('spoiler')
        } else if (f.picture) {
            image = art.get(index)?.[f.pictureIndex ?? 0]
            setOverlay('image')
        } else setOverlay('more')
    }
    function action(e: MouseEvent) {
        if (skipClick) {
            skipClick = false
            return
        }
        if (window.getSelection()?.toString() || overlay || e.defaultPrevented) return
        const target = e.target as HTMLElement
        if (target.closest('button,a,input,select,.time-skip,.status')) return
        const rect = frame.getBoundingClientRect()
        const what = tapAt(look, (e.clientX - rect.left) / rect.width)
        if (!what) return
        if (what === 'tools') tools = !tools
        else turn(what === 'next' ? 1 : -1)
    }
    function start(e: PointerEvent) {
        skipClick = false
        if ((e.target as Element).closest('.status,.time-skip') || !e.isPrimary || e.button !== 0) {
            pointer = undefined
            return
        }
        pointer = { x: e.clientX, y: e.clientY, time: Date.now(), token: e.pointerId }
    }
    function release(e: PointerEvent) {
        const initial = pointer
        pointer = undefined
        if (!initial || initial.token !== e.pointerId || look.hand === 'buttons') return
        const dx = e.clientX - initial.x,
            dy = e.clientY - initial.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return
        skipClick = true
        if (
            look.swipe &&
            Math.abs(dx) >= 50 &&
            Math.abs(dx) > Math.abs(dy) * 1.65 &&
            Date.now() - initial.time < 950 &&
            !getSelection()?.toString()
        )
            turn(dx < 0 ? 1 : -1)
    }
    function keys(e: KeyboardEvent) {
        if (
            e.isComposing ||
            e.ctrlKey ||
            e.metaKey ||
            e.altKey ||
            overlay ||
            (e.target as Element)?.closest('input,textarea,select,[contenteditable=true]')
        )
            return
        if (e.key === ' ' && (e.target as Element)?.closest('button')) return
        if (['ArrowRight', 'PageDown', ' ', 'ArrowLeft', 'PageUp'].includes(e.key)) {
            e.stopImmediatePropagation()
            e.preventDefault()
            if (!e.repeat) turn(e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 1)
        }
    }
    onMount(() => {
        const back = (e: Event) => {
            if (overlay) {
                e.preventDefault()
                setOverlay('')
            }
        }
        const font = () => {
            fontTick++
            fontError = false
        }
        window.addEventListener('risupost:story-back', back)
        window.addEventListener('risupost:font', font)
        window.addEventListener('keydown', keys, true)
        return () => {
            window.removeEventListener('risupost:story-back', back)
            window.removeEventListener('risupost:font', font)
            window.removeEventListener('keydown', keys, true)
            shelf.flush()
        }
    })
    $effect(() => {
        const box = meter,
            w = textWidth,
            h = capacity,
            verticalText = vertical,
            style = look,
            all = lines,
            pictures = art,
            spread = two
        void fontTick
        if (!box || !width || height < 1 || !all.length) return
        const ctl = new AbortController()
        const go = async () => {
            pending = true
            if (style.font === 'custom')
                try {
                    await loadLocalFont()
                    fontError = false
                } catch {
                    fontError = true
                }
            await tick()
            await document.fonts.ready
            if (ctl.signal.aborted) return
            const css = getComputedStyle(box)
            low = lowContrast(css.color, getComputedStyle(frame.parentElement).backgroundColor)
            const measure = textMeter(box, verticalText, style.indent)
            const book = await layoutBook(
                all,
                style,
                {
                    capacity: (verticalText ? w : h) - 4,
                    line: style.size * style.leading,
                    label: 29,
                    gap: style.gap * style.size,
                    extent: measure,
                    picture: () => 0,
                    pictures: (i) => (pictures.get(i) ?? []).map(pic => Math.floor(Math.min(
                        (verticalText ? w : h) * 0.54,
                        (verticalText ? h * pic.width / pic.height : w * pic.height / pic.width)
                            * (style.imageSize === 'small' ? 0.5 : 1)
                    ))),
                    spoilers: (i) => all[i].spoilers?.map(() => 44) ?? [],
                    timeSkips: (i) => all[i].timeSkips?.map(() => Math.min(420, (verticalText ? w : h) * 0.8)) ?? []
                },
                ctl.signal
            )
            if (ctl.signal.aborted) return
            const old = untrack(() => index)
            ending = false
            pages = book
            if (!all[old]) index = Math.max(0, all.length - 1)
            current = spreadStart(!initialized && desk.fromEnd ? book.length - 1 : pageFor(book, index, offset), spread)
            pending = false
            if (!initialized) {
                initialized = true
                shelf.note(all[index], offset, false)
            }
        }
        const id = requestAnimationFrame(
            () =>
                void go().catch(() => {
                    if (!ctl.signal.aborted) {
                        pending = false
                        notice = true
                    }
                })
        )
        return () => {
            cancelAnimationFrame(id)
            ctl.abort()
        }
    })
</script>

<div
    class="reader"
    data-paper={look.paper}
    class:reduced={look.reduced}
    class:vertical
    class:dimmed={!tools}
    style:--type={font}
    style:--size={look.size + 'px'}
    style:--leading={look.leading}
    style:--spacing={look.spacing + 'em'}
    style:--indent={Number(look.indent) + 'em'}
    style:--weight={look.bold ? '650' : '400'}
    style:--align={look.align}
    style:--gap={look.gap * look.size + 'px'}
    style:--custom-text={look.textColor}
    style:--custom-tone={look.accent}
>
    <div class="book-core">
        <header>
            <button onclick={closeTop} aria-label={t('돌아가기', 'Back')}
                ><ChevronLeftIcon size={19} /><span
                    >{desk.page.back ? t('돌아가기', 'Back') : t('채팅으로', 'Chat')}</span
                ></button
            >
            <h2>{episode(chapter.number)} · {desk.chat.name || desk.char.name}</h2>
            <div>
                <button
                    class="hidden-tight"
                    onclick={() => shelf.toggleBookmark(part, offset)}
                    title={t('책갈피', 'Bookmark')}
                    aria-label={t('책갈피', 'Bookmark')}
                    aria-pressed={!!bookmarked}
                    >{#if bookmarked}<BookmarkCheckIcon size={18} />{:else}<BookmarkIcon size={18} />{/if}</button
                >
                <button
                    class="look"
                    onclick={() => setOverlay(overlay === 'look' ? '' : 'look')}
                    aria-label={t('읽기 모양', 'Appearance')}>{t('가가', 'Aa')}</button
                >
                <button
                    onclick={() => setOverlay(overlay === 'toc' ? '' : 'toc')}
                    aria-label={t('목차와 책갈피', 'Contents and bookmarks')}><ListIcon size={20} /></button
                >
            </div>
        </header>
        {#if notice}<div class="strip" role="status">
                {t(
                    '저장한 원문이 바뀌었어요. 읽을 위치를 확인하세요.',
                    'Saved text has changed. Check your place.'
                )}<button onclick={() => (notice = false)}><XIcon size={15} /></button>
            </div>{/if}
        {#if look.vertical && !vertical}<p class="strip" role="status">
                {t('지금 환경에서는 가로쓰기로 표시해요.', 'This device uses horizontal text.')}
            </p>{/if}
        {#if low || (look.font === 'custom' && fontError)}
            <div class="strip" role="status">
                {low
                    ? t(
                          '글과 배경의 구분이 어려워요. 기본 대비를 권장해요.',
                          'Low contrast. Try restoring the default colors.'
                      )
                    : t('기기 글꼴로 대체 중', 'Using fallback font')}
            </div>
        {/if}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <article
            class="surface"
            class:spread={two}
            bind:this={frame}
            bind:clientWidth={width}
            bind:clientHeight={height}
            style:--col={textWidth + 'px'}
            style:--height={capacity + 'px'}
            aria-busy={isBusy}
            onpointerdown={start}
            onpointerup={release}
            onpointercancel={() => (pointer = undefined)}
            onclick={action}
        >
            <div aria-hidden="true" class="meter prose-line" bind:this={meter}></div>
            {#if isBusy && !pages.length}
                {#each two ? [0, 1] : [0] as _}
                    <div class="page skeleton" aria-hidden="true"></div>
                {/each}
                <span class="sr-only" role="status">{t('쪽을 나누고 있어요…', 'Laying out pages…')}</span>
            {:else if !pages.length}
                <span role="alert">{t('쪽을 나누지 못했어요.', 'Could not lay out pages.')}</span>
            {:else}
            {#if two && (slots.cover || ending)}
                <div class="page frontispiece">
                    {#if !ending && desk.char.image && look.images && !DBState.db.hideAllImages}
                        <div class="portrait">
                            <StageImage image={{ asset: desk.char.image }} name={desk.char.name} {ko} />
                        </div>
                    {/if}
                    <strong>{desk.char.name}</strong>
                    <small>{desk.chat.name}</small>
                    <strong>{episode(chapter.number)}</strong>
                </div>
            {/if}
            {#each ending ? [] : shown as sheet, n}
                <div class="page" aria-label={t('쪽 ', 'Page ') + (current + n + 1)}>
                    {#each sheet as f}
                        {@const p = lines[f.index]}
                        {#if p && (!cap || f.index < cap.index || (f.index === cap.index && f.start < cap.offset))}
                            {#if f.spoiler}
                                <button class="spoiler-chip" onclick={() => openFragment(f)}>
                                    {t('스포일러', 'Spoiler')} · {p.spoilers[f.spoilerIndex].title}
                                </button>
                            {:else if f.timeSkip}
                                {@const card = p.timeSkips[f.timeSkipIndex]}
                                <section class="time-skip" style:block-size={f.timeSkip + 'px'}>
                                    <small>{card.eyebrow} {card.badge ?? ''}</small>
                                    {#if card.title}<h3>{card.title}</h3>{/if}
                                    {#each card.sections as section}
                                        {#if section.heading}<h4>{section.heading}</h4>{/if}
                                        {#each section.items as item}<p>{item}</p>{/each}
                                    {/each}
                                </section>
                            {:else if f.picture && art.get(f.index)?.[f.pictureIndex]}
                                {@const pic = art.get(f.index)[f.pictureIndex]}
                                <button
                                    class="picture"
                                    style:inline-size={Math.min(vertical ? capacity : textWidth, f.picture * (vertical ? pic.height / pic.width : pic.width / pic.height)) + 'px'}
                                    style:block-size={f.picture + 'px'}
                                    onclick={() => openFragment(f)}
                                    aria-label={t('삽화 크게 보기', 'Expand illustration')}
                                >
                                    <ArtImage item={pic} {ko} />
                                </button>
                            {:else if !f.picture}
                                <section
                                    data-passage={f.index}
                                    class:located={f.index === index && (!!temporary || !!desk.page.at)}
                                >
                                    {#if f.speaker}<div class="speaker">{p.speaker}</div>{:else}<span class="sr-only"
                                            >{p.speaker}</span
                                        >{/if}
                                    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                                    <p
                                        class="prose-line"
                                        class:indent={look.indent && f.start === 0}
                                        oncontextmenu={(e) => {
                                            if (!getSelection()?.toString()) {
                                                e.preventDefault()
                                                openFragment(f)
                                            }
                                        }}
                                    >
                                        {p.text.slice(
                                            f.start,
                                            cap?.index === f.index ? Math.min(f.end, cap.offset) : f.end
                                        )}
                                    </p>
                                </section>
                            {/if}
                        {/if}
                    {/each}
                </div>
            {/each}
            {#if ending || slots.end}
                <div class="page last">
                    <strong>{t('(마지막 페이지)', '(Last page)')}</strong>
                    {#if desk.statsHtml && (look.showStatsOnEnd ?? true)}
                        <section class="status" aria-label={t('현재 상태', 'Status')}>
                            <StatsShadowView html={desk.statsHtml} />
                        </section>
                    {/if}
                    {#if nextChapter}
                        <button class="st-primary" onclick={() => turn(1)}>
                            {t('다음 화', 'Next')} · {episode(nextChapter.number)} <ChevronRightIcon size={16} />
                        </button>
                    {/if}
                    <button onclick={() => jump(0)}>
                        <BookOpenIcon size={16} />{t('처음부터 다시 읽기', 'Read again')}
                    </button>
                    <button onclick={() => shelf.confirm(lines.at(-1).at)}>
                        {t('이 화까지 읽음', 'Mark through this chapter')}
                    </button>
                    <button class="st-primary" onclick={() => { if (!ending) markPages(); void inChat('focus') }}>
                        <MessageCircleIcon size={16} />{t('채팅에서 답하기', 'Reply in chat')}
                    </button>
                </div>
            {/if}
            {/if}
        </article>
        {#if temporary}
            <button
                class="return"
                onclick={() => {
                    moveTo(temporary)
                    temporary = undefined
                }}><ArrowLeftIcon size={15} />{t('읽던 문장으로', 'Return to your place')}</button
            >
        {/if}
        <footer>
            <button aria-label={t('이전 쪽', 'Previous page')} disabled={(!current && !ending && !pos) || isBusy} onclick={() => turn(-1)}
                ><ChevronLeftIcon size={18} />{t('이전', 'Previous')}</button
            >
            <button
                onclick={() => setOverlay('more')}
                aria-label={t('현재 문장 메뉴', 'Passage options')}
                aria-live="polite"
            >
                {#if look.progress}{current + 1}{shown.length > 1 ? '–' + (current + 2) : ''} / {pages.length}{:else}•••{/if}
            </button>
            {#if (ending || slots.end) && nextChapter}
                <button onclick={() => turn(1)}>{t('다음 화', 'Next episode')}<ChevronRightIcon size={16} /></button>
            {:else if ending || slots.end}
                <button onclick={() => { if (!ending) markPages(); void inChat('focus') }}>
                    <MessageCircleIcon size={16} />{t('채팅으로', 'Chat')}
                </button>
            {:else}
            <button disabled={isBusy} onclick={() => turn(1)}
                >{#if nextPage >= pages.length}<MessageCircleIcon size={16} />{t('마침', 'Finish')}{:else}{t(
                        '다음',
                        'Next'
                    )}<ChevronRightIcon size={18} />{/if}</button
            >
            {/if}
        </footer>
    </div>
    {#if overlay}
        <button class="veil" aria-label={t('닫기', 'Close')} onclick={() => setOverlay('')}></button>
        <aside class:big={overlay === 'image'} class:spoiler={overlay === 'spoiler'}>
            <header>
                <h3>
                    {overlay === 'spoiler' ? spoiler.title : overlay === 'toc'
                        ? t('목차와 책갈피', 'Contents & bookmarks')
                        : overlay === 'look'
                          ? t('읽기 모양', 'Reading preferences')
                            : overlay === 'image'
                              ? t('삽화', 'Illustration')
                              : t('이 문장에서', 'At this passage')}
                </h3>
                <button class="st-icon" onclick={() => setOverlay('')} aria-label={t('닫기', 'Close')}
                    ><XIcon size={18} /></button
                >
            </header>
            <div class="st-scroll">
                {#if overlay === 'look'}
                    <BookLooks {desk} {look} />
                {:else if overlay === 'toc'}
                    <div class="st-stack">
                        <div class="st-row">
                            <button aria-pressed={listTab === 'toc'} onclick={() => (listTab = 'toc')}
                                >{t('목차', 'Contents')}</button
                            >
                            <button aria-pressed={listTab === 'books'} onclick={() => (listTab = 'books')}
                                >{t('책갈피', 'Marks')}</button
                            >
                            <button class="st-push" onclick={() => shelf.toggleBookmark(part, offset)}
                                >{bookmarked ? t('책갈피 해제', 'Unmark') : t('여기 표시', 'Bookmark')}</button
                            >
                        </div>
                        {#if listTab === 'toc'}<label
                                ><SearchIcon size={16} /><input
                                    class="st-fill"
                                    type="search"
                                    bind:value={query}
                                    placeholder={t('읽은 본문에서 검색', 'Search read text')}
                                /></label
                            >{/if}
                        <div class="st-row">
                            <input
                                class="st-fill"
                                type="range"
                                min="1"
                                max={Math.max(1, pages.length)}
                                value={current + 1}
                                aria-label={t('쪽 이동', 'Go to page')}
                                onchange={(e) => {
                                    const f = pages[+e.currentTarget.value - 1]?.[0]
                                    if (f) moveTo(anchor(lines[f.index], f.start), true)
                                }}
                            />
                            <small>{current + 1} / {pages.length}</small>
                        </div>
                        {#each toc as row}
                            <button
                                class="chapter"
                                class:selected={row.pos === pos}
                                onclick={() => jump(row.pos, row.spot)}
                            >
                                <small>{episode(desk.chapters[row.pos].number)}</small><span>{row.label}</span>
                            </button>
                        {:else}
                            <p class="st-muted">{t('아직 표시할 대목이 없어요.', 'Nothing to show yet.')}</p>
                        {/each}
                    </div>
                {:else if overlay === 'spoiler' && spoiler}
                    <p class="prose-line">{spoiler.text}</p>
                {:else if overlay === 'image' && image}
                    <ArtImage item={image} {ko} />
                {:else}
                    <div class="st-stack">
                            <p class="st-quote">{part.text.slice(offset, offset + 180)}</p>
                            <button onclick={() => shelf.toggleBookmark(part, offset)}
                                ><BookmarkIcon size={16} />{bookmarked
                                    ? t('책갈피 지우기', 'Remove bookmark')
                                    : t('책갈피 추가', 'Add bookmark')}</button
                            >
                            <button onclick={() => inChat('show', { at: part.at, spot: sourceSpot })}
                                >{t('이 문장을 채팅에서 보기', 'Show in chat')}</button
                            >
                            {#if part.role === 'char' && part.sourceParagraph != null}
                                <button onclick={() => inChat('edit', { spot: sourceSpot })}
                                    ><PencilIcon size={16} />{t(
                                        '채팅에서 이 문단 수정',
                                        'Edit paragraph in chat'
                                    )}</button
                                >
                            {/if}
                            <button
                                onclick={() =>
                                    openMode({ mode: 'vn', at: part.at, spot: sourceSpot, paragraph: part.sourceParagraph }, anchor(part, offset))}
                                ><ClapperboardIcon size={16} />{t(
                                    '이 장면부터 비주얼노벨',
                                    'Open in visual novel'
                                )}</button
                            >
                            <button
                                onclick={() => {
                                    shelf.confirm(part.at)
                                    setOverlay('')
                                }}>{t('이 답변 끝까지 읽음', 'Mark this reply read')} · #{part.at + 1}</button
                            >
                        <button class="st-primary" onclick={() => { if (!ending) markPages(); void inChat('focus') }}
                            ><MessageCircleIcon size={16} />{t('채팅에서 답하기', 'Reply in chat')}</button
                        >
                    </div>
                {/if}
            </div>
        </aside>
    {/if}
</div>

<style>
    .reader,
    .reader :global([data-paper='cream']) {
        --paper: #fbf6e9;
        --page-text: #38291e;
        --accent: #835037;
    }
    .reader[data-paper='ink'],
    .reader :global([data-paper='ink']) {
        --paper: #24241f;
        --page-text: #f0e6d3;
        --accent: #f3cc91;
    }
    .reader[data-paper='white'],
    .reader :global([data-paper='white']) {
        --paper: #fff;
        --page-text: #212123;
        --accent: #7d3246;
    }
    .reader[data-paper='black'],
    .reader :global([data-paper='black']) {
        --paper: #000;
        --page-text: #eee;
        --accent: #ffb6ab;
    }
    .reader[data-paper='theme'],
    .reader :global([data-paper='theme']) {
        --paper: var(--risu-theme-bgcolor);
        --page-text: var(--risu-theme-textcolor);
        --accent: var(--risu-theme-primary);
    }
    .reader {
        position: relative;
        overflow: hidden;
        --st-bg: var(--paper);
        --st-ink: var(--page-text);
        --st-muted: color-mix(in srgb, var(--page-text) 73%, var(--paper));
        --st-accent: var(--accent);
        --st-tone: var(--accent);
        --st-raise: color-mix(in srgb, var(--page-text) 7%, var(--paper));
        --st-line: color-mix(in srgb, var(--page-text) 19%, var(--paper));
        --st-tint: color-mix(in srgb, var(--accent) 12%, var(--paper));
        display: flex;
        flex: 1;
        min-height: 0;
        background: var(--paper);
        color: var(--page-text);
    }
    .book-core {
        min-height: 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        flex: 1;
        background: var(--paper);
        padding: max(10px, env(safe-area-inset-top)) clamp(10px, 3vw, 60px) max(8px, env(safe-area-inset-bottom));
    }
    header,
    footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex: none;
        min-height: 54px;
    }
    header {
        border-bottom: 1px solid var(--st-line);
    }
    header div {
        display: flex;
        flex: none;
    }
    header h2 {
        font-size: 16px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        text-align: center;
        min-width: 0;
    }
    header button,
    footer button {
        background: none;
        color: inherit;
        min-height: 42px;
        flex: none;
        padding: 8px;
    }
    header .look {
        font-size: 17px;
        font-family: serif;
        font-weight: bold;
    }
    footer {
        border-top: 1px solid var(--st-line);
        min-height: 49px;
    }
    footer button {
        font-weight: 630;
        font-variant-numeric: tabular-nums;
    }
    .dimmed .book-core > header,
    .dimmed footer {
        visibility: hidden;
    }
    .surface {
        display: flex;
        flex: 1;
        justify-content: center;
        align-items: center;
        min-height: 0;
        min-width: 0;
        position: relative;
        margin-block: clamp(10px, 3dvh, 38px);
        touch-action: pan-y pinch-zoom;
        user-select: text;
        overflow: hidden;
    }
    .surface.spread {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        justify-items: center;
    }
    .surface.spread::after {
        content: '';
        position: absolute;
        inset-block: 0;
        left: 50%;
        width: 1px;
        background: var(--st-line);
    }
    .meter {
        visibility: hidden;
        position: absolute;
        top: 0;
        left: 0;
        pointer-events: none;
        inline-size: var(--col);
        block-size: auto;
        contain: layout style;
    }
    .page {
        width: var(--col);
        height: var(--height);
        overflow: auto;
        scrollbar-width: none;
    }
    .page > * + * {
        margin-block-start: var(--gap);
    }
    .prose-line {
        margin: 0;
        padding: 0;
        font-family: var(--type);
        font-size: var(--size);
        line-height: var(--leading);
        letter-spacing: var(--spacing);
        font-weight: var(--weight);
        color: var(--custom-text, var(--page-text));
        text-align: var(--align);
        word-break: normal;
        overflow-wrap: anywhere;
        white-space: pre-wrap;
        text-wrap: wrap;
    }
    .vertical .page,
    .vertical .meter {
        writing-mode: vertical-rl;
        text-orientation: mixed;
    }
    .vertical .meter {
        inline-size: var(--height);
    }
    .speaker {
        font-size: 13px;
        color: var(--custom-tone, var(--accent));
        line-height: 20px;
        block-size: 29px;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        font-weight: 700;
    }
    .page .indent {
        text-indent: var(--indent);
    }
    .located .prose-line {
        box-shadow: inset 2px 0 0 var(--accent);
    }
    .frontispiece, .last {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: safe center;
        text-align: center;
        gap: 12px;
        writing-mode: horizontal-tb;
    }
    .portrait {
        width: min(220px, 80%);
        aspect-ratio: 3 / 4;
        max-height: 48dvh;
        border-radius: 16px;
        overflow: hidden;
    }
    .skeleton {
        position: relative;
        overflow: hidden;
        background: var(--st-raise);
        mask-image: repeating-linear-gradient(to bottom, #000 0 12px, transparent 12px 30px);
    }
    .skeleton::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(105deg, transparent 20%, var(--st-line) 50%, transparent 80%);
        animation: shimmer 1.2s linear infinite;
    }
    @keyframes shimmer {
        from { transform: translateX(-100%); }
        to { transform: translateX(100%); }
    }
    @keyframes slide {
        from { transform: translateX(100%); }
        to { transform: translateX(0); }
    }
    .reduced aside, .reduced .skeleton::after { animation: none; }
    @media (prefers-reduced-motion: reduce) {
        .reader aside, .reader .skeleton::after { animation: none; }
    }
    .reader .spoiler-chip {
        max-width: 100%;
        height: 44px;
        border-radius: 22px;
        overflow: hidden;
        color: var(--accent);
    }
    .time-skip {
        overflow: auto;
        padding: 1.2em;
        border-block: 1px solid var(--accent);
        font: var(--size)/var(--leading) var(--type);
        background: var(--st-raise);
        overflow-wrap: anywhere;
    }
    .time-skip small { color: var(--accent); letter-spacing: .12em; }
    .time-skip h3, .time-skip h4 { color: var(--accent); margin-block: .6em; font-weight: bold; }
    .time-skip p { margin-block: .3em; }
    .status { width: 100%; overflow: auto; flex: none; max-height: 60%; contain: content; }
    aside.spoiler {
        animation: none;
        inset: 0;
        margin: auto;
        width: min(92vw, 580px);
        height: fit-content;
        max-height: 80dvh;
        border-radius: 14px;
    }
    .reader .picture {
        display: block;
        margin-inline: auto;
        padding: 0;
        border-radius: 12px;
        min-height: 1px;
        border: 0;
        overflow: hidden;
        background: transparent;
    }
    .reader :global(img) { border-radius: 12px; }
    .picture :global(.frame),
    .picture :global(img) {
        height: 100% !important;
        width: 100% !important;
        max-height: none !important;
        object-fit: contain !important;
        background: none;
        border: 0;
    }
    .return {
        margin: 0 auto 6px;
    }
    .reader .veil {
        position: absolute;
        inset: 0;
        background: #0f0a071c;
        z-index: 2;
    }
    aside {
        position: absolute;
        inset: 0 0 0 auto;
        box-shadow: -12px 0 36px #0002;
        animation: slide 180ms ease-out;
        width: clamp(350px, 34vw, 460px);
        background: color-mix(in srgb, var(--paper) 96%, var(--page-text));
        border-inline-start: 1px solid var(--st-line);
        display: flex;
        flex-direction: column;
        min-height: 0;
        z-index: 3;
        padding: max(8px, env(safe-area-inset-top)) 0 env(safe-area-inset-bottom);
        color: var(--page-text);
    }
    aside header {
        padding-inline: var(--st-pad);
    }
    .reader aside .st-primary {
        color: var(--paper);
        background: var(--accent);
    }
    .chapter {
        display: flex;
        justify-content: flex-start;
        text-align: start;
        gap: 12px;
        background: transparent;
        border-bottom: 1px solid var(--st-line);
        border-radius: 0;
        min-height: 46px;
    }
    .chapter small {
        min-width: 44px;
    }
    .chapter.selected {
        color: var(--accent);
        background: var(--st-tint);
    }
    .strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        background: var(--st-tint);
        padding: 6px 12px;
        font-size: 13px;
    }
    aside.big {
        animation: none;
        position: absolute;
        inset: 0;
        margin: auto;
        width: min(94vw, 900px);
        height: 94dvh;
    }
    @media (max-width: 865px) {
        .book-core > header button span {
            display: none;
        }
        .reader .veil {
            display: block;
        }
        aside {
            animation: none;
            inset: auto 0 0;
            width: 100%;
            max-height: min(77dvh, 710px);
            border-radius: 20px 20px 0 0;
            border: 1px solid var(--st-line);
            padding-top: 4px;
            box-shadow: 0 -10px 36px #0002;
        }
        .book-core {
            padding-inline: 8px;
        }
        header h2 {
            font-size: 14px;
        }
    }
    @media (max-width: 470px) {
        .hidden-tight {
            display: none;
        }
        .book-core > header {
            min-height: 46px;
        }
        .book-core > header button {
            min-width: 36px;
            padding: 6px;
        }
    }
    @media (max-height: 470px) {
        .surface {
            margin-block: 2px;
        }
        header,
        footer {
            min-height: 36px;
        }
        .book-core {
            padding-block: 0;
        }
        aside {
            max-height: 100dvh;
        }
    }
</style>
