import type { Clock, IdGenerator } from '@landed/kernel';
import {
    InboxItemType,
    nodeOutputs,
    nodeTitle,
    PipelineNodeKind,
    type EngineEffect,
    type EngineEvent,
    type OpenInboxEffect,
    type PipelineNode,
} from '@landed/contracts';
import { InboxItem, type InboxItemContent } from '../../domain/inbox/inbox-item.aggregate';
import { Job } from '../../domain/job/job.aggregate';
import type { RunScope } from '../../domain/ports/run-transaction';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { jobPayloadOf } from './job-payload';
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
    const context = { now, newId: () => deps.ids.next() };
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
            const built = jobPayloadOf(ticket, effect, jobId);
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
            ticket.attachJob(effect.runId, jobId, now);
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
