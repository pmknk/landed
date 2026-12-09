/** Issues worker tokens and hashes them for storage. */
export interface WorkerTokens {
    /**
     * A new random token in the `WorkerToken` form of `@landed/contracts` (`landed_wk_` and
     * 32 random bytes in base64url); handed to the person once.
     */
    issue(): string;

    /** The value stored in place of the token; the same token always gives the same hash. */
    hash(token: string): string;
}
