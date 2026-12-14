import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { isTestRunOver, type Repository } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { useEffect, useState } from 'react';
import {
    LIBRARY_INDEX_ROOT,
    skillIndexQueries,
    useRefreshSkillIndex,
} from '../../../entities/skill';
import { testRunQueries } from '../../../entities/test-run';
import type { LibraryGroup, LibraryRow, PlaceProgress } from './library-group';

/** One place's scans started by "Read again". */
type Scans = Readonly<Record<string, readonly string[]>>;

/** A place as a group key: `repo:<id>`, `global:<id>`. */
const placeKey = (location: 'repo' | 'global', id: string): string => `${location}:${id}`;

/** What a place's group needs besides its rows. */
export interface PlaceTexts {
    /** The muted line of a repository without such items: "No .claude/agents on develop". */
    readonly emptyRepo: (repository: Repository) => string;
    /** The same for a machine. */
    readonly emptyMachine: (workerName: string) => string;
    /** After a machine's name: `~/.claude`. */
    readonly machineDetail: string;
}

/** A row with where it comes from and when that was read. */
export interface PlacedRow {
    readonly location: 'repo' | 'global';
    readonly placeId: string;
    readonly scannedAt: string | null;
    readonly row: LibraryRow;
}

/**
 * The workspace's repositories and the workers whose machines are read, as the groups of a
 * library page, and "Read again" for one of them: a scan on a worker, after which the indexes
 * are read again. Undefined groups while the repositories or workers load.
 */
export function useLibraryPlaces(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 15_000 });
    const refresh = useRefreshSkillIndex(workspaceId);
    const [scans, setScans] = useState<Scans>({});
    const [asked, setAsked] = useState<readonly string[]>([]);
    const ids = Object.values(scans).flat();
    // Read every second while not over (testRunQueries.detail), so a scan's end shows at once.
    const runs = useQueries({
        queries: ids.map((id) => testRunQueries.detail(api, workspaceId, id)),
    });
    const over = (id: string): boolean => {
        const run = runs[ids.indexOf(id)]?.data;
        return run !== undefined && isTestRunOver(run.state);
    };
    const done = Object.entries(scans)
        .filter(([, list]) => list.every(over))
        .map(([key]) => key);
    const doneKey = done.join(',');

    useEffect(() => {
        if (doneKey === '') return;
        void queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT });
        void queryClient.invalidateQueries({
            queryKey: skillIndexQueries.index(api, workspaceId).queryKey,
        });
        const finished = doneKey.split(',');
        setScans((current) =>
            Object.fromEntries(Object.entries(current).filter(([key]) => !finished.includes(key))),
        );
    }, [doneKey, queryClient, api, workspaceId]);

    function readAgain(location: 'repo' | 'global', id: string): void {
        const key = placeKey(location, id);
        setAsked((current) => [...current, key]);
        refresh.mutate(location === 'repo' ? { repositoryId: id } : { workerId: id }, {
            onSuccess: (started) =>
                setScans((current) => ({ ...current, [key]: started.testRunIds })),
            onSettled: () => setAsked((current) => current.filter((one) => one !== key)),
        });
    }
    const busy = (location: 'repo' | 'global', id: string): boolean => {
        const key = placeKey(location, id);
        return asked.includes(key) || scans[key] !== undefined;
    };
    /**
     * Where a group's read is: asked, queued on a worker (its name), or being read; null when
     * it is not being read.
     */
    const progress = (location: 'repo' | 'global', id: string): PlaceProgress | null => {
        const key = placeKey(location, id);
        if (asked.includes(key)) return { kind: 'asking' };
        const list = scans[key];
        if (list === undefined) return null;
        const states = list.map((one) => runs[ids.indexOf(one)]?.data);
        if (states.some((run) => run?.state === 'running')) return { kind: 'reading' };
        const queued = states.find((run) => run?.state === 'queued');
        if (queued !== undefined) {
            const name = workers.data?.workers.find(
                ({ id: workerId }) => workerId === queued.workerId,
            )?.name;
            return { kind: 'queued', worker: name ?? null };
        }
        return { kind: 'reading' };
    };

    /** Rows sorted into a group per repository and per machine, empty ones kept. */
    function groupsOf(
        placed: readonly PlacedRow[] | undefined,
        texts: PlaceTexts,
    ): {
        readonly repositories: LibraryGroup[] | undefined;
        readonly machines: LibraryGroup[] | undefined;
    } {
        if (placed === undefined || repositories.data === undefined || workers.data === undefined) {
            return { repositories: undefined, machines: undefined };
        }
        const latest = (rows: readonly PlacedRow[]): string | null =>
            rows.reduce<string | null>(
                (last, { scannedAt }) =>
                    scannedAt !== null && (last === null || scannedAt > last) ? scannedAt : last,
                null,
            );
        const repoGroups = repositories.data.repositories.map((repository): LibraryGroup => {
            const rows = placed.filter(
                (one) => one.location === 'repo' && one.placeId === repository.id,
            );
            return {
                key: placeKey('repo', repository.id),
                location: 'repo',
                name: repository.key,
                detail: repository.mainBranch,
                rows: rows.map(({ row }) => row),
                empty: texts.emptyRepo(repository),
                readAt: latest(rows),
                refresh: {
                    onRefresh: () => readAgain('repo', repository.id),
                    busy: busy('repo', repository.id),
                    progress: progress('repo', repository.id),
                },
            };
        });
        const machineGroups = workers.data.workers.flatMap((worker): LibraryGroup[] => {
            const rows = placed.filter(
                (one) => one.location === 'global' && one.placeId === worker.id,
            );
            if (!worker.showGlobalSkills && rows.length === 0) return [];
            return [
                {
                    key: placeKey('global', worker.id),
                    location: 'global',
                    name: worker.name,
                    detail: texts.machineDetail,
                    rows: rows.map(({ row }) => row),
                    empty: texts.emptyMachine(worker.name),
                    readAt: latest(rows),
                    refresh: {
                        onRefresh: () => readAgain('global', worker.id),
                        busy: busy('global', worker.id),
                        progress: progress('global', worker.id),
                    },
                },
            ];
        });
        return { repositories: repoGroups, machines: machineGroups };
    }

    return {
        repositories: repositories.data?.repositories,
        workers: workers.data?.workers,
        groupsOf,
    };
}
