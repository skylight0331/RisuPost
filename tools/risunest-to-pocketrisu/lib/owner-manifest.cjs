'use strict';

// RisuNest owner manifest v1 (src/ts/storage/ownerManifestCodec.ts):
//   "ROMF" | u8 version=1 | u32LE count |
//   count × { 3 × (u32LE len + UTF-8), u8 marker (0|1), [32-byte payload hash] }
// The manifest's identity is the SHA-256 of these bytes.

const crypto = require('node:crypto');

const MAGIC = Buffer.from('ROMF', 'latin1');

function decodeOwnerManifest(bytes) {
    if (bytes.length < 9 || !bytes.subarray(0, 4).equals(MAGIC)) throw new Error('invalid owner manifest magic');
    if (bytes[4] !== 1) throw new Error('unsupported owner manifest version');
    let offset = 5;
    const u32 = () => {
        if (offset + 4 > bytes.length) throw new Error('truncated owner manifest');
        const v = bytes.readUInt32LE(offset);
        offset += 4;
        return v;
    };
    const count = u32();
    if (count > Math.floor((bytes.length - offset) / 13)) throw new Error('owner manifest entry count exceeds remaining bytes');
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const entries = [];
    for (let i = 0; i < count; i++) {
        const tuple = [];
        for (let k = 0; k < 3; k++) {
            const len = u32();
            if (offset + len > bytes.length) throw new Error('truncated owner manifest string');
            tuple.push(decoder.decode(bytes.subarray(offset, offset + len)));
            offset += len;
        }
        if (offset >= bytes.length) throw new Error('truncated owner manifest marker');
        const marker = bytes[offset++];
        let payloadHash = null;
        if (marker === 1) {
            if (offset + 32 > bytes.length) throw new Error('truncated owner manifest hash');
            payloadHash = bytes.subarray(offset, offset + 32).toString('hex');
            offset += 32;
        } else if (marker !== 0) {
            throw new Error('invalid payload hash marker');
        }
        entries.push({ tuple, payloadHash });
    }
    if (offset !== bytes.length) throw new Error('trailing bytes after owner manifest');
    return entries;
}

function encodeOwnerManifest(entries) {
    const parts = [MAGIC, Buffer.from([1])];
    const n = Buffer.alloc(4);
    n.writeUInt32LE(entries.length);
    parts.push(n);
    for (const entry of entries) {
        for (const s of entry.tuple) {
            const b = Buffer.from(s, 'utf-8');
            const l = Buffer.alloc(4);
            l.writeUInt32LE(b.length);
            parts.push(l, b);
        }
        if (entry.payloadHash) {
            parts.push(Buffer.from([1]), Buffer.from(entry.payloadHash, 'hex'));
        } else {
            parts.push(Buffer.from([0]));
        }
    }
    return Buffer.concat(parts);
}

function ownerManifestIdentity(bytes) {
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

module.exports = { decodeOwnerManifest, encodeOwnerManifest, ownerManifestIdentity };
