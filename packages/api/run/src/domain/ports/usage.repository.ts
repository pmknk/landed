import type { JobLiveUsage, TicketStatus, WorkerJob } from '@landed/contracts';
import type { UsageRecord } from '../usage/usage-record';

/**
 * Stores usage records: one per job. A worker's report is written again if the job reports
 * again and replaces a `partial` record; a `partial` record is written only when the job has
 * none.
 */
export interface UsageRepository {
    save(record: UsageRecord): Promise<void>;
}

/** Narrows what the Usage page reads: a project, a worker, a person; every one when absent. */
export interface UsageFilter {
    readonly projectId?: string;
    readonly workerId?: string;
    readonly personId?: string;
}

/** A ticket as the Usage page names it. */
export interface UsageTicket {
    readonly id: string;
    readonly projectId: string;
    readonly number: number;
    readonly key: string;
    readonly title: string;
    readonly status: TicketStatus;
}

/** A job that runs `claude` now, with what Usage shows of it. */
export interface RunningUsageJob {
    readonly jobId: string;
    readonly payload: Pick<WorkerJob, 'kind' | 'node' | 'project'> & {
        readonly agentName: string | null;
        readonly agentModel: string | null;
        readonly chatModel: string | null;
        readonly writeModel: string | null;
        readonly testRun: boolean;
    };
    readonly workerId: string | null;
    readonly startedAt: Date;
    readonly liveUsage: JobLiveUsage | null;
    /** Its ticket (a child run's top ticket), for a ticket's job. */
    readonly ticket:
        | (UsageTicket & { readonly createdBy: string; readonly createdByName: string })
        | null;
    /** Who started it, for a test run or an "Ask AI" message. */
    readonly personId: string | null;
}

/** What the Usage page reads, all of one workspace. */
export interface UsageReads {
    /** The records that finished in `[from, to)`, under the filter. */
    records(
        workspaceId: string,
        filter: UsageFilter,
        from: Date,
        to: Date,
    ): Promise<readonly UsageRecord[]>;

    /** When the first record with tokens finished; null when none has them. */
    tokensSince(workspaceId: string): Promise<Date | null>;

    /**
     * The tickets that reached Done in `[from, to)`, with when, under the filter (a person is
     * the ticket's creator, a worker the one it is pinned to).
     */
    ticketsDone(
        workspaceId: string,
        filter: UsageFilter,
        from: Date,
        to: Date,
    ): Promise<readonly { readonly ticketId: string; readonly finishedAt: Date }[]>;

    /** The records of these tickets, at any time, under the filter. */
    recordsOfTickets(
        workspaceId: string,
        ticketIds: readonly string[],
        filter: UsageFilter,
    ): Promise<readonly UsageRecord[]>;

    /** These tickets of the workspace. */
    tickets(workspaceId: string, ticketIds: readonly string[]): Promise<readonly UsageTicket[]>;

    /** The people the workspace's records name, with the name kept with them (if any). */
    people(
        workspaceId: string,
    ): Promise<readonly { readonly personId: string; readonly personName: string | null }[]>;

    /** The workspace's jobs that run `claude` now, oldest first. */
    running(workspaceId: string): Promise<readonly RunningUsageJob[]>;
}
