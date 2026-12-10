import { JobId, JobState, type WorkerJobState } from '@landed/contracts';
import type { Job } from '../../domain/job/job.aggregate';
import type { JobRepository } from '../../domain/ports/job.repository';
import { JobNotFound } from '../../domain/run.errors';

/** The worker a job route was called by, as its token authenticated it. */
export interface CallingWorker {
    readonly workerId: string;
    readonly workspaceId: string;
}

/** The worker's job with this id; throws `JobNotFound` for any other. */
export async function jobOfWorker(
    jobs: JobRepository,
    worker: CallingWorker,
    jobId: string,
): Promise<Job> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!JobId.safeParse(jobId).success) throw new JobNotFound();
    const job = await jobs.get(jobId);
    if (
        job === null ||
        job.workerId !== worker.workerId ||
        job.workspaceId !== worker.workspaceId
    ) {
        throw new JobNotFound();
    }
    return job;
}

/** What the worker learns about its job. */
export function jobStateOf(job: Job): WorkerJobState {
    return {
        id: job.id,
        state: job.state,
        cancelled: job.state === JobState.enum.cancelled,
        answer: job.answer,
    };
}
