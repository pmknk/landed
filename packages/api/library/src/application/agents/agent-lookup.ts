import { AgentId, type AgentSettings } from '@landed/contracts';
import {
    AgentNotFound,
    InvalidAgentRule,
    UnknownBlock,
    UnknownInstruction,
    UnknownMcpServer,
    UnknownSkill,
    WorkerMcpServerNotEnabled,
} from '../../domain/library.errors';
import type { WorkerMcpStore } from '../../domain/ports/worker-mcp.store';
import type { McpServerRepository } from '../../domain/ports/mcp-server.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { Agent } from '../../domain/agent/agent.aggregate';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { InstructionRepository } from '../../domain/ports/instruction.repository';
import type { SkillRepository } from '../../domain/ports/skill.repository';

/** The workspace's agent with this id; throws `AgentNotFound` when it has none. */
export async function agentOf(
    agents: AgentRepository,
    input: { workspaceId: string; agentId: string },
): Promise<Agent> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!AgentId.safeParse(input.agentId).success) throw new AgentNotFound();
    const agent = await agents.get(input.workspaceId, input.agentId);
    if (agent === null) throw new AgentNotFound();
    return agent;
}

/** Throws `UnknownSkill` unless the workspace has every listed skill. */
export async function assertSkillsExist(
    skills: SkillRepository,
    workspaceId: string,
    skillIds: readonly string[],
    unknown: () => Error,
): Promise<void> {
    if (skillIds.length === 0) return;
    const known = new Set((await skills.listByWorkspace(workspaceId)).map(({ id }) => id));
    if (skillIds.some((id) => !known.has(id))) throw unknown();
}

/**
 * Throws unless the agent's skills and blocks fit the workspace: `UnknownSkill` for a Landed skill it
 * does not have, `UnknownBlock` for a tool, a rule's block or a check's block it does not have,
 * and `InvalidAgentRule` for a rule input its block does not have or a custom check whose
 * block is not a script block. Milestones, rules and checks fit together already: the
 * contract's schema checked them.
 */
export async function assertAgentFits(
    deps: {
        skills: SkillRepository;
        blocks: BlockRepository;
        instructions?: InstructionRepository;
        mcpServers?: McpServerRepository;
        workerMcp?: WorkerMcpStore;
    },
    workspaceId: string,
    settings: AgentSettings,
    /** The servers the agent attached before this save: one turned off since may stay. */
    attachedBefore: readonly string[] = [],
): Promise<void> {
    // An attached MCP server must exist (`UnknownMcpServer` otherwise): a library server, or
    // a server from workers that is enabled for agents (`WorkerMcpServerNotEnabled`).
    if (settings.mcpServers.length > 0 && deps.mcpServers !== undefined) {
        const known = new Set(
            (await deps.mcpServers.listByWorkspace(workspaceId)).map(({ id }) => id),
        );
        const fromWorkers = new Map(
            ((await deps.workerMcp?.listByWorkspace(workspaceId)) ?? []).map((server) => [
                server.id,
                server,
            ]),
        );
        for (const { serverId } of settings.mcpServers) {
            if (known.has(serverId)) continue;
            const worker = fromWorkers.get(serverId);
            if (worker === undefined) throw new UnknownMcpServer();
            if (worker.enabledAt === null && !attachedBefore.includes(serverId)) {
                throw new WorkerMcpServerNotEnabled(worker.name);
            }
        }
    }
    // Likewise only a Landed instruction must exist: `UnknownInstruction` otherwise.
    const instructionIds = settings.instructionRefs.flatMap((ref) =>
        ref.kind === 'landed' ? [ref.instructionId] : [],
    );
    if (instructionIds.length > 0 && deps.instructions !== undefined) {
        const known = new Set(
            (await deps.instructions.listByWorkspace(workspaceId)).map(({ id }) => id),
        );
        if (instructionIds.some((id) => !known.has(id))) throw new UnknownInstruction();
    }
    // A Repo skill is a folder of a repository's branch: it may come and go there, so only a
    // Landed skill must exist.
    const landed = settings.skills.flatMap((ref) => (ref.kind === 'landed' ? [ref.skillId] : []));
    await assertSkillsExist(deps.skills, workspaceId, landed, () => new UnknownSkill());
    const blocks = new Map(
        (await deps.blocks.listByWorkspace(workspaceId)).map((block) => [block.id, block]),
    );
    const blockOf = (id: string) => {
        const block = blocks.get(id);
        if (block === undefined) throw new UnknownBlock();
        return block;
    };
    settings.tools.forEach(blockOf);
    for (const rule of settings.rules) {
        const inputs = new Set(blockOf(rule.blockId).settings.inputs.map(({ name }) => name));
        if (rule.inputs.some(({ name }) => !inputs.has(name))) throw new InvalidAgentRule();
    }
    for (const check of settings.checks) {
        if (check.kind !== 'script') continue;
        const block = blockOf(check.blockId);
        if (block.kind !== 'script') throw new InvalidAgentRule();
    }
}
