// 0.9.0 R3 (verify D1): every runTrigger call that is part of a send passes
// that send's hold as `owner`, so Stop's force release ends the trigger's
// effects (triggers.ts, triggerEffects/run.ts). This reads the sources and
// fails on a runTrigger call without `owner` that is not listed below as
// outside any send.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) { walk(p, out); continue }
        if (/\.(ts|svelte)$/.test(name) && !/\.test\.ts$|\.d\.ts$/.test(name)) out.push(p)
    }
    return out
}

// The argument text of each runTrigger( call.
function calls(text: string): string[] {
    const out: string[] = []
    const re = /\brunTrigger\s*\(/g
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
        if (/function\s+$/.test(text.slice(Math.max(0, m.index - 20), m.index))) continue
        let depth = 1, i = m.index + m[0].length
        for (; i < text.length && depth > 0; i++) {
            if (text[i] === '(') depth++
            else if (text[i] === ')') depth--
        }
        out.push(text.slice(m.index, i))
    }
    return out
}

// runTrigger calls that belong to no send (counted, so a new one fails):
const OUTSIDE_A_SEND: Record<string, number> = {
    // the trigger button on a message (manual trigger, Classic and New UI)
    'lib/ChatScreens/Chat.svelte': 1,
    // `/trigger` typed by the user or run by a script without an owner
    // (with one, the branch below it passes it)
    'ts/process/command.ts': 1,
}

test('runTrigger calls in a send pass the send as owner', () => {
    const missing: Record<string, number> = {}
    let total = 0
    for (const file of walk(src)) {
        // comments name runTrigger too; only code counts
        const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
        for (const call of calls(text)) {
            total++
            if (/\bowner\b/.test(call)) continue
            const rel = relative(src, file).replace(/\\/g, '/')
            missing[rel] = (missing[rel] ?? 0) + 1
        }
    }
    expect(total).toBeGreaterThanOrEqual(10)
    expect(missing).toEqual(OUTSIDE_A_SEND)
})

test('the screen\'s input step runs through sendInput.ts with the hold', () => {
    const screen = readFileSync(join(src, 'lib/ChatScreens/DefaultChatScreen.svelte'), 'utf8')
    expect(screen).toMatch(/runPinned\([^)]*\(hold\)\s*=>\s*runSendInputStep\(hold,/)
    expect(calls(screen)).toEqual([])
})
