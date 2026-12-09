import { Controller, Get, Inject } from '@nestjs/common';
import type { AuthConfig } from '@landed/contracts';
import { Public } from '../../../common/auth/public.decorator';
import type { AppConfig } from '../../../common/config/config.schema';
import { APP_CONFIG } from '../../../common/tokens';

@Controller('auth')
export class AuthConfigController {
    constructor(@Inject(APP_CONFIG) private readonly appConfig: AppConfig) {}

    /** Whether this deployment allows creating an account, for the sign-in and sign-up pages. */
    @Public()
    @Get('config')
    config(): AuthConfig {
        return { signup: this.appConfig.signup };
    }
}
