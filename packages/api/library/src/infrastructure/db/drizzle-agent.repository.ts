import {
    AgentCheck,
    AgentMcpServer,
    AgentModel,
    AgentRule,
    AgentTemplate,
    CommandsMode,
    FilesAccess,
    InstructionRef,
    InternetAccess,
    Milestone,
    SkillRef,
} from '@landed/contracts';
import { z } from 'zod';
import { and, asc, eq } from 'drizzle-orm';
import { Agent } from '../../domain/agent/agent.aggregate';
import { ConcurrencyError } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { LibraryDatabase } from './database';
import { agents } from './schema';

type AgentRow = typeof agents.$inferSelect;

function toDomain(row: AgentRow): Agent {
    return Agent.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        settings: {
            name: row.name,
            description: row.description,
            model: AgentModel.parse(row.model),
            instructions: row.instructions,
            filesAccess: FilesAccess.parse(row.filesAccess),
            commands: row.commands,
            commandsMode: CommandsMode.parse(row.commandsMode),
            internet: InternetAccess.parse(row.internet),
            sites: row.sites,
            subAgents: row.subAgents,
            tools: row.tools,
            skills: z.array(SkillRef).parse(row.skills),
            useRepositorySkills: row.useRepositorySkills,
            instructionRefs: z.array(InstructionRef).parse(row.instructionRefs),
            mcpServers: z.array(AgentMcpServer).parse(row.mcpServers),
            maxTurns: row.maxTurns,
            maxSpendUsd: row.maxSpendCents === null ? null : row.maxSpendCents / 100,
            maxMinutes: row.maxMinutes,
            milestones: z.array(Milestone).parse(row.milestones),
            rules: z.array(AgentRule).parse(row.rules),
            checks: z.array(AgentCheck).parse(row.checks),
            checkTries: row.checkTries,
        },
        template: row.template === null ? null : AgentTemplate.parse(row.template),
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        commandsAllowed:
            row.commandsAllowedBy === null || row.commandsAllowedAt === null
                ? null
                : { by: row.commandsAllowedBy, at: row.commandsAllowedAt },
    });
}

/** The columns an agent's save writes: everything but its id, workspace, template and birth. */
function settingsRow(agent: Agent) {
    const settings = agent.settings;
    return {
        name: settings.name,
        description: settings.description,
        model: settings.model,
        instructions: settings.instructions,
        filesAccess: settings.filesAccess,
        commands: settings.commands,
        commandsMode: settings.commandsMode,
        commandsAllowedBy: agent.commandsAllowed?.by ?? null,
        commandsAllowedAt: agent.commandsAllowed?.at ?? null,
        internet: settings.internet,
        sites: settings.sites,
        subAgents: settings.subAgents,
        tools: settings.tools,
        skills: settings.skills,
        useRepositorySkills: settings.useRepositorySkills,
        instructionRefs: settings.instructionRefs,
        mcpServers: settings.mcpServers,
        maxTurns: settings.maxTurns,
        maxSpendCents:
            settings.maxSpendUsd === null ? null : Math.round(settings.maxSpendUsd * 100),
        maxMinutes: settings.maxMinutes,
        milestones: settings.milestones,
        rules: settings.rules,
        checks: settings.checks,
        checkTries: settings.checkTries,
        version: agent.version,
        updatedAt: agent.updatedAt,
    };
}

/** Stores agents in Postgres, one statement per call; a save checks the stored version. */
export class DrizzleAgentRepository implements AgentRepository {
    constructor(private readonly db: LibraryDatabase) {}

    async add(agent: Agent): Promise<void> {
        await this.db.insert(agents).values({
            ...settingsRow(agent),
            id: agent.id,
            workspaceId: agent.workspaceId,
            template: agent.template,
            createdAt: agent.createdAt,
        });
    }

    async save(agent: Agent, expectedVersion: number): Promise<void> {
        const saved = await this.db
            .update(agents)
            .set(settingsRow(agent))
            .where(and(eq(agents.id, agent.id), eq(agents.version, expectedVersion)))
            .returning({ id: agents.id });
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async delete(agent: Agent): Promise<void> {
        await this.db.delete(agents).where(eq(agents.id, agent.id));
    }

    async get(workspaceId: string, agentId: string): Promise<Agent | null> {
        const [row] = await this.db
            .select()
            .from(agents)
            .where(and(eq(agents.workspaceId, workspaceId), eq(agents.id, agentId)));
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Agent[]> {
        const rows = await this.db
            .select()
            .from(agents)
            .where(eq(agents.workspaceId, workspaceId))
            .orderBy(asc(agents.name), asc(agents.id));
        return rows.map(toDomain);
    }
}
