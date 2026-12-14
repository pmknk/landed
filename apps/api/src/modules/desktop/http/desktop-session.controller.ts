import {
    Body,
    Controller,
    HttpCode,
    HttpStatus,
    Inject,
    NotFoundException,
    Post,
    Req,
} from '@nestjs/common';
import { StartLocalSession } from '@landed/identity';
import { DesktopSessionInput, type DesktopSession } from '@landed/contracts';
import type { Request } from 'express';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { DESKTOP_SECRET_HEADER, isLoopback, secretMatches } from '../desktop-secret';
import { DESKTOP_SECRET } from '../desktop.tokens';

@Controller('desktop')
export class DesktopSessionController {
    constructor(
        private readonly startLocalSession: StartLocalSession,
        @Inject(DESKTOP_SECRET) private readonly secret: string,
    ) {}

    /**
     * Starts a session for the local Owner, for the Landed Desktop app that started this API:
     * only from this computer's loopback address, never through a proxy, and only with the
     * app's per-launch secret. Anything else is a `404`, as if the route did not exist.
     */
    @Public()
    @Post('session')
    @HttpCode(HttpStatus.OK)
    async session(
        @Body(new ZodValidationPipe(DesktopSessionInput)) input: DesktopSessionInput,
        @Req() req: Request,
    ): Promise<DesktopSession> {
        const fromThisComputer =
            isLoopback(req.socket.remoteAddress) && req.headers['x-forwarded-for'] === undefined;
        if (!fromThisComputer || !secretMatches(req.headers[DESKTOP_SECRET_HEADER], this.secret)) {
            throw new NotFoundException();
        }
        const { token, expiresAt } = await this.startLocalSession.execute({ email: input.email });
        return { token, expiresAt: expiresAt.toISOString() };
    }
}
