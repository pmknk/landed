/** Issues opaque session tokens and hashes them for storage. */
export interface SessionTokens {
    /** A new random token of at least 128 bits, in base64url; handed to the browser once. */
    issue(): string;

    /** The value stored in place of the token; the same token always gives the same hash. */
    hash(token: string): string;
}
