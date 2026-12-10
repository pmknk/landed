import { z } from 'zod';
import { ProjectId } from '../project/project.schema';
import { WorkerId } from '../worker/worker.schema';
import { TestRunState } from './test-run.schema';

// The view of one "Help me write" (see write-spec.schema.ts): a `write` test run, as the web app
// polls it until it is over.

/** One help, as the web app polls it until it is over. */
export const WriteHelp = z.object({
    id: z.uuid(),
    state: TestRunState,
    workerId: WorkerId,
    projectId: ProjectId.nullable(),
    statusLine: z.string().nullable(),
    /** Once it finished: the suggested text and Claude's note. */
    text: z.string().nullable(),
    note: z.string().nullable(),
    error: z.string().nullable(),
    costUsd: z.number().min(0).nullable(),
    durationMs: z.number().int().min(0).nullable(),
});
export type WriteHelp = z.infer<typeof WriteHelp>;
