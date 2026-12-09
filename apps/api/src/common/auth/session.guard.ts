import {
    Injectable,
    UnauthorizedException,
    type CanActivate,
    type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticateSession } from '@landed/identity';
import { IS_PUBLIC } from './public.decorator';
import { sessionTokenOf } from './session-cookie';
import type { SignedInRequest } from './signed-in.decorator';

/**
 * The global guard (nestjs-conventions §5): every route needs an active session unless it
 * is `@Public()`, which is let through without reading the cookie. No cookie is a `401`
 * with no code; an ended session is `SessionExpired`, mapped by the domain error filter.
 */
@Injectable()
export class SessionGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
        private readonly authenticateSession: AuthenticateSession,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (isPublic === true) return true;

        const req = context.switchToHttp().getRequest<SignedInRequest>();
        const token = sessionTokenOf(req);
        if (token === undefined) throw new UnauthorizedException();
        const { userId, sessionId } = await this.authenticateSession.execute({ token });
        req.signedIn = { userId, sessionId, token };
        return true;
    }
}
