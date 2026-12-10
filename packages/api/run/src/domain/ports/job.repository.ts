import type { Job } from '../job/job.aggregate';

/** Stores the workers' jobs. */
export interface JobRepository {
    add(job: Job): Promise<void>;

    /** Writes everything that changes on a job: its state, log, question, answer and times. */
    save(job: Job): Promise<void>;

    /** The job with this id; null when there is none. */
    get(jobId: string): Promise<Job | null>;

    /**
     * The worker's oldest queued job, locked for this transaction and skipped by others that
     * look at once; null when it has none. With `ticketId`, only that ticket's (a child run's).
     */
    nextQueued(workerId: string, ticketId?: string): Promise<Job | null>;

    /** The ticket's jobs, oldest first. */
    listByTicket(ticketId: string): Promise<Job[]>;

    /** The running jobs whose last heartbeat is before `before`. */
    listStale(before: Date): Promise<Job[]>;
}
