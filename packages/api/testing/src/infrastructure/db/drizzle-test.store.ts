import {
    TestEvidence,
    TestResultStatus,
    TestRunMode,
    TestSource,
    TestStatus,
    TestVerdict,
} from '@landed/contracts';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type {
    ResultQuery,
    RevisionState,
    StoredMachineTest,
    StoredResult,
    StoredRevision,
    StoredTest,
    StoredTestVersion,
    TestStore,
} from '../../domain/ports/test-store';
import {
    machineTestScans,
    machineTests,
    testImages,
    testResults,
    testRevisions,
    testVersions,
    tests,
} from './schema';

/** What testing's Drizzle adapters write through: the database or a transaction on it. */
export type TestingDatabase = PgDatabase<NodePgQueryResultHKT>;

const Evidence = z.array(TestEvidence);

const testOf = (row: typeof tests.$inferSelect): StoredTest => ({
    id: row.id,
    workspaceId: row.workspaceId,
    spec: row.spec,
    markdown: row.markdown,
    body: row.body,
    status: TestStatus.catch('active').parse(row.status),
    ticketId: row.ticketId,
    ticketKey: row.ticketKey,
    version: row.version,
    script: row.script,
    scriptUpdatedAt: row.scriptUpdatedAt,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
});

const testRow = (test: StoredTest) => ({
    id: test.id,
    workspaceId: test.workspaceId,
    key: test.spec.key,
    spec: test.spec,
    markdown: test.markdown,
    body: test.body,
    status: test.status,
    ticketId: test.ticketId,
    ticketKey: test.ticketKey,
    version: test.version,
    script: test.script,
    scriptUpdatedAt: test.scriptUpdatedAt,
    createdBy: test.createdBy,
    createdAt: test.createdAt,
    updatedAt: test.updatedAt,
});

const revisionOf = (row: typeof testRevisions.$inferSelect): StoredRevision => ({
    ...row,
    state: row.state as RevisionState,
});

const resultOf = (row: typeof testResults.$inferSelect): StoredResult => ({
    id: row.id,
    workspaceId: row.workspaceId,
    testKey: row.testKey,
    testId: row.testId,
    title: row.title,
    source: TestSource.catch('landed').parse(row.source),
    environment: row.environment,
    status: TestResultStatus.catch('not_confirmed').parse(row.status),
    mode: TestRunMode.catch('agent').parse(row.mode),
    reason: row.reason,
    evidence: Evidence.catch([]).parse(row.evidence),
    verdict: row.verdict === null ? null : TestVerdict.catch('real_bug').parse(row.verdict),
    durationMs: row.durationMs,
    costUsd: row.costUsd,
    workerId: row.workerId,
    ticketId: row.ticketId,
    ticketKey: row.ticketKey,
    stepTitle: row.stepTitle,
    jobId: row.jobId,
    createdAt: row.createdAt,
});

/** Tests, their versions, revisions, results, screenshots and machine tests in Postgres. */
export class DrizzleTestStore implements TestStore {
    constructor(private readonly db: TestingDatabase) {}

    async listTests(workspaceId: string): Promise<StoredTest[]> {
        const rows = await this.db
            .select()
            .from(tests)
            .where(eq(tests.workspaceId, workspaceId))
            .orderBy(tests.key);
        return rows.map(testOf);
    }

    async workspacesWithDrafts(): Promise<string[]> {
        const [drafts, revisions] = await Promise.all([
            this.db
                .selectDistinct({ workspaceId: tests.workspaceId })
                .from(tests)
                .where(eq(tests.status, 'draft')),
            this.db
                .selectDistinct({ workspaceId: testRevisions.workspaceId })
                .from(testRevisions)
                .where(eq(testRevisions.state, 'pending')),
        ]);
        return [...new Set([...drafts, ...revisions].map(({ workspaceId }) => workspaceId))];
    }

    async getTest(workspaceId: string, testId: string): Promise<StoredTest | null> {
        const [row] = await this.db
            .select()
            .from(tests)
            .where(and(eq(tests.workspaceId, workspaceId), eq(tests.id, testId)));
        return row === undefined ? null : testOf(row);
    }

    async insertTest(test: StoredTest, version: StoredTestVersion): Promise<void> {
        await this.db.transaction(async (tx) => {
            await tx.insert(tests).values(testRow(test));
            await tx.insert(testVersions).values(version);
        });
    }

    async saveTest(
        test: StoredTest,
        expectedVersion: number,
        version: StoredTestVersion | null,
    ): Promise<boolean> {
        return this.db.transaction(async (tx) => {
            const { id, workspaceId, createdAt, ...rest } = testRow(test);
            void createdAt;
            const saved = await tx
                .update(tests)
                .set(rest)
                .where(
                    and(
                        eq(tests.id, id),
                        eq(tests.workspaceId, workspaceId),
                        eq(tests.version, expectedVersion),
                    ),
                )
                .returning({ id: tests.id });
            if (saved.length === 0) return false;
            if (version !== null) await tx.insert(testVersions).values(version);
            return true;
        });
    }

    async deleteTest(workspaceId: string, testId: string): Promise<void> {
        await this.db.transaction(async (tx) => {
            await tx
                .delete(tests)
                .where(and(eq(tests.workspaceId, workspaceId), eq(tests.id, testId)));
            await tx.delete(testVersions).where(eq(testVersions.testId, testId));
            await tx.delete(testRevisions).where(eq(testRevisions.testId, testId));
        });
    }

    async listVersions(testId: string): Promise<StoredTestVersion[]> {
        return this.db
            .select()
            .from(testVersions)
            .where(eq(testVersions.testId, testId))
            .orderBy(desc(testVersions.version));
    }

    async insertRevision(revision: StoredRevision): Promise<void> {
        await this.db.insert(testRevisions).values(revision);
    }

    async pendingRevisions(
        workspaceId: string,
        by: { testId?: string; ticketId?: string } = {},
    ): Promise<StoredRevision[]> {
        const rows = await this.db
            .select()
            .from(testRevisions)
            .where(
                and(
                    eq(testRevisions.workspaceId, workspaceId),
                    eq(testRevisions.state, 'pending'),
                    by.testId === undefined ? undefined : eq(testRevisions.testId, by.testId),
                    by.ticketId === undefined ? undefined : eq(testRevisions.ticketId, by.ticketId),
                ),
            )
            .orderBy(desc(testRevisions.createdAt));
        return rows.map(revisionOf);
    }

    async getRevision(workspaceId: string, revisionId: string): Promise<StoredRevision | null> {
        const [row] = await this.db
            .select()
            .from(testRevisions)
            .where(
                and(eq(testRevisions.workspaceId, workspaceId), eq(testRevisions.id, revisionId)),
            );
        return row === undefined ? null : revisionOf(row);
    }

    async setRevisionState(revisionId: string, state: RevisionState): Promise<void> {
        await this.db.update(testRevisions).set({ state }).where(eq(testRevisions.id, revisionId));
    }

    async insertResults(results: readonly StoredResult[]): Promise<void> {
        if (results.length === 0) return;
        await this.db
            .insert(testResults)
            .values(results.map((result) => ({ ...result, evidence: [...result.evidence] })));
    }

    async listResults(workspaceId: string, query: ResultQuery): Promise<StoredResult[]> {
        if (query.testKeys !== undefined && query.testKeys.length === 0) return [];
        const rows = await this.db
            .select()
            .from(testResults)
            .where(
                and(
                    eq(testResults.workspaceId, workspaceId),
                    query.ticketId === undefined
                        ? undefined
                        : eq(testResults.ticketId, query.ticketId),
                    query.testKeys === undefined
                        ? undefined
                        : inArray(
                              sql`lower(${testResults.testKey})`,
                              query.testKeys.map((key) => key.toLowerCase()),
                          ),
                ),
            )
            .orderBy(desc(testResults.createdAt))
            .limit(query.limit);
        return rows.map(resultOf);
    }

    async insertImage(input: {
        id: string;
        workspaceId: string;
        mime: string;
        data: Uint8Array;
        createdAt: Date;
    }): Promise<void> {
        await this.db.insert(testImages).values(input);
    }

    async getImage(
        workspaceId: string,
        imageId: string,
    ): Promise<{ mime: string; data: Uint8Array } | null> {
        const [row] = await this.db
            .select({ mime: testImages.mime, data: testImages.data })
            .from(testImages)
            .where(and(eq(testImages.workspaceId, workspaceId), eq(testImages.id, imageId)));
        return row ?? null;
    }

    async replaceMachineTests(
        workspaceId: string,
        workerId: string,
        list: readonly StoredMachineTest[],
        scannedAt: Date,
    ): Promise<void> {
        await this.db.transaction(async (tx) => {
            await tx
                .delete(machineTests)
                .where(
                    and(
                        eq(machineTests.workspaceId, workspaceId),
                        eq(machineTests.workerId, workerId),
                    ),
                );
            if (list.length > 0) {
                await tx
                    .insert(machineTests)
                    .values(list.map((test) => ({ ...test, key: test.spec.key })));
            }
            await tx
                .insert(machineTestScans)
                .values({ workspaceId, workerId, scannedAt })
                .onConflictDoUpdate({
                    target: [machineTestScans.workspaceId, machineTestScans.workerId],
                    set: { scannedAt },
                });
        });
    }

    async listMachineTests(workspaceId: string): Promise<StoredMachineTest[]> {
        const rows = await this.db
            .select()
            .from(machineTests)
            .where(eq(machineTests.workspaceId, workspaceId))
            .orderBy(machineTests.path);
        return rows.map(({ key, ...row }) => {
            void key;
            return row;
        });
    }

    async machineScans(workspaceId: string): Promise<{ workerId: string; scannedAt: Date }[]> {
        return this.db
            .select({ workerId: machineTestScans.workerId, scannedAt: machineTestScans.scannedAt })
            .from(machineTestScans)
            .where(eq(machineTestScans.workspaceId, workspaceId));
    }
}
