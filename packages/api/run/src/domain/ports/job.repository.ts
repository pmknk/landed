import type { Job } from '../job/job.aggregate';

/** A worker asking for work, with what it has. */
export interface ClaimingWorker {
    readonly workerId: string;
    readonly workspaceId: string;
    /** The keys of the repositories it has a folder of. */
    readonly repoKeys: readonly string[];
    readonly secretNames: readonly string[];
    readonly githubCli: boolean;
}

/** Stores the workers' jobs. */
export interface JobRepository {
    add(job: Job): Promise<void>;

    /** Writes everything that changes on a job: its state, log, question, answer and times. */
    save(job: Job): Promise<void>;

    /** The job with this id; null when there is none. */
    get(jobId: string): Promise<Job | null>;

    /**
     * The queued jobs a worker may claim, oldest first, at most `limit`: those for it, and those
     * for no worker whose needs it has (a folder of each repository, each secret, and for
     * GitHub `gh` or the secret). With `ticketId`, only that ticket's (a child run's); with
     * `kinds`, only jobs of those kinds (a worker's light lane).
     */
    listClaimable(
        worker: ClaimingWorker,
        limit: number,
        ticketId?: string,
        kinds?: readonly string[],
    ): Promise<Job[]>;

    /** The workspace's queued jobs, oldest first. */
    listQueued(workspaceId: string): Promise<Job[]>;

    /** The ticket's jobs, oldest first. */
    listByTicket(ticketId: string): Promise<Job[]>;

    /** The running jobs whose last heartbeat is before `before`. */
    listStale(before: Date): Promise<Job[]>;
}
