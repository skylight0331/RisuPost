<script lang="ts">
    import { ChevronRightIcon, CpuIcon, UserPlusIcon } from '@lucide/svelte'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { DBState } from 'src/ts/stores.svelte'
    import { addCharacter } from 'src/ts/characters'
    import { language } from 'src/lang'
    const t = (a: string, b: string) => DBState.db.language === 'ko' ? a : b
</script>

<div class="steps">
    <button onclick={() => openSettings(SettingsRoute.ModelPreset)}>
        <span class="chip"><CpuIcon size={20}/></span>
        <span class="copy"><strong>{t('모델 연결', 'Connect a model')}</strong>
            <span>{t('API 키를 등록하고 대화에 쓸 모델을 선택하세요.', 'Add your API key and choose the model to use.')}</span>
        </span>
        <ChevronRightIcon size={17}/>
    </button>
    <button onclick={() => addCharacter()}>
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
    .steps button+button { border-top:1px solid color-mix(in srgb,currentColor 12%,transparent) }
    .chip { display:grid; place-items:center; flex:none; height:39px; width:39px; border-radius:12px; color:white; background:#b42348 }
    button:hover .chip { background:#a51c40 }
    .copy { display:grid; gap:4px; flex:1 }
    .copy > span { font-size:.82rem; color:color-mix(in srgb,var(--risu-theme-textcolor2) 54%,currentColor) }
</style>
