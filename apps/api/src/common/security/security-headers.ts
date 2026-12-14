import type { NextFunction, Request, Response } from 'express';
import { HttpHeader, NO_STORE } from '../http/http-header';

/** Nothing may load from an API response, and no API response may be framed. */
const CONTENT_SECURITY_POLICY = "default-src 'none'; frame-ancestors 'none'";

/**
 * Responses under these paths carry sessions, credentials or a user's workspaces and are
 * never cached: `/api/auth/…`, `/api/worker-api/…`, and `/api/workspaces` with anything below
 * it (worker tokens included). Express routes paths case-insensitively, so the path is
 * compared in lower case.
 */
const NO_STORE_PATH = /^\/api\/(auth\/|desktop\/|worker-api\/|workspaces(\/|$))/;

/**
 * Express middleware that sets the API CSP on every response, and `Cache-Control: no-store`
 * on every response under `/api/auth/`, `/api/worker-api/` and `/api/workspaces` in any
 * letter case, errors included.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
    res.set(HttpHeader.ContentSecurityPolicy, CONTENT_SECURITY_POLICY);
    if (NO_STORE_PATH.test(req.path.toLowerCase())) res.set(HttpHeader.CacheControl, NO_STORE);
    next();
}
