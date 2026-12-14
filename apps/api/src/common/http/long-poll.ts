import type { WakeBell } from '../platform/app-wake-bell';
import type { Request, Response } from 'express';

/**
 * While nothing has been rung, a held request still reads again this often: a job may become
 * claimable with time alone (it waited for its preferred worker), and a ring from another API
 * process is not heard here.
 */
const READ_AGAIN_MS = 5_000;

/**
 * Holds a worker's request open up to `waitSeconds`: `attempt()` now, then again after each ring
 * of `key` (or every `READ_AGAIN_MS`), until it gives a value that is not null, the time is up,
 * the worker hangs up or the API closes. Resolves with the last attempt's result.
 */
export async function holdOpen<T>(
    req: Request,
    res: Response,
    bell: WakeBell,
    key: string,
    waitSeconds: number,
    attempt: () => Promise<T | null>,
): Promise<T | null> {
    const until = Date.now() + waitSeconds * 1000;
    const gone = new AbortController();
    const onClose = () => gone.abort();
    // `close` on the response: the worker hung up (it stopped, or its request timed out).
    res.once('close', onClose);
    try {
        for (;;) {
            const found = await attempt();
            const left = until - Date.now();
            if (found !== null || left <= 0 || gone.signal.aborted || req.destroyed) return found;
            const rung = await bell.wait(key, Math.min(left, READ_AGAIN_MS), gone.signal);
            if (!rung && (gone.signal.aborted || bell.closed)) return null;
        }
    } finally {
        res.off('close', onClose);
    }
}
