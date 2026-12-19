<script lang="ts">
    import { language } from "src/lang";
    import { alertTOS } from "src/ts/alert";
    import { ColorSchemeTypeStore } from "src/ts/gui/colorscheme";
    import mark from '../../Region/mark.svg?inline'
    let { back }: { back?: () => void } = $props()
</script>
<!-- Shown where Realm would load on its own before RisuAI's terms are
     accepted. Accepting flips risuTosAccepted, and the parent swaps in the
     real Realm view. -->
<div class="rr" data-theme={$ColorSchemeTypeStore === 'light' ? 'light' : 'dark'}>
    <div class="rr-hero">
        <h1><img src={mark} alt=""/>RisuRegion</h1>
        <p>{language.risuTosGate}</p>
        <button class="rr-primary" onclick={() => alertTOS()}>{language.risuTosGateButton}</button>
        {#if back}<button class="rr-button" onclick={back}>← RisuPost</button>{/if}
    </div>
</div>

<style>
    .rr-hero { min-height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:20px; text-align:center; background:radial-gradient(ellipse at 50% 45%, rgba(201, 44, 82, 0.16), transparent 64%) }
    .rr h1 { display:flex; align-items:center; gap:10px; margin:0 }
    img { width:1.35em }
    p { max-width:min(340px,88%); text-wrap:balance; line-height:1.7; color:var(--muted) }
</style>
