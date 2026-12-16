<script lang="ts">
    import { DownloadIcon, PauseIcon, RefreshCwIcon, Trash2Icon, ScanSearchIcon } from '@lucide/svelte'
    import { onMount } from 'svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { buildMeaning, deleteMeaning, enterMeaningPreview, meaningMode, meaningRoom, meaningStatus, pauseMeaning,
        type MeaningMode } from 'src/ts/process/memory/semantic/client'
    import { canUseMeaning, modelBytes, modelReady } from 'src/ts/process/memory/semantic/modelFiles'

    let { chat, ko, expanded = $bindable(false) }: { chat: Chat, ko: boolean, expanded?: boolean } = $props()
    const t = (a:string,b:string) => ko ? a : b
    const supported = canUseMeaning()
    const local = $derived($meaningStatus.room === meaningRoom(chat) ? $meaningStatus : undefined)
    let mode = $state<MeaningMode>('preview')
    let installed = $state<boolean>()
    let error = $state('')
    let removing = $state<'all' | 'chat'>()
    let clearing = $state(false)
    const busy = $derived(local && ['download', 'scan', 'index', 'load'].includes(local.state))
    const active = $derived(local?.state === 'ready' && local.mode !== 'off')
    const mb = (n: number) => (n / 1e6).toFixed(1) + ' MB'
    const label = $derived(local ? {
        off: t('꺼짐', 'Off'), paused: t('일시 정지', 'Paused'),
        load: t('모델 여는 중', 'Opening model'), scan: t('변경 확인 중', 'Checking changes'),
        download: t('내려받는 중', 'Downloading'), index: t('대화 읽는 중', 'Indexing'),
        ready: t('준비됨', 'Ready'), error: t('일반 검색 사용 중', 'Using keyword search')
    }[local.state] : t('선택 기능', 'Optional'))
    const failure = $derived(local?.state === 'error' ? {
        quota: t('기기 저장 공간이 부족해요.', 'Not enough storage on this device.'),
        integrity: t('파일 검증에 실패했어요. 다시 받아 주세요.', 'File verification failed. Download again.'),
        missing: t('저장한 모델이 사라졌어요. 다시 받아 주세요.', 'The model is missing. Download again.'),
        interrupted: t('지난번 준비가 중단되어 자동 시작을 멈췄어요. 메모리를 확보한 뒤 직접 다시 시도하세요.',
            'The previous setup was interrupted. Free some memory and retry manually.'),
        timeout: t('준비 시간이 길어 중단했어요.', 'Setup timed out.'),
        download: t('모델을 받지 못했어요. 네트워크를 확인해 주세요.', 'Could not download the model. Check your network.'),
    }[local.error] ?? t('모델을 열 수 없어요. 탭을 닫고 새로 열거나 메모리 여유가 있는 기기에서 이용하세요.',
        'Could not load the model. Reopen the tab or use a device with more available memory.') : '')

    async function check() {
        if (!supported) return
        try { installed = await modelReady() } catch { error = t('기기 저장소를 열 수 없어요.', 'Local storage is unavailable.') }
    }
    onMount(() => {
        const stored = meaningMode(chat)
        mode = stored === 'off' ? 'preview' : stored
        void check()
        return enterMeaningPreview(chat)
    })
    async function start() {
        if (busy || clearing || !supported || installed == null || !chat.id) return
        error = ''
        removing = undefined
        await buildMeaning(chat, mode, !installed || meaningMode(chat) === 'off')
        await check()
    }
    async function remove() {
        if (!removing || clearing) return
        clearing = true
        try {
            await deleteMeaning(removing === 'all' ? undefined : chat)
            error = ''
        } catch { error = t('저장소를 정리하지 못했어요.', 'Could not clear storage.') }
        finally { clearing = false; removing = undefined; await check() }
    }
    function pause() {
        try { pauseMeaning(chat) }
        catch { error = t('기기 설정을 저장할 수 없어요.', 'Could not save preferences on this device.') }
    }
</script>

<details class="meaning" bind:open={expanded}>
    <summary><ScanSearchIcon size={17} />{t('기기 내 의미 검색', 'On-device meaning search')}<span>{label}</span></summary>
    <div class="rp-stack">
        <p class="rp-muted">{t('다른 말로 물어봐도 비슷한 장면을 찾습니다. 이 기기에서만 켜지고, 기본 검색과 함께 작동해요.',
            'Look up a scene even when the wording changes. Works alongside keyword search on this device.')}</p>
        {#if supported && chat.id}
            <div class="rp-row">
                <select class="rp-grow" aria-label={t('의미 검색 범위', 'Meaning search scope')} bind:value={mode} disabled={busy || clearing}>
                    <option value="preview">{t('회상 연습에서만', 'Preview only')}</option>
                    <option value="careful">{t('채팅 · 단서가 강할 때', 'Chat · Strong clues')}</option>
                    <option value="wide">{t('채팅 · 폭넓게 찾기', 'Chat · Broad')}</option>
                </select>
                {#if !busy}
                    <button class="rp-primary" disabled={clearing || installed == null || !!chat.isStreaming} onclick={start}>
                        {#if !installed}<DownloadIcon size={15} />{t('모델 받기', 'Download')} · {mb(modelBytes)}
                        {:else}<RefreshCwIcon size={15} />{active ? mode === local.mode ? t('변경 확인', 'Refresh') : t('적용', 'Apply') : t('이 대화에 켜기', 'Enable here')}{/if}
                    </button>
                {/if}
                {#if busy || active}
                    <button onclick={pause}><PauseIcon size={15}/>{t('중지', 'Stop')}</button>
                {/if}
            </div>
            <p class="rp-muted">
                {#if mode === 'preview'}{t('질문을 입력하고 미리 보기를 눌러 보세요. 의미 검색 결과를 채팅에 추가하지 않아요.', 'Try a question in Preview. Semantic matches stay out of chat.')}
                {:else if mode === 'careful'}{t('관련성이 높은 후보만 추가합니다. 실제로는 다른 사건일 수 있어요.', 'Adds strong matches only. They may still describe a different event.')}
                {:else}{t('약한 단서까지 채팅에 넣습니다. 무관한 대사가 섞일 수 있어요.', 'Weaker matches may include unrelated lines in the prompt.')}{/if}
            </p>
            {#if busy || active}
                <div role="status" class="rp-muted">{label}
                    {#if local.state === 'download'} · {mb(local.done)} / {mb(local.total)}
                    {:else if local.state === 'index' || active} · {local.done.toLocaleString()} / {local.total.toLocaleString()} {t('건', 'entries')} · {local.passages.toLocaleString()} {t('구간', 'passages')}{/if}
                </div>
                {#if busy}<progress aria-label={label} max={Math.max(1, local.total)} value={local.state === 'load' || local.state === 'scan' ? undefined : local.done}></progress>{/if}
                {#if local.skipped || local.sampled}
                    <p class="rp-muted">{t('크기 제한으로 건너뜀', 'Skipped due to limits')} {local.skipped} · {t('긴 메시지 일부만 색인', 'Long messages sampled')} {local.sampled}</p>
                {/if}
            {/if}
            <p class="rp-muted">{t('처음 한 번 Hugging Face에서 다국어 E5 모델 파일만 받습니다. 대화를 임베딩 서버로 전송하지 않아요. 기기 저장 공간과 메모리, 배터리를 사용합니다.',
                'First use downloads multilingual E5 files from Hugging Face. No chat is sent to an embedding service. Uses device storage, memory and battery.')}</p>
            {#if installed || busy || local?.state === 'error' || local?.state === 'paused'}
                <details>
                    <summary>{t('저장 위치와 삭제', 'Storage and removal')}</summary>
                    <p class="rp-muted">{t('모델과 원문을 찾는 숫자 색인은 이 앱·브라우저에만 저장됩니다. 색인은 민감할 수 있어요. 기기를 공유한다면 사용 후 삭제하세요. 대화와 기억 카드는 그대로 남습니다.',
                        'Model and derived vectors stay in this app or browser. Indexes may be sensitive. Clear them on shared devices. Messages and notes stay intact.')}</p>
                    {#if removing}
                        <p>{removing === 'all' ? t('이 기기에서 모든 대화의 의미 검색 색인과 모델을 지울까요?', 'Remove this device’s model and all meaning indexes?') : t('이 대화의 의미 검색 색인만 지울까요?', 'Clear just this meaning index?')}</p>
                        <div class="rp-row">
                            <button disabled={clearing} onclick={() => removing = undefined}>{t('취소', 'Cancel')}</button>
                            <button disabled={clearing} onclick={remove}><Trash2Icon size={15}/>{t('삭제 확인', 'Confirm removal')}</button>
                        </div>
                    {:else}
                        <div class="rp-row">
                            <button onclick={() => removing = 'chat'}>{t('이 대화 색인 삭제', 'Clear chat index')}</button>
                            <button onclick={() => removing = 'all'}>{t('모델과 전체 색인 삭제', 'Remove model and all indexes')}</button>
                        </div>
                    {/if}
                </details>
            {/if}
        {:else}
            <p class="rp-muted">{t('이 기능은 저장 공간을 사용할 수 있는 앱이나 HTTPS·localhost 브라우저에서 지원합니다. 기본 검색은 계속 사용할 수 있어요.',
                'Requires local storage and a compatible app, HTTPS or localhost browser. Keyword search remains available.')}</p>
        {/if}
        {#if error || failure}<p class="rp-error" role="alert">{error || failure}</p>{/if}
    </div>
</details>

<style>
    .meaning { border: 1px solid var(--edge); border-radius: 12px; padding: 6px 12px }
    .meaning > summary { display: flex; align-items: center; gap: 8px; color: var(--ink); flex-wrap: wrap; font-size: 14px; font-weight: 600 }
    .meaning > summary span { font-size: 12px; color: var(--soft); margin-left: auto; font-weight: 500 }
    .meaning > summary::after { content: '⌄'; color: var(--soft) }
    .meaning[open] > summary::after { transform: rotate(180deg) }
    .meaning > div { padding: 5px 0 }
    progress { width: 100%; height: 8px; accent-color: var(--accent) }
</style>
