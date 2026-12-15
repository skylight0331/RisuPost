<script lang="ts">
    import { Dialog } from 'bits-ui'
    import { BotIcon, BookOpenIcon, ImageIcon, XIcon } from '@lucide/svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { activeTools, closeWarning } from 'src/ts/postTools/activity'
    import { requestPostClose, closePostPanel, type PostPanel, type PostTab } from 'src/ts/postTools/panel'
    import RenderBoundary from '../UI/RenderGuard/RenderBoundary.svelte'
    import './postTools.css'

    let { initial }: { initial: PostPanel } = $props()
    const ko = $derived(DBState.db.language === 'ko')
    const char = $derived(DBState.db.characters[$selectedCharID])
    const chat = $derived(char?.chats?.[char.chatPage])
    const ready = $derived(!!chat && !chat._placeholder)
    let tab = $state<PostTab>('assistant')
    let visited = $state<Partial<Record<PostTab, boolean>>>({})
    let illustration = $state('')
    const items = $derived([
        { value: 'assistant' as const, icon: BotIcon, name: ko ? 'AI 도우미' : 'Assistant' },
        { value: 'memory' as const, icon: BookOpenIcon, name: 'PostMemory' },
        { value: 'illustration' as const, icon: ImageIcon, name: ko ? '삽화' : 'Illustrate' },
    ])
    function pick(next: PostTab, prompt?: string) {
        if (next === 'illustration' && prompt) illustration = prompt
        tab = next
        visited[next] = true
    }
    $effect(() => { pick(initial.tab, initial.prompt) })
    const error = $derived(ko ? '화면을 불러오지 못했습니다. 닫고 다시 열어 주세요.' : 'Could not load this view. Close and reopen to retry.')
</script>

<Dialog.Root open={true} onOpenChange={open => { if (!open) requestPostClose() }}>
    <Dialog.Portal>
        <Dialog.Overlay class="rp-tools-dim" />
        <Dialog.Content class="rp-tools" interactOutsideBehavior="ignore" aria-describedby={undefined}
            onEscapeKeydown={e => { e.preventDefault(); requestPostClose() }}>
            <header class="rp-head">
                <Dialog.Title>{char?.name || (ko ? 'AI 도우미' : 'Assistant')}</Dialog.Title>
                {#if chat?.name}<span>{chat.name}</span>{/if}
                <button onclick={requestPostClose} class="rp-icon" aria-label={ko ? '닫기' : 'Close'}><XIcon size={19} /></button>
            </header>
            {#if ready && tab !== 'offline'}
            <nav class="rp-tabs" aria-label={ko ? '채팅 도구' : 'Chat tools'}>
                {#each items as item}
                    <button type="button" aria-busy={$activeTools.has(item.value)} aria-pressed={tab === item.value}
                        onclick={() => pick(item.value)}>
                        <item.icon size={17} /><span>{item.name}</span>
                    </button>
                {/each}
            </nav>
            {/if}
            {#if $closeWarning}
                <div class="rp-hint rp-row" role="alert">
                    {#if tab === 'offline'}
                        <span class="rp-grow">{ko ? '대화를 옮기고 있습니다. 창을 닫으면 결과를 확인할 수 없습니다.' : 'A transfer is in progress. Closing will dismiss its result.'}</span>
                    {:else}
                    <span class="rp-grow">{ko ? '처리 중인 요청이 있습니다. 창을 닫으면 결과를 받지 못하며 이미 보낸 요청은 과금될 수 있습니다.' : 'A request is running. Closing discards its result. Submitted requests may still incur charges.'}</span>
                    {/if}
                    <button class="rp-primary" onclick={() => closeWarning.set(false)}>{ko ? '계속 기다리기' : 'Keep open'}</button>
                    <button onclick={() => closePostPanel(true)}>{ko ? '중지하고 닫기' : 'Stop and close'}</button>
                </div>
            {/if}
            {#key JSON.stringify([char?.chaId, chat?.id])}
                {#if tab === 'offline' && ready}
                    <section class="rp-panel">
                        <RenderBoundary where="dialog">
                            {#await import('./OfflineChat.svelte')}
                                <p class="rp-muted" role="status">{ko ? '이어가기 준비 중…' : 'Preparing transfer…'}</p>
                            {:then m}
                                <m.default {char} {chat} {ko} />
                            {:catch}<p role="alert">{error}</p>{/await}
                        </RenderBoundary>
                    </section>
                {/if}
                {#if visited.assistant}
                    <section hidden={tab !== 'assistant'} class="rp-panel">
                        <RenderBoundary where="dialog">
                            {#await import('./Assistant.svelte')}
                                <p class="rp-muted" role="status">{ko ? '도우미 여는 중…' : 'Opening assistant…'}</p>
                            {:then m}
                                <m.default {char} {chat} {ko} {pick} prompt={initial.prompt} />
                            {:catch}<p role="alert">{error}</p>{/await}
                        </RenderBoundary>
                    </section>
                {/if}
                {#if visited.memory && ready}
                    <section hidden={tab !== 'memory'} class="rp-panel">
                        <RenderBoundary where="dialog">
                            {#await import('./MemoryNotebook.svelte')}
                                <p class="rp-muted" role="status">{ko ? '기억 여는 중…' : 'Opening memories…'}</p>
                            {:then m}
                                <m.default {char} {chat} {ko} visible={tab === 'memory'} turn={initial.tab === 'memory' ? initial.turn : undefined} />
                            {:catch}<p role="alert">{error}</p>{/await}
                        </RenderBoundary>
                    </section>
                {/if}
                {#if visited.illustration && ready}
                    <section hidden={tab !== 'illustration'} class="rp-panel rp-art-panel">
                        <RenderBoundary where="dialog">
                            {#await import('./Illustrations.svelte')}
                                <p class="rp-muted" role="status">{ko ? '삽화 여는 중…' : 'Opening illustrations…'}</p>
                            {:then m}
                                <m.default {char} {chat} {ko} turn={initial.turn} prompt={illustration} />
                            {:catch}<p role="alert">{error}</p>{/await}
                        </RenderBoundary>
                    </section>
                {/if}
            {/key}
        </Dialog.Content>
    </Dialog.Portal>
</Dialog.Root>
