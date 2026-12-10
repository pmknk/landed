import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { Repositories } from '../../domain/ports/repositories';
import type { Workers } from '../../domain/ports/workers';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { advance, type EngineDeps } from '../engine/carry-out';
import { workerHas } from '../worker-jobs/claim-job.use-case';

/** How many waiting tickets one look wakes at most; the rest wait for the next look. */
const WAKE_BATCH = 50;

/**
 * What a CI wait's poll needs of a worker: `gh` or the token secret, and for a commit pushed
 * before Landed recorded its GitHub repository a folder of that repository.
 */
function pollNeedsOf(ticket: Ticket): { repos: string[]; github: string | null } | null {
    const run = [...ticket.run.runs]
        .reverse()
        .find(({ nodeId, wait }) => nodeId === ticket.run.currentNodeId && wait !== null);
    const node = ticket.runGraph.nodes.find(({ id }) => id === run?.nodeId);
    if (run?.wait === null || run?.wait === undefined || node?.kind !== 'wait') return null;
    const local = run.wait.targets.filter(({ github }) => github === null).map(({ repo }) => repo);
    return { repos: [...new Set(local)], github: node.tokenSecret };
}

/**
 * Wakes the tickets whose Wait block's time came (`Ticket.wakeAt`): each is moved on by `wake`
 * under its lock, with whether an online worker can poll it now (any one with `gh` or the token
 * secret; its own worker for a commit without a recorded GitHub repository) — a CI wait polls (a short job for the
 * worker), notes that polls are paused, or times out; a timer is done. Nothing waits in a
 * process between two looks: the time is on the ticket. Returns how many tickets it woke.
 */
export class WakeWaitingTickets {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            workers: Workers;
            repositories: Repositories;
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
                    const workerOnline = await this.canPoll(ticket);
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

    /** Whether an online worker has what the ticket's CI poll needs. */
    private async canPoll(ticket: Ticket): Promise<boolean> {
        const needs = pollNeedsOf(ticket);
        if (needs === null) return false;
        const [workers, repositories] = await Promise.all([
            this.deps.workers.list(ticket.workspaceId),
            needs.repos.length === 0
                ? Promise.resolve([])
                : this.deps.repositories.list(ticket.workspaceId),
        ]);
        return workers.some(
            (worker) =>
                worker.online &&
                (needs.repos.length === 0 ||
                    ticket.workerId === null ||
                    worker.id === ticket.workerId) &&
                workerHas(worker, { ...needs, secrets: [] }, repositories),
        );
    }
}
