import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { Workers } from '../../domain/ports/workers';
import { advance, type EngineDeps } from '../engine/carry-out';

/** How many waiting tickets one look wakes at most; the rest wait for the next look. */
const WAKE_BATCH = 50;

/**
 * Wakes the tickets whose Wait block's time came (`Ticket.wakeAt`): each is moved on by `wake`
 * under its lock, with whether its worker is online now — a CI wait polls (a short job for the
 * worker), notes that polls are paused, or times out; a timer is done. Nothing waits in a
 * process between two looks: the time is on the ticket. Returns how many tickets it woke.
 */
export class WakeWaitingTickets {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            workers: Workers;
        },
    ) {}

    async execute(): Promise<number> {
        const now = this.deps.clock.now();
        let woken = 0;
        for (const due of await this.deps.tickets.listDue(now, WAKE_BATCH)) {
            const moved = await this.deps.transaction.runLocked(
                `ticket:${due.id}`,
                async (scope) => {
                    const ticket = await scope.tickets.get(due.workspaceId, due.id);
                    const at = this.deps.clock.now();
                    const wakeAt = ticket?.wakeAt ?? null;
                    if (ticket === null || wakeAt === null || wakeAt > at) return false;
                    const workerOnline =
                        ticket.workerId !== null &&
                        (await this.deps.workers.isOnlineNow(ticket.workspaceId, ticket.workerId));
                    const { ignored } = await advance(
                        scope,
                        ticket,
                        { type: 'wake', workerOnline },
                        this.deps,
                    );
                    return !ignored;
                },
            );
            if (moved) woken += 1;
        }
        return woken;
    }
}
