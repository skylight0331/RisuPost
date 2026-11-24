'use strict';

// PocketRisu/RisuAI local backup container (.bin):
//   repeat { u32LE nameLength, name (UTF-8), u32LE dataLength, data }
// The same layout RisuPost's parseBackupChunk/encodeBackupEntry read and write.
// Entries are streamed to disk; file bodies are never held in memory whole.

const fs = require('node:fs');
const crypto = require('node:crypto');
const { once } = require('node:events');

function entryHeader(name, dataLength) {
    const encodedName = Buffer.from(name, 'utf-8');
    if (!Number.isInteger(dataLength) || dataLength < 0 || dataLength > 0xffffffff) {
        throw new Error(`backup entry ${name} exceeds the 4 GiB entry limit`);
    }
    const head = Buffer.allocUnsafe(4 + encodedName.length + 4);
    head.writeUInt32LE(encodedName.length, 0);
    encodedName.copy(head, 4);
    head.writeUInt32LE(dataLength, 4 + encodedName.length);
    return head;
}

class FrameWriter {
    /** @param {import('node:stream').Writable} stream */
    constructor(stream) {
        this.stream = stream;
        this.hash = crypto.createHash('sha256');
        this.bytes = 0;
        this.entries = 0;
        this.names = new Set();
    }

    static toFile(filePath) {
        return new FrameWriter(fs.createWriteStream(filePath, { flags: 'wx', highWaterMark: 1 << 20 }));
    }

    async _write(buffer) {
        this.hash.update(buffer);
        this.bytes += buffer.length;
        if (!this.stream.write(buffer)) await once(this.stream, 'drain');
    }

    _claim(name) {
        if (this.names.has(name)) throw new Error(`duplicate backup entry: ${name}`);
        this.names.add(name);
        this.entries += 1;
    }

    async addBuffer(name, data) {
        this._claim(name);
        await this._write(entryHeader(name, data.length));
        if (data.length) await this._write(data);
    }

    /**
     * Streams a file into one entry. The length is fixed before the body is
     * read; a file that changes size while being copied is an error.
     * Returns the SHA-256 of the copied body.
     */
    async addFile(name, filePath, expectedSize) {
        const size = expectedSize ?? fs.statSync(filePath).size;
        this._claim(name);
        await this._write(entryHeader(name, size));
        const bodyHash = crypto.createHash('sha256');
        let copied = 0;
        for await (const chunk of fs.createReadStream(filePath, { highWaterMark: 1 << 20 })) {
            copied += chunk.length;
            if (copied > size) throw new Error(`${filePath} grew while being copied`);
            bodyHash.update(chunk);
            await this._write(chunk);
        }
        if (copied !== size) throw new Error(`${filePath} is ${copied} bytes, expected ${size}`);
        return bodyHash.digest('hex');
    }

    async close() {
        await new Promise((resolve, reject) => {
            this.stream.once('error', reject);
            this.stream.end(resolve);
        });
        return { bytes: this.bytes, sha256: this.hash.digest('hex'), entries: this.entries };
    }
}

/** Reads every entry header of a .bin without loading bodies. */
async function* readFrames(filePath) {
    const fd = await fs.promises.open(filePath, 'r');
    try {
        const { size } = await fd.stat();
        let offset = 0;
        const four = Buffer.alloc(4);
        while (offset < size) {
            await fd.read(four, 0, 4, offset);
            const nameLength = four.readUInt32LE(0);
            const nameBuf = Buffer.alloc(nameLength);
            await fd.read(nameBuf, 0, nameLength, offset + 4);
            await fd.read(four, 0, 4, offset + 4 + nameLength);
            const dataLength = four.readUInt32LE(0);
            const dataOffset = offset + 8 + nameLength;
            if (dataOffset + dataLength > size) throw new Error('truncated backup entry');
            yield { name: nameBuf.toString('utf-8'), dataOffset, dataLength };
            offset = dataOffset + dataLength;
        }
    } finally {
        await fd.close();
    }
}

async function readEntryData(filePath, entry) {
    const fd = await fs.promises.open(filePath, 'r');
    try {
        const buf = Buffer.alloc(entry.dataLength);
        await fd.read(buf, 0, entry.dataLength, entry.dataOffset);
        return buf;
    } finally {
        await fd.close();
    }
}

module.exports = { FrameWriter, entryHeader, readFrames, readEntryData };
