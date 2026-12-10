import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { WakeWaitingTickets } from '@landed/run';

/** How often the tickets whose Wait block's time came are looked for. */
const LOOK_EVERY_MS = 2_000;

/**
 * Wakes waiting tickets while the API runs: every two seconds, the tickets whose `wake_at`
 * passed are moved on (a CI poll job, a timer done, a timeout). The time to wake is stored on
 * the ticket, so a restart loses no wait and no process sleeps through one.
 */
@Injectable()
export class WaitScheduler implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(WaitScheduler.name);
    private timer: NodeJS.Timeout | undefined;
    private looking = false;

    constructor(private readonly wakeWaitingTickets: WakeWaitingTickets) {}

    onModuleInit(): void {
        this.timer = setInterval(() => void this.look(), LOOK_EVERY_MS);
        this.timer.unref();
    }

    onModuleDestroy(): void {
        clearInterval(this.timer);
    }

    private async look(): Promise<void> {
        if (this.looking) return;
        this.looking = true;
        try {
            await this.wakeWaitingTickets.execute();
        } catch (error) {
            this.logger.error(
                'Waking waiting tickets failed.',
                error instanceof Error ? error.stack : undefined,
            );
        } finally {
            this.looking = false;
        }
    }
}
