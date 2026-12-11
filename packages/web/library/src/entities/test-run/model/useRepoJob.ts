import {
    RepoScan,
    SkillExportResult,
    TestRunKind,
    TestRunState,
    type ExportSkillSpec,
} from '@landed/contracts';
import { useTestRun } from './useTestRun';

/** Where a repository job runs: a workspace repository and a worker with a folder of it. */
export interface RepoPlace {
    readonly repositoryId: string | null;
    readonly workerId: string | null;
}

/** How a repository job ended, as a dialog says it. */
export type RepoJobState =
    | { readonly kind: 'idle' }
    | { readonly kind: 'running'; readonly statusLine: string | null }
    | { readonly kind: 'failed'; readonly error: string | null }
    | { readonly kind: 'startFailed'; readonly reason: 'offline' | 'notOnWorker' | 'failed' };

function stateOf(test: ReturnType<typeof useTestRun>): RepoJobState {
    if (test.failure !== null) return { kind: 'startFailed', reason: test.failure };
    if (test.running) return { kind: 'running', statusLine: test.run?.statusLine ?? null };
    const run = test.run;
    if (run === undefined) return { kind: 'idle' };
    if (run.state !== TestRunState.enum.finished) return { kind: 'failed', error: run.error };
    return { kind: 'idle' };
}

/** Reads a repository's skills and agents from its main branch on a worker (`scanRepo`). */
export function useRepoScan(workspaceId: string) {
    const test = useTestRun(workspaceId);
    const parsed =
        test.run?.state === TestRunState.enum.finished
            ? RepoScan.safeParse(test.run.data?.['scan'])
            : null;
    const scan = parsed?.success ? parsed.data : null;
    const state = stateOf(test);
    return {
        scan,
        state:
            state.kind === 'idle' && test.run?.state === TestRunState.enum.finished && scan === null
                ? ({ kind: 'failed', error: null } as const)
                : state,
        start: (place: { repositoryId: string; workerId: string }) =>
            test.start({
                kind: TestRunKind.enum.scanRepo,
                workerId: place.workerId,
                projectId: null,
                repositoryId: place.repositoryId,
            }),
    };
}

/** Saves a skill to a repository on a worker (`exportSkill`), or only reads its path first. */
export function useSkillExport(workspaceId: string) {
    const test = useTestRun(workspaceId);
    const parsed =
        test.run?.state === TestRunState.enum.finished
            ? SkillExportResult.safeParse(test.run.data?.['export'])
            : null;
    const result = parsed?.success ? parsed.data : null;
    const state = stateOf(test);
    return {
        result,
        state:
            state.kind === 'idle' &&
            test.run?.state === TestRunState.enum.finished &&
            result === null
                ? ({ kind: 'failed', error: null } as const)
                : state,
        start: (place: { repositoryId: string; workerId: string }, spec: ExportSkillSpec) =>
            test.start({
                kind: TestRunKind.enum.exportSkill,
                workerId: place.workerId,
                projectId: null,
                repositoryId: place.repositoryId,
                export: spec,
            }),
    };
}
