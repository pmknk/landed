import {
    Module,
    type DynamicModule,
    type MiddlewareConsumer,
    type NestModule,
} from '@nestjs/common';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { IdentityModule } from '../identity/identity.module';
import { desktopSecretOf } from './desktop-secret';
import { DESKTOP_SECRET } from './desktop.tokens';
import { DesktopSessionController } from './http/desktop-session.controller';

/**
 * Landed Desktop's own routes (`/api/desktop/…`). Loaded only when the desktop app started the
 * API with `LANDED_DESKTOP_SECRET`; any other deployment has no such route.
 */
@Module({})
export class DesktopModule implements NestModule {
    /** The module when `env` holds the desktop secret, else nothing. */
    static whenEnabled(env: Readonly<Record<string, string | undefined>>): DynamicModule[] {
        const secret = desktopSecretOf(env);
        if (secret === null) return [];
        return [
            {
                module: DesktopModule,
                imports: [IdentityModule],
                controllers: [DesktopSessionController],
                providers: [{ provide: DESKTOP_SECRET, useValue: secret }],
            },
        ];
    }

    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(DesktopSessionController);
    }
}
