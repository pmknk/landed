/** A Wait block's webhook: its URL's token, the secret its calls are signed with, and where. */
export interface StoredWaitHook {
    readonly token: string;
    readonly secret: string;
    readonly workspaceId: string;
    readonly projectId: string;
    readonly createdBy: string;
    readonly createdAt: Date;
}

/** Stores the webhooks of Wait blocks, by token. */
export interface WaitHookRepository {
    add(hook: StoredWaitHook): Promise<void>;

    /** The webhook with this token; null when there is none. */
    get(token: string): Promise<StoredWaitHook | null>;
}

/** Makes a webhook's random token and secret. */
export interface WaitHookSecrets {
    newHook(): { readonly token: string; readonly secret: string };
}
