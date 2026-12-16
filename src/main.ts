import { standaloneWeb } from './ts/web/standalone'
import "./ts/polyfill";
import "core-js/actual"
import "./ts/log-capture"
import "./ts/storage/database.svelte"
import App from "./App.svelte";
import { loadData } from "./ts/bootstrap";
import { initHotkey } from "./ts/hotkey";
import { initScrollbarAutoHide } from "./ts/gui/scrollbarAutoHide";
import { preLoadCheck } from "./preload";
import { mount } from "svelte";

window.addEventListener('vite:preloadError', (event) => {
    console.error("Chunk load error detected:", event);
    alert("The server has been updated or the network connection has been lost. Please refresh the page.");
});

preLoadCheck()
let app = mount(App, {
    target: document.getElementById("app"),
});
loadData()
initHotkey()
initScrollbarAutoHide()
if (import.meta.env.VITE_RISUPOST_TEST_HOOKS === '1') void import("./ts/testHooks")
document.getElementById('preloading').remove()

// Two Google Fonts display faces upstream linked in index.html (for a thanks
// page that is gone). Nothing in the app names them, but user CSS in cards may,
// so they stay - linked after the first frame instead of as a render-blocking
// stylesheet, so start-up never waits on (or fails offline for) Google.
if (!standaloneWeb) requestAnimationFrame(() => setTimeout(() => {
    const fonts = document.createElement('link')
    fonts.rel = 'stylesheet'
    fonts.href = 'https://fonts.googleapis.com/css2?family=Tilt+Prism&family=Yellowtail&display=swap'
    document.head.appendChild(fonts)
}, 0))

export default app;