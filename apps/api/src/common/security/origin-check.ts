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
 * Express middleware that refuses a state-changing request from another origin with `403`
 * `{ code: 'Forbidden' }` and `no-store`, before its body is read or a route runs.
 */
export function originCheck(publicUrl: string): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
        const check = checkOrigin({ method: req.method, origin: req.headers.origin }, publicUrl);
        if (check !== OriginCheck.Refused) {
            next();
            return;
        }
        res.status(HttpStatus.FORBIDDEN).set(HttpHeader.CacheControl, NO_STORE).json(FORBIDDEN);
    };
}
