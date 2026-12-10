import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { Clock, IdGenerator } from '@landed/kernel';
import {
    AGENT_REPOSITORY,
    CreateAgent,
    CreateSkill,
    DeleteAgent,
    DeleteSkill,
    DrizzleAgentRepository,
    DrizzleSkillRepository,
    GetAgent,
    GetSkill,
    LIBRARY_WORKSPACES,
    ListAgents,
    ListSkills,
    SKILL_REPOSITORY,
    UpdateAgent,
    UpdateSkill,
    WorkspaceRolesAcl,
    type AgentRepository,
    type SkillRepository,
    type Workspaces,
} from '@landed/library';
import { ListMembershipsOfUser } from '@landed/workspace';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';
import { WorkspaceModule } from '../workspace/workspace.module';
import { AgentsController } from './http/agents.controller';
import { SkillsController } from './http/skills.controller';

/**
 * Wires the library context: a workspace's agents and skills over HTTP (JSON bodies only).
 * Every member reads them; the role that may change them is read through workspace's public
 * API.
 */
@Module({
    imports: [WorkspaceModule],
    controllers: [AgentsController, SkillsController],
    providers: [
        {
            provide: AGENT_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleAgentRepository(db),
        },
        {
            provide: SKILL_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleSkillRepository(db),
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
            inject: [AGENT_REPOSITORY, SKILL_REPOSITORY, LIBRARY_WORKSPACES, IDS, CLOCK],
            useFactory: (
                agents: AgentRepository,
                skills: SkillRepository,
                workspaces: Workspaces,
                ids: IdGenerator,
                clock: Clock,
            ) => new CreateAgent({ agents, skills, workspaces, ids, clock }),
        },
        {
            provide: UpdateAgent,
            inject: [AGENT_REPOSITORY, SKILL_REPOSITORY, LIBRARY_WORKSPACES, CLOCK],
            useFactory: (
                agents: AgentRepository,
                skills: SkillRepository,
                workspaces: Workspaces,
                clock: Clock,
            ) => new UpdateAgent({ agents, skills, workspaces, clock }),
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
            inject: [SKILL_REPOSITORY, LIBRARY_WORKSPACES, IDS, CLOCK],
            useFactory: (
                skills: SkillRepository,
                workspaces: Workspaces,
                ids: IdGenerator,
                clock: Clock,
            ) => new CreateSkill({ skills, workspaces, ids, clock }),
        },
        {
            provide: UpdateSkill,
            inject: [SKILL_REPOSITORY, LIBRARY_WORKSPACES, CLOCK],
            useFactory: (skills: SkillRepository, workspaces: Workspaces, clock: Clock) =>
                new UpdateSkill({ skills, workspaces, clock }),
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
    ],
})
export class LibraryModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(AgentsController, SkillsController);
    }
}
