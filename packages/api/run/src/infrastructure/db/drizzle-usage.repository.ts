import {
    ClaudeAuthMode,
    ClaudeModelUsage,
    JobKind,
    JobLiveUsage,
    TicketStatus,
    UsageKind,
    UsagePricing,
    ticketKeyOf,
} from '@landed/contracts';
import { and, eq, gte, inArray, isNotNull, lt, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type {
    RunningUsageJob,
    UsageFilter,
    UsageReads,
    UsageRepository,
    UsageTicket,
} from '../../domain/ports/usage.repository';
import type { UsageRecord } from '../../domain/usage/usage-record';
import type { RunDatabase } from './database';
import { chatConversations, jobs, testRuns, tickets, usageRecords } from './schema';

type UsageRow = typeof usageRecords.$inferSelect;

const Models = z.array(ClaudeModelUsage);

function recordOf(row: UsageRow): UsageRecord {
    const models = Models.safeParse(row.models);
    return {
        ...row,
        kind: UsageKind.catch('other').parse(row.kind),
        models: models.success ? models.data : [],
        priced: UsagePricing.nullable().catch(null).parse(row.priced),
        authMode: ClaudeAuthMode.nullable().catch(null).parse(row.authMode),
    };
}

/** The job kinds that run `claude`, as SQL text values. */
const CLAUDE_KINDS: readonly JobKind[] = ['agent', 'chat', 'write', 'skillPick'];

/** Usage records and what the Usage page reads, in Postgres. */
export class DrizzleUsageRepository implements UsageRepository, UsageReads {
    constructor(private readonly db: RunDatabase) {}

    async save(record: UsageRecord): Promise<void> {
        const values = { ...record, models: [...record.models] };
        // One record per job: the worker's own report replaces one made from its progress, a
        // record made from progress never replaces anything.
        const insert = this.db.insert(usageRecords).values(values);
        if (record.partial) await insert.onConflictDoNothing({ target: usageRecords.jobId });
        else await insert.onConflictDoUpdate({ target: usageRecords.jobId, set: values });
    }

    private where(workspaceId: string, filter: UsageFilter): SQL[] {
        const conditions: SQL[] = [eq(usageRecords.workspaceId, workspaceId)];
        if (filter.projectId) conditions.push(eq(usageRecords.projectId, filter.projectId));
        if (filter.workerId) conditions.push(eq(usageRecords.workerId, filter.workerId));
        if (filter.personId) conditions.push(eq(usageRecords.personId, filter.personId));
        return conditions;
    }

    async records(
        workspaceId: string,
        filter: UsageFilter,
        from: Date,
        to: Date,
    ): Promise<readonly UsageRecord[]> {
        const rows = await this.db
            .select()
            .from(usageRecords)
            .where(
                and(
                    ...this.where(workspaceId, filter),
                    gte(usageRecords.finishedAt, from),
                    lt(usageRecords.finishedAt, to),
                ),
            );
        return rows.map(recordOf);
    }

    async tokensSince(workspaceId: string): Promise<Date | null> {
        const [row] = await this.db
            .select({ since: sql<string | null>`min(${usageRecords.finishedAt})` })
            .from(usageRecords)
            .where(
                and(eq(usageRecords.workspaceId, workspaceId), isNotNull(usageRecords.inputTokens)),
            );
        return row?.since ? new Date(row.since) : null;
    }

    async ticketsDone(
        workspaceId: string,
        filter: UsageFilter,
        from: Date,
        to: Date,
    ): Promise<readonly { ticketId: string; finishedAt: Date }[]> {
        const rows = await this.db
            .select({ ticketId: tickets.id, finishedAt: tickets.finishedAt })
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.status, TicketStatus.enum.done),
                    sql`${tickets.kind} <> 'child'`,
                    gte(tickets.finishedAt, from),
                    lt(tickets.finishedAt, to),
                    ...(filter.projectId ? [eq(tickets.projectId, filter.projectId)] : []),
                    ...(filter.workerId ? [eq(tickets.workerId, filter.workerId)] : []),
                    ...(filter.personId ? [eq(tickets.createdBy, filter.personId)] : []),
                ),
            );
        return rows.flatMap(({ ticketId, finishedAt }) =>
            finishedAt === null ? [] : [{ ticketId, finishedAt }],
        );
    }

    async recordsOfTickets(
        workspaceId: string,
        ticketIds: readonly string[],
        filter: UsageFilter,
    ): Promise<readonly UsageRecord[]> {
        if (ticketIds.length === 0) return [];
        const rows = await this.db
            .select()
            .from(usageRecords)
            .where(
                and(
                    ...this.where(workspaceId, filter),
                    inArray(usageRecords.ticketId, [...ticketIds]),
                ),
            );
        return rows.map(recordOf);
    }

    async tickets(
        workspaceId: string,
        ticketIds: readonly string[],
    ): Promise<readonly UsageTicket[]> {
        if (ticketIds.length === 0) return [];
        const rows = await this.db
            .select({
                id: tickets.id,
                projectId: tickets.projectId,
                projectKey: tickets.projectKey,
                number: tickets.number,
                title: tickets.title,
                status: tickets.status,
            })
            .from(tickets)
            .where(and(eq(tickets.workspaceId, workspaceId), inArray(tickets.id, [...ticketIds])));
        return rows.map((row) => ({
            id: row.id,
            projectId: row.projectId,
            number: row.number,
            key: ticketKeyOf(row.projectKey, row.number),
            title: row.title,
            status: TicketStatus.catch('running').parse(row.status),
        }));
    }

    async people(
        workspaceId: string,
    ): Promise<readonly { personId: string; personName: string | null }[]> {
        const rows = await this.db
            .select({
                personId: usageRecords.personId,
                personName: sql<string | null>`max(${usageRecords.personName})`,
            })
            .from(usageRecords)
            .where(and(eq(usageRecords.workspaceId, workspaceId), isNotNull(usageRecords.personId)))
            .groupBy(usageRecords.personId);
        return rows.flatMap(({ personId, personName }) =>
            personId === null ? [] : [{ personId, personName }],
        );
    }

    async running(workspaceId: string): Promise<readonly RunningUsageJob[]> {
        // Only the parts of the payload Usage shows: an agent's job carries its whole agent.
        const rows = await this.db
            .select({
                jobId: jobs.id,
                kind: sql<string>`${jobs.payload}->>'kind'`,
                nodeId: sql<string>`${jobs.payload}->'node'->>'id'`,
                nodeTitle: sql<string>`${jobs.payload}->'node'->>'title'`,
                projectId: sql<string | null>`${jobs.payload}->'project'->>'id'`,
                agentName: sql<string | null>`${jobs.payload}->'agent'->'agent'->>'name'`,
                agentModel: sql<string | null>`${jobs.payload}->'agent'->'agent'->>'model'`,
                chatModel: sql<string | null>`${jobs.payload}->'chat'->>'model'`,
                writeModel: sql<string | null>`${jobs.payload}->'testRun'->'write'->>'model'`,
                testRun: sql<boolean>`coalesce(jsonb_typeof(${jobs.payload}->'testRun') = 'object', false)`,
                workerId: jobs.workerId,
                startedAt: sql<Date>`coalesce(${jobs.claimedAt}, ${jobs.createdAt})`.mapWith(
                    (value: string | Date) => new Date(value),
                ),
                liveUsage: jobs.liveUsage,
                ticketId: tickets.id,
                parentTicketId: sql<string | null>`${tickets.parent}->>'ticketId'`,
                testRunBy: testRuns.createdBy,
                chatBy: chatConversations.userId,
            })
            .from(jobs)
            .leftJoin(tickets, eq(tickets.id, jobs.ticketId))
            .leftJoin(testRuns, eq(testRuns.jobId, jobs.id))
            .leftJoin(
                chatConversations,
                sql`${chatConversations.id}::text = ${jobs.payload}->'chat'->>'conversationId'`,
            )
            .where(
                and(
                    eq(jobs.workspaceId, workspaceId),
                    inArray(jobs.state, ['running', 'waiting_for_answer']),
                    inArray(sql`${jobs.payload}->>'kind'`, [...CLAUDE_KINDS]),
                ),
            )
            .orderBy(jobs.createdAt);
        const topIds = [
            ...new Set(
                rows.flatMap((row) =>
                    row.ticketId === null ? [] : [row.parentTicketId ?? row.ticketId],
                ),
            ),
        ];
        const tops =
            topIds.length === 0
                ? []
                : await this.db
                      .select({
                          id: tickets.id,
                          projectId: tickets.projectId,
                          projectKey: tickets.projectKey,
                          number: tickets.number,
                          title: tickets.title,
                          status: tickets.status,
                          createdBy: tickets.createdBy,
                          createdByName: tickets.createdByName,
                      })
                      .from(tickets)
                      .where(inArray(tickets.id, topIds));
        const byId = new Map(tops.map((top) => [top.id, top]));
        return rows.map((row) => {
            const top =
                row.ticketId === null ? undefined : byId.get(row.parentTicketId ?? row.ticketId);
            const live = row.liveUsage === null ? null : JobLiveUsage.safeParse(row.liveUsage);
            return {
                jobId: row.jobId,
                payload: {
                    kind: JobKind.catch('agent').parse(row.kind),
                    node: { id: row.nodeId, title: row.nodeTitle },
                    project:
                        row.projectId === null ? null : { id: row.projectId, repositories: [] },
                    agentName: row.agentName,
                    agentModel: row.agentModel,
                    chatModel: row.chatModel,
                    writeModel: row.writeModel,
                    testRun: row.testRun,
                },
                workerId: row.workerId,
                startedAt: row.startedAt,
                liveUsage: live?.success ? live.data : null,
                ticket:
                    top === undefined
                        ? null
                        : {
                              id: top.id,
                              projectId: top.projectId,
                              number: top.number,
                              key: ticketKeyOf(top.projectKey, top.number),
                              title: top.title,
                              status: TicketStatus.catch('running').parse(top.status),
                              createdBy: top.createdBy,
                              createdByName: top.createdByName,
                          },
                personId: row.testRunBy ?? row.chatBy ?? null,
            };
        });
    }
}
