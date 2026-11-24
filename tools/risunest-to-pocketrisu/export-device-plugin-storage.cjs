#!/usr/bin/env node
'use strict';
/**
 * Exports RisuNest device-only plugin storage (persistent/device.sqlite,
 * table plugin_device_storage) to a RisuPost ".risuplugindata.json" file.
 * Import it in RisuPost: Settings > Plugins > Device-only plugin data.
 *
 *   node tools/risunest-to-pocketrisu/export-device-plugin-storage.cjs [options]
 *
 *   --source <dir>   RisuNest data folder (default %LOCALAPPDATA%\RisuNestData). Opened read only.
 *   --out <file>     output (default imports/risunest-device-plugin-storage.risuplugindata.json)
 *   --overwrite      replace an existing output file
 *
 * RisuNest spaces: "json" -> getLocalPluginStorage ("local"), "string" -> safeLocalStorage ("string").
 * Prints only counts and sizes per plugin, never values.
 */

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { createTransferFile, addEntry, decodeRisuNestJsonValue } = require('./lib/device-plugin-storage.cjs');

function parseArgs(argv) {
    const o = {
        source: path.join(process.env.LOCALAPPDATA || '', 'RisuNestData'),
        out: path.resolve(__dirname, '..', '..', 'imports', 'risunest-device-plugin-storage.risuplugindata.json'),
        overwrite: false,
    };
    for (let i = 2; i < argv.length; i++) {
        const a = argv[i];
        const next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
        if (a === '--source') o.source = next();
        else if (a === '--out') o.out = next();
        else if (a === '--overwrite') o.overwrite = true;
        else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(__filename, 'utf-8').split('*/')[0]); process.exit(0); }
        else throw new Error(`unknown option ${a}`);
    }
    o.source = path.resolve(o.source);
    o.out = path.resolve(o.out);
    return o;
}

function exportDevicePluginStorage(deviceFile, createdAt) {
    const db = new Database(deviceFile, { readonly: true, fileMustExist: true });
    try {
        const file = createTransferFile('RisuNest', 'export-device-plugin-storage.cjs', createdAt);
        const readPart = db.prepare('SELECT body FROM message_page_objects WHERE hash=?');
        const stats = {};
        const failed = [];
        const rows = db.prepare('SELECT owner, space, key, value, byte_size FROM plugin_device_storage WHERE tombstone=0 ORDER BY owner, space, key');
        for (const r of rows.iterate()) {
            const s = (stats[r.owner] ??= { values: 0, sourceBytes: 0, failed: 0 });
            try {
                if (r.value === null) throw new Error('null value');
                if (r.space === 'string') addEntry(file, r.owner, 'string', r.key, r.value);
                else if (r.space === 'json') addEntry(file, r.owner, 'local', r.key, decodeRisuNestJsonValue(r.value, (h) => readPart.get(h)?.body));
                else throw new Error(`unknown space ${r.space}`);
                s.values++;
                s.sourceBytes += r.byte_size;
            } catch (e) {
                s.failed++;
                failed.push({ plugin: r.owner, space: r.space, reason: e.message });
            }
        }
        return { file, stats, failed };
    } finally {
        db.close();
    }
}

function main() {
    const opt = parseArgs(process.argv);
    const deviceFile = path.join(opt.source, 'persistent', 'device.sqlite');
    const rel = path.relative(opt.source, opt.out);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error('--out must not be inside --source');
    if (fs.existsSync(opt.out) && !opt.overwrite) throw new Error(`${opt.out} exists (use --overwrite)`);
    const started = Date.now();
    const { file, stats, failed } = exportDevicePluginStorage(deviceFile);
    const text = `${JSON.stringify(file)}\n`;
    fs.mkdirSync(path.dirname(opt.out), { recursive: true });
    fs.writeFileSync(opt.out, text);
    for (const [plugin, s] of Object.entries(stats)) {
        const outBytes = Buffer.byteLength(JSON.stringify(file.plugins[plugin] ?? {}));
        console.log(`${plugin}: ${s.values} values, source ${s.sourceBytes} bytes, file ${outBytes} bytes${s.failed ? `, ${s.failed} FAILED` : ''}`);
    }
    for (const f of failed) console.log(`failed: ${f.plugin} (${f.space}): ${f.reason}`);
    console.log(`wrote ${opt.out} (${Buffer.byteLength(text)} bytes) in ${Date.now() - started} ms`);
    if (failed.length) process.exitCode = 2;
}

if (require.main === module) {
    try { main(); } catch (e) { console.error(e && e.stack ? e.stack : e); process.exit(1); }
}

module.exports = { parseArgs, exportDevicePluginStorage };
