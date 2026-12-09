import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { AppConfig } from './common/config/config.schema';
import { originCheck } from './common/security/origin-check';
import { securityHeaders } from './common/security/security-headers';
import { APP_CONFIG } from './common/tokens';

/**
 * What `main.ts` sets on the app: the security headers and the Origin check first (before
 * Nest's body parser, so a refused request is never read), then the `/api` prefix and cookies.
 */
export function configureApp<App extends INestApplication>(app: App): App {
    const config = app.get<AppConfig>(APP_CONFIG);
    app.use(securityHeaders);
    app.use(originCheck(config.publicUrl));
    app.setGlobalPrefix('api');
    app.use(cookieParser());
    // Only the configured proxies' `X-Forwarded-For` is believed, so `req.ip` is the client's
    // address behind our reverse proxy and cannot be forged from outside (sign-in throttle).
    (app as INestApplication as NestExpressApplication).set('trust proxy', config.trustedProxies);
    return app;
}
