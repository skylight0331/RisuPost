// Hidden WebViews need not produce frames. A foreground window can also
// become hidden between scheduling a frame and receiving the callback.
export function afterFirstPaint(): Promise<void> {
    if (document.hidden || typeof requestAnimationFrame !== 'function') return Promise.resolve()
    return new Promise(resolve => {
        let frame: number
        let timer: ReturnType<typeof setTimeout>
        const finish = () => {
            clearTimeout(timer)
            if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
            document.removeEventListener('visibilitychange', onVisibility)
            resolve()
        }
        const onVisibility = () => { if (document.hidden) finish() }
        document.addEventListener('visibilitychange', onVisibility)
        timer = setTimeout(finish, 120)
        frame = requestAnimationFrame(() => {
            clearTimeout(timer)
            timer = setTimeout(finish, 0)
        })
    })
}
