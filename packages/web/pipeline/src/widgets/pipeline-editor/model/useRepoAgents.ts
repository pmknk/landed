import { useQuery } from '@tanstack/react-query';
import { agentFileNameOf, agentQueries, useFileItemCatalog } from '@landed/web-library';
import { repositoryQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';

/** One agent file of a repository, as its main branch has it. */
export interface RepoAgentChoice {
    /** The file's name without `.md`. */
    readonly name: string;
    /** Its frontmatter's `description`, if any. */
    readonly description: string;
    /**
     * The Landed agent of the same name (a copy of it), if any: the picker offers that one
     * first and says so here.
     */
    readonly landedCopy: string | null;
}

/** The agent files of one repository, for the agent block's picker. */
export interface RepoAgentGroup {
    readonly repoKey: string;
    readonly repoName: string;
    readonly agents: readonly RepoAgentChoice[];
    /** No online worker has a folder of it: the list is from the last scan, if any. */
    readonly offline: boolean;
}

/** A frontmatter field's value in an agent file: `description: …`. */
function fieldOf(content: string, field: string): string {
    const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? '';
    const line = new RegExp(`^${field}:\\s*(.*)$`, 'mi').exec(head)?.[1] ?? '';
    return line.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
}

/**
 * The `.claude/agents/*.md` of the given repositories (by key; every repository when null), as
 * the library lists them: the index the workers' scans of each main branch fill, without files
 * that are only on a pull request's branch. Undefined while it loads.
 */
export function useRepoAgents(
    workspaceId: string,
    keys: readonly string[] | null,
): readonly RepoAgentGroup[] | undefined {
    const api = useApiClient();
    const catalog = useFileItemCatalog(workspaceId, 'agent');
    const landed = useQuery(agentQueries.list(api, workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 15_000 });
    const rows = catalog.rows;
    if (rows === undefined || repositories.data === undefined) return undefined;
    const online = new Set(
        (workers.data?.workers ?? []).filter(isOnline).map((worker) => worker.id),
    );
    const landedByName = new Map(
        // An agent file and a Landed agent are copies when their file names match, case aside.
        (landed.data?.agents ?? []).map((agent) => [
            agentFileNameOf(agent).toLowerCase(),
            agent.name,
        ]),
    );
    const shown = repositories.data.repositories.filter(
        ({ key }) => keys === null || keys.includes(key),
    );
    const ordered =
        keys === null
            ? shown
            : [...shown].sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
    return ordered.map((repository) => ({
        repoKey: repository.key,
        repoName: repository.name,
        offline: !repository.locations.some(({ workerId }) => online.has(workerId)),
        agents: rows
            .filter(
                (row) =>
                    row.location === 'repo' &&
                    row.placeId === repository.id &&
                    !row.pendingOnly &&
                    row.item.kind === 'agent',
            )
            .map((row) => ({
                name: row.item.name,
                description: fieldOf(row.content, 'description'),
                landedCopy: landedByName.get(row.item.name.toLowerCase()) ?? null,
            })),
    }));
}
