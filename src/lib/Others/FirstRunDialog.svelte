<script lang="ts">
    import { standaloneWeb } from "src/ts/web/standalone"
    import WebWelcome from "src/lib/Web/WebWelcome.svelte"
    // First-run choice: shown once on an empty install (bootstrap.ts leaves
    // didFirstSetup false only then). Choosing a start sets didFirstSetup,
    // which the next save persists, so it never shows again.
    import { DBState, loadedStore, settingsOpen, SettingsMenuIndex } from "src/ts/stores.svelte";
    import { language } from "src/lang";
    import { LoadLocalBackup } from "src/ts/drive/backuplocal";
    import ShDialog from "src/lib/UI/GUI/ShDialog.svelte";
    import { SparklesIcon, MonitorSmartphoneIcon, FileUpIcon } from "@lucide/svelte";

    const DEVICE_SYNC_MENU = 30;

    // Hidden for this page only while a backup is being picked; an imported
    // backup reloads the app with its own (already set up) data.
    let pickingBackup = $state(false);

    const open = $derived($loadedStore && DBState.db && !DBState.db.didFirstSetup && !pickingBackup);

    function finish() {
        DBState.db.didFirstSetup = true;
    }

    function startFresh() {
        finish();
    }

    function fromDevice() {
        finish();
        SettingsMenuIndex.set(DEVICE_SYNC_MENU);
        settingsOpen.set(true);
    }

    function fromBackup() {
        pickingBackup = true;
        LoadLocalBackup();
    }

    const choices = [
        { icon: SparklesIcon, label: () => language.firstRun.startFresh, desc: () => language.firstRun.startFreshDesc, run: startFresh },
        { icon: MonitorSmartphoneIcon, label: () => language.firstRun.fromDevice, desc: () => language.firstRun.fromDeviceDesc, run: fromDevice },
        { icon: FileUpIcon, label: () => language.firstRun.fromBackup, desc: () => language.firstRun.fromBackupDesc, run: fromBackup },
    ];
</script>

{#if open && standaloneWeb}
    <WebWelcome start={startFresh} restore={fromDevice}/>
{:else if open}
    <ShDialog
        open={true}
        closable={false}
        closeOnEscape={false}
        closeOnOutsideClick={false}
        tier="alert"
        size="default"
    >
        {#snippet title()}{language.firstRun.title}{/snippet}
        {#snippet description()}{language.firstRun.description}{/snippet}

        <div class="flex flex-col gap-2" data-testid="first-run-choices">
            {#each choices as choice}
                <button
                    type="button"
                    class="flex items-center gap-3 rounded-md border border-darkborderc px-4 py-3 text-left transition-colors hover:border-primary hover:bg-selected"
                    onclick={choice.run}
                >
                    <choice.icon class="size-5 shrink-0 text-textcolor2" />
                    <span class="flex flex-col">
                        <span class="text-textcolor font-medium">{choice.label()}</span>
                        <span class="text-textcolor2 text-sm">{choice.desc()}</span>
                    </span>
                </button>
            {/each}
        </div>
    </ShDialog>
{/if}
