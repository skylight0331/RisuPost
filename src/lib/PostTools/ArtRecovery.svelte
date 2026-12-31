<script lang="ts">
    import { DownloadIcon, SaveIcon } from '@lucide/svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import type { Illustration } from 'src/ts/postTools/illustrations'
    import { beginTool } from 'src/ts/postTools/activity'
    import { artJobs, unsavedArt } from 'src/ts/postTools/artActivity'
    import { retrySavingArt } from 'src/ts/postTools/illustrationRun'
    import { downloadFile } from 'src/ts/storage/fileIO'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'

    let {
        chat,
        char,
        ko,
        done
    }: {
        chat: Chat
        char: character
        ko: boolean
        done: (item: Illustration, beat?: number) => void
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const waiting = $derived(unsavedArt.get(chat))
    let busy = $state(false),
        discard = $state(false),
        error = $state('')
    let thumb = $state('')
    $effect(() => {
        const current = waiting
        if (!current) return
        const url = URL.createObjectURL(current.image.data)
        thumb = url
        return () => URL.revokeObjectURL(url)
    })
    const disabled = $derived(busy || artJobs.has(chat) || screenRest.resting || chat.isStreaming)

    async function retry() {
        if (disabled || !waiting) return
        const plan = waiting
        const release = beginTool('illustration')
        busy = true
        discard = false
        error = ''
        try {
            const item = await retrySavingArt(char, chat)
            if (item) done(item, plan.beat)
            else throw Error()
        } catch {
            error = t(
                '아직 저장되지 않았어요. 연결과 저장 공간을 확인한 뒤 다시 시도해 주세요.',
                'Save still unconfirmed. Check your connection and available space.'
            )
        } finally {
            busy = false
            release()
        }
    }
    async function download() {
        if (!waiting || busy) return
        try {
            await downloadFile(
                'RisuPost-' + waiting.item.at + '.' + waiting.image.ext,
                await waiting.image.data.arrayBuffer()
            )
        } catch {
            error = t('파일을 저장할 수 없어요.', 'Unable to download the image.')
        }
    }
</script>

{#if waiting}
    <section class="recovery" role="status">
        {#if thumb}<img src={thumb} alt={t('저장 대기 중인 삽화', 'Unsaved illustration')} />{/if}
        <strong
            >{t('그림 완성 · 저장 대기', 'Image ready · save pending')} · {waiting.item.width} × {waiting.item
                .height}</strong
        >
        <p class="sub">
            {t(
                '모델을 다시 호출하지 않아요. 앱이나 탭을 닫기 전에 저장하거나 파일로 받아 주세요.',
                'No new model call. Save or download before closing the app or tab.'
            )}
        </p>
        <div class="line">
            <button {disabled} class="pick" onclick={retry}
                ><SaveIcon size={15} />{t('저장만 다시 시도', 'Retry saving only')}</button
            >
            <button {disabled} onclick={download}><DownloadIcon size={14} />{t('그림 받기', 'Download image')}</button>
            <button
                {disabled}
                class="ghost danger"
                onclick={() => {
                    if (discard) unsavedArt.delete(chat)
                    else discard = true
                }}
            >
                {discard ? t('임시본 삭제 확인', 'Confirm discard') : t('대기 해제', 'Dismiss')}
            </button>
            {#if discard}<button class="ghost" onclick={() => (discard = false)}>{t('취소', 'Cancel')}</button>{/if}
        </div>
        {#if error}<p class="bad">{error}</p>{/if}
    </section>
{/if}

<style>
    .recovery {
        background: var(--tint);
        padding: 10px 18px;
        font-size: 13px;
        line-height: 1.55;
        border-bottom: 1px solid var(--edge);
        max-height: 40%;
        overflow: auto;
        flex: none;
    }
    .recovery img {
        float: left;
        max-width: 20%;
        object-fit: contain;
        max-height: 72px;
        border-radius: 5px;
        margin: 1px 10px 2px 0;
    }
    .recovery strong {
        color: var(--accent-ink);
    }
    .recovery .line {
        margin-top: 7px;
        gap: 5px;
        clear: both;
    }
    .recovery button {
        min-height: 31px;
        padding: 5px 8px;
        font-size: 12px;
    }
    @media (max-width: 540px) {
        .recovery {
            padding: 8px 12px;
        }
    }
</style>
