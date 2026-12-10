import { AgentId } from '@landed/contracts';
import { AgentNotFound } from '../../domain/library.errors';
import type { Agent } from '../../domain/agent/agent.aggregate';
import type { AgentRepository } from '../../domain/ports/agent.repository';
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
