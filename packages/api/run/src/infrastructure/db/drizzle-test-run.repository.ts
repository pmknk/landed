import {
    CreateTestRunInput,
    FolderPick,
    McpToolInfo,
    OutputData,
    RunEvent,
    SkillPick,
    TestRunKind,
    TestRunState,
} from '@landed/contracts';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { TestRunRepository } from '../../domain/ports/test-run.repository';
import { TestRun } from '../../domain/test-run/test-run.aggregate';
import type { RunDatabase } from './database';
import { testRuns } from './schema';

type TestRunRow = typeof testRuns.$inferSelect;

/** The `result` column: what happened inside the run, and what it ended with. */
const StoredResult = z.object({
    events: z.array(RunEvent),
    result: z
        .object({
            output: z.string().nullable(),
            data: OutputData.nullable(),
            error: z.string().nullable(),
            costUsd: z.number().nullable(),
            turns: z.number().int().nullable(),
            picks: z.array(SkillPick).nullable(),
            tools: z.array(McpToolInfo).nullable(),
            folderPick: FolderPick.nullable().default(null),
        })
        .nullable(),
});

function toDomain(row: TestRunRow): TestRun {
    const stored =
        row.result === null ? { events: [], result: null } : StoredResult.parse(row.result);
    return TestRun.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        createdBy: row.createdBy,
        kind: TestRunKind.parse(row.kind),
        workerId: row.workerId,
        projectId: row.projectId,
        jobId: row.jobId,
        request: CreateTestRunInput.parse(row.request),
        state: TestRunState.parse(row.state),
        events: stored.events,
        result: stored.result,
        createdAt: row.createdAt,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
    });
}

const resultOf = (testRun: TestRun) => ({ events: testRun.events, result: testRun.result });

/** Stores test runs in Postgres, one statement per call. */
export class DrizzleTestRunRepository implements TestRunRepository {
    constructor(private readonly db: RunDatabase) {}

    async add(testRun: TestRun): Promise<void> {
        await this.db.insert(testRuns).values({
            id: testRun.id,
            workspaceId: testRun.workspaceId,
            createdBy: testRun.createdBy,
            kind: testRun.kind,
            workerId: testRun.workerId,
            projectId: testRun.projectId,
            jobId: testRun.jobId,
            request: testRun.request,
            state: testRun.state,
            result: resultOf(testRun),
            createdAt: testRun.createdAt,
            startedAt: testRun.startedAt,
            finishedAt: testRun.finishedAt,
        });
    }

    async save(testRun: TestRun): Promise<void> {
        await this.db
            .update(testRuns)
            .set({
                state: testRun.state,
                result: resultOf(testRun),
                startedAt: testRun.startedAt,
                finishedAt: testRun.finishedAt,
            })
            .where(eq(testRuns.id, testRun.id));
    }

    async get(testRunId: string): Promise<TestRun | null> {
        const [row] = await this.db
            .select()
            .from(testRuns)
            .where(eq(testRuns.id, testRunId))
            .limit(1);
        return row === undefined ? null : toDomain(row);
    }
}
