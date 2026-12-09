/** Failures one email may have within the window before it must wait. */
export const EMAIL_FAILURE_LIMIT = 10;
/** Failures one IP address may have within the window before it must wait. */
export const IP_FAILURE_LIMIT = 20;
/**
 * A count starts over once this long passes with no failure for its email or IP address,
 * counted from the last failure or the end of its wait, whichever is later.
 */
export const FAILURE_WINDOW_SECONDS = 15 * 60;

/** The wait the failure that reaches a limit starts. */
export const FIRST_WAIT_SECONDS = 60;
/** The longest wait any number of failures starts. */
export const LONGEST_WAIT_SECONDS = 15 * 60;

/**
 * The wait, in seconds, that a failure starts when it is failure number `failures` within
 * the window: none below `limit`, 1 minute at it, doubling with each further failure up to
 * 15 minutes.
 */
export function signInBackoff(failures: number, limit: number): number {
    if (failures < limit) return 0;
    return Math.min(LONGEST_WAIT_SECONDS, FIRST_WAIT_SECONDS * 2 ** (failures - limit));
}
