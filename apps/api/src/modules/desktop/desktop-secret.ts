import { createHash, timingSafeEqual } from 'node:crypto';

/** The environment variable Landed Desktop passes its per-launch secret in. */
export const DESKTOP_SECRET_VARIABLE = 'LANDED_DESKTOP_SECRET';

/** The header the desktop app sends the secret in. */
export const DESKTOP_SECRET_HEADER = 'x-landed-desktop-secret';

/** The shortest secret the desktop module accepts; a shorter one leaves it off. */
const MIN_SECRET_LENGTH = 32;

/**
 * The desktop secret from `env`, or null when it is not set or too short: then the desktop
 * module is not loaded at all and `/api/desktop/…` does not exist.
 */
export function desktopSecretOf(env: Readonly<Record<string, string | undefined>>): string | null {
    const value = env[DESKTOP_SECRET_VARIABLE]?.trim() ?? '';
    return value.length >= MIN_SECRET_LENGTH ? value : null;
}

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** Whether `presented` is the secret, compared in constant time. */
export function secretMatches(presented: unknown, secret: string): boolean {
    if (typeof presented !== 'string' || presented === '') return false;
    return timingSafeEqual(digest(presented), digest(secret));
}

/** The addresses a request from this computer comes from. */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Whether the socket's peer is this computer. Never reads `X-Forwarded-For`. */
export function isLoopback(remoteAddress: string | undefined): boolean {
    return remoteAddress !== undefined && LOOPBACK.has(remoteAddress);
}
