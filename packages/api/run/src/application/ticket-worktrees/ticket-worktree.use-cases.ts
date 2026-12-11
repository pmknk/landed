import type { Clock } from '@landed/kernel';
import {
    DEFAULT_KEEP_TICKET_DAYS,
    isJobOver,
    isTestRunOver,
    TestRunKind,
    type OpenTicketFolderInput,
    type TestRun as TestRunView,
    type TicketWorktreeAnswer,
} from '@landed/contracts';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { Workers } from '../../domain/ports/workers';
import {
    NoTicketWorktree,
    TicketBusy,
    TicketNotFound,
    WorkerOffline,
} from '../../domain/run.errors';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import type { TicketWorktreeRecord } from '../../domain/ticket-worktree/ticket-worktree';
import { memberOf } from '../access/run-access';
import type { CreateTestRun } from '../test-runs/create-test-run.use-case';
import { ticketByNumber } from '../tickets/ticket-lookup';

// A ticket's folder on its worker: where it is (as the worker last reported it), "Open on the
// machine" (an `openFolder` job) and "Remove worktree" (a `removeWorktree` job), for any member
// of the workspace; and Landed's own clean-up of the folders of tickets that finished long
// enough ago. Each job is a test run on the worker that holds the folder.

interface Deps {
    readonly transaction: RunTransaction;
    readonly tickets: TicketRepository;
    readonly projects: Projects;
    readonly people: People;
    readonly workers: Workers;
    readonly createTestRun: CreateTestRun;
    readonly clock: Clock;
}

interface TicketInput {
    readonly userId: string;
    readonly workspaceId: string;
    readonly projectId: string;
    readonly number: string;
}

/** Whether a removal asked for is still queued or running. */
async function removing(scope: RunScope, record: TicketWorktreeRecord): Promise<boolean> {
    if (record.removalTestRunId === null || record.removedAt !== null) return false;
    const testRun = await scope.testRuns.get(record.removalTestRunId);
    return testRun !== null && !isTestRunOver(testRun.state);
}

/** Whether the ticket runs or has a job that is not over: its folder is in use. */
async function busy(scope: RunScope, ticket: Ticket): Promise<boolean> {
    const status = ticket.run.status;
    if (status === 'running' || status === 'waiting') return true;
    const jobs = await scope.jobs.listByTicket(ticket.id);
    return jobs.some((job) => !isJobOver(job.state));
}

/** Finds the member's ticket (outside its lock), then runs `work` under the ticket's lock. */
async function onTicket<T>(
    deps: Deps,
    input: TicketInput,
    work: (scope: RunScope, ticket: Ticket) => Promise<T>,
): Promise<T> {
    await deps.projects.get(input.userId, input.workspaceId, input.projectId);
    await memberOf(deps.people, input, () => new TicketNotFound());
    const found = await ticketByNumber(deps.tickets, input);
    return deps.transaction.runLocked(`ticket:${found.id}`, async (scope) =>
        work(scope, await ticketByNumber(scope.tickets, input)),
    );
}

/** The ticket's folder that is there; `NoTicketWorktree` otherwise. */
async function presentFolder(scope: RunScope, ticket: Ticket): Promise<TicketWorktreeRecord> {
    const record = await scope.worktrees.get(ticket.id);
    if (record === null || record.removedAt !== null) throw new NoTicketWorktree();
    return record;
}

/** `GET …/tickets/:number/worktree`: the ticket's folder as its worker last reported it. */
export class GetTicketWorktree {
    constructor(private readonly deps: Deps) {}

    execute(input: TicketInput): Promise<TicketWorktreeAnswer> {
        return onTicket(this.deps, input, async (scope, ticket) => {
            const record = await scope.worktrees.get(ticket.id);
            if (record === null) return { worktree: null };
            return {
                worktree: {
                    workerId: record.workerId,
                    ticketDir: record.ticketDir,
                    home: record.home,
                    repos: [...record.repos],
                    reportedAt: record.reportedAt.toISOString(),
                    removedAt: record.removedAt?.toISOString() ?? null,
                    removing: await removing(scope, record),
                },
            };
        });
    }
}

/**
 * "Remove worktree": queues a `removeWorktree` job on the worker that holds the folder. Refused
 * with `TicketBusy` while the ticket runs (or waits) or has a job that is not over,
 * `NoTicketWorktree` when there is no folder, `WorkerOffline` when its worker is not online.
 */
export class RemoveTicketWorktree {
    constructor(private readonly deps: Deps) {}

    execute(input: TicketInput): Promise<TestRunView> {
        return onTicket(this.deps, input, async (scope, ticket) => {
            const record = await presentFolder(scope, ticket);
            if (await busy(scope, ticket)) throw new TicketBusy();
            const online = await this.deps.workers.isOnline(
                input.userId,
                input.workspaceId,
                record.workerId,
            );
            if (!online) throw new WorkerOffline();
            const testRun = await this.deps.createTestRun.queue({
                workspaceId: input.workspaceId,
                createdBy: input.userId,
                request: {
                    kind: TestRunKind.enum.removeWorktree,
                    workerId: record.workerId,
                    projectId: null,
                    ticketId: ticket.id,
                    branch: ticket.branch,
                },
            });
            await scope.worktrees.save({
                ...record,
                removalTestRunId: testRun.id,
                removalRequestedAt: this.deps.clock.now(),
            });
            return testRun;
        });
    }
}

/**
 * "Open on the machine": queues an `openFolder` job that opens the ticket's folder, or one
 * repository's worktree in it, in an app on its worker's machine.
 */
export class OpenTicketFolder {
    constructor(private readonly deps: Deps) {}

    execute(input: TicketInput & { open: OpenTicketFolderInput }): Promise<TestRunView> {
        return onTicket(this.deps, input, async (scope, ticket) => {
            const record = await presentFolder(scope, ticket);
            const repo =
                input.open.repoKey === null
                    ? null
                    : record.repos.find(({ key }) => key === input.open.repoKey);
            if (repo === undefined) throw new NoTicketWorktree();
            const online = await this.deps.workers.isOnline(
                input.userId,
                input.workspaceId,
                record.workerId,
            );
            if (!online) throw new WorkerOffline();
            return this.deps.createTestRun.queue({
                workspaceId: input.workspaceId,
                createdBy: input.userId,
                request: {
                    kind: TestRunKind.enum.openFolder,
                    workerId: record.workerId,
                    projectId: null,
                    open: { app: input.open.app, path: repo?.path ?? record.ticketDir },
                },
            });
        });
    }
}

/** How many folders one clean-up asks to remove, at most. */
const CLEAN_UP_BATCH = 20;
/** How long a removal that did not happen waits before it is asked again. */
const ASK_AGAIN_AFTER_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Landed's clean-up: the folder of each ticket that is done or stopped and finished more than
 * `keepDays` days ago goes (a `removeWorktree` job on its worker, while that worker is online and
 * the ticket has no job that is not over). The branch stays. `keepDays` 0 turns it off.
 */
export class CleanUpTicketWorktrees {
    constructor(
        private readonly deps: Omit<Deps, 'people' | 'projects'> & {
            readonly keepDays: number;
        },
    ) {}

    /** How many removals it asked for. */
    async execute(): Promise<number> {
        const keepDays = Number.isFinite(this.deps.keepDays)
            ? this.deps.keepDays
            : DEFAULT_KEEP_TICKET_DAYS;
        if (keepDays <= 0) return 0;
        const now = this.deps.clock.now();
        const due = await this.deps.transaction.runLocked('worktree-clean-up', (scope) =>
            scope.worktrees.listToClean(
                new Date(now.getTime() - keepDays * DAY_MS),
                new Date(now.getTime() - ASK_AGAIN_AFTER_MS),
                CLEAN_UP_BATCH,
            ),
        );
        let asked = 0;
        for (const folder of due) {
            const worker = (await this.deps.workers.list(folder.workspaceId)).find(
                ({ id }) => id === folder.workerId,
            );
            if (worker === undefined || !worker.online) continue;
            const queued = await this.deps.transaction.runLocked(
                `ticket:${folder.ticketId}`,
                async (scope) => {
                    const ticket = await scope.tickets.get(folder.workspaceId, folder.ticketId);
                    const record = await scope.worktrees.get(folder.ticketId);
                    if (ticket === null || record === null || record.removedAt !== null) {
                        return false;
                    }
                    if (!ticket.finished || (await busy(scope, ticket))) return false;
                    const testRun = await this.deps.createTestRun.queue({
                        workspaceId: folder.workspaceId,
                        createdBy: worker.createdBy ?? worker.id,
                        request: {
                            kind: TestRunKind.enum.removeWorktree,
                            workerId: worker.id,
                            projectId: null,
                            ticketId: folder.ticketId,
                            branch: folder.branch,
                        },
                    });
                    await scope.worktrees.save({
                        ...record,
                        removalTestRunId: testRun.id,
                        removalRequestedAt: now,
                    });
                    return true;
                },
            );
            if (queued) asked += 1;
        }
        return asked;
    }
}
