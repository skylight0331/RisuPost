// An <audio>/<video> that leaves the page must also stop downloading (0.8.3).
//
// The app server answers asset requests without Range support, so a media
// element streams its whole file over one of the browser's six connections to
// the server. A removed element is paused but Chromium keeps its download
// going: measured with a 35 MB asset, after leaving a chat with six such tags
// four requests stayed open for over 100 s, and after a few visits every
// request to the server (saves, sends, opening chats, lazily loaded code)
// queued behind them for tens of seconds. Emptying the element's source and
// calling load() aborts the download at once.
//
// Only elements that are no longer in the document when the mutation is
// handled are touched: one moved elsewhere in the same task is connected
// again by then and keeps playing.

const MEDIA = 'audio, video'

/** Stops a detached media element's download. */
export function releaseMediaElement(el: HTMLMediaElement): void {
    if (el.isConnected) return
    try {
        el.pause()
        el.removeAttribute('src')
        for (const source of el.querySelectorAll('source')) source.removeAttribute('src')
        el.load()
    } catch {
        // A half-torn-down element: nothing more to stop.
    }
}

/** For each node a MutationObserver reports removed: release the media elements in it. */
export function releaseRemovedMedia(node: Node): void {
    if (!(node instanceof Element)) return
    if (node instanceof HTMLMediaElement) {
        releaseMediaElement(node)
        return
    }
    for (const el of node.querySelectorAll<HTMLMediaElement>(MEDIA)) releaseMediaElement(el)
}
