import { HttpStatus } from '@nestjs/common';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { GenericErrorCode } from '../http/domain-error.filter';
import { HttpHeader, NO_STORE } from '../http/http-header';

/** How the Origin check treats a request. */
export const OriginCheck = {
    NotChecked: 'not-checked',
    Allowed: 'allowed',
    Refused: 'refused',
} as const;
export type OriginCheck = (typeof OriginCheck)[keyof typeof OriginCheck];

/** The methods that change nothing, so they are not checked. */
const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The answer to a refused request: a language-free code the web shows its generic error for. */
const FORBIDDEN = { code: GenericErrorCode.Forbidden } as const;

/**
 * A safe request is not checked; any other one is allowed only when its `Origin` is exactly
 * `publicUrl` (`AppConfig.publicUrl`). A missing `Origin` and `Origin: null` are refused.
 */
export function checkOrigin(
    req: { readonly method: string; readonly origin: string | undefined },
    publicUrl: string,
): OriginCheck {
    if (SAFE_METHODS.has(req.method)) return OriginCheck.NotChecked;
    return req.origin === publicUrl ? OriginCheck.Allowed : OriginCheck.Refused;
}

/**
 * The worker API: called by worker processes with a bearer token, which send no `Origin` and
 * never a cookie, so a cross-site request cannot borrow a session there.
 */
const WORKER_API_PATH = '/api/worker-api/';

/**
 * Wait blocks' webhooks: called by CI with an HMAC signature of the body, never with a cookie,
 * so another origin gains nothing there.
 */
const WAIT_HOOKS_PATH = '/api/hooks/wait/';

/**
 * Landed Desktop's session route: called only by the desktop app's main process with its
 * per-launch secret from this computer, never with a cookie (`modules/desktop`).
 */
const DESKTOP_PATH = '/api/desktop/';

/**
 * Express middleware that refuses a state-changing request from another origin with `403`
 * `{ code: 'Forbidden' }` and `no-store`, before its body is read or a route runs. The worker
 * API, the Wait blocks' webhooks and Landed Desktop's session route are not checked.
 */
export function originCheck(publicUrl: string): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
        if (
            req.path.startsWith(WORKER_API_PATH) ||
            req.path.startsWith(WAIT_HOOKS_PATH) ||
            req.path.startsWith(DESKTOP_PATH)
        ) {
            next();
            return;
        }
        const check = checkOrigin({ method: req.method, origin: req.headers.origin }, publicUrl);
        if (check !== OriginCheck.Refused) {
            next();
            return;
        }
        res.status(HttpStatus.FORBIDDEN).set(HttpHeader.CacheControl, NO_STORE).json(FORBIDDEN);
    };
}
