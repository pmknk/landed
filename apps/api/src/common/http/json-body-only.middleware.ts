import { Injectable, UnsupportedMediaTypeException, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** Whether the request carries a body, as Express's body parsers decide it. */
function hasBody(req: Request): boolean {
    return (
        req.headers['transfer-encoding'] !== undefined ||
        Number(req.headers['content-length'] ?? 0) > 0
    );
}

/**
 * Refuses with 415 any request whose body is not `application/json`, before the route does
 * any work. A cross-site HTML form can only send a form or plain text, so a route behind this
 * cannot be posted to by another site's form, e.g. to sign a browser into someone else's
 * account (login CSRF). A request without a body, such as a sign-out, passes.
 */
@Injectable()
export class JsonBodyOnlyMiddleware implements NestMiddleware {
    use(req: Request, _res: Response, next: NextFunction): void {
        if (hasBody(req) && !req.is('application/json')) {
            throw new UnsupportedMediaTypeException();
        }
        next();
    }
}
