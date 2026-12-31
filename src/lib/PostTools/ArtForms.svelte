<script lang="ts">
    import { v4 } from 'uuid'
    import { CopyPlusIcon, PlusIcon, Trash2Icon, PinIcon } from '@lucide/svelte'
    import {
        baseForm,
        dropForm,
        formOptions,
        maxForms,
        newForm,
        pinWardrobe,
        pinnedWardrobe,
        sameActor,
        wear
    } from 'src/ts/postTools/artForms'
    import type { ScopedCard } from 'src/ts/postTools/artOptions'
    import { gallery } from 'src/ts/postTools/illustrations'
    import { trackChatForSave } from 'src/ts/storage/saveLoop.svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'

    let {
        person = $bindable(),
        char,
        chat,
        ko
    }: { person: ScopedCard; char: character; chat: Chat; ko: boolean } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    let removing = $state(false)
    const forms = $derived(formOptions(person))
    const current = $derived(pinnedWardrobe(person, chat.postArt?.castPins))
    const locked = $derived(
        Array.isArray(chat.postArt?.castPins) &&
            chat.postArt.castPins.some(
                (p) => sameActor(p, person) && p.form === current.form && p.outfit === current.outfit
            )
    )
    const name = (n: string) => n || t('기본 외형', 'Default form')
    function choose(next: ScopedCard) {
        if (next !== person) Object.assign(person, next)
        removing = false
    }
    function add(copy: boolean) {
        choose(newForm(person, v4(), t('외형 ', 'Form ') + (forms.length + 1), copy))
    }
    function pin(value?: ScopedCard) {
        const castPins = pinWardrobe(chat.postArt?.castPins, value ?? person, !!value)
        chat.postArt = { ...chat.postArt, items: gallery(chat), castPins }
        trackChatForSave(char.chaId, chat.id)
    }
</script>

<div class="forms compact-flow">
    <div class="line spread">
        <h4>{t('외형과 옷장', 'Forms & wardrobes')} <span class="num">{forms.length} / {maxForms}</span></h4>
        <div class="line">
            <button class="link" disabled={forms.length >= maxForms} onclick={() => add(false)}
                ><PlusIcon size={14} />{t('외형 추가', 'Add form')}</button
            >
            <button class="link" disabled={forms.length >= maxForms} onclick={() => add(true)}
                ><CopyPlusIcon size={14} />{t('복제', 'Duplicate')}</button
            >
        </div>
    </div>
    {#if forms.length > 1}
        <div class="line">
            {#each forms as form (form.form)}
                <button
                    class:pick={person.form === form.form}
                    aria-pressed={person.form === form.form}
                    onclick={() => choose(wear(person, form.form))}>{name(form.formName)}</button
                >
            {/each}
        </div>
        <div class="line">
            <input
                class="flexible"
                aria-label={t('외형 이름', 'Form name')}
                placeholder={t('기본 외형', 'Default form')}
                maxlength="48"
                bind:value={person.formName}
            />
            {#if person.form !== baseForm}
                <button
                    class="danger ghost"
                    onclick={() => {
                        if (!removing) {
                            removing = true
                            return
                        }
                        if (locked && current.form === person.form) pin()
                        choose(dropForm(person))
                    }}
                    ><Trash2Icon size={14} />{removing
                        ? t('옷장도 함께 삭제', 'Delete with outfits')
                        : t('외형 삭제', 'Delete form')}</button
                >
                {#if removing}<button onclick={() => (removing = false)}>{t('취소', 'Cancel')}</button>{/if}
            {/if}
        </div>
        <small class="sub"
            >{t(
                '선택한 외형이 기본값이에요. 아래 외형 묘사와 옷장은 모습마다 따로 저장해요.',
                'Select the default form. Each has its own appearance prompts and outfits.'
            )}</small
        >
    {/if}
    {#if forms.length > 1 || person.outfits?.length || locked}
        <div class="local">
            <label class="toggle"
                ><input
                    type="checkbox"
                    checked={!!locked}
                    onchange={(e) => pin(e.currentTarget.checked ? person : undefined)}
                /><PinIcon size={13} />{t('이 채팅의 외형과 의상 고정', 'Pin appearance in this chat')}</label
            >
            {#if locked}
                <div class="pair">
                    <select
                        aria-label={t('이 채팅에서 쓸 외형', 'Form for this chat')}
                        value={current.form}
                        onchange={(e) => pin(wear(current, e.currentTarget.value))}
                    >
                        {#each forms as form}<option value={form.form}>{name(form.formName)}</option>{/each}
                    </select>
                    <select
                        aria-label={t('이 채팅에서 쓸 의상', 'Outfit for this chat')}
                        value={current.outfit}
                        onchange={(e) => pin(wear(current, current.form, e.currentTarget.value))}
                    >
                        <option value="">{t('의상 태그 제외', 'No outfit tags')}</option>
                        {#each current.outfits as o, i}<option value={o.id}
                                >{o.name || t('의상 ', 'Outfit ') + (i + 1)}</option
                            >{/each}
                    </select>
                </div>
                <small class="sub"
                    >{t('여기서 고른 조합은 이 채팅에만 적용해요.', 'Selections here affect only this chat.')}</small
                >
            {/if}
        </div>
    {/if}
</div>

<style>
    .forms {
        border-top: 1px solid var(--edge);
        padding-top: 12px;
    }
    .local {
        padding: 10px 12px;
        border-radius: 10px;
        display: grid;
        gap: 7px;
        background: var(--tint);
    }
    .forms button {
        max-width: 100%;
        overflow-wrap: anywhere;
    }
    .local select {
        min-width: 0;
    }
</style>
