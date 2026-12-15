import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConductorUseCases } from '@landed/run';

/** How often Conductor sessions are looked at. */
const LOOK_EVERY_MS = 2_000;

/**
 * Moves Conductor sessions on while the API runs: every two seconds, Planner turns that ended
 * are noted (and the next waiting turn is sent), a ticket that finished ends its session, a
 * failed step brings the Planner back for a replan, and limits make a session wait. The state
 * is stored, so a restart loses nothing.
 */
@Injectable()
export class ConductorScheduler implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(ConductorScheduler.name);
    private timer: NodeJS.Timeout | undefined;
    private looking = false;

    constructor(private readonly conductor: ConductorUseCases) {}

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
            await this.conductor.tick();
        } catch (error) {
            this.logger.error(
                'Looking at Conductor sessions failed.',
                error instanceof Error ? error.stack : undefined,
            );
        } finally {
            this.looking = false;
        }
    }
}
