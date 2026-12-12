import { Controller, Get, Inject, NotFoundException, Param, Res } from '@nestjs/common';
import { ServePageFile } from '@landed/worker';
import type { Response } from 'express';
import { Public } from '../../common/auth/public.decorator';
import type { AppConfig } from '../../common/config/config.schema';
import { HttpHeader } from '../../common/http/http-header';
import { APP_CONFIG } from '../../common/tokens';

/**
 * A page version's files for its sandboxed frame, by a short-lived signed address (no cookie:
 * the frame has an opaque origin and is never given the person's session). Each answer
 * carries a strict CSP: the page's own scripts, styles and images only, no network at all
 * (`connect-src 'none'`), and only the web app may frame it. Data reaches the page only
 * through the host's postMessage bridge.
 */
@Controller('page-frames')
@Public()
export class PageFramesController {
    private readonly policy: string;

    constructor(
        private readonly serveFile: ServePageFile,
        @Inject(APP_CONFIG) config: AppConfig,
    ) {
        this.policy = [
            "default-src 'none'",
            "script-src 'self' 'unsafe-inline'",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data:",
            "font-src 'self' data:",
            "connect-src 'none'",
            "form-action 'none'",
            "base-uri 'none'",
            `frame-ancestors 'self' ${new URL(config.publicUrl).origin}`,
            'sandbox allow-scripts',
        ].join('; ');
    }

    @Get(':token/*path')
    async file(
        @Param('token') token: string,
        @Param('path') path: string | string[],
        @Res() res: Response,
    ): Promise<void> {
        const joined = Array.isArray(path) ? path.join('/') : path;
        const file = await this.serveFile.execute({ token, path: joined });
        if (file === null) throw new NotFoundException();
        res.set(HttpHeader.ContentSecurityPolicy, this.policy);
        res.set('Content-Type', file.type);
        res.set('X-Content-Type-Options', 'nosniff');
        res.set('Referrer-Policy', 'no-referrer');
        res.set('Cache-Control', 'private, max-age=300');
        res.send(file.body);
    }
}
