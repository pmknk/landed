/** How a webhook call's signature checked out. */
export type WaitHookCheck =
    /** No Wait block has this token. */
    | { readonly kind: 'unknown' }
    /** The signature is missing or does not match the body and the hook's secret. */
    | { readonly kind: 'invalid' }
    /** Signed with the hook's secret: the hook's workspace. */
    | { readonly kind: 'valid'; readonly workspaceId: string };

/** The webhooks of Wait blocks, as the pipeline context keeps them. */
export interface WaitHooks {
    /**
     * Checks a call to the webhook with this token: its body against its signature
     * (`sha256=<hex HMAC-SHA256 of the body with the hook's secret>`), in constant time.
     */
    check(token: string, body: Uint8Array, signature: string | undefined): Promise<WaitHookCheck>;
}
