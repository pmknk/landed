import type { Agent as AgentView } from '@landed/contracts';
import type { Agent } from '../../domain/agent/agent.aggregate';

/** The agent as the web app reads it. */
export function viewOf(agent: Agent): AgentView {
    return {
        ...agent.settings,
        id: agent.id,
        template: agent.template,
        version: agent.version,
        createdAt: agent.createdAt.toISOString(),
        updatedAt: agent.updatedAt.toISOString(),
        commandsAllowedBy: agent.commandsAllowed?.by ?? null,
        commandsAllowedAt: agent.commandsAllowed?.at.toISOString() ?? null,
    };
}
