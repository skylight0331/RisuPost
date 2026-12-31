<script lang="ts">
    import { PlusIcon, XIcon, ZapIcon, ChevronDownIcon, ChevronUpIcon, Trash2Icon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { filterSlashCommands, type SlashCommandDef } from 'src/ts/chatTools/slashCommands'

    interface QuickReplyItem {
        id: string
        label: string
        text: string
        autoSend?: boolean
    }

    interface Props {
        navigation?: import('svelte').Snippet
        messageInput: string
        onInsert: (text: string, autoSend?: boolean) => void
        onSelectSlash: (cmd: SlashCommandDef) => void
    }

    let { messageInput, onInsert, onSelectSlash, navigation }: Props = $props()

    const STORAGE_KEY = 'risupost:quickReplies'
    const COLLAPSED_KEY = 'risupost:quickRepliesCollapsed'

    const isKo = $derived(DBState.db.language === 'ko')

    function defaultItems(ko: boolean): QuickReplyItem[] {
        if (ko) {
            return [
                { id: 'scene', label: '장면 전환', text: '[OOC: 자연스럽게 다음 장면으로 전환해 줘.]' },
                { id: 'inner', label: '속마음 묘사', text: '[OOC: 상대 캐릭터의 내면 심리와 미세한 표정 변화를 더 자세히 묘사해 줘.]' },
                { id: 'timeskip', label: '시간 경과', text: '*잠시 시간이 흐른 뒤,* ' },
                { id: 'detail', label: '묘사 자세히', text: '[OOC: 주변 분위기와 감각적 디테일을 풍부하게 늘려서 이어서 서술해 줘.]' },
            ]
        }
        return [
            { id: 'scene', label: 'Scene shift', text: '[OOC: Smoothly transition to the next scene.]' },
            { id: 'inner', label: 'Inner thoughts', text: '[OOC: Elaborate more on internal thoughts and subtle expressions.]' },
            { id: 'timeskip', label: 'Time skip', text: '*After a little while,* ' },
            { id: 'detail', label: 'More detail', text: '[OOC: Expand with richer atmosphere and sensory details.]' },
        ]
    }

    function loadItems(): QuickReplyItem[] {
        try {
            const raw = localStorage.getItem(STORAGE_KEY)
            if (!raw) return defaultItems(DBState.db.language === 'ko')
            const parsed = JSON.parse(raw)
            if (Array.isArray(parsed)) return parsed.filter(x => x && typeof x.label === 'string' && typeof x.text === 'string')
        } catch {}
        return defaultItems(DBState.db.language === 'ko')
    }

    let items = $state<QuickReplyItem[]>(loadItems())
    let collapsed = $state((() => {
        try { return localStorage.getItem(COLLAPSED_KEY) === '1' } catch { return false }
    })())
    let adding = $state(false)
    let newLabel = $state('')
    let newText = $state('')
    let newAutoSend = $state(false)

    function saveItems(next: QuickReplyItem[]) {
        items = next
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
    }

    function toggleCollapsed() {
        collapsed = !collapsed
        try { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0') } catch {}
    }

    function addItem() {
        const label = newLabel.trim()
        const text = newText.trim()
        if (!label || !text) return
        saveItems([...items, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label, text, autoSend: newAutoSend }])
        newLabel = ''
        newText = ''
        newAutoSend = false
        adding = false
    }

    function removeItem(id: string) {
        saveItems(items.filter(i => i.id !== id))
    }

    const slashMatches = $derived(filterSlashCommands(messageInput))
</script>

{#if slashMatches.length > 0}
        <div class="mb-1.5 rounded-xl border border-darkborderc bg-bgcolor/95 backdrop-blur shadow-lg overflow-hidden text-xs">
            <div class="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-textcolor2 border-b border-darkborderc/50 bg-darkbg/40">
                {isKo ? '슬래시 명령어' : 'Slash Commands'}
            </div>
            <div class="max-h-44 overflow-y-auto divide-y divide-darkborderc/30">
                {#each slashMatches as cmd (cmd.name)}
                    <button
                        type="button"
                        class="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-primary/15 transition-colors cursor-pointer"
                        onclick={() => onSelectSlash(cmd)}
                    >
                        <span class="font-mono font-semibold text-primary shrink-0">{cmd.usage}</span>
                        <span class="text-textcolor2 truncate">{isKo ? cmd.descKo : cmd.descEn}</span>
                    </button>
                {/each}
            </div>
        </div>
    {/if}

    <div class="mb-1 flex flex-col gap-1">
        <div class="flex items-center min-w-0 w-full">
        <div class="flex items-center min-w-0 flex-1 gap-1 overflow-x-auto no-scrollbar py-0.5">
            <button
                type="button"
                class="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-darkborderc/80 bg-darkbg/60 text-[11px] text-textcolor2 hover:text-textcolor cursor-pointer"
                title={isKo ? '퀵 리플라이 접기/펼치기' : 'Toggle Quick Replies'}
                onclick={toggleCollapsed}
            >
                <ZapIcon size={11} class="text-primary" />
                {#if collapsed}<ChevronUpIcon size={11} />{:else}<ChevronDownIcon size={11} />{/if}
            </button>
            {#if !collapsed}
                {#each items as item (item.id)}
                    <div class="shrink-0 inline-flex items-center rounded-full border border-darkborderc/80 bg-darkbg/60 hover:border-primary/60 transition-colors group">
                        <button
                            type="button"
                            class="px-2.5 py-0.5 text-[11px] text-textcolor hover:text-primary cursor-pointer whitespace-nowrap"
                            title={item.text}
                            onclick={() => onInsert(item.text, item.autoSend)}
                        >
                            {item.label}{item.autoSend ? ' ↵' : ''}
                        </button>
                        {#if adding}
                            <button
                                type="button"
                                class="pr-1.5 text-textcolor2 hover:text-red-400 cursor-pointer"
                                title={isKo ? '삭제' : 'Delete'}
                                onclick={() => removeItem(item.id)}
                            >
                                <Trash2Icon size={11} />
                            </button>
                        {/if}
                    </div>
                {/each}
                <button
                    type="button"
                    class="shrink-0 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full border border-dashed border-darkborderc text-[11px] text-textcolor2 hover:text-textcolor hover:border-primary/60 cursor-pointer"
                    title={isKo ? '스니펫 추가 · 편집' : 'Add or manage snippets'}
                    onclick={() => { adding = !adding }}
                >
                    {#if adding}<XIcon size={11} />{:else}<PlusIcon size={11} />{/if}
                </button>
            {/if}
        </div>
        {@render navigation?.()}
        </div>

        {#if !collapsed && adding}
            <div class="rounded-xl border border-darkborderc bg-darkbg/90 p-2.5 flex flex-col gap-1.5 text-xs">
                <div class="flex items-center gap-1.5">
                    <input
                        type="text"
                        bind:value={newLabel}
                        placeholder={isKo ? '버튼 이름 (예: 속마음)' : 'Label (e.g. Inner thought)'}
                        class="w-36 px-2 py-1 rounded-md border border-darkborderc bg-bgcolor text-textcolor text-xs outline-hidden focus:border-primary"
                    />
                    <input
                        type="text"
                        bind:value={newText}
                        placeholder={isKo ? '입력창에 삽입할 문구…' : 'Snippet text to insert…'}
                        class="flex-1 min-w-0 px-2 py-1 rounded-md border border-darkborderc bg-bgcolor text-textcolor text-xs outline-hidden focus:border-primary"
                        onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addItem() } }}
                    />
                    <label class="inline-flex items-center gap-1 text-[11px] text-textcolor2 shrink-0 cursor-pointer select-none">
                        <input type="checkbox" bind:checked={newAutoSend} />
                        <span>{isKo ? '즉시전송' : 'Auto-send'}</span>
                    </label>
                    <button
                        type="button"
                        class="px-2.5 py-1 rounded-md bg-primary text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                        disabled={!newLabel.trim() || !newText.trim()}
                        onclick={addItem}
                    >
                        {isKo ? '추가' : 'Add'}
                    </button>
                </div>
            </div>
        {/if}
    </div>
