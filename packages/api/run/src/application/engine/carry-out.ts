import type { Clock, IdGenerator } from '@landed/kernel';
import {
    InboxItemType,
    MAX_SUB_TICKET_DEPTH,
    MAX_SUB_TICKETS_PER_TICKET,
    nodeOutputs,
    nodeTitle,
    PipelineNodeKind,
    type CreateJobEffect,
    type EngineEffect,
    type AgentJobSplit,
    type EngineEvent,
    type OpenInboxEffect,
    type PipelineNode,
} from '@landed/contracts';
import { InboxItem, type InboxItemContent } from '../../domain/inbox/inbox-item.aggregate';
import { Job } from '../../domain/job/job.aggregate';
import type { RunScope } from '../../domain/ports/run-transaction';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { jobPayloadOf, PINNED, type LiveLibrary } from './job-payload';
import { recordPartialUsage } from '../usage/record-usage';

/** What carrying out the engine's effects needs. */
export interface EngineDeps {
    readonly clock: Clock;
    readonly ids: IdGenerator;
}

/** What an event did to the ticket: whether it applied, and the Inbox items it opened. */
export interface Advanced {
    readonly ignored: boolean;
    readonly openedItems: readonly InboxItem[];
}

/** The title an Inbox item shows for a block. */
const titleOf = (node: PipelineNode | undefined, fallback: string): string =>
    node === undefined
        ? fallback
        : node.kind === PipelineNodeKind.enum.start
          ? 'Ticket'
          : node.kind === PipelineNodeKind.enum.done
            ? 'Done'
            : (nodeTitle(node) ?? fallback);

/** What an Inbox item the engine opens shows. */
function contentOf(ticket: Ticket, effect: OpenInboxEffect): InboxItemContent {
    const node = ticket.runGraph.nodes.find(({ id }) => id === effect.nodeId);
    const agent =
        node?.kind === PipelineNodeKind.enum.agent
            ? ticket.library.agents.find(({ id }) => id === node.agentId)
            : undefined;
    const outputs = node === undefined ? [] : nodeOutputs(node, ticket.catalog);
    return {
        ticketNumber: ticket.number,
        ticketKey: ticket.key,
        ticketTitle: ticket.title,
        ticketKind: ticket.kind === 'task' ? 'task' : 'pipeline',
        nodeId: effect.nodeId,
        nodeTitle: titleOf(node, effect.nodeId),
        nodeKind: node?.kind ?? PipelineNodeKind.enum.agent,
        agentName: agent?.name ?? null,
        source: effect.source,
        question: effect.question,
        who: node?.kind === PipelineNodeKind.enum.person && node.who !== '' ? node.who : null,
        suggestions: [...effect.suggestions],
        // An agent's question is answered in words; a person block's and a stuck block's by
        // one of the block's outputs.
        outputs:
            effect.source === 'agent'
                ? []
                : outputs.map(({ key, label, fields, tone }) => ({
                      key,
                      label,
                      fields: [...fields],
                      tone,
                  })),
        reason: effect.reason,
    };
}

/**
 * Moves the ticket on by `event` and carries out what the engine asks: a job for a worker that
 * has what it needs, an Inbox item, closing the ticket's open Inbox items, cancelling its jobs. A job
 * that cannot be made (its agent or block is not in the ticket's copy) fails at once. Saves
 * the ticket. Runs inside the caller's transaction, under the ticket's lock.
 */
export async function advance(
    scope: RunScope,
    ticket: Ticket,
    event: EngineEvent,
    deps: EngineDeps,
): Promise<Advanced> {
    const now = deps.clock.now();
    // What its sub-tickets spent counts toward its max spend.
    const subTicketSpentUsd =
        ticket.budgetUsd === null || ticket.kind === 'child'
            ? 0
            : await subTicketSpentOf(scope, ticket);
    const context = { now, newId: () => deps.ids.next(), subTicketSpentUsd };
    const opened: InboxItem[] = [];
    const pending: EngineEvent[] = [event];
    let ignoredFirst = false;
    for (let index = 0; index < pending.length; index += 1) {
        const next = pending[index];
        if (next === undefined) break;
        const { effects, ignored } = ticket.advance(next, context);
        if (ignored) {
            if (index === 0) ignoredFirst = true;
            continue;
        }
        for (const effect of effects) {
            const failed = await carryOut(scope, ticket, effect, deps, opened);
            if (failed !== null) pending.push(failed);
        }
    }
    if (!ignoredFirst) await scope.tickets.save(ticket);
    return { ignored: ignoredFirst, openedItems: opened };
}

/** Carries out one effect; returns the event to apply next when it could not be done. */
async function carryOut(
    scope: RunScope,
    ticket: Ticket,
    effect: EngineEffect,
    deps: EngineDeps,
    opened: InboxItem[],
): Promise<EngineEvent | null> {
    const now = deps.clock.now();
    switch (effect.type) {
        case 'createJob': {
            const jobId = deps.ids.next();
            const built = jobPayloadOf(
                ticket,
                effect,
                jobId,
                await splitOf(scope, ticket, effect),
                await liveLibraryFor(scope, ticket, effect),
            );
            if (built.kind === 'fail') {
                return {
                    type: 'jobFailed',
                    runId: effect.runId,
                    error: built.error,
                    costUsd: null,
                    turns: null,
                };
            }
            // A child run's jobs go to the worker of the agent that called it; a job that needs
            // a repository to the ticket's worker once it is pinned; any other job to any
            // worker that has what it needs.
            const workerId =
                ticket.kind === 'child' || built.needs.repos.length > 0 ? ticket.workerId : null;
            await scope.jobs.add(
                Job.queue({
                    id: jobId,
                    workspaceId: ticket.workspaceId,
                    ticketId: ticket.id,
                    workerId,
                    runId: effect.runId,
                    payload: built.payload,
                    needs: built.needs,
                    now,
                }),
            );
            ticket.attachJob(effect.runId, jobId, now, built.agentUsed ?? null);
            return null;
        }
        case 'openInbox': {
            // A child run has no one to ask: its parent's agent sees it fail instead.
            if (ticket.kind === 'child') return null;
            const run = effect.runId === null ? undefined : ticket.runOf(effect.runId);
            const item = InboxItem.open({
                id: effect.itemId,
                workspaceId: ticket.workspaceId,
                projectId: ticket.projectId,
                ticketId: ticket.id,
                runId: effect.runId,
                jobId: effect.source === 'agent' ? (run?.jobId ?? null) : null,
                type:
                    effect.itemType === 'question'
                        ? InboxItemType.enum.question
                        : InboxItemType.enum.stuck,
                content: contentOf(ticket, effect),
                createdAt: now,
            });
            await scope.inbox.add(item);
            opened.push(item);
            return null;
        }
        case 'closeInbox': {
            for (const item of await scope.inbox.listOpenByTicket(ticket.id)) {
                item.close(now);
                await scope.inbox.save(item);
            }
            return null;
        }
        case 'cancelJobs': {
            for (const job of await scope.jobs.listByTicket(ticket.id)) {
                if (job.over) continue;
                job.cancel(now);
                await scope.jobs.save(job);
                await recordPartialUsage(scope, job, now);
            }
            return null;
        }
        case 'answerJob':
            // The answering use case puts the answer on the job itself.
            return null;
    }
}

/** How many tickets up its sub-ticket chain goes: 0 for a ticket that is no sub-ticket. */
export async function subTicketDepthOf(scope: RunScope, ticket: Ticket): Promise<number> {
    let depth = 0;
    let parentId = ticket.parentTicketId;
    while (parentId !== null && depth <= MAX_SUB_TICKET_DEPTH) {
        depth += 1;
        const parent = await scope.tickets.get(ticket.workspaceId, parentId);
        parentId = parent?.parentTicketId ?? null;
    }
    return depth;
}

/** What the ticket's sub-tickets (and theirs) spent so far, in US dollars. */
export async function subTicketSpentOf(scope: RunScope, ticket: Ticket): Promise<number> {
    let total = 0;
    let level = [ticket.id];
    for (let depth = 0; depth < MAX_SUB_TICKET_DEPTH && level.length > 0; depth += 1) {
        const next: string[] = [];
        for (const id of level) {
            for (const child of await scope.tickets.listSubTickets(ticket.workspaceId, id)) {
                total += child.spentUsd;
                next.push(child.id);
            }
        }
        level = next;
    }
    return Math.round(total * 100) / 100;
}

/**
 * An agent block that may split: how many more sub-tickets the ticket may have; null when
 * the block may not, or the ticket is too deep a sub-ticket to split.
 */
async function splitOf(
    scope: RunScope,
    ticket: Ticket,
    effect: CreateJobEffect,
): Promise<AgentJobSplit | null> {
    const node = ticket.runGraph.nodes.find(({ id }) => id === effect.nodeId);
    if (node?.kind !== PipelineNodeKind.enum.agent || !node.maySplit) return null;
    if (ticket.kind === 'child') return null;
    if ((await subTicketDepthOf(scope, ticket)) >= MAX_SUB_TICKET_DEPTH) return null;
    const count = (await scope.tickets.listSubTickets(ticket.workspaceId, ticket.id)).length;
    return { remaining: Math.max(0, MAX_SUB_TICKETS_PER_TICKET - count) };
}

/**
 * The library an agent block's job reads its agent from: the workspace's as it is now, as the
 * ticket's creator sees it, unless the ticket pins agent versions (then its copy). When the
 * library cannot be read (no library in this scope, the creator left the workspace, a test
 * run's child run) the job is built from the copy, marked `copy`.
 */
export async function liveLibraryFor(
    scope: RunScope,
    ticket: Ticket,
    effect: { nodeId: string },
): Promise<LiveLibrary> {
    if (ticket.pinAgents) return PINNED;
    const node = ticket.runGraph.nodes.find(({ id }) => id === effect.nodeId);
    if (
        node?.kind !== PipelineNodeKind.enum.agent ||
        node.repoAgent !== null ||
        node.machineAgent !== null
    )
        return PINNED;
    if (scope.library === undefined) return { library: null, source: 'copy' };
    try {
        return {
            library: await scope.library.contentsOf(ticket.createdBy, ticket.workspaceId),
            source: 'live',
        };
    } catch {
        return { library: null, source: 'copy' };
    }
}
