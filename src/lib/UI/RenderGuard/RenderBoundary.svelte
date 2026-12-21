<script lang="ts">
    // Keeps a render error inside this part of the screen (renderGuard.ts has
    // why): the part is replaced by a small notice with "try again", the
    // error goes to the system logs, and the rest of the app keeps updating.
    //
    // autoRetry: errors that last a moment (a value read in the frame a
    // character is deselected or removed) draw the part again on their own
    // after retryDelayMs, quietly. Only when it fails again within stableMs
    // of a retry, more than autoRetry times in a row, does the notice stay.
    //
    // resetKey: what the part shows (the selected character and chat, the
    // settings page). When it changes, a failed part is drawn again at once,
    // with its redraws counted from zero: moving to another chat never keeps
    // the notice of the last one.
    import { onDestroy, untrack, type Snippet } from 'svelte'
    import { language } from 'src/lang'
    import { reportRenderError } from './renderGuard'
    import { enterSafeMode, isSafeModeBoot } from 'src/ts/plugins/safeMode'

    interface Props {
        children: Snippet
        /** Names the part in the log ('chat-message', 'dialog', …). */
        where: string
        /** Text the user can open instead (a message's source). */
        raw?: string
        /** 'inline' stays in place; 'floating' shows at the bottom of the window. */
        variant?: 'inline' | 'floating'
        /** Quiet redraws before the notice stays (0: show it at once). */
        autoRetry?: number
        retryDelayMs?: number
        /** A failure this long after the last redraw starts the count over. */
        stableMs?: number
        /** The notice stays (no quiet redraw left): e.g. answer a waiting promise. */
        onfail?: (error: unknown) => void
        /** The floating notice was dismissed: e.g. remove what was opened. */
        ondismiss?: () => void
        /** A change draws a failed part again (see above). */
        resetKey?: unknown
    }

    let { children, where, raw = '', variant = 'inline', autoRetry = 0, retryDelayMs = 250, stableMs = 5000, onfail, ondismiss, resetKey }: Props = $props()
    let dismissed = $state(false)
    /** An automatic redraw is pending: show nothing in the meantime (no flicker of the notice). */
    let retrying = $state(false)

    let retriesUsed = 0
    let lastResetAt = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    /** The failed part's reset, until it is drawn again. */
    let failedReset: (() => void) | null = null

    function redraw(reset: () => void, fresh: boolean) {
        if (timer !== null) clearTimeout(timer)
        timer = null
        failedReset = null
        if (fresh) retriesUsed = 0
        lastResetAt = Date.now()
        retrying = false
        dismissed = false
        reset()
    }

    let seenKey = untrack(() => resetKey)
    $effect(() => {
        const key = resetKey
        if (Object.is(key, seenKey)) return
        seenKey = key
        const reset = failedReset
        if (reset) untrack(() => redraw(reset, true))
    })

    function onerror(error: unknown, reset: () => void) {
        dismissed = false
        failedReset = reset
        reportRenderError(where, error)
        const now = Date.now()
        if (now - lastResetAt > stableMs) retriesUsed = 0
        if (retriesUsed < autoRetry) {
            retriesUsed++
            retrying = true
            if (timer !== null) clearTimeout(timer)
            timer = setTimeout(() => redraw(reset, false), retryDelayMs)
        } else {
            retrying = false
            try { onfail?.(error) } catch (e) { reportRenderError(where, e) }
        }
    }

    function retryByHand(reset: () => void) {
        // A press is a fresh start: the automatic redraws are available again.
        redraw(reset, true)
    }

    onDestroy(() => {
        if (timer !== null) clearTimeout(timer)
        timer = null
    })
</script>

<svelte:boundary {onerror}>
    {@render children()}

    {#snippet failed(_error, reset)}
        {#if !dismissed && !retrying}
            <div role="alert" data-render-guard={where}
                class={variant === 'floating'
                    ? 'fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] pointer-events-auto max-w-[90vw] rounded-md border border-darkborderc bg-darkbg text-textcolor shadow-lg px-3 py-2 text-sm'
                    : 'pointer-events-auto my-1 rounded-md border border-darkborderc text-textcolor2 px-3 py-2 text-sm'}>
                <div class="flex flex-wrap items-center gap-2">
                    <span>{language.renderGuard.failed}</span>
                    <button type="button" class="underline hover:text-textcolor" onclick={() => retryByHand(reset)}>{language.renderGuard.retry}</button>
                    {#if !isSafeModeBoot()}
                        <button type="button" class="underline text-amber-400 hover:text-amber-300" onclick={() => void enterSafeMode()}>안전모드로 다시 열기</button>
                    {/if}
                    {#if variant === 'floating'}
                        <button type="button" class="underline hover:text-textcolor" onclick={() => { dismissed = true; try { ondismiss?.() } catch (e) { reportRenderError(where, e) } }}>{language.renderGuard.dismiss}</button>
                    {/if}
                </div>
                {#if raw}
                    <details class="mt-1">
                        <summary class="cursor-pointer select-none">{language.renderGuard.showRaw}</summary>
                        <pre class="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{raw}</pre>
                    </details>
                {/if}
            </div>
        {/if}
    {/snippet}
</svelte:boundary>
