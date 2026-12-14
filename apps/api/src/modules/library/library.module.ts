import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { Clock, IdGenerator } from '@landed/kernel';
import {
    AgentMemories,
    GetMemory,
    ListMemories,
    PinTicketMemories,
    AGENT_REPOSITORY,
    BLOCK_REPOSITORY,
    CreateAgent,
    CreateBlock,
    CreateInstruction,
    DeleteInstruction,
    DrizzleInstructionRepository,
    GetInstruction,
    INSTRUCTION_REPOSITORY,
    ListInstructions,
    UpdateInstruction,
    type InstructionRepository,
    CreateSkill,
    DeleteAgent,
    DeleteBlock,
    DeleteSkill,
    DrizzleAgentRepository,
    DrizzleBlockRepository,
    DrizzleSkillBlobStore,
    DrizzleSkillIndex,
    DrizzleSkillRepository,
    ForgetGlobalSkills,
    DrizzleIndexedItemStore,
    DrizzleRepoChangeStore,
    INDEXED_ITEMS,
    type IndexedItemStore,
    GetLibraryIndex,
    REPO_CHANGES,
    RepoChanges,
    type RepoChangeStore,
    GetSkillBlob,
    GetSkillIndex,
    RecordGlobalScan,
    RecordRepoScan,
    SKILL_BLOB_STORE,
    SKILL_INDEX,
    UploadSkillBlob,
    type SkillBlobStore,
    type SkillIndexRepository,
    GetAgent,
    GetBlock,
    GetSkill,
    LIBRARY_PEOPLE,
    LIBRARY_WORKSPACES,
    ListVersions,
    ListTestEnvironments,
    PeopleNamesAcl,
    RestoreVersion,
    VERSION_HISTORY,
    DrizzleVersionHistory,
    ListAgents,
    ListBlocks,
    ListSkills,
    SKILL_REPOSITORY,
    UpdateAgent,
    UpdateBlock,
    UpdateSkill,
    WorkspaceRolesAcl,
    type AgentRepository,
    type BlockRepository,
    type People,
    type SkillRepository,
    type VersionHistory,
    type Workspaces,
    CreateMemory,
    UpdateMemory,
    SetMemoryStatus,
    DeleteMemory,
    CreateMcpServer,
    DeleteMcpServer,
    ListMcpServers,
    McpServerForTest,
    RecordMcpServerCheck,
    MCP_SERVER_REPOSITORY,
    type McpServerRepository,
    WORKER_MCP_STORE,
    WorkerMcpPresence,
    type WorkerMcpStore,
    MachineAgentPresence,
} from '@landed/library';
import { GetCurrentSession } from '@landed/identity';
import { ListMembershipsOfUser } from '@landed/workspace';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';
import { IdentityModule } from '../identity/identity.module';
import { WorkspaceModule } from '../workspace/workspace.module';
import { WorkerModule } from '../worker/worker.module';
import { ProjectModule } from '../project/project.module';
import { WORKER_MCP_PROVIDERS } from './worker-mcp.providers';
import { WorkerMcpController } from './http/worker-mcp.controller';
import { AgentsController } from './http/agents.controller';
import { BlocksController } from './http/blocks.controller';
import { SkillsController } from './http/skills.controller';
import { InstructionsController } from './http/instructions.controller';
import { MemoriesController } from './http/memories.controller';
import { MEMORY_PROVIDERS } from './memory.providers';
import { MCP_SERVER_PROVIDERS } from './mcp-server.providers';
import { McpServersController } from './http/mcp-servers.controller';
import { LibraryIndexController } from './http/library-index.controller';

/**
 * Wires the library context: a workspace's agents, skills, blocks and instructions over HTTP (JSON bodies
 * only).
 * Every member reads them; the role that may change them is read through workspace's public
 * API.
 */
@Module({
    imports: [WorkspaceModule, IdentityModule, WorkerModule, ProjectModule],
    controllers: [
        AgentsController,
        SkillsController,
        BlocksController,
        InstructionsController,
        MemoriesController,
        McpServersController,
        LibraryIndexController,
        WorkerMcpController,
    ],
    providers: [
        ...MEMORY_PROVIDERS,
        ...MCP_SERVER_PROVIDERS,
        ...WORKER_MCP_PROVIDERS,
        {
            provide: AGENT_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleAgentRepository(db),
        },
        {
            provide: BLOCK_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleBlockRepository(db),
        },
        {
            provide: SKILL_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleSkillRepository(db),
        },
        {
            provide: SKILL_BLOB_STORE,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleSkillBlobStore(db),
        },
        {
            provide: SKILL_INDEX,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleSkillIndex(db),
        },
        {
            provide: ListTestEnvironments,
            inject: [SKILL_REPOSITORY, SKILL_INDEX],
            useFactory: (skills: SkillRepository, index: SkillIndexRepository) =>
                new ListTestEnvironments({ skills, index }),
        },
        {
            provide: GetSkillIndex,
            inject: [SKILL_INDEX, LIBRARY_WORKSPACES],
            useFactory: (index: SkillIndexRepository, workspaces: Workspaces) =>
                new GetSkillIndex({ index, workspaces }),
        },
        {
            provide: INDEXED_ITEMS,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleIndexedItemStore(db),
        },
        {
            provide: RecordRepoScan,
            inject: [SKILL_INDEX, INDEXED_ITEMS, CLOCK],
            useFactory: (index: SkillIndexRepository, items: IndexedItemStore, clock: Clock) =>
                new RecordRepoScan({ index, items, clock }),
        },
        {
            provide: RecordGlobalScan,
            inject: [SKILL_INDEX, INDEXED_ITEMS, CLOCK],
            useFactory: (index: SkillIndexRepository, items: IndexedItemStore, clock: Clock) =>
                new RecordGlobalScan({ index, items, clock }),
        },
        {
            provide: REPO_CHANGES,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleRepoChangeStore(db),
        },
        {
            provide: RepoChanges,
            inject: [REPO_CHANGES, CLOCK],
            useFactory: (changes: RepoChangeStore, clock: Clock) =>
                new RepoChanges({ changes, clock }),
        },
        {
            provide: MachineAgentPresence,
            inject: [INDEXED_ITEMS],
            useFactory: (items: IndexedItemStore) => new MachineAgentPresence({ items }),
        },
        {
            provide: GetLibraryIndex,
            inject: [REPO_CHANGES, INDEXED_ITEMS, LIBRARY_WORKSPACES],
            useFactory: (
                changes: RepoChangeStore,
                items: IndexedItemStore,
                workspaces: Workspaces,
            ) => new GetLibraryIndex({ changes, items, workspaces }),
        },
        {
            provide: ForgetGlobalSkills,
            inject: [SKILL_INDEX, INDEXED_ITEMS],
            useFactory: (index: SkillIndexRepository, items: IndexedItemStore) =>
                new ForgetGlobalSkills({ index, items }),
        },
        {
            provide: UploadSkillBlob,
            inject: [SKILL_BLOB_STORE, LIBRARY_WORKSPACES, CLOCK],
            useFactory: (blobs: SkillBlobStore, workspaces: Workspaces, clock: Clock) =>
                new UploadSkillBlob({ blobs, workspaces, clock }),
        },
        {
            provide: GetSkillBlob,
            inject: [SKILL_BLOB_STORE, LIBRARY_WORKSPACES],
            useFactory: (blobs: SkillBlobStore, workspaces: Workspaces) =>
                new GetSkillBlob({ blobs, workspaces }),
        },
        {
            provide: VERSION_HISTORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleVersionHistory(db),
        },
        {
            provide: LIBRARY_PEOPLE,
            inject: [GetCurrentSession],
            useFactory: (session: GetCurrentSession) => new PeopleNamesAcl(session),
        },
        {
            provide: ListVersions,
            inject: [
                AGENT_REPOSITORY,
                SKILL_REPOSITORY,
                BLOCK_REPOSITORY,
                INSTRUCTION_REPOSITORY,
                VERSION_HISTORY,
                LIBRARY_WORKSPACES,
            ],
            useFactory: (
                agents: AgentRepository,
                skills: SkillRepository,
                blocks: BlockRepository,
                instructions: InstructionRepository,
                history: VersionHistory,
                workspaces: Workspaces,
            ) => new ListVersions({ agents, skills, blocks, instructions, history, workspaces }),
        },
        {
            provide: RestoreVersion,
            inject: [
                VERSION_HISTORY,
                LIBRARY_WORKSPACES,
                UpdateAgent,
                UpdateSkill,
                UpdateBlock,
                UpdateInstruction,
            ],
            useFactory: (
                history: VersionHistory,
                workspaces: Workspaces,
                updateAgent: UpdateAgent,
                updateSkill: UpdateSkill,
                updateBlock: UpdateBlock,
                updateInstruction: UpdateInstruction,
            ) =>
                new RestoreVersion({
                    history,
                    workspaces,
                    updateAgent,
                    updateSkill,
                    updateBlock,
                    updateInstruction,
                }),
        },
        {
            provide: LIBRARY_WORKSPACES,
            inject: [ListMembershipsOfUser],
            useFactory: (list: ListMembershipsOfUser) => new WorkspaceRolesAcl(list),
        },
        {
            provide: ListAgents,
            inject: [AGENT_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (agents: AgentRepository, workspaces: Workspaces) =>
                new ListAgents({ agents, workspaces }),
        },
        {
            provide: GetAgent,
            inject: [AGENT_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (agents: AgentRepository, workspaces: Workspaces) =>
                new GetAgent({ agents, workspaces }),
        },
        {
            provide: CreateAgent,
            inject: [
                AGENT_REPOSITORY,
                SKILL_REPOSITORY,
                BLOCK_REPOSITORY,
                INSTRUCTION_REPOSITORY,
                LIBRARY_WORKSPACES,
                IDS,
                CLOCK,
                VERSION_HISTORY,
                LIBRARY_PEOPLE,
                MCP_SERVER_REPOSITORY,
                WORKER_MCP_STORE,
            ],
            useFactory: (
                agents: AgentRepository,
                skills: SkillRepository,
                blocks: BlockRepository,
                instructions: InstructionRepository,
                workspaces: Workspaces,
                ids: IdGenerator,
                clock: Clock,
                history: VersionHistory,
                people: People,
                mcpServers: McpServerRepository,
                workerMcp: WorkerMcpStore,
            ) =>
                new CreateAgent({
                    agents,
                    skills,
                    blocks,
                    instructions,
                    mcpServers,
                    workerMcp,
                    workspaces,
                    ids,
                    clock,
                    history,
                    people,
                }),
        },
        {
            provide: UpdateAgent,
            inject: [
                AGENT_REPOSITORY,
                SKILL_REPOSITORY,
                BLOCK_REPOSITORY,
                INSTRUCTION_REPOSITORY,
                LIBRARY_WORKSPACES,
                CLOCK,
                VERSION_HISTORY,
                LIBRARY_PEOPLE,
                MCP_SERVER_REPOSITORY,
                WORKER_MCP_STORE,
            ],
            useFactory: (
                agents: AgentRepository,
                skills: SkillRepository,
                blocks: BlockRepository,
                instructions: InstructionRepository,
                workspaces: Workspaces,
                clock: Clock,
                history: VersionHistory,
                people: People,
                mcpServers: McpServerRepository,
                workerMcp: WorkerMcpStore,
            ) =>
                new UpdateAgent({
                    agents,
                    skills,
                    blocks,
                    instructions,
                    mcpServers,
                    workerMcp,
                    workspaces,
                    clock,
                    history,
                    people,
                }),
        },
        {
            provide: DeleteAgent,
            inject: [AGENT_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (agents: AgentRepository, workspaces: Workspaces) =>
                new DeleteAgent({ agents, workspaces }),
        },
        {
            provide: ListSkills,
            inject: [SKILL_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (skills: SkillRepository, workspaces: Workspaces) =>
                new ListSkills({ skills, workspaces }),
        },
        {
            provide: GetSkill,
            inject: [SKILL_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (skills: SkillRepository, workspaces: Workspaces) =>
                new GetSkill({ skills, workspaces }),
        },
        {
            provide: CreateSkill,
            inject: [
                SKILL_REPOSITORY,
                SKILL_BLOB_STORE,
                LIBRARY_WORKSPACES,
                IDS,
                CLOCK,
                VERSION_HISTORY,
                LIBRARY_PEOPLE,
            ],
            useFactory: (
                skills: SkillRepository,
                blobs: SkillBlobStore,
                workspaces: Workspaces,
                ids: IdGenerator,
                clock: Clock,
                history: VersionHistory,
                people: People,
            ) => new CreateSkill({ skills, blobs, workspaces, ids, clock, history, people }),
        },
        {
            provide: UpdateSkill,
            inject: [
                SKILL_REPOSITORY,
                SKILL_BLOB_STORE,
                LIBRARY_WORKSPACES,
                CLOCK,
                VERSION_HISTORY,
                LIBRARY_PEOPLE,
            ],
            useFactory: (
                skills: SkillRepository,
                blobs: SkillBlobStore,
                workspaces: Workspaces,
                clock: Clock,
                history: VersionHistory,
                people: People,
            ) => new UpdateSkill({ skills, blobs, workspaces, clock, history, people }),
        },
        {
            provide: DeleteSkill,
            inject: [SKILL_REPOSITORY, AGENT_REPOSITORY, LIBRARY_WORKSPACES, CLOCK],
            useFactory: (
                skills: SkillRepository,
                agents: AgentRepository,
                workspaces: Workspaces,
                clock: Clock,
            ) => new DeleteSkill({ skills, agents, workspaces, clock }),
        },
        {
            provide: INSTRUCTION_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleInstructionRepository(db),
        },
        {
            provide: ListInstructions,
            inject: [INSTRUCTION_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (instructions: InstructionRepository, workspaces: Workspaces) =>
                new ListInstructions({ instructions, workspaces }),
        },
        {
            provide: GetInstruction,
            inject: [INSTRUCTION_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (instructions: InstructionRepository, workspaces: Workspaces) =>
                new GetInstruction({ instructions, workspaces }),
        },
        {
            provide: CreateInstruction,
            inject: [
                INSTRUCTION_REPOSITORY,
                LIBRARY_WORKSPACES,
                IDS,
                CLOCK,
                VERSION_HISTORY,
                LIBRARY_PEOPLE,
            ],
            useFactory: (
                instructions: InstructionRepository,
                workspaces: Workspaces,
                ids: IdGenerator,
                clock: Clock,
                history: VersionHistory,
                people: People,
            ) => new CreateInstruction({ instructions, workspaces, ids, clock, history, people }),
        },
        {
            provide: UpdateInstruction,
            inject: [
                INSTRUCTION_REPOSITORY,
                LIBRARY_WORKSPACES,
                CLOCK,
                VERSION_HISTORY,
                LIBRARY_PEOPLE,
            ],
            useFactory: (
                instructions: InstructionRepository,
                workspaces: Workspaces,
                clock: Clock,
                history: VersionHistory,
                people: People,
            ) => new UpdateInstruction({ instructions, workspaces, clock, history, people }),
        },
        {
            provide: DeleteInstruction,
            inject: [INSTRUCTION_REPOSITORY, AGENT_REPOSITORY, LIBRARY_WORKSPACES, CLOCK],
            useFactory: (
                instructions: InstructionRepository,
                agents: AgentRepository,
                workspaces: Workspaces,
                clock: Clock,
            ) => new DeleteInstruction({ instructions, agents, workspaces, clock }),
        },
        {
            provide: ListBlocks,
            inject: [BLOCK_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (blocks: BlockRepository, workspaces: Workspaces) =>
                new ListBlocks({ blocks, workspaces }),
        },
        {
            provide: GetBlock,
            inject: [BLOCK_REPOSITORY, LIBRARY_WORKSPACES],
            useFactory: (blocks: BlockRepository, workspaces: Workspaces) =>
                new GetBlock({ blocks, workspaces }),
        },
        {
            provide: CreateBlock,
            inject: [
                BLOCK_REPOSITORY,
                AGENT_REPOSITORY,
                LIBRARY_WORKSPACES,
                IDS,
                CLOCK,
                VERSION_HISTORY,
                LIBRARY_PEOPLE,
            ],
            useFactory: (
                blocks: BlockRepository,
                agents: AgentRepository,
                workspaces: Workspaces,
                ids: IdGenerator,
                clock: Clock,
                history: VersionHistory,
                people: People,
            ) => new CreateBlock({ blocks, agents, workspaces, ids, clock, history, people }),
        },
        {
            provide: UpdateBlock,
            inject: [
                BLOCK_REPOSITORY,
                AGENT_REPOSITORY,
                LIBRARY_WORKSPACES,
                CLOCK,
                VERSION_HISTORY,
                LIBRARY_PEOPLE,
            ],
            useFactory: (
                blocks: BlockRepository,
                agents: AgentRepository,
                workspaces: Workspaces,
                clock: Clock,
                history: VersionHistory,
                people: People,
            ) => new UpdateBlock({ blocks, agents, workspaces, clock, history, people }),
        },
        {
            provide: DeleteBlock,
            inject: [BLOCK_REPOSITORY, AGENT_REPOSITORY, LIBRARY_WORKSPACES, CLOCK],
            useFactory: (
                blocks: BlockRepository,
                agents: AgentRepository,
                workspaces: Workspaces,
                clock: Clock,
            ) => new DeleteBlock({ blocks, agents, workspaces, clock }),
        },
    ],
    exports: [
        AgentMemories,
        ListMcpServers,
        WorkerMcpPresence,
        MachineAgentPresence,
        GetLibraryIndex,
        GetSkillIndex,
        CreateMcpServer,
        DeleteMcpServer,
        McpServerForTest,
        RecordMcpServerCheck,
        ListMemories,
        GetMemory,
        PinTicketMemories,
        ListAgents,
        ListSkills,
        ListInstructions,
        ListBlocks,
        RecordRepoScan,
        RecordGlobalScan,
        RepoChanges,
        ForgetGlobalSkills,
        GetSkillBlob,
        CreateBlock,
        UpdateBlock,
        DeleteBlock,
        GetBlock,
        CreateInstruction,
        UpdateInstruction,
        DeleteInstruction,
        GetInstruction,
        CreateMemory,
        UpdateMemory,
        SetMemoryStatus,
        DeleteMemory,
        GetAgent,
        UpdateAgent,
        CreateAgent,
        DeleteAgent,
        GetSkill,
        UpdateSkill,
        CreateSkill,
        DeleteSkill,
        ListTestEnvironments,
        LIBRARY_WORKSPACES,
        LIBRARY_PEOPLE,
    ],
})
export class LibraryModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer
            .apply(JsonBodyOnlyMiddleware)
            .forRoutes(
                AgentsController,
                SkillsController,
                BlocksController,
                LibraryIndexController,
                MemoriesController,
            );
    }
}
