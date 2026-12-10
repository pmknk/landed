import type { WorkerJob } from '@landed/contracts';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { advance, type EngineDeps } from '../engine/carry-out';
import type { CallingWorker } from './worker-job-access';

/** How many times a claim looks again after another claim took the job it found. */
const CLAIM_TRIES = 5;

/**
 * A worker asks for work: its oldest queued job, now running, or null when it has none. Its
 * ticket goes from waiting on the worker to running.
 */
export class ClaimJob {
    constructor(
        private readonly deps: EngineDeps & { transaction: RunTransaction; jobs: JobRepository },
    ) {}

    async execute(input: { worker: CallingWorker }): Promise<WorkerJob | null> {
        for (let tries = 0; tries < CLAIM_TRIES; tries += 1) {
            const next = await this.deps.jobs.nextQueued(input.worker.workerId);
            if (next === null) return null;
            const claimed = await this.deps.transaction.runLocked(
                `ticket:${next.ticketId}`,
                async (scope) => {
                    const job = await scope.jobs.get(next.id);
                    if (job === null || job.state !== 'queued') return null;
                    job.claim(this.deps.clock.now());
                    await scope.jobs.save(job);
                    const ticket = await scope.tickets.get(job.workspaceId, job.ticketId);
                    if (ticket !== null) {
                        await advance(
                            scope,
                            ticket,
                            { type: 'jobClaimed', runId: job.runId },
                            this.deps,
                        );
                    }
                    return job.payload;
                },
            );
            if (claimed !== null) return claimed;
        }
        return null;
    }
}
