import { PipelineNodeKind, type Agent, type JobAgentUpdate } from '@landed/contracts';
import type { Job } from '../../domain/job/job.aggregate';
import type { RunScope } from '../../domain/ports/run-transaction';
import type { AgentUsed, Ticket } from '../../domain/ticket/ticket.aggregate';
import { liveLibraryFor } from './carry-out';
import { agentPartsOf } from './job-payload';

/** How many changes the note to the agent lists. */
const MAX_CHANGES = 20;

/** A list as the note shows it: `a`, `b` and `c`. */
const listed = (items: readonly string[]): string => items.map((item) => `\`${item}\``).join(', ');

/** What changed between two versions of an agent, in plain words for the agent itself. */
export function agentChanges(from: Agent, to: Agent): string[] {
    const changes: string[] = [];
    if (from.commandsMode !== to.commandsMode) {
        changes.push(
            to.commandsMode === 'all'
                ? 'you may now run all commands'
                : `you may now run only the listed commands${to.commands.length > 0 ? `: ${listed(to.commands)}` : ' (none)'}`,
        );
    } else if (to.commandsMode === 'listed') {
        const added = to.commands.filter((command) => !from.commands.includes(command));
        const gone = from.commands.filter((command) => !to.commands.includes(command));
        if (added.length > 0) changes.push(`you may now run these commands: ${listed(added)}`);
        if (gone.length > 0) changes.push(`you may no longer run: ${listed(gone)}`);
    }
    if (from.filesAccess !== to.filesAccess) changes.push(`file access is now ${to.filesAccess}`);
    if (from.internet !== to.internet || from.sites.join(',') !== to.sites.join(',')) {
        changes.push(
            `internet access is now ${to.internet}${to.internet === 'sites' ? ` (${to.sites.join(', ')})` : ''}`,
        );
    }
    if (from.model !== to.model) changes.push(`you now run on the ${to.model} model`);
    if (from.subAgents !== to.subAgents) {
        changes.push(
            to.subAgents ? 'you may now use sub-agents' : 'you may no longer use sub-agents',
        );
    }
    if (from.instructions !== to.instructions) changes.push('your instructions changed');
    if (JSON.stringify(from.skills) !== JSON.stringify(to.skills))
        changes.push('your skills changed');
    if (JSON.stringify(from.instructionRefs) !== JSON.stringify(to.instructionRefs)) {
        changes.push('your instruction files changed');
    }
    if (from.tools.join(',') !== to.tools.join(',')) changes.push('your tools changed');
    if (JSON.stringify(from.mcpServers) !== JSON.stringify(to.mcpServers)) {
        changes.push('your MCP servers changed');
    }
    if (
        from.maxTurns !== to.maxTurns ||
        from.maxSpendUsd !== to.maxSpendUsd ||
        from.maxMinutes !== to.maxMinutes
    ) {
        changes.push('your limits changed');
    }
    if (
        JSON.stringify([from.milestones, from.rules, from.checks, from.checkTries]) !==
        JSON.stringify([to.milestones, to.rules, to.checks, to.checkTries])
    ) {
        changes.push('your milestones, rules or checks changed');
    }
    return changes.slice(0, MAX_CHANGES);
}

/**
 * A job of a Landed agent waits for a person's answer while its agent was saved again in the
 * library: what the answer resumes it with — the job's agent part rebuilt from the library's
 * version (the block's own settings and blocks as the run started), what changed, and the
 * agent the block's run now goes by. Null when nothing changed, the ticket pins agent
 * versions, the job runs a repository agent, or the agent was deleted (it goes on as it is).
 */
export async function agentUpdateOf(
    scope: RunScope,
    ticket: Ticket,
    job: Job,
): Promise<{ update: JobAgentUpdate; used: AgentUsed; agentName: string } | null> {
    const spec = job.payload.agent;
    const nodeId = job.payload.node?.id;
    if (
        spec === null ||
        spec.repoAgent !== null ||
        spec.machineAgent !== null ||
        nodeId === undefined
    )
        return null;
    const node = ticket.runGraph.nodes.find(({ id }) => id === nodeId);
    if (node?.kind !== PipelineNodeKind.enum.agent) return null;
    const live = await liveLibraryFor(scope, ticket, { nodeId });
    if (live.library === null) return null;
    const current = live.library.agents.find(({ id }) => id === spec.agent.id);
    if (current === undefined || current.version === spec.agent.version) return null;
    const { parts } = agentPartsOf(node, current, ticket.library, live.library);
    return {
        update: {
            fromVersion: spec.agent.version,
            toVersion: current.version,
            changes: agentChanges(spec.agent, current),
            spec: { ...spec, ...parts, agent: current },
        },
        used: {
            agentId: current.id,
            version: current.version,
            commandsMode: current.commandsMode,
            source: 'live',
        },
        agentName: current.name,
    };
}
