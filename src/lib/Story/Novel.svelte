<script lang="ts" module>
    const unsent = new Map<string, string>()
</script>

<script lang="ts">
    import { onMount, tick, untrack } from 'svelte'
    import {
        ArrowLeftIcon,
        ArrowRightIcon,
        BookOpenIcon,
        ChevronLeftIcon,
        ChevronRightIcon,
        EyeOffIcon,
        FastForwardIcon,
        HistoryIcon,
        ImagesIcon,
        ChartNoAxesColumnIcon,
        LayoutGridIcon,
        MountainIcon,
        ClapperboardIcon,
        UsersIcon,
        MessageCircleIcon,
        MoreHorizontalIcon,
        PauseIcon,
        PlayIcon,
        SendIcon,
        Settings2Icon,
        SlidersHorizontalIcon,
        SquareIcon,
        XIcon
    } from '@lucide/svelte'
    import { stageLibrary, type StageSource } from 'src/ts/story/stageLibrary.svelte'
    import { getShownChat } from 'src/ts/storage/database.svelte'
    import { getModules } from 'src/ts/process/modules'
    import { DBState } from 'src/ts/stores.svelte'
    import { withShownScope } from 'src/ts/process/generationPin'
    import { getUserIcon } from 'src/ts/util'
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import { prewarmSprite, trimSettings, maskId } from 'src/ts/story/matte'
    import { studioModel } from 'src/ts/postTools/model'
    import { posesAt, poseTrack } from 'src/ts/story/stagePose'
    import Reactions from './Reactions.svelte'
    import { editResponses, type ResponseSet } from 'src/ts/story/stageReplies'
    import { assist, submodel, jobError, type ModelInput } from 'src/ts/story/assist'
    import { illustrationAction } from 'src/ts/postTools/artActivity'
    import { stagePlates, sceneAlbum, platesFor, plateKey, type AlbumShot } from 'src/ts/story/stageAlbum'
    import StagePrint from './StagePrint.svelte'
    import StageAlbum from './StageAlbum.svelte'
    import StatusPanel from './StatusPanel.svelte'
    import { statusHistory, panelNames, panelHints } from 'src/ts/story/stageStatus'
    import { anchor, sameSource } from 'src/ts/story/passages'
    import { prefs, preferences, stages } from 'src/ts/story/preferences'
    import { composerStatus, inChat, openMode, storyBack } from 'src/ts/story/navigation'
    import {
        displaySpeaker,
        firstUnreadBeat,
        splitBeats,
        spoken,
        beatIndex,
        namedChoices,
        type StageImage as Picture,
        type Zone,
        type StageOverride,
        type Beat
    } from 'src/ts/story/novel'
    import { boundaries } from 'src/ts/story/pagination'
    import type { Desk } from 'src/ts/story/desk'
    import Interlude from './Interlude.svelte'
    import StageImage from './StageImage.svelte'
    import { backdropDim, combinedSettings, type StagePatch } from 'src/ts/story/stageSettings'
    import { CastBook } from 'src/ts/story/playbook.svelte'
    import { sceneCues, sceneTrack, inferScene, sceneMarkers } from 'src/ts/story/scenery'
    import { sceneFrom, defaults, titleOf, localName, places } from 'src/ts/story/pixel/catalog'
    import PixelStage from './PixelStage.svelte'
    import { novelPixelsEnabled } from 'src/ts/story/pixelPreferences'
    import SceneChooser from './SceneChooser.svelte'
    import BackdropPanel from './BackdropPanel.svelte'
    import {
        directionGroups,
        prepareDirection,
        acceptDirection,
        applyEvent,
        existingTakes,
        finalizeSingleCallTake,
        overlay,
        composedStage,
        keepTake,
        missingRows,
        rowSelection,
        directionRequest,
        partialDirection,
        type DirectMode,
        type Take
    } from 'src/ts/story/director'
    import {
        library,
        isPicture,
        assetCues,
        resolveName,
        isSimulatorCover,
        actorDisplayName,
        costume,
        artist,
        findAsset,
        castAt,
        type Performer
    } from 'src/ts/story/vnCast'
    import PlaybackPanel from './PlaybackPanel.svelte'
    import DirectorFields from './DirectorFields.svelte'
    import CueEditor from './CueEditor.svelte'
    import CastPanel from './CastPanel.svelte'
    import StageEffects from './StageEffects.svelte'
    import FilmOverlay from './FilmOverlay.svelte'
    import { lens } from 'src/ts/story/stageActing'
    import { lastCue, performanceTimes } from 'src/ts/story/cueTiming'
    import Opening from './Opening.svelte'
    import SoundPanel from './SoundPanel.svelte'
    import { decoratedSpans } from 'src/ts/story/stageCues'
    import { voiceRoute, type VoiceGrant, useCharacterVoice, registerReader } from 'src/ts/story/voice'
    import {
        StageSound,
        atmosphere,
        cueSound,
        accentSound,
        bubbleSound,
        speechText,
        type Effect
    } from 'src/ts/story/stageAudio'
    import { controllerKeys, gesturesOn } from 'src/ts/story/stageInput'
    import {
        cadence,
        phoneLine,
        spellLine,
        schools,
        shout,
        fallbackAccent,
        bubbleFor,
        isMonologue,
        isOnomatopoeia
    } from 'src/ts/story/performance'
    import StageCast from './StageCast.svelte'
    import DirectionPanel from './DirectionPanel.svelte'
    import './novel.css'
    import './production.css'
    let { desk }: { desk: Desk } = $props()
    const ko = $derived(desk.ko)
    const t = (a: string, b: string) => (ko ? a : b)
    const shelf = $derived(desk.shelf),
        char = $derived(desk.char),
        chat = $derived(desk.chat),
        lines = $derived(desk.lines)
    const book = new CastBook(untrack(() => char.chaId))
    let temporary = $state<StagePatch>({})
    const config = $derived(
        combinedSettings(
            {
                textSize: $prefs.vnSize,
                textDelay: $prefs.vnSpeed,
                textWait: $prefs.vnWait,
                textOpacity: $prefs.vnOpacity,
                calm: $prefs.vnMotion ? 'system' : 'always'
            },
            $prefs.production,
            book.data.settings,
            shelf.data.presentation,
            temporary
        )
    )
    let playbackTab = $state(0)
    let castTab = $state(0)
    let rekeyTick = $state(0)
    let started = $state(false)
    let scope = $state<'room' | 'character' | 'device' | 'session'>('room')
    function configure(patch: StagePatch) {
        if (scope === 'session') {
            temporary = { ...temporary, ...patch }
            return
        }
        for (const key of Object.keys(patch)) delete temporary[key as keyof StagePatch]
        if (scope === 'room') shelf.change({ presentation: { ...shelf.data.presentation, ...patch } }, true)
        else {
            // A value explicitly applied to a broader scope should be visible
            // here as well. Clear just the inherited keys it replaces.
            const inherit = (data: StagePatch = {}) => {
                const copy = { ...data }
                for (const key of Object.keys(patch)) delete copy[key as keyof StagePatch]
                return copy
            }
            shelf.change({ presentation: inherit(shelf.data.presentation) }, true)
            if (scope === 'device') {
                book.edit({ settings: inherit(book.data.settings) })
                preferences({ production: { ...$prefs.production, ...patch } })
            } else book.configure(patch)
        }
    }
    const beats = $derived(splitBeats(lines))
    let at = $state(
        untrack(() =>
            beatIndex(
                beats,
                desk.focus,
                desk.page.spot?.offset ?? (desk.page.at == null ? shelf.mark.cursor?.offset : 0) ?? 0
            )
        )
    )
    let page = $state<
        | 'design'
        | 'adjust'
        | 'history'
        | 'options'
        | 'reply'
        | 'model'
        | 'sound'
        | 'cast'
        | 'swipe'
        | 'backdrop'
        | 'album'
        | 'status'
        | 'source'
        | 'print'
        | ''
    >('')
    let audition = $state<number>()
    const style = $derived(audition ?? shelf.data.stage ?? $prefs.stage)
    const b = $derived(beats[at] ?? beats.at(-1))
    const item = $derived(chat.message[b.line.at])
    const spot = $derived(anchor(b.line, b.offset))
    const last = $derived(at === beats.length - 1)
    const manual = $derived(shelf.data.direction)
    const takes = $derived(shelf.data.takes)
    const directorChoice = $derived(shelf.data.directorChoice)
    const usesDirector = $derived(directorChoice !== 'off')
    const hiddenImages = $derived(!!DBState.db.hideAllImages)
    const sources = $derived.by(() => {
        const cast: StageSource[] = []
        const group = String(char.type) === 'group'
        if (group) {
            const ids = (char as unknown as { characters: string[] }).characters
            for (const member of DBState.db.characters)
                if (ids?.includes(member?.chaId) && member.name) cast.push(member)
        } else cast.push(char)
        const name = DBState.db.username || t('나', 'Me')
        cast.push({ name, image: withShownScope(getUserIcon), user: true })
        const modules: StageSource[] =
            !hiddenImages && getShownChat() === chat
                ? getModules('shown')
                      .filter(Boolean)
                      .map((m) => ({
                          name: m.name,
                          additionalAssets: m.assets,
                          additionalAssetManifest: m.assetManifest
                      }))
                : []
        return { cast, extra: group ? char : undefined, modules }
    })
    const assets = stageLibrary(() => (hiddenImages ? [] : [char, ...sources.cast, ...sources.modules]))
    const company = $derived.by(() => {
        const resolve = (p: StageSource): Performer =>
            hiddenImages ? { name: p.name, user: p.user } : assets.resolve(p)
        const owner = resolve(char)
        if (sources.modules.length)
            owner.additionalAssets = [
                ...(owner.additionalAssets ?? []),
                ...sources.modules.flatMap((m) => resolve(m).additionalAssets ?? [])
            ]
        return {
            cast: sources.cast.map((s) => (s === char ? owner : resolve(s))),
            extra: sources.extra ? owner : undefined,
            owner
        }
    })
    const plates = $derived(stagePlates(chat, lines, company.extra ? [company.extra, ...company.cast] : company.cast))
    const material = $derived(
        library(
            company.cast,
            company.extra,
            book.data,
            [...new Set(beats.map((b) => b.actor).filter(Boolean))],
            plates.reserved
        )
    )
    const people = $derived(material.people)
    const embedded = $derived(assetCues(beats, chat.message, material))
    const directed = $derived(usesDirector ? existingTakes(takes, beats) : {})
    const bases = $derived(composedStage(embedded, directed))
    const currentPrefs = $derived(overlay(bases, manual))
    let changes = $state<StageOverride>({})
    let instant = $state(false),
        reduced = $state(false),
        count = $state(0)
    const calm = $derived((reduced && config.calm !== 'never') || config.calm === 'always')
    const lineSetting = $derived(page === 'adjust' ? changes : (currentPrefs[b.token] ?? {}))
    const rawActor = $derived(displaySpeaker(lineSetting.name ?? b.actor))
    // For standard 1-on-1 character bots (non-simulator), fall back unattributed quoted dialogue
    // to the character so nameplate, active highlight, and expression matching still work locally.
    const soloQuotedFallback = $derived(
        !rawActor &&
            !b.narration &&
            !material.simulator &&
            !!material.root &&
            /^[“「『"«]/u.test(spoken(b).trim())
            ? material.root
            : ''
    )
    const actor = $derived(isSimulatorCover(material, rawActor) ? '' : (rawActor || soloQuotedFallback))
    const narration = $derived(!actor && b.narration)
    const label = $derived(actorDisplayName(material, actor))
    let stageTime = $state({ key: '', at: 0 })
    const ordered = $derived(!config.textDelay && config.sequence && !instant && !calm && !!lineSetting.events?.length)
    const timing = $derived(
        ordered
            ? stageTime.key === b.token
                ? stageTime.at
                : 0
            : instant || calm || !config.textDelay
              ? Infinity
              : count
    )
    // Re-compose the scene when an event is reached, not on every glyph.
    const reached = $derived(
        lineSetting.events?.length ? (lineSetting.events.findLast((event) => event.at <= timing)?.at ?? 0) : 0
    )
    const direction = $derived.by(() => {
        const applied = applyEvent(lineSetting, actor, reached, config.reactions)
        if (!config.effects || calm || applied.accent || applied.camera || applied.sound) return applied
        const fb = fallbackAccent(spoken(b), narration)
        if (!Object.keys(fb).length) return applied
        return { ...fb, ...applied }
    })
    const subject = $derived.by(() => {
        if (direction.frame === 'setting') return ''
        const who = resolveName(direction.subject || actor, material)
        return isSimulatorCover(material, who) ? '' : who
    })
    const emotion = $derived(material.entries.filter((c) => c.set === 'face' || c.set === 'portrait'))
    const backgrounds = $derived.by(() => {
        const explicit = material.entries
            .filter((c) => c.set === 'backdrop' && !plates.reserved.has(c.asset))
            .map((c) => [c.name, c.asset] as [string, string])
        if (explicit.length) return explicit
        const faceAssets = new Set(emotion.map((c) => c.asset))
        return (
            company.owner.additionalAssets?.filter(
                (a) => isPicture(a) && !plates.reserved.has(a[1]) && !faceAssets.has(a[1])
            ) ?? []
        )
    })
    const prior = $derived(beats.slice(Math.max(0, at - 4), at))
    function rawNameFor(row: Beat) {
        const who = displaySpeaker(currentPrefs[row.token]?.name ?? row.actor)
        return isSimulatorCover(material, who) ? '' : who
    }
    function nameFor(row: Beat) {
        return actorDisplayName(material, rawNameFor(row))
    }
    let albumWide = $state(false)
    let albumPick = $state<{ index: number; key: string }>()
    const album = $derived(
        page === 'album' && !hiddenImages ? sceneAlbum(beats, at, plates.indexed, material, currentPrefs) : []
    )
    function visit(entry: AlbumShot) {
        if (working || hiddenImages || beats[entry.at]?.token !== entry.row.token) return
        if (at !== entry.at) replay ??= at
        move(entry.at, false)
        albumPick = { index: entry.row.index, key: entry.key }
        panel('')
    }
    function scenePicture(row: Beat, options: StageOverride = currentPrefs[row.token] ?? {}): Picture | undefined {
        if (!row || hiddenImages || options.art === 'none' || options.art === 'cast') return
        const list = platesFor(row, plates.indexed)
        if (list?.length) {
            const chosen = albumPick?.index === row.index && list.find((p) => plateKey(p.image) === albumPick.key)
            if (chosen) return chosen.image
            const pinned = options.pinnedShot && list.find((p) => plateKey(p.image) === options.pinnedShot)
            if (pinned) return pinned.image
            if (albumPick?.index !== row.index || material.byKey.get(options.illustration)?.asset !== albumPick.key)
                return list[0].image
        }
        const cg = material.byKey.get(options.illustration)
        if (cg) return { asset: cg.asset }
    }
    function picture(row: Beat, options: StageOverride = currentPrefs[row.token] ?? {}): Picture {
        if (!row || hiddenImages || options.art === 'none') return
        const cg = scenePicture(row, options)
        if (cg) return cg
        if (options.art === 'scene' || options.frame === 'setting') return
        const who = resolveName(options.subject || options.name || row.actor, material)
        if (!who || isSimulatorCover(material, who) || artist(material, who).hidden || (who === material.user && !config.includeUser))
            return
        const asset = costume(material, who, options, row.text)?.asset
        if (asset) return { asset, person: true }
    }
    // Precompute O(1) CG hold & backdrop indices once per chat/pref change so tapping never scans thousands of beats
    const cgIndex = $derived.by(() => {
        const len = beats.length
        const holdBefore: (Picture | undefined)[] = new Array(len)
        const latestScene: (Picture | undefined)[] = new Array(len)
        if (hiddenImages) return { holdBefore, latestScene }
        let held: Picture | undefined
        let latest: Picture | undefined
        for (let i = 0; i < len; i++) {
            holdBefore[i] = held
            const beat = beats[i]
            const cue = currentPrefs[beat.token] ?? {}
            const pic = scenePicture(beat, cue)
            if (pic) {
                held = pic
                latest = pic
            } else if (cue.face || cue.cut || cue.art === 'none' || cue.frame === 'setting') {
                held = undefined
            }
            latestScene[i] = latest
        }
        return { holdBefore, latestScene }
    })
    const art = $derived.by(() => {
        const now = picture(b, direction)
        if (direction.frame === 'setting') return now
        if (
            !config.hold ||
            direction.art === 'none' ||
            direction.cut ||
            (now && !now.person) ||
            direction.face ||
            hiddenImages
        )
            return now
        return cgIndex.holdBefore[at] ?? now
    })
    let windowW = $state(0),
        windowH = $state(0)
    const fitArt = $derived.by(() => {
        if (art?.person) return true
        if (direction.shotFit) return direction.shotFit === 'fit'
        if (!config.fullCG) return true
        const print = art?.art
        if (!windowW || !windowH || !print || print.width <= 1 || print.height <= 1) return false
        const imgAr = print.width / print.height
        const viewAr = windowW / windowH
        if ((imgAr > 1.04 && viewAr < 0.98) || (imgAr < 0.96 && viewAr > 1.02)) return true
        return Math.max(imgAr / viewAr, viewAr / imgAr) > 1.28
    })
    const mode = $derived(novelPixelsEnabled($prefs) ? config.scenery : 'off')
    const cues = $derived(
        mode === 'off' || mode === 'fixed' || hiddenImages ? [] : sceneCues(beats, chat.message, mode === 'auto')
    )
    const reactionsEnabled = $derived(config.reactions)
    const postures = $derived(poseTrack(beats, currentPrefs, material, reactionsEnabled))
    const poses = $derived(posesAt(postures[at] ?? new Map(), lineSetting, actor, material, reached, reactionsEnabled))
    // Only Hardcover (style 2) and Quiet reading (style 7) are book-reading presets.
    // All other presets (including Cinema / 영사실) run the full unified stage.
    const isReadingPreset = $derived(style === 2 || style === 7)
    const standing = $derived.by(() => {
        if (hiddenImages || (art && !art.person) || isReadingPreset) return []
        const rows = beats
            .slice(Math.max(0, at - 12), at + 1)
            .reverse()
            .map((beat, i) => ({ beat, cue: i === 0 ? direction : (currentPrefs[beat.token] ?? {}) }))
        return castAt(rows, material, config)
    })
    // Precompute actor appearance map & full actor list once per beats/prefs change (O(1) per tap!)
    const actorIndex = $derived.by(() => {
        const firstSeen = new Map<string, number>()
        const seenActors: string[] = []
        const seenSet = new Set<string>()
        for (let i = 0; i < beats.length; i++) {
            const row = beats[i]
            const who = resolveName(currentPrefs[row.token]?.subject ?? rawNameFor(row), material)
            if (who && !isSimulatorCover(material, who)) {
                if (!firstSeen.has(who)) firstSeen.set(who, i)
                if (!seenSet.has(who)) {
                    seenSet.add(who)
                    seenActors.push(who)
                }
            }
        }
        return { firstSeen, seenActors }
    })
    const roleNames = $derived.by(() => {
        const base = [
            subject,
            ...material.expressions.keys(),
            ...standing.map((row) => row.name),
            ...actorIndex.seenActors,
            ...Object.keys(book.data.artists ?? {}),
            ...people.keys()
        ].filter(Boolean)
        const unique = [...new Set(base)]
        if (material.simulator && material.root) {
            const rest = unique.filter((n) => n !== material.root)
            return unique.includes(material.root) ? [...rest, material.root] : rest
        }
        return unique
    })
    const debut = $derived(config.nameCard && !!subject && actorIndex.firstSeen.get(subject) === at)
    const primaryScene = $derived(config.fallback)
    const greetingScene = $derived.by(() => {
        if (mode === 'off' || mode === 'fixed' || chat.firstMessageDisabled) return undefined
        const fmIdx = chat.fmIndex ?? -1
        const raw = fmIdx === -1 ? char.firstMessage : char.alternateGreetings?.[fmIdx]
        if (!raw) return undefined
        const tags = sceneMarkers(raw)
        if (tags.length) return tags.at(-1)?.scene
        if (mode === 'auto') {
            const h = inferScene(raw)
            if (h.place || h.time || h.weather) {
                const base = sceneFrom(primaryScene) ?? defaults
                return {
                    place: h.place ?? base.place,
                    weather: h.weather ?? base.weather,
                    time: h.time ?? base.time
                }
            }
        }
        return undefined
    })
    const sceneList = $derived(
        sceneTrack(beats, cues, currentPrefs, mode, sceneFrom(primaryScene) ?? defaults, greetingScene)
    )
    const scene = $derived(sceneList[at] ?? sceneList.at(-1))
    const explicitBackdrop = $derived(backgrounds.find((row) => row[0] === direction.background)?.[1])
    const botBackdrop = $derived(
        backgrounds.find((row) => row[0] === config.backdropAsset)?.[1] ??
            backgrounds.find((row) => /^(?:bg|background|배경)(?:\.\w+)?$/i.test(row[0]))?.[1]
    )
    const lastArt = $derived(hiddenImages || config.backdrop !== 'illustration' ? undefined : cgIndex.latestScene[at])
    const baseArt = $derived(!hiddenImages && (explicitBackdrop || (config.backdrop === 'asset' && botBackdrop)))
    const overrideCode = $derived(page === 'adjust' ? changes.scenery : direction.scenery)
    const rawPixelCode = $derived(
        hiddenImages || mode === 'off' || explicitBackdrop
            ? ''
            : overrideCode ||
                  ((config.preferPixel || (!baseArt && !lastArt)) && (scene.origin !== 'fallback' || config.fill)
                      ? scene.key
                      : '')
    )
    let pixelCode = $state('')
    $effect(() => {
        const next = rawPixelCode
        if (!next || !untrack(() => pixelCode) || page === 'adjust' || page === 'backdrop') {
            pixelCode = next
            return
        }
        const timer = setTimeout(() => {
            pixelCode = next
        }, 120)
        return () => clearTimeout(timer)
    })
    const pixelScene = $derived(sceneFrom(pixelCode))
    const back = $derived(!!(pixelScene || baseArt || lastArt))
    let chooseScene = $state(false)
    const listed = $derived(
        last
            ? namedChoices(
                  lines
                      .filter((p) => p.at === b.line.at)
                      .map((p) => p.text)
                      .join('\n')
              )
            : []
    )
    const replies = $derived(
        [...new Set([...listed, ...(config.proposals && last ? (direction.choices ?? []) : [])])].slice(0, 6)
    )
    const status = $derived(composerStatus())
    const model = $derived(studioModel(chat, 'model'))
    const aux = $derived(submodel(chat, config.slot))
    let auto = $state(false),
        hiding = $state(false)
    let replay = $state<number>()
    let writing = $state(untrack(() => unsent.get(shelf.key) || ''))
    let working = $state(false),
        retry = $state(''),
        message = $state('')
    let request = $state.raw<AbortController>()
    let reading = $state<HTMLElement>()
    let confirmNew = $state(false)
    let sameName = $state(false)
    const speech = $derived(spoken(b))
    const remaining = $derived(!instant && !calm && config.textDelay > 0 && count < speech.length)
    const statusPins = $derived(shelf.data.statusPins ?? [])
    const statusTags = $derived(panelNames(shelf.data.statusTags ?? []))
    const needStatus = $derived(page === 'status' || statusPins.length > 0)
    const statusIndex = $derived(needStatus ? statusHistory(chat, beats, statusTags) : undefined)
    const statuses = $derived(needStatus && statusIndex ? statusIndex(at - Number(remaining)) : [])
    const pinned = $derived(
        statusPins.length
            ? statusPins.map((id) => statuses.flatMap((s) => s.fields).find((r) => r.id === id)).filter(Boolean)
            : []
    )
    const fieldHints = $derived(
        page === 'status'
            ? panelHints([
                  { name: char.name, rules: char.customscript },
                  ...(getShownChat() === chat
                      ? getModules('shown')
                            .filter(Boolean)
                            .map((m) => ({ name: m.name, rules: m.regex }))
                      : [])
              ])
            : []
    )
    const copy = $derived(remaining ? speech.slice(0, count) : speech)
    const ornament = $derived(decoratedSpans(b, item?.data))
    const styled = $derived(
        !!(
            ornament.length ||
            (lineSetting.delivery && lineSetting.delivery !== 'none') ||
            lineSetting.events?.some((event) => event.delivery && event.delivery !== 'none')
        )
    )
    const needsGlyphSpans = $derived(styled || (config.textDelay > 0 && !instant && !calm && config.reveal !== 'type'))
    const lettering = $derived.by(() => {
        if (!needsGlyphSpans) return []
        const letterStops = boundaries(speech)
        const events = lineSetting.events ?? []
        let k = 0,
            style = lineSetting.delivery
        return letterStops.slice(1).map((end, i) => {
            const start = letterStops[i]
            while (k < events.length && events[k].at <= start) {
                if (events[k].delivery) style = events[k].delivery
                k++
            }
            const inline = ornament.find((span) => span.start <= start && span.stop > start)?.tokens
            const fx = config.effects && !calm && style && !['none', 'slow', 'fast'].includes(style) ? style : ''
            return { start, end, mark: inline && fx ? inline + ' ' + fx : inline || fx }
        })
    })
    const monologue = $derived(isMonologue(speech))
    const onom = $derived(isOnomatopoeia(speech))
    // Precompute reply beat ranges & CG rail positions once per beats/plates change (O(1) per tap)
    const replyRanges = $derived.by(() => {
        const ranges = new Map<number, { from: number; total: number; cgMarks: number[] }>()
        let i = 0
        while (i < beats.length) {
            const turnAt = beats[i].line.at
            const from = i
            while (i < beats.length && beats[i].line.at === turnAt) i++
            const total = Math.max(1, i - from)
            const cgMarks: number[] = []
            for (let j = from; j < i; j++) {
                const p = platesFor(beats[j], plates.indexed)
                if (p?.length) cgMarks.push(((j - from + 0.5) / total) * 100)
            }
            ranges.set(turnAt, { from, total, cgMarks })
        }
        return ranges
    })
    const replyBeats = $derived.by(() => {
        const info = replyRanges.get(b.line.at)
        if (!info) return { pct: 100, cgMarks: [] as number[] }
        return { pct: ((at - info.from + 1) / info.total) * 100, cgMarks: info.cgMarks }
    })
    const sms = $derived(config.phone && phoneLine(b, direction))
    const skill = $derived(config.spells ? spellLine(b, direction) : undefined)
    const shouting = $derived(direction.mode === 'shout' || (!direction.mode && shout(speech, config)))
    const emphasis = $derived(direction.mode === 'whisper' ? 'whisper' : shouting ? 'shout' : 'regular')
    const camera = $derived(config.camera ? direction.camera : 'still')
    const lensCue = $derived({
        key:
            b.token +
            '/' +
            lastCue(lineSetting, reached, 'camera') +
            (direction.accent === 'quake' ? '/' + lastCue(lineSetting, reached, 'accent') : ''),
        power: !calm && config.camera ? config.effects / 100 : 0,
        camera,
        quake: direction.accent === 'quake'
    })
    const priorSms = $derived.by(() => {
        const recent: Beat[] = []
        if (!sms) return recent
        let contact = b.line.role === 'user' ? '' : actor
        for (let i = at - 1; i >= Math.max(0, at - 9) && recent.length < 5; i--) {
            const row = beats[i],
                who = nameFor(row),
                cue = currentPrefs[row.token] ?? {}
            if (!phoneLine(row, cue)) break
            if (row.line.role !== 'user' && who) {
                if (contact && who !== contact) break
                contact = who
            }
            recent.unshift(row)
        }
        return recent
    })
    const phoneContact = $derived(sms && (b.line.role !== 'user' ? label : nameForContact()))
    function nameForContact() {
        const entry = priorSms.findLast((row) => row.line.role !== 'user')
        return entry ? nameFor(entry) : ''
    }
    const contactIcon = $derived(
        phoneContact && !hiddenImages
            ? costume(material, resolveName(phoneContact, material), {}, '')?.asset
            : undefined
    )
    const drawing = $derived(illustrationAction(chat, b.line.at, item?.chatId, DBState.db.sdProvider, ko))
    const ongoing = $derived(drawing.job?.turn === item?.chatId ? drawing.job : undefined)
    let passedArt = $state.raw<AbortController>()
    const pendingArt = $derived(
        !hiddenImages && config.waitIllustration && !!ongoing && !page && ongoing.ctrl !== passedArt
    )
    $effect(() => {
        if (!pendingArt) return
        const job = ongoing.ctrl
        const timeout = setTimeout(() => (passedArt = job), 60_000)
        return () => clearTimeout(timeout)
    })
    async function draw() {
        const room = chat,
            person = char,
            line = b.line
        if (!room || drawing.busy || hiddenImages) return
        const resume = !!drawing.pending
        const api = await import('src/ts/postTools/illustrationRun')
        if (
            room !== chat ||
            person !== char ||
            !sameSource(line, room.message[line.at]) ||
            page !== 'source' ||
            hiddenImages
        )
            return
        void api
            .requestIllustration(person, room, line.at, resume ? 'resume' : 'manual')
            .catch(() => (message = t('삽화 설정을 확인해 주세요.', 'Check illustration settings.')))
    }
    const curtain = $derived(config.waiting === 'same' ? config.intro : config.waiting)
    const standby = $derived(working && page === 'reply' && curtain !== 'off')
    const roster = $derived.by(() => {
        if (!opening && !standby) return []
        return [...new Set([...standing.map((s) => s.name), ...material.expressions.keys(), ...people.keys()])]
            .filter((n) => !isSimulatorCover(material, n) && (n !== material.user || config.includeUser))
            .map((name) => {
                const asset = hiddenImages ? undefined : costume(material, name, {}, '')?.asset
                return { name: actorDisplayName(material, name), image: asset ? { asset, person: true } : undefined }
            })
    })
    const openArt = $derived((!hiddenImages && config.introArt && botBackdrop) || undefined)
    function begin() {
        started = true
        instant = false
        count = 0
    }
    const took = $derived(!!status?.draft.trim() || !!status?.files)
    function followTrack(node: HTMLElement) {
        // Keep the active line in view even with a large reader font.
        const frame = requestAnimationFrame(() => (node.scrollTop = node.scrollHeight))
        return { destroy: () => cancelAnimationFrame(frame) }
    }
    function panel(value: typeof page, completed = false) {
        if (!completed && page === 'model' && value !== 'model') request?.abort()
        audition = undefined
        if (value) {
            instant = true
            auto = false
            hiding = false
        }
        if (value === 'adjust') {
            changes = { ...currentPrefs[b.token] }
            sameName = false
            chooseScene = !!changes.scenery
        }
        confirmNew = false
        albumWide = false
        page = value
    }
    function saveScene(replay = false) {
        const next = { ...manual }
        const base = bases[b.token] ?? {}
        const patch: StageOverride = {}
        for (const key of Object.keys(changes) as (keyof StageOverride)[]) {
            if (JSON.stringify(changes[key]) !== JSON.stringify(base[key]))
                Object.assign(patch, { [key]: changes[key] })
        }
        if (Object.hasOwn(patch, 'name') && changes.subject !== undefined) patch.subject = changes.subject
        if (Object.keys(patch).length) next[b.token] = patch
        else delete next[b.token]
        if (sameName && b.actor) {
            for (const other of beats.slice(0, at)) {
                if (other.actor === b.actor && !next[other.token] && changes.name)
                    next[other.token] = { name: changes.name }
            }
        }
        shelf.change({ direction: next })
        panel('')
        if (replay) {
            lastBeat = ''
            stageTime = { key: '', at: 0 }
            instant = false
            count = 0
        }
    }
    function move(i: number, log = true) {
        if (!beats[i]) return
        at = i
        stageTime = { key: '', at: 0 }
        const row = beats[i]
        if (albumPick && albumPick.index !== row.index) albumPick = undefined
        if (log) {
            shelf.placeNovel(row.line, row.offset)
            shelf.note(row.line, row.offset, false)
        }
        instant = false
        count = 0
        message = ''
        if (reading) reading.scrollTop = 0
    }
    function advance() {
        if (hiding) {
            hiding = false
            return
        }
        if (page || working || blocking) return
        if (remaining) {
            instant = true
            return
        }
        if (reading && reading.scrollHeight > reading.clientHeight + reading.scrollTop + 3) {
            reading.scrollBy({ top: Math.max(30, reading.clientHeight - 22), behavior: 'instant' })
            return
        }
        shelf.read([
            { p: b.line, start: b.offset, end: b.offset + b.text.length, last: beats[at + 1]?.line.at !== b.line.at }
        ])
        if (beats[at + 1]?.line.at !== b.line.at) shelf.placeNovel(b.line, b.offset, true)
        if (last) {
            const advancing = auto
            auto = false
            if (config.replyAtEnd || !advancing) panel('reply')
        } else move(at + 1)
    }
    function goBack() {
        if (hiding) hiding = false
        else if (opening) begin()
        else if (firstRun) setDirection('manual')
        else if (page === 'album' && albumWide) albumWide = false
        else if (page) panel('')
        else if (directing) stopDirection()
        else if (pendingArt) passedArt = ongoing.ctrl
        else storyBack()
    }
    const unread = $derived(firstUnreadBeat(beats, desk.end, shelf.mark.partial))
    const startedAt = untrack(() => unread)
    let logQuery = $state(''),
        logLimit = $state(75)
    const history = $derived.by(() => {
        if (page !== 'history') return []
        const matches: { i: number; row: Beat }[] = [],
            key = logQuery.trim().toLowerCase()
        for (let i = at; i >= 0 && matches.length <= logLimit; i--) {
            const row = beats[i]
            if (!key || spoken(row).toLowerCase().includes(key) || nameFor(row).toLowerCase().includes(key))
                matches.push({ i, row })
        }
        return matches
    })
    function skip() {
        auto = false
        if (!config.readOnlySkip) {
            replay ??= at
            move(beats.length - 1, false)
            return
        }
        if (at < unread) move(Math.min(unread, beats.length - 1))
    }
    function previous() {
        if (page || blocking || working) return
        auto = false
        if (hiding) hiding = false
        else move(at - 1)
    }
    function toggleAuto() {
        if (working || status?.busy || took || !!writing || page || blocking) return
        auto = !auto
    }
    $effect(() => {
        if (!config.gamepad) return
        return controllerKeys((i) => {
            if (opening && i === 0) {
                begin()
                return
            }
            if (page || blocking || working) return
            if (i === 0 || i === 15) advance()
            else if (i === 1 || i === 14) previous()
            else if (i === 2) toggleAuto()
            else if (i === 3) panel('history')
        })
    })
    const sound = new StageSound()
    let speaking = $state(false),
        hidden = $state(false)
    let voiceGrant = $state<VoiceGrant>()
    let voiceProblem = $state(false)
    const speechRoute = $derived(voiceRoute(char, DBState.db.voicevoxUrl))
    $effect(() => {
        if (voiceGrant && (!config.tts || voiceGrant.key !== speechRoute?.key)) voiceGrant = undefined
    })
    $effect(() => {
        if (config.tts && config.master && config.ttsVolume && chat?.id) return registerReader(chat.id)
    })
    let lastBeat = '',
        heardEvent = 0
    function activateSound() {
        if (!hidden) sound.activate(config)
    }
    function playFx(kind: 'key' | 'entry' | 'fx' | 'skill', effect: Effect, who = actor) {
        if (!config[kind] || hidden || page || blocking) return
        void sound.effect(kind, config, book.data, effect, who, artist(material, who)).catch(() => {})
    }
    // Drawer audio previews have their own lifetime. Only the scene owns
    // regular playback, including audio decoding still in flight.
    const playing = $derived.by(() => book.ready && !page && !blocking && !hidden && !working && !awaitingPlan)
    $effect(() => {
        if (!playing) {
            untrack(() => {
                sound.suspend()
                speaking = false
            })
            return
        }
        void sound.background(config, book.data, atmosphere(pixelScene, config)).catch(() => {})
    })
    $effect(() => {
        if (!playing) return
        const token = b.token,
            when = reached
        untrack(() => {
            if (lastBeat !== token) {
                lastBeat = token
                heardEvent = when
                if (subject && standing.some((row) => row.name === subject) && !sms) {
                    const before = prior.at(-1)
                    const prev = before && (currentPrefs[before.token]?.subject ?? nameFor(before))
                    if (!prev || resolveName(prev, material) !== subject) playFx('entry', 'spark', subject)
                }
                if (skill) playFx('skill', 'spark')
                const autoSound =
                    direction.sound ??
                    (sms
                        ? 'message'
                        : (() => {
                              const byText = cueSound(speech)
                              if (byText !== 'none') return byText
                              const byAccent = accentSound(direction.accent)
                              if (byAccent !== 'none') return byAccent
                              return config.bubbles ? bubbleSound(direction.bubble || bubbleFor(speech)) : 'none'
                          })())
                playFx('fx', autoSound)
            } else if (when > heardEvent) {
                const fx = lineSetting.events?.findLast(
                    (event) => event.at > heardEvent && event.at <= when && event.sound
                )?.sound
                heardEvent = when
                // On a skip, avoid replaying the sounds of every skipped event.
                if (fx && !instant) playFx('fx', fx)
            }
        })
    })
    $effect(() => {
        if (!playing || !config.tts) return
        const line = speechText(speech),
            speaker = resolveName(actor, material),
            token = b.token
        if (!line) return
        const voice = (speaker && artist(material, speaker).voice) || config.narrationVoice
        const external = useCharacterVoice(
            voiceGrant,
            speechRoute,
            speaker,
            resolveName(char.name, material),
            b.line.role === 'user'
        )
        untrack(() => {
            speaking = true
            if (external) {
                const person = char,
                    key = speechRoute.key
                sound.characterVoice(
                    JSON.stringify([key, token, line, !!speaker]),
                    async (signal) => {
                        const { synthesizeLine } = await import('src/ts/process/tts')
                        signal.throwIfAborted()
                        if (key !== speechRoute?.key || key !== voiceGrant?.key) throw Error('changed')
                        return synthesizeLine(person, line, !!speaker, signal)
                    },
                    config,
                    (ok) => {
                        speaking = false
                        if (!ok) {
                            voiceProblem = true
                            voiceGrant = undefined
                        }
                    }
                )
            } else
                sound.voice(line, config, voice, () => {
                    speaking = false
                })
        })
        return () => {
            sound.stopVoice()
            speaking = false
        }
    })
    function key(e: KeyboardEvent) {
        activateSound()
        if (opening && !e.isComposing && [' ', 'Enter'].includes(e.key)) {
            e.preventDefault()
            e.stopImmediatePropagation()
            begin()
            return
        }
        const targetEl = e.target as HTMLElement | null
        if (
            e.isComposing ||
            e.metaKey ||
            e.altKey ||
            e.ctrlKey ||
            page ||
            blocking ||
            e.repeat ||
            targetEl instanceof HTMLTextAreaElement ||
            targetEl instanceof HTMLInputElement ||
            targetEl instanceof HTMLSelectElement ||
            targetEl?.isContentEditable
        )
            return
        if ((e.key === ' ' || e.key === 'Enter') && targetEl?.closest('button')) return
        // Use physical e.code for letter shortcuts so they work seamlessly under Korean IME mode!
        const code = e.code
        const isActionKey =
            e.key === ' ' ||
            e.key === 'Enter' ||
            e.key === 'ArrowRight' ||
            e.key === 'ArrowLeft' ||
            code === 'KeyH' ||
            code === 'KeyA' ||
            code === 'KeyS' ||
            code === 'KeyL' ||
            code === 'KeyG' ||
            code === 'KeyI'
        if (isActionKey) {
            e.preventDefault()
            e.stopImmediatePropagation()
            if (e.key === 'ArrowLeft') {
                auto = false
                move(at - 1)
            } else if (code === 'KeyH') {
                auto = false
                hiding = !hiding
            } else if (code === 'KeyA') toggleAuto()
            else if (code === 'KeyI') panel('status')
            else if (code === 'KeyG') {
                if (!hiddenImages) panel('album')
            } else if (code === 'KeyL') panel('history')
            else if (code === 'KeyS') skip()
            else advance()
        }
    }
    $effect(() => {
        if (!ordered || !playing) return
        const key = b.token
        const completed = untrack(() => (stageTime.key === key ? stageTime.at : 0))
        const times = performanceTimes(speech.length, lineSetting.events)
        const origin = times.find((t) => t.at === completed)?.ms ?? 0
        const timers = times
            .filter((t) => t.at > completed)
            .map(({ at, ms }) => setTimeout(() => (stageTime = { key, at }), ms - origin))
        return () => timers.forEach(clearTimeout)
    })
    $effect(() => {
        const beat = b,
            delay = config.textDelay
        if (!beat || !delay || instant || calm || page || blocking) return
        const words = spoken(beat),
            stops = boundaries(words)
        if (stops.length <= 1) return
        // Read pacing from static lineSetting + events (NEVER from direction/emphasis, which
        // depend on reached -> count and would restart the typewriter into an infinite loop!).
        const base = lineSetting
        const events = base.events ?? []
        const autoShout = shout(words, config)
        let curMode = base.mode
        let curDelivery = base.delivery
        let evIdx = 0
        // Clock-driven cumulative schedule so frame drops never slow down typing
        const schedule: number[] = [0]
        let elapsed = 0
        for (let i = 0; i < stops.length - 1; i++) {
            const pos = stops[i]
            while (evIdx < events.length && events[evIdx].at <= pos) {
                if (events[evIdx].mode) curMode = events[evIdx].mode
                if (events[evIdx].delivery) curDelivery = events[evIdx].delivery
                evIdx++
            }
            const curEmphasis = curMode === 'whisper' ? 'whisper' : curMode === 'shout' || (!curMode && autoShout) ? 'shout' : 'regular'
            const pace = curEmphasis === 'whisper' ? delay * 1.45 : curEmphasis === 'shout' ? delay * 0.78 : delay
            const speed = curDelivery === 'slow' ? 1.85 : curDelivery === 'fast' ? 0.48 : 1
            const cur = words.slice(pos, stops[i + 1])
            const nxt = words.slice(stops[i + 1], stops[i + 2] ?? words.length)
            elapsed += cadence(cur, nxt, pace * speed, config)
            schedule.push(elapsed)
        }
        const origin = performance.now()
        let revealedIdx = 0
        let lastBlip = 0
        let rafId = 0
        let hiddenOffset = 0
        let hiddenAt = 0
        const step = (now: number) => {
            if (document.hidden) {
                if (!hiddenAt) hiddenAt = now
                rafId = requestAnimationFrame(step)
                return
            }
            if (hiddenAt) {
                hiddenOffset += now - hiddenAt
                hiddenAt = 0
            }
            const tNow = now - origin - hiddenOffset
            let nextIdx = revealedIdx
            while (nextIdx < stops.length - 1 && schedule[nextIdx + 1] <= tNow) nextIdx++
            if (nextIdx !== revealedIdx) {
                const chunk = words.slice(stops[revealedIdx], stops[nextIdx])
                revealedIdx = nextIdx
                count = stops[revealedIdx] ?? words.length
                if (chunk.trim() && now - lastBlip >= Math.max(36, config.gap || 55)) {
                    lastBlip = now
                    playFx('key', 'message')
                }
            }
            if (revealedIdx < stops.length - 1) rafId = requestAnimationFrame(step)
        }
        rafId = requestAnimationFrame(step)
        return () => cancelAnimationFrame(rafId)
    })
    // Idle background sprite pre-warmer: decodes & mats the next 3 beats' portraits while user reads
    $effect(() => {
        if (hiddenImages || isReadingPreset || page || blocking || !book.ready) return
        const upcoming = beats.slice(at + 1, at + 4)
        if (!upcoming.length) return
        let cancelled = false
        const runPrewarm = () => {
            if (cancelled) return
            const seenAssets = new Set<string>()
            for (const nextBeat of upcoming) {
                const cue = currentPrefs[nextBeat.token] ?? {}
                const who = resolveName(cue.subject || cue.name || nextBeat.actor, material)
                if (!who || isSimulatorCover(material, who) || artist(material, who).hidden) continue
                const c = costume(material, who, cue, nextBeat.text)
                if (!c?.asset || seenAssets.has(c.asset)) continue
                seenAssets.add(c.asset)
                const prof = artist(material, who)
                const opt = trimSettings(config, prof)
                const strokes = book.data.masks?.[maskId(c.asset)] ?? []
                const cacheKey = `${c.asset}|${JSON.stringify([opt, strokes])}`
                prewarmSprite(c.asset, cacheKey, opt, strokes, getFileSrc)
            }
        }
        const ric = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
            .requestIdleCallback
        if (typeof ric === 'function') {
            const id = ric(runPrewarm, { timeout: 600 })
            return () => {
                cancelled = true
                ;(globalThis as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id)
            }
        }
        const timer = setTimeout(runPrewarm, 180)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    })
    $effect(() => {
        if (
            !auto ||
            page ||
            remaining ||
            speaking ||
            request ||
            blocking ||
            status?.busy ||
            message ||
            working ||
            writing ||
            took
        )
            return
        const time = Math.min(30000, config.textWait * 1000 + b.text.length * 28)
        const timer = setTimeout(() => {
            if (!document.hidden) advance()
        }, time)
        return () => clearTimeout(timer)
    })
    onMount(() => {
        const mq = matchMedia('(prefers-reduced-motion: reduce)')
        const change = () => (reduced = mq.matches)
        const back = (e: Event) => {
            if (page || hiding || blocking) {
                e.preventDefault()
                goBack()
            }
        }
        const pause = () => {
            hidden = document.hidden
            if (document.hidden) {
                auto = false
                if (request && runningTurn) stopDirection()
                sound.suspend()
            }
        }
        change()
        shelf.placeNovel(b.line, b.offset)
        shelf.note(b.line, b.offset, false)
        hidden = document.hidden
        window.addEventListener('pointerdown', activateSound, true)
        mq.addEventListener('change', change)
        document.addEventListener('visibilitychange', pause)
        window.addEventListener('keydown', key, true)
        window.addEventListener('risupost:story-back', back)
        return () => {
            window.removeEventListener('pointerdown', activateSound, true)
            sound.dispose()
            mq.removeEventListener('change', change)
            document.removeEventListener('visibilitychange', pause)
            window.removeEventListener('keydown', key, true)
            window.removeEventListener('risupost:story-back', back)
            request?.abort()
            if (writing.trim()) unsent.set(shelf.key, writing)
            else unsent.delete(shelf.key)
            book.flush()
            shelf.flush()
        }
    })

    async function deliver(retryLast = false) {
        if (working || status?.busy || (!retryLast && (!writing.trim() || took))) return
        working = true
        const from = chat.message.length
        const old = writing
        if (!retryLast) writing = ''
        try {
            const ok = await inChat(retryLast ? 'reroll' : 'send', { text: old, at: b.line.at })
            await tick()
            const i = beats.findIndex((row) => row.line.at >= (retryLast ? from - 1 : from) && row.line.role === 'char')
            if (ok && i !== -1) {
                panel('')
                move(i)
                retry = ''
            } else {
                if (!retryLast && chat.message.length === from) writing = old
                else if (!retryLast) retry = old
                message = t(
                    '전송 내역을 먼저 확인해 주세요. 자동으로 다시 보내지 않아요.',
                    'Check the chat before sending again. There is no automatic retry.'
                )
            }
        } catch {
            if (!retryLast) retry = old
            message = t('도착한 답변을 확인하지 못했어요.', 'Could not verify delivery.')
        } finally {
            working = false
        }
    }
    async function alternative(d: number) {
        if (working || status?.busy) return
        const target = b.line.at
        if (await inChat('candidate', { at: target, direction: d })) {
            await tick()
            const i = beats.findIndex((k) => k.line.at === target)
            if (i >= 0) {
                panel('')
                move(i)
            }
        }
    }
    // The current line changes every tap. Use the first beat as the stable
    // dependency so we do not rebuild 8000 words of direction prompts per tap.
    const firstOfReply = $derived.by(() => {
        const starts = new Map<number, number>()
        for (const [i, beat] of beats.entries()) if (!starts.has(beat.line.at)) starts.set(beat.line.at, i)
        return starts
    })
    const startOfReply = $derived(firstOfReply.get(b.line.at))
    const groups = $derived(directionGroups(beats, startOfReply))
    const guide = $derived({
        config,
        lib: material,
        notes: book.data.instructions,
        touchNotes: book.data.touchNotes,
        ko,
        widescreen: typeof window !== 'undefined' && window.innerWidth >= window.innerHeight,
        lore: config.directorLore ? [...(char.globalLore ?? []), ...(chat.localLore ?? [])] : [],
        alternatives: currentPrefs
    })
    const provider = $derived(studioModel(chat, config.slot))
    const available = $derived(!!aux.key && provider.id !== 'classic/echo_model')
    const plans = $derived(
        available && (usesDirector || page === 'model') ? groups.map((group) => prepareDirection(group, guide)) : []
    )
    const missed = $derived(plans.filter((plan) => missingRows(plan, takes?.[plan.group.key]).length))
    const live = $derived(plans.find((p) => p.group.beats.some((row) => row.token === b.token)))
    const turn = $derived(JSON.stringify([b.line.id, b.line.version, b.line.swipe]))
    const grant = $derived(shelf.data.directorGrant)
    const grantScope = $derived(JSON.stringify([config.slot, config.directorLore]))
    const authorized = $derived(
        available && directorChoice === 'auto' && grant?.key === aux.key && grant?.config === grantScope
    )
    let held = $state(''),
        runningTurn = $state(''),
        progress = $state(''),
        problem = $state(''),
        noteHidden = $state(false)
    let repair = $state(untrack(() => shelf.data.directorGrant?.repair ?? false))
    let replacement = $state.raw<{ key: string; after: Take; before?: Take; token: string }>()
    const undoable = $derived(
        !!replacement && replacement.token === b.token && takes?.[replacement.key] === replacement.after
    )
    function sizePrint(mode: StageOverride['shotFit']) {
        const next = { ...manual },
            row = { ...next[b.token] }
        if (mode) row.shotFit = mode
        else delete row.shotFit
        if (Object.keys(row).length) next[b.token] = row
        else delete next[b.token]
        shelf.change({ direction: next })
    }
    function selectPrint(pin: string, mode: 'scene' | 'cast' | 'auto') {
        if (page !== 'print' || hiddenImages || !sameSource(b.line, chat.message[b.line.at])) return
        const next = { ...manual },
            row = { ...next[b.token] }
        if (pin) row.pinnedShot = pin
        else delete row.pinnedShot
        if (mode === 'auto') delete row.art
        else row.art = mode
        if (Object.keys(row).length) next[b.token] = row
        else delete next[b.token]
        shelf.change({ direction: next })
        albumPick = undefined
    }
    async function askForResponse(input: ModelInput, signal: AbortSignal) {
        const token = b.token,
            slot = config.slot,
            model = aux.key,
            room = chat
        const source = page
        const safe = () =>
            page === source &&
            (page === 'print' || (page === 'cast' && config.touch)) &&
            b.token === token &&
            model === aux.key &&
            chat === room &&
            slot === config.slot &&
            !request &&
            !working &&
            !hiddenImages &&
            sameSource(b.line, room.message[b.line.at])
        return assist({ activity: 'vn', char, chat: room, signal, slot, model, safe, request: input })
    }
    function applyResponse(name: string, set: ResponseSet, parts: Zone[]) {
        if (
            !config.touch ||
            !standing.some((actor) => actor.name === name) ||
            !sameSource(b.line, chat.message[b.line.at])
        )
            return
        const next = { ...manual }
        const update = editResponses(next[b.token], name, set, parts)
        if (Object.keys(update).length) next[b.token] = update
        else delete next[b.token]
        shelf.change({ direction: next })
    }
    function undoLine() {
        if (!undoable || request) return
        const next = { ...takes }
        if (replacement.before) next[replacement.key] = replacement.before
        else delete next[replacement.key]
        replacement = undefined
        held = turn
        shelf.change({ takes: next })
    }
    const ready = $derived(book.ready && !assets.pending && !!plans.length && !working && !status?.busy)
    const firstRun = $derived(
        ready &&
            !page &&
            available &&
            !request &&
            !!missed.length &&
            held !== turn &&
            (!directorChoice || (directorChoice === 'auto' && !authorized))
    )
    const awaitingPlan = $derived(
        ready && authorized && !!missed.length && held !== turn && !request && !page && !hidden
    )
    const directing = $derived((!!request || awaitingPlan) && config.waitDirector)
    const opening = $derived(
        book.ready && !assets.pending && config.intro !== 'off' && !started && !firstRun && !directing && !page
    )
    const blocking = $derived(!!firstRun || directing || opening || standby || pendingArt)
    function stopDirection() {
        held = turn
        request?.abort()
    }
    function setDirection(mode: 'manual' | 'auto' | 'off') {
        stopDirection()
        problem = ''
        noteHidden = false
        shelf.change({
            directorChoice: mode,
            directorGrant:
                mode === 'auto' ? { key: aux.key, limit: 999999, since: Date.now(), config: grantScope, repair } : undefined
        })
        if (mode === 'auto') held = ''
    }
    async function perform(which: DirectMode = 'new', automatic = false, note = '') {
        if (request || !ready || !available) return
        const work = which === 'part' || which === 'line' ? (live ? [live] : []) : which === 'redo' ? plans : missed
        if (!work.length) return
        const guard = turn,
            route = aux.key,
            slot = config.slot,
            consent = grant,
            focus = b.token
        const job = new AbortController()
        const { signal } = job
        const ids = plans.map((p) => p.stamp).join('/')
        const previous = auto
        const valid = () =>
            !signal.aborted &&
            runningTurn === guard &&
            guard === turn &&
            (which !== 'line' || focus === b.token) &&
            route === aux.key &&
            slot === config.slot &&
            plans.map((p) => p.stamp).join('/') === ids &&
            (!automatic || (authorized && consent.since === grant?.since && !document.hidden)) &&
            groups[0]?.beats.every((row) => sameSource(row.line, chat.message[row.line.at]))
        held = guard
        auto = false
        problem = ''
        noteHidden = false
        runningTurn = guard
        request = job
        try {
            // Single-call architecture: direct the entire reply in ONE LLM call regardless of length.
            const plan = work[0]
            if (!plan || !valid()) throw Error('changed')
            const group = plan.group
            const before = takes?.[group.key]
            const ids = rowSelection(plan, before, which, focus)
            if (ids.length) {
                const input = prepareDirection(group, guide)
                progress = t('1회 연출 중', 'Directing (1 call)')
                const payload = directionRequest(input, ids, guide, which === 'line' ? note : undefined, false)
                if (!valid()) throw Error('changed')
                const response = await assist({
                    activity: 'vn',
                    char,
                    chat,
                    model: route,
                    slot,
                    signal,
                    safe: valid,
                    request: payload,
                    noLengthLimit: true,
                    recoverJson: partialDirection
                })
                if (!valid()) throw Error('changed')
                const accepted = acceptDirection(response, input, ids, before)
                const take = which === 'line' ? accepted : finalizeSingleCallTake(input, accepted)
                if (which === 'line') replacement = { key: group.key, before, after: take, token: focus }
                shelf.change({ takes: keepTake(takes, group, take) })
            }
            if (page === 'model' && which !== 'line') panel('', true)
            if (valid()) {
                lastBeat = ''
                stageTime = { key: '', at: 0 }
                instant = false
                count = 0
                auto = previous
            }
        } catch (err) {
            if (guard === turn && !signal.aborted) {
                problem = jobError(err, ko)
                noteHidden = false
            }
        } finally {
            if (request === job) {
                request = undefined
                progress = ''
                runningTurn = ''
            }
        }
    }
    function approve() {
        setDirection('auto')
        panel('')
    }
    function once(which: DirectMode, note?: string) {
        if (!directorChoice || directorChoice === 'off') setDirection('manual')
        void perform(which, false, note)
    }
    $effect(() => {
        if (request && turn !== runningTurn) {
            request.abort()
            return
        }
        if (!awaitingPlan) return
        const stamp = turn
        const timer = setTimeout(() => {
            if (stamp === turn && !document.hidden) void perform('new', true)
        }, 48)
        return () => clearTimeout(timer)
    })
    $effect(() => {
        const pageTurn = turn
        untrack(() => {
            if (held !== pageTurn) {
                held = ''
                problem = ''
                noteHidden = false
            }
        })
    })
</script>

{#snippet scopes()}
    <div class="vn-choice">
        {#each [['room', '이 채팅', 'This chat'], ['character', '캐릭터', 'Character'], ['device', '기기 기본', 'Device'], ['session', '이번만', 'Once']] as target}
            <button
                aria-pressed={target[0] === scope}
                disabled={!book.ready}
                onclick={() => (scope = target[0] as typeof scope)}>{target[ko ? 1 : 2]}</button
            >
        {/each}
    </div>
    {#if scope === 'session'}
        <small class="st-muted"
            >{t(
                '재생 옵션만 임시 적용해요. 인물 등록, 파일과 AI 이용 동의는 별도로 저장돼요.',
                'Try playback options until closing. Profiles, files and AI permissions save separately.'
            )}</small
        >
        {#if Object.keys(temporary).length}<button onclick={() => (temporary = {})}
                >{t('임시 변경 취소', 'Discard temporary settings')}</button
            >{/if}
    {/if}
    {#if book.failed}<p role="alert" class="st-warning">
            {t('기기에 캐릭터 설정을 저장할 수 없어요.', 'Could not save character settings on this device.')}
        </p>{/if}
{/snippet}

{#snippet say()}
    <div
        class="vn-speech"
        class:skill={!!skill}
        class:mono={monologue}
        class:onom={onom}
        bind:this={reading}
        data-emphasis={emphasis}
        style:--vn-spell={skill && config.spellColor === 'category' ? schools[skill]?.[2] : '#ffdb96'}
        data-spell-font={config.spellFont}
    >
        {#if label && !onom}<button
                class="vn-name"
                aria-label={t('화자 수정', 'Edit speaker') + ' · ' + label}
                onclick={() => panel('adjust')}>{label}</button
            >{/if}
        <p>
            {#if needsGlyphSpans}
                {#each lettering as glyph, i (glyph.start)}
                    {#if !remaining || glyph.end <= count}
                        <span
                            class:vn-glyph={config.textDelay > 0 && !instant && !calm && config.reveal !== 'type'}
                            data-in={config.reveal}
                        >
                            {#if glyph.mark}<span class="vn-styled" data-marks={glyph.mark} style:--index={i}
                                    >{speech.slice(glyph.start, glyph.end)}</span
                                >{:else}{speech.slice(glyph.start, glyph.end)}{/if}
                        </span>
                    {/if}
                {/each}
            {:else}{onom ? speech.trim().slice(1, -1) : copy}{/if}{#if !remaining}<span class="vn-cue" aria-hidden="true"
                >▾</span
            >{/if}
        </p>
    </div>
{/snippet}
{#snippet memories()}
    <div class="vn-track" use:followTrack>
        {#each prior as row}
            <div class="vn-echo" class:self={row.line.role === 'user'}>
                {#if nameFor(row)}<small>{nameFor(row)}</small>{/if}
                <p>{spoken(row)}</p>
            </div>
        {/each}
        {@render say()}
    </div>
{/snippet}
{#snippet visual(pic: Picture, name: string, fit = false)}
    <div class="vn-art" class:is-person={!!pic?.person} class:drift={config.drift && !pic?.person && !calm}>
        {#if pic}<StageImage
                image={pic}
                {fit}
                autoFit={!pic.person && direction.shotFit !== 'cover'}
                {name}
                {ko}
                soften={style !== 8 && (!!pic.art || !pic.person || (!back && pic.person))}
            />
        {:else if !back}<Interlude compact stage={style} {name} number={b.line.at + 1} />{/if}
    </div>
{/snippet}

<div
    class="novel"
    class:bare={hiding}
    class:noMedia={!art && !back && !standing.length}
    class:still={calm}
    class:glass={config.textOpacity < 88 && !calm}
    class:withScenery={back}
    class:letterboxed={config.letterbox || camera === 'letterbox'}
    data-palette={config.palette}
    data-stage={style + 1}
    data-font={config.bodyFont}
    data-caption={config.caption}
    style:--vn-leading={config.lineHeight / 100}
    style:--vn-shake={config.shake * 0.08 + 'px'}
    style:--vn-impact={config.effects / 100}
    data-camera={camera}
    data-position={direction.pos ?? 'middle'}
    style:--vn-size={config.textSize + 'px'}
    style:--vn-alpha={config.textOpacity / 100}
    style:--vn-dim={backdropDim(config, pixelScene?.time)}
    style:--vn-blur={(config.grading ? config.blur : 0) + 'px'}
    style:--vn-shade={config.grading ? config.vignette / 100 : 0}
    style:--vn-bars={config.bars + '%'}
    style:--vn-feather={config.feather + 'px'}
    style:--vn-image-y={config.backgroundY + '%'}
>
    <header class="vn-nav" inert={blocking || !!page}>
        <button onclick={goBack} aria-label={t('돌아가기', 'Back')}
            ><ChevronLeftIcon size={20} /><span>{desk.page.back ? t('돌아가기', 'Back') : t('채팅으로', 'Chat')}</span
            ></button
        >
        <strong>{chat.name || char.name}</strong>
        <button
            class="vn-direct"
            class:ready={usesDirector && !!directed[b.token]}
            aria-label={t('AI 연출', 'AI direction')}
            onclick={() => panel('model')}
        >
            <ClapperboardIcon size={17} /><span>{progress || t('연출', 'Direct')}</span>
        </button>
        <button class="vn-location" onclick={() => panel('backdrop')} aria-label={t('배경 설정', 'Backdrop settings')}>
            <MountainIcon size={17} /><span
                >{pixelScene
                    ? localName(pixelScene.place, places.get(pixelScene.place).label, ko)
                    : t('배경', 'Backdrop')}</span
            >
        </button>
        <button onclick={() => panel('design')} aria-label={t('모양', 'Styles')}
            ><LayoutGridIcon size={17} /><span>{stages[style][ko ? 0 : 1]}</span></button
        >
        <button onclick={() => panel('options')} aria-label={t('재생 설정', 'Playback settings')}
            ><Settings2Icon size={18} /></button
        >
    </header>
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div
        class="vn-scene"
        bind:clientWidth={windowW}
        bind:clientHeight={windowH}
        inert={blocking || !!page}
        use:gesturesOn={{
            disabled: () => !!page || blocking || working,
            settings: () => config,
            next: advance,
            previous,
            motion: () => !calm
        }}
    >
        {#if back}
            <div class="vn-back">
                <div class="vn-world" class:blurred={config.grading && config.blur > 0} use:lens={lensCue}>
                    {#if pixelScene}
                        <PixelStage
                            code={pixelCode}
                            {ko}
                            {config}
                            reduced={calm}
                            paused={!!page && page !== 'backdrop' && page !== 'adjust'}
                        />
                    {:else if baseArt}
                        <StageImage image={{ asset: baseArt }} name="" {ko} />
                    {:else if lastArt}
                        <StageImage image={lastArt} name="" {ko} />
                    {/if}
                </div>
            </div>
        {/if}
        {#if pixelScene && config.placeCard && !hiding && !calm}
            {#key pixelScene.place}<span class="vn-place" aria-hidden="true">{titleOf(pixelScene, ko)}</span>{/key}
        {/if}
        {#if pinned.length && !hiding && !sms}
            <button class="vn-meters" onclick={() => panel('status')} aria-label={t('고정한 상태', 'Pinned fields')}>
                {#each pinned as row}
                    <span><b>{row.label}</b> {row.value}</span>
                {/each}
            </button>
        {/if}
        {#if !hiding && !blocking}
            <div class="vn-rail" aria-hidden="true">
                <i class="vn-rail-fill" style:width={replyBeats.pct + '%'}></i>
                {#each replyBeats.cgMarks as mark}<b class="vn-rail-cg" style:left={mark + '%'}></b>{/each}
            </div>
        {/if}
        {#if standing.length && !sms}
            {#key rekeyTick}
                <StageCast
                    {ko}
                    {config}
                    {poses}
                    cast={standing}
                    {material}
                    token={b.token}
                    text={speech}
                    cue={direction}
                    still={calm}
                    hide={hiding}
                    speaking={remaining || speaking}
                    paused={!!page || blocking}
                    masks={book.data.masks}
                    {debut}
                    {reached}
                    {lensCue}
                />
            {/key}
        {/if}
        {#if !standing.length && !art && !back && !isReadingPreset}
            <Interlude stage={style} name={chat.name || char.name} number={b.line.at + 1} />
        {/if}
        <StageEffects {config} {skill} token={b.token} cue={direction} still={calm} />
        <FilmOverlay
            token={b.token}
            cue={direction}
            {reached}
            power={calm || !config.camera ? 0 : config.effects / 100}
            paused={!!page || blocking}
        />
        {#if !sms && style !== 2 && style !== 7 && !standing.length && art}
            {#key plateKey(art)}
                {@render visual(art, label, fitArt)}
            {/key}
        {/if}
        {#key b.token}
            {#if sms}
                <section class="vn-sms" class:mine={b.line.role === 'user'}>
                    <div class="vn-phone-meta">
                        <span class="vn-contact">
                            {#if contactIcon}<StageImage image={{ asset: contactIcon, person: true }} name="" {ko} />
                            {:else if phoneContact}{Array.from(phoneContact)[0]}
                            {:else}<MessageCircleIcon size={21} />{/if}
                        </span>
                        <div>
                            <small>{t('메시지', 'Messages')}</small>
                            <strong
                                >{phoneContact ||
                                    t(
                                        b.line.role === 'user' ? '보낸 문자' : '받은 문자',
                                        b.line.role === 'user' ? 'Sent' : 'Received'
                                    )}</strong
                            >
                        </div>
                        <MessageCircleIcon size={18} />
                    </div>
                    <div class="vn-thread" use:followTrack>
                        {#each priorSms as row}
                            <article class:self={row.line.role === 'user'}>
                                {#if nameFor(row)}<small>{nameFor(row)}</small>{/if}
                                <p>{spoken(row)}</p>
                            </article>
                        {/each}
                    </div>
                    {@render say()}
                </section>
            {:else if style === 2}
                <div class="vn-side">
                    {@render visual(art, label, !!art?.person)}
                    <div class="vn-caption">
                        <small>#{b.line.at + 1}</small><strong>{chat.name}</strong>
                    </div>
                </div>
                {@render memories()}
            {:else if style === 7}
                {@render memories()}
            {:else}
                {@render say()}
            {/if}
        {/key}
        {#if hiding}
            <button
                type="button"
                class="vn-unfold"
                onclick={(e) => {
                    e.stopPropagation()
                    hiding = false
                }}>▲ {t('대사창 펴기', 'Show dialogue')}</button
            >
        {/if}
    </div>
    <div class="vn-tools" inert={blocking || !!page}>
        {#if replay != null}<button
                onclick={() => {
                    move(replay)
                    replay = undefined
                }}><ArrowLeftIcon size={15} />{t('읽던 곳', 'Return')}</button
            >{/if}
        <button onclick={() => panel('history')} aria-label={t('기록', 'History')}
            ><HistoryIcon size={17} /><span>{t('기록', 'Log')}</span></button
        >
        <button class="vn-wide" disabled={last || (config.readOnlySkip && at >= unread)} onclick={skip}
            ><FastForwardIcon size={16} />{config.readOnlySkip
                ? t('읽은 곳만', 'Skip read')
                : t('마지막으로', 'To end')}</button
        >
        <button
            disabled={!!status?.busy || working || took || !!writing}
            aria-pressed={auto}
            onclick={() => (auto = !auto)}
            aria-label={t('자동 재생', 'Auto')}
        >
            {#if auto}<PauseIcon size={17} />{:else}<PlayIcon size={17} />{/if}<span>{t('자동', 'Auto')}</span>
        </button>
        <button
            onclick={() => {
                auto = false
                hiding = !hiding
            }}
            aria-label={t('대사창 접기', 'Hide UI')}
            ><EyeOffIcon size={16} /><span>{t('숨기기', 'Hide')}</span></button
        >
        <button onclick={() => panel('adjust')} aria-label={t('장면 조정', 'Scene')}
            ><SlidersHorizontalIcon size={17} /><span>{t('장면 조정', 'Scene')}</span></button
        >
        {#if voiceProblem}
            <button
                class="st-warning"
                onclick={() => {
                    voiceProblem = false
                    panel('sound')
                }}
                aria-label={t('캐릭터 음성이 멈췄어요. 소리 설정 열기', 'Character voice paused. Open sound settings.')}
                >TTS !</button
            >
        {/if}
        <button onclick={() => panel('source')} aria-label={t('더 보기', 'More')}
            ><MoreHorizontalIcon size={18} /></button
        >
        <div class="vn-spring"></div>
        <button
            disabled={!at || working}
            onclick={() => {
                auto = false
                move(at - 1)
            }}
            aria-label={t('이전', 'Previous')}><ChevronLeftIcon size={19} /></button
        >
        <small>{at + 1} / {beats.length}</small>
        <button class="vn-next" disabled={working} onclick={advance}>
            {#if last && !remaining}<MessageCircleIcon size={17} />{t('답장', 'Reply')}{:else}{t(
                    '다음',
                    'Next'
                )}<ChevronRightIcon size={18} />{/if}
        </button>
    </div>
    {#if opening || standby}
        <Opening
            {ko}
            title={chat.name || char.name}
            cast={roster}
            art={openArt}
            look={opening ? config.intro : curtain}
            still={calm}
            excerpt={standby && config.memory ? speech : ''}
            number={b.line.at + 1}
            waiting={standby ? t('답변을 기다리는 중…', 'Waiting for the reply…') : undefined}
            action={opening ? begin : () => inChat('stop')}
        />
    {:else if firstRun || (directing && !page)}
        <div class="vn-first">
            <section class="vn-slate">
                <ClapperboardIcon size={24} />
                {#if request}
                    <strong role="status">{t('장면을 연출하고 있어요', 'Directing the scene')} · {progress}</strong>
                    <p>{aux.label}</p>
                    <button onclick={stopDirection}>{t('멈추고 바로 읽기', 'Stop and read')}</button>
                {:else}
                    <strong>{t('AI 연출로 읽기', 'Read with AI direction')}</strong>
                    <p>
                        {t(
                            '이 채팅에서 답변을 열 때 표정과 인물 배치, 카메라와 배경을 함께 정해요. 저장된 장면은 다시 호출하지 않아요.',
                            'Opening a reply in this chat directs expressions, blocking, camera and scenery. Saved scenes play without another call.'
                        )}
                    </p>
                    <small>{aux.label} · {t('답변당 1회 호출', '1 call per reply')}</small>
                    <p>
                        {t(
                            '답변과 직전 두 문장, 인물·에셋 이름, 연출 설정',
                            'The reply, two preceding lines, cast and asset labels, direction settings'
                        )}{config.directorLore ? t(', 관련 로어북', ' and matched lore') : ''}{t(
                            '을 모델에 단 1회 보내요. 비용이 들 수 있어요.',
                            ' go to your model in a single call. Charges may apply.'
                        )}
                    </p>
                    <button class="vn-go" onclick={approve}>{t('AI 연출로 재생', 'Play with AI')}</button>
                    <div class="vn-choice">
                        <button onclick={() => setDirection('manual')}>{t('요청 없이 읽기', 'Read locally')}</button>
                        <button onclick={() => panel('model')}>{t('보낼 내용과 설정', 'Review & settings')}</button>
                    </div>
                {/if}
            </section>
        </div>
    {:else if pendingArt}
        <div class="vn-first">
            <section class="vn-slate">
                <strong role="status"
                    >{t('이 답변의 삽화를 그리는 중', 'Drawing this reply')} · {ongoing.current || 1} / {ongoing.total}</strong
                >
                <small>{t('먼저 읽으면 완성된 뒤에 그림이 떠요.', 'Read now and the image appears when ready.')}</small>
                <button class="vn-go" onclick={() => (passedArt = ongoing.ctrl)}
                    >{t('기다리지 않고 읽기', 'Read without waiting')}</button
                >
            </section>
        </div>
    {:else if !page && !noteHidden && (problem || progress)}
        <div class="vn-note" role="status" aria-live="polite">
            <button class="vn-note-body" onclick={() => panel('model')}>
                <ClapperboardIcon size={15} /><span>{problem || t('장면 연출 중', 'Directing') + ' · ' + progress}</span>
            </button>
            <button
                class="vn-note-close"
                aria-label={t('알림 닫기', 'Dismiss notification')}
                onclick={(e) => {
                    e.stopPropagation()
                    problem = ''
                    noteHidden = true
                }}
            >
                <XIcon size={14} />
            </button>
        </div>
    {/if}
    {#if page}
        <button class="vn-veil" class:vn-behind={standby} aria-label={t('닫기', 'Close')} onclick={() => panel('')}
        ></button>
        <aside
            class="vn-drawer story-ui"
            class:vn-album={page === 'album'}
            class:vn-expanded={albumWide}
            class:vn-behind={standby}
            inert={standby}
        >
            <div class="st-head">
                <div>
                    <h2>
                        {{
                            sound: t('소리와 음성', 'Audio & voice'),
                            cast: t('등장인물', 'Cast'),
                            design: t('화면 모양', 'Stage designs'),
                            backdrop: t('배경 설정', 'Backdrop settings'),
                            adjust: t('장면 조정', 'Direct this scene'),
                            history: t('기록', 'Log'),
                            options: t('재생 설정', 'Playback settings'),
                            print: t('이 문장의 삽화', 'Illustrate this line'),
                            source: t('원문과 이동', 'Source & navigation'),
                            album: t('장면 앨범', 'Scene album'),
                            status: t('상태창', 'Status'),
                            model: t('AI 연출', 'AI direction'),
                            reply: t('답장', 'Reply'),
                            swipe: t('답변 후보', 'Reply variants')
                        }[page]}
                    </h2>
                    <span
                        >{chat.name}{#if page !== 'album'}
                            · #{b.line.at + 1} · ¶{b.line.paragraph}{/if}</span
                    >
                </div>
                <button class="st-icon" aria-label={t('닫기', 'Close')} onclick={() => panel('')}
                    ><XIcon size={18} /></button
                >
            </div>
            {#if !hiddenImages && assets.failed}
                <button class="st-warning" onclick={() => assets.retry()}
                    >{t(
                        '일부 그림 목록을 못 불러왔어요. 다시 시도',
                        'Some image lists were unavailable. Retry'
                    )}</button
                >
            {/if}
            {#if page === 'album' && assets.pending}
                <p class="st-message" role="status">{t('장면의 그림 목록을 불러오는 중…', 'Loading scene images…')}</p>
            {:else if page === 'album'}
                <StageAlbum {ko} items={album} current={plateKey(art)} jump={visit} bind:expand={albumWide} />
            {:else}
                <div class="st-scroll st-stack">
                    {#if message}<p role="status" class="st-warning">{message}</p>{/if}
                    {#if page === 'backdrop' || page === 'options' || page === 'cast' || page === 'sound'}
                        {@render scopes()}
                    {/if}
                    {#if page === 'sound'}
                        <SoundPanel
                            {ko}
                            {book}
                            {config}
                            change={configure}
                            names={roleNames}
                            initial={subject}
                            {sound}
                            sample={speech}
                            route={speechRoute}
                            characterName={char.name}
                            bind:voiceGrant
                            bind:voiceProblem
                        />
                    {:else if page === 'cast'}
                        <CastPanel
                            {ko}
                            {config}
                            change={configure}
                            {book}
                            {material}
                            names={roleNames}
                            active={subject}
                            mood={b.text}
                            face={direction.face}
                            hidden={hiddenImages}
                            bind:tab={castTab}
                            onRekey={() => (rekeyTick += 1)}
                        >
                            {#snippet replies()}
                                {#key b.token}
                                    <Reactions
                                        {ko}
                                        cast={sms ? [] : standing}
                                        cue={direction}
                                        {material}
                                        recent={[...prior, b].map((row) => spoken(row))}
                                        note={book.data.touchNotes ?? ''}
                                        model={available && !request ? aux.label : ''}
                                        ask={askForResponse}
                                        apply={applyResponse}
                                    />
                                {/key}
                            {/snippet}
                        </CastPanel>
                    {:else if page === 'backdrop'}
                        <BackdropPanel
                            {ko}
                            {config}
                            change={configure}
                            active={scene}
                            hide={hiddenImages}
                            assets={backgrounds.map((row) => row[0])}
                        />
                    {:else if page === 'design'}
                        <div class="vn-presets">
                            {#each stages as pair, i}
                                <button aria-pressed={i === style} onclick={() => (audition = i)}>
                                    <span class="vn-diagram" data-template={i + 1}><i></i><i></i><i></i></span>
                                    <span>{pair[ko ? 0 : 1]}</span>
                                </button>
                            {/each}
                        </div>
                        <div class="st-row">
                            <button
                                onclick={() => {
                                    preferences({ stage: style })
                                    shelf.change({ stage: undefined })
                                    panel('')
                                }}>{t('기기 기본으로', 'Set default')}</button
                            >
                            <button
                                class="st-primary"
                                onclick={() => {
                                    shelf.change({ stage: style })
                                    panel('')
                                }}>{t('이 채팅에 적용', 'Apply to chat')}</button
                            >
                        </div>
                    {:else if page === 'adjust'}
                        <p class="st-quote">{b.text}</p>
                        <label
                            >{t('화자', 'Speaker')}<input
                                class="st-fill"
                                maxlength="60"
                                value={actor}
                                oninput={(e) =>
                                    Object.assign(changes, {
                                        name: e.currentTarget.value,
                                        subject: e.currentTarget.value
                                    })}
                            /></label
                        >
                        <div class="st-row">
                            {#each roleNames.filter((n) => !isSimulatorCover(material, n)) as name}
                                <button
                                    aria-pressed={name === actor}
                                    onclick={() => Object.assign(changes, { name, subject: name })}
                                    >{actorDisplayName(material, name)}</button
                                >
                            {/each}
                            <button onclick={() => (changes.name = '')}>{t('이름 없음', 'Unnamed')}</button>
                        </div>
                        <label
                            >{t('그림', 'Art')}
                            <select
                                value={changes.art ?? 'auto'}
                                onchange={(e) => (changes.art = e.currentTarget.value as StageOverride['art'])}
                            >
                                <option value="auto">{t('현재 삽화 우선', 'Current art first')}</option><option
                                    value="cast">{t('인물 중심', 'Portrait')}</option
                                ><option value="scene">{t('삽화만', 'Scene only')}</option><option value="none"
                                    >{t('숨기기', 'Hide')}</option
                                >
                            </select>
                        </label>
                        <label class="vn-field"
                            >{t('화면에 보일 인물', 'On screen')}
                            <select value={subject} onchange={(e) => (changes.subject = e.currentTarget.value)}>
                                <option value="">{t('인물 없음', 'No subject')}</option>
                                {#each roleNames as name}<option value={name}>{actorDisplayName(material, name)}</option>{/each}
                            </select>
                        </label>
                        {#if emotion.length}
                            <label
                                >{t('표정', 'Expression')}<select
                                    value={changes.face ?? ''}
                                    onchange={(e) => {
                                        changes.face = e.currentTarget.value
                                        changes.art = 'cast'
                                    }}
                                >
                                    <option value="">{t('대표 이미지', 'Profile')}</option>
                                    {#each emotion as pair}<option value={pair.key}>{pair.owner} · {pair.name}</option
                                        >{/each}
                                </select></label
                            >
                        {/if}
                        {#if backgrounds.length}
                            <label
                                >{t('배경', 'Backdrop')}<select
                                    value={changes.background ?? ''}
                                    onchange={(e) => {
                                        changes.background = e.currentTarget.value
                                        changes.scenery = undefined
                                        chooseScene = false
                                    }}
                                >
                                    <option value="">{t('기본', 'Default')}</option>
                                    {#each backgrounds as pair}<option value={pair[0]}>{pair[0]}</option>{/each}
                                </select></label
                            >
                        {/if}
                        <button
                            aria-pressed={chooseScene}
                            onclick={() => {
                                chooseScene = !chooseScene
                                if (!chooseScene) changes.scenery = undefined
                            }}
                        >
                            <MountainIcon size={16} />{t('이 장면의 픽셀 배경', 'Set scene backdrop')}
                        </button>
                        {#if chooseScene}
                            <SceneChooser
                                {ko}
                                {config}
                                code={changes.scenery || scene.key}
                                choose={(key) => {
                                    changes.scenery = key
                                    changes.background = undefined
                                }}
                                hide={hiddenImages}
                            />
                        {/if}
                        <div class="st-row">
                            {#each ['left', 'middle', 'right'] as const as pos, i}
                                <button
                                    aria-pressed={(changes.pos ?? 'middle') === pos}
                                    onclick={() => (changes.pos = pos)}
                                    >{(ko ? ['왼쪽', '가운데', '오른쪽'] : ['Left', 'Center', 'Right'])[i]}</button
                                >
                            {/each}
                        </div>
                        <DirectorFields {ko} bind:changes />
                        <CueEditor {ko} {speech} {subject} names={roleNames} faces={emotion} bind:changes />
                        {#if b.actor && changes.name && changes.name !== b.actor}
                            <label
                                ><input type="checkbox" bind:checked={sameName} />{t(
                                    '앞에서 같은 화자도 수정',
                                    'Also change this speaker in prior scenes'
                                )} · {beats
                                    .slice(0, at)
                                    .filter((row) => row.actor === b.actor && !currentPrefs[row.token]).length}</label
                            >
                        {/if}
                        <button onclick={() => panel('model')}
                            >{t('AI로 답변 전체 연출하기', 'Direct this reply with AI')}</button
                        >
                        <div class="st-row">
                            <button onclick={() => (changes = { ...bases[b.token] })}>{t('초기화', 'Reset')}</button>
                            {#if changes.events?.length}<button onclick={() => saveScene(true)}
                                    ><PlayIcon size={15} />{t('적용 후 다시 재생', 'Apply & replay')}</button
                                >{/if}
                            <button class="st-primary st-push" onclick={() => saveScene()}>{t('적용', 'Apply')}</button>
                        </div>
                    {:else if page === 'model'}
                        <DirectionPanel
                            {ko}
                            {chat}
                            {config}
                            {scopes}
                            {guide}
                            current={b}
                            {live}
                            {standing}
                            {direction}
                            {art}
                            {baseArt}
                            {pixelCode}
                            bind:repair
                            {undoable}
                            undo={undoLine}
                            adjust={() => panel('adjust')}
                            change={configure}
                            {book}
                            model={aux}
                            {available}
                            choice={directorChoice}
                            {authorized}
                            {plans}
                            {takes}
                            {progress}
                            {problem}
                            {approve}
                            manual={setDirection}
                            run={once}
                            stop={stopDirection}
                        />
                    {:else if page === 'status'}
                        <StatusPanel
                            {ko}
                            {shelf}
                            tags={statusTags}
                            pins={statusPins}
                            hints={fieldHints}
                            items={statuses}
                            jump={(i) => {
                                if (i !== at) {
                                    replay ??= at
                                    move(i, false)
                                }
                                panel('')
                            }}
                        />
                    {:else if page === 'history'}
                        <label
                            >{t('대사와 화자 찾기', 'Find line or speaker')}
                            <input
                                type="search"
                                class="st-fill"
                                bind:value={logQuery}
                                oninput={() => (logLimit = 75)}
                            />
                        </label>
                        <div class="vn-choice">
                            {#if !hiddenImages}<button onclick={() => panel('album')}
                                    ><ImagesIcon size={15} />{t('장면 앨범', 'Scene album')}</button
                                >{/if}
                            <button
                                disabled={!at}
                                onclick={() => {
                                    replay ??= at
                                    move(0, false)
                                    panel('')
                                }}>{t('처음으로', 'First')}</button
                            >
                            {#if unread < at}<button
                                    onclick={() => {
                                        replay ??= at
                                        move(unread, false)
                                        panel('')
                                    }}>{t('처음 안 읽은 곳', 'First unread')}</button
                                >{/if}
                        </div>
                        {#each history.slice(0, logLimit) as { row, i }}
                            <button
                                class="vn-line"
                                aria-current={i === at ? 'step' : undefined}
                                onclick={() => {
                                    replay ??= at
                                    move(i, false)
                                    panel('')
                                }}
                            >
                                <small
                                    >#{row.line.at + 1} · ¶{row.line.paragraph}{#if nameFor(row)}
                                        · {nameFor(row)}{/if}</small
                                >{spoken(row)}
                            </button>
                            {#if i === startedAt}<div class="vn-new">
                                    {t('여기부터 새 글', 'New this session')}
                                </div>{/if}
                        {:else}<small>{t('일치하는 대목이 없어요.', 'No matches.')}</small>{/each}
                        {#if history.length > logLimit}<button onclick={() => (logLimit += 75)}
                                >{t('이전 기록 더 보기', 'Show earlier lines')}</button
                            >{/if}
                    {:else if page === 'options'}
                        <PlaybackPanel
                            {ko}
                            {config}
                            change={configure}
                            open={(name) => {
                                if (name === 'cast') castTab = 0
                                panel(name)
                            }}
                            openCutout={() => {
                                castTab = 2
                                panel('cast')
                            }}
                            bind:tab={playbackTab}
                            hide={() => {
                                panel('')
                                hiding = true
                            }}
                            preview={() => {
                                panel('')
                                started = false
                            }}
                        />
                    {:else if page === 'print' && !hiddenImages}
                        {#key b.token}
                            <StagePrint
                                {ko}
                                {beats}
                                {at}
                                cue={direction}
                                who={subject}
                                model={aux}
                                {char}
                                {chat}
                                background={pixelCode}
                                {plates}
                                ask={askForResponse}
                                choose={selectPrint}
                                resize={sizePrint}
                                locked={working || !!request}
                                active={plateKey(art)}
                            />
                        {/key}
                    {:else if page === 'source' || page === 'print'}
                        <p class="st-quote">{b.line.text}</p>
                        <button onclick={() => panel('status')} aria-keyshortcuts="I"
                            ><ChartNoAxesColumnIcon size={16} />{t('상태창', 'Status')}</button
                        >
                        {#if !hiddenImages}
                            <button onclick={() => panel('print')}
                                ><ImagesIcon size={16} />{t('이 문장의 삽화', 'Illustrate this line')}</button
                            >
                            <button onclick={() => panel('album')} aria-keyshortcuts="G"
                                ><ImagesIcon size={16} />{t('장면 앨범', 'Scene album')}</button
                            >
                            <section class="vn-group">
                                <h3>{t('이 답변의 삽화', 'Illustrations for this reply')}</h3>
                                {#if ongoing}
                                    <small role="status"
                                        >{t('그리는 중', 'Drawing')} · {ongoing.current || 1} / {ongoing.total}</small
                                    >
                                    <button disabled={ongoing.stage === 'save'} onclick={() => ongoing.ctrl.abort()}
                                        >{t('삽화 생성 중지', 'Stop illustration')}</button
                                    >
                                {:else}
                                    <button disabled={drawing.busy || working} onclick={draw}>{drawing.title}</button>
                                    <small class="st-muted"
                                        >{t(
                                            '채팅의 삽화 설정을 사용해요. 모델 호출과 이미지 생성에 비용이 들 수 있어요.',
                                            'Uses the chat’s art settings. Text and image generation may incur charges.'
                                        )}</small
                                    >
                                {/if}
                            </section>
                        {/if}
                        <button onclick={() => inChat('show', { spot })}
                            >{t('채팅에서 원문 보기', 'Show in chat')}</button
                        >
                        <button onclick={() => openMode({ mode: 'reader', spot }, spot)}
                            ><BookOpenIcon size={16} />{t('여기부터 이북으로', 'Read as ebook')}</button
                        >
                        <button
                            onclick={() => {
                                shelf.confirm(b.line.at)
                                panel('')
                            }}>{t('이 답변 끝까지 읽음', 'Mark this reply read')}</button
                        >
                        <button
                            onclick={() => {
                                panel('')
                                move(0)
                            }}>{t('처음부터', 'From the beginning')}</button
                        >
                        <button
                            disabled={config.readOnlySkip ? b.line.at > desk.end : last}
                            onclick={() => {
                                panel('')
                                skip()
                            }}
                            >{config.readOnlySkip
                                ? t('읽은 곳만 넘기기', 'Skip read sections')
                                : t('마지막으로', 'To end')}</button
                        >
                        {#if last && b.line.role === 'char'}<button onclick={() => panel('swipe')}
                                >{t('답변 후보와 재생성', 'Variants and reroll')}</button
                            >{/if}
                    {:else if page === 'swipe'}
                        <p>
                            {t(
                                '후보를 바꾸면 채팅에 표시되는 답변도 바뀌어요.',
                                'Changing variants also changes the active reply in chat.'
                            )}
                        </p>
                        {#if item.swipes?.length > 1}
                            <div class="st-row">
                                <button onclick={() => alternative(-1)}
                                    ><ArrowLeftIcon size={16} />{t('이전 후보', 'Previous')}</button
                                >
                                {(item.swipeId ?? 0) + 1}/{item.swipes.length}<button onclick={() => alternative(1)}
                                    >{t('다음 후보', 'Next')}<ArrowRightIcon size={16} /></button
                                >
                            </div>
                        {/if}
                        <button onclick={() => (confirmNew = true)}
                            >{t('새 답변 받기', 'Request another answer')}</button
                        >
                        {#if confirmNew}
                            <p class="st-warning">
                                {model.label} · {t('새 요청에 비용이 들 수 있어요.', 'A new request may incur costs.')}
                            </p>
                            <button class="st-primary" disabled={working || !model.id} onclick={() => deliver(true)}
                                >{t('재생성 요청', 'Confirm reroll')}</button
                            >
                        {/if}
                    {:else if page === 'reply'}
                        <p class="st-quote">{b.text}</p>
                        <strong>{model.label || t('모델 연결 확인', 'Check model settings')}</strong>
                        <small
                            >{t('자동 삽화', 'Automatic art')} · {DBState.db.illustrationAuto?.length
                                ? t('설정에 따름', 'Per settings')
                                : t('꺼짐', 'Off')}</small
                        >
                        {#if took}
                            <p class="st-note">
                                {t(
                                    '채팅에 쓰던 글이나 첨부가 있어요. 원래 입력창에서 이어서 보내세요.',
                                    'Draft or attachments found. Continue in the original composer.'
                                )}
                            </p>
                            <button onclick={() => inChat('focus')}>{t('채팅에서 답하기', 'Reply in chat')}</button>
                        {:else if working || status?.busy}
                            <p role="status">{t('답변을 기다리는 중…', 'Waiting for a response…')}</p>
                            <button onclick={() => inChat('stop')}
                                ><SquareIcon size={16} />{t('생성 중지', 'Stop generation')}</button
                            >
                        {:else}
                            {#each replies as choice}<button onclick={() => (writing = choice)}>{choice}</button>{/each}
                            {#if retry}<button onclick={() => (writing = retry)}
                                    >{t('보낸 문장 불러오기', 'Recover sent text')}</button
                                >{/if}
                            <textarea
                                rows="4"
                                bind:value={writing}
                                aria-label={t('답장', 'Reply')}
                                placeholder={t('다음 이야기를 이어 가세요… (Ctrl+Enter 전송)', 'Continue the story… (Ctrl+Enter to send)')}
                                onkeydown={(e) => {
                                    if (!e.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                        e.preventDefault()
                                        if (writing.trim() && model.id && !writing.trim().startsWith('/')) void deliver()
                                    }
                                }}
                            ></textarea>
                            <button
                                class="st-primary"
                                disabled={!writing.trim() || !model.id || writing.trim().startsWith('/')}
                                onclick={() => deliver()}><SendIcon size={16} />{t('보내기', 'Send')}</button
                            >
                            <button onclick={() => inChat('focus')}>{t('채팅으로', 'Back to chat')}</button>
                        {/if}
                    {/if}
                </div>
            {/if}
        </aside>
    {/if}
</div>
