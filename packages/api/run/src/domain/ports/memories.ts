import type {
    JobMemoryEntry,
    JobMemorySaveInput,
    Memory,
    MemoryStatus,
    MemoryUseHow,
} from '@landed/contracts';

/** Where an agent job works: its workspace, its ticket's project and repositories (keys). */
export interface MemoryScopeOfJob {
    readonly workspaceId: string;
    readonly projectId: string | null;
    readonly repoKeys: readonly string[];
}

/** A memory as a job gets it. */
export interface MemoryForJob {
    readonly id: string;
    readonly entry: JobMemoryEntry;
    readonly body: string;
}

/** That a job had a memory. */
export interface MemoryUseOfJob {
    readonly workspaceId: string;
    readonly memoryId: string;
    readonly how: MemoryUseHow;
    readonly ticketId: string | null;
    readonly ticketKey: string | null;
    readonly projectId: string | null;
    readonly jobId: string;
    readonly agentName: string | null;
    readonly nodeTitle: string | null;
    readonly run: number | null;
}

/** What the run context reads and writes of the library's memory. */
export interface Memories {
    /** The workspace's memories, as its member `userId` sees them. */
    list(userId: string, workspaceId: string): Promise<readonly Memory[]>;

    /** Every approved memory in scope, and those pinned on the ticket or always read, in full. */
    contextOf(
        scope: MemoryScopeOfJob,
        pins: { ticketId: string | null; alwaysReads: readonly string[] },
    ): Promise<{
        index: MemoryForJob[];
        pinned: (MemoryForJob & { how: 'pinned' | 'alwaysReads' })[];
    }>;

    /** The approved memory in scope with this name. */
    read(scope: MemoryScopeOfJob, name: string): Promise<MemoryForJob | null>;

    /** The approved memories in scope that match the query, best first. */
    search(scope: MemoryScopeOfJob, query: string): Promise<MemoryForJob[]>;

    /** Saves an agent's memory: approved, or a draft. */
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
    ): Promise<{ memory: MemoryForJob; status: MemoryStatus } | { error: string }>;

    /** Records that a job had a memory (once per job and memory). */
    recordUse(use: MemoryUseOfJob): Promise<void>;

    /**
     * Pins exactly these memories on a ticket, for its member `userId`; ids the workspace does
     * not have are left out.
     */
    pin(
        userId: string,
        workspaceId: string,
        ticketId: string,
        memoryIds: readonly string[],
    ): Promise<void>;
}
