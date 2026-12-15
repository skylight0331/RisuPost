<script lang="ts">
    import { TriangleAlertIcon, DownloadIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import { alertConfirm, notifyError } from 'src/ts/alert'
    import { activateDevice, screenRest } from 'src/ts/sync/screenRest.svelte'

    const text = $derived(language.deviceSync)
    const ko = $derived(DBState.db.language === 'ko')
    async function saveLocal() {
        if (!await alertConfirm(ko
            ? '임시 편집을 읽을 수 있는 JSON 파일로 저장합니다. 대화, 개인 설정 및 API 키가 포함될 수 있습니다. 파일을 공유하지 마세요. 저장할까요?'
            : 'Export temporary edits as readable JSON? It may contain chats, private settings and API keys. Keep it private.')) return
        try {
            const { downloadInactiveEdits } = await import('src/ts/storage/saveLoop.svelte')
            if (!await downloadInactiveEdits()) throw Error()
        } catch { notifyError(ko ? '저장하지 못했습니다. 필요한 내용을 직접 복사해 주세요.' : 'Export failed. Copy the text you need before switching.') }
    }
</script>

<div class="inactive" data-testid="inactive-banner">
    <TriangleAlertIcon size={18} aria-hidden="true"/>
    <span role="alert">{ko ? '비활성 기기 · 편집과 초안이 저장·동기화되지 않을 수 있어요.' : 'Inactive device · Edits and drafts may not be saved or synced.'}</span>
    <button type="button" aria-label={text.downloadInactive} title={text.downloadInactive} onclick={saveLocal}>
        <DownloadIcon size={16}/><span>{text.downloadInactive}</span>
    </button>
    <button type="button" disabled={screenRest.switching} onclick={() => activateDevice()} title={text.pause}>
        {ko ? '여기서 활성화' : 'Activate here'}
    </button>
</div>

<style>
    .inactive { flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 12px; color: #563609; background: #ffedc5; font-size: 13px; line-height: 1.4; }
    .inactive > span { flex: 1; min-width: 0; word-break: keep-all; overflow-wrap: anywhere; }
    button { color: inherit; background: #fff8e6; border-radius: 8px; border: 1px solid #80520d45; padding: 6px 10px; display: inline-flex; gap: 5px; align-items: center; min-height: 34px; font-weight: 650; }
    button:last-child { background: #674819; color: #fff; }
    button:hover { text-decoration: underline; }
    @media (max-width: 680px) {
        .inactive { font-size: 12px; padding: 5px 8px; gap: 6px; }
        .inactive > :global(svg), button span { display: none; }
        button { padding: 6px; min-height: 40px; min-width: 36px; justify-content: center; }
    }
</style>
