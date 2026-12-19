<script lang="ts">
    // What Chats.svelte mounts for each message: the message, inside a render
    // boundary. Every message is a Svelte root of its own (mount()), and with
    // Svelte 5.56.8 a render error in one root froze the roots updated after
    // it, the App root included (src/lib/UI/RenderGuard/renderGuard.ts). Now
    // a message that cannot be drawn shows a notice in its place and the
    // rest of the app keeps going.
    import { untrack, type ComponentProps } from 'svelte'
    import Chat from './Chat.svelte'
    import RenderBoundary from '../UI/RenderGuard/RenderBoundary.svelte'

    type ChatProps = ComponentProps<typeof Chat>
    type StreamingState = Parameters<ReturnType<typeof Chat>['updateStreamingDisplay']>[0]
    type RerollState = Parameters<ReturnType<typeof Chat>['updateRerollTarget']>[0]

    let props: ChatProps = $props()
    let inner = $state.raw<ReturnType<typeof Chat>>()
    // Props are fixed at mount (Chats.svelte); later text arrives through updateStreamingDisplay.
    // Shown by the notice only; no reaction reads it otherwise, so writing
    // it while a reply streams costs nothing.
    let lastRaw = $state.raw<string>(untrack(() => typeof props.rawStreamingText === 'string' ? props.rawStreamingText : (props.message ?? '')))

    // The newest states Chats.svelte handed over. A redraw after a failure
    // ("try again", or the automatic one) builds Chat from the mount-time
    // props again: without these it would show stale controls (a swipe
    // delete on a message that is no longer the last one, which acts on the
    // real last message) or stale streaming text. Plain variables: no
    // reaction reads them.
    let lastStreaming: StreamingState | null = null
    let lastReroll: RerollState | null = null
    /** The Chat instance the saved states were last given to. */
    let appliedTo: ReturnType<typeof Chat> | undefined

    export function updateStreamingDisplay(state: StreamingState) {
        lastStreaming = lastStreaming ? { ...lastStreaming, ...state } : state
        lastRaw = state.rawStreamingText
        inner?.updateStreamingDisplay(state)
    }

    export function updateRerollTarget(state: RerollState) {
        lastReroll = state
        inner?.updateRerollTarget(state)
    }

    // A new Chat instance (after a redraw): give it the newest states.
    $effect.pre(() => {
        const current = inner
        if (!current || current === appliedTo) return
        appliedTo = current
        untrack(() => {
            if (lastStreaming) current.updateStreamingDisplay(lastStreaming)
            if (lastReroll) current.updateRerollTarget(lastReroll)
        })
    })
</script>

<!-- One quiet redraw: a reply streaming in can be unreadable for a moment. -->
<RenderBoundary where="chat-message" raw={lastRaw} autoRetry={1}>
    <Chat {...props} bind:this={inner} />
</RenderBoundary>
