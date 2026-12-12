import type { Clock } from '@landed/kernel';
import {
    JobId,
    MAX_RUN_LOG_PAGE,
    RunLogReport,
    type RunLogJob,
    type RunLogPage,
} from '@landed/contracts';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { RunLogRepository } from '../../domain/ports/run-log.repository';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { JobNotFound, TicketNotFound } from '../../domain/run.errors';
import { memberOf } from '../access/run-access';
import { ticketByNumber } from '../tickets/ticket-lookup';
import { jobOfWorker, type CallingWorker } from '../worker-jobs/worker-job-access';

// The run log of a ticket's jobs: the worker appends to its job's log; anyone who can read the
// ticket reads it page by page (and live, through the API's stream that reads these pages).

/**
 * `POST /worker-api/jobs/:jobId/run-log`: entries of the worker's own job (masked on the worker),
 * and once its context. Also after the job is over: the worker sends what is left before it
 * finishes, but a report that crossed a stop still belongs to the job. Answers the ticket whose
 * log grew, so the API can wake its readers.
 */
export class ReportRunLog {
    constructor(
        private readonly deps: {
            readonly jobs: JobRepository;
            readonly runLogs: RunLogRepository;
            readonly clock: Clock;
        },
    ) {}

    async execute(input: {
        worker: CallingWorker;
        jobId: string;
        report: RunLogReport;
    }): Promise<{ ticketId: string; added: number }> {
        const report = RunLogReport.parse(input.report);
        const job = await jobOfWorker(this.deps.jobs, input.worker, input.jobId);
        const appended = await this.deps.runLogs.append(
            {
                jobId: job.id,
                workspaceId: job.workspaceId,
                ticketId: job.ticketId,
                runId: job.runId,
            },
            report,
            this.deps.clock.now(),
        );
        return { ticketId: job.ticketId, added: appended.added };
    }
}

interface TicketInput {
    readonly userId: string;
    readonly workspaceId: string;
    readonly projectId: string;
    readonly number: string;
}

/**
 * The run log of a ticket, for anyone who can read the ticket (a member of its workspace who
 * sees the project); others get `TicketNotFound` (404) like the ticket itself.
 */
export class ReadRunLog {
    constructor(
        private readonly deps: {
            readonly tickets: TicketRepository;
            readonly projects: Projects;
            readonly people: People;
            readonly runLogs: RunLogRepository;
        },
    ) {}

    /** The ticket's id, once the user may read it; the stream checks it once, then reads pages. */
    async ticketIdOf(input: TicketInput): Promise<string> {
        await this.deps.projects.get(input.userId, input.workspaceId, input.projectId);
        await memberOf(this.deps.people, input, () => new TicketNotFound());
        return (await ticketByNumber(this.deps.tickets, input)).id;
    }

    /** The entries after the cursor (`after`, 0 for the start), oldest first. */
    async page(input: TicketInput & { after?: string; limit?: string }): Promise<RunLogPage> {
        const ticketId = await this.ticketIdOf(input);
        return this.pageOf(ticketId, cursorOf(input.after), limitOf(input.limit));
    }

    /** A page of a ticket whose reading was allowed already (the stream's next read). */
    async pageOf(ticketId: string, after: number, limit = MAX_RUN_LOG_PAGE): Promise<RunLogPage> {
        const { items, more, lastId } = await this.deps.runLogs.page(ticketId, after, limit);
        return { items, more, cursor: lastId ?? after };
    }

    /** What one of the ticket's jobs started with: inputs, secrets by name, the prompt. */
    async job(input: TicketInput & { jobId: string }): Promise<RunLogJob> {
        if (!JobId.safeParse(input.jobId).success) throw new JobNotFound();
        const ticketId = await this.ticketIdOf(input);
        const found = await this.deps.runLogs.job(ticketId, input.jobId);
        if (found === null) throw new JobNotFound();
        return found;
    }
}

/** A cursor from a query: a whole number ≥ 0, else 0. */
export function cursorOf(value: string | undefined): number {
    const number = Number(value ?? 0);
    return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

const limitOf = (value: string | undefined): number => {
    const number = Number(value ?? MAX_RUN_LOG_PAGE);
    return Number.isSafeInteger(number) && number >= 1
        ? Math.min(number, MAX_RUN_LOG_PAGE)
        : MAX_RUN_LOG_PAGE;
};
