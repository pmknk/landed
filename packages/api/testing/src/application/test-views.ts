import type {
    TestCase,
    TestResult,
    TestResultBrief,
    TestRevision,
    TestVersion,
} from '@landed/contracts';
import type {
    StoredMachineTest,
    StoredResult,
    StoredRevision,
    StoredTest,
    StoredTestVersion,
} from '../domain/ports/test-store';

/** Workers by id: their names. */
export type WorkerNames = ReadonlyMap<string, string>;

export function resultViewOf(result: StoredResult, workers: WorkerNames): TestResult {
    return {
        id: result.id,
        testKey: result.testKey,
        testId: result.testId,
        title: result.title,
        source: result.source,
        environment: result.environment,
        status: result.status,
        mode: result.mode,
        reason: result.reason,
        evidence: [...result.evidence],
        verdict: result.verdict,
        durationMs: result.durationMs,
        costUsd: result.costUsd,
        workerId: result.workerId,
        workerName: result.workerId === null ? null : (workers.get(result.workerId) ?? null),
        ticketId: result.ticketId,
        ticketKey: result.ticketKey,
        stepTitle: result.stepTitle,
        jobId: result.jobId,
        createdAt: result.createdAt.toISOString(),
    };
}

const briefOf = (result: StoredResult): TestResultBrief => ({
    id: result.id,
    environment: result.environment,
    status: result.status,
    mode: result.mode,
    verdict: result.verdict,
    ticketKey: result.ticketKey,
    createdAt: result.createdAt.toISOString(),
});

/** A test's results, newest first, by its key (results of machine and Landed tests alike). */
export function resultsByKey(results: readonly StoredResult[]): Map<string, StoredResult[]> {
    const byKey = new Map<string, StoredResult[]>();
    const sorted = [...results].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    for (const result of sorted) {
        const list = byKey.get(result.testKey.toLowerCase()) ?? [];
        list.push(result);
        byKey.set(result.testKey.toLowerCase(), list);
    }
    return byKey;
}

/** The latest result per environment, and the latest ten. */
function resultSummary(results: readonly StoredResult[] = []) {
    const lastByEnv = new Map<string, StoredResult>();
    for (const result of results) {
        if (!lastByEnv.has(result.environment)) lastByEnv.set(result.environment, result);
    }
    return {
        lastResults: [...lastByEnv.values()].map(briefOf),
        recent: results.slice(0, 10).map(briefOf),
    };
}

export function revisionViewOf(revision: StoredRevision): TestRevision {
    return {
        id: revision.id,
        testId: revision.testId,
        ticketId: revision.ticketId,
        ticketKey: revision.ticketKey,
        markdown: revision.markdown,
        baseMarkdown: revision.baseMarkdown,
        baseVersion: revision.baseVersion,
        authorName: revision.authorName,
        createdAt: revision.createdAt.toISOString(),
    };
}

export function landedTestViewOf(
    test: StoredTest,
    results: readonly StoredResult[] | undefined,
    revisions: readonly StoredRevision[] = [],
): TestCase {
    return {
        id: test.id,
        key: test.spec.key,
        title: test.spec.title,
        area: test.spec.area,
        tags: [...test.spec.tags],
        linked: [...test.spec.linked],
        projects: [...test.spec.projects],
        needs: [...test.spec.needs],
        setup: [...test.spec.setup],
        code: [...test.spec.code],
        source: 'landed',
        workerId: null,
        workerName: null,
        path: null,
        markdown: test.markdown,
        body: test.body,
        status: test.status,
        ticketId: test.ticketId,
        ticketKey: test.ticketKey,
        version: test.version,
        script: test.script,
        scriptUpdatedAt: test.scriptUpdatedAt?.toISOString() ?? null,
        revisions: revisions.map(revisionViewOf),
        ...resultSummary(results),
        createdAt: test.createdAt.toISOString(),
        updatedAt: test.updatedAt.toISOString(),
    };
}

export function machineTestViewOf(
    test: StoredMachineTest,
    workers: WorkerNames,
    results: readonly StoredResult[] | undefined,
): TestCase {
    return {
        id: test.id,
        key: test.spec.key,
        title: test.spec.title,
        area: test.spec.area,
        tags: [...test.spec.tags],
        linked: [...test.spec.linked],
        projects: [...test.spec.projects],
        needs: [...test.spec.needs],
        setup: [...test.spec.setup],
        code: [...test.spec.code],
        source: 'machine',
        workerId: test.workerId,
        workerName: workers.get(test.workerId) ?? null,
        path: test.path,
        markdown: test.markdown,
        body: test.body,
        status: 'active',
        ticketId: null,
        ticketKey: null,
        version: 1,
        script: test.script,
        scriptUpdatedAt: test.script === null ? null : test.scannedAt.toISOString(),
        revisions: [],
        ...resultSummary(results),
        createdAt: test.scannedAt.toISOString(),
        updatedAt: test.scannedAt.toISOString(),
    };
}

export function versionViewOf(version: StoredTestVersion): TestVersion {
    return {
        version: version.version,
        markdown: version.markdown,
        byName: version.byName,
        note: version.note,
        createdAt: version.createdAt.toISOString(),
    };
}
