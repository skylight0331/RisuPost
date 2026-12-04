// 0.9.0 R3: the send stages reach their chat only through send/writers.ts
// (ctx.ownTarget / target / peekTarget / settleTarget), never by indexing the
// live database or asking "which chat is current" themselves. A force-released
// send then has no way to write into another chat. This reads the stage
// sources and fails on the patterns that would bring that back.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const dir = dirname(fileURLToPath(import.meta.url))
const stageFiles = readdirSync(dir).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f) && f !== 'writers.ts')

function code(file: string): string {
    // Comments may name the old ways; only code counts.
    return readFileSync(join(dir, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
}

// Global "current chat" lookups a stage must not make. The entry
// (index.svelte.ts sendChat) resolves the target before the stages run;
// the plugin API / Lua / CBS keep their own "current" (generationPin).
const FORBIDDEN: [string, RegExp][] = [
    ['indexing the live character list', /\bdb\.characters\b/],
    ['the screen\'s character', /\bselectedCharID\b/],
    ['getCurrentCharacter()', /\bgetCurrentCharacter\b/],
    ['getCurrentChat()', /\bgetCurrentChat\b/],
    ['the pinned "current" character', /\bactiveCharIndex\b/],
    ['the pinned "current" chat', /\bactiveChatIndexOf\b/],
    ['getDatabase().characters', /getDatabase\(\)\s*\.\s*characters\b/],
    ['activeCharacter() / activeChat()', /\bactive(Character|Chat)\s*\(/],
    ['the plugin API\'s "current" indices', /\b(getCurrentCharacterIndex|getCurrentChatIndex|pluginCharIndex|pluginChatIndexOf)\b/],
    ['setCurrentChat / setCurrentCharacter', /\bsetCurrent(Chat|Character)\b/],
]

// None: where a send writes comes from its own pin (writers.ts
// sendStartTarget, generationPin.pinnedTargetOf).
const ALLOWED: Record<string, Record<string, number>> = {}

describe('send stages reach their chat only through send/writers.ts', () => {
    test('there are stage files to check', () => {
        expect(stageFiles.length).toBeGreaterThanOrEqual(9)
    })
    for (const file of stageFiles) {
        test(file, () => {
            const src = code(file)
            const found: Record<string, number> = {}
            for (const [name, re] of FORBIDDEN) {
                const n = src.split('\n').filter((line) => re.test(line)).length
                if (n) found[name] = n
            }
            expect(found).toEqual(ALLOWED[file] ?? {})
        })
    }
})
