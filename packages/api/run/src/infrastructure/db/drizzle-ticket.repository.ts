import {
    AgentNoteSection,
    PipelineGraph,
    TicketPriority,
    TicketEarlierRun,
    TicketLibrary,
    TicketRepository as TicketRepositorySchema,
    TicketRunState,
} from '@landed/contracts';
import {
    and,
    asc,
    desc,
    eq,
    gt,
    inArray,
    isNotNull,
    lte,
    max,
    ne,
    notInArray,
    or,
    sql,
} from 'drizzle-orm';
import { z } from 'zod';
import type {
    DueTicket,
    SubTicketCount,
    TicketFilter,
    TicketRepository,
} from '../../domain/ports/ticket.repository';
import { Ticket, type TicketKindOf, type TicketParent } from '../../domain/ticket/ticket.aggregate';
import type { RunDatabase } from './database';
import { tickets } from './schema';

type TicketRow = typeof tickets.$inferSelect;

const StoredParent = z.object({
    jobId: z.uuid(),
    ticketId: z.uuid(),
    key: z.string(),
    branch: z.string(),
    blockId: z.uuid(),
});

const KINDS: readonly TicketKindOf[] = ['pipeline', 'task', 'child'];

const StoredLabels = z.array(z.string());
const StoredEarlierRuns = z.array(TicketEarlierRun);
const StoredRepositories = z.array(TicketRepositorySchema);
const StoredKeys = z.array(z.string());
const StoredAgentNotes = z.array(AgentNoteSection);

function toDomain(row: TicketRow): Ticket {
    const parent: TicketParent | null = row.parent === null ? null : StoredParent.parse(row.parent);
    return Ticket.restore({
        id: row.id,
        kind: KINDS.find((kind) => kind === row.kind) ?? 'pipeline',
        parent,
        workspaceId: row.workspaceId,
        projectId: row.projectId,
        projectKey: row.projectKey,
        number: row.number,
        title: row.title,
        description: row.description,
        type: row.ticketType,
        labels: StoredLabels.parse(row.labels),
        priority: TicketPriority.safeParse(row.priority).data ?? null,
        agentNotes: StoredAgentNotes.parse(row.agentNotes),
        createdBy: row.createdBy,
        createdByName: row.createdByName,
        workerId: row.workerId,
        repositories: StoredRepositories.parse(row.repositories),
        defaultRepos: StoredKeys.parse(row.defaultRepos),
        repos: StoredKeys.parse(row.repos),
        pipelineId: row.pipelineId,
        pipelineName: row.pipelineName,
        parentTicketId: row.parentTicketId,
        parentNumber: row.parentNumber,
        origin:
            row.createdByRunId === null || row.createdByNodeId === null || row.branchFrom === null
                ? null
                : {
                      runId: row.createdByRunId,
                      nodeId: row.createdByNodeId,
                      nodeTitle: row.createdByNodeTitle ?? row.createdByNodeId,
                      branchFrom: row.branchFrom,
                  },
        pipelineVersion: row.pipelineVersion,
        // Written only from checked values; parsed again so a hand-edited row fails loudly.
        graph: PipelineGraph.parse(row.graph),
        library: TicketLibrary.parse(row.library),
        run: TicketRunState.parse(row.run),
        budgetUsd: row.budgetCents === null ? null : row.budgetCents / 100,
        earlierRuns: StoredEarlierRuns.parse(row.earlierRuns),
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        startedAt: row.startedAt,
        runStartedBy: row.runStartedBy,
        finishedAt: row.finishedAt,
        pinAgents: row.pinAgents,
    });
}

/** The columns a ticket's save writes: everything a draft's edit or a start may change. */
function changedRow(ticket: Ticket) {
    return {
        title: ticket.title,
        description: ticket.description,
        ticketType: ticket.type,
        labels: [...ticket.labels],
        priority: ticket.priority,
        agentNotes: [...ticket.agentNotes],
        workerId: ticket.workerId,
        repositories: ticket.repositories,
        defaultRepos: [...ticket.defaultRepos],
        repos: [...ticket.repos],
        pipelineId: ticket.pipelineId,
        pipelineName: ticket.pipelineName,
        pipelineVersion: ticket.pipelineVersion,
        graph: ticket.graph,
        library: ticket.library,
        run: ticket.run,
        budgetCents: ticket.budgetUsd === null ? null : Math.round(ticket.budgetUsd * 100),
        earlierRuns: ticket.earlierRuns,
        status: ticket.run.status,
        version: ticket.version,
        updatedAt: ticket.updatedAt,
        startedAt: ticket.startedAt,
        runStartedBy: ticket.runStartedBy,
        finishedAt: ticket.finishedAt,
        wakeAt: ticket.wakeAt,
        waitHook: ticket.waitHook,
        pinAgents: ticket.pinAgents,
    };
}

/** Stores tickets in Postgres, one statement per call. */
export class DrizzleTicketRepository implements TicketRepository {
    constructor(private readonly db: RunDatabase) {}

    async add(ticket: Ticket): Promise<void> {
        await this.db.insert(tickets).values({
            id: ticket.id,
            kind: ticket.kind,
            parent: ticket.parent,
            workspaceId: ticket.workspaceId,
            projectId: ticket.projectId,
            projectKey: ticket.projectKey,
            number: ticket.number,
            createdBy: ticket.createdBy,
            createdByName: ticket.createdByName,
            createdAt: ticket.createdAt,
            parentTicketId: ticket.parentTicketId,
            parentNumber: ticket.parentNumber,
            createdByRunId: ticket.origin?.runId ?? null,
            createdByNodeId: ticket.origin?.nodeId ?? null,
            createdByNodeTitle: ticket.origin?.nodeTitle ?? null,
            branchFrom: ticket.origin?.branchFrom ?? null,
            ...changedRow(ticket),
        });
    }

    async save(ticket: Ticket): Promise<void> {
        await this.db.update(tickets).set(changedRow(ticket)).where(eq(tickets.id, ticket.id));
    }

    async delete(ticket: Ticket): Promise<void> {
        // Its sub-tickets stay, as tickets of their own.
        await this.db
            .update(tickets)
            .set({ parentTicketId: null, parentNumber: null })
            .where(eq(tickets.parentTicketId, ticket.id));
        await this.db.delete(tickets).where(eq(tickets.id, ticket.id));
    }

    async listSubTickets(workspaceId: string, parentTicketId: string): Promise<Ticket[]> {
        const rows = await this.db
            .select()
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.parentTicketId, parentTicketId),
                ),
            )
            .orderBy(asc(tickets.number));
        return rows.map(toDomain);
    }

    async subTicketCounts(
        workspaceId: string,
        projectId: string,
    ): Promise<Map<string, SubTicketCount>> {
        const rows = await this.db
            .select({
                parentTicketId: tickets.parentTicketId,
                count: sql<number>`count(*)::int`,
                done: sql<number>`(count(*) filter (where ${tickets.status} = 'done'))::int`,
            })
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.projectId, projectId),
                    isNotNull(tickets.parentTicketId),
                ),
            )
            .groupBy(tickets.parentTicketId);
        return new Map(
            rows.flatMap((row) =>
                row.parentTicketId === null
                    ? []
                    : [[row.parentTicketId, { count: row.count, done: row.done }] as const],
            ),
        );
    }

    async get(workspaceId: string, ticketId: string): Promise<Ticket | null> {
        const [row] = await this.db
            .select()
            .from(tickets)
            .where(and(eq(tickets.workspaceId, workspaceId), eq(tickets.id, ticketId)));
        return row === undefined ? null : toDomain(row);
    }

    async isPipelineRunning(
        workspaceId: string,
        projectId: string,
        pipelineId: string,
    ): Promise<boolean> {
        const rows = await this.db
            .select({ id: tickets.id })
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.projectId, projectId),
                    eq(tickets.pipelineId, pipelineId),
                    inArray(tickets.status, ['running', 'waiting', 'stuck']),
                ),
            )
            .limit(1);
        return rows.length > 0;
    }

    async getByNumber(
        workspaceId: string,
        projectId: string,
        number: number,
    ): Promise<Ticket | null> {
        const [row] = await this.db
            .select()
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.projectId, projectId),
                    eq(tickets.number, number),
                    ne(tickets.kind, 'child'),
                ),
            );
        return row === undefined ? null : toDomain(row);
    }

    async listByWorker(workspaceId: string, workerId: string, limit: number): Promise<Ticket[]> {
        const rows = await this.db
            .select()
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.workerId, workerId),
                    ne(tickets.kind, 'child'),
                    ne(tickets.status, 'draft'),
                ),
            )
            .orderBy(desc(tickets.updatedAt))
            .limit(limit);
        return rows.map(toDomain);
    }

    async listByProject(
        workspaceId: string,
        projectId: string,
        filter: TicketFilter,
    ): Promise<Ticket[]> {
        const { status, type, label, priority } = filter;
        const rows = await this.db
            .select()
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.projectId, projectId),
                    ne(tickets.kind, 'child'),
                    status === undefined ? undefined : eq(tickets.status, status),
                    priority === undefined ? undefined : eq(tickets.priority, priority),
                    type === undefined
                        ? undefined
                        : sql`lower(${tickets.ticketType}) = lower(${type})`,
                    label === undefined
                        ? undefined
                        : sql`exists (select 1 from jsonb_array_elements_text(${tickets.labels}) as label where lower(label) = lower(${label}))`,
                ),
            )
            .orderBy(desc(tickets.number));
        return rows.map(toDomain);
    }

    async listTasks(workspaceId: string, finishedSince: Date, limit: number): Promise<Ticket[]> {
        const rows = await this.db
            .select()
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.kind, 'task'),
                    or(
                        notInArray(tickets.status, ['done', 'stopped']),
                        gt(tickets.finishedAt, finishedSince),
                    ),
                ),
            )
            .orderBy(desc(tickets.createdAt))
            .limit(limit);
        return rows.map(toDomain);
    }

    async listByIds(ticketIds: readonly string[]): Promise<Ticket[]> {
        if (ticketIds.length === 0) return [];
        const rows = await this.db
            .select()
            .from(tickets)
            .where(inArray(tickets.id, [...ticketIds]));
        return rows.map(toDomain);
    }

    async listDue(now: Date, limit: number): Promise<DueTicket[]> {
        return this.db
            .select({ id: tickets.id, workspaceId: tickets.workspaceId })
            .from(tickets)
            .where(lte(tickets.wakeAt, now))
            .orderBy(asc(tickets.wakeAt))
            .limit(limit);
    }

    async listWaitingOnHook(token: string): Promise<Ticket[]> {
        const rows = await this.db
            .select()
            .from(tickets)
            .where(and(eq(tickets.waitHook, token), eq(tickets.status, 'waiting')));
        return rows.map(toDomain);
    }

    async nextNumber(projectId: string): Promise<number> {
        const [row] = await this.db
            .select({ highest: max(tickets.number) })
            .from(tickets)
            .where(eq(tickets.projectId, projectId));
        return (row?.highest ?? 0) + 1;
    }
}
