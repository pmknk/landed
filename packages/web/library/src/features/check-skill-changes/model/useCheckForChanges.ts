import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    isTestRunOver,
    RepoScan,
    TestRun,
    TestRunKind,
    TestRunState,
    type Skill,
} from '@landed/contracts';
import { useApiClient, type ApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { testRunQueries, testRunsPath } from '../../../entities/test-run';

/** What a later scan says of a linked skill's folder on the repository's main branch. */
export type RepoChange = 'changed' | 'same' | 'missing';

/** The last check's answer per linked skill, and the repositories it could not read. */
export interface ChangeCheck {
    readonly bySkill: Readonly<Record<string, RepoChange>>;
    readonly unread: readonly string[];
    readonly checkedAt: string;
}

const POLL_MS = 1_000;
/** How long one repository's scan is waited for. */
const SCAN_TIMEOUT_MS = 3 * 60_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Starts a scan of the repository on the worker and waits until it is over. */
async function scanOf(
    api: ApiClient,
    workspaceId: string,
    repositoryId: string,
    workerId: string,
): Promise<RepoScan | null> {
    const created = await api.post(
        testRunsPath(workspaceId),
        { kind: TestRunKind.enum.scanRepo, workerId, projectId: null, repositoryId },
        TestRun,
    );
    const until = Date.now() + SCAN_TIMEOUT_MS;
    while (Date.now() < until) {
        await sleep(POLL_MS);
        const run = await api.get(
            `${testRunsPath(workspaceId)}/${encodeURIComponent(created.id)}`,
            TestRun,
        );
        if (!isTestRunOver(run.state)) continue;
        if (run.state !== TestRunState.enum.finished) return null;
        const scan = RepoScan.safeParse(run.data?.['scan']);
        return scan.success ? scan.data : null;
    }
    return null;
}

const checkKey = (workspaceId: string) => ['skills', 'repoChanges', workspaceId] as const;

/**
 * "Check for changes": scans each repository the workspace's linked skills come from, on an
 * online worker with a folder of it, and compares each folder's last commit on the main branch
 * with the one the skill was read at. Kept in the query cache, so the Skills page shows it
 * until the next check (no polling in the background).
 */
export function useCheckForChanges(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const result = useQuery<ChangeCheck | null>({
        queryKey: checkKey(workspaceId),
        queryFn: () => null,
        staleTime: Infinity,
        gcTime: Infinity,
    });
    const check = useMutation({
        mutationFn: async (skills: readonly Skill[]): Promise<ChangeCheck> => {
            const [repositories, workers] = await Promise.all([
                queryClient.fetchQuery(testRunQueries.repositories(api, workspaceId)),
                queryClient.fetchQuery(workerQueries.list(api, workspaceId)),
            ]);
            const linked = skills.filter((skill) => skill.source !== null);
            const repoIds = [...new Set(linked.map((skill) => skill.source?.repositoryId ?? ''))];
            const bySkill: Record<string, RepoChange> = {};
            const unread: string[] = [];
            for (const repositoryId of repoIds) {
                const repository = repositories.repositories.find(({ id }) => id === repositoryId);
                const worker = workers.workers.find(
                    (one) =>
                        isOnline(one) &&
                        repository?.locations.some(({ workerId }) => workerId === one.id),
                );
                const scan =
                    repository === undefined || worker === undefined
                        ? null
                        : await scanOf(api, workspaceId, repositoryId, worker.id).catch(() => null);
                if (scan === null) {
                    unread.push(repository?.name || repository?.key || repositoryId);
                    continue;
                }
                for (const skill of linked) {
                    if (skill.source?.repositoryId !== repositoryId) continue;
                    const found = scan.skills.find(({ path }) => path === skill.source?.path);
                    bySkill[skill.id] =
                        found === undefined
                            ? 'missing'
                            : found.commit.startsWith(skill.source.commit) ||
                                skill.source.commit.startsWith(found.commit)
                              ? 'same'
                              : 'changed';
                }
            }
            return { bySkill, unread, checkedAt: new Date().toISOString() };
        },
        onSuccess: (answer) => queryClient.setQueryData(checkKey(workspaceId), answer),
    });
    return { result: result.data ?? null, check };
}
