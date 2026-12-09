import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Inject,
    Logger,
    Post,
    Req,
    Res,
} from '@nestjs/common';
import {
    GetCurrentSession,
    SignInUnavailable,
    SignInWithPassword,
    SignOut,
    SignUp,
} from '@landed/identity';
import type { Clock } from '@landed/kernel';
import { SignInWithPasswordInput, SignUpInput, type CurrentSession } from '@landed/contracts';
import type { Request, Response } from 'express';
import { Public } from '../../../common/auth/public.decorator';
import {
    SESSION_COOKIE,
    SESSION_COOKIE_OPTIONS,
    sessionTokenOf,
} from '../../../common/auth/session-cookie';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { CLOCK } from '../../../common/tokens';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

@Controller('auth')
export class AuthController {
    private readonly logger = new Logger(AuthController.name);

    constructor(
        private readonly signUpWithPassword: SignUp,
        private readonly signInWithPassword: SignInWithPassword,
        private readonly getCurrentSession: GetCurrentSession,
        private readonly signOutOfSession: SignOut,
        @Inject(CLOCK) private readonly clock: Clock,
    ) {}

    /** Creates an account, starts its first session and sets the session's cookie. */
    @Public()
    @Post('sign-up')
    @HttpCode(HttpStatus.NO_CONTENT)
    async signUp(
        @Body(new ZodValidationPipe(SignUpInput)) input: SignUpInput,
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ): Promise<void> {
        const { token, expiresAt } = await this.signUpWithPassword.execute({
            name: input.name,
            email: input.email,
            password: input.password,
            presentedToken: sessionTokenOf(req),
        });
        this.setSessionCookie(res, token, expiresAt);
    }

    /**
     * Starts a session and sets its cookie until the session's absolute expiry. Without the
     * client's IP address failures cannot be counted per address, so sign-in fails closed
     * like a throttle that cannot be reached, before any password work.
     */
    @Public()
    @Post('sign-in')
    @HttpCode(HttpStatus.NO_CONTENT)
    async signIn(
        @Body(new ZodValidationPipe(SignInWithPasswordInput)) input: SignInWithPasswordInput,
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ): Promise<void> {
        // The client's address: behind a trusted proxy, from `X-Forwarded-For` (app.setup).
        const ip = req.ip;
        if (ip === undefined) {
            this.logger.warn('Sign-in refused: the client IP address is unknown.');
            throw new SignInUnavailable();
        }
        const { token, expiresAt } = await this.signInWithPassword.execute({
            email: input.email,
            password: input.password,
            presentedToken: sessionTokenOf(req),
            ip,
        });
        this.setSessionCookie(res, token, expiresAt);
    }

    /** The signed-in user and every workspace they belong to. */
    @Get('session')
    session(@SignedIn() { userId }: SignedInSession): Promise<CurrentSession> {
        return this.getCurrentSession.execute({ userId });
    }

    /**
     * Ends this browser's session and clears its cookie: the same name and attributes with
     * `Max-Age=0` (`clearCookie` would drop `Max-Age`).
     */
    @Post('sign-out')
    @HttpCode(HttpStatus.NO_CONTENT)
    async signOut(
        @SignedIn() { token }: SignedInSession,
        @Res({ passthrough: true }) res: Response,
    ): Promise<void> {
        await this.signOutOfSession.execute({ token });
        res.cookie(SESSION_COOKIE, '', { ...SESSION_COOKIE_OPTIONS, maxAge: 0 });
    }

    /** Sets the session cookie until the session's absolute expiry. */
    private setSessionCookie(res: Response, token: string, expiresAt: Date): void {
        res.cookie(SESSION_COOKIE, token, {
            ...SESSION_COOKIE_OPTIONS,
            maxAge: expiresAt.getTime() - this.clock.now().getTime(),
        });
    }
}
