import { useQuery } from '@tanstack/react-query';
import { useFileItemCatalog } from '@landed/web-library';
import { useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';

/** One agent file of the workers' machines (`~/.claude/agents/<name>.md`), by name. */
export interface MachineAgentChoice {
    readonly name: string;
    /** Its frontmatter's `description`, if any. */
    readonly description: string;
    /** The workers whose last machine scan listed it, by name. */
    readonly workers: readonly string[];
    /** Whether one of them is online now. */
    readonly online: boolean;
}

/** A frontmatter field's value in an agent file: `description: …`. */
function fieldOf(content: string, field: string): string {
    const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? '';
    const line = new RegExp(`^${field}:\\s*(.*)$`, 'mi').exec(head)?.[1] ?? '';
    return line.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
}

/**
 * The machines' agent files, one per name, with the workers that have each: the library's
 * index, which a worker fills only while it shows its personal items. Undefined while it loads.
 */
export function useMachineAgents(workspaceId: string): readonly MachineAgentChoice[] | undefined {
    const api = useApiClient();
    const catalog = useFileItemCatalog(workspaceId, 'agent');
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 15_000 });
    const rows = catalog.rows;
    if (rows === undefined || workers.data === undefined) return undefined;
    const byId = new Map(workers.data.workers.map((worker) => [worker.id, worker]));
    const byName = new Map<string, { description: string; workers: string[]; online: boolean }>();
    for (const row of rows) {
        if (row.location !== 'global' || row.item.kind !== 'agent') continue;
        const worker = byId.get(row.placeId);
        if (worker === undefined || !worker.showGlobalSkills) continue;
        const found = byName.get(row.item.name) ?? {
            description: fieldOf(row.content, 'description'),
            workers: [],
            online: false,
        };
        found.workers.push(worker.name);
        found.online ||= isOnline(worker);
        byName.set(row.item.name, found);
    }
    return [...byName]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, found]) => ({ name, ...found }));
}
