import { Global, Module } from '@nestjs/common';
import { APP_CONFIG } from '../tokens';
import { parseConfig } from './config.schema';

/**
 * Provides the typed `AppConfig` app-wide. It is parsed while Nest builds the module graph, so
 * an invalid environment stops the app before it listens.
 */
@Global()
@Module({
    providers: [{ provide: APP_CONFIG, useFactory: () => parseConfig(process.env) }],
    exports: [APP_CONFIG],
})
export class ConfigModule {}
