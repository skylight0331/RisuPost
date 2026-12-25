import type { Tokenizer } from "@mlc-ai/web-tokenizers";
import { publicResource } from "./web/standalone";

let voyageTokenizerPromise: Promise<Tokenizer> | null = null;

export async function countVoyageTokens(text: string): Promise<number> {
    if (!voyageTokenizerPromise) {
        voyageTokenizerPromise = (async () => {
            const { Tokenizer } = await import('@mlc-ai/web-tokenizers');
            return await Tokenizer.fromJSON(
                await (await fetch(publicResource("/token/voyage/tokenizer.json"))).arrayBuffer()
            );
        })().catch((error) => {
            voyageTokenizerPromise = null;
            throw error;
        });
    }
    return (await voyageTokenizerPromise).encode(text).length;
}
