// SHA-256 hex digest. Moved out of parser/parser.svelte.ts (0.9.0 R5) so the
// storage modules can use it without importing the parser; parser.svelte.ts
// re-exports it, so existing imports keep working.
import { Sha256 } from '@aws-crypto/sha256-js'

export async function hasher(data:Uint8Array){
    // crypto.subtle exists only in a secure context. Over plain-HTTP remote
    // access it is undefined, which broke every caller (plugin permission
    // checks among them); the JS implementation gives the same digest.
    if (globalThis.crypto?.subtle) {
        return Buffer.from(await crypto.subtle.digest("SHA-256", data as any)).toString('hex');
    }
    const hash = new Sha256()
    hash.update(data)
    return Buffer.from(await hash.digest()).toString('hex');
}
