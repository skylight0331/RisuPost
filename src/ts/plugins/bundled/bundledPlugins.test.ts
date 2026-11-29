import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { BUNDLE_YUMI_PROVIDER, YUMI_PROVIDER_NAME, YUMI_PROVIDER_VERSION, decideBundledPlugin, nextBundledRecords } from './bundledPlugins'

const name = 'provider-manager'

describe('decideBundledPlugin', () => {
    it('(a) leaves a same-name plugin alone and remembers that', () => {
        const installed = [{ name }]
        expect(decideBundledPlugin(name, installed, undefined)).toBe('skip-existing')
        const records = nextBundledRecords(undefined, name, 'skip-existing', 1)
        expect(records?.[name].state).toBe('skipped')
        // Even after the user removes their own copy, it is not installed.
        expect(decideBundledPlugin(name, [], records?.[name])).toBe('none')
    })

    it('installs once when missing', () => {
        expect(decideBundledPlugin(name, [{ name: 'other' }], undefined)).toBe('install')
        const records = nextBundledRecords({ other: { state: 'installed', at: 0 } }, name, 'install', 5, '1.20.2')
        expect(records).toEqual({ other: { state: 'installed', at: 0 }, [name]: { state: 'installed', at: 5, version: '1.20.2' } })
        expect(decideBundledPlugin(name, [{ name }], records?.[name])).toBe('none')
    })

    it('(b) a removed bundled copy is marked and never reinstalled', () => {
        const installed = nextBundledRecords(undefined, name, 'install', 5, '1.20.2')
        expect(decideBundledPlugin(name, [], installed?.[name])).toBe('mark-removed')
        const removed = nextBundledRecords(installed, name, 'mark-removed', 9)
        expect(removed?.[name]).toMatchObject({ state: 'removed', at: 9, version: '1.20.2' })
        expect(decideBundledPlugin(name, [], removed?.[name])).toBe('none')
        expect(nextBundledRecords(removed, name, 'none', 10)).toBe(removed)
    })
})

describe('bundled Yumi Provider script', () => {
    it('is off by default (no license stated)', () => {
        expect(BUNDLE_YUMI_PROVIDER).toBe(false)
    })

    // The script is third-party and kept out of the repository; a clone without it skips this.
    const scriptPath = path.resolve(process.cwd(), 'src/ts/plugins/bundled/provider-manager.plugin.txt')
    it.skipIf(!existsSync(scriptPath))('(e) is the original byte for byte', () => {
        const bytes = readFileSync(scriptPath)
        expect(createHash('sha256').update(bytes).digest('hex')).toBe('077c0034975be672d4ccc204987ab6f25b3028f9fd423d614630b733bdd1c877')
        const head = bytes.subarray(0, 300).toString('utf8')
        expect(head).toContain(`//@name ${YUMI_PROVIDER_NAME}`)
        expect(head).toContain(`//@version ${YUMI_PROVIDER_VERSION}`)
    })
})
