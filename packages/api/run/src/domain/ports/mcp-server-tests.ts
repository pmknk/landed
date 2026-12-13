import type { McpServer, McpServerTool } from '@landed/contracts';

/**
 * What the run context reads and writes of the library's MCP servers for "Test connection":
 * the stored server to test (refused unless the person is an Owner or an Admin), and what the
 * test found.
 */
export interface McpServerTests {
    /** The stored server, as a worker starts it; throws when the person may not test it. */
    serverForTest(userId: string, workspaceId: string, serverId: string): Promise<McpServer>;

    /** The tools the test listed, or why it failed. */
    record(
        workspaceId: string,
        serverId: string,
        at: Date,
        result: { tools: readonly McpServerTool[] } | { error: string },
    ): Promise<void>;
}
