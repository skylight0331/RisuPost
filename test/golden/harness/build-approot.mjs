#!/usr/bin/env node
// Builds the front-end the golden tests drive: a test-hooks build
// (VITE_RISUPOST_TEST_HOOKS=1) into <out>/dist, never into the repo's dist/.
//
//   node test/golden/harness/build-approot.mjs --out <dir> [--ref HEAD|<commit>|worktree]
//
// --ref <commit> (default HEAD): the source is `git archive <commit>` (so other
//   people's unfinished edits in the working tree are not part of the
//   baseline), with the working tree's src/ts/testHooks.ts laid over it (the
//   golden hook lives there). node_modules is a junction to the repo's.
// --ref worktree: build straight from the working tree (to check a change).
// --overlay <path,path,...> (with --ref <commit>): also lay these working-tree
//   files over the archive — one change checked on its own while others edit
//   other files of the same tree. Paths are repo-relative; a path missing from
//   the working tree is deleted from the archive copy.
// --hooks-from-ref: do not lay the working tree's src/ts/testHooks.ts over the archive.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
const OUT = path.resolve(opt('out', path.join(REPO, '.claude/scratch/golden/approot')))
const REF = opt('ref', 'HEAD')

let srcRoot = REPO
if (REF !== 'worktree') {
    srcRoot = path.join(OUT, 'src-' + REF.replace(/[^\w.-]/g, '_'))
    if (fs.existsSync(srcRoot)) {
        // a junction must be unlinked before the tree is removed (never follow it)
        const nm = path.join(srcRoot, 'node_modules')
        if (fs.existsSync(nm)) fs.rmSync(nm, { recursive: false, force: true })
        fs.rmSync(srcRoot, { recursive: true, force: true })
    }
    fs.mkdirSync(srcRoot, { recursive: true })
    const tar = path.join(OUT, 'src.tar')
    execFileSync('git', ['-C', REPO, 'archive', '--format=tar', '-o', tar, REF, '--', 'src', 'public', 'index.html', 'vite.config.ts',
        'package.json', 'tsconfig.json', 'tsconfig.node.json', 'version.json', 'src-tauri/tauri.conf.json', 'branding'], { stdio: 'inherit' })
    execFileSync('tar', ['-xf', '../src.tar'], { cwd: srcRoot, stdio: 'inherit' }) // relative: GNU tar reads "G:..." as host:path
    fs.rmSync(tar)
    // --hooks-from-ref: keep the archive's own testHooks.ts (when the working tree's one needs other unfinished files)
    if (!args.includes('--hooks-from-ref')) fs.copyFileSync(path.join(REPO, 'src/ts/testHooks.ts'), path.join(srcRoot, 'src/ts/testHooks.ts'))
    for (const rel of (opt('overlay', '') || '').split(',').map((s) => s.trim()).filter(Boolean)) {
        const from = path.join(REPO, rel), to = path.join(srcRoot, rel)
        if (!path.resolve(to).startsWith(path.resolve(srcRoot) + path.sep)) throw new Error(`overlay outside the tree: ${rel}`)
        if (fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to) }
        else fs.rmSync(to, { force: true })
        console.log(`[golden] overlay ${rel}`)
    }
    fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(srcRoot, 'node_modules'), 'junction')
}
const dist = path.join(OUT, 'dist')
const vite = path.join(REPO, 'node_modules/vite/bin/vite.js')
const t0 = Date.now()
const r = spawnSync(process.execPath, [vite, 'build', '--outDir', dist, '--emptyOutDir'], {
    cwd: srcRoot, stdio: 'inherit', env: { ...process.env, VITE_RISUPOST_TEST_HOOKS: '1' },
})
if (r.status !== 0) process.exit(r.status ?? 1)
// The Rust server reads the version from <app root>/package.json.
fs.copyFileSync(path.join(srcRoot, 'package.json'), path.join(OUT, 'package.json'))
// Drop the archived source (its *.test.ts and the node_modules junction would
// otherwise be picked up by the repo's default `vitest run` when OUT is inside the repo).
if (REF !== 'worktree') {
    fs.rmSync(path.join(srcRoot, 'node_modules'), { recursive: false, force: true }) // unlink the junction only
    fs.rmSync(srcRoot, { recursive: true, force: true })
}
fs.writeFileSync(path.join(OUT, 'build-info.json'), JSON.stringify({ ref: REF, overlay: opt('overlay', '') || undefined, builtAt: new Date().toISOString(), ms: Date.now() - t0 }, null, 2))
console.log(`[golden] built ${dist} from ${REF} in ${Math.round((Date.now() - t0) / 1000)} s`)
