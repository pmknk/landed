import {
    blockToolNames,
    JobKind,
    PipelineNodeKind,
    type Block,
    type CreateJobEffect,
    type WorkerJob,
} from '@landed/contracts';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';

/**
 * What the worker gets for a job the engine asked for: the ticket, the project's folder and
 * branches, the block's resolved inputs and, for an agent, the agent, its skills, its tools,
 * the task, the outputs, its last notes and its limits — all from the copy the ticket started
 * with. Blocks carry the names of the secrets they read, never a value. Null when the block
 * cannot run (its agent or block is missing from the copy).
 */
export function jobPayloadOf(
    ticket: Ticket,
    effect: CreateJobEffect,
    jobId: string,
): WorkerJob | null {
    const node = ticket.graph.nodes.find(({ id }) => id === effect.nodeId);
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
        project: { id: ticket.projectId, folder: ticket.folder, mainBranch: ticket.mainBranch },
        branch: ticket.branch,
        attempt: effect.attempt,
        inputs: { ...effect.inputs },
    };
    if (node?.kind === PipelineNodeKind.enum.agent) {
        const agent = library.agents.find(({ id }) => id === node.agentId);
        if (agent === undefined) return null;
        const toolIds = [...new Set([...agent.tools, ...node.extraTools])];
        const tools = toolIds
            .map((id) => blocksById.get(id))
            .filter((block): block is Block => block !== undefined);
        const toolNames = blockToolNames(tools);
        return {
            ...common,
            kind: JobKind.enum.agent,
            node: { id: node.id, title: node.title },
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
            },
            block: null,
        };
    }
    if (node?.kind === PipelineNodeKind.enum.block) {
        const block = blocksById.get(node.blockId);
        if (block === undefined) return null;
        return {
            ...common,
            kind: block.kind === 'http' ? JobKind.enum.http : JobKind.enum.script,
            node: { id: node.id, title: node.title },
            agent: null,
            block,
        };
    }
    return null;
}
