import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { CleanUpTicketWorktrees } from '@landed/run';

/** How often the folders of finished tickets are looked at. */
const LOOK_EVERY_MS = 60 * 60 * 1000;
/** The first look after the API starts. */
const FIRST_LOOK_MS = 60 * 1000;

/**
 * Removes the folders of tickets that finished more than `LANDED_KEEP_TICKET_DAYS` days ago
 * (7 by default; 0 turns it off) while the API runs: once an hour, a `removeWorktree` job goes
 * to the worker of each such folder that is online. The branches stay.
 */
@Injectable()
export class WorktreeCleanUp implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(WorktreeCleanUp.name);
    private timers: NodeJS.Timeout[] = [];
    private looking = false;

    constructor(private readonly cleanUp: CleanUpTicketWorktrees) {}

    onModuleInit(): void {
        const first = setTimeout(() => void this.look(), FIRST_LOOK_MS);
        const every = setInterval(() => void this.look(), LOOK_EVERY_MS);
        first.unref();
        every.unref();
        this.timers = [first, every];
    }

    onModuleDestroy(): void {
        for (const timer of this.timers) clearTimeout(timer);
    }

    private async look(): Promise<void> {
        if (this.looking) return;
        this.looking = true;
        try {
            const asked = await this.cleanUp.execute();
            if (asked > 0) this.logger.log(`Asked workers to remove ${asked} ticket folders.`);
        } catch (error) {
            this.logger.error(
                'Cleaning up ticket folders failed.',
                error instanceof Error ? error.stack : undefined,
            );
        } finally {
            this.looking = false;
        }
    }
}
