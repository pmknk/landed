import type { ChatRepository } from './chat.repository';
import type { ConductorRepository } from './conductor.repository';
import type { InboxRepository } from './inbox.repository';
import type { JobRepository } from './job.repository';
import type { Library } from './library';
import type { TestRunRepository } from './test-run.repository';
import type { TicketRepository } from './ticket.repository';
import type { TicketWorktreeRepository } from './ticket-worktree.repository';
import type { UsageRepository } from './usage.repository';

/** The stores one run of work reads and writes through. */
export interface RunScope {
    readonly tickets: TicketRepository;
    readonly jobs: JobRepository;
    readonly inbox: InboxRepository;
    readonly testRuns: TestRunRepository;
    readonly chats: ChatRepository;
    readonly usage: UsageRepository;
    readonly worktrees: TicketWorktreeRepository;
    readonly conductor: ConductorRepository;
    /**
     * The workspace's library as it is now (read outside the transaction), for the jobs the
     * engine builds: a ticket that does not pin agent versions runs each step with the
     * library's agent. Without it every job is built from the ticket's copy.
     */
    readonly library?: Library;
}

/**
 * Runs work as one transaction. Work under one key (a ticket's id, a project's id) takes turns,
 * so two events for one ticket never interleave and two tickets of a project never get one
 * number.
 */
export interface RunTransaction {
    /**
     * Waits for any other run under `key`, then runs `work` in one transaction: resolves with
     * what it resolved with once its writes are kept, or rejects and keeps none of them.
     */
    runLocked<T>(key: string, work: (scope: RunScope) => Promise<T>): Promise<T>;
}
