import { synthesize } from './foley'
import { VoicePlayer, type GetSpeech } from './voice'
import { narrativeText } from './narrative'
import type { Scene } from './pixel/catalog'
import type { AudioBus, Artist, Playbook, StageSettings } from './stageSettings'
import type { StageOverride } from './novel'
export const soundKinds = {
    key: ['타이핑', 'Typewriter'],
    fx: ['효과음', 'Foley'],
    room: ['환경음', 'Ambience'],
    entry: ['등장음', 'Entrance'],
    skill: ['스킬', 'Skill']
}
export function atmosphere(scene: Scene | undefined, cfg: StageSettings) {
    if (cfg.ambience !== 'auto') return cfg.ambience
    if (!scene) return 'hush'
    if (['storm', 'downpour', 'blizzard'].includes(scene.weather)) return 'downpour'
    if (['rain', 'drizzle', 'sleet'].includes(scene.weather)) return 'drizzle'
    if (/harbor|lake|ocean|beach|pier|sea|coast|(?:^|-)port\b|boat|shore/.test(scene.place)) return 'wave'
    if (/roof|peak|snow|forest|park|field|hill|bridge/.test(scene.place) || scene.weather === 'wind') return 'wind'
    return 'hush'
}
export function cueSound(text: string): StageOverride['sound'] {
    if (/발소리|걸음|또각|발자국|footstep/i.test(text)) return 'step'
    if (/문을 [닫열]|문이 (?:열|닫)|쾅|door (?:shut|open|close)/i.test(text)) return 'door'
    if (/종소리|종이 울|초인종|bell rings/i.test(text)) return 'bell'
    if (/편지를|종이를|쪽지|바스락|paper rustl/i.test(text)) return 'paper'
    if (/충돌|폭발|부딪|crash|bang/i.test(text)) return 'hit'
    return 'none'
}
export function speakerPitch(conf: StageSettings, who: string, person: Artist = {}) {
    if (person.pitch) return person.pitch
    const hash = Array.from(who).reduce((a, c) => (a * 31 + c.codePointAt(0)) % 173, 0)
    return conf.pitch * (who && conf.perSpeaker ? 0.84 + hash / 530 : 1)
}
export function availableVoices() {
    if (typeof speechSynthesis === 'undefined') return []
    return speechSynthesis.getVoices().filter((v) => v.localService)
}
export function speechText(raw: string) {
    return narrativeText(raw)
        .replace(/[*「」『』“”"]/g, '')
        .trim()
}

export type Effect = NonNullable<StageOverride['sound']>
type Ambience = ReturnType<typeof atmosphere>
/** Device-only sound effects. AudioContext creation is lazy and all buses
 * default to silent. One owner per stage, torn down on room changes. */
export class StageSound {
    private ctx: AudioContext
    private root: GainNode
    private pending = 0
    private nodes = new Set<AudioScheduledSourceNode>()
    private ambient: AudioBufferSourceNode
    private loop: GainNode
    private current = ''
    private keyTime = 0
    private foley = new Map<Effect, AudioBuffer>()
    private files = new Map<string, Promise<AudioBuffer>>()
    private stream = new VoicePlayer()
    private utterance: SpeechSynthesisUtterance
    private ttsTimer: ReturnType<typeof setTimeout>
    private ready(conf: StageSettings) {
        if (!globalThis.AudioContext || !conf.master) return false
        try {
            if (!this.ctx) {
                this.ctx = new AudioContext()
                this.root = this.ctx.createGain()
                this.root.connect(this.ctx.destination)
            }
            this.root.gain.value = conf.master / 100
            if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
            return true
        } catch {
            return false
        }
    }
    activate(config: StageSettings) {
        if (config.tts || config.key || config.room || config.fx || config.skill || config.entry) this.ready(config)
    }
    private register(src: AudioScheduledSourceNode, gain: GainNode) {
        this.nodes.add(src)
        src.onended = () => {
            this.nodes.delete(src)
            src.disconnect()
            gain.disconnect()
        }
    }
    private async clip(file: string) {
        if (!file?.startsWith('data:audio/')) return
        if (!this.files.has(file)) {
            if (this.files.size > 8) this.files.clear()
            const binary = atob(file.slice(file.indexOf(',') + 1))
            const bytes = new Uint8Array(binary.length)
            for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
            this.files.set(file, this.ctx.decodeAudioData(bytes.buffer))
        }
        return this.files.get(file)
    }
    private noise(seconds: number, kind: Ambience | 'dry') {
        const ctx = this.ctx,
            buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate)
        const data = buffer.getChannelData(0)
        let smooth = 0
        const factor = { drizzle: 0.56, downpour: 0.28, wind: 0.022, wave: 0.055, hush: 0.08, dry: 0.83 }[kind]
        let seed = 5138
        for (let i = 0; i < data.length; i++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) | 0
            const random = seed / 2147483648
            smooth += factor * (random - smooth)
            const t = i / data.length
            let curve =
                kind === 'wave'
                    ? 0.56 + 0.32 * Math.sin(t * Math.PI * 4) + 0.12 * Math.sin(t * Math.PI * 6)
                    : kind === 'wind'
                      ? 0.74 + 0.2 * Math.cos(Math.PI * t * 2)
                      : 1
            if (kind !== 'dry') curve *= Math.min(1, i / 180, (data.length - i) / 180)
            data[i] = smooth * curve * (factor < 0.1 ? 2.1 : 0.76)
        }
        return buffer
    }
    async effect(
        bus: Exclude<AudioBus, 'room'>,
        config: StageSettings,
        book: Playbook,
        detail: Effect = 'message',
        who = '',
        profile: Artist = {},
        test = false
    ) {
        const level = (test ? Math.max(35, config[bus]) : config[bus]) / 100
        if (detail === 'none' || !level || !this.ready(config) || this.nodes.size > 18) return
        if (bus === 'key' && !test) {
            const t = performance.now()
            if (t - this.keyTime < config.gap) return
            this.keyTime = t
        }
        const ticket = this.pending,
            ctx = this.ctx,
            g = ctx.createGain(),
            file = (bus === 'fx' && book.audio?.[`fx-${detail}`]?.url) || book.audio?.[bus]?.url
        const key = bus === 'key',
            skill = bus === 'skill',
            foley = bus === 'fx' && !file,
            notification = detail === 'message' || detail === 'bell'
        const pitched = key || notification || skill || detail === 'spark'
        const span = key
            ? 0.048
            : skill
              ? 0.52
              : bus === 'entry'
                ? 0.34
                : notification
                  ? 0.24
                  : detail === 'door'
                    ? 0.23
                    : detail === 'paper'
                      ? 0.25
                      : 0.15
        const gain = level * (key ? 0.13 : notification ? 0.18 : 0.34)
        let src: AudioBufferSourceNode | OscillatorNode
        if (file) {
            const buffer = await this.clip(file)
            if (!buffer || ticket !== this.pending) return
            const playback = ctx.createBufferSource()
            playback.buffer = buffer
            src = playback
        } else if (foley) {
            if (!this.foley.has(detail)) {
                const data = synthesize(detail, ctx.sampleRate)
                if (!data.length) return
                const clip = ctx.createBuffer(1, data.length, ctx.sampleRate)
                clip.getChannelData(0).set(data)
                this.foley.set(detail, clip)
            }
            const hit = ctx.createBufferSource()
            hit.buffer = this.foley.get(detail)
            src = hit
        } else if (pitched) {
            const wave = ctx.createOscillator()
            wave.type = key ? (profile.wave ?? config.wave) : skill ? 'triangle' : 'sine'
            const pitch = key
                ? speakerPitch(config, who, profile)
                : skill
                  ? 335
                  : detail === 'message'
                    ? 825
                    : detail === 'bell'
                      ? 1240
                      : 1050
            wave.frequency.setValueAtTime(pitch, ctx.currentTime)
            wave.frequency.exponentialRampToValueAtTime(
                pitch * (key ? 0.77 : skill ? 2.3 : notification ? 0.97 : 0.26),
                ctx.currentTime + span
            )
            src = wave
        } else {
            const thud = ctx.createBufferSource()
            thud.buffer = this.noise(
                span,
                detail === 'door' || detail === 'hit' ? 'wind' : detail === 'step' ? 'wave' : 'dry'
            )
            src = thud
        }
        const now = ctx.currentTime
        if (file || foley) g.gain.value = level * (file ? 0.65 : 0.46)
        else {
            g.gain.setValueAtTime(0.0001, now)
            g.gain.linearRampToValueAtTime(gain, now + (key ? 0.003 : 0.012))
            g.gain.exponentialRampToValueAtTime(0.0001, now + span)
        }
        src.connect(g)
        g.connect(this.root)
        this.register(src, g)
        src.start(now)
        if (!foley) src.stop(now + (file ? (key ? 0.17 : 10) : span + 0.03))
    }
    async background(config: StageSettings, book: Playbook, kind: Ambience, test = false) {
        const gain = (test ? Math.max(24, config.room) : config.room) / 100
        if (!gain || !config.master) {
            this.silenceRoom()
            return
        }
        if (!this.ready(config)) return
        const url = book.audio?.[`room-${kind}`]?.url ?? book.audio?.room?.url
        const key = kind + '|' + (url ?? '')
        if (!test && key === this.current && this.loop) {
            this.loop.gain.setTargetAtTime(gain * (url ? 0.5 : 0.23), this.ctx.currentTime, 0.15)
            return
        }
        this.silenceRoom()
        this.current = key
        const ctx = this.ctx,
            b = ctx.createBufferSource(),
            g = ctx.createGain(),
            ticket = this.pending
        b.buffer = url ? await this.clip(url) : this.noise(7, kind)
        if (!b.buffer || this.current !== key || ticket !== this.pending) return
        b.loop = true
        g.gain.value = 0.001
        g.gain.setTargetAtTime(gain * (url ? 0.5 : 0.23), ctx.currentTime, 0.22)
        b.connect(g)
        g.connect(this.root)
        this.register(b, g)
        this.ambient = b
        this.loop = g
        b.start()
        if (test) {
            b.stop(ctx.currentTime + 2.4)
            this.current = ''
        }
    }
    silenceRoom() {
        this.current = ''
        if (this.ambient) {
            this.loop?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.035)
            this.ambient.stop(this.ctx.currentTime + 0.1)
            this.ambient = undefined
            this.loop = undefined
        }
    }
    voice(raw: string, config: StageSettings, voice: string, done: (ok: boolean) => void) {
        this.stopVoice()
        const text = speechText(raw)
        const voices = availableVoices()
        if (!voices.length || !text || !config.master || !config.ttsVolume) {
            done(false)
            return
        }
        // Only installed local voices are selectable. A missing voice should
        // never cause implicit fallback to a network-backed provider.
        const lang = /[가-힣]/.test(text)
            ? 'ko'
            : /[ぁ-んァ-ン]/.test(text)
              ? 'ja'
              : /[\u4e00-\u9fff]/.test(text)
                ? 'zh'
                : 'en'
        const selected = voices.find((v) => v.voiceURI === voice) ?? voices.find((v) => v.lang.startsWith(lang))
        if (!selected) {
            done(false)
            return
        }
        const line = (this.utterance = new SpeechSynthesisUtterance(text))
        line.voice = selected
        line.lang = selected.lang
        line.rate = config.ttsPace / 100
        line.volume = (config.ttsVolume * config.master) / 10000
        const end = (ok: boolean) => {
            if (line !== this.utterance) return
            this.utterance = undefined
            clearTimeout(this.ttsTimer)
            done(ok)
        }
        line.onend = () => end(true)
        line.onerror = () => end(false)
        this.ttsTimer = setTimeout(
            () => {
                end(false)
                speechSynthesis.cancel()
            },
            Math.max(16000, (text.length * 440) / line.rate)
        )
        try {
            speechSynthesis.speak(line)
        } catch {
            end(false)
        }
    }
    characterVoice(key: string, load: GetSpeech, config: StageSettings, done: (ok: boolean) => void) {
        this.stopVoice()
        if (!config.master || !config.ttsVolume) {
            done(true)
            return
        }
        if (!this.ready(config)) {
            done(false)
            return
        }
        this.stream.play(this.ctx, this.root, key, load, config.ttsPace / 100, config.ttsVolume / 100, done)
    }
    stopVoice() {
        this.stream.stop()
        clearTimeout(this.ttsTimer)
        if (this.utterance) {
            this.utterance = undefined
            speechSynthesis.cancel()
        }
    }
    suspend() {
        this.pending++
        this.silenceRoom()
        this.stopVoice()
        for (const src of this.nodes) {
            try {
                src.stop()
            } catch {
                /* already stopped */
            }
        }
    }
    dispose() {
        this.suspend()
        this.files.clear()
        this.stream.dispose()
        if (this.ctx) void this.ctx.close().catch(() => {})
    }
}
