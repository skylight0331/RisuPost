'use strict';

// MessagePack token writer with the same fixed-width tags RisuNest's
// compatible export uses (compatible_export.rs write_value):
//   nil c0, bool c2/c3, str32 db, array32 dd, map32 df,
//   uint32 ce, int32 d2, float64 cb.
// msgpackr decodes 64-bit integer tags as BigInt, so they are never written.
//
// Tokens are appended to `sink` (anything with push(Buffer)). Large outputs are
// produced by streaming: the caller drains the sink between records.

function header(tag, length) {
    if (!Number.isInteger(length) || length < 0 || length > 0xffffffff) {
        throw new Error('MessagePack collection or string exceeds 32-bit limit');
    }
    const b = Buffer.allocUnsafe(5);
    b[0] = tag;
    b.writeUInt32BE(length, 1);
    return b;
}

class MsgpackWriter {
    constructor(sink) {
        this.sink = sink;
    }

    mapHeader(length) { this.sink.push(header(0xdf, length)); }

    arrayHeader(length) { this.sink.push(header(0xdd, length)); }

    string(text) {
        const bytes = Buffer.from(String(text), 'utf-8');
        this.sink.push(header(0xdb, bytes.length));
        if (bytes.length) this.sink.push(bytes);
    }

    number(n) {
        if (Number.isInteger(n) && !Object.is(n, -0)) {
            if (n >= 0 && n <= 0xffffffff) {
                const b = Buffer.allocUnsafe(5);
                b[0] = 0xce;
                b.writeUInt32BE(n, 1);
                this.sink.push(b);
                return;
            }
            if (n >= -0x80000000 && n <= 0x7fffffff) {
                const b = Buffer.allocUnsafe(5);
                b[0] = 0xd2;
                b.writeInt32BE(n, 1);
                this.sink.push(b);
                return;
            }
        }
        if (!Number.isFinite(n)) {
            // JSON cannot carry these, so they never come from the source rows.
            throw new Error('non-finite number cannot be written');
        }
        const b = Buffer.allocUnsafe(9);
        b[0] = 0xcb;
        b.writeDoubleBE(n, 1);
        this.sink.push(b);
    }

    /** Writes the pairs of a plain object without its map header. */
    pairs(object) {
        for (const [key, value] of Object.entries(object)) {
            if (value === undefined) continue;
            this.string(key);
            this.value(value);
        }
    }

    value(v) {
        if (v === null || v === undefined) {
            this.sink.push(Buffer.from([0xc0]));
        } else if (typeof v === 'boolean') {
            this.sink.push(Buffer.from([v ? 0xc3 : 0xc2]));
        } else if (typeof v === 'string') {
            this.string(v);
        } else if (typeof v === 'number') {
            this.number(v);
        } else if (Array.isArray(v)) {
            this.arrayHeader(v.length);
            for (const item of v) this.value(item === undefined ? null : item);
        } else if (typeof v === 'object') {
            const entries = Object.entries(v).filter(([, x]) => x !== undefined);
            this.mapHeader(entries.length);
            for (const [key, value] of entries) {
                this.string(key);
                this.value(value);
            }
        } else {
            throw new Error(`unsupported value type ${typeof v}`);
        }
    }
}

/** Collects chunks; `take()` returns and clears them. */
class ChunkSink {
    constructor() {
        this.chunks = [];
        this.length = 0;
    }
    push(buffer) {
        this.chunks.push(buffer);
        this.length += buffer.length;
    }
    take() {
        const out = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks, this.length);
        this.chunks = [];
        this.length = 0;
        return out;
    }
}

module.exports = { MsgpackWriter, ChunkSink };
