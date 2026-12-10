import {
    agentNodeRules,
    blockToolNames,
    milestoneToolName,
    JobKind,
    PipelineNodeKind,
    type Block,
    type CreateJobEffect,
    type JobCheck,
    type WorkerJob,
} from '@landed/contracts';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';

/**
 * What the worker gets for a job the engine asked for: the ticket, the project's repositories
 * and the branch, the repositories an agent works in or the one a script runs in, the block's resolved inputs and, for an agent, the agent, its skills, its tools,
 * the task, the outputs, its last notes, its limits, its milestones with their rules and the
 * checks before it hands off, and the session to resume — all from the copy the ticket started
 * with. A Push & PR block's job carries its settings with the pull request's title and body
 * filled in; a CI wait's poll job the pushed commits it looks at. Blocks carry the names of the
 * secrets they read, never a value. Null when the block cannot run (its agent or block is
 * missing from the copy).
 */
export function jobPayloadOf(
    ticket: Ticket,
    effect: CreateJobEffect,
    jobId: string,
): WorkerJob | null {
    const node = ticket.runGraph.nodes.find(({ id }) => id === effect.nodeId);
    const library = ticket.library;
    const blocksById = new Map(library.blocks.map((block) => [block.id, block]));
    const common = {
        id: jobId,
        ticket: {
            id: ticket.id,
            key: ticket.key,
            title: ticket.title,
            description: ticket.description,
        },
        // A child run of a test run in a temporary folder has no project.
        project:
            ticket.repositories.length === 0
                ? null
                : {
                      id: ticket.projectId,
                      repositories: ticket.repositories.map((repository) => ({ ...repository })),
                  },
        branch: ticket.branch,
        attempt: effect.attempt,
        inputs: { ...effect.inputs },
        testRun: null,
        repositories: null,
        runIn: null,
        push: null,
        ciPoll: null,
    };
    if (node?.kind === PipelineNodeKind.enum.agent) {
        const agent = library.agents.find(({ id }) => id === node.agentId);
        if (agent === undefined) return null;
        const toolIds = [...new Set([...agent.tools, ...node.extraTools])];
        const tools = toolIds
            .map((id) => blocksById.get(id))
            .filter((block): block is Block => block !== undefined);
        const toolNames = blockToolNames(tools);
        const all = agentNodeRules(node, agent);
        const rules = all.rules.flatMap((rule) => {
            const block = blocksById.get(rule.blockId);
            return block === undefined ? [] : [{ rule, block }];
        });
        const checks = all.checks.flatMap((check): JobCheck[] => {
            if (check.kind !== 'script') {
                // A check on an output the block does not have never applies.
                return node.outputs.some(({ key }) => key === check.output)
                    ? [{ check, block: null }]
                    : [];
            }
            const block = blocksById.get(check.blockId);
            return block === undefined ? [] : [{ check, block }];
        });
        return {
            ...common,
            kind: JobKind.enum.agent,
            node: { id: node.id, title: node.title },
            repositories: node.repositories === null ? null : [...node.repositories],
            agent: {
                agent,
                skills: library.skills.filter(({ id }) => agent.skillIds.includes(id)),
                tools: tools.map((block, index) => ({
                    toolName: toolNames[index] ?? '',
                    block,
                })),
                task: effect.task ?? node.instructions,
                outputs: node.outputs,
                lastRunNotes: effect.lastRunNotes,
                limits: { maxTurns: agent.maxTurns, maxSpendUsd: agent.maxSpendUsd },
                milestones: all.milestones.map((milestone) => ({
                    toolName: milestoneToolName(milestone.key),
                    milestone,
                })),
                rules,
                checks,
                checkTries: agent.checkTries,
                resumeSessionId: effect.resumeSessionId,
            },
            block: null,
        };
    }
    if (node?.kind === PipelineNodeKind.enum.push) {
        const text = (name: string) => {
            const value = effect.inputs[name];
            return typeof value === 'string' ? value : '';
        };
        return {
            ...common,
            inputs: {},
            kind: JobKind.enum.push,
            node: { id: node.id, title: node.title },
            agent: null,
            block: null,
            push: {
                repositories: node.repositories,
                repositoryKeys: [...node.repositoryKeys],
                remote: node.remote,
                openPr: node.openPr,
                draft: node.draft,
                title: text('title') || `${ticket.key}: ${ticket.title}`,
                body: text('body'),
                tokenSecret: node.tokenSecret,
            },
        };
    }
    if (node?.kind === PipelineNodeKind.enum.wait) {
        const targets = effect.waitTargets ?? [];
        if (node.mode !== 'ci' || targets.length === 0) return null;
        return {
            ...common,
            inputs: {},
            kind: JobKind.enum.ciPoll,
            node: { id: node.id, title: node.title },
            agent: null,
            block: null,
            ciPoll: {
                targets: targets.map((target) => ({ ...target })),
                workflows: [...node.workflows],
                tokenSecret: node.tokenSecret,
            },
        };
    }
    if (node?.kind === PipelineNodeKind.enum.block) {
        const block = node.blockId === null ? undefined : blocksById.get(node.blockId);
        if (block === undefined || block.kind === 'subpipeline') return null;
        return {
            ...common,
            kind: block.kind,
            node: { id: node.id, title: node.title },
            runIn: block.kind === 'script' ? node.repository : null,
            agent: null,
            block,
        };
    }
    return null;
}
