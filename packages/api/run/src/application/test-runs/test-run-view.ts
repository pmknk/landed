import type { TestRun as TestRunView } from '@landed/contracts';
import type { Job } from '../../domain/job/job.aggregate';
import type { TestRun } from '../../domain/test-run/test-run.aggregate';

/** How many lines of its job's log a test run shows. */
const LOG_TAIL_LINES = 200;

/** The test run as the web app polls it, with its job's status line and log. */
export function testRunViewOf(testRun: TestRun, job: Job | null): TestRunView {
    const result = testRun.result;
    const started = testRun.startedAt;
    const finished = testRun.finishedAt;
    return {
        id: testRun.id,
        kind: testRun.kind,
        state: testRun.state,
        workerId: testRun.workerId,
        projectId: testRun.projectId,
        createdAt: testRun.createdAt.toISOString(),
        startedAt: started?.toISOString() ?? null,
        finishedAt: finished?.toISOString() ?? null,
        durationMs:
            started !== null && finished !== null
                ? Math.max(0, finished.getTime() - started.getTime())
                : null,
        statusLine: job?.statusLine ?? null,
        logTail: job?.logTail(LOG_TAIL_LINES) ?? [],
        output: result?.output ?? null,
        data: result?.data ?? null,
        error: result?.error ?? null,
        costUsd: result?.costUsd ?? null,
        turns: result?.turns ?? null,
        events: [...testRun.events],
        picks: result?.picks === null || result === null ? null : [...result.picks],
        tools: result?.tools === null || result === null ? null : [...result.tools],
        folderPick: result?.folderPick ?? null,
    };
}
