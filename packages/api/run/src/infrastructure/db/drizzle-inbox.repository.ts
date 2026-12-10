import {
    InboxItemState,
    InboxItemType,
    InboxResolution,
    PipelineNodeKind,
    QuestionSource,
    QuestionSuggestion,
    TicketKind,
    TicketNodeOutput,
    TicketReason,
} from '@landed/contracts';
import { and, asc, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { InboxItem } from '../../domain/inbox/inbox-item.aggregate';
import type { InboxRepository, OpenInboxCounts } from '../../domain/ports/inbox.repository';
import type { RunDatabase } from './database';
import { inboxItems } from './schema';

type InboxRow = typeof inboxItems.$inferSelect;

const StoredContent = z.object({
    ticketNumber: z.number().int(),
    ticketKey: z.string(),
    ticketTitle: z.string(),
    ticketKind: TicketKind.default('pipeline'),
    nodeId: z.string(),
    nodeTitle: z.string(),
    nodeKind: PipelineNodeKind,
    agentName: z.string().nullable(),
    source: QuestionSource.nullable(),
    question: z.string().nullable(),
    who: z.string().nullable(),
    suggestions: z.array(QuestionSuggestion),
    outputs: z.array(TicketNodeOutput),
    reason: TicketReason.nullable(),
});

function toDomain(row: InboxRow): InboxItem {
    return InboxItem.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        projectId: row.projectId,
        ticketId: row.ticketId,
        runId: row.runId,
        jobId: row.jobId,
        type: InboxItemType.parse(row.type),
        state: InboxItemState.parse(row.state),
        content: StoredContent.parse(row.content),
        createdAt: row.createdAt,
        resolvedAt: row.resolvedAt,
        resolvedBy: row.resolvedBy,
        resolvedByName: row.resolvedByName,
        resolution: row.resolution === null ? null : InboxResolution.parse(row.resolution),
    });
}

/** Stores Inbox items in Postgres, one statement per call. */
export class DrizzleInboxRepository implements InboxRepository {
    constructor(private readonly db: RunDatabase) {}

    async add(item: InboxItem): Promise<void> {
        await this.db.insert(inboxItems).values({
            id: item.id,
            workspaceId: item.workspaceId,
            projectId: item.projectId,
            ticketId: item.ticketId,
            runId: item.runId,
            jobId: item.jobId,
            type: item.type,
            state: item.state,
            content: item.content,
            createdAt: item.createdAt,
            resolvedAt: item.resolvedAt,
            resolvedBy: item.resolvedBy,
            resolvedByName: item.resolvedByName,
            resolution: item.resolution,
        });
    }

    async save(item: InboxItem): Promise<void> {
        await this.db
            .update(inboxItems)
            .set({
                state: item.state,
                resolvedAt: item.resolvedAt,
                resolvedBy: item.resolvedBy,
                resolvedByName: item.resolvedByName,
                resolution: item.resolution,
            })
            .where(eq(inboxItems.id, item.id));
    }

    async get(workspaceId: string, itemId: string): Promise<InboxItem | null> {
        const [row] = await this.db
            .select()
            .from(inboxItems)
            .where(and(eq(inboxItems.workspaceId, workspaceId), eq(inboxItems.id, itemId)));
        return row === undefined ? null : toDomain(row);
    }

    async listOpen(workspaceId: string, type: InboxItemType | undefined): Promise<InboxItem[]> {
        const rows = await this.db
            .select()
            .from(inboxItems)
            .where(
                and(
                    eq(inboxItems.workspaceId, workspaceId),
                    eq(inboxItems.state, InboxItemState.enum.open),
                    type === undefined ? undefined : eq(inboxItems.type, type),
                ),
            )
            .orderBy(desc(inboxItems.createdAt));
        return rows.map(toDomain);
    }

    async countOpen(workspaceId: string): Promise<OpenInboxCounts> {
        const rows = await this.db
            .select({ type: inboxItems.type, open: count() })
            .from(inboxItems)
            .where(
                and(
                    eq(inboxItems.workspaceId, workspaceId),
                    eq(inboxItems.state, InboxItemState.enum.open),
                ),
            )
            .groupBy(inboxItems.type);
        const of = (type: InboxItemType) => rows.find((row) => row.type === type)?.open ?? 0;
        return {
            question: of(InboxItemType.enum.question),
            stuck: of(InboxItemType.enum.stuck),
        };
    }

    async listOpenByTicket(ticketId: string): Promise<InboxItem[]> {
        const rows = await this.db
            .select()
            .from(inboxItems)
            .where(
                and(
                    eq(inboxItems.ticketId, ticketId),
                    eq(inboxItems.state, InboxItemState.enum.open),
                ),
            )
            .orderBy(asc(inboxItems.createdAt));
        return rows.map(toDomain);
    }
}
