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
    if (!text) return 'none'
    if (/(?:천둥|벼락|낙뢰|우르릉|번개[가이]? (?:치|내리)|thunder|lightning strike)/i.test(text)) return 'thunder'
    if (/(?:총성|총소리|방아쇠|탕!|탕탕|발포|gunshot|shot fired|pistol shot|rifle shot)/i.test(text)) return 'gunshot'
    if (/(?:칼[을이]? 부딪|검[을이]? 맞대|챙!|챙강|쇠 부딪|검극|sword clash|blades? clash|clang)/i.test(text))
        return 'sword'
    if (/(?:서걱|베어 ?냈|참격|검기|칼날이 스|휘둘러 베|slash(?:ed|es|ing)?\b)/i.test(text)) return 'slash'
    if (
        /(?:쨍그랑|와장창|(?:유리|유리창|유리잔|창문|거울|컵|접시)[이가]? (?:깨|산산조각|박살)|glass (?:shatter|break|broke|smash))/i.test(
            text
        )
    )
        return 'glass'
    if (/(?:노크|똑똑|두드렸|두드리는 소리|knock(?:ed|ing|s)? (?:on|at) (?:the )?door)/i.test(text)) return 'knock'
    if (
        /(?:찰칵|잠금|자물쇠|열쇠[를로]? (?:돌|잠|열)|도어락|lock(?:ed|ing)? (?:the )?door|click of a lock|latch)/i.test(
            text
        )
    )
        return 'lock'
    if (/(?:문을 [닫열]|문이 (?:열|닫)|쾅[!.]?|철컥|door (?:shut|open|close|slam))/i.test(text)) return 'door'
    if (/(?:발소리|걸음|또각|발자국|터벅|성큼|타박|footstep|footsteps)/i.test(text)) return 'step'
    if (/(?:셔터|카메라|찰칵찰칵|사진[을]? 찍|shutter|camera click|took a photo)/i.test(text)) return 'camera'
    if (/(?:전화[가이]? 울|벨소리|수화기|진동이 울|따르릉|phone rang|phone ring|vibrat(?:ed|ing) phone)/i.test(text))
        return 'phone'
    if (/(?:문자[가이]? (?:왔|도착|울)|알림음|카톡|띠링|메시지[가이]? (?:왔|도착)|notification|text message)/i.test(text))
        return 'message'
    if (/(?:무전기|지지직|교신|라디오 잡음|walkie|radio static)/i.test(text)) return 'radio'
    if (/(?:글리치|노이즈|지직거리|전파 방해|화면이 깨|static glitch|distortion)/i.test(text)) return 'glitch'
    if (/(?:초침|째깍|시계[가이]? (?:울|돌)|틱톡|clock tick|ticking)/i.test(text)) return 'clock'
    if (/(?:풍경[이가]? (?:울|흔들)|딸랑딸랑|wind chime)/i.test(text)) return 'chime'
    if (/(?:종소리|종이 울|초인종|차임벨|땡땡|bell rings?|doorbell|school bell)/i.test(text)) return 'bell'
    if (/(?:동전|코인|짤랑|찰랑|획득|레벨 ?업|coin|coins? clink|level up)/i.test(text)) return 'coin'
    if (/(?:박수|짝짝|환호|갈채|applause|clapping|clapped)/i.test(text)) return 'applause'
    if (/(?:찰싹|뺨을 (?:때|후려)|싸대기|slap(?:ped|ping|s)?\b)/i.test(text)) return 'slap'
    if (/(?:주먹|퍽!|퍽하고|때렸|얻어맞|구타|punch(?:ed|ing)?\b)/i.test(text)) return 'punch'
    if (/(?:콰광|와르르|무너졌|붕괴|대폭발|crash(?:ed|ing)?\b)/i.test(text)) return 'crash'
    if (/(?:충돌|폭발|부딪|bang\b|explosion)/i.test(text)) return 'hit'
    if (/(?:심장[이가]? (?:뛰|두근|쿵쾅|고동)|두근두근|쿵쾅|heartbeat|heart pound|thump)/i.test(text))
        return 'heartbeat'
    if (/(?:입을? 맞|입맞춤|키스|쪽[!.,]|kiss(?:ed|ing|es)?\b)/i.test(text)) return 'kiss'
    if (/(?:비명|꺄악|으아악|비명을? 지르|scream(?:ed|ing|s)?\b|shriek)/i.test(text)) return 'scream'
    if (/(?:숨을? (?:들이쉬|들이켜|삼켰)|헉[!,. ]|흡[!,. ]|gasp(?:ed|ing)?\b)/i.test(text)) return 'gasp'
    if (/(?:하하|후후|히히|푸흡|키득|깔깔|웃음[을이]? (?:터뜨|흘렸)|laugh(?:ed|ing|s)?\b|giggle|chuckle)/i.test(text))
        return 'laugh'
    if (/(?:한숨[을이]? (?:쉬|내쉬|뱉)|후우|하아\.\.\.|sigh(?:ed|ing|s)?\b)/i.test(text)) return 'sigh'
    if (/(?:불길|화염|불꽃이 (?:타|일)|타닥타닥|모닥불|화르륵|crackle|flames? roar|fire crackl)/i.test(text))
        return 'fire'
    if (/(?:편지를|종이를|쪽지|책장[을이]? 넘|바스락|서류|paper rustl|turn(?:ed|ing) (?:the )?page)/i.test(text))
        return 'paper'
    if (/(?:물보라|첨벙|풍덩|물이 (?:튀|흐르|쏟)|빗물|물방울|splash|water drop|rippl)/i.test(text)) return 'water'
    if (/(?:휘익|쌩|바람이 (?:불|스치|몰아)|강풍|돌풍|wind howl|gust of wind)/i.test(text)) return 'wind'
    if (/(?:휙|슈욱|스쳐 ?지나|쏜살같이|whoosh|swoosh)/i.test(text)) return 'whoosh'
    if (/(?:반짝|빛나|영롱|황홀|sparkl(?:ed|ing|es)?\b|shimmer)/i.test(text)) return 'sparkle'
    if (/(?:마법|주문[을이]?|빛줄기|전격|스파크|spark(?:ed|ing|s)?\b|magic cast)/i.test(text)) return 'spark'
    if (/(?:경악|깜짝|화들짝|충격적|shock(?:ed)?\b|startl)/i.test(text)) return 'shock'
    if (/(?:식은땀|땀방울|진땀|sweatdrop)/i.test(text)) return 'sweat'
    if (/(?:띵[!.,]|아하!|떠올랐|번뜩|ding\b)/i.test(text)) return 'ding'
    return 'none'
}
export function accentSound(accent: StageOverride['accent']): StageOverride['sound'] {
    switch (accent) {
        case 'slash':
            return 'slash'
        case 'shatter':
            return 'glass'
        case 'quake':
            return 'crash'
        case 'impact':
            return 'hit'
        case 'damage':
            return 'punch'
        case 'pulse':
            return 'heartbeat'
        case 'glitch':
            return 'glitch'
        case 'flash':
            return 'spark'
        case 'lines':
            return 'whoosh'
        default:
            return 'none'
    }
}
export function bubbleSound(bubble: string | undefined): StageOverride['sound'] {
    if (!bubble) return 'none'
    const s = bubble.trim()
    if (!s) return 'none'
    if (/[💧汗]/u.test(s)) return 'sweat'
    if (/[♥♡💕❤]/u.test(s)) return 'sparkle'
    if (/[☆✦✧✨]/u.test(s)) return 'chime'
    if (/💡/u.test(s)) return 'ding'
    if (/💢/u.test(s)) return 'pop'
    if (/^[?？!！]{2,}$/.test(s) && /[!！]/.test(s) && /[?？]/.test(s)) return 'shock'
    if (/^!+$/.test(s)) return 'ding'
    if (/[♪♫🎵]/u.test(s)) return 'chime'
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
/** Device-only sound effects. AudioContext creation is lazy; one owner per
 * stage, torn down on room changes. */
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
    private noiseCache = new Map<string, AudioBuffer>()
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
            const promise = this.ctx.decodeAudioData(bytes.buffer).catch((err) => {
                if (this.files.get(file) === promise) this.files.delete(file)
                throw err
            })
            this.files.set(file, promise)
        }
        return this.files.get(file)
    }
    private noise(seconds: number, kind: Ambience | 'dry') {
        const cacheKey = `${kind}:${seconds}`
        const cached = this.noiseCache.get(cacheKey)
        if (cached && cached.sampleRate === this.ctx.sampleRate) return cached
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
        this.noiseCache.set(cacheKey, buffer)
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
