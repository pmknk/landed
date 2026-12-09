import { redirect, type ParsedLocation } from '@tanstack/react-router';
import { sessionEndOf, signInAfter } from '@landed/web-auth';

/**
 * Runs `request` for a route's `beforeLoad`; an ended or absent session it answers leads to sign
 * in with `location` to come back to, any other failure on (the root error view).
 */
export async function orSignIn<T>(request: Promise<T>, location: ParsedLocation): Promise<T> {
    try {
        return await request;
    } catch (error) {
        const end = sessionEndOf(error);
        if (end) throw redirect(signInAfter(end, location));
        throw error;
    }
}
