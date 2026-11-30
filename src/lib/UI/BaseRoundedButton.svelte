<script lang="ts">
  interface Props {
    isDisabled?: boolean;
    onClick: (e: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
    /** Set when the button opens a popup menu. */
    menu?: boolean;
    expanded?: boolean;
    label?: string;
    children?: import('svelte').Snippet;
  }

  let { isDisabled = false, onClick, children, menu = false, expanded = false, label }: Props = $props();
</script>

<button
  disabled={isDisabled}
  onclick={onClick}
  aria-haspopup={menu ? 'menu' : undefined}
  aria-expanded={menu ? expanded : undefined}
  aria-label={label}
  data-rail-add-menu={menu ? '' : undefined}
  class="flex h-[56px] w-[56px] cursor-pointer select-none items-center justify-center
   transition-colors rounded-full
   border border-textcolor2 text-gray-300
   hover:border-gray-300 
   {isDisabled ? 'cursor-not-allowed!' : ''}"
>
  {@render children?.()}
</button>
