import type { McpServer, McpServerTool } from '@landed/contracts';
import type { McpServerForTest, RecordMcpServerCheck } from '@landed/library';
import type { McpServerTests } from '../../domain/ports/mcp-server-tests';

/** Run's `McpServerTests` on library's public `McpServerForTest` and `RecordMcpServerCheck`. */
export class McpServerTestsAcl implements McpServerTests {
    constructor(
        private readonly forTest: McpServerForTest,
        private readonly recordCheck: RecordMcpServerCheck,
    ) {}

    serverForTest(userId: string, workspaceId: string, serverId: string): Promise<McpServer> {
        return this.forTest.execute({ userId, workspaceId, serverId });
    }

    record(
        workspaceId: string,
        serverId: string,
        at: Date,
        result: { tools: readonly McpServerTool[] } | { error: string },
    ): Promise<void> {
        return this.recordCheck.execute({ workspaceId, serverId, at, result });
    }
}
