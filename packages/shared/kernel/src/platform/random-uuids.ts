import type { IdGenerator } from '../ports/id-generator';

/**
 * The slice of the standard WebCrypto global this adapter uses. The kernel compiles with
 * no ambient types (no Node, no DOM), and Node and every supported browser provide it.
 */
interface WebCrypto {
    randomUUID(): string;
}

/** The production `IdGenerator`: random version 4 UUIDs from WebCrypto. */
export class RandomUuids implements IdGenerator {
    next(): string {
        return (globalThis as unknown as { crypto: WebCrypto }).crypto.randomUUID();
    }
}
