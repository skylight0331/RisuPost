//! rpack: the byte substitution `.risum` modules use (`src/ts/rpack/rpack_js.js`).
//! `rpack_map.bin` is a copy of `src/ts/rpack/rpack_map.bin`: bytes 0..256 are
//! the encode table, 256..512 the decode table. Encoding and decoding are a
//! table lookup per byte, so the output length always equals the input length.

static MAP: &[u8; 512] = include_bytes!("rpack_map.bin");

#[inline]
pub fn encode_byte(b: u8) -> u8 {
    MAP[b as usize]
}

#[inline]
pub fn decode_byte(b: u8) -> u8 {
    MAP[256 + b as usize]
}

/// `encodeRPack(data)` in place.
pub fn encode_in_place(data: &mut [u8]) {
    for b in data.iter_mut() {
        *b = encode_byte(*b);
    }
}

/// `decodeRPack(data)` in place.
pub fn decode_in_place(data: &mut [u8]) {
    for b in data.iter_mut() {
        *b = decode_byte(*b);
    }
}

pub fn encode(data: &[u8]) -> Vec<u8> {
    data.iter().map(|b| encode_byte(*b)).collect()
}

pub fn decode(data: &[u8]) -> Vec<u8> {
    data.iter().map(|b| decode_byte(*b)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    fn repo_file(rel: &str) -> Option<Vec<u8>> {
        // crates/server -> repo root
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../..").join(rel);
        std::fs::read(p).ok()
    }

    /// The embedded table is byte-for-byte the one the web UI fetches.
    #[test]
    fn map_matches_web_ui_copy() {
        let ts = repo_file("src/ts/rpack/rpack_map.bin").expect("src/ts/rpack/rpack_map.bin next to the server crate");
        assert_eq!(ts.as_slice(), &MAP[..]);
    }

    #[test]
    fn decode_inverts_encode() {
        let all: Vec<u8> = (0..=255u8).collect();
        assert_eq!(decode(&encode(&all)), all);
        let mut v = all.clone();
        encode_in_place(&mut v);
        decode_in_place(&mut v);
        assert_eq!(v, all);
    }

    /// Same vectors and expected digests as `src/ts/process/rpackParity.test.ts`
    /// runs through the real `rpack_js.js` (TS <-> Rust byte comparison).
    #[test]
    fn vectors_match_shared_fixture() {
        let fx = repo_file("server/rust/crates/server/tests/fixtures/rpack-vectors.json").expect("rpack vectors fixture");
        let v: serde_json::Value = serde_json::from_slice(&fx).unwrap();
        for case in v["cases"].as_array().unwrap() {
            let input = rpack_vector_input(case["input"].as_str().unwrap());
            let enc = encode(&input);
            let dec = decode(&input);
            assert_eq!(hex::encode(Sha256::digest(&enc)), case["encodeSha256"].as_str().unwrap(), "encode {}", case["input"]);
            assert_eq!(hex::encode(Sha256::digest(&dec)), case["decodeSha256"].as_str().unwrap(), "decode {}", case["input"]);
            if let Some(h) = case["encodeHex"].as_str() {
                assert_eq!(hex::encode(&enc), h);
            }
            if let Some(h) = case["decodeHex"].as_str() {
                assert_eq!(hex::encode(&dec), h);
            }
        }
    }

    /// Input generators shared with the TS test: `all-bytes`, `zeros:<n>`,
    /// `lcg:<seed>:<n>` (x = x * 1103515245 + 12345 mod 2^31, byte = x >> 16 & 255),
    /// `utf8:<text>`.
    pub(crate) fn rpack_vector_input(spec: &str) -> Vec<u8> {
        if spec == "all-bytes" {
            return (0..=255u8).collect();
        }
        if let Some(n) = spec.strip_prefix("zeros:") {
            return vec![0u8; n.parse().unwrap()];
        }
        if let Some(rest) = spec.strip_prefix("lcg:") {
            let mut it = rest.split(':');
            let mut x: u64 = it.next().unwrap().parse().unwrap();
            let n: usize = it.next().unwrap().parse().unwrap();
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                x = (x.wrapping_mul(1103515245).wrapping_add(12345)) % (1u64 << 31);
                out.push(((x >> 16) & 255) as u8);
            }
            return out;
        }
        if let Some(t) = spec.strip_prefix("utf8:") {
            return t.as_bytes().to_vec();
        }
        panic!("unknown vector {spec}")
    }
}
