import {
    LIVE_SKILL_DATA,
    LiveSkill,
    RepoScan,
    SkillExportResult,
    TestRunKind,
    TestRunState,
    type ExportSkillSpec,
    type ReadSkillTarget,
} from '@landed/contracts';
import { useEffect, useRef } from 'react';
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

/**
 * Reads a Repo skill's folder from its main branch, or a Global skill's from its machine, on
 * `workerId` (`readSkill`), once that worker is known; `start` reads it again.
 */
export function useLiveSkill(
    workspaceId: string,
    target: ReadSkillTarget | null,
    workerId: string | null,
) {
    const test = useTestRun(workspaceId);
    const parsed =
        test.run?.state === TestRunState.enum.finished
            ? LiveSkill.safeParse(test.run.data?.[LIVE_SKILL_DATA])
            : null;
    const skill = parsed?.success ? parsed.data : null;
    const state = stateOf(test);
    const start = () => {
        if (target === null || workerId === null) return;
        test.start({ kind: TestRunKind.enum.readSkill, workerId, projectId: null, target });
    };
    const started = useRef<string | null>(null);
    const targetKey = target === null ? null : JSON.stringify(target);
    useEffect(() => {
        if (targetKey === null || workerId === null || started.current === targetKey) return;
        started.current = targetKey;
        start();
        // Reads once per skill, as soon as a worker can.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [targetKey, workerId]);
    return {
        skill,
        state:
            state.kind === 'idle' &&
            test.run?.state === TestRunState.enum.finished &&
            skill === null
                ? ({ kind: 'failed', error: null } as const)
                : state,
        start,
    };
}
