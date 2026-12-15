// The app's one query client (apps/web main.tsx). A failed query is tried again only when that can
// help: no answer came, or the server failed (5xx). A 4xx is the server's considered answer
// and would only come again — above all a 401, which must reach `watchSessionEnd` at once so
// an ended session leads to sign-in (R21) instead of the page going on as if signed in.
import { QueryClient } from '@tanstack/react-query';
import { ApiError, ApiErrorKind } from './api-client';

/** How many times a query that may pass is tried again: TanStack Query's own default. */
const MAX_RETRIES = 3;

/** Whether trying `error`'s request again may get another answer. */
function mayPassNextTime(error: unknown): boolean {
    if (!(error instanceof ApiError)) return false;
    if (error.kind === ApiErrorKind.Network) return true;
    return error.kind === ApiErrorKind.Http && error.status !== undefined && error.status >= 500;
}

/** `retry` for queries: `failureCount` failures so far, `error` the latest. */
function retryQuery(failureCount: number, error: unknown): boolean {
    return failureCount < MAX_RETRIES && mayPassNextTime(error);
}

/**
 * How long an answer counts as fresh. Every page reads its data again when it opens; within
 * this time a page opened again (back and forth in the navigation) shows what it read without
 * sending and parsing every request once more. Polls (`refetchInterval`) and invalidation after
 * a change read again whatever this says.
 */
const FRESH_MS = 10_000;

export function createQueryClient(): QueryClient {
    return new QueryClient({
        // Mutations keep TanStack Query's default: never tried again (one sign-in, one request).
        defaultOptions: { queries: { retry: retryQuery, staleTime: FRESH_MS } },
    });
}
