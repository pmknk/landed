import type { Clock } from '@landed/kernel';
import { TestRunId, type TestRun as TestRunView } from '@landed/contracts';
import type { People } from '../../domain/ports/people';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { TestRunNotFound } from '../../domain/run.errors';
import { memberOf } from '../access/run-access';
import { testRunViewOf } from './test-run-view';
import { recordPartialUsage } from '../usage/record-usage';

/**
 * Any member stops a test run of the workspace that is not over, e.g. "Cancel" while the
 * worker's folder dialog waits: its job is cancelled, and the worker stops it at its next look
 * at the job. A test run that is over is answered as it is.
 */
export class CancelTestRun {
    constructor(
        private readonly deps: { transaction: RunTransaction; people: People; clock: Clock },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        testRunId: string;
    }): Promise<TestRunView> {
        await memberOf(this.deps.people, input, () => new TestRunNotFound());
        if (!TestRunId.safeParse(input.testRunId).success) throw new TestRunNotFound();
        // Under the lock its job's reports take, so a report and a cancel never interleave.
        return this.deps.transaction.runLocked(`ticket:${input.testRunId}`, async (scope) => {
            const testRun = await scope.testRuns.get(input.testRunId);
            if (testRun === null || testRun.workspaceId !== input.workspaceId) {
                throw new TestRunNotFound();
            }
            const job = await scope.jobs.get(testRun.jobId);
            if (!testRun.over) {
                const now = this.deps.clock.now();
                testRun.cancel(now);
                await scope.testRuns.save(testRun);
                if (job !== null && !job.over) {
                    job.cancel(now);
                    await scope.jobs.save(job);
                    await recordPartialUsage(scope, job, now);
                }
            }
            return testRunViewOf(testRun, job);
        });
    }
}
