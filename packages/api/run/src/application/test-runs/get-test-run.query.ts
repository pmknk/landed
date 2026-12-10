import { TestRunId, type TestRun as TestRunView } from '@landed/contracts';
import type { People } from '../../domain/ports/people';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { TestRunNotFound } from '../../domain/run.errors';
import { memberOf } from '../access/run-access';
import { testRunViewOf } from './test-run-view';

/** One test run of the workspace, with its job's log, for any member. */
export class GetTestRun {
    constructor(private readonly deps: { transaction: RunTransaction; people: People }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        testRunId: string;
    }): Promise<TestRunView> {
        await memberOf(this.deps.people, input, () => new TestRunNotFound());
        if (!TestRunId.safeParse(input.testRunId).success) throw new TestRunNotFound();
        return this.deps.transaction.runLocked(`test:${input.testRunId}`, async (scope) => {
            const testRun = await scope.testRuns.get(input.testRunId);
            if (testRun === null || testRun.workspaceId !== input.workspaceId) {
                throw new TestRunNotFound();
            }
            return testRunViewOf(testRun, await scope.jobs.get(testRun.jobId));
        });
    }
}
