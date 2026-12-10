import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { SweepLostJobs } from '@landed/run';

/** How often running jobs are checked for missed heartbeats. */
const SWEEP_EVERY_MS = 60_000;

/**
 * Checks running jobs for missed heartbeats once a minute while the API runs: a job lost for
 * `JOB_LOST_AFTER_SECONDS` leaves its ticket stuck, with an Inbox item.
 */
@Injectable()
export class LostJobSweeper implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(LostJobSweeper.name);
    private timer: NodeJS.Timeout | undefined;
    private sweeping = false;

    constructor(private readonly sweepLostJobs: SweepLostJobs) {}

    onModuleInit(): void {
        this.timer = setInterval(() => void this.sweep(), SWEEP_EVERY_MS);
        this.timer.unref();
    }

    onModuleDestroy(): void {
        clearInterval(this.timer);
    }

    private async sweep(): Promise<void> {
        if (this.sweeping) return;
        this.sweeping = true;
        try {
            const lost = await this.sweepLostJobs.execute();
            if (lost > 0) this.logger.warn(`Marked ${lost} job(s) lost.`);
        } catch (error) {
            this.logger.error(
                'Checking for lost jobs failed.',
                error instanceof Error ? error.stack : undefined,
            );
        } finally {
            this.sweeping = false;
        }
    }
}
