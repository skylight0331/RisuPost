// Assembles what the desktop app ships next to its executable, in
// src-tauri/bundle-root/app/ (tauri.bundle.conf.json maps it to resources/app/):
//
// dist.zip only: the Rust server runs inside the app and serves the SPA straight
// out of the zip (src/server_host.rs, risupost_server::AppZip). (The 0.3 Node
// sidecar layout, RISUPOST_BUNDLE_NODE=1, was removed in 0.9.0.)
//
// Leave full source maps out. The error dialog uses app-only line indexes.
//
// Usage: pnpm build && node src-tauri/scripts/prepare-bundle.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = path.join(repo, 'src-tauri', 'bundle-root');
const appOut = path.join(out, 'app');

function fail(message) {
    console.error(`[prepare-bundle] ${message}`);
    process.exit(1);
}

if (process.env.RISUPOST_BUNDLE_NODE === '1') {
    fail('RISUPOST_BUNDLE_NODE=1: the Node server layout was removed in 0.9.0; unset it.');
}
if (!fs.existsSync(path.join(repo, 'dist', 'index.html'))) {
    fail('dist/index.html is missing. Run `pnpm build` first.');
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(appOut, { recursive: true });

const distSrc = path.join(repo, 'dist');
const isShipped = (name) => !name.endsWith('.map');

writeDistZip(distSrc, path.join(appOut, 'dist.zip'));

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

