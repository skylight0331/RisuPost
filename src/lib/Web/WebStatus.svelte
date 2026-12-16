<script lang="ts">
    import { HardDriveIcon, CircleCheckIcon, ChevronRightIcon, CloudDownloadIcon, RefreshCwIcon, TriangleAlertIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { offlineState } from 'src/ts/web/offline'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    let { compact = false, inline = false }: { compact?: boolean, inline?: boolean } = $props()
    const t = (a: string, b: string) => DBState.db.language === 'ko' ? a : b
    const state = $derived($offlineState.status)
    const title = $derived(t('이 기기 저장 및 백업', 'Local storage & backup'))
    const status = $derived(state === 'ready' ? t('오프라인 열기 준비 완료', 'Ready to open offline')
        : state === 'update' ? t('새 버전 받기', 'Update available')
        : state === 'unavailable' ? t('앱을 열 때 인터넷 필요', 'Internet needed to open')
        : state === 'saving' ? t('앱 저장 중', 'Caching app') + ' ' + Math.floor(100 * $offlineState.done / $offlineState.total) + '%'
        : t('오프라인 상태 확인 중', 'Checking offline access'))
    const Icon = $derived(state === 'ready' ? CircleCheckIcon : state === 'unavailable' ? TriangleAlertIcon :
        state === 'update' ? RefreshCwIcon : CloudDownloadIcon)
    const open = () => openSettings(SettingsRoute.DeviceSync)
</script>
{#snippet indicator()}
    <span class="indicator" data-testid="web-status" data-state={state}><Icon size={15}/>{status}</span>
{/snippet}
{#if inline}
    {@render indicator()}
{:else if compact}
    <button class="nu-btn nu-btn-sm" title={title} aria-label={title} onclick={open}>
        <HardDriveIcon size={15}/>{t('기기 저장', 'Local')}
    </button>
{:else}
    <button class="storage" data-testid="web-storage-open" onclick={open}>
        <span class="drive"><HardDriveIcon size={20}/></span>
        <span class="stack"><strong>{title}</strong>{@render indicator()}</span>
        <ChevronRightIcon size={17}/>
    </button>
{/if}
<style>
    .storage { width:100%; text-align:left; display:flex; gap:12px; align-items:center; color:var(--risu-theme-textcolor); border:1px solid color-mix(in srgb,currentColor 14%,transparent); border-radius:15px; padding:14px; cursor:pointer; background:color-mix(in srgb,currentColor 3%,transparent); font-size:.9rem }
    .storage:hover { background:color-mix(in srgb,currentColor 7%,transparent) }
    .drive { display:grid; place-items:center; width:39px; height:39px; border-radius:12px; background:#b423481a; color:color-mix(in srgb,#e44670 58%,var(--risu-theme-textcolor)); flex:none }
    .stack { display:grid; flex:1; gap:4px }
    .indicator { display:inline-flex; align-items:center; gap:6px; font-size:.8rem; color:color-mix(in srgb,var(--risu-theme-textcolor) 65%,var(--risu-theme-textcolor2)) }
    .indicator :global(svg) { flex:none }
    .indicator[data-state=ready] :global(svg) { color:color-mix(in srgb,#16aa80 75%,currentColor) }
    .indicator[data-state=unavailable] :global(svg) { color:#d68a2d }
</style>
