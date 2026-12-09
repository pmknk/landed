import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { AuthenticateWorker, type AuthenticatedWorker } from '@landed/worker';
import type { Request } from 'express';

/** A request the worker token guard let through. */
export interface WorkerRequest extends Request {
    worker?: AuthenticatedWorker;
}

/** The token of `Authorization: Bearer <token>`; undefined without one. */
function bearerTokenOf(req: Request): string | undefined {
    const match = /^Bearer +(\S+)$/i.exec(req.headers.authorization?.trim() ?? '');
    return match?.[1];
}

/**
 * Guards the worker routes, which are `@Public()` for the session guard: the request must
 * carry a worker's token as `Authorization: Bearer <token>`. A missing, malformed, unknown or
 * replaced token is `InvalidWorkerToken` (401), mapped by the domain error filter. The token
 * is never logged or kept on the request; only the worker it belongs to is.
 */
@Injectable()
export class WorkerTokenGuard implements CanActivate {
    constructor(private readonly authenticateWorker: AuthenticateWorker) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const req = context.switchToHttp().getRequest<WorkerRequest>();
        req.worker = await this.authenticateWorker.execute({ token: bearerTokenOf(req) });
        return true;
    }
}
