import { FolderPick, McpToolInfo, SkillPick, type OutputData } from '@landed/contracts';
import { z } from 'zod';
import type { Job } from '../../domain/job/job.aggregate';
import type { RunScope } from '../../domain/ports/run-transaction';
import type { TestRun } from '../../domain/test-run/test-run.aggregate';

/**
 * Runs `work` on the test run a job belongs to, and saves it; does nothing for a ticket's job.
 * Runs inside the caller's transaction.
 */
export async function onTestRunOf(
    scope: RunScope,
    job: Job,
    work: (testRun: TestRun) => void,
): Promise<boolean> {
    const testRunId = job.payload.testRun?.id;
    if (testRunId === undefined) return false;
    const testRun = await scope.testRuns.get(testRunId);
    if (testRun === null) return true;
    work(testRun);
    await scope.testRuns.save(testRun);
    return true;
}

const Picks = z.array(SkillPick);
const Tools = z.array(McpToolInfo);

/**
 * What a test job finished with: a skill's pick test reports its picks, a tool list its tools
 * and a folder dialog its `folderPick`, in the finish's data; any other job its output's
 * fields.
 */
export function finishedWith(output: string, data: OutputData) {
    const picks = Picks.safeParse(data['picks']);
    const tools = Tools.safeParse(data['tools']);
    const folderPick = FolderPick.safeParse(data['folderPick']);
    return {
        output,
        data,
        picks: picks.success ? picks.data : null,
        tools: tools.success ? tools.data : null,
        folderPick: folderPick.success ? folderPick.data : null,
    };
}
