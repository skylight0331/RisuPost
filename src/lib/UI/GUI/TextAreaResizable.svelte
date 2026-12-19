<script lang="ts">
    import { onMount } from 'svelte';
    
    import { DBState } from 'src/ts/stores.svelte';
    import { longpress } from 'src/ts/gui/longtouch';

    let textarea:HTMLElement = $state();
    interface Props {
        value?: string;
        handleLongPress?: any;
        onConfirm?: () => void;
    }

  let { value = $bindable(''), handleLongPress = (e:MouseEvent) => {}, onConfirm }: Props = $props();

    function handleKeyDown(e: KeyboardEvent) {
        if (!onConfirm) return;
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter' && DBState.db.editConfirmWithEnter !== false) {
            if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                onConfirm();
            }
        }
    }

    function resize() {
        if (!textarea) return;
        // The 0px reset briefly shrinks the chat scroller; when the view is near its far end the
        // browser clamps scrollTop and the screen jumps, so put every ancestor's offset back.
        const scrollTops: [HTMLElement, number][] = [];
        for (let el = textarea.parentElement; el; el = el.parentElement) {
            if (el.scrollTop !== 0) scrollTops.push([el, el.scrollTop]);
        }
        const prevTransition = textarea.style.getPropertyValue('transition');
        const prevPriority = textarea.style.getPropertyPriority('transition');
        textarea.style.setProperty('transition', 'none', 'important');
        try {
            textarea.style.height = '0px'; // Reset the textarea height
            textarea.style.height = `calc(${textarea.scrollHeight}px + 1rem)`; // Set the new height
            void textarea.offsetHeight;
        } finally {
            if (prevTransition) textarea.style.setProperty('transition', prevTransition, prevPriority);
            else textarea.style.removeProperty('transition');
        }
        for (const [el, top] of scrollTops) el.scrollTop = top;
    }

    function handleInput() {
        resize();
    }

    onMount(() => {
        resize();
    });
</script>
  
<textarea
    bind:this={textarea}
    oninput={handleInput}
    onkeydown={handleKeyDown}
    use:longpress={handleLongPress}
    bind:value={value}
    class="rounded-md p-2 text-textcolor bg-transparent resize-none overflow-y-hidden border border-darkborderc w-full message-edit-area"
    style:font-size="{0.875 * (DBState.db.zoomsize / 100)}rem"
    style:line-height="{(DBState.db.lineHeight ?? 1.25) * (DBState.db.zoomsize / 100)}rem"
></textarea>