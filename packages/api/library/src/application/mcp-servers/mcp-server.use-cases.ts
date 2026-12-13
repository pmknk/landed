import type { Clock, IdGenerator } from '@landed/kernel';
import {
    McpServerId,
    type CreateMcpServerInput,
    type McpServer as McpServerConfig,
    type McpServerItem,
    type McpServerList,
    type McpServerTool,
    type UpdateMcpServerInput,
    type WorkerMcpServerItem,
} from '@landed/contracts';
import { McpServer } from '../../domain/mcp-server/mcp-server.aggregate';
import { ConcurrencyError, McpServerNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { McpServerRepository } from '../../domain/ports/mcp-server.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor, assertMember } from '../access/library-access';

/** The server as the web app reads it. Secrets are names only; no value ever reaches Landed. */
export function mcpServerViewOf(server: McpServer): McpServerItem {
    const check = server.check;
    return {
        ...server.settings,
        id: server.id,
        version: server.version,
        createdAt: server.createdAt.toISOString(),
        updatedAt: server.updatedAt.toISOString(),
        tools: check.tools === null ? null : [...check.tools],
        toolsCheckedAt: check.toolsCheckedAt?.toISOString() ?? null,
        toolsError: check.toolsError,
        toolsErrorAt: check.toolsErrorAt?.toISOString() ?? null,
    };
}

/** The workspace's server with this id; throws `McpServerNotFound` when it has none. */
export async function mcpServerOf(
    servers: McpServerRepository,
    input: { workspaceId: string; serverId: string },
): Promise<McpServer> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!McpServerId.safeParse(input.serverId).success) throw new McpServerNotFound();
    const server = await servers.get(input.workspaceId, input.serverId);
    if (server === null) throw new McpServerNotFound();
    return server;
}

const notFound = () => new McpServerNotFound();

interface ReadDeps {
    readonly mcpServers: McpServerRepository;
    readonly workspaces: Workspaces;
}

/** The servers from workers, for the list; none when not wired. */
interface WorkerServerViews {
    list(workspaceId: string): Promise<WorkerMcpServerItem[]>;
}

/** A workspace's MCP servers, by name, for any of its members. */
export class ListMcpServers {
    constructor(private readonly deps: ReadDeps & { readonly workerServers?: WorkerServerViews }) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<McpServerList> {
        await assertMember(this.deps.workspaces, input, notFound);
        const servers = await this.deps.mcpServers.listByWorkspace(input.workspaceId);
        const workerServers = (await this.deps.workerServers?.list(input.workspaceId)) ?? [];
        return { servers: servers.map(mcpServerViewOf), workerServers };
    }
}

/** One MCP server of a workspace, for any of its members. */
export class GetMcpServer {
    constructor(private readonly deps: ReadDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        serverId: string;
    }): Promise<McpServerItem> {
        await assertMember(this.deps.workspaces, input, notFound);
        return mcpServerViewOf(await mcpServerOf(this.deps.mcpServers, input));
    }
}

/**
 * An Owner or an Admin adds an MCP server (it runs a command or reaches a URL on workers). A
 * name another server has is refused with `McpServerNameTaken` (by the repository).
 */
export class CreateMcpServer {
    constructor(
        private readonly deps: ReadDeps & { readonly ids: IdGenerator; readonly clock: Clock },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        server: CreateMcpServerInput;
    }): Promise<McpServerItem> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const server = McpServer.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings: input.server,
            clock: this.deps.clock,
        });
        await this.deps.mcpServers.add(server);
        return mcpServerViewOf(server);
    }
}

/**
 * An Owner or an Admin saves a server as its next version; a save of a version that is not the
 * stored one is refused with `ConcurrencyError`. Agents that attach it use the new settings
 * from their next job.
 */
export class UpdateMcpServer {
    constructor(private readonly deps: ReadDeps & { readonly clock: Clock }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        serverId: string;
        server: UpdateMcpServerInput;
    }): Promise<McpServerItem> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const server = await mcpServerOf(this.deps.mcpServers, input);
        const { version, ...settings } = input.server;
        if (server.version !== version) throw new ConcurrencyError();
        server.update(settings, this.deps.clock);
        await this.deps.mcpServers.save(server, version);
        return mcpServerViewOf(server);
    }
}

/**
 * An Owner or an Admin removes a server. Every agent that attached it stops attaching it, each
 * as its next version.
 */
export class DeleteMcpServer {
    constructor(
        private readonly deps: ReadDeps & {
            readonly agents: AgentRepository;
            readonly clock: Clock;
        },
    ) {}

    async execute(input: { userId: string; workspaceId: string; serverId: string }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const server = await mcpServerOf(this.deps.mcpServers, input);
        for (const agent of await this.deps.agents.listByWorkspace(input.workspaceId)) {
            if (!agent.usesMcpServer(server.id)) continue;
            const version = agent.version;
            agent.dropMcpServer(server.id, this.deps.clock);
            await this.deps.agents.save(agent, version);
        }
        await this.deps.mcpServers.delete(server);
    }
}

/**
 * "Test connection": the stored server, for an Owner or an Admin only (testing starts its
 * command on a worker). The run context queues the `listTools` test run with it.
 */
export class McpServerForTest {
    constructor(private readonly deps: ReadDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        serverId: string;
    }): Promise<McpServerConfig> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const { name, transport, command, args, url, env, headers } = (
            await mcpServerOf(this.deps.mcpServers, input)
        ).settings;
        return { name, transport, command, args, url, env, headers };
    }
}

/**
 * What a "Test connection" found, from the run context when its test run is over: the tools
 * listed, or the error. A server deleted meanwhile is skipped.
 */
export class RecordMcpServerCheck {
    constructor(private readonly deps: { readonly mcpServers: McpServerRepository }) {}

    async execute(input: {
        workspaceId: string;
        serverId: string;
        at: Date;
        result: { tools: readonly McpServerTool[] } | { error: string };
    }): Promise<void> {
        if (!McpServerId.safeParse(input.serverId).success) return;
        const server = await this.deps.mcpServers.get(input.workspaceId, input.serverId);
        if (server === null) return;
        if ('tools' in input.result) server.toolsFound(input.result.tools, input.at);
        else server.testFailed(input.result.error, input.at);
        await this.deps.mcpServers.saveCheck(server);
    }
}
