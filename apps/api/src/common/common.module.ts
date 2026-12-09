import { Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { RandomUuids, SystemClock } from '@landed/kernel';
import type { AppConfig } from './config/config.schema';
import { createDatabase } from './db/database';
import { DomainErrorFilter } from './http/domain-error.filter';
import { InProcessEventBus } from './platform/in-process-event-bus';
import { APP_CONFIG, CLOCK, DATABASE, EVENT_BUS, IDS } from './tokens';

/** The app-wide ports (database, clock, ids, events) and the domain error mapping. */
@Global()
@Module({
    providers: [
        {
            provide: DATABASE,
            inject: [APP_CONFIG],
            useFactory: ({ databaseUrl }: AppConfig) => createDatabase(databaseUrl),
        },
        { provide: CLOCK, useClass: SystemClock },
        { provide: IDS, useClass: RandomUuids },
        { provide: EVENT_BUS, useClass: InProcessEventBus },
        { provide: APP_FILTER, useClass: DomainErrorFilter },
    ],
    exports: [DATABASE, CLOCK, IDS, EVENT_BUS],
})
export class CommonModule {}
