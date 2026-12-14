import type { MachineAgentPresence, WorkerMcpPresence } from '@landed/library';
import type { ListWorkers, ListWorkspaceWorkers } from '@landed/worker';
import { WorkerNotFound } from '@landed/worker';
import type { RunWorker, Workers } from '../../domain/ports/workers';

/**
 * Run's `Workers` port on worker's public `ListWorkers` and `ListWorkspaceWorkers`: whether a
 * worker of the workspace is online now, and the names of its secrets. For a member, a worker
 * of another workspace is refused with worker's own `WorkerNotFound`.
 */
export class WorkerStatusAcl implements Workers {
    constructor(
        private readonly listWorkers: ListWorkers,
        private readonly listWorkspaceWorkers: ListWorkspaceWorkers,
        private readonly mcpPresence?: WorkerMcpPresence,
        private readonly machineAgents?: MachineAgentPresence,
    ) {}

    async isOnline(userId: string, workspaceId: string, workerId: string): Promise<boolean> {
        const { workers } = await this.listWorkers.execute({ userId, workspaceId });
        const worker = workers.find(({ id }) => id === workerId);
        if (worker === undefined) throw new WorkerNotFound();
        return worker.status === 'online';
    }

    async list(workspaceId: string): Promise<readonly RunWorker[]> {
        const [{ workers }, mcp, agents] = await Promise.all([
            this.listWorkspaceWorkers.execute({ workspaceId }),
            this.mcpPresence?.execute({ workspaceId }) ?? new Map<string, string[]>(),
            this.machineAgents?.execute({ workspaceId }) ?? new Map<string, string[]>(),
        ]);
        return [...workers]
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
            .map((worker) => ({
                id: worker.id,
                name: worker.name,
                online: worker.status === 'online',
                secretNames: [...worker.secretNames],
                githubCli: worker.githubCli,
                showGlobalSkills: worker.showGlobalSkills,
                createdBy: worker.createdBy,
                mcpServerNames: mcp.get(worker.id) ?? [],
                machineAgentNames: worker.showGlobalSkills ? (agents.get(worker.id) ?? []) : [],
            }));
    }
}
