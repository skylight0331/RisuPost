<script lang="ts">
    import { ChevronRightIcon, CpuIcon, UserPlusIcon, CircleCheckIcon, ChevronDownIcon } from '@lucide/svelte'
    import { ModelPresetTab, openSettings, SettingsRoute } from 'src/ts/routing'
    import { DBState } from 'src/ts/stores.svelte'
    import { addCharacter } from 'src/ts/characters'
    import { language } from 'src/lang'
    import { emptyModelBinding } from 'src/ts/preset/types'
    const t = (a: string, b: string) => DBState.db.language === 'ko' ? a : b

    const presets = $derived(DBState.db.modelPresets ?? [])
    const current = $derived(DBState.db.defaultModelBinding)
    const main = $derived(DBState.db.useModelPresetByDefault ? presets.find(p => p.id === current?.main) : undefined)
    // Only seed an empty default. Preserve restored libraries, custom
    // auxiliary slots, missing references and global mode locks.
    const uniform = $derived(!!main && current?.main === current?.sub)
    let changing = $state(false)
    const simple = $derived(!DBState.db.characters.length && !DBState.db.nodeOnlyArchivedCharacters?.length &&
        !current?.separateAux && !Object.values(current?.aux ?? {}).some(Boolean) &&
        (!DBState.db.nodeOnlyModelModeLock || DBState.db.nodeOnlyModelModeLock === 'none'))
    const canPick = $derived(simple && ((!current?.main && !current?.sub) || (uniform && changing)))
    let choice = $state('')
    const selected = $derived(presets.length === 1 ? presets[0].id : choice)
    function useForNewChats() {
        if (!canPick || !selected || !presets.some(p => p.id === selected)) return
        DBState.db.defaultModelBinding = { ...emptyModelBinding(), main: selected, sub: selected }
        DBState.db.useModelPresetByDefault = true
        changing = false
    }
</script>

<div class="steps">
    <button data-testid="web-model" onclick={() => openSettings(SettingsRoute.ModelPreset, undefined, undefined, ModelPresetTab.Presets)}>
        <span class="chip"><CpuIcon size={20}/></span>
        <span class="copy"><strong>{t('모델 연결', 'Connect a model')}</strong>
            <span>{t('새 모델 프리셋을 만들고 API 키를 입력하세요.', 'Create a model preset and enter your API key.')}</span>
        </span>
        <ChevronRightIcon size={17}/>
    </button>
    {#if presets.length && canPick}
        <div class="binding">
            <label>{t('새 대화의 기본 모델', 'Default for new chats')}
                <span class="picker"><select data-testid="web-preset" value={selected} onchange={e => choice = e.currentTarget.value}>
                    {#if presets.length !== 1}<option value="">{t('프리셋 선택', 'Choose a preset')}</option>{/if}
                    {#each presets as preset}
                        <option value={preset.id}>{preset.name}</option>
                    {/each}
                </select><ChevronDownIcon size={16}/></span>
            </label>
            <span>{t('답변과 요약에 같은 모델을 써요. 채팅마다 따로 바꿀 수 있어요.', 'Use the same model for replies and summaries. You can change it per chat.')}</span>
            <button data-testid="web-use-preset" disabled={!selected} onclick={useForNewChats}>
                {t('주·보조 모델로 지정', 'Use as main and auxiliary model')}
            </button>
        </div>
    {:else if main}
        <div class="confirmed" role="status" data-testid="web-default"><CircleCheckIcon size={16}/>
            <span>{t('새 대화의 주 모델', 'Main model for new chats')} · <strong>{main.name}</strong></span>
            {#if simple && uniform && presets.length > 1}
                <button data-testid="web-change-default" onclick={() => { choice = current.main; changing = true }}>{t('바꾸기', 'Change')}</button>
            {/if}
        </div>
    {/if}
    <button data-testid="web-add" onclick={() => addCharacter()}>
        <span class="chip"><UserPlusIcon size={20}/></span>
        <span class="copy"><strong>{language.newUi.addCharacter}</strong>
            <span>{t('캐릭터 카드를 열거나 직접 만들어 보세요.', 'Import a character card or make one here.')}</span>
        </span>
        <ChevronRightIcon size={17}/>
    </button>
</div>

<style>
    .steps { display:flex; flex-direction:column; border-radius:16px; padding:0 15px; color:var(--risu-theme-textcolor); background:linear-gradient(125deg, #cb295011, transparent), color-mix(in srgb,currentColor 3%,transparent); border:1px solid color-mix(in srgb,currentColor 14%,transparent); margin:2px 0 }
    .steps button { display:flex; align-items:center; text-align:left; width:100%; padding:17px 0; gap:12px; cursor:pointer; font-size:.93rem; line-height:1.5; word-break:keep-all; overflow-wrap:anywhere }
    .binding, .binding label { display:grid; gap:8px; grid-template-columns:minmax(0,1fr) }
    .binding { padding:13px; margin-bottom:14px; background:var(--risu-theme-bgcolor); border-radius:12px; font-size:.85rem; line-height:1.5 }
    .binding label { font-weight:650 }
    .binding > span { color:color-mix(in srgb,var(--risu-theme-textcolor2) 54%,currentColor); font-size:.8rem }
    .picker { position:relative; min-width:0 }
    .picker :global(svg) { pointer-events:none; position:absolute; right:12px; top:50%; transform:translateY(-50%) }
    .binding select { appearance:none; -webkit-appearance:none; font-size:16px; border:1px solid color-mix(in srgb,currentColor 20%,transparent); border-radius:9px; min-height:44px; padding:5px 34px 5px 10px; width:100%; color:var(--risu-theme-textcolor); background-color:var(--risu-theme-darkbg); text-overflow:ellipsis }
    .steps .binding button { padding:8px; min-height:44px; justify-content:center; font-weight:650; color:#fff; border-radius:9px; text-align:center; font-size:.86rem; background:#b42348 }
    .steps .binding button:disabled { cursor:default; opacity:.55 }
    .confirmed { display:flex; align-items:center; gap:8px; margin-bottom:14px; font-size:.83rem; color:var(--risu-theme-textcolor); overflow-wrap:anywhere }
    .steps .confirmed button { margin-left:auto; min-height:44px; flex:none; width:auto; padding:4px 6px; text-decoration:underline; text-underline-offset:4px }
    .confirmed :global(svg) { flex:none; color:color-mix(in srgb,#16aa80 75%,currentColor) }
    .steps > button:last-child { border-top:1px solid color-mix(in srgb,currentColor 12%,transparent) }
    .chip { display:grid; place-items:center; flex:none; height:39px; width:39px; border-radius:12px; color:white; background:#b42348 }
    button:hover .chip { background:#a51c40 }
    .copy { display:grid; gap:4px; flex:1 }
    .copy > span { font-size:.82rem; color:color-mix(in srgb,var(--risu-theme-textcolor2) 54%,currentColor) }
</style>
