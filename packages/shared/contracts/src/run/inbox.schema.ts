import { z } from 'zod';
import { PipelineNodeKind } from '../pipeline/pipeline.schema';
import { ProjectId, TicketBudgetUsd } from '../project/project.schema';
import {
    OutputData,
    TicketId,
    TicketKind,
    TicketNodeOutput,
    TicketReason,
    TicketSummary,
} from './ticket.schema';

// Inbox contracts shared by the web app and the API. The Inbox holds what waits on a person in
// the workspace: a question (from a person block, or an agent that asked) and a stuck ticket.
// Anyone in the workspace may answer or decide; who did is kept.
// Schemas set no messages: every refusal is identified by its zod issue code, path and params.

export const InboxItemId = z.uuid();
export type InboxItemId = z.infer<typeof InboxItemId>;

/** The longest answer or note, in characters. */
export const MAX_INBOX_ANSWER_LENGTH = 20_000;
/** How many suggested answers an agent may offer with its question. */
export const MAX_QUESTION_SUGGESTIONS = 10;

/** A question to answer, or a stuck ticket to decide on. */
export const InboxItemType = z.enum(['question', 'stuck']);
export type InboxItemType = z.infer<typeof InboxItemType>;

/** `open` until someone answers or decides; `closed` when its ticket moved on without it. */
export const InboxItemState = z.enum(['open', 'resolved', 'closed']);
export type InboxItemState = z.infer<typeof InboxItemState>;

/** Who asked a question: a person block of the pipeline, or an agent at work. */
export const QuestionSource = z.enum(['person', 'agent']);
export type QuestionSource = z.infer<typeof QuestionSource>;

/** An answer an agent suggests with its question. */
export const QuestionSuggestion = z.object({
    label: z.string().trim().min(1).max(200),
    description: z.string().trim().max(1000),
});
export type QuestionSuggestion = z.infer<typeof QuestionSuggestion>;

/**
 * What a stuck ticket's Inbox item lets a person do. A ticket stuck on its max spend
 * (`ticketBudget`) is moved on by raising its max spend and going on (`raiseBudget`), or by
 * going on for one more job (`continueOnce`), or stopped.
 */
export const StuckAction = z.enum([
    'retry',
    'continue',
    'stop',
    'raiseBudget',
    'continueOnce',
    /** A ticket stuck on a sub-ticket's merge conflict: merge the others, without that one. */
    'skipSubTicket',
]);
export type StuckAction = z.infer<typeof StuckAction>;

/** How an item was answered or decided. */
export const InboxResolution = z.object({
    /** `answer` for a question; a `StuckAction` for a stuck ticket. */
    action: z.enum([
        'answer',
        'retry',
        'continue',
        'stop',
        'raiseBudget',
        'continueOnce',
        'skipSubTicket',
        /** A person restarted the step, or ran the ticket again from an earlier one. */
        'restart',
    ]),
    output: z.string().nullable(),
    data: OutputData.nullable(),
    text: z.string().nullable(),
});
export type InboxResolution = z.infer<typeof InboxResolution>;

/** One item of the workspace's Inbox. */
export const InboxItem = z.object({
    id: InboxItemId,
    type: InboxItemType,
    state: InboxItemState,
    projectId: ProjectId,
    ticketId: TicketId,
    ticketNumber: z.number().int().positive(),
    /** `WEB-12`. */
    ticketKey: z.string(),
    ticketTitle: z.string(),
    /** A pipeline ticket's item, or a task's. */
    ticketKind: TicketKind.default('pipeline'),
    nodeId: z.string(),
    nodeTitle: z.string(),
    nodeKind: PipelineNodeKind,
    /** Agents: the agent's name. */
    agentName: z.string().nullable(),
    /** Questions: who asked. */
    source: QuestionSource.nullable(),
    /** Questions: what is asked, in Markdown; a person block's question with its @refs filled. */
    question: z.string().nullable(),
    /** Person blocks: who should answer, as a role ("DB owner"). */
    who: z.string().nullable(),
    /** An agent's suggested answers. */
    suggestions: z.array(QuestionSuggestion),
    /**
     * A person block's outputs, one answer button each, with the fields to fill; a stuck
     * ticket's block's outputs, to continue along one.
     */
    outputs: z.array(TicketNodeOutput),
    /** Stuck tickets: why. */
    reason: TicketReason.nullable(),
    createdAt: z.iso.datetime(),
    resolvedAt: z.iso.datetime().nullable(),
    resolvedByName: z.string().nullable(),
    resolution: InboxResolution.nullable(),
});
export type InboxItem = z.infer<typeof InboxItem>;

/** `?type=` of the Inbox: questions, stuck tickets, or both when absent. */
export const InboxListQuery = z.object({ type: InboxItemType.optional() });
export type InboxListQuery = z.infer<typeof InboxListQuery>;

/**
 * `GET /api/workspaces/:workspaceId/inbox`: the open items, newest first, and how many of each
 * type are open (whatever `type` asked for); and the workspace's tasks that are not over, or
 * finished in the last day, newest first.
 */
export const InboxList = z.object({
    items: z.array(InboxItem),
    tasks: z.array(TicketSummary).default([]),
    counts: z.object({
        all: z.number().int().min(0),
        question: z.number().int().min(0),
        stuck: z.number().int().min(0),
    }),
});
export type InboxList = z.infer<typeof InboxList>;

/**
 * `POST /api/workspaces/:workspaceId/inbox/:itemId/answer`: the answer to a question. A person
 * block's question takes one of its outputs and that output's fields; an agent's takes `text`
 * (a picked suggestion's label, or the person's own words, or both).
 */
export const AnswerInboxItemInput = z.object({
    output: z.string().max(40).nullable(),
    data: z.record(z.string().max(40), z.string().max(MAX_INBOX_ANSWER_LENGTH)),
    text: z.string().trim().max(MAX_INBOX_ANSWER_LENGTH),
});
export type AnswerInboxItemInput = z.infer<typeof AnswerInboxItemInput>;

/**
 * `POST /api/workspaces/:workspaceId/inbox/:itemId/act`: what to do with a stuck ticket — run
 * its block again, continue along one of its outputs (with that output's fields), or stop it;
 * one stuck on its max spend: raise it and go on, or go on for one more job.
 */
export const ActOnInboxItemInput = z.discriminatedUnion('action', [
    z.object({ action: z.literal(StuckAction.enum.retry) }),
    z.object({
        action: z.literal(StuckAction.enum.continue),
        output: z.string().min(1).max(40),
        data: z.record(z.string().max(40), z.string().max(MAX_INBOX_ANSWER_LENGTH)),
    }),
    z.object({ action: z.literal(StuckAction.enum.stop) }),
    /** Raises the ticket's max spend by `amountUsd` and goes on. */
    z.object({ action: z.literal(StuckAction.enum.raiseBudget), amountUsd: TicketBudgetUsd }),
    /** Goes on for one more job; the max spend is checked again after it. */
    z.object({ action: z.literal(StuckAction.enum.continueOnce) }),
    /** Leaves the sub-ticket whose merge conflicted out and merges the others. */
    z.object({
        action: z.literal(StuckAction.enum.skipSubTicket),
        subTicket: z.string().min(1).max(60),
    }),
]);
export type ActOnInboxItemInput = z.infer<typeof ActOnInboxItemInput>;

/**
 * The codes the Inbox endpoints answer with besides the shared ones: `InboxItemNotFound` (404);
 * `InboxItemClosed` (409) for an item someone already answered or that its ticket left behind;
 * `InvalidAnswer` (422) for an answer without an output the block has, its fields, or text.
 */
export const InboxErrorCode = z.enum(['InboxItemNotFound', 'InboxItemClosed', 'InvalidAnswer']);
export type InboxErrorCode = z.infer<typeof InboxErrorCode>;
