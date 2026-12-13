import { RepositoryLocation } from '@landed/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { ConcurrencyError, RepositoryKeyTaken } from '../../domain/project.errors';
import type { RepositoryStore } from '../../domain/ports/repository.store';
import { Repository } from '../../domain/repository/repository.aggregate';
import type { ProjectDatabase } from './database';
import { repositories } from './schema';

type RepositoryRow = typeof repositories.$inferSelect;

/** The stored locations; parsed without the list's rules, so a stored repository always reads. */
const StoredLocations = z.array(RepositoryLocation);

/** Postgres's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

function toDomain(row: RepositoryRow): Repository {
    return Repository.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        settings: {
            key: row.key,
            name: row.name,
            mainBranch: row.mainBranch,
            remoteUrl: row.remoteUrl,
            // Written only from checked values; parsed again so a hand-edited row fails loudly.
            locations: StoredLocations.parse(row.locations),
            useMcpJson: row.useMcpJson,
        },
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });
}

/** The columns a save writes: everything but its id, workspace and birth. */
function settingsRow(repository: Repository) {
    const settings = repository.settings;
    return {
        key: settings.key,
        name: settings.name,
        mainBranch: settings.mainBranch,
        remoteUrl: settings.remoteUrl,
        locations: settings.locations,
        useMcpJson: settings.useMcpJson,
        version: repository.version,
        updatedAt: repository.updatedAt,
    };
}

/** Whether Postgres refused the write for the workspace's unique keys. */
function isKeyTaken(error: unknown): boolean {
    const cause = error instanceof Error && 'cause' in error ? error.cause : error;
    return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === UNIQUE_VIOLATION
    );
}

/** Stores repositories in Postgres, one statement per call; a save checks the stored version. */
export class DrizzleRepositoryStore implements RepositoryStore {
    constructor(private readonly db: ProjectDatabase) {}

    async add(repository: Repository): Promise<void> {
        try {
            await this.db.insert(repositories).values({
                ...settingsRow(repository),
                id: repository.id,
                workspaceId: repository.workspaceId,
                createdAt: repository.createdAt,
            });
        } catch (error) {
            if (isKeyTaken(error)) throw new RepositoryKeyTaken();
            throw error;
        }
    }

    async save(repository: Repository, expectedVersion: number): Promise<void> {
        let saved: { id: string }[];
        try {
            saved = await this.db
                .update(repositories)
                .set(settingsRow(repository))
                .where(
                    and(
                        eq(repositories.id, repository.id),
                        eq(repositories.version, expectedVersion),
                    ),
                )
                .returning({ id: repositories.id });
        } catch (error) {
            if (isKeyTaken(error)) throw new RepositoryKeyTaken();
            throw error;
        }
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async delete(repository: Repository): Promise<void> {
        await this.db.delete(repositories).where(eq(repositories.id, repository.id));
    }

    async get(workspaceId: string, repositoryId: string): Promise<Repository | null> {
        const [row] = await this.db
            .select()
            .from(repositories)
            .where(
                and(eq(repositories.workspaceId, workspaceId), eq(repositories.id, repositoryId)),
            );
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Repository[]> {
        const rows = await this.db
            .select()
            .from(repositories)
            .where(eq(repositories.workspaceId, workspaceId))
            .orderBy(asc(repositories.key));
        return rows.map(toDomain);
    }
}
