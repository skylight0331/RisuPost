import { locations, sceneFrom, sceneKey, type Place, type Scene, type Weather, type Time } from './pixel/catalog'
import { safeText } from './narrative'
import { sceneMarkers, type Marker } from './sceneMarkers'
import { stageOffsets } from './stageOffsets'
import type { Beat, StageOverride } from './novel'

export type Hint = Partial<Scene> & { strong?: boolean; timeJump?: boolean }

// Bare single English words that frequently appear in ordinary non-spatial prose
// ("that's mine", "give me some space", "in plain sight", "void of emotion", etc.).
const ambiguousEnglishPlaces = new Set([
    'mine',
    'plain',
    'space',
    'void',
    'dream',
    'bar',
    'park',
    'track',
    'room',
    'sky',
    'club',
    'pool',
    'hall',
    'shop',
    'camp',
    'farm',
    'autumn',
    'server',
    'car',
    'bus',
    'train',
    'street',
    'bridge',
    'market',
    'police',
    'mall',
    'studio',
    'office',
    'clinic',
    'tower',
    'arena',
    'cabin',
    'river',
    'ocean',
    'coast',
    'desert',
    'forest',
    'mountain',
    'cave',
    'prison',
    'sewer',
    'ruins',
    'temple',
    'castle',
    'school',
    'library',
    'theater',
    'cinema',
    'museum',
    'gallery',
    'hotel',
    'gym',
    'lab',
    'bank',
    'city',
    'alley',
    'harbor',
    'oasis',
    'swamp',
    'meadow',
    'ravine',
    'canyon',
    'volcano',
    'glacier',
    'aurora',
    'abyss',
    'crypt',
    'ritual',
    'crystal',
    'dining',
    'forge',
    'guild',
    'opera',
    'jazz',
    'ramen',
    'diner',
    'arcade',
    'casino',
    'bakery',
    'dorm',
    'dojo',
    'bunker',
    'attic',
    'balcony',
    'corridor',
    'elevator',
    'kitchen',
    'bathroom',
    'parking',
    'highway',
    'factory',
    'stadium',
    'station',
    'airport',
    'railroad',
    'metro',
    'shrine',
    'pagoda',
    'hanok',
    'lotus',
    'sakura',
    'windmill',
    'vineyard',
    'mansion',
    'citadel',
    'aqueduct',
    'bamboo',
    'jungle',
    'tundra',
    'lavender',
    'redwoods',
    'sunflower',
    'mushroom',
    'highlands',
    'marina',
    'lagoon',
    'islet',
    'waterfall',
    'lighthouse',
    'sanctum',
    'archive',
    'courtroom',
    'cathedral',
    'greenhouse',
    'ballroom',
    'throne',
    'tavern',
    'alchemy',
    'roastery',
    'aquarium',
    'bookstore',
    'planetarium',
    'restaurant',
    'cafeteria',
    'infirmary',
    'clubroom',
    'teahouse',
    'onsen',
    'hospital',
    'laundromat',
    'suburb',
    'festival',
    'amusement',
    'graveyard',
    'medieval',
    'arabian',
    'steampunk',
    'western',
    'ancient',
    'battlefield',
    'clocktower',
    'clockwork',
    'prehistoric',
    'apocalypse',
    'cyber',
    'scifi',
    'seoul',
    'observatory',
    'roofgarden',
    'carriage',
    'airship',
    'airplane',
    'submarine',
    'spaceship',
    'cockpit',
    'sleeper',
    'underwater',
    'nebula',
    'suspension',
    'abandoned',
    'basement',
    'recording',
    'conservatory',
    'crosswalk'
])

// Korean nouns/props that frequently appear in metaphors, everyday objects or phone calls
// and should NOT hijack the stage unless framed with explicit arrival/location verbs.
const weakPlaceCues = new Set([
    '심연',
    '공허',
    '꿈결',
    '꿈속',
    '절벽',
    '늪',
    '감옥',
    '사막',
    '외계',
    '정상에',
    '소파',
    '식탁',
    '책상에',
    '벤치',
    '피아노',
    '포션',
    '라멘',
    '회사',
    '방 안',
    '꽃들이',
    '도시의',
    '도로',
    '거리',
    '학교'
])

const places = new Map<string, Place>()
const escape = (text: string) => text.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
for (const item of locations) {
    const idWords = item.id.replaceAll('-', ' ')
    const candidates = [...item.cues, item.label]
    // Only add multi-word English IDs or explicitly non-ambiguous ones like "classroom"
    if (idWords.includes(' ') || !ambiguousEnglishPlaces.has(idWords)) {
        candidates.push(idWords)
    }
    for (const word of candidates) {
        const clean = word.trim().toLowerCase()
        if (clean.length > 1 && !places.has(clean)) places.set(clean, item.id)
    }
}
const pattern = [...places.keys()]
    .sort((a, b) => b.length - a.length)
    .map((word) => (/^[a-z]/.test(word) ? '\\b' + escape(word) + '\\b' : escape(word)))
    .join('|')
const spot = new RegExp(pattern, 'giu')

// Spatial prepositions for common English places ("in the bar", "at the park", "inside the forest")
const englishSpatialPlaces = new Map<string, Place>([
    ['bar', 'bar'],
    ['park', 'park'],
    ['cafe', 'cafe'],
    ['bedroom', 'room'],
    ['room', 'room'],
    ['forest', 'forest'],
    ['woods', 'forest'],
    ['beach', 'coast'],
    ['castle', 'castle'],
    ['palace', 'castle'],
    ['library', 'library'],
    ['kitchen', 'kitchen'],
    ['office', 'office'],
    ['hospital', 'hospital'],
    ['station', 'station'],
    ['alley', 'alley'],
    ['rooftop', 'rooftop-school'],
    ['tavern', 'tavern'],
    ['inn', 'tavern'],
    ['dungeon', 'dungeon'],
    ['cave', 'cave'],
    ['shrine', 'shrine'],
    ['church', 'cathedral'],
    ['cathedral', 'cathedral'],
    ['harbor', 'harbor'],
    ['garden', 'garden-palace'],
    ['hallway', 'corridor'],
    ['corridor', 'corridor'],
    ['mansion', 'mansion'],
    ['street', 'street'],
    ['subway', 'metro'],
    ['train', 'train'],
    ['cinema', 'cinema'],
    ['theater', 'theater'],
    ['gym', 'gym'],
    ['restaurant', 'restaurant'],
    ['bookstore', 'bookstore'],
    ['museum', 'museum'],
    ['prison', 'prison'],
    ['desert', 'desert'],
    ['mountain', 'mountain'],
    ['lake', 'lake-pier'],
    ['river', 'river'],
    ['ocean', 'ocean'],
    ['island', 'islet'],
    ['village', 'medieval'],
    ['spaceship', 'spaceship'],
    ['outer space', 'space'],
    ['coffee shop', 'cafe'],
    ['convenience store', 'convenience'],
    ['amusement park', 'amusement']
])
const englishSpatialRe = new RegExp(
    '\\b(?:in|at|inside|into|entered|entering|arrived at|stepped into|walked into|standing in|sitting in)\\s+(?:the\\s+|a\\s+|an\\s+|their\\s+|his\\s+|her\\s+|my\\s+)?(' +
        [...englishSpatialPlaces.keys()].sort((a, b) => b.length - a.length).map(escape).join('|') +
        ')\\b',
    'giu'
)

const climate: [Weather, RegExp, number][] = [
    ['clear', /비가?\s*(?:그치|그쳤|멎|멈췄)|눈이?\s*(?:그치|그쳤|멎|멈췄)|맑은\s*하늘|쾌청|stopped\s+raining|clear\s+sky/giu, 5],
    ['storm', /뇌우|천둥번개|천둥이?\s*(?:치|울리|쳤)|번개가?\s*(?:치|번쩍|쳤)|낙뢰|\bthunderstorm\b|\blightning\b/giu, 5],
    ['downpour', /장대비|폭우|소나기가?\s*(?:쏟아|퍼부|내리)|\bdownpour\b|pouring\s+rain/giu, 5],
    ['drizzle', /이슬비|보슬비|가랑비|\bdrizzl(?:e|ing)\b/giu, 4],
    ['blizzard', /눈보라|폭설|\bblizzard\b/giu, 5],
    ['sleet', /진눈깨비|\bsleet\b/giu, 4],
    ['snow', /눈발|눈송이|함박눈|눈이?\s*(?:내리|내렸|쌓이|쌓였|날리|온다|오고)|\bsnow(?:ing|fall)\b/giu, 4],
    ['rain', /빗소리|빗방울|빗줄기|빗물이?\s*(?:흐르|고이|튀)|비가?\s*(?:내리|내렸|오고|오는|쏟아|온다|퍼부)|\brain(?:ing|fall)\b/giu, 4],
    ['fog', /짙은\s*안개|안개가?\s*(?:끼|자욱|깔리|드리우)|\bmisty\b|\bfoggy\b/giu, 4],
    ['fireworks', /불꽃놀이|폭죽이?\s*(?:터지|터졌|올라)|\bfireworks\b/giu, 4],
    ['rainbow', /무지개가?\s*(?:뜨|떴|걸리)|\brainbow\b/giu, 3],
    ['petals', /꽃잎이?\s*(?:흩날리|날리|떨어지)|꽃비가?\s*(?:내리|흩날리)|벚꽃이?\s*(?:흩날리|날리|떨어지)|falling\s+petals/giu, 4],
    ['fireflies', /반딧불이?|\bfirefl(?:y|ies)\b/giu, 4],
    ['leaves', /낙엽이?\s*(?:떨어지|흩날리|쌓이)|falling\s+leaves/giu, 4],
    ['starfall', /별똥별|유성우|shooting\s+star/giu, 4],
    ['aurora', /오로라가?\s*(?:펼쳐|일렁|빛나)|\baurora\b/giu, 4],
    ['sunbeams', /따스한\s*햇살|햇살이?\s*(?:비추|쏟아지|스며들|내리쬐)|햇빛이?\s*(?:비추|쏟아지|내리쬐)|\bsunbeams?\b|\bsunlight\b/giu, 3],
    ['cloudy', /흐린\s*하늘|먹구름이?\s*(?:몰려|끼|드리우)|overcast\s+sky/giu, 3]
]

const clock: [Time, RegExp, number][] = [
    ['midnight', /자정|한밤중|깊은\s*밤|밤늦게|\bmidnight\b/giu, 5],
    ['predawn', /동트기\s*전|동이\s*트기\s*전|\bpredawn\b/giu, 5],
    ['sunrise', /해돋이|아침\s*해가|일출|\bsunrise\b/giu, 5],
    ['dawn', /새벽(?:녘|빛|공기|안개|이|에|의|\s|[.,。]|$)|동이\s*트|동틀\s*무렵|\bdawn\b/giu, 4],
    ['morning', /이른\s*아침|아침\s*(?:햇살|빛|공기|이슬|안개|하늘|이\s*밝)|오전(?:의|에|중|\s)|\bmorning\b/giu, 3],
    ['noon', /한낮|정오(?:의|에|\s|[.,。]|$)|\bmidday\b|\bnoon\b/giu, 4],
    ['sunset', /석양|노을이?\s*(?:지|물들|번지|붉게)|붉은\s*노을|일몰|\bsunset\b/giu, 5],
    ['golden', /해질녘|해가\s*(?:지|기울|넘어가)|땅거미가|해\s*질\s*무렵|golden\s+hour/giu, 4],
    ['blue', /어스름|푸른\s*저녁|blue\s+hour/giu, 4],
    ['dusk', /황혼|저녁\s*(?:노을|빛|하늘|무렵|공기|이\s*되|이\s*찾아)|\bdusk\b|\btwilight\b|\bevening\b/giu, 3],
    ['afternoon', /오후(?:의|에|가|\s)|대낮|낮\s*하늘|\bafternoon\b/giu, 3],
    ['night', /야경|야밤|밤하늘|밤거리|밤바람|밤이\s*(?:깊|되|찾아|내려)|한밤|\bnight(?:time)?\b/giu, 3]
]

const isHangul = (ch: string | undefined) => !!ch && /[\uAC00-\uD7A3\u3131-\u318E]/.test(ch)

const prefixRejectRe =
    /(?:마치|처럼|같은|어제|어젯|내일|예전에|전에|지난번|창밖으로|창\s*너머|창문\s*너머|저\s*멀리|멀리서|멀리|사진\s*속|화면\s*속|그림\s*속|꿈에서|기억\s*속|추억\s*속|이야기\s*속|눈동자의|눈빛의|마음의|가슴의|내면의|표정의|목소리의|yesterday|tomorrow|used\s+to|like\s+a|as\s+if|through\s+the\s+window|in\s+the\s+distance|in\s+a\s+photo|dreamed\s+of|remembered)\s*$/iu
const placeSuffixRejectRe =
    /^(?:에\s*가고\s*싶|에\s*가자|에\s*갈|으로\s*갈|에서\s*만나자|으로\s*가자|에\s*가야|에\s*가려|에\s*가볼|을\s*향해|로\s*향해|에\s*갔었|다녀왔|에서\s*온|에서\s*본|에서\s*전화|처럼|같은|같이|인\s*듯|인\s*것\s*같|마냥|을\s*떠올|이\s*떠올|에\s*대한|의\s*기억)/u
const weatherNegationRe =
    /^(?:[^\r\n.,!?]{0,12}?(?:지\s*않|지\s*못|없었|없다|없는|멈췄|멈추|그쳤|그치|안\s*오|안\s*내리|not\b|no\s+longer|stopped))/iu
const weatherPrefixNegationRe = /(?:연기가|담배\s*연기가|먼지가|안개\s*없이|비도\s*안|눈도\s*안|without|no|not)\s*$/iu
const arrivalSuffixRe =
    /^(?:에\s*(?:도착|들어|서\s*있|앉아|있었|머물|도달|발을|들어서|내려섰)|으로\s*(?:들어|나왔|나섰|걸어|옮겼)|에서\s*(?:나왔|걸어|서\s*있|앉아|기다리|일어섰)|의\s*(?:내부|복도|창가|구석|한가운데|입구)|[ \t]*(?:안으로|안에서|입구))/u
const arrivalPrefixRe = /(?:어느새|마침내|이내|곧|잠시\s*후|발걸음을\s*옮겨|자리를\s*옮겨|문을\s*열고|밖으로\s*나와)\s*$/u
const sceneBreakRe = /^\s*(?:[-*_═─━]{3,}|[■◆◇✦★☆·•]{2,})\s*$/u
const transitionVerbRe =
    /(?:도착했다|들어섰다|들어갔다|밖으로\s*나왔다|걸어\s*나왔다|자리를\s*옮겼다|이동했다|발걸음을\s*옮겼다|문을\s*열고\s*(?:나왔|들어)|다음\s*날|이튿날|며칠\s*후|몇\s*시간\s*후|시간이\s*흘러|어느덧|해가\s*저물|밤이\s*깊어|날이\s*밝아|arrived\s+at|stepped\s+(?:into|out)|walked\s+(?:into|out)|entered\s+the|the\s+next\s+(?:day|morning)|hours\s+later)/iu
const dayJumpRe =
    /(?:다음\s*날|이튿날|며칠\s*후|사흘\s*후|일주일\s*후|날이\s*밝|아침이\s*밝|새로운\s*아침|the\s+next\s+(?:day|morning)|days?\s+later|morning\s+came)/iu

/** Mask quoted character dialogue and parenthetical inner thoughts so casual
 * mentions of meals, past weather, metaphors or future plans inside speech do
 * not hijack the narrative backdrop. */
export function stripDialogueAndThoughts(text: string): string {
    return text
        .replace(/「[^」\n]{1,400}」/g, ' ')
        .replace(/『[^』\n]{1,400}』/g, ' ')
        .replace(/“[^”\n]{1,400}”/g, ' ')
        .replace(/"[^"\n]{1,400}"/g, ' ')
        .replace(/（[^）\n]{1,240}）/g, ' ')
        .replace(/\([^)\n]{1,240}\)/g, ' ')
}

export function inferScene(text: string): Hint {
    const narration = stripDialogueAndThoughts(text)
    const s = narration.toLowerCase()
    let place: Place | undefined
    let best = 0
    let strongPlace = false

    for (const m of s.matchAll(spot)) {
        const word = m[0]
        const start = m.index ?? 0
        const end = start + word.length
        // Prevent Korean mid-word false hits (e.g. "비정상에" matching "정상에").
        if (!/^[a-z]/.test(word) && isHangul(s[start - 1])) continue
        const prefix = s.slice(Math.max(0, start - 20), start)
        const suffix = s.slice(end, end + 18)
        if (prefixRejectRe.test(prefix) || placeSuffixRejectRe.test(suffix)) continue

        const hasLocative = /^(?:에|의|에서|로 |으로| 안| 앞| 속| 문|까지|에는|에서도|으로의)/.test(suffix)
        const hasArrival = arrivalSuffixRe.test(suffix) || arrivalPrefixRe.test(prefix)
        if (weakPlaceCues.has(word) && !hasArrival) continue

        const score = word.length + (hasLocative ? 4 : 0) + (hasArrival ? 6 : 0)
        if (score > best) {
            place = places.get(word)
            best = score
            strongPlace = hasArrival || (hasLocative && word.length >= 3) || word.length >= 5
        }
    }

    for (const m of s.matchAll(englishSpatialRe)) {
        const phrase = m[1]?.toLowerCase()
        const start = m.index ?? 0
        const prefix = s.slice(Math.max(0, start - 20), start)
        if (!phrase || prefixRejectRe.test(prefix)) continue
        const mapped = englishSpatialPlaces.get(phrase)
        if (!mapped) continue
        const score = phrase.length + 7
        if (score > best) {
            place = mapped
            best = score
            strongPlace = true
        }
    }

    // Score time & weather by specificity + recency (NOT fixed array order)
    // and reject negations / metaphors.
    let time: Time | undefined
    let bestTimeScore = -1
    for (const [id, re, weight] of clock) {
        re.lastIndex = 0
        for (const m of s.matchAll(re)) {
            const start = m.index ?? 0
            const prefix = s.slice(Math.max(0, start - 20), start)
            const suffix = s.slice(start + m[0].length, start + m[0].length + 14)
            if (prefixRejectRe.test(prefix)) continue
            if (/^(?:을\s*먹|식사|메뉴|마다|약속|에\s*만나)/.test(suffix)) continue
            const recency = start / Math.max(1, s.length)
            const score = weight + recency * 1.5
            if (score > bestTimeScore) {
                bestTimeScore = score
                time = id
            }
        }
    }

    let fx: Weather | undefined
    let bestWeatherScore = -1
    for (const [id, re, weight] of climate) {
        re.lastIndex = 0
        for (const m of s.matchAll(re)) {
            const start = m.index ?? 0
            const prefix = s.slice(Math.max(0, start - 20), start)
            const suffix = s.slice(start + m[0].length, start + m[0].length + 18)
            if (prefixRejectRe.test(prefix) || weatherPrefixNegationRe.test(prefix)) continue
            if (id !== 'clear' && weatherNegationRe.test(suffix)) continue
            const recency = start / Math.max(1, s.length)
            const score = weight + recency * 1.5
            if (score > bestWeatherScore) {
                bestWeatherScore = score
                fx = id
            }
        }
    }

    const timeJump = dayJumpRe.test(s)
    return {
        ...(place ? { place } : {}),
        ...(time ? { time } : {}),
        ...(fx ? { weather: fx } : {}),
        ...(strongPlace ? { strong: true } : {}),
        ...(timeJump ? { timeJump: true } : {})
    }
}

export function isSceneTransitionLine(text: string): boolean {
    const trimmed = text.trim()
    if (!trimmed) return false
    if (sceneBreakRe.test(trimmed)) return true
    return transitionVerbRe.test(stripDialogueAndThoughts(trimmed))
}

const timePhase = (t: Time): number => {
    switch (t) {
        case 'predawn':
        case 'dawn':
        case 'sunrise':
            return 0
        case 'morning':
        case 'noon':
        case 'afternoon':
            return 1
        case 'golden':
        case 'sunset':
        case 'dusk':
        case 'blue':
            return 2
        case 'night':
        case 'midnight':
            return 3
    }
}

const ephemeralWeather = new Set<Weather>([
    'fireworks',
    'rainbow',
    'starfall',
    'petals',
    'sunbeams',
    'fireflies',
    'aurora',
    'sparks',
    'comet'
])

export function shouldResetWeather(prev: Scene, nextHint: Hint): boolean {
    if (nextHint.weather) return false
    if (nextHint.timeJump) return true
    if (nextHint.time && timePhase(prev.time) === 3 && timePhase(nextHint.time) <= 1) return true
    if (nextHint.place && nextHint.place !== prev.place && ephemeralWeather.has(prev.weather)) return true
    return false
}

export { sceneMarkers, type Marker } from './sceneMarkers'

type Cue = { hint: Hint; tag?: Scene }
export function sceneCues(beats: Beat[], messages: ReadonlyArray<{ data: string }>, infer = true) {
    const results: Cue[] = []
    let i = 0
    while (i < beats.length) {
        const turnAt = beats[i].line.at
        const start = i
        while (i < beats.length && beats[i].line.at === turnAt) i++
        const turnBeats = beats.slice(start, i)
        const raw = messages[turnAt]?.data ?? ''
        const tags = sceneMarkers(raw)
        const position = stageOffsets(raw)

        // A single trailing tag describes the whole turn.
        if (tags.length === 1 && !safeText(raw.slice(tags[0].end)).trim()) tags[0].start = -1

        // Mirror pixel-bg & chatScenery: when a turn has explicit <bg> tag(s),
        // NEVER let keyword inference overwrite beats within that turn!
        if (tags.length > 0) {
            let idx = 0
            for (const b of turnBeats) {
                const cue: Cue = { hint: {} }
                while (idx < tags.length && tags[idx].start < b.line.end) {
                    if (position(b.line, tags[idx].start) >= b.offset + b.text.length) break
                    cue.tag = tags[idx++].scene
                }
                results.push(cue)
            }
            continue
        }

        // No explicit <bg> tags: aggregate narration by scene-segment instead of
        // jumping erratically on every tiny dialogue beat.
        const turnCues: Cue[] = turnBeats.map(() => ({ hint: {} }))
        if (infer && turnBeats[0]?.line.role !== 'user') {
            let segStart = 0
            const flushSegment = (from: number, to: number) => {
                if (from >= to) return
                const narrationChunks: string[] = []
                for (let k = from; k < to; k++) {
                    const beat = turnBeats[k]
                    if (beat.narration || !beat.actor) narrationChunks.push(beat.text)
                }
                // Fall back to full segment text (still dialogue-stripped) when all beats had a speaker header.
                const combined = narrationChunks.length
                    ? narrationChunks.join('\n')
                    : turnBeats
                          .slice(from, to)
                          .map((b) => b.text)
                          .join('\n')
                const hint = inferScene(combined)
                if (hint.place || hint.time || hint.weather || hint.timeJump) {
                    turnCues[from].hint = hint
                }
            }
            for (let k = 1; k < turnBeats.length; k++) {
                if (turnBeats[k].narration && isSceneTransitionLine(turnBeats[k].text)) {
                    flushSegment(segStart, k)
                    segStart = k
                }
            }
            flushSegment(segStart, turnBeats.length)
        }
        results.push(...turnCues)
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
    fallback: Scene,
    initial?: Scene
): ResolvedScene[] {
    let current: Scene = initial ?? fallback
    let origin: ResolvedScene['origin'] = initial ? 'tag' : 'fallback'
    let active: ResolvedScene = { key: sceneKey(current), origin }

    // Identify turns where the AI director explicitly chose at least one scene so
    // local word heuristics do not fight or overwrite directed continuity on later beats.
    const directedTurns = new Set<number>()
    for (const beat of beats) {
        if (sceneFrom(overrides[beat.token]?.scenery)) directedTurns.add(beat.line.at)
    }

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
        } else if (mode === 'auto' && cue && !directedTurns.has(beat.line.at)) {
            const h = cue.hint
            const hasAny = !!(h.place || h.time || h.weather)
            if (hasAny) {
                const established = origin !== 'fallback'
                // Hysteresis: once a place is established, require a confident spatial/arrival
                // cue to switch places so stray words never teleport the scene.
                const nextPlace =
                    h.place && (!established || h.place === current.place || h.strong)
                        ? h.place
                        : current.place
                const nextTime = h.time ?? current.time
                const nextWeather =
                    h.weather ??
                    (shouldResetWeather(current, { ...h, place: nextPlace, time: nextTime }) ? 'clear' : current.weather)
                const next: Scene = { place: nextPlace, time: nextTime, weather: nextWeather }
                if (sceneKey(next) !== sceneKey(current) || (!established && (h.place || h.time || h.weather))) {
                    current = next
                    origin = 'words'
                }
            }
        }
        const key = sceneKey(current)
        if (key !== active.key || active.origin !== origin) active = { key, origin }
        return active
    })
}
