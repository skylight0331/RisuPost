import { locations, sceneFrom, sceneKey, type Place, type Scene, type Weather, type Time } from './pixel/catalog'
import { safeText } from './narrative'
import { sceneMarkers, type Marker } from './sceneMarkers'
import { stageOffsets } from './stageOffsets'
import type { Beat, StageOverride } from './novel'

type Hint = Partial<Scene>
const places = new Map<string, Place>()
const escape = (text: string) => text.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
for (const item of locations) {
    for (const word of [...item.cues, item.label, item.id.replaceAll('-', ' ')]) {
        if (word.length > 1 && !places.has(word)) places.set(word, item.id)
    }
}
const pattern = [...places.keys()]
    .sort((a, b) => b.length - a.length)
    .map((word) => (/^[a-z]/.test(word) ? '\\b' + escape(word) + '\\b' : escape(word)))
    .join('|')
const spot = new RegExp(pattern, 'giu')
const climate: [Weather, RegExp][] = [
    ['clear', /비가?\s*그치|비가?\s*멎|눈이?\s*그치|맑은 하늘|쾌청|stopped raining|clear sky/i],
    ['storm', /뇌우|천둥|번개가|낙뢰|thunderstorm|lightning/i],
    ['downpour', /장대비|폭우|소나기|downpour|pouring rain/i],
    ['drizzle', /이슬비|보슬비|가랑비|drizzl/i],
    ['blizzard', /눈보라|폭설|blizzard/i],
    ['sleet', /진눈깨비|sleet/i],
    ['snow', /눈발|눈송이|함박눈|눈이?\s*(?:내리|내렸|쌓|날리|온다)|\bsnow(?:y|ing|fall)?\b/i],
    ['rain', /빗소리|빗방울|빗줄기|빗물|비가?\s*(?:내리|내렸|오고|오는|쏟아|온다)|\brain(?:y|ing|fall)?\b/i],
    ['fog', /안개|자욱한|misty|foggy/i],
    ['fireworks', /불꽃놀이|폭죽|fireworks/i],
    ['rainbow', /무지개|rainbow/i],
    ['petals', /꽃잎|꽃비|벚꽃이|petals/i],
    ['fireflies', /반딧불|firefl(?:y|ies)/i],
    ['leaves', /낙엽|falling leaves/i],
    ['starfall', /별똥별|유성우|shooting star/i],
    ['aurora', /오로라|aurora/i],
    ['sunbeams', /햇살|햇빛이|sunlight/i],
    ['cloudy', /흐린 하늘|먹구름|cloudy/i]
]
const clock: [Time, RegExp][] = [
    ['midnight', /자정|한밤중|밤늦게|midnight/i],
    ['predawn', /동트기 전|동이 트기 전|predawn/i],
    ['sunrise', /해돋이|아침 해|아침해|일출|sunrise/i],
    ['dawn', /새벽|동이 트|동틀|dawn/i],
    ['morning', /이른 아침|아침|오전|morning/i],
    ['noon', /한낮|정오|점심|midday|\bnoon\b/i],
    ['sunset', /석양|노을|일몰|sunset/i],
    ['golden', /해질녘|해가 지|땅거미가|해 질 무렵|golden hour/i],
    ['blue', /어스름|푸른 저녁|blue hour/i],
    ['dusk', /저녁|황혼|dusk|twilight|evening/i],
    ['afternoon', /오후|대낮|낮이|afternoon/i],
    ['night', /야경|야밤|밤(?:이|의|하늘|에는|바람|거리|중|에|새|\s|[.,。]|$)|달빛|가로등|night|moonlight/i]
]
export function inferScene(text: string): Hint {
    const s = text.toLowerCase()
    let place: Place | undefined,
        best = 0
    for (const m of s.matchAll(spot)) {
        const word = m[0],
            end = m.index + word.length
        const suffix = s.slice(end, end + 10)
        if (/^(?:에 가고 싶|에 가자|에 갈|으로 갈|에서 만나자|으로 가자)/.test(suffix)) continue
        const score = word.length + (/^(?:에|의|에서|로 |으로| 안| 앞| 속| 문|까지)/.test(suffix) ? 4 : 0)
        if (score > best) {
            place = places.get(word)
            best = score
        }
    }
    const time = clock.find(([, re]) => re.test(s))?.[0]
    const weather = climate.find(([, re]) => re.test(s))?.[0]
    return { ...(place && { place }), ...(time && { time }), ...(weather && { weather }) }
}

export { sceneMarkers, type Marker } from './sceneMarkers'

type Cue = { hint: Hint; tag?: Scene }
export function sceneCues(beats: Beat[], messages: ReadonlyArray<{ data: string }>, infer = true) {
    const results: Cue[] = []
    let position: ReturnType<typeof stageOffsets>
    let last = -1,
        tags: Marker[] = [],
        idx = 0
    for (let i = 0; i < beats.length; i++) {
        const b = beats[i],
            n = b.line.at
        if (last !== n) {
            last = n
            idx = 0
            const raw = messages[n]?.data ?? ''
            tags = sceneMarkers(raw)
            position = stageOffsets(raw)
            // A single end tag describes the turn. A mid-turn tag starts at
            // the next beat. A closing duplicate cannot leak backwards.
            if (tags.length === 1 && !safeText(raw.slice(tags[0].end)).trim()) tags[0].start = -1
        }
        const cue: Cue = { hint: infer && b.line.role !== 'user' ? inferScene(b.text) : {} }
        while (idx < tags.length && tags[idx].start < b.line.end) {
            if (position(b.line, tags[idx].start) >= b.offset + b.text.length) break
            cue.tag = tags[idx++].scene
        }
        results.push(cue)
    }
    return results
}

export type SceneryMode = 'auto' | 'tags' | 'fixed' | 'off'
export type ResolvedScene = { key: string; origin: 'chosen' | 'words' | 'tag' | 'fallback' | 'directed' }
export function sceneTrack(
    beats: Beat[],
    cues: Cue[],
    overrides: Record<string, StageOverride>,
    mode: SceneryMode,
    fallback: Scene
): ResolvedScene[] {
    let current: Scene = fallback,
        origin: ResolvedScene['origin'] = 'fallback'
    let active: ResolvedScene = { key: sceneKey(fallback), origin }
    // A manual override stays until the next tagged/location change.
    return beats.map((beat, i) => {
        const cue = cues[i]
        const explicit = sceneFrom(overrides[beat.token]?.scenery)
        if (explicit) {
            current = explicit
            origin = 'directed'
        } else if (mode === 'fixed') {
            current = fallback
            origin = 'chosen'
        } else if (cue?.tag) {
            current = cue.tag
            origin = 'tag'
        } else if (mode === 'auto' && cue && Object.keys(cue.hint).length > 0) {
            const next = { ...current, ...cue.hint }
            if (sceneKey(next) !== sceneKey(current)) {
                current = next
                origin = 'words'
            }
        }
        const key = sceneKey(current)
        if (key !== active.key || active.origin !== origin) active = { key, origin }
        return active
    })
}
