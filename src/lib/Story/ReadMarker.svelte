<script lang="ts">
    import type { Desk } from 'src/ts/story/desk'
    import { turnsOf } from 'src/ts/story/evidence'
    import { CheckIcon, BookmarkIcon } from '@lucide/svelte'
    let {
        desk,
        through,
        allowPartial = false
    }: { desk: Desk; through?: Desk['lines'][number]; allowPartial?: boolean } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const turns = $derived(turnsOf(desk.lines))
    let at = $state<number>()
    let shown = $state(false)
    let all = $state<number | undefined>()
    const pick = $derived(at ?? (desk.page.at != null && turns.includes(desk.page.at) ? desk.page.at : desk.end))
    const last = $derived(turns.at(-1))
    const parts = $derived(allowPartial ? desk.lines.filter((line) => line.at === pick) : [])
    let paragraph = $state(0)
    function confirm(i: number) {
        all = undefined
        if (i === pick && paragraph > 0 && paragraph < parts.length) desk.shelf.confirmPart(parts[paragraph - 1])
        else desk.shelf.confirm(i, true)
        paragraph = 0
        shown = false
        at = undefined
    }
</script>

{#if desk.shelf.mark.through && desk.shelf.mark.through.id !== desk.chat.message[desk.end]?.chatId}
    <small class="st-warning"
        >{t(
            '대화가 바뀌어 이전에 읽은 내용과 일치하는 곳까지만 표시해요. 읽은 위치를 다시 정할 수 있어요.',
            'The conversation changed. Only verified earlier messages are shown. You can set your place again.'
        )}</small
    >
{/if}
{#if turns.length === 0}
    <div class="st-note">{t('지금 읽을 수 있는 본문이 없어요.', 'There is no available text.')}</div>
{:else if (desk.end < 0 && !through) || shown}
    <section class="st-card st-stack marker">
        <h3 class="st-row"><BookmarkIcon size={17} />{t('어디까지 읽으셨나요?', 'How far did you get?')}</h3>
        <p>
            {t(
                '이 대목까지의 내용으로만 정리해요. 나중에 다시 바꿀 수 있어요.',
                'Only include messages through this point. You can change it later.'
            )}
        </p>
        <div class="st-row">
            <label
                >{t('메시지 번호', 'Message')}<input
                    type="number"
                    min={1}
                    max={last + 1}
                    value={pick >= 0 ? pick + 1 : ''}
                    oninput={(e) => {
                        at = e.currentTarget.valueAsNumber - 1
                        paragraph = 0
                    }}
                    placeholder={'1 – ' + (last + 1)}
                /></label
            >
            {#if parts.length > 1}
                <label
                    >{t('문단', 'Paragraph')}
                    <select bind:value={paragraph}>
                        <option value={0}>{t('메시지 끝', 'End of message')}</option>
                        {#each parts.slice(0, -1) as p}<option value={p.paragraph}
                                >{p.paragraph} / {parts.length}</option
                            >{/each}
                    </select>
                </label>
            {/if}
            <button class="st-primary" disabled={!turns.includes(pick)} onclick={() => confirm(pick)}
                ><CheckIcon size={15} />{t('여기까지 읽음', 'Mark through here')}</button
            >
            <button
                onclick={() => {
                    paragraph = 0
                    all = last
                }}>{t('마지막 글까지 읽음', 'I read everything')} · #{last + 1}</button
            >
            {#if desk.end >= 0 || through}<button
                    onclick={() => {
                        shown = false
                        at = undefined
                    }}>{t('취소', 'Cancel')}</button
                >{/if}
        </div>
        {#if all != null && all === last}
            <div class="st-stack st-note" role="group" aria-label={t('읽은 범위 확인', 'Confirm read marker')}>
                <p>
                    {t(
                        '마지막 답변까지 읽은 것으로 표시해요. 위키와 지난 이야기에 아직 읽지 않은 내용도 나올 수 있어요.',
                        'Marking everything read may reveal later events in the recap or wiki.'
                    )}
                </p>
                <div class="st-row">
                    <button onclick={() => (all = undefined)}>{t('취소', 'Cancel')}</button>
                    <button class="st-primary" onclick={() => confirm(last)}
                        >{t('끝까지 읽었어요', 'Mark all as read')}</button
                    >
                </div>
            </div>
        {/if}
        {#if Number.isFinite(at) && !turns.includes(at)}<small
                >{t(
                    '숨긴 글이나 작성 중인 답변은 선택할 수 없어요.',
                    'Hidden or incomplete messages cannot be selected.'
                )}</small
            >{/if}
    </section>
{:else}
    <div class="st-row">
        <button onclick={() => (shown = true)}
            ><BookmarkIcon size={15} />#{(through?.at ?? desk.end) + 1}{through && through.at > desk.end
                ? ' · ¶' + through.paragraph
                : ''}
            {t('까지 읽음 · 변경', 'read · Change')}</button
        >
        {#if last > desk.end}<small>{t('그 뒤의 이야기는 표시하지 않아요.', 'Later events are hidden.')}</small>{/if}
    </div>
{/if}

<style>
    .marker {
        background: var(--st-tint);
    }
    input {
        width: 7.5rem;
    }
</style>
