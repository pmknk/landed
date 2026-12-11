import { TerminalStart } from '@landed/contracts';
import { and, desc, eq, isNull, notInArray } from 'drizzle-orm';
import type { TerminalSessions } from '../../domain/ports/terminal-sessions';
import type { TerminalSessionRecord } from '../../domain/terminal/terminal-session';
import type { WorkerDatabase } from './database';
import { terminalSessions } from './schema';

type Row = typeof terminalSessions.$inferSelect;

function toRecord(row: Row): TerminalSessionRecord {
    return {
        id: row.id,
        workspaceId: row.workspaceId,
        workerId: row.workerId,
        userId: row.userId,
        start: TerminalStart.catch('shell').parse(row.start),
        label: row.label,
        folder: row.folder,
        branch: row.branch,
        ticketKey: row.ticketKey,
        startedAt: row.startedAt,
        endedAt: row.endedAt,
    };
}

/** Stores terminal sessions' metadata in Postgres. */
export class DrizzleTerminalSessions implements TerminalSessions {
    constructor(private readonly db: WorkerDatabase) {}

    async add(session: TerminalSessionRecord): Promise<void> {
        await this.db.insert(terminalSessions).values({ ...session });
    }

    async get(sessionId: string): Promise<TerminalSessionRecord | null> {
        const [row] = await this.db
            .select()
            .from(terminalSessions)
            .where(eq(terminalSessions.id, sessionId));
        return row === undefined ? null : toRecord(row);
    }

    async listOpen(workerId: string, userId: string): Promise<TerminalSessionRecord[]> {
        const rows = await this.db
            .select()
            .from(terminalSessions)
            .where(
                and(
                    eq(terminalSessions.workerId, workerId),
                    eq(terminalSessions.userId, userId),
                    isNull(terminalSessions.endedAt),
                ),
            )
            .orderBy(desc(terminalSessions.startedAt));
        return rows.map(toRecord);
    }

    async end(sessionId: string, at: Date): Promise<void> {
        await this.db
            .update(terminalSessions)
            .set({ endedAt: at })
            .where(and(eq(terminalSessions.id, sessionId), isNull(terminalSessions.endedAt)));
    }

    async endAllExcept(workerId: string, keep: readonly string[], at: Date): Promise<void> {
        await this.db
            .update(terminalSessions)
            .set({ endedAt: at })
            .where(
                and(
                    eq(terminalSessions.workerId, workerId),
                    isNull(terminalSessions.endedAt),
                    keep.length === 0 ? undefined : notInArray(terminalSessions.id, [...keep]),
                ),
            );
    }
}
