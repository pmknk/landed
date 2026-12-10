import {
    loopEdgeIds,
    nodeOutputs,
    nodeTitle,
    PipelineNodeKind,
    type PipelineNode,
    type TicketDetail,
    type TicketSummary,
} from '@landed/contracts';
import type { InboxItem } from '../../domain/inbox/inbox-item.aggregate';
import type { Job } from '../../domain/job/job.aggregate';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';

/** How many lines of a job's log the ticket page shows. */
const LOG_TAIL_LINES = 40;

/** The ticket as a list shows it. */
export function summaryOf(ticket: Ticket): TicketSummary {
    const run = ticket.run;
    const current = ticket.graph.nodes.find(({ id }) => id === run.currentNodeId);
    return {
        id: ticket.id,
        projectId: ticket.projectId,
        number: ticket.number,
        key: ticket.key,
        title: ticket.title,
        status: run.status,
        waitingOn: run.waitingOn,
        currentNodeTitle:
            current === undefined
                ? null
                : (nodeTitle(current) ?? (current.kind === 'done' ? 'Done' : null)),
        createdByName: ticket.createdByName,
        createdAt: ticket.createdAt.toISOString(),
        updatedAt: ticket.updatedAt.toISOString(),
        finishedAt: ticket.finishedAt?.toISOString() ?? null,
    };
}

/** The ticket as its page shows it, with its jobs' logs and its open Inbox items. */
export function detailOf(
    ticket: Ticket,
    jobs: readonly Job[],
    openItems: readonly InboxItem[],
): TicketDetail {
    const catalog = ticket.catalog;
    const jobsById = new Map(jobs.map((job) => [job.id, job]));
    const blocks = new Map(ticket.library.blocks.map((block) => [block.id, block]));
    const agents = new Map(ticket.library.agents.map((agent) => [agent.id, agent]));
    const agentOf = (node: PipelineNode) =>
        node.kind === PipelineNodeKind.enum.agent && node.agentId !== null
            ? agents.get(node.agentId)
            : undefined;
    const titles = new Map(
        ticket.graph.nodes.map((node) => [node.id, nodeTitle(node) ?? 'Done'] as const),
    );
    const loops = loopEdgeIds(ticket.graph);
    const run = ticket.run;
    return {
        ...summaryOf(ticket),
        description: ticket.description,
        branch: ticket.branch,
        workerId: ticket.workerId,
        pipelineVersion: ticket.pipelineVersion,
        nodes: ticket.graph.nodes.map((node) => ({
            id: node.id,
            kind: node.kind,
            title: titles.get(node.id) ?? node.id,
            blockKind:
                node.kind === PipelineNodeKind.enum.block
                    ? (blocks.get(node.blockId)?.kind ?? null)
                    : null,
            outputs: nodeOutputs(node, catalog).map(({ key, label, fields, tone }) => ({
                key,
                label,
                fields: [...fields],
                tone,
            })),
            agentName: agentOf(node)?.name ?? null,
            agentVersion: agentOf(node)?.version ?? null,
        })),
        graph: ticket.graph,
        currentNodeId: run.currentNodeId,
        reason: run.reason,
        runs: run.runs.map((record) => {
            const job = record.jobId === null ? undefined : jobsById.get(record.jobId);
            return {
                ...record,
                statusLine: job?.statusLine ?? null,
                logTail: job?.logTail(LOG_TAIL_LINES) ?? [],
            };
        }),
        loops: ticket.graph.edges
            .filter(({ id }) => loops.has(id))
            .map((edge) => ({
                edgeId: edge.id,
                sourceTitle: titles.get(edge.source) ?? edge.source,
                targetTitle: titles.get(edge.target) ?? edge.target,
                count: run.loops[edge.id] ?? 0,
                max: edge.maxLoops ?? 0,
            })),
        costUsd:
            Math.round(run.runs.reduce((sum, { costUsd }) => sum + (costUsd ?? 0), 0) * 100) / 100,
        openInboxItemIds: openItems.map(({ id }) => id),
    };
}
