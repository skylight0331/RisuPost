<script lang="ts">
    import { ArrowRightIcon, FileUpIcon, ShareIcon, HardDriveIcon } from '@lucide/svelte'
    import ShDialog from 'src/lib/UI/GUI/ShDialog.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { publicResource } from 'src/ts/web/standalone'
    import { restoreRequested } from 'src/ts/web/offline'
    let { start, restore }: { start: () => void, restore: () => void } = $props()
    const t = (a: string, b: string) => DBState.db.language === 'ko' ? a : b
    const installed = matchMedia('(display-mode: standalone)').matches || !!(navigator as any).standalone
    const safariMobile = /iPad|iPhone|iPod/i.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
</script>

<ShDialog open={true} closable={false} closeOnEscape={false} closeOnOutsideClick={false}
    tier="alert" size="sm" contentClass="web-welcome !rounded-2xl !p-5 !gap-3 !max-h-[90dvh]">
    {#snippet title()}
        <span class="brand"><img alt="" src={publicResource('logo_192.png')} width="36" height="36" /> RisuPost <span>WEB</span></span>
    {/snippet}
    {#snippet description()}
        <span class="lead">{t('여기서 바로 시작해요', 'Chat right on this device')}</span>
    {/snippet}
    <div class="intro">
        {#if !installed && safariMobile}
            <div class="tip">
                <ShareIcon size={18}/>
                <div><strong>{t('먼저 홈 화면에 추가하세요', 'Add to Home Screen first')}</strong>
                <p>{t('Safari 공유 → 홈 화면에 추가 후 새 아이콘에서 시작하세요. 탭과 앱은 대화가 따로 저장될 수 있어요.', 'In Safari, tap Share → Add to Home Screen, then open the new icon. Safari and the app can have separate chat libraries.')}</p></div>
            </div>
        {/if}
        <div class="tip">
            <HardDriveIcon size={18}/>
            <div><strong>{t('대화는 이 기기에 저장돼요', 'Chats stay on this device')}</strong>
            <p>{t('사이트 데이터를 지우면 대화도 사라질 수 있어요. 설정에서 암호화 백업을 받아 두세요.', 'Clearing site data can delete chats. Download an encrypted backup from Settings regularly.')}</p></div>
        </div>
        <p>{t('답변은 인터넷과 브라우저용 모델 API가 필요해요. 요청은 선택한 제공자에게 전송돼요.', 'Replies require internet and a browser-compatible model API. Requests go to the provider you choose.')}</p>
        <button class="go" data-testid="web-start" onclick={start}>{t('시작하기', 'Get started')} <ArrowRightIcon size={17}/></button>
        <button class="back" onclick={() => { restoreRequested.set(true); restore() }}><FileUpIcon size={16}/>{t('백업 파일에서 가져오기', 'Restore from a backup')}</button>
    </div>
</ShDialog>
<style>
    .brand,.intro button,.tip { display:flex; align-items:center; gap:9px }
    .brand img { border-radius:10px }
    .brand span { font-size:10px; font-weight:700; letter-spacing:.09em; padding:4px 7px; border-radius:6px; background:#b423481a; color:color-mix(in srgb, #e44670 55%,var(--risu-theme-textcolor)) }
    .lead { display:block; color:var(--risu-theme-textcolor); font-size:1.23rem; font-weight:720; line-height:1.35; margin-top:12px; letter-spacing:-.04em; text-wrap:balance }
    .intro { display:grid; gap:10px; color:var(--risu-theme-textcolor); line-height:1.55; font-size:.9rem; word-break:keep-all; overflow-wrap:anywhere }
    .tip { gap:10px; align-items:flex-start; background:color-mix(in srgb, currentColor 5%, transparent); padding:13px; border-radius:13px }
    .tip :global(svg) { flex:none; margin-top:2px }
    .intro p { font-size:.82rem; color:color-mix(in srgb, var(--risu-theme-textcolor) 70%,var(--risu-theme-textcolor2)); margin-top:3px }
    .intro button { justify-content:center; min-height:44px; border-radius:12px; font-weight:640; padding:5px 10px; cursor:pointer }
    .go { background:#b42348; color:white; margin-top:5px }
    .go:hover { background:#a51c40 }
    .back:hover { background:color-mix(in srgb, currentColor 7%, transparent) }
    @media(max-height:680px), (max-width:355px) {
        :global(.web-welcome) { padding:14px !important; gap:8px !important }
        .intro { gap:6px; line-height:1.45; font-size:.875rem }
        .intro p { font-size:.8125rem }
        .tip { padding:9px; gap:7px }
        .brand img { width:30px; height:30px }
        .lead { margin-top:4px; font-size:1.08rem }
    }
</style>
