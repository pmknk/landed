import type { MemoryStatus, MemoryUsage, MemoryUse } from '@landed/contracts';
import type { Memory } from '../memory/memory.aggregate';

/** Stores a workspace's memories. A name is unique in its scope. */
export interface MemoryRepository {
    /** Stores a new memory; throws `MemoryNameTaken` when another of its scope has its name. */
    add(memory: Memory): Promise<void>;

    /**
     * Writes it if the stored one is still at `expectedVersion`; throws `ConcurrencyError` when
     * it is not, `MemoryNameTaken` when another of its scope has its name.
     */
    save(memory: Memory, expectedVersion: number): Promise<void>;

    /** Removes it, with its uses and pins. */
    delete(memory: Memory): Promise<void>;

    /** The workspace's memory with this id; null when the workspace has none. */
    get(workspaceId: string, memoryId: string): Promise<Memory | null>;

    /** The workspace's memories, by name. */
    listByWorkspace(workspaceId: string): Promise<Memory[]>;

    /** The workspace's memories of these scopes (scope keys) and statuses, by name. */
    listInScopes(
        workspaceId: string,
        scopeKeys: readonly string[],
        statuses: readonly MemoryStatus[],
    ): Promise<Memory[]>;

    /**
     * The workspace's approved memories of these scopes whose name, description or body has
     * every word of the query (case aside), best first: name, then description, then body.
     */
    search(
        workspaceId: string,
        scopeKeys: readonly string[],
        query: string,
        limit: number,
    ): Promise<Memory[]>;
}

/** What a memory's use is recorded with. */
export interface NewMemoryUse {
    readonly workspaceId: string;
    readonly memoryId: string;
    readonly how: MemoryUse['how'];
    readonly ticketId: string | null;
    readonly ticketKey: string | null;
    readonly projectId: string | null;
    readonly jobId: string;
    readonly agentName: string | null;
    readonly nodeTitle: string | null;
    readonly run: number | null;
    readonly at: Date;
}

/** Which runs read which memories, and which memories a ticket pins. */
export interface MemoryUseStore {
    /** Records that a job had a memory; a job records each memory once. */
    record(use: NewMemoryUse): Promise<void>;

    /** Each memory's usage, by memory id; one without uses is left out. */
    usageByMemory(workspaceId: string): Promise<Map<string, MemoryUsage>>;

    /** The runs that had this memory, newest first. */
    usesOfMemory(workspaceId: string, memoryId: string, limit: number): Promise<MemoryUse[]>;

    /** The memories a ticket's runs had, oldest first. */
    usesOfTicket(workspaceId: string, ticketId: string): Promise<MemoryUse[]>;

    /** The memories pinned on a ticket, by id, in the order they were pinned. */
    pinsOf(workspaceId: string, ticketId: string): Promise<string[]>;

    /** Pins exactly these memories on the ticket. */
    setPins(
        workspaceId: string,
        ticketId: string,
        memoryIds: readonly string[],
        at: Date,
    ): Promise<void>;
}
