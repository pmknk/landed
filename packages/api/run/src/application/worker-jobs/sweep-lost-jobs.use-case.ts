import { JOB_LOST_AFTER_SECONDS, JobState } from '@landed/contracts';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { onChatOf } from '../chat/chat-jobs';
import { advance, type EngineDeps } from '../engine/carry-out';
import { onTestRunOf } from '../test-runs/test-run-jobs';
import { recordPartialUsage } from '../usage/record-usage';

/**
 * Marks running jobs lost once `JOB_LOST_AFTER_SECONDS` pass without a heartbeat or a report:
 * their tickets are stuck, with an Inbox item, until a person decides. A job waiting for an
 * answer is never lost. Returns how many were lost.
 */
export class SweepLostJobs {
    constructor(
        private readonly deps: EngineDeps & { transaction: RunTransaction; jobs: JobRepository },
    ) {}

    async execute(): Promise<number> {
        const cutoff = new Date(this.deps.clock.now().getTime() - JOB_LOST_AFTER_SECONDS * 1000);
        let lost = 0;
        for (const stale of await this.deps.jobs.listStale(cutoff)) {
            const marked = await this.deps.transaction.runLocked(
                `ticket:${stale.ticketId}`,
                async (scope) => {
                    const job = await scope.jobs.get(stale.id);
                    const beat = job?.heartbeatAt ?? null;
                    if (job === null || job.state !== JobState.enum.running) return false;
                    if (beat !== null && beat >= cutoff) return false;
                    const now = this.deps.clock.now();
                    job.lose(now);
                    await scope.jobs.save(job);
                    await recordPartialUsage(scope, job, now);
                    await onTestRunOf(scope, job, (testRun) => testRun.lose(now));
                    await onChatOf(scope, job, (message) => message.lose(now));
                    const ticket = await scope.tickets.get(job.workspaceId, job.ticketId);
                    if (ticket !== null) {
                        await advance(
                            scope,
                            ticket,
                            { type: 'jobLost', runId: job.runId },
                            this.deps,
                        );
                    }
                    return true;
                },
            );
            if (marked) lost += 1;
        }
        return lost;
    }
}
