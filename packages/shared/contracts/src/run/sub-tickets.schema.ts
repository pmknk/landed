import { z } from 'zod';
import { TOOLS_SERVER } from '../library/claude-command';
import { MemoryId } from '../library/memory.schema';
import { MAX_TICKET_DESCRIPTION_LENGTH, MAX_TICKET_TITLE_LENGTH } from './ticket.schema';

// Parallel work: an agent block that "May split into sub-tickets" gets the Landed tool
// `create_sub_tickets`. Each item becomes a sub-ticket of the agent's ticket (its own pipeline,
// or one agent as a task), started at once on a branch made from the parent's branch head, so
// it sees the parent's work so far. Sub-tickets run on their own, on any free worker process
// (several processes may share one worker token), and a Wait block on sub-tickets waits for
// them with no job held, then merges each one's branch into the parent's.

/** The tool an agent that may split calls to make sub-tickets. */
export const CREATE_SUB_TICKETS_TOOL = `mcp__${TOOLS_SERVER}__create_sub_tickets`;

/** How many sub-tickets one call makes at most. */
export const MAX_SUB_TICKETS_PER_CALL = 10;
/** How many sub-tickets one ticket has at most. */
export const MAX_SUB_TICKETS_PER_TICKET = 20;
/**
 * How deep tickets split: a top ticket (depth 0) and its sub-tickets (1) may split; a
 * sub-ticket's sub-tickets (2) may not.
 */
export const MAX_SUB_TICKET_DEPTH = 2;

/** The commit Landed makes on the parent's branch before its sub-tickets branch off. */
export const CHECKPOINT_COMMIT_MESSAGE = 'Landed: checkpoint before sub-tickets';

/** One sub-ticket an agent asks for. */
export const SubTicketRequest = z.object({
    title: z.string().trim().min(1).max(MAX_TICKET_TITLE_LENGTH),
    description: z.string().max(MAX_TICKET_DESCRIPTION_LENGTH).default(''),
    /** The project's pipeline it runs, by name; null for the project's default. */
    pipeline: z.string().trim().min(1).max(200).nullable().default(null),
    /** Instead of a pipeline: one agent of the workspace, by name, as a single-agent task. */
    agent: z.string().trim().min(1).max(200).nullable().default(null),
    /** Its repositories, by key; null for the parent's. */
    repositories: z.array(z.string().trim().min(1).max(40)).max(20).nullable().default(null),
    /** Memories pinned on it, by id. */
    memoryIds: z.array(MemoryId).max(20).default([]),
    /** Its max spend in US dollars; null for its share of what the parent has left. */
    budgetUsd: z.number().positive().max(100_000).nullable().default(null),
});
export type SubTicketRequest = z.infer<typeof SubTicketRequest>;

/** `POST /api/worker-api/jobs/:jobId/sub-tickets`: the agent's call, from its worker. */
export const CreateSubTicketsInput = z.object({
    tickets: z.array(SubTicketRequest).min(1).max(MAX_SUB_TICKETS_PER_CALL),
});
export type CreateSubTicketsInput = z.infer<typeof CreateSubTicketsInput>;

/** One sub-ticket made. */
export const CreatedSubTicket = z.object({
    key: z.string(),
    number: z.number().int().positive(),
    title: z.string(),
    branch: z.string(),
    pipelineName: z.string().nullable(),
    agentName: z.string().nullable(),
    budgetUsd: z.number().nullable(),
});
export type CreatedSubTicket = z.infer<typeof CreatedSubTicket>;

/**
 * The answer: the sub-tickets made, started; or, with none made, why not (a limit, a pipeline,
 * agent or repository the project does not have), in words the agent reads.
 */
export const CreateSubTicketsAnswer = z.object({
    tickets: z.array(CreatedSubTicket),
    error: z.string().nullable().default(null),
});
export type CreateSubTicketsAnswer = z.infer<typeof CreateSubTicketsAnswer>;

/** What an agent job that may split carries: what it may still make. */
export const AgentJobSplit = z.object({
    /** How many more sub-tickets the ticket may have. */
    remaining: z.number().int().min(0),
});
export type AgentJobSplit = z.infer<typeof AgentJobSplit>;

/** One sub-ticket's branch to merge into the parent's. */
export const MergeSubTicket = z.object({
    key: z.string(),
    title: z.string(),
    branch: z.string(),
    /** The repositories it worked in, by key. */
    repos: z.array(z.string()),
});
export type MergeSubTicket = z.infer<typeof MergeSubTicket>;

/** A `mergeSubTickets` job: the sub-tickets to merge, in the order they were made. */
export const MergeSubTicketsSpec = z.object({ subTickets: z.array(MergeSubTicket) });
export type MergeSubTicketsSpec = z.infer<typeof MergeSubTicketsSpec>;

/** A merge job's outputs: every branch merged, or one conflicted (and was aborted). */
export const MERGE_OUTPUT_MERGED = 'merged';
export const MERGE_OUTPUT_CONFLICT = 'conflict';

/** What a merge job hands back. */
export const MergeResult = z.object({
    merged: z.array(z.string()).default([]),
    /** The conflict: which sub-ticket, in which repository, and the files. */
    conflict: z
        .object({
            subTicket: z.string(),
            repo: z.string(),
            files: z.array(z.string()).max(200),
        })
        .nullable()
        .default(null),
});
export type MergeResult = z.infer<typeof MergeResult>;
