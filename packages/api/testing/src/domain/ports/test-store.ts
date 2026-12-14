import type {
    TestEvidence,
    TestResultStatus,
    TestRunMode,
    TestSource,
    TestSpec,
    TestStatus,
    TestVerdict,
} from '@landed/contracts';

/** A Landed test as stored. */
export interface StoredTest {
    readonly id: string;
    readonly workspaceId: string;
    readonly spec: TestSpec;
    readonly markdown: string;
    readonly body: string;
    readonly status: TestStatus;
    /** A draft's ticket (kept after it is accepted, for its history). */
    readonly ticketId: string | null;
    readonly ticketKey: string | null;
    readonly version: number;
    readonly script: string | null;
    readonly scriptUpdatedAt: Date | null;
    readonly createdBy: string | null;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/** One saved version of a Landed test. */
export interface StoredTestVersion {
    readonly testId: string;
    readonly version: number;
    readonly markdown: string;
    readonly byName: string | null;
    readonly note: string;
    readonly createdAt: Date;
}

export type RevisionState = 'pending' | 'accepted' | 'rejected';

/** A change of a test an agent proposed during a ticket. */
export interface StoredRevision {
    readonly id: string;
    readonly workspaceId: string;
    readonly testId: string;
    readonly ticketId: string;
    readonly ticketKey: string;
    readonly markdown: string;
    readonly baseMarkdown: string;
    readonly baseVersion: number;
    readonly authorName: string | null;
    readonly state: RevisionState;
    readonly createdAt: Date;
}

/** One test's result on one environment. */
export interface StoredResult {
    readonly id: string;
    readonly workspaceId: string;
    readonly testKey: string;
    readonly testId: string | null;
    readonly title: string;
    readonly source: TestSource;
    readonly environment: string;
    readonly status: TestResultStatus;
    readonly mode: TestRunMode;
    readonly reason: string;
    readonly evidence: readonly TestEvidence[];
    readonly verdict: TestVerdict | null;
    readonly durationMs: number | null;
    readonly costUsd: number | null;
    readonly workerId: string | null;
    readonly ticketId: string | null;
    readonly ticketKey: string | null;
    readonly stepTitle: string | null;
    readonly jobId: string | null;
    readonly createdAt: Date;
}

/** A test on a worker's machine, as its last report had it. */
export interface StoredMachineTest {
    readonly id: string;
    readonly workspaceId: string;
    readonly workerId: string;
    readonly path: string;
    readonly spec: TestSpec;
    readonly markdown: string;
    readonly body: string;
    readonly script: string | null;
    readonly scannedAt: Date;
}

/** Which results to read. */
export interface ResultQuery {
    readonly ticketId?: string;
    readonly testKeys?: readonly string[];
    readonly limit: number;
}

/** Landed tests, their versions and revisions, results, screenshots and machine tests. */
export interface TestStore {
    listTests(workspaceId: string): Promise<StoredTest[]>;
    /** The workspaces with drafts or pending revisions: where finished tickets may promote some. */
    workspacesWithDrafts(): Promise<string[]>;
    getTest(workspaceId: string, testId: string): Promise<StoredTest | null>;
    insertTest(test: StoredTest, version: StoredTestVersion): Promise<void>;
    /** Saves the test when its stored version is `expectedVersion`; false when it is not. */
    saveTest(
        test: StoredTest,
        expectedVersion: number,
        version: StoredTestVersion | null,
    ): Promise<boolean>;
    deleteTest(workspaceId: string, testId: string): Promise<void>;
    listVersions(testId: string): Promise<StoredTestVersion[]>;

    insertRevision(revision: StoredRevision): Promise<void>;
    /** Pending revisions of the workspace, by test or by ticket. */
    pendingRevisions(
        workspaceId: string,
        by?: { testId?: string; ticketId?: string },
    ): Promise<StoredRevision[]>;
    getRevision(workspaceId: string, revisionId: string): Promise<StoredRevision | null>;
    setRevisionState(revisionId: string, state: RevisionState): Promise<void>;

    insertResults(results: readonly StoredResult[]): Promise<void>;
    listResults(workspaceId: string, query: ResultQuery): Promise<StoredResult[]>;
    insertImage(input: {
        id: string;
        workspaceId: string;
        mime: string;
        data: Uint8Array;
        createdAt: Date;
    }): Promise<void>;
    getImage(
        workspaceId: string,
        imageId: string,
    ): Promise<{ mime: string; data: Uint8Array } | null>;

    replaceMachineTests(
        workspaceId: string,
        workerId: string,
        tests: readonly StoredMachineTest[],
        scannedAt: Date,
    ): Promise<void>;
    listMachineTests(workspaceId: string): Promise<StoredMachineTest[]>;
    machineScans(workspaceId: string): Promise<{ workerId: string; scannedAt: Date }[]>;
}
