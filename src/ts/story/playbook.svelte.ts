import { readDevice, writeDevice } from './device'
import type { Artist, MarkStroke, Playbook, StagePatch } from './stageSettings'

export class CastBook {
    data = $state.raw<Playbook>({})
    ready = $state(false)
    failed = $state(false)
    key: string
    private revision = 0
    private timer: ReturnType<typeof setTimeout>
    private dirty = false
    constructor(chaId: string) {
        this.key = 'novel-cast/' + JSON.stringify(chaId)
        void this.open()
    }
    private async open() {
        try {
            const existing = await readDevice<Playbook>(this.key)
            if (existing && typeof existing === 'object') this.data = existing
        } catch {
            this.failed = true
        }
        this.ready = true
    }
    edit(delta: Playbook) {
        if (!this.ready) return
        this.data = { ...this.data, ...delta }
        this.dirty = true
        clearTimeout(this.timer)
        this.timer = setTimeout(() => this.flush(), 260)
    }
    configure(patch: StagePatch) {
        this.edit({ settings: { ...this.data.settings, ...patch } })
    }
    artist(name: string): Artist {
        const artists = this.data.artists
        return artists && Object.hasOwn(artists, name) ? artists[name] : {}
    }
    assign(name: string, patch: Artist | null) {
        const artists = { ...this.data.artists }
        if (patch)
            Object.defineProperty(artists, name, {
                value: { ...this.artist(name), ...patch },
                enumerable: true,
                configurable: true
            })
        else delete artists[name]
        this.edit({ artists })
    }
    mask(key: string, strokes: MarkStroke[]) {
        const masks = { ...this.data.masks }
        if (strokes.length) masks[key] = strokes
        else delete masks[key]
        this.edit({ masks })
    }
    flush() {
        clearTimeout(this.timer)
        if (!this.ready || !this.dirty) return
        const rev = ++this.revision
        this.dirty = false
        void writeDevice(this.key, this.data).then(
            () => {
                if (this.revision === rev) this.failed = false
            },
            () => {
                if (this.revision === rev) {
                    this.failed = true
                    this.dirty = true
                }
            }
        )
    }
}
