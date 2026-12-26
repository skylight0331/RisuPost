// In-app update: the pure parts (version order, the shell's status, when an
// install may start). The runtime is appUpdate.svelte.ts; what gets installed
// is decided by the shell (src-tauri/src/updater.rs, android AppUpdater.kt),
// never by the page.

export type UpdatePhase =
    | 'idle' | 'checking' | 'upToDate' | 'available' | 'confirming'
    | 'downloading' | 'verifying' | 'installing' | 'failed'

export interface AvailableUpdate {
    version: string
    notes: string
    /** ms since epoch, or null */
    date: number | null
}

export interface UpdateStatus {
    supported: boolean
    platform: 'windows' | 'android' | 'ios'
    current: string
    phase: UpdatePhase
    available: AvailableUpdate | null
    checkedAt: number | null
    error: { code: string, message: string } | null
    progress: { received: number, total: number | null } | null
    targetVersion?: string | null
    targetIsDowngrade?: boolean
    releasePage: string
    testBuild: boolean
}

export interface ReleaseAssetLinks {
    windowsSetup: string | null
    macosDmg: string | null
    linuxAppImage: string | null
    linuxDeb: string | null
    androidArm64: string | null
    androidUniversal: string | null
    iosIpa: string | null
}

export interface ReleaseVersionEntry {
    version: string
    tag: string
    publishedAt: string | null
    notes: string
    url: string
    hasUpdaterManifest: boolean
    assets: ReleaseAssetLinks
}

export interface ReleaseCatalog {
    current: string
    repo: string
    platform: string
    canAutoSwitch: boolean
    minVersion: string
    cachedAt: number | null
    releases: ReleaseVersionEntry[]
}

const PHASES: UpdatePhase[] = ['idle', 'checking', 'upToDate', 'available', 'confirming', 'downloading', 'verifying', 'installing', 'failed']

type Semver = { core: [number, number, number], pre: string[] }

/** `1.2.3`, `v1.2.3`, `1.2.3-beta.1` (build metadata ignored); null otherwise. */
export function parseSemver(text: string): Semver | null {
    const m = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(text ?? '').trim())
    if (!m) return null
    const core: [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])]
    if (core.some(n => !Number.isSafeInteger(n))) return null
    const pre = m[4] ? m[4].split('.') : []
    if (pre.some(p => p === '')) return null
    return { core, pre }
}

/** semver order: <0 when a is older than b, 0 when equal, >0 when newer; null if either is not semver. */
export function compareSemver(a: string, b: string): number | null {
    const x = parseSemver(a)
    const y = parseSemver(b)
    if (!x || !y) return null
    for (let i = 0; i < 3; i++) {
        if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i]
    }
    // A release is newer than its pre-releases.
    if (x.pre.length === 0 || y.pre.length === 0) return y.pre.length - x.pre.length
    for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
        const p = x.pre[i]
        const q = y.pre[i]
        if (p === undefined) return -1
        if (q === undefined) return 1
        const pn = /^\d+$/.test(p)
        const qn = /^\d+$/.test(q)
        if (pn && qn) {
            const d = Number(p) - Number(q)
            if (d !== 0) return d
        } else if (pn !== qn) {
            return pn ? -1 : 1
        } else if (p !== q) {
            return p < q ? -1 : 1
        }
    }
    return 0
}

/** Strictly newer only; anything that is not plain semver never counts. */
export function isNewerVersion(current: string, offered: string): boolean {
    const order = compareSemver(offered, current)
    return order !== null && order > 0
}

function str(v: unknown, max = 500): string {
    return typeof v === 'string' ? v.slice(0, max) : ''
}
function num(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * The shell's status as the page uses it, or null when there is no updater.
 * An offered version that is not newer than the running one is dropped here
 * too (the shells already refuse it).
 */
export function parseUpdateStatus(raw: unknown): UpdateStatus | null {
    if (!raw || typeof raw !== 'object') return null
    const r = raw as Record<string, unknown>
    if (r.supported !== true) return null
    const platform = r.platform === 'android' ? 'android' : r.platform === 'windows' ? 'windows' : r.platform === 'ios' ? 'ios' : null
    const current = str(r.current, 64)
    if (!platform || !parseSemver(current)) return null
    let phase: UpdatePhase = PHASES.includes(r.phase as UpdatePhase) ? r.phase as UpdatePhase : 'idle'
    let available: AvailableUpdate | null = null
    if (r.available && typeof r.available === 'object') {
        const a = r.available as Record<string, unknown>
        const version = str(a.version, 64)
        if (isNewerVersion(current, version)) {
            available = { version: version.replace(/^v/, ''), notes: str(a.notes, 20000), date: num(a.date) }
        }
    }
    const rawTarget = str(r.targetVersion, 64)
    const targetVersion = rawTarget && parseSemver(rawTarget) ? rawTarget.replace(/^v/, '') : null
    const targetIsDowngrade = r.targetIsDowngrade === true
    if (!available && phase === 'available') phase = 'upToDate'
    if (!available && !targetVersion && phase === 'confirming') phase = 'upToDate'
    let error: UpdateStatus['error'] = null
    if (r.error && typeof r.error === 'object') {
        const e = r.error as Record<string, unknown>
        error = { code: str(e.code, 64) || 'ERROR', message: str(e.message, 1000) }
    }
    let progress: UpdateStatus['progress'] = null
    if (r.progress && typeof r.progress === 'object') {
        const p = r.progress as Record<string, unknown>
        const received = num(p.received)
        if (received !== null) progress = { received: Math.max(0, received), total: num(p.total) }
    }
    const page = str(r.releasePage, 300)
    return {
        supported: true,
        platform,
        current: current.replace(/^v/, ''),
        phase,
        available,
        checkedAt: num(r.checkedAt),
        error,
        progress,
        ...(targetVersion ? { targetVersion, targetIsDowngrade } : {}),
        releasePage: /^https:\/\/github\.com\//.test(page) ? page : '',
        testBuild: r.testBuild === true,
    }
}

/** 0..100, or null when the size is not known yet. */
export function progressPercent(progress: UpdateStatus['progress']): number | null {
    if (!progress || !progress.total || progress.total <= 0) return null
    return Math.max(0, Math.min(100, Math.floor(progress.received / progress.total * 100)))
}

/** 'unsaved': this screen's changes did not reach the server (checked by the runtime). */
export type InstallBlock = 'generating' | 'syncing' | 'working' | 'nothing' | 'unsaved'

/** Why an install must not start now, or null when it may. */
export function installBlockReason(input: { status: UpdateStatus | null, generating: boolean }): InstallBlock | null {
    const { status } = input
    if (!status?.available) return 'nothing'
    if (status.phase === 'checking' || status.phase === 'confirming' || status.phase === 'downloading'
        || status.phase === 'verifying' || status.phase === 'installing') return 'working'
    if (input.generating) return 'generating'
    return null
}

export const AUTO_CHECK_FIRST_MS = 20_000
export const AUTO_CHECK_INTERVAL_MS = 6 * 3600_000
/** Coming back to the app checks again only after this long. */
export const AUTO_CHECK_ON_RETURN_MS = 3600_000

/** Whether an automatic check is due (never when switched off). */
export function autoCheckDue(input: { enabled: boolean, lastAutoCheck: number | null, now: number, minGapMs: number }): boolean {
    if (!input.enabled) return false
    if (input.lastAutoCheck === null) return true
    const elapsed = input.now - input.lastAutoCheck
    // A clock set back counts as due rather than never.
    return elapsed < 0 || elapsed >= input.minGapMs
}

function githubUrl(v: unknown): string | null {
    const u = str(v, 500)
    return /^https:\/\/github\.com\//.test(u) ? u : null
}

/** Parses `/api/app/update/releases` output, keeping only verified github.com release links. */
export function parseReleaseCatalog(raw: unknown): ReleaseCatalog | null {
    if (!raw || typeof raw !== 'object') return null
    const r = raw as Record<string, unknown>
    const current = str(r.current, 64).replace(/^v/, '')
    if (!parseSemver(current)) return null
    const repo = str(r.repo, 200)
    const minVersion = str(r.minVersion, 64).replace(/^v/, '') || '0.9.0'
    const list = Array.isArray(r.releases) ? r.releases : []
    const releases: ReleaseVersionEntry[] = []
    for (const item of list) {
        if (!item || typeof item !== 'object') continue
        const o = item as Record<string, unknown>
        const version = str(o.version, 64).replace(/^v/, '')
        const parsed = parseSemver(version)
        if (!parsed || parsed.pre.length > 0) continue
        const cmpMin = compareSemver(version, minVersion)
        if (cmpMin === null || cmpMin < 0) continue
        const a = (o.assets && typeof o.assets === 'object' ? o.assets : {}) as Record<string, unknown>
        const url = githubUrl(o.url) ?? (repo ? `https://github.com/${repo}/releases/tag/v${version}` : '')
        releases.push({
            version,
            tag: str(o.tag, 64) || `v${version}`,
            publishedAt: typeof o.publishedAt === 'string' ? o.publishedAt.slice(0, 64) : null,
            notes: str(o.notes, 12000),
            url,
            hasUpdaterManifest: o.hasUpdaterManifest === true,
            assets: {
                windowsSetup: githubUrl(a.windowsSetup),
                macosDmg: githubUrl(a.macosDmg),
                linuxAppImage: githubUrl(a.linuxAppImage),
                linuxDeb: githubUrl(a.linuxDeb),
                androidArm64: githubUrl(a.androidArm64),
                androidUniversal: githubUrl(a.androidUniversal),
                iosIpa: githubUrl(a.iosIpa),
            },
        })
    }
    return {
        current,
        repo,
        platform: str(r.platform, 32),
        canAutoSwitch: r.canAutoSwitch === true,
        minVersion,
        cachedAt: num(r.cachedAt),
        releases,
    }
}

export type VersionSwitchBlock = InstallBlock | 'same' | 'unsupported'

/** Why a manual version switch / downgrade must not start now, or null when it may. */
export function versionSwitchBlockReason(input: {
    status: UpdateStatus | null
    generating: boolean
    current: string
    target: string
    minVersion?: string
}): VersionSwitchBlock | null {
    const min = input.minVersion ?? '0.9.0'
    const parsedTarget = parseSemver(input.target)
    if (!parsedTarget || parsedTarget.pre.length > 0) return 'unsupported'
    const cmpMin = compareSemver(input.target, min)
    if (cmpMin === null || cmpMin < 0) return 'unsupported'
    const cmpCur = compareSemver(input.target, input.current)
    if (cmpCur === 0) return 'same'
    const phase = input.status?.phase
    if (phase === 'checking' || phase === 'confirming' || phase === 'downloading'
        || phase === 'verifying' || phase === 'installing') return 'working'
    if (input.generating) return 'generating'
    return null
}
