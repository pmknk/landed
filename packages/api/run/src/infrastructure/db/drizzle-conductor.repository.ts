import { ConductorState, ConductorTypeSettings } from '@landed/contracts';
import { z } from 'zod';
import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import { ConductorSession } from '../../domain/conductor/conductor-session';
import type { ConductorRepository } from '../../domain/ports/conductor.repository';
import type { RunDatabase } from './database';
import { conductorProjectSettings, conductorSessions } from './schema';

type Row = typeof conductorSessions.$inferSelect;

/** The statuses of a session that is not over. */
const ACTIVE = ['planning', 'waiting', 'running', 'replanning', 'paused'];

const sessionOf = (row: Row): ConductorSession =>
    ConductorSession.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        projectId: row.projectId,
        ticketId: row.ticketId,
        conversationId: row.conversationId,
        workerId: row.workerId,
        userId: row.userId,
        userName: row.userName,
        title: row.title,
        state: ConductorState.parse(row.state),
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });

const rowOf = (session: ConductorSession) => ({
    id: session.id,
    workspaceId: session.workspaceId,
    projectId: session.projectId,
    ticketId: session.ticketId,
    conversationId: session.conversationId,
    workerId: session.workerId,
    userId: session.userId,
    userName: session.userName,
    title: session.title,
    status: session.state.status,
    state: session.state,
    version: session.version,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
});

export class DrizzleConductorRepository implements ConductorRepository {
    constructor(private readonly db: RunDatabase) {}

    async add(session: ConductorSession): Promise<void> {
        await this.db.insert(conductorSessions).values(rowOf(session));
    }

    async save(session: ConductorSession): Promise<void> {
        const { id, ...rest } = rowOf(session);
        await this.db.update(conductorSessions).set(rest).where(eq(conductorSessions.id, id));
    }

    async get(sessionId: string): Promise<ConductorSession | null> {
        const [row] = await this.db
            .select()
            .from(conductorSessions)
            .where(eq(conductorSessions.id, sessionId));
        return row === undefined ? null : sessionOf(row);
    }

    async getByTicket(ticketId: string): Promise<ConductorSession | null> {
        const [row] = await this.db
            .select()
            .from(conductorSessions)
            .where(eq(conductorSessions.ticketId, ticketId));
        return row === undefined ? null : sessionOf(row);
    }

    async list(workspaceId: string, limit: number): Promise<readonly ConductorSession[]> {
        const rows = await this.db
            .select()
            .from(conductorSessions)
            .where(eq(conductorSessions.workspaceId, workspaceId))
            .orderBy(desc(conductorSessions.updatedAt))
            .limit(limit);
        return rows.map(sessionOf);
    }

    async listActive(): Promise<readonly ConductorSession[]> {
        const rows = await this.db
            .select()
            .from(conductorSessions)
            .where(
                or(
                    inArray(conductorSessions.status, ACTIVE),
                    // A session that ended while its Planner still writes (the Done turn).
                    sql`${conductorSessions.state}->>'plannerMessageId' is not null`,
                ),
            );
        return rows.map(sessionOf);
    }

    async typesOf(projectId: string): Promise<readonly ConductorTypeSettings[]> {
        const [row] = await this.db
            .select()
            .from(conductorProjectSettings)
            .where(eq(conductorProjectSettings.projectId, projectId));
        if (row === undefined) return [];
        const parsed = z.array(ConductorTypeSettings).safeParse(row.types);
        return parsed.success ? parsed.data : [];
    }

    async saveTypes(
        workspaceId: string,
        projectId: string,
        types: readonly ConductorTypeSettings[],
        now: Date,
    ): Promise<void> {
        await this.db
            .insert(conductorProjectSettings)
            .values({ projectId, workspaceId, types: [...types], updatedAt: now })
            .onConflictDoUpdate({
                target: conductorProjectSettings.projectId,
                set: { types: [...types], updatedAt: now },
            });
    }
}
