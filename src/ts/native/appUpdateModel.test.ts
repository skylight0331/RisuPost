import { describe, expect, it } from 'vitest'
import {
    autoCheckDue, compareSemver, installBlockReason, isNewerVersion, parseReleaseCatalog, parseSemver,
    parseUpdateStatus, progressPercent, versionSwitchBlockReason, type UpdateStatus,
} from './appUpdateModel'

describe('semver order', () => {
    it('orders core versions numerically', () => {
        expect(compareSemver('0.6.10', '0.6.9')).toBeGreaterThan(0)
        expect(compareSemver('0.7.0', '0.6.99')).toBeGreaterThan(0)
        expect(compareSemver('1.0.0', '0.99.99')).toBeGreaterThan(0)
        expect(compareSemver('0.6.3', '0.6.3')).toBe(0)
        expect(compareSemver('v0.6.3', '0.6.3')).toBe(0)
        expect(compareSemver('0.6.3+build.5', '0.6.3')).toBe(0)
    })
    it('puts a release after its pre-releases', () => {
        expect(compareSemver('0.7.0', '0.7.0-beta.2')).toBeGreaterThan(0)
        expect(compareSemver('0.7.0-beta.10', '0.7.0-beta.2')).toBeGreaterThan(0)
        expect(compareSemver('0.7.0-beta', '0.7.0-alpha')).toBeGreaterThan(0)
        expect(compareSemver('0.7.0-1', '0.7.0-alpha')).toBeLessThan(0)
        expect(compareSemver('0.7.0-beta', '0.7.0-beta.1')).toBeLessThan(0)
    })
    it('refuses what is not semver', () => {
        for (const bad of ['', '0.6', '0.6.3.1', '00.6.3', 'latest', '0.6.x', '1.2.3-', '1.2.3-a..b', ' ']) {
            expect(parseSemver(bad), bad).toBeNull()
            expect(compareSemver(bad, '0.6.3'), bad).toBeNull()
        }
    })
    it('counts only strictly newer versions', () => {
        expect(isNewerVersion('0.6.3', '0.7.0')).toBe(true)
        expect(isNewerVersion('0.6.3', '0.6.3')).toBe(false)
        expect(isNewerVersion('0.6.3', '0.6.2')).toBe(false)
        expect(isNewerVersion('0.7.0', '0.7.0-rc.1')).toBe(false)
        expect(isNewerVersion('0.6.3', 'garbage')).toBe(false)
        expect(isNewerVersion('garbage', '9.9.9')).toBe(false)
    })
})

const base = {
    supported: true, platform: 'windows', current: '0.6.3', phase: 'available',
    available: { version: '0.7.0', notes: 'Fixes', date: 1764000000000 },
    checkedAt: 1764000000000, error: null, progress: null,
    releasePage: 'https://github.com/o/r/releases/latest', testBuild: false,
}

describe('shell status', () => {
    it('reads a status the shells send', () => {
        const s = parseUpdateStatus(base)!
        expect(s.platform).toBe('windows')
        expect(s.available).toEqual({ version: '0.7.0', notes: 'Fixes', date: 1764000000000 })
        expect(s.phase).toBe('available')
        expect(parseUpdateStatus({ ...base, platform: 'android', progress: { received: 10, total: 40 } })!.progress).toEqual({ received: 10, total: 40 })
    })
    it('reads the notice-only status of the iOS shell (crates/ios update.rs)', () => {
        const s = parseUpdateStatus({ ...base, platform: 'ios', progress: null, releasePage: 'https://github.com/o/r/releases/latest' })!
        expect(s.platform).toBe('ios')
        expect(s.available?.version).toBe('0.7.0')
        expect(s.releasePage).toBe('https://github.com/o/r/releases/latest')
    })
    it('is null without an updater', () => {
        expect(parseUpdateStatus(null)).toBeNull()
        expect(parseUpdateStatus({ supported: false })).toBeNull()
        expect(parseUpdateStatus({ ...base, platform: 'linux' })).toBeNull()
        expect(parseUpdateStatus({ ...base, current: 'dev' })).toBeNull()
    })
    it('drops an offer that is not newer than the running version', () => {
        for (const version of ['0.6.3', '0.6.2', 'v0.6.3', 'nope', '']) {
            const s = parseUpdateStatus({ ...base, available: { version, notes: '', date: null } })!
            expect(s.available, version).toBeNull()
            expect(s.phase).toBe('upToDate')
        }
    })
    it('keeps release pages on github.com only', () => {
        expect(parseUpdateStatus({ ...base, releasePage: 'https://evil.example/releases' })!.releasePage).toBe('')
        expect(parseUpdateStatus({ ...base, releasePage: 'javascript:alert(1)' })!.releasePage).toBe('')
    })
    it('clips long notes and unknown phases', () => {
        const s = parseUpdateStatus({ ...base, phase: 'explode', available: { version: '0.7.0', notes: 'x'.repeat(50000), date: 'soon' } })!
        expect(s.phase).toBe('idle')
        expect(s.available!.notes.length).toBe(20000)
        expect(s.available!.date).toBeNull()
    })
    it('computes download progress', () => {
        expect(progressPercent(null)).toBeNull()
        expect(progressPercent({ received: 5, total: null })).toBeNull()
        expect(progressPercent({ received: 25, total: 100 })).toBe(25)
        expect(progressPercent({ received: 200, total: 100 })).toBe(100)
    })
})

describe('when an install may start', () => {
    const status = parseUpdateStatus(base) as UpdateStatus
    it('starts only with an offer, nothing running, no reply generating regardless of sync', () => {
        expect(installBlockReason({ status, generating: false })).toBeNull()
        expect(installBlockReason({ status, generating: true })).toBe('generating')
        expect(installBlockReason({ status: null, generating: false })).toBe('nothing')
        expect(installBlockReason({ status: { ...status, available: null }, generating: false })).toBe('nothing')
        for (const phase of ['checking', 'confirming', 'downloading', 'verifying', 'installing'] as const) {
            expect(installBlockReason({ status: { ...status, phase }, generating: false }), phase).toBe('working')
        }
        // A failed attempt may be retried.
        expect(installBlockReason({ status: { ...status, phase: 'failed' }, generating: false })).toBeNull()
    })
})

describe('automatic checks', () => {
    it('are due on first run and after the gap, never when switched off', () => {
        expect(autoCheckDue({ enabled: true, lastAutoCheck: null, now: 1000, minGapMs: 3600_000 })).toBe(true)
        expect(autoCheckDue({ enabled: true, lastAutoCheck: 1000, now: 1000 + 3599_999, minGapMs: 3600_000 })).toBe(false)
        expect(autoCheckDue({ enabled: true, lastAutoCheck: 1000, now: 1000 + 3600_000, minGapMs: 3600_000 })).toBe(true)
        expect(autoCheckDue({ enabled: true, lastAutoCheck: 5000, now: 1000, minGapMs: 3600_000 })).toBe(true)
        expect(autoCheckDue({ enabled: false, lastAutoCheck: null, now: 1000, minGapMs: 0 })).toBe(false)
    })
})

describe('version switch / downgrade', () => {
    it('preserves confirming phase when targetVersion is set for a downgrade', () => {
        const s = parseUpdateStatus({
            ...base,
            current: '1.5.2',
            phase: 'confirming',
            available: null,
            targetVersion: '1.5.1',
            targetIsDowngrade: true,
        })!
        expect(s.phase).toBe('confirming')
        expect(s.targetVersion).toBe('1.5.1')
        expect(s.targetIsDowngrade).toBe(true)
    })

    it('parses release catalog with 0.9.0 floor and github-only URLs', () => {
        const cat = parseReleaseCatalog({
            current: 'v1.5.2',
            repo: 'skylight0331/RisuPost',
            platform: 'windows',
            canAutoSwitch: true,
            minVersion: '0.9.0',
            cachedAt: 1764000000000,
            releases: [
                {
                    version: '1.5.1',
                    tag: 'v1.5.1',
                    publishedAt: '2026-12-26T00:00:00Z',
                    notes: 'Fixes',
                    url: 'https://github.com/skylight0331/RisuPost/releases/tag/v1.5.1',
                    hasUpdaterManifest: true,
                    assets: {
                        windowsSetup: 'https://github.com/skylight0331/RisuPost/releases/download/v1.5.1/RisuPost_1.5.1_windows_x64-setup.exe',
                        macosDmg: 'https://evil.example/bad.dmg',
                    },
                },
                { version: '0.8.9', tag: 'v0.8.9', notes: 'too old', assets: {} },
                { version: '1.6.0-beta.1', tag: 'v1.6.0-beta.1', notes: 'pre', assets: {} },
            ],
        })!
        expect(cat.current).toBe('1.5.2')
        expect(cat.canAutoSwitch).toBe(true)
        expect(cat.releases).toHaveLength(1)
        expect(cat.releases[0].version).toBe('1.5.1')
        expect(cat.releases[0].assets.windowsSetup).toContain('github.com')
        expect(cat.releases[0].assets.macosDmg).toBeNull()
    })

    it('blocks same, unsupported, busy, or generating version switches', () => {
        const idle = parseUpdateStatus({ ...base, current: '1.5.2', phase: 'upToDate', available: null })!
        expect(versionSwitchBlockReason({ status: idle, generating: false, current: '1.5.2', target: '1.5.1' })).toBeNull()
        expect(versionSwitchBlockReason({ status: idle, generating: false, current: '1.5.2', target: '1.5.2' })).toBe('same')
        expect(versionSwitchBlockReason({ status: idle, generating: false, current: '1.5.2', target: '0.8.9' })).toBe('unsupported')
        expect(versionSwitchBlockReason({ status: idle, generating: false, current: '1.5.2', target: '1.5.0-rc.1' })).toBe('unsupported')
        expect(versionSwitchBlockReason({ status: idle, generating: true, current: '1.5.2', target: '1.5.1' })).toBe('generating')
        expect(versionSwitchBlockReason({ status: { ...idle, phase: 'downloading' }, generating: false, current: '1.5.2', target: '1.5.1' })).toBe('working')
    })
})
