import type { Agent } from '../agent/agent.aggregate';

/** Stores a workspace's agents. */
export interface AgentRepository {
    /** Stores a new agent. */
    add(agent: Agent): Promise<void>;

    /**
     * Writes the agent's settings if the stored one is still at `expectedVersion`; throws
     * `ConcurrencyError` when it is not (or it was deleted meanwhile).
     */
    save(agent: Agent, expectedVersion: number): Promise<void>;

    /** Removes the agent. Removing a removed agent does nothing. */
    delete(agent: Agent): Promise<void>;

    /** The workspace's agent with this id; null when the workspace has none. */
    get(workspaceId: string, agentId: string): Promise<Agent | null>;

    /** The workspace's agents, by name (then by id). */
    listByWorkspace(workspaceId: string): Promise<Agent[]>;
}
