import { z } from 'zod';
import { TOOLS_SERVER } from '../library/claude-command';
import {
    MAX_AGENT_NOTE_BODY_LENGTH,
    MAX_AGENT_NOTE_TITLE_LENGTH,
    TicketLabel,
    TicketPriority,
    TicketTitle,
} from './ticket.schema';

// An agent writes results back to its ticket: an agent block with "May update the ticket" gets
// the Landed tool `update_ticket`. It upserts a named section of the ticket's "Agent notes"
// (apart from the person's description), may append to the description under a divider, and
// sets labels, the type (one of the project's), the priority and the title. Every change is a
// `ticketUpdated` event on the block's run (timeline, Run tab).

/** The tool an agent that may update its ticket calls. */
export const UPDATE_TICKET_TOOL = `mcp__${TOOLS_SERVER}__update_ticket`;

/** The longest Markdown one call appends to the description. */
export const MAX_DESCRIPTION_APPEND_LENGTH = 5_000;

/** `POST /api/worker-api/jobs/:jobId/ticket`: the agent's `update_ticket` call; all optional. */
export const UpdateTicketToolInput = z
    .object({
        /** A section of the agent notes, by title: added, or replaced when one has the title. */
        section: z
            .object({
                title: z.string().trim().min(1).max(MAX_AGENT_NOTE_TITLE_LENGTH),
                body: z.string().max(MAX_AGENT_NOTE_BODY_LENGTH),
            })
            .strict()
            .optional(),
        /** Markdown added at the end of the description, under a "— from <agent>" divider. */
        appendToDescription: z.string().trim().min(1).max(MAX_DESCRIPTION_APPEND_LENGTH).optional(),
        labels: z
            .object({
                add: z.array(TicketLabel).max(20).default([]),
                remove: z.array(TicketLabel).max(20).default([]),
            })
            .strict()
            .optional(),
        /** One of the project's ticket types; null clears it. */
        type: z.string().trim().min(1).max(40).nullable().optional(),
        /** Null clears it. */
        priority: TicketPriority.nullable().optional(),
        title: TicketTitle.optional(),
    })
    .strict();
export type UpdateTicketToolInput = z.infer<typeof UpdateTicketToolInput>;

/** The answer: what changed, in words; or, with nothing changed, why not. */
export const UpdateTicketToolAnswer = z.object({
    changes: z.array(z.string()),
    error: z.string().nullable().default(null),
});
export type UpdateTicketToolAnswer = z.infer<typeof UpdateTicketToolAnswer>;
