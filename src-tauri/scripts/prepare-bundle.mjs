// Assembles what the desktop app ships next to its executable, in
// src-tauri/bundle-root/app/ (tauri.bundle.conf.json maps it to resources/app/):
//
//   default                  dist.zip only: the Rust server runs inside the app
//                            and serves the SPA straight out of the zip
//                            (src/server_host.rs, risupost_server::AppZip).
//   RISUPOST_BUNDLE_NODE=1   the 0.3 Node sidecar layout: dist/, server/node/,
//                            node_modules/, package.json, server-main.cjs and
//                            bin/node.exe. Build the app with the same variable
//                            set (src-tauri/build.rs) so it starts that server.
//
// The Node layout mirrors the portable package built in
// .github/workflows/release.yml: a prebuilt dist/ plus only the server's
// runtime dependency closure, installed from the committed lockfile in
// scripts/portable/server-deps/.
//
// Source maps (*.map) are left out of both: nothing in the app reads them.
//
// Usage: pnpm build && node src-tauri/scripts/prepare-bundle.mjs

import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = path.join(repo, 'src-tauri', 'bundle-root');
const appOut = path.join(out, 'app');
const binOut = path.join(appOut, 'bin');
const withNode = process.env.RISUPOST_BUNDLE_NODE === '1';

function fail(message) {
    console.error(`[prepare-bundle] ${message}`);
    process.exit(1);
}

if (!fs.existsSync(path.join(repo, 'dist', 'index.html'))) {
    fail('dist/index.html is missing. Run `pnpm build` first.');
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(appOut, { recursive: true });

const distSrc = path.join(repo, 'dist');
const isShipped = (name) => !name.endsWith('.map');

if (!withNode) {
    writeDistZip(distSrc, path.join(appOut, 'dist.zip'));
    process.exit(0);
}
fs.cpSync(distSrc, path.join(appOut, 'dist'), {
    recursive: true,
    filter: (src) => fs.statSync(src).isDirectory() || isShipped(src),
});
fs.mkdirSync(binOut, { recursive: true });

// Extended timestamp extra field (0x5455, modification time): exact UTC
// seconds, where the DOS time fflate also writes is local and 2-second.
function unixTime(date) {
    const field = new Uint8Array(5);
    field[0] = 1;
    new DataView(field.buffer).setUint32(1, Math.floor(date.getTime() / 1000), true);
    return field;
}

// The server builds static ETag/Last-Modified from each entry's size and time,
// so entries keep the file's own mtime (new on every `pnpm build`): a changed
// file of the same size (index.html, fixed-name workers) still gets a new ETag.
//
// dist/ as one zip, entries at its root (index.html, assets/...). Formats that
// are compressed already are stored; the rest deflated, which the server hands
// to the WebView as gzip without compressing again.
function writeDistZip(from, to) {
    const STORED = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|mp3|mp4|ogg|webm|zip|gz|br)$/i;
    const entries = {};
    let files = 0;
    let bytes = 0;
    const walk = (dir, prefix) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            const name = prefix + entry.name;
            if (entry.isDirectory()) {
                walk(full, `${name}/`);
            } else if (isShipped(entry.name)) {
                const data = fs.readFileSync(full);
                const mtime = fs.statSync(full).mtime;
                entries[name] = [data, { level: STORED.test(entry.name) ? 0 : 6, mtime, extra: { 0x5455: unixTime(mtime) } }];
                files += 1;
                bytes += data.length;
            }
        }
    };
    walk(from, '');
    if (!entries['index.html']) fail('dist/index.html is missing.');
    const zip = zipSync(entries);
    fs.writeFileSync(to, zip);
    const mb = (n) => (n / 1024 / 1024).toFixed(1);
    console.log(`[prepare-bundle] ${files} files (${mb(bytes)} MiB) -> ${to} (${mb(zip.length)} MiB, Rust server build)`);
}

// Server sources only: no tests, no ssl/ (the app serves plain HTTP on loopback).
function copyServerSources(from, to) {
    fs.mkdirSync(to, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (entry.name !== 'ssl') copyServerSources(path.join(from, entry.name), path.join(to, entry.name));
        } else if (entry.name.endsWith('.cjs')) {
            fs.copyFileSync(path.join(from, entry.name), path.join(to, entry.name));
        }
    }
}
copyServerSources(path.join(repo, 'server', 'node'), path.join(appOut, 'server', 'node'));

fs.copyFileSync(path.join(repo, 'package.json'), path.join(appOut, 'package.json'));
fs.copyFileSync(
    path.join(repo, 'src-tauri', 'sidecar', 'server-main.cjs'),
    path.join(appOut, 'server-main.cjs'),
);

// The committed dependency list must still match what the server requires.
const depsSrc = path.join(repo, 'scripts', 'portable', 'server-deps');
const depsCheck = path.join(out, '.deps-check');
execFileSync(process.execPath, [path.join(repo, 'scripts', 'portable', 'gen-server-deps.cjs'), repo, depsCheck], {
    stdio: 'inherit',
});
const normalize = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
if (normalize(path.join(depsCheck, 'package.json')) !== normalize(path.join(depsSrc, 'package.json'))) {
    fail('scripts/portable/server-deps/ is stale. Regenerate it (see scripts/portable/gen-server-deps.cjs).');
}
fs.rmSync(depsCheck, { recursive: true, force: true });

const depsWork = path.join(out, '.deps');
fs.mkdirSync(depsWork, { recursive: true });
for (const name of ['package.json', 'pnpm-lock.yaml']) {
    fs.copyFileSync(path.join(depsSrc, name), path.join(depsWork, name));
}
// Hoisted layout: real directories, no links that an installer would break.
fs.writeFileSync(path.join(depsWork, '.npmrc'), 'node-linker=hoisted\n');
// A fixed command line through the shell: on Windows pnpm is a .cmd shim.
execSync('pnpm install --prod --frozen-lockfile', {
    cwd: depsWork,
    stdio: 'inherit',
    env: { ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' },
});
fs.renameSync(path.join(depsWork, 'node_modules'), path.join(appOut, 'node_modules'));
fs.rmSync(depsWork, { recursive: true, force: true });

// Native addons were built for the Node running this script, so ship that one.
const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
fs.copyFileSync(process.execPath, path.join(binOut, nodeName));
if (process.platform !== 'win32') fs.chmodSync(path.join(binOut, nodeName), 0o755);

console.log(`[prepare-bundle] Node ${process.version} and server files are in ${out}`);
