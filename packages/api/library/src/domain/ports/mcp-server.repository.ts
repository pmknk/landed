import type { McpServer } from '../mcp-server/mcp-server.aggregate';

/** Stores a workspace's MCP servers. A name is unique in its workspace. */
export interface McpServerRepository {
    /** Stores a new server; throws `McpServerNameTaken` when another has its name. */
    add(server: McpServer): Promise<void>;

    /**
     * Writes its settings if the stored one is still at `expectedVersion`; throws
     * `ConcurrencyError` when it is not, `McpServerNameTaken` when another has its name.
     */
    save(server: McpServer, expectedVersion: number): Promise<void>;

    /** Writes only what its last "Test connection" found, whatever its version. */
    saveCheck(server: McpServer): Promise<void>;

    /** Removes it. Removing a removed server does nothing. */
    delete(server: McpServer): Promise<void>;

    /** The workspace's server with this id; null when the workspace has none. */
    get(workspaceId: string, serverId: string): Promise<McpServer | null>;

    /** The workspace's servers, by name. */
    listByWorkspace(workspaceId: string): Promise<McpServer[]>;
}
