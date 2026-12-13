import type { Provider } from '@nestjs/common';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Clock, IdGenerator } from '@landed/kernel';
import {
    AGENT_REPOSITORY,
    CreateMcpServer,
    DeleteMcpServer,
    DrizzleMcpServerRepository,
    GetMcpServer,
    LIBRARY_WORKSPACES,
    ListMcpServers,
    MCP_SERVER_REPOSITORY,
    McpServerForTest,
    RecordMcpServerCheck,
    UpdateMcpServer,
    WorkerMcpViews,
    type AgentRepository,
    type McpServerRepository,
    type Workspaces,
} from '@landed/library';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';

const READ = [MCP_SERVER_REPOSITORY, LIBRARY_WORKSPACES];
type Read = [McpServerRepository, Workspaces];
const read = (...[mcpServers, workspaces]: Read) => ({ mcpServers, workspaces });

/** The library's MCP servers: their store, the use cases and the run context's check record. */
export const MCP_SERVER_PROVIDERS: Provider[] = [
    {
        provide: MCP_SERVER_REPOSITORY,
        inject: [DATABASE],
        useFactory: (db: NodePgDatabase) => new DrizzleMcpServerRepository(db),
    },
    {
        provide: ListMcpServers,
        inject: [...READ, WorkerMcpViews],
        useFactory: (servers: McpServerRepository, workspaces: Workspaces, views: WorkerMcpViews) =>
            new ListMcpServers({ ...read(servers, workspaces), workerServers: views }),
    },
    {
        provide: GetMcpServer,
        inject: READ,
        useFactory: (...deps: Read) => new GetMcpServer(read(...deps)),
    },
    {
        provide: McpServerForTest,
        inject: READ,
        useFactory: (...deps: Read) => new McpServerForTest(read(...deps)),
    },
    {
        provide: CreateMcpServer,
        inject: [...READ, IDS, CLOCK],
        useFactory: (
            servers: McpServerRepository,
            workspaces: Workspaces,
            ids: IdGenerator,
            clock: Clock,
        ) => new CreateMcpServer({ ...read(servers, workspaces), ids, clock }),
    },
    {
        provide: UpdateMcpServer,
        inject: [...READ, CLOCK],
        useFactory: (servers: McpServerRepository, workspaces: Workspaces, clock: Clock) =>
            new UpdateMcpServer({ ...read(servers, workspaces), clock }),
    },
    {
        provide: DeleteMcpServer,
        inject: [...READ, AGENT_REPOSITORY, CLOCK],
        useFactory: (
            servers: McpServerRepository,
            workspaces: Workspaces,
            agents: AgentRepository,
            clock: Clock,
        ) => new DeleteMcpServer({ ...read(servers, workspaces), agents, clock }),
    },
    {
        provide: RecordMcpServerCheck,
        inject: [MCP_SERVER_REPOSITORY],
        useFactory: (mcpServers: McpServerRepository) => new RecordMcpServerCheck({ mcpServers }),
    },
];
