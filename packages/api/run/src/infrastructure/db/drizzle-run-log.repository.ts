import {
    MAX_RUN_LOG_BYTES_PER_JOB,
    MAX_RUN_LOG_ENTRIES_PER_JOB,
    RunLogContext,
    RunLogEntry,
    runLogEntrySize,
    type RunLogItem,
    type RunLogJob,
} from '@landed/contracts';
import { and, asc, count, eq, gt, inArray, sql, type SQL } from 'drizzle-orm';
import type {
    RunLogAppended,
    RunLogOwner,
    RunLogRepository,
    RunLogSearch,
} from '../../domain/ports/run-log.repository';
import type { RunDatabase } from './database';
import { jobRunLogs, runLogEntries } from './schema';

/** Stores the jobs' run logs in Postgres. */
export class DrizzleRunLogRepository implements RunLogRepository {
    constructor(private readonly db: RunDatabase) {}

    append(
        owner: RunLogOwner,
        report: { readonly context?: RunLogContext; readonly entries: readonly RunLogEntry[] },
        now: Date,
    ): Promise<RunLogAppended> {
        return this.db.transaction(async (tx) => {
            // One ticket's appends take turns: ids are then given in the order they commit.
            await tx.execute(
                sql`SELECT pg_advisory_xact_lock(hashtextextended(${`run-log:${owner.ticketId}`}, 0))`,
            );
            const [found] = await tx
                .select()
                .from(jobRunLogs)
                .where(eq(jobRunLogs.jobId, owner.jobId));
            let count = found?.entries ?? 0;
            let bytes = found?.bytes ?? 0;
            let cut = found?.cut ?? false;
            const rows: (typeof runLogEntries.$inferInsert)[] = [];
            for (const entry of report.entries) {
                if (cut) break;
                const size = runLogEntrySize(entry);
                if (
                    count + 1 >= MAX_RUN_LOG_ENTRIES_PER_JOB ||
                    bytes + size > MAX_RUN_LOG_BYTES_PER_JOB
                ) {
                    const note: RunLogEntry = {
                        kind: 'cut',
                        at: now.toISOString(),
                        entries: count,
                        bytes,
                    };
                    rows.push(rowOf(owner, note, runLogEntrySize(note), now));
                    count += 1;
                    cut = true;
                    break;
                }
                rows.push(rowOf(owner, entry, size, now));
                count += 1;
                bytes += size;
            }
            if (rows.length > 0) await tx.insert(runLogEntries).values(rows);
            const values = {
                jobId: owner.jobId,
                workspaceId: owner.workspaceId,
                ticketId: owner.ticketId,
                runId: owner.runId,
                entries: count,
                bytes,
                cut,
                updatedAt: now,
                ...(report.context === undefined ? {} : { context: report.context }),
            };
            await tx
                .insert(jobRunLogs)
                .values(values)
                .onConflictDoUpdate({
                    target: jobRunLogs.jobId,
                    set: {
                        entries: count,
                        bytes,
                        cut,
                        updatedAt: now,
                        ...(report.context === undefined ? {} : { context: report.context }),
                    },
                });
            return { added: rows.length, cut };
        });
    }

    async page(
        ticketId: string,
        after: number,
        limit: number,
    ): Promise<{ items: RunLogItem[]; more: boolean; lastId: number | null }> {
        const rows = await this.db
            .select({
                id: runLogEntries.id,
                jobId: runLogEntries.jobId,
                runId: runLogEntries.runId,
                entry: runLogEntries.entry,
            })
            .from(runLogEntries)
            .where(and(eq(runLogEntries.ticketId, ticketId), gt(runLogEntries.id, after)))
            .orderBy(asc(runLogEntries.id))
            .limit(limit + 1);
        const items: RunLogItem[] = [];
        for (const row of rows.slice(0, limit)) {
            // An entry this version cannot read is left out, never failing the page.
            const entry = RunLogEntry.safeParse(row.entry);
            if (entry.success) {
                items.push({ id: row.id, jobId: row.jobId, runId: row.runId, entry: entry.data });
            }
        }
        // The cursor moves past entries that were left out too.
        return {
            items,
            more: rows.length > limit,
            lastId: rows.slice(0, limit).at(-1)?.id ?? null,
        };
    }

    async search(
        ticketId: string,
        search: RunLogSearch,
        after: number,
        limit: number,
    ): Promise<{ items: RunLogItem[]; more: boolean; lastId: number | null; total: number }> {
        const picked = and(eq(runLogEntries.ticketId, ticketId), ...conditionsOf(search));
        const [rows, totals] = await Promise.all([
            this.db
                .select({
                    id: runLogEntries.id,
                    jobId: runLogEntries.jobId,
                    runId: runLogEntries.runId,
                    entry: runLogEntries.entry,
                })
                .from(runLogEntries)
                .where(and(picked, gt(runLogEntries.id, after)))
                .orderBy(asc(runLogEntries.id))
                .limit(limit + 1),
            this.db.select({ total: count() }).from(runLogEntries).where(picked),
        ]);
        const items: RunLogItem[] = [];
        for (const row of rows.slice(0, limit)) {
            const entry = RunLogEntry.safeParse(row.entry);
            if (entry.success) {
                items.push({ id: row.id, jobId: row.jobId, runId: row.runId, entry: entry.data });
            }
        }
        return {
            items,
            more: rows.length > limit,
            lastId: rows.slice(0, limit).at(-1)?.id ?? null,
            total: totals[0]?.total ?? 0,
        };
    }

    async entry(ticketId: string, id: number): Promise<RunLogItem | null> {
        const [row] = await this.db
            .select({
                id: runLogEntries.id,
                jobId: runLogEntries.jobId,
                runId: runLogEntries.runId,
                entry: runLogEntries.entry,
            })
            .from(runLogEntries)
            .where(and(eq(runLogEntries.ticketId, ticketId), eq(runLogEntries.id, id)));
        if (row === undefined) return null;
        const entry = RunLogEntry.safeParse(row.entry);
        return entry.success
            ? { id: row.id, jobId: row.jobId, runId: row.runId, entry: entry.data }
            : null;
    }

    async job(ticketId: string, jobId: string): Promise<RunLogJob | null> {
        const [row] = await this.db
            .select()
            .from(jobRunLogs)
            .where(and(eq(jobRunLogs.jobId, jobId), eq(jobRunLogs.ticketId, ticketId)));
        if (row === undefined) return null;
        const context = row.context === null ? null : RunLogContext.safeParse(row.context);
        return {
            jobId: row.jobId,
            runId: row.runId,
            context: context?.success ? context.data : null,
            entries: row.entries,
            bytes: row.bytes,
            cut: row.cut,
            updatedAt: row.updatedAt.toISOString(),
        };
    }
}

/** What went wrong in a log: the same rows the Run tab's Errors chip keeps. */
const IS_ERROR = sql`(
    (${runLogEntries.kind} = 'toolResult' and ${runLogEntries.entry}->>'isError' = 'true')
    or (${runLogEntries.kind} = 'note' and ${runLogEntries.entry}->>'level' = 'error')
    or (${runLogEntries.kind} = 'script' and coalesce(${runLogEntries.entry}->>'exitCode', '') <> '0')
    or (${runLogEntries.kind} = 'result' and ${runLogEntries.entry}->>'ok' = 'false')
    or (${runLogEntries.kind} = 'event'
        and ${runLogEntries.entry}->'event'->>'type' in ('checkFailed', 'resumeFallback'))
    or ${runLogEntries.kind} = 'cut'
)`;

const KINDS_OF_FILTER = {
    messages: ['message'],
    tools: ['toolCall', 'toolResult', 'script'],
    events: ['event', 'note', 'start', 'result', 'cut'],
} as const;

/** The SQL conditions of a search, besides its ticket. */
function conditionsOf(search: RunLogSearch): SQL[] {
    const conditions: SQL[] = [];
    if (search.runIds !== undefined) {
        conditions.push(
            search.runIds.length === 0
                ? sql`false`
                : inArray(runLogEntries.runId, [...search.runIds]),
        );
    }
    if (search.filter === 'errors') conditions.push(IS_ERROR);
    else if (search.filter !== undefined) {
        conditions.push(inArray(runLogEntries.kind, [...KINDS_OF_FILTER[search.filter]]));
    }
    const query = search.query?.trim() ?? '';
    if (query !== '') {
        const pattern = `%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
        conditions.push(sql`${runLogEntries.entry}::text ilike ${pattern}`);
    }
    return conditions;
}

function rowOf(
    owner: RunLogOwner,
    entry: RunLogEntry,
    size: number,
    now: Date,
): typeof runLogEntries.$inferInsert {
    const at = new Date(entry.at);
    return {
        jobId: owner.jobId,
        ticketId: owner.ticketId,
        runId: owner.runId,
        kind: entry.kind,
        entry,
        size,
        at: Number.isNaN(at.getTime()) ? now : at,
    };
}
