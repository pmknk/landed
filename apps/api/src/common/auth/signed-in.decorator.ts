import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/** The session the guard authenticated for this request, and the token it was presented with. */
export interface SignedInSession {
    readonly userId: string;
    readonly sessionId: string;
    readonly token: string;
}

/** A request the session guard let through; `signedIn` is unset on `@Public()` routes. */
export interface SignedInRequest extends Request {
    signedIn?: SignedInSession;
}

/** The signed-in session of a route behind the session guard (never a `@Public()` one). */
export const SignedIn = createParamDecorator(
    (_data: unknown, context: ExecutionContext): SignedInSession => {
        const { signedIn } = context.switchToHttp().getRequest<SignedInRequest>();
        if (signedIn === undefined) {
            throw new Error('@SignedIn() is used on a route the session guard did not check.');
        }
        return signedIn;
    },
);
