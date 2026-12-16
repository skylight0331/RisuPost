<script lang="ts">
    import { onMount } from 'svelte'
    import { vault } from 'src/ts/web/vault'
    import { suppressUnloadPrompt } from 'src/preload'
    import { publicResource } from 'src/ts/web/standalone'
    const t = (a: string, b: string) => navigator.language.startsWith('ko') ? a : b
    let previous = $state('')
    let failed = $state(false)
    let busy = $state(false)
    onMount(() => {
        void vault.meta().then(m => { if (vault.owns(m)) previous = m.previous ?? '' }).catch(() => {})
    })
    function reload() {
        suppressUnloadPrompt()
        location.reload()
    }
    async function recover() {
        if (busy || !previous || !confirm(t('이전 데이터로 돌아갈까요? 현재 데이터도 한 벌 보관해요.', 'Switch to the previous library? The current one will also be kept.'))) return
        busy = true
        try {
            const meta = await vault.meta()
            if (!meta || previous !== meta.previous) throw Error()
            await vault.switchTo(previous, meta.revision)
            reload()
        } catch { failed = true; busy = false }
    }
</script>

<div class="recovery" role="alert">
    <img width="50" height="50" src={publicResource('logo_192.png')} alt="RisuPost" />
    <h1>{t('대화 보관함을 열지 못했어요', 'Could not open this library')}</h1>
    <p>{t('사이트 데이터를 지우면 저장한 대화도 사라집니다. 먼저 여유 공간과 인터넷 연결을 확인한 뒤 다시 열어 주세요.', 'Clearing site data removes saved chats. Check available storage and your connection, then reopen.')}</p>
    <button disabled={busy} onclick={reload}>{t('다시 열기', 'Retry')}</button>
    {#if previous}
        <button data-testid="web-recover" disabled={busy} onclick={recover}>{t('복원 전 데이터로 전환', 'Switch to previous data')}</button>
    {/if}
    {#if failed}<p>{t('이전 데이터로 전환하지 못했어요.', 'Could not switch libraries.')}</p>{/if}
</div>
<style>
    .recovery { max-width:28rem; min-height:100%; margin:auto; color:var(--risu-theme-textcolor,#fff); display:flex; flex-direction:column; gap:14px; justify-content:center; padding:24px; word-break:keep-all }
    img { border-radius:13px }
    h1 { font-size:1.24rem; font-weight:700; letter-spacing:-.04em }
    p { font-size:.92rem; line-height:1.65 }
    button { border:1px solid #8888; border-radius:12px; padding:12px; cursor:pointer }
    button:first-of-type { background:#b42348; border:none; color:white }
</style>
