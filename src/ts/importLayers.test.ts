// 0.9.0 R5: keeps the import cycle from growing back.
// Builds the static value-import graph of src/ (tests left out) with the
// TypeScript parser and checks:
//   1. the largest strongly connected component (the "import cycle") has at
//      most MAX_CYCLE modules (0.9.0 R5 took it from 121 to 44);
//   2. the layers below never reach the layers above through value imports,
//      directly or through other modules:
//        base (stores, util, alert, storage parts, network, model list, ...)
//          < the database / globalApi barrels and the CBS registry
//          < the processing core (parser, scripts, triggers, send, request)
//          < plugins and character management.
// Edge rules match the bundle: `import type` / `export type` are not edges;
// `import { type X } from` IS an edge in .ts files (oxc with
// verbatimModuleSyntax keeps it as `import "x"`) but not in .svelte files (the
// Svelte compiler drops it); dynamic import() is not an edge.
// When this fails: import the specific module instead of a barrel
// (storage/databaseAccess.svelte, storage/forageStorage, storage/fileIO,
// plugins/pluginRegistry, hasher, sleep ...), write `import type` for types,
// or let the upper module register a callback (see storeHooks.ts).
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(src, '..')

const MAX_CYCLE = 44

const BASE = [
    'ts/stores.svelte.ts',
    'ts/storeHooks.ts',
    'ts/util.ts',
    'ts/sleep.ts',
    'ts/alert.ts',
    'ts/hasher.ts',
    'ts/appVersion.ts',
    'ts/characterBasics.ts',
    'ts/process/generationPin.ts',
    'ts/process/generationState.ts',
    'ts/storage/databaseAccess.svelte.ts',
    'ts/storage/databaseDefaults.ts',
    'ts/storage/databaseMigrate.ts',
    'ts/storage/toggleState.ts',
    'ts/storage/presets.ts',
    'ts/storage/forageStorage.ts',
    'ts/storage/autoStorage.ts',
    'ts/storage/nodeStorage.ts',
    'ts/storage/risuSave.ts',
    'ts/storage/chatStorage.ts',
    'ts/storage/fileIO.ts',
    'ts/storage/persistentKv.ts',
    'ts/storage/saveLoop.svelte.ts',
    'ts/network/fetchNative.ts',
    'ts/network/globalFetch.ts',
    'ts/requestLog.ts',
    'ts/model/modellist.ts',
    'ts/plugins/pluginRegistry.ts',
    'ts/gui/colorscheme.ts',
    'ts/gui/guisize.ts',
    'ts/gui/animation.ts',
]
const BARRELS = [
    'ts/storage/database.svelte.ts',
    'ts/globalApi.svelte.ts',
    'ts/cbs.ts',
]
const CORE = [
    'ts/parser/parser.svelte.ts',
    'ts/process/scripts.ts',
    'ts/process/modules.ts',
    'ts/process/triggers.ts',
    'ts/process/index.svelte.ts',
    'ts/process/request/request.ts',
]
const TOP = [
    'ts/plugins/plugins.svelte.ts',
    'ts/plugins/apiV3/v3.svelte.ts',
    'ts/characters.ts',
    'ts/hotkey.ts',
    'ts/bootstrap.ts',
]

const LAYERS: { name: string, modules: string[], mustNotReach: string[] }[] = [
    { name: 'base', modules: BASE, mustNotReach: [...BARRELS, ...CORE, ...TOP] },
    { name: 'barrels', modules: BARRELS, mustNotReach: [...CORE, ...TOP] },
    { name: 'core', modules: CORE, mustNotReach: TOP },
]

function listFiles(): string[] {
    const out: string[] = []
    const walk = (d: string) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
            const p = join(d, e.name)
            if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue }
            if (!/\.(ts|js|svelte|mjs)$/.test(e.name) || /\.d\.ts$/.test(e.name) || /\.(test|spec)\.(ts|js)$/.test(e.name)) continue
            if (/[\/\\]__tests__[\/\\]/.test(p) || /[\/\\]tests?[\/\\]/.test(relative(src, p))) continue
            out.push(normalize(p))
        }
    }
    walk(src)
    return out
}

function buildGraph() {
    const files = listFiles()
    const set = new Set(files)
    const resolveSpec = (from: string, spec: string): string | null => {
        let base: string
        if (spec.startsWith('.')) base = resolve(dirname(from), spec)
        else if (spec.startsWith('$lib')) base = join(src, 'lib', spec.slice(4))
        else if (spec.startsWith('src/')) base = join(root, spec)
        else if (spec.startsWith('/src/')) base = join(root, spec.slice(1))
        else return null
        base = base.replace(/\?.*$/, '')
        for (const c of [base, base + '.ts', base + '.js', base + '.svelte', base + '.svelte.ts', base + '.svelte.js', join(base, 'index.ts'), join(base, 'index.js')]) {
            const n = normalize(c)
            if (set.has(n)) return n
        }
        return null
    }
    const edges = new Map<string, Set<string>>()
    for (const f of files) {
        let text = readFileSync(f, 'utf8')
        const isSvelte = f.endsWith('.svelte')
        if (isSvelte) text = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
        const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
        const out = new Set<string>()
        for (const st of sf.statements) {
            let spec: string | null = null
            if (ts.isImportDeclaration(st)) {
                const c = st.importClause
                if (c?.isTypeOnly) continue
                if (isSvelte && c && !c.name && c.namedBindings && ts.isNamedImports(c.namedBindings)
                    && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly)) continue
                spec = (st.moduleSpecifier as ts.StringLiteral).text
            } else if (ts.isExportDeclaration(st) && st.moduleSpecifier) {
                if (st.isTypeOnly) continue
                if (st.exportClause && ts.isNamedExports(st.exportClause) && st.exportClause.elements.length > 0
                    && st.exportClause.elements.every((e) => e.isTypeOnly)) continue
                spec = (st.moduleSpecifier as ts.StringLiteral).text
            }
            if (!spec) continue
            const r = resolveSpec(f, spec)
            if (r) out.add(r)
        }
        edges.set(f, out)
    }
    return { files, edges }
}

const { files, edges } = buildGraph()
const rel = (p: string) => relative(src, p).split(sep).join('/')
const abs = (p: string) => normalize(join(src, p))

function largestCycle(): string[] {
    let idx = 0
    const index = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], on = new Set<string>()
    let best: string[] = []
    const strong = (v: string) => {
        index.set(v, idx); low.set(v, idx); idx++; stack.push(v); on.add(v)
        for (const w of edges.get(v) ?? []) {
            if (!index.has(w)) { strong(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)) }
            else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!))
        }
        if (low.get(v) === index.get(v)) {
            const c: string[] = []
            let w: string
            do { w = stack.pop()!; on.delete(w); c.push(w) } while (w !== v)
            if (c.length > best.length) best = c
        }
    }
    for (const f of files) if (!index.has(f)) strong(f)
    return best
}

/** Shortest import chain from `from` to any module in `targets`, or null. */
function pathTo(from: string, targets: Set<string>): string[] | null {
    const prev = new Map<string, string | null>([[from, null]])
    const queue = [from]
    while (queue.length) {
        const v = queue.shift()!
        if (v !== from && targets.has(v)) {
            const p: string[] = []
            let x: string | null = v
            while (x) { p.unshift(rel(x)); x = prev.get(x) ?? null }
            return p
        }
        for (const w of edges.get(v) ?? []) if (!prev.has(w)) { prev.set(w, v); queue.push(w) }
    }
    return null
}

describe('import layers (0.9.0 R5)', () => {
    test('the listed modules exist', () => {
        for (const p of [...BASE, ...BARRELS, ...CORE, ...TOP]) expect(edges.has(abs(p)), p).toBe(true)
    })

    test(`the largest import cycle has at most ${MAX_CYCLE} modules`, () => {
        const c = largestCycle()
        expect(c.length, 'modules in the cycle:\n' + c.map(rel).sort().join('\n')).toBeLessThanOrEqual(MAX_CYCLE)
    })

    test('base and barrel modules are not in the largest cycle', () => {
        const c = new Set(largestCycle().map(rel))
        expect([...BASE, ...BARRELS].filter((p) => c.has(p))).toEqual([])
    })

    for (const layer of LAYERS) {
        test(`${layer.name} modules never reach the layers above`, () => {
            const above = new Set(layer.mustNotReach.map(abs))
            const bad: string[] = []
            for (const p of layer.modules) {
                const chain = pathTo(abs(p), above)
                if (chain) bad.push(chain.join(' -> '))
            }
            expect(bad).toEqual([])
        })
    }
})
