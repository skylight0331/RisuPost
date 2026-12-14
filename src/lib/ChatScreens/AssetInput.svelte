<script lang="ts">
    import { FileMusicIcon, PlusIcon } from "@lucide/svelte";
    import { type character } from "src/ts/storage/database.svelte";
    import { appendAssetManifestItems, forageStorage, getFileSrc, recoverAssetManifestConflict, saveAsset } from "src/ts/globalApi.svelte";
    import { language } from 'src/lang'
    import { notifyError } from 'src/ts/alert'
    import { selectFileByDom } from "src/ts/util";
    interface Props {
        currentCharacter: character;
        onSelect: (additionalAsset:[string,string,string])=>void;
    }

    const { currentCharacter, onSelect }: Props = $props();

    let manifestItems:[string, string, string][] = $state([])
    let manifestOffset = $state(0)
    let manifestTotal = $state(0)
    const manifestPageSize = 100

    // A slower page from the previous character must not land on this one.
    let manifestRequestSeq = 0

    async function loadManifestPage(offset = 0) {
        if (!currentCharacter.additionalAssetManifest) return
        const seq = ++manifestRequestSeq
        const chaId = currentCharacter.chaId
        const page = await forageStorage.getAssetManifestPage(currentCharacter.additionalAssetManifest, {
            offset,
            limit: manifestPageSize,
        })
        if (seq !== manifestRequestSeq || currentCharacter.chaId !== chaId) return
        manifestItems = page.items as [string, string, string][]
        manifestOffset = page.offset
        manifestTotal = page.total
    }

    let shownChaId: string | undefined
    $effect(() => {
        const manifestId = currentCharacter.additionalAssetManifest?.id
        // Drop the previous character's page at once, not when the new one lands.
        if (shownChaId !== currentCharacter.chaId) {
            manifestOffset = manifestTotal = 0
            shownChaId = currentCharacter.chaId
            manifestItems = []
        }
        if (manifestId) {
            void loadManifestPage(0)
        } else {
            manifestRequestSeq++
            manifestItems = []
        }
    })

    $effect(() => {
        if (!currentCharacter.additionalAssetManifest && manifestOffset >= total && manifestOffset > 0) {
            manifestOffset = Math.max(0, Math.floor((total - 1) / manifestPageSize) * manifestPageSize)
        }
    })

    const total = $derived(currentCharacter.additionalAssetManifest ? manifestTotal : currentCharacter.additionalAssets?.length ?? 0)
    const pageItems = $derived(currentCharacter.additionalAssetManifest ? manifestItems :
        (currentCharacter.additionalAssets ?? []).slice(manifestOffset, manifestOffset + manifestPageSize))

    function goTo(offset: number) {
        if (currentCharacter.additionalAssetManifest) return loadManifestPage(offset)
        manifestOffset = offset
    }
</script>
{#if currentCharacter.type ==='character'}
    <button class="hover:text-primary bg-textcolor2 flex justify-center items-center w-16 h-16 m-1 rounded-md" onclick={async () => {
        if(currentCharacter.type === 'character'){
            const owner = currentCharacter
            const da = await selectFileByDom(['png', 'jpg', 'jpeg', 'webp', 'mp4', 'mp3', 'gif', 'avif'], 'multiple')
            if(!da){
                return
            }
            const appended: [string, string, string][] = []
            for(const f of da){
                if (owner !== currentCharacter) return
                const name = f.name
                const extension = name.split('.').pop().toLowerCase()
                let imgp: string
                try {
                    imgp = await saveAsset(new Uint8Array(await f.arrayBuffer()), '', extension)
                } catch {
                    notifyError(language.error + ': ' + name)
                    continue
                }
                if (owner !== currentCharacter) return
                if (currentCharacter.additionalAssetManifest) {
                    appended.push([name, imgp, extension])
                } else {
                    currentCharacter.additionalAssets ??= []
                    currentCharacter.additionalAssets.push([name, imgp, extension])
                }
            }
            if (currentCharacter.additionalAssetManifest && appended.length > 0) {
                try {
                    owner.additionalAssetManifest = await appendAssetManifestItems(
                        currentCharacter.additionalAssetManifest,
                        appended,
                    )
                    if (owner !== currentCharacter) return
                    await loadManifestPage(Math.floor((currentCharacter.additionalAssetManifest.count - 1) / manifestPageSize) * manifestPageSize)
                } catch (error) {
                    if (owner !== currentCharacter) return
                    if (!await recoverAssetManifestConflict(error, () => loadManifestPage(0))) throw error
                }
            } else if (!currentCharacter.additionalAssetManifest && total > 0) {
                goTo(Math.floor((total - 1) / manifestPageSize) * manifestPageSize)
            }
        }
    }}>
        <PlusIcon />
    </button>
    {#if currentCharacter.additionalAssets || currentCharacter.additionalAssetManifest}
        {#each pageItems as additionalAsset}
            {@const ext = (additionalAsset[2] || additionalAsset[1].split('.').pop()).toLowerCase()}
            <button onclick={() => onSelect(additionalAsset)} title={additionalAsset[0]} class="w-16 h-16 m-1">
                {#if ext === 'mp3' || ext === 'wav'}
                    <div class="w-full h-full rounded-md bg-slate-500 flex flex-col justify-center items-center">
                        <FileMusicIcon/>
                        <div class="w-16 px-1 text-ellipsis whitespace-nowrap overflow-hidden">{additionalAsset[0]}</div>
                    </div>
                {:else}
                    {#await getFileSrc(additionalAsset[1]) then src}
                        {#if ext === 'mp4' || ext === 'webm'}
                            <!-- svelte-ignore a11y_media_has_caption -->
                            <video class="w-full h-full rounded-md" preload="metadata" {src}></video>
                        {:else}
                            <img {src} loading="lazy" decoding="async" class="w-full h-full rounded-md" alt={additionalAsset[0]}/>
                        {/if}
                    {:catch}
                        {additionalAsset[0]}
                    {/await}
                {/if}
            </button>
        {/each}
        {#if total > manifestPageSize}
            <div class="flex items-center gap-2 w-full">
                <button disabled={manifestOffset === 0} onclick={() => goTo(Math.max(0, manifestOffset - manifestPageSize))}>←</button>
                <span>{manifestOffset + 1}–{Math.min(manifestOffset + pageItems.length, total)} / {total}</span>
                <button disabled={manifestOffset + manifestPageSize >= total} onclick={() => goTo(manifestOffset + manifestPageSize)}>→</button>
            </div>
        {/if}
    {/if}
{/if}
