<script lang="ts">
    import { onDestroy } from 'svelte'
    import {
        ArrowRightIcon,
        BookOpenIcon,
        ClapperboardIcon,
        LibraryBigIcon,
        SparklesIcon,
        QuoteIcon,
        Settings2Icon,
        MessageSquareIcon
    } from '@lucide/svelte'
    import { roomKey } from 'src/ts/story/library.svelte'
    import { prefs } from 'src/ts/story/preferences'
    import { inChat, openMode } from 'src/ts/story/navigation'
    import { anchor, locate, sameSource, type Passage } from 'src/ts/story/passages'
    import { turnsOf } from 'src/ts/story/evidence'
    import type { Desk } from 'src/ts/story/desk'
    import { visibleFacts } from 'src/ts/story/wiki'
    import { wikiFor } from 'src/ts/story/wikiService'
    import { assist, jobError, submodel } from 'src/ts/story/assist'
    import { briefFor } from 'src/ts/story/briefStore'
    import {
        availableRecap,
        briefEnd,
        briefKey,
        readWindow,
        recapPlan,
        recapPreviews,
        recapSingleRequest,
        finalExcerpt,
        reviewRecap,
        summarizeRecapOnce,
        type ReviewedStage
    } from 'src/ts/story/briefing'
    import ReadMarker from './ReadMarker.svelte'
    import SendPreview from './SendPreview.svelte'

    let { desk }: { desk: Desk } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const shelf = $derived(desk.shelf)
    const mark = $derived(shelf.mark)
    const room = $derived(roomKey(desk.char.chaId, desk.chat.id))
    const book = $derived(briefFor(room))
    const wiki = $derived(wikiFor(room))
    const cursor = $derived(mark.cursor ? desk.lines[locate(desk.lines, mark.cursor)] : undefined)
    const full = $derived(readWindow(desk.lines, mark, desk.end, true))
    let expanded = $state(false)
    let setup = $state(false)
    let preview = $state(false)
    let thorough = $state(false)
    let local = $state(false)
    let controller = $state<AbortController>()
    let error = $state('')
    let selected = $state<number>()
    let phase = $state('')
    const count = $derived(selected ?? book.data.count ?? 30)
    const lines = $derived(expanded ? full : readWindow(desk.lines, mark, desk.end))
    const last = $derived(lines.at(-1))
    const end = $derived(last?.at ?? -1)
    const earlier = $derived(full.length > lines.length || (full.at(-1)?.text.length ?? 0) > (last?.text.length ?? 0))
    const completed = $derived(expanded ? desk.end : briefEnd(desk.lines, mark, desk.end))
    const partial = $derived(end > completed)
    const next = $derived(desk.lines.find((p) => p.at > end))
    const spot = $derived(
        cursor
            ? anchor(cursor, mark.cursor.offset)
            : next
              ? anchor(next)
              : last
                ? anchor(last, last.text.length)
                : undefined
    )
    const level = $derived(shelf.data.briefSize ?? 1)
    const order = $derived(shelf.data.briefOpen)
    const max = $derived([1, 3, 5][level])
    const sources = $derived(
        turnsOf(lines)
            .slice(-Math.min(3, max + 1))
            .map((i) => lines.findLast((p) => p.at === i))
            .reverse()
    )
    const plan = $derived(recapPlan(lines, count))
    const parts = $derived(plan.parts)
    const key = $derived(briefKey(parts))
    const model = $derived(submodel(desk.chat))
    let pending = $state.raw<{ key: string; stages: ReviewedStage[] }>()
    const resumeKey = $derived(JSON.stringify([room, key, model.key, ko]))
    const completedSteps = $derived(pending?.key === resumeKey ? pending.stages : [])
    const requests = $derived(
        preview
            ? thorough
                ? recapPreviews(plan.groups, ko).slice(controller ? 0 : completedSteps.length)
                : parts.length
                  ? [recapSingleRequest(parts, ko)]
                  : []
            : []
    )
    const cached = $derived(availableRecap(book.data, parts))
    const facts = $derived(
        visibleFacts(wiki.data, lines, completed).filter((r) => !r.fact.manual && r.fact.status !== 'guess')
    )
    const records = $derived(
        cached.length && !local
            ? cached
            : facts
                  .map(({ fact: f, p }) => ({
                      kind: ['question', 'plan'].includes(f.status)
                          ? 'open'
                          : f.status === 'report'
                            ? 'statement'
                            : f.status === 'conflict'
                              ? 'conflict'
                              : 'event',
                      summary: f.summary,
                      p,
                      source: f.source
                  }))
                  .reverse()
    )
    const events = $derived(records.filter((r) => r.kind !== 'open').slice(-max))
    const open = $derived(records.filter((r) => r.kind === 'open').slice(-2))
    const people = $derived(
        Array.from(
            new Set(facts.flatMap(({ fact: f }) => [f.from, f.to, f.kind === 'person' ? f.title : '']).filter(Boolean))
        ).slice(0, 3)
    )
    const days = $derived(shelf.data.briefDays ?? $prefs.briefDays)
    async function summarize() {
        if (controller || !parts.length) return
        const active = new AbortController(),
            saved = book.data
        const { char, chat } = desk,
            rows = parts,
            groups = plan.groups,
            modelKey = model.key,
            language = ko,
            stamp = key,
            resumeStamp = resumeKey,
            stages = completedSteps
        controller = active
        error = ''
        const safe = () =>
            !active.signal.aborted &&
            book.data === saved &&
            stamp === key &&
            language === ko &&
            rows.every(({ line }) => sameSource(line, chat.message[line.at]))
        try {
            const result = thorough
                ? await reviewRecap(
                      groups,
                      ko,
                      async (request, pass, i) => {
                          phase =
                              i +
                              1 +
                              ' / ' +
                              groups.length +
                              ' · ' +
                              (pass === 'draft'
                                  ? t('초안 쓰는 중', 'Drafting')
                                  : pass === 'audit'
                                    ? t('원문과 대조하는 중', 'Checking evidence')
                                    : t('피드백 반영 중', 'Revising'))
                          return assist({
                              activity: pass === 'draft' ? 'recap' : pass === 'audit' ? 'critique' : 'rewrite',
                              char,
                              chat,
                              model: modelKey,
                              request,
                              signal: active.signal,
                              safe
                          })
                      },
                      {
                          stages,
                          save: (steps) => {
                              if (safe()) pending = { key: resumeStamp, stages: steps }
                          }
                      }
                  )
                : await summarizeRecapOnce(rows, language, async (request) => {
                      phase = t('지난 이야기 요약하는 중 · 1회', 'Summarizing story · 1 call')
                      return assist({
                          activity: 'recap',
                          char,
                          chat,
                          model: modelKey,
                          request,
                          signal: active.signal,
                          safe,
                          noLengthLimit: true
                      })
                  })
            await book.save({ ...saved, key: stamp, ...result, count }, safe)
            pending = undefined
            local = false
            preview = false
        } catch (e) {
            error = jobError(e, ko)
        } finally {
            phase = ''
            controller = undefined
        }
    }
    async function clear() {
        try {
            pending = undefined
            await book.save({ ...book.data, key: '', items: [] })
        } catch (e) {
            error = jobError(e, ko)
        }
    }
    onDestroy(() => controller?.abort())
</script>

{#snippet source(p: Passage)}
    <button class="evidence" onclick={() => inChat('show', { spot: anchor(p) })}
        >#{p.at + 1} · ¶{p.paragraph}<ArrowRightIcon size={12} /></button
    >
{/snippet}
{#snippet openItems()}
    {#if open.length && level > 0}
        <section class="st-note st-stack">
            <h3>{t('약속과 남은 질문', 'Plans & open questions')}</h3>
            {#each open as r}<p>{r.summary} {@render source(r.p)}</p>{/each}
        </section>
    {/if}
{/snippet}
<div class="st-scroll">
    <div class="st-stack catchup">
        <div class="st-row">
            <ReadMarker {desk} through={last} allowPartial />
            <button
                class="st-icon st-push"
                aria-label={t('분량과 알림', 'Length and reminders')}
                aria-pressed={setup}
                onclick={() => (setup = !setup)}><Settings2Icon size={18} /></button
            >
        </div>
        {#if setup}
            <div class="st-card st-stack">
                <label
                    >{t('이 채팅에서 복귀 제안', 'Offer a recap in this chat')}
                    <select value={days} onchange={(e) => shelf.change({ briefDays: +e.currentTarget.value })}>
                        {#each [0, 1, 3, 7, 14, 30] as n}<option value={n}
                                >{n ? n + t('일 뒤', ' days later') : t('끄기', 'Off')}</option
                            >{/each}
                    </select>
                </label>
                <label
                    ><input
                        type="checkbox"
                        checked={order}
                        onchange={(e) => shelf.change({ briefOpen: e.currentTarget.checked })}
                    />{t('남은 일 먼저', 'Open questions first')}</label
                >
                {#if book.data.items.length}<button disabled={!!controller} onclick={clear}
                        >{t('이 기기의 모델 요약 삭제', 'Delete cached summary')}</button
                    >{/if}
            </div>
        {/if}
        {#if desk.missing}<p class="st-warning">
                {t(
                    '읽던 문단이 바뀌었어요. 기준을 확인해 주세요.',
                    'The paragraph you left changed. Check your place.'
                )}
            </p>{/if}
        {#if expanded || earlier}
            <button onclick={() => (expanded = !expanded)} aria-pressed={expanded}
                >{expanded
                    ? t('멈춘 곳까지만', 'Only up to where I stopped')
                    : t('예전에 읽은 끝까지', 'Include previously read text')} · #{(full.at(-1)?.at ?? -1) + 1}</button
            >
        {/if}
        {#if last}
            <div class="st-row">
                <h2>#{end + 1}{partial ? ' · ¶' + last.paragraph : ''} {t('까지의 이야기', 'so far')}</h2>
                <div class="st-row st-push sizes">
                    {#each [t('짧게', 'Short'), t('기본', 'Regular'), t('자세히', 'Full')] as name, i}<button
                            aria-pressed={level === i}
                            onclick={() => shelf.change({ briefSize: i })}>{name}</button
                        >{/each}
                </div>
            </div>
            {#if partial}<small
                    >{t(
                        '읽었던 부분까지만 포함했어요. 같은 답변의 뒷내용도 숨겼어요.',
                        'Showing only the part you read, even within this reply.'
                    )}</small
                >{/if}
            {#if order}{@render openItems()}{/if}
            {#if events.length}
                <div class="st-stack events">
                    <div class="st-row">
                        <span class="st-tag"
                            >{cached.length && !local
                                ? t('원문 대조 완료', 'Checked against source')
                                : t('위키에서', 'From your wiki')}</span
                        >
                        {#if !local && cached.length && book.data.corrections}
                            <small>{t('검토 의견', 'Review notes')} {book.data.corrections}{t('건', '')}</small>
                        {/if}
                        {#if cached.length}<button onclick={() => (local = !local)}
                                >{local
                                    ? t('저장한 요약', 'Show summary')
                                    : t('기기 자료로 보기', 'Use local sources')}</button
                            >{/if}
                    </div>
                    {#each events as r}
                        <div>
                            <p>
                                {#if r.kind !== 'event'}<small
                                        >{r.kind === 'conflict'
                                            ? t('엇갈림', 'Disputed')
                                            : t('발언 · 기록', 'Statement')}　</small
                                    >{/if}{r.summary}
                                {@render source(r.p)}
                            </p>
                            <details>
                                <summary>{t('근거', 'Evidence')}</summary>
                                <p class="st-quote">{r.source.quote}</p>
                            </details>
                        </div>
                    {/each}
                </div>
            {/if}
            <section class="st-stack excerpts">
                <h3 class="st-row">
                    <QuoteIcon size={18} />{events.length
                        ? t('마지막 장면', 'Last scene')
                        : t('최근 원문', 'In their words')}
                </h3>
                {#each sources.slice(0, events.length ? 1 : 3).reverse() as p}
                    <div>
                        <div class="st-row"><strong>{p.speaker}</strong>{@render source(p)}</div>
                        <p>{finalExcerpt(p.text)}</p>
                    </div>
                {/each}
            </section>
            {#if !order}{@render openItems()}{/if}
            {#if level === 2 && people.length}
                <div class="st-row">
                    <strong>{t('함께 나온 인물', 'People')}</strong>
                    {#each people as name}<button onclick={() => openMode({ mode: 'wiki', selection: name })}
                            >{name}</button
                        >{/each}
                </div>
            {/if}
            <div class="st-row">
                <button onclick={() => openMode({ mode: 'wiki' })}
                    ><LibraryBigIcon size={15} />{t('세계관 위키', 'World wiki')}</button
                >
                <button class="st-push" aria-pressed={preview} onclick={() => (preview = !preview)}
                    ><SparklesIcon size={15} />{t('지난 이야기 요약하기', 'Recap with review')}</button
                >
            </div>
            {#if preview}
                <section class="st-card st-stack">
                    <label
                        >{t('최근 본문 최대', 'Up to')}<select
                            disabled={!!controller}
                            value={count}
                            onchange={(e) => (selected = +e.currentTarget.value)}
                            >{#each [1, 3, 8, 15, 30, 60, 0] as n}<option value={n}
                                    >{n || t('읽은 범위 전체', 'All read text')}</option
                                >{/each}</select
                        ></label
                    >
                    {#if parts.length}
                        <small
                            >#{parts[0].line.at + 1} – {end + 1} · {turnsOf(parts.map((e) => e.line)).length}{t(
                                '개 본문 · 읽은 범위',
                                ' messages within your reading boundary'
                            )}</small
                        >
                        <p>
                            {thorough
                                ? t(
                                      '초안 → 원문 대조 → 수정본. 긴 글은 묶음별로 검토해요. 다음 요청엔 앞 단계의 결과가 함께 들어가요.',
                                      'Draft → check evidence → revise. Each batch passes its verified recap to the next. Previews omit intermediate results.'
                                  )
                                : t(
                                      '선택한 읽은 범위 전체를 단 1회 호출로 한 번에 요약하고, 각 항목의 원문 근거를 확인해요.',
                                      'Summarizes the entire selected read range in a single call and verifies every quote against the source.'
                                  )}
                        </p>
                        <label
                            ><input
                                type="checkbox"
                                disabled={!!controller}
                                bind:checked={thorough}
                            />{t(
                                '구간 분할 정밀 검토 (초안 · 원문 대조 · 수정)',
                                'Multi-step review by batch (draft · audit · revise)'
                            )}</label
                        >
                        {#if thorough && completedSteps.length && !controller}
                            <div class="st-note st-row">
                                <small
                                    >{completedSteps.length} / {plan.groups.length * 3}
                                    {t(
                                        '단계까지 확인했어요. 이 창을 닫으면 중간 결과는 사라져요.',
                                        'steps checked. Progress lasts until you close this view.'
                                    )}</small
                                >
                                <button onclick={() => (pending = undefined)}>{t('처음부터', 'Start over')}</button>
                            </div>
                        {/if}
                        <SendPreview {ko} {model} {requests} />
                        {#if phase}<strong role="status">{phase}</strong>{/if}
                        {#if controller}<button onclick={() => controller.abort()}>{t('중지', 'Stop')}</button>
                        {:else}<button
                                class="st-primary"
                                disabled={!book.ready || book.failed || !model.key}
                                onclick={summarize}
                                >{thorough && completedSteps.length
                                    ? t('이어서 요약', 'Resume recap')
                                    : t('요약 요청', 'Request summary')} · {requests.length}{t('회', ' calls')}</button
                            >{/if}
                    {:else}<small>{t('읽은 본문이 아직 없어요.', 'No read passages yet.')}</small>{/if}
                </section>
            {/if}
        {:else if desk.end < 0}
            <section class="st-stack st-note">
                <h3>{t('지난 이야기에는 무엇이 나오나요?', 'What appears here?')}</h3>
                <p>
                    {t(
                        '읽은 글을 지정하면 마지막 대화와 위키의 사건, 아직 답이 없는 질문을 한곳에서 볼 수 있어요.',
                        'Set your place for the last conversation, events from your wiki and unanswered questions.'
                    )}
                </p>
                <small
                    >{t(
                        '원문만으로 바로 시작해요. 보조 모델 요약은 직접 요청할 때만 실행돼요.',
                        'Start with excerpts. The secondary model runs only on request.'
                    )}</small
                >
            </section>
        {:else if cursor}<p>{t('아직 첫 메시지를 읽고 있어요.', 'You are still in the first message.')}</p>{/if}
        {#if error}<p class="st-warning" role="status">{error}</p>{/if}
    </div>
</div>
{#if spot}
    <footer class="st-foot">
        <button class="st-primary" onclick={() => openMode({ mode: 'reader', spot })}
            ><BookOpenIcon size={16} />#{(cursor ?? next ?? last).at + 1}
            {desk.end < 0 && !cursor ? t('처음부터 읽기', 'Start reading') : t('이어 읽기', 'Resume')}</button
        >
        <button onclick={() => openMode({ mode: 'vn', spot })}
            ><ClapperboardIcon size={16} />{t('비주얼노벨', 'Novel')}</button
        >
        <button class="st-push" onclick={() => inChat('focus')}
            ><MessageSquareIcon size={16} />{t('답장', 'Reply')}</button
        >
    </footer>
{/if}

<style>
    .catchup {
        max-width: 760px;
        margin: auto;
        gap: 20px;
    }
    .excerpts {
        padding: clamp(16px, 4vw, 30px);
        border-radius: 18px;
        background: var(--st-raise);
    }
    .excerpts p,
    .events p {
        font-size: 16px;
        line-height: 1.9;
        white-space: pre-wrap;
    }
    .excerpts p {
        font-family: var(--risu-theme-font-family, inherit);
        max-height: 35dvh;
        overflow: auto;
    }
    .excerpts strong {
        font-size: 13px;
        color: var(--st-tone);
    }
    .sizes {
        gap: 3px;
    }
    .sizes button {
        padding: 6px 10px;
    }
    button.evidence {
        padding: 3px 8px;
        min-height: 28px;
        display: inline-flex;
        font-size: 12px;
        color: var(--st-tone);
        vertical-align: middle;
    }
    summary {
        cursor: pointer;
        color: var(--st-muted);
        font-size: 12px;
    }
    .st-foot {
        flex-wrap: wrap;
        justify-content: center;
    }
    @media (max-width: 520px) {
        .st-foot {
            gap: 5px;
            padding-inline: 10px;
        }
        .st-foot button {
            padding-inline: 8px;
            font-size: 12px;
        }
    }
</style>
