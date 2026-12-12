import {
    MAX_RUN_LOG_BYTES_PER_JOB,
    MAX_RUN_LOG_ENTRIES_PER_JOB,
    RunLogContext,
    RunLogEntry,
    runLogEntrySize,
    type RunLogItem,
    type RunLogJob,
} from '@landed/contracts';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type {
    RunLogAppended,
    RunLogOwner,
    RunLogRepository,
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
