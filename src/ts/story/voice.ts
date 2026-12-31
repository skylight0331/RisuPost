import type { character } from '../storage/databaseTypes'

/** Permission is local to the open player. A change of provider, target
 * endpoint, selected voice or character invalidates it. No keys are stored. */
export type ReadingMode = 'character' | 'all'
export type VoiceGrant = { key: string; mode: ReadingMode }
export type VoiceRoute = { key: string; title: string; dialogueOnly: boolean }
export function voiceRoute(person: character, voxUrl = ''): VoiceRoute | undefined {
    if (!person || String(person.type) === 'group') return
    const name = person.ttsMode
    let options: unknown[]
    switch (name) {
        case 'elevenlab':
            options = [person.ttsSpeech]
            break
        case 'openai': {
            const cfg = person.oaiTTSConfig?.enabled ? person.oaiTTSConfig : null
            options = [cfg?.baseURL, cfg?.model, cfg?.voice || person.oaiVoice, cfg?.format]
            break
        }
        case 'novelai':
            options = [person.naittsConfig?.voice, person.naittsConfig?.version]
            break
        case 'VOICEVOX':
            options = [voxUrl, person.ttsSpeech, person.voicevoxConfig]
            break
        case 'vits':
            options = [typeof person.vits === 'string' ? person.vits : person.vits?.id]
            break
        case 'gptsovits':
            options = [person.gptSoVitsConfig?.url, person.gptSoVitsConfig?.ref_audio_data?.assetId]
            break
        case 'fishspeech':
            options = [person.fishSpeechConfig?.model?._id]
            break
        case 'huggingface':
            options = [person.hfTTS?.model, person.hfTTS?.language]
            break
        // The existing device picker is used for Web Speech, including offline devices.
        default:
            return
    }
    const dialogueOnly = !!person.ttsReadOnlyQuoted
    return { key: JSON.stringify([person.chaId, name, options, dialogueOnly]), title: name, dialogueOnly }
}

export function useCharacterVoice(
    grant: VoiceGrant | undefined,
    route: VoiceRoute | undefined,
    actor: string,
    name: string,
    user: boolean
) {
    if (user || !grant || !route || route.key !== grant.key) return false
    if (!actor && route.dialogueOnly) return false
    return grant.mode === 'all' || (!!actor && actor === name)
}

// Do not play the same incoming chat twice. Only the active VN session for
// this exact chat can take responsibility for speaking an incoming reply.
const reading = new Map<string, Set<symbol>>()
export function registerReader(id: string) {
    const token = Symbol()
    const owners = reading.get(id) ?? new Set()
    owners.add(token)
    reading.set(id, owners)
    return () => {
        owners.delete(token)
        if (!owners.size && reading.get(id) === owners) reading.delete(id)
    }
}
export function readingInNovel(id: string) {
    return !!id && reading.has(id)
}

export type VoiceData = { audio: ArrayBuffer; volume: number }
export type GetSpeech = (signal: AbortSignal) => Promise<VoiceData | undefined>

/** Cache only processed bytes in this player. Decoding detaches its input,
 * so always decode a copy. Never persist audio into the chat or a sync. */
export class VoicePlayer {
    private clips = new Map<string, VoiceData>()
    private size = 0
    private ctrl?: AbortController
    private node?: AudioBufferSourceNode
    private timer?: ReturnType<typeof setTimeout>
    private timeout?: ReturnType<typeof setTimeout>
    private remember(key: string, clip: VoiceData) {
        const limit = 24 * 1024 * 1024
        if (clip.audio.byteLength > limit) return
        this.size += clip.audio.byteLength
        this.clips.set(key, clip)
        while (this.clips.size > 40 || this.size > limit) {
            const first = this.clips.keys().next().value
            this.size -= this.clips.get(first).audio.byteLength
            this.clips.delete(first)
        }
    }
    play(
        ctx: AudioContext,
        root: GainNode,
        key: string,
        load: GetSpeech,
        speed: number,
        volume: number,
        done: (ok: boolean) => void
    ) {
        this.stop()
        const ctrl = (this.ctrl = new AbortController())
        const { signal } = ctrl
        const finish = (ok: boolean) => {
            if (ctrl !== this.ctrl) return
            this.stop()
            done(ok)
        }
        const start = async () => {
            try {
                const cached = this.clips.get(key)
                const clip = cached ?? (await load(signal))
                signal.throwIfAborted()
                // A plugin may have handled or intentionally omitted this line.
                if (!clip) {
                    finish(true)
                    return
                }
                const decoded = await ctx.decodeAudioData(clip.audio.slice(0))
                signal.throwIfAborted()
                if (!cached) this.remember(key, clip)
                const node = (this.node = ctx.createBufferSource())
                const gain = ctx.createGain()
                gain.gain.value = volume * clip.volume
                node.buffer = decoded
                node.playbackRate.value = speed
                node.connect(gain)
                gain.connect(root)
                const disconnect = () => {
                    node.disconnect()
                    gain.disconnect()
                }
                signal.addEventListener('abort', disconnect, { once: true })
                node.onended = () => finish(true)
                clearTimeout(this.timeout)
                this.timeout = setTimeout(() => finish(false), Math.max(6000, (decoded.duration * 1000) / speed + 3000))
                node.start()
            } catch {
                finish(false)
            }
        }
        // Paging rapidly must not fire off a paid voice request for every tap.
        this.timeout = setTimeout(() => finish(false), 60000)
        this.timer = setTimeout(() => void start(), this.clips.has(key) ? 0 : 210)
    }
    stop() {
        clearTimeout(this.timer)
        clearTimeout(this.timeout)
        const node = this.node
        this.node = undefined
        const ctrl = this.ctrl
        this.ctrl = undefined
        if (node) {
            node.onended = null
            try {
                node.stop()
            } catch {
                /* already ended */
            }
        }
        ctrl?.abort()
    }
    dispose() {
        this.stop()
        this.clips.clear()
        this.size = 0
    }
}
