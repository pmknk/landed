import { WorkerAbilities, type WorkerHost } from '@landed/contracts';
import { and, desc, eq } from 'drizzle-orm';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import { Worker } from '../../domain/worker/worker.aggregate';
import type { WorkerDatabase } from './database';
import { workers } from './schema';

type WorkerRow = typeof workers.$inferSelect;

/** The stored host, when the row has all of it. */
function hostOf(row: WorkerRow): WorkerHost | null {
    if (row.hostname === null || row.os === null || row.version === null) return null;
    return { hostname: row.hostname, os: row.os, version: row.version };
}

function toDomain(row: WorkerRow): Worker {
    return Worker.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        name: row.name,
        tokenHash: row.tokenHash,
        createdAt: row.createdAt,
        lastSeenAt: row.lastSeenAt,
        host: hostOf(row),
        abilities: WorkerAbilities.safeParse({
            secretNames: row.secretNames,
            githubCli: row.githubCli,
            terminal: row.allowTerminal,
            claudeAuth: row.claudeAuth,
        }).data ?? {
            secretNames: [],
            githubCli: row.githubCli,
            terminal: row.allowTerminal,
            claudeAuth: 'unknown',
        },
        createdBy: row.createdBy,
        showGlobalSkills: row.showGlobalSkills,
    });
}

function toRow(worker: Worker): typeof workers.$inferInsert {
    const host = worker.host;
    return {
        id: worker.id,
        workspaceId: worker.workspaceId,
        name: worker.name,
        tokenHash: worker.tokenHash,
        createdAt: worker.createdAt,
        lastSeenAt: worker.lastSeenAt,
        hostname: host?.hostname ?? null,
        os: host?.os ?? null,
        version: host?.version ?? null,
        secretNames: worker.abilities.secretNames,
        githubCli: worker.abilities.githubCli,
        allowTerminal: worker.abilities.terminal,
        claudeAuth: worker.abilities.claudeAuth,
        createdBy: worker.createdBy,
        showGlobalSkills: worker.showGlobalSkills,
    };
}

/**
 * Stores workers in Postgres, one statement per call. Each write sets only the columns its
 * change is about (see the port); a worker's name and workspace never change.
 */
export class DrizzleWorkerRepository implements WorkerRepository {
    constructor(private readonly db: WorkerDatabase) {}

    async add(worker: Worker): Promise<void> {
        await this.db.insert(workers).values(toRow(worker));
    }

    async saveToken(worker: Worker): Promise<void> {
        await this.db
            .update(workers)
            .set({ tokenHash: worker.tokenHash, lastSeenAt: worker.lastSeenAt })
            .where(eq(workers.id, worker.id));
    }

    async recordSeen(worker: Worker): Promise<void> {
        const row = toRow(worker);
        await this.db
            .update(workers)
            .set({
                lastSeenAt: row.lastSeenAt,
                hostname: row.hostname,
                os: row.os,
                version: row.version,
                secretNames: row.secretNames,
                githubCli: row.githubCli,
                allowTerminal: row.allowTerminal,
                claudeAuth: row.claudeAuth,
            })
            .where(eq(workers.id, worker.id));
    }

    async saveSettings(worker: Worker): Promise<void> {
        await this.db
            .update(workers)
            .set({ showGlobalSkills: worker.showGlobalSkills })
            .where(eq(workers.id, worker.id));
    }

    async delete(worker: Worker): Promise<void> {
        await this.db.delete(workers).where(eq(workers.id, worker.id));
    }

    async get(workspaceId: string, workerId: string): Promise<Worker | null> {
        const [row] = await this.db
            .select()
            .from(workers)
            .where(and(eq(workers.workspaceId, workspaceId), eq(workers.id, workerId)));
        return row === undefined ? null : toDomain(row);
    }

    async findByTokenHash(tokenHash: string): Promise<Worker | null> {
        const [row] = await this.db.select().from(workers).where(eq(workers.tokenHash, tokenHash));
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Worker[]> {
        const rows = await this.db
            .select()
            .from(workers)
            .where(eq(workers.workspaceId, workspaceId))
            .orderBy(desc(workers.createdAt), desc(workers.id));
        return rows.map(toDomain);
    }
}
