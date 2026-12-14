import { Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { RandomUuids, SystemClock } from '@landed/kernel';
import type { AppConfig } from './config/config.schema';
import { createDatabase } from './db/database';
import { DomainErrorFilter } from './http/domain-error.filter';
import { AppWakeBell } from './platform/app-wake-bell';
import { InProcessEventBus } from './platform/in-process-event-bus';
import { APP_CONFIG, CLOCK, DATABASE, EVENT_BUS, IDS, WAKE_BELL } from './tokens';

/** The app-wide ports (database, clock, ids, events, the wake bell) and the domain error mapping. */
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
        { provide: WAKE_BELL, useClass: AppWakeBell },
        { provide: APP_FILTER, useClass: DomainErrorFilter },
    ],
    exports: [DATABASE, CLOCK, IDS, EVENT_BUS, WAKE_BELL],
})
export class CommonModule {}
