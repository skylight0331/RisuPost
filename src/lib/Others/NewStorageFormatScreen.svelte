<script lang="ts">
    // 0.8.6: full-screen notice shown instead of the app when the server says
    // the data folder is in 0.9.0+'s storage format (src/ts/storage/newStorageFormat.ts).
    // bootstrap.ts stopped before the database load, so nothing saves. The
    // in-app update (AppUpdateDialog, mounted in App.svelte) still works here.
    import { language } from "src/lang";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import { TriangleAlertIcon } from "@lucide/svelte";
    import { appUpdate, appUpdateSupported, checkForAppUpdate, openAppUpdateDialog } from "src/ts/native/appUpdate.svelte";

    const t = $derived(language.newStorageFormat);
    const canUpdate = appUpdateSupported();
    let checking = $state(false);

    async function check() {
        if (checking) return;
        checking = true;
        try {
            await checkForAppUpdate(true);
        } finally {
            checking = false;
        }
        openAppUpdateDialog();
    }
</script>

<div class="w-full h-full flex justify-center items-center bg-darkbg text-textcolor p-6" data-new-storage-format>
    <div class="max-w-lg flex flex-col gap-4 items-start">
        <div class="flex flex-row items-center gap-3">
            <span class="p-2 rounded-full bg-draculared/20" aria-hidden="true"><TriangleAlertIcon size={22} class="text-yellow-300" /></span>
            <h1 class="text-xl font-bold">{t.title}</h1>
        </div>
        <p class="leading-relaxed">{t.body}</p>
        {#if canUpdate}
            <ShButton variant="success" onclick={() => void check()} disabled={checking || appUpdate.manualCheck}>
                {checking ? t.checking : t.checkUpdate}
            </ShButton>
        {:else}
            <p class="text-textcolor2 text-sm">{t.noUpdater}</p>
        {/if}
    </div>
</div>
