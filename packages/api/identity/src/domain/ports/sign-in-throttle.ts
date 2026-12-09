/** Who a sign-in attempt is for and where it comes from, as the throttle counts it. */
export interface SignInThrottleKey {
    /** The hash of the normalized email (`hashEmail`), never the email itself. */
    readonly emailHash: string;
    /** The client IP address. */
    readonly ip: string;
}

/** How long before the next attempt is checked, in whole seconds, rounded up. */
export interface SignInWait {
    readonly waitSeconds: number;
}

/**
 * Counts failed sign-ins per email hash and per IP address, and tells how long an attempt
 * must wait. Every call rejects when the counts cannot be read or written.
 */
export interface SignInThrottle {
    /**
     * Takes one attempt for the email hash and the IP address, in one atomic step, before any
     * password work. While either must wait it is held back: the longer remaining wait is
     * returned and nothing is counted. Otherwise it is counted as a failure for both, starting
     * the wait that failure sets, until it `succeeded`; null is returned.
     */
    attempt(key: SignInThrottleKey): Promise<SignInWait | null>;

    /**
     * The attempt taken for this key signed in: the email's failures and its wait are
     * forgotten, and the IP address's count is given that attempt back.
     */
    succeeded(key: SignInThrottleKey): Promise<void>;
}
