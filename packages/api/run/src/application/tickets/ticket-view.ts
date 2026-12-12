import {
    loopEdgeIds,
    nodeOutputs,
    nodeTitle,
    PipelineNodeKind,
    TASK_AGENT_NODE_ID,
    ticketKeyOf,
    type PipelineNode,
    type TicketDetail,
    type TicketFlow,
    type TicketSummary,
    type WorkerWait,
} from '@landed/contracts';
import type { InboxItem } from '../../domain/inbox/inbox-item.aggregate';
import type { Job } from '../../domain/job/job.aggregate';
import type { SubTicketCount } from '../../domain/ports/ticket.repository';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';

/** How many lines of a job's log the ticket page shows. */
const LOG_TAIL_LINES = 40;

/** The ticket as a list shows it. */
export function summaryOf(ticket: Ticket, subTickets?: SubTicketCount): TicketSummary {
    const run = ticket.run;
    const current = ticket.runGraph.nodes.find(({ id }) => id === run.currentNodeId);
    const taskNode = ticket.graph.nodes.find(({ id }) => id === TASK_AGENT_NODE_ID);
    const taskAgentId =
        ticket.kind === 'task' && taskNode?.kind === PipelineNodeKind.enum.agent
            ? taskNode.agentId
            : null;
    return {
        id: ticket.id,
        projectId: ticket.projectId,
        number: ticket.number,
        key: ticket.key,
        title: ticket.title,
        kind: ticket.kind === 'task' ? 'task' : 'pipeline',
        agentName: ticket.library.agents.find(({ id }) => id === taskAgentId)?.name ?? null,
        type: ticket.type,
        labels: [...ticket.labels],
        priority: ticket.priority,
        pipelineId: ticket.kind === 'pipeline' ? ticket.pipelineId : null,
        pipelineName: ticket.kind === 'pipeline' ? ticket.pipelineName : null,
        parentNumber: ticket.parentNumber,
        parentKey:
            ticket.parentNumber === null
                ? null
                : ticketKeyOf(ticket.projectKey, ticket.parentNumber),
        createdByNodeId: ticket.origin?.nodeId ?? null,
        createdByNodeTitle: ticket.origin?.nodeTitle ?? null,
        createdByRunId: ticket.origin?.runId ?? null,
        subTicketCount: subTickets?.count ?? 0,
        subTicketsDone: subTickets?.done ?? 0,
        runNumber: ticket.runNumber,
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

/**
 * The ticket as its page shows it, with its jobs' logs, its open Inbox items and, while a job
 * of it waits for a worker that has what it needs, what that is.
 */
export function detailOf(
    ticket: Ticket,
    jobs: readonly Job[],
    openItems: readonly InboxItem[],
    workerWait: WorkerWait | null = null,
): TicketDetail {
    const catalog = ticket.catalog;
    const jobsById = new Map(jobs.map((job) => [job.id, job]));
    const blocks = new Map(ticket.library.blocks.map((block) => [block.id, block]));
    const agents = new Map(ticket.library.agents.map((agent) => [agent.id, agent]));
    const agentOf = (node: PipelineNode) =>
        node.kind === PipelineNodeKind.enum.agent && node.agentId !== null
            ? agents.get(node.agentId)
            : undefined;
    const runGraph = ticket.runGraph;
    const titles = new Map(
        runGraph.nodes.map(
            (node) =>
                [
                    node.id,
                    nodeTitle(node) ??
                        (node.kind === PipelineNodeKind.enum.output ? node.output : 'Done'),
                ] as const,
        ),
    );
    const blockOf = (node: PipelineNode) =>
        node.kind === PipelineNodeKind.enum.block && node.blockId !== null
            ? blocks.get(node.blockId)
            : undefined;
    const blockCountOf = (node: PipelineNode): number | null => {
        const block = blockOf(node);
        return block?.kind === 'subpipeline'
            ? block.graph.nodes.filter(
                  ({ kind }) =>
                      kind !== PipelineNodeKind.enum.input && kind !== PipelineNodeKind.enum.output,
              ).length
            : null;
    };
    const loops = loopEdgeIds(runGraph);
    const run = ticket.run;
    return {
        ...summaryOf(ticket),
        description: ticket.description,
        branch: ticket.branch,
        workerId: ticket.workerId,
        repos: [...ticket.repos],
        repositories: ticket.repositories.map((repository) => ({ ...repository })),
        workerWait,
        repoChanges: [...run.repoChanges],
        pullRequests: [...run.pullRequests],
        pipelineVersion: ticket.pipelineVersion,
        nodes: runGraph.nodes.map((node) => ({
            id: node.id,
            kind: node.kind,
            title: titles.get(node.id) ?? node.id,
            blockKind: blockOf(node)?.kind ?? null,
            blockCount: blockCountOf(node),
            waitMode: node.kind === PipelineNodeKind.enum.wait ? node.mode : null,
            outputs: nodeOutputs(node, catalog).map(({ key, label, fields, tone }) => ({
                key,
                label,
                fields: [...fields],
                tone,
            })),
            agentName: agentOf(node)?.name ?? null,
            agentVersion: agentOf(node)?.version ?? null,
            agentCommandsMode: agentOf(node)?.commandsMode ?? null,
        })),
        graph: ticket.graph,
        flows: runGraph.nodes.reduce<TicketFlow[]>((flows, node) => {
            const block = blockOf(node);
            if (
                block?.kind !== 'subpipeline' ||
                flows.some(({ blockId }) => blockId === block.id)
            ) {
                return flows;
            }
            return [
                ...flows,
                {
                    blockId: block.id,
                    name: block.name,
                    version: block.version,
                    graph: block.graph,
                    outputs: block.outputs.map(({ key, label }) => ({ key, label })),
                },
            ];
        }, []),
        currentNodeId: run.currentNodeId,
        reason: run.reason,
        runs: run.runs.map((record) => {
            const job = record.jobId === null ? undefined : jobsById.get(record.jobId);
            return {
                ...record,
                // A run in progress has no session on its record yet: its job's, once reported.
                sessionId: record.sessionId ?? job?.sessionId ?? null,
                statusLine: job?.statusLine ?? null,
                logTail: job?.logTail(LOG_TAIL_LINES) ?? [],
            };
        }),
        loops: runGraph.edges
            .filter(({ id }) => loops.has(id))
            .map((edge) => ({
                edgeId: edge.id,
                sourceTitle: titles.get(edge.source) ?? edge.source,
                targetTitle: titles.get(edge.target) ?? edge.target,
                count: run.loops[edge.id] ?? 0,
                max: edge.maxLoops ?? 0,
            })),
        costUsd: ticket.spentUsd,
        budgetUsd: ticket.budgetUsd,
        openInboxItemIds: openItems.map(({ id }) => id),
        earlierRuns: [...ticket.earlierRuns],
        runStartedAt: ticket.startedAt?.toISOString() ?? null,
        runStartedBy: ticket.runStartedBy,
        parentTitle: null,
        subTickets: [],
        chat: null,
        pinAgents: ticket.pinAgents,
        agentNotes: [...ticket.agentNotes],
    };
}
