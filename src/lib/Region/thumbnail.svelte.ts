import { readCover } from './thumbnails'

export function localThumbnail(key: () => string | undefined) {
    let src = $state<string>()
    $effect(() => {
        const id = key()
        let active = true
        src = undefined
        if (id) void readCover(id).then(data => {
            if (active && data && /^data:image\/(webp|png);base64,/.test(data)) src = data
        }).catch(() => {})
        return () => { active = false }
    })
    return { get src() { return src } }
}
