// Browser-native lazy loading can still start dozens of large Realm images at
// once. Observe only this grid's scroll area, with a little space for scrolling.
export function createCoverLoader() {
    let observer: IntersectionObserver | undefined
    const pending = new WeakMap<HTMLImageElement, string>()

    function show(img: HTMLImageElement) {
        const url = pending.get(img)
        if (!url) return
        observer?.unobserve(img)
        pending.delete(img)
        img.src = url
    }

    function cover(img: HTMLImageElement, source: { url: string, eager: boolean }) {
        function update({ url, eager }: typeof source) {
            if (img.getAttribute('src') === url) return
            img.removeAttribute('hidden')
            img.removeAttribute('src')
            pending.set(img, url)
            if (eager || typeof IntersectionObserver === 'undefined') return show(img)
            observer ??= new IntersectionObserver(entries => {
                for (const entry of entries) {
                    if (entry.isIntersecting) show(entry.target as HTMLImageElement)
                }
            }, { root: img.closest('.rr'), rootMargin: '260px 0px' })
            observer.observe(img)
        }
        update(source)
        return {
            update,
            destroy() {
                pending.delete(img)
                observer?.unobserve(img)
            }
        }
    }

    return { cover, disconnect: () => observer?.disconnect() }
}
