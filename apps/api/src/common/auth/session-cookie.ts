import type { CookieOptions, Request } from 'express';

/** The web session cookie. The `__Host-` prefix makes browsers refuse a `Domain`. */
export const SESSION_COOKIE = '__Host-landed_session';

/** Every attribute of the session cookie but its lifetime; never a `Domain`. */
export const SESSION_COOKIE_OPTIONS: Readonly<CookieOptions> = {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
};

/** The session token the request's cookie holds, or undefined when it holds none. */
export function sessionTokenOf(req: Request): string | undefined {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    return typeof token === 'string' && token !== '' ? token : undefined;
}
