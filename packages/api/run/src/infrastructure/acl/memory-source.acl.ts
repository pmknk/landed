import type { JobMemorySaveInput, Memory } from '@landed/contracts';
import type { AgentMemories, ListMemories, PinTicketMemories } from '@landed/library';
import type {
    Memories,
    MemoryForJob,
    MemoryScopeOfJob,
    MemoryUseOfJob,
} from '../../domain/ports/memories';

/** Run's `Memories` port on library's public `ListMemories`, `AgentMemories` and `PinTicketMemories`. */
export class MemorySourceAcl implements Memories {
    constructor(
        private readonly listMemories: ListMemories,
        private readonly agentMemories: AgentMemories,
        private readonly pinTicketMemories: PinTicketMemories,
    ) {}

    async list(userId: string, workspaceId: string): Promise<readonly Memory[]> {
        return (await this.listMemories.execute({ userId, workspaceId })).memories;
    }

    contextOf(
        scope: MemoryScopeOfJob,
        pins: { ticketId: string | null; alwaysReads: readonly string[] },
    ) {
        return this.agentMemories.contextOf(scope, pins);
    }

    read(scope: MemoryScopeOfJob, name: string): Promise<MemoryForJob | null> {
        return this.agentMemories.read(scope, name);
    }

    search(scope: MemoryScopeOfJob, query: string): Promise<MemoryForJob[]> {
        return this.agentMemories.search(scope, query);
    }

    save(
        scope: MemoryScopeOfJob,
        input: JobMemorySaveInput,
        source: {
            agentName: string;
            nodeTitle: string;
            ticketId: string | null;
            ticketKey: string | null;
            run: number;
        },
        approved: boolean,
    ) {
        return this.agentMemories.save(scope, input, source, approved);
    }

    recordUse(use: MemoryUseOfJob): Promise<void> {
        return this.agentMemories.recordUse(use);
    }

    async pin(
        userId: string,
        workspaceId: string,
        ticketId: string,
        memoryIds: readonly string[],
    ): Promise<void> {
        await this.pinTicketMemories.execute({
            userId,
            workspaceId,
            ticketId,
            pins: { memoryIds: [...memoryIds] },
        });
    }
}
